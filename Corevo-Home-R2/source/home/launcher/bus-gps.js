/* Optional public GPS provider. Own map registration is required; never predicts positions. */
(function(root,factory){
  'use strict'; var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.CorevoBusGPS=api;
})(typeof window==='object'?window:this,function(){
  'use strict';
  var config=null;
  var api;
  function finite(n){return typeof n==='number'&&isFinite(n);}
  function configure(value){
    config=null;
    if(api)api.url=null;
    if(!value||!Array.isArray(value.bounds)||value.bounds.length!==4||!value.bounds.every(finite)||
       value.bounds[0]<-90||value.bounds[2]>90||value.bounds[1]<-180||value.bounds[3]>180||
       value.bounds[0]>=value.bounds[2]||value.bounds[1]>=value.bounds[3]||
       !finite(value.groupLineId)||Math.floor(value.groupLineId)!==value.groupLineId||value.groupLineId<1||value.groupLineId>2147483647||
       typeof value.line!=='string'||!/^[A-Za-z0-9 -]{1,16}$/.test(value.line)||
       !finite(value.width)||!finite(value.height)||value.width<32||value.width>8192||value.height<32||value.height>8192||
       !Array.isArray(value.anchors)||value.anchors.length!==3)return false;
    var bounds=value.bounds;
    if(!value.anchors.every(function(p){return p&&finite(p.latitude)&&finite(p.longitude)&&finite(p.x)&&finite(p.y)&&
       p.latitude>=bounds[0]&&p.latitude<=bounds[2]&&p.longitude>=bounds[1]&&p.longitude<=bounds[3]&&
       p.x>=0&&p.x<=value.width&&p.y>=0&&p.y<=value.height;}))return false;
    var a=value.anchors[0],b=value.anchors[1],c=value.anchors[2];
    var determinant=(b.latitude-a.latitude)*(c.longitude-a.longitude)-(b.longitude-a.longitude)*(c.latitude-a.latitude);
    var canvasDeterminant=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    if(!finite(determinant)||Math.abs(determinant)<1e-12||!finite(canvasDeterminant)||Math.abs(canvasDeterminant)<1e-6)return false;
    config={bounds:bounds.slice(),groupLineId:value.groupLineId,line:value.line,width:value.width,height:value.height,
      anchors:value.anchors.map(function(p){return{latitude:p.latitude,longitude:p.longitude,x:p.x,y:p.y};})};
    config.url='https://posroiapi.ostgotatrafiken.se/api/v1/PosRoi/get?bounds='+encodeURIComponent(config.bounds.join(','))+
      '&filterInBounds='+config.groupLineId+'&filterNoBounds=';
    if(api)api.url=config.url;
    return true;
  }
  function project(latitude,longitude,settings){
    settings=settings||config;
    if(!settings||!finite(latitude)||!finite(longitude)||latitude<settings.bounds[0]||latitude>settings.bounds[2]||longitude<settings.bounds[1]||longitude>settings.bounds[3])return null;
    var A=settings.anchors[0],B=settings.anchors[1],C=settings.anchors[2];
    var p=latitude-A.latitude,q=longitude-A.longitude,b=B.latitude-A.latitude,c=B.longitude-A.longitude,d=C.latitude-A.latitude,e=C.longitude-A.longitude;
    var det=b*e-c*d,u=(p*e-q*d)/det,v=(b*q-c*p)/det;
    return{x:A.x+u*(B.x-A.x)+v*(C.x-A.x),y:A.y+u*(B.y-A.y)+v*(C.y-A.y)};
  }
  function heading(lat,lon,degrees,settings){
    var p=project(lat,lon,settings),r=degrees*Math.PI/180;
    var next=project(lat+Math.cos(r)*.000001,lon+Math.sin(r)*.000001/Math.cos(lat*Math.PI/180),settings);
    return p&&next?(Math.atan2(next.y-p.y,next.x-p.x)*180/Math.PI+360)%360:0;
  }
  function parse(data,fetchedAt,settings){
    settings=settings||config;
    if(!settings)throw new Error('GPS_UNCONFIGURED');
    if(!Array.isArray(data)||data.length%12!==0||data.length>12000||!finite(fetchedAt))throw new Error('INVALID_GPS');
    var vehicles=[],seen=Object.create(null),feedCount=0;
    for(var i=0;i<data.length;i+=12){
      if(data[i]!==settings.groupLineId)continue;
      var run=data[i+3],lat=data[i+8],lon=data[i+9],angle=data[i+10],line=String(data[i+1]);
      if(!finite(run)||run<0||run>1000000||!finite(lat)||!finite(lon)||!finite(angle)||angle<0||angle>360||line!==settings.line)throw new Error('INVALID_GPS_VEHICLE');
      feedCount++;
      var p=project(lat,lon,settings),id='ogt'+settings.line+':'+run;
      if(!p||p.x<0||p.y<0||p.x>settings.width||p.y>settings.height||seen[id])continue;
      seen[id]=true;
      vehicles.push({id:id,line:line,runNo:run,x:p.x,y:p.y,bearing:heading(lat,lon,angle,settings),latitude:lat,longitude:lon,
        nextStopId:finite(data[i+5])?data[i+5]:null,observedAt:null,fetchedAt:fetchedAt});
    }
    return {vehicles:vehicles.slice(0,8),feedCount:feedCount,fetchedAt:fetchedAt,observedAt:null};
  }
  function create(options){
    options=options||{};
    var settings=config;
    var now=options.now||Date.now,later=options.setTimeout||setTimeout,cancel=options.clearTimeout||clearTimeout;
    var active=false,dead=false,epoch=0,timer=null,deadline=null,controller=null,flight=null,due=0,failures=0;
    var snapshot=null,error=false;
    function state(){
      var stale=!!snapshot&&now()-snapshot.fetchedAt>30000;
      return {status:!settings?'unconfigured':error?'error':stale?'stale':snapshot?'online':'loading',
        vehicles:active&&snapshot&&!stale&&!error?snapshot.vehicles:[],feedCount:snapshot?snapshot.feedCount:0,
        fetchedAt:snapshot?snapshot.fetchedAt:null,observedAt:null,active:active,pending:!!flight};
    }
    function emit(){if(!dead&&typeof options.change==='function')options.change(state());}
    function clear(){
      if(flight)due=snapshot?snapshot.fetchedAt+10000:0;
      epoch++;
      if(timer!==null)cancel(timer);timer=null;
      if(deadline!==null)cancel(deadline);deadline=null;
      if(controller)controller.abort();controller=null;flight=null;
    }
    function schedule(){
      if(!active||dead)return;
      if(timer!==null)cancel(timer);
      var expiry=snapshot&&!error&&snapshot.fetchedAt+30001>now()?snapshot.fetchedAt+30001:Infinity;
      var delay=Math.max(0,Math.min(due,expiry)-now());
      timer=later(function(){timer=null;emit();read();},delay);
    }
    function read(){
      if(!settings||!active||dead)return Promise.resolve(state());
      if(flight)return flight;
      if(now()<due){schedule();return Promise.resolve(state());}
      var turn=epoch;
      due=now()+10000;
      controller=typeof AbortController==='function'?new AbortController():null;
      var abort=controller;
      var timeout=new Promise(function(_,reject){deadline=later(function(){deadline=null;if(abort)abort.abort();reject(new Error('GPS_TIMEOUT'));},5000);});
      flight=Promise.race([Promise.resolve().then(function(){return options.fetch(settings.url,{credentials:'omit',cache:'no-store',redirect:'error',signal:abort&&abort.signal});})
        .then(function(response){if(!response.ok)throw new Error('GPS_HTTP');return response.json();}),timeout])
        .then(function(data){if(dead||!active||turn!==epoch)return;snapshot=parse(data,now(),settings);error=false;failures=0;})
        .catch(function(){if(dead||!active||turn!==epoch)return;error=true;failures++;due=now()+Math.min(120000,10000*Math.pow(2,Math.min(4,failures-1)));})
        .then(function(){
          if(turn!==epoch)return state();
          if(deadline!==null)cancel(deadline);deadline=null;controller=null;flight=null;
          emit();schedule();return state();
        });
      return flight;
    }
    return {state:state,read:read,
      setActive:function(value){value=value===true&&!!settings;if(dead||active===value)return;active=value;if(!active){clear();emit();}else{emit();read();}},
      destroy:function(){if(!dead){active=false;clear();dead=true;}}
    };
  }
  api={create:create,parse:parse,project:project,configure:configure,url:null};
  return api;
});
