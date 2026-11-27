/* Corevo Närområde 0.3.0 – a local, data-driven 2.5D illustration. No network or runtime dependencies. */
/* Corevo TV adaptation: simulated buses disabled; bounded received GPS positions are drawn without prediction.
 * Map data attribution remains visible: © OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright. */
(function (global) {
  'use strict';

  var CAMERAS = ['south','east','north','west','map'];
  var DEFAULTS = {data:null,quality:'eco',time:'dusk',camera:'south',view:'area',zoom:1,insets:{top:94,bottom:154,side:30},buses:false,people:true,traffic:true,cyclists:true,activity:'normal',weather:'clear',details:true,adaptive:true,routeVisible:true,labels:true,paused:false,reducedMotion:false,onSelect:null};
  var BUDGETS={eco:{calm:[1,3,10,2,18],normal:[2,7,18,4,26],lively:[2,10,26,5,34]},balanced:{calm:[1,4,14,3,24],normal:[2,10,26,6,38],lively:[3,16,38,8,48]}};
  var FPS_LEVELS={eco:[20,15,10],balanced:[30,20,15]};
  var PALETTES = {
    day:{sky:'#283e40',bottom:'#40584e',ground:'#84907a',park:'#74876c',walk:'#c1b8a0',road:'#596365',edge:'#ded4b8',roof:'#9caba0',shadow:'rgba(25,42,36,.20)',dark:0,lit:false},
    dusk:{sky:'#142529',bottom:'#2b4039',ground:'#667860',park:'#5c7258',walk:'#aaa891',road:'#465657',edge:'#bdbaa0',roof:'#839584',shadow:'rgba(13,31,29,.25)',dark:.08,lit:true},
    night:{sky:'#101e28',bottom:'#1d3538',ground:'#405c4e',park:'#3c5849',walk:'#758c80',road:'#33474c',edge:'#94a393',roof:'#5e7e73',shadow:'rgba(5,19,25,.29)',dark:.29,lit:true}
  };
  var UNIT = .62, AXIS_X = .8660254, AXIS_Y = .47, HEIGHT = .9;
  function clamp(n,a,b) {return Math.max(a,Math.min(b,n));}
  function mix(a,b,t) {return a+(b-a)*t;}
  function finite(n) {return typeof n==='number'&&isFinite(n);}
  function rgba(hex,alpha) {var n=parseInt(hex.slice(1),16);return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+alpha+')';}
  function shade(hex,amount) {if(!/^#[0-9a-f]{6}$/i.test(hex||''))hex='#b4b7a0';var n=parseInt(hex.slice(1),16);return 'rgb('+Math.round(((n>>16)&255)*(1-amount))+','+Math.round(((n>>8)&255)*(1-amount))+','+Math.round((n&255)*(1-amount))+')';}
  function polygon(c,pts,fill,stroke,width) {if(!pts.length)return;c.beginPath();c.moveTo(pts[0].x,pts[0].y);for(var i=1;i<pts.length;i++)c.lineTo(pts[i].x,pts[i].y);c.closePath();if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=width||1;c.stroke();}}
  function modelPath(c,pts,close) {c.beginPath();c.moveTo(pts[0][0],pts[0][1]);for(var i=1;i<pts.length;i++)c.lineTo(pts[i][0],pts[i][1]);if(close)c.closePath();}
  function line(c,a,b,color,width) {c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.lineWidth=width||1;c.lineCap='round';c.strokeStyle=color;c.stroke();}
  function ellipse(c,x,y,rx,ry,color) {c.beginPath();c.ellipse(x,y,Math.max(.1,rx),Math.max(.1,ry),0,0,Math.PI*2);c.fillStyle=color;c.fill();}
  function round(c,x,y,w,h,r,fill,stroke) {r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke();}}
  function createCanvas(w,h) {var el=document.createElement('canvas');el.width=Math.max(1,Math.ceil(w));el.height=Math.max(1,Math.ceil(h));return el;}
  function depthOrder(a,b) {return a.depth-b.depth;}
  function overlaps(ax,ay,aw,ah,bx,by,bw,bh) {return ax<bx+bw&&ax+aw>bx&&ay<by+bh&&ay+ah>by;}
  function bodyOverlap(a,b,padding){
    var dx=b.x-a.x,dy=b.y-a.y,reach=(a.length+b.length)*.5+(a.width+b.width)*.5+(padding||0);if(Math.abs(dx)>reach||Math.abs(dy)>reach)return false;
    var dot=a.ux*b.ux+a.uy*b.uy,cross=a.ux*b.uy-a.uy*b.ux,ad=Math.abs(dot),ac=Math.abs(cross),al=a.length*.5,aw=a.width*.5,bl=b.length*.5,bw=b.width*.5,p=padding||0;
    return Math.abs(dx*a.ux+dy*a.uy)<al+bl*ad+bw*ac+p&&Math.abs(-dx*a.uy+dy*a.ux)<aw+bl*ac+bw*ad+p&&Math.abs(dx*b.ux+dy*b.uy)<bl+al*ad+aw*ac+p&&Math.abs(-dx*b.uy+dy*b.ux)<bw+al*ac+aw*ad+p;
  }
  function area(poly) {var sum=0;for(var i=0;i<poly.length;i++){var a=poly[i],b=poly[(i+1)%poly.length];sum+=a[0]*b[1]-b[0]*a[1];}return sum*.5;}
  function inside(x,y,poly) {var yes=false;for(var i=0,j=poly.length-1;i<poly.length;j=i++){var a=poly[i],b=poly[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])yes=!yes;}return yes;}
  function center(poly) {var x=0,y=0;for(var i=0;i<poly.length;i++){x+=poly[i][0];y+=poly[i][1];}return {x:x/poly.length,y:y/poly.length};}
  function validPoints(points,minimum) {if(!Array.isArray(points)||points.length<minimum)return false;for(var i=0;i<points.length;i++)if(!Array.isArray(points[i])||!finite(points[i][0])||!finite(points[i][1]))return false;return true;}
  function validateData(data) {
    if(!data||!data.bounds||!finite(data.bounds.width)||!finite(data.bounds.height)||data.bounds.width<=0||data.bounds.height<=0||data.bounds.width>10000||data.bounds.height>10000)throw new Error('Området behöver giltiga referensmått.');
    if(!Array.isArray(data.buildings)||!data.buildings.length)throw new Error('Området saknar byggnadspolygoner.');
    data.buildings.forEach(function(b){if(!validPoints(b.polygon,3)||!finite(b.height)||b.height<0||b.height>300)throw new Error('Ogiltig byggnadsgeometri: '+(b.id||'utan id'));});
    ['roads','paths','pedestrianPaths'].forEach(function(key){(data[key]||[]).forEach(function(p){if(!validPoints(p.path,2))throw new Error('Ogiltig väg i '+key);});});
    (data.greens||[]).forEach(function(g){if(!validPoints(g.polygon,3))throw new Error('Ogiltig grönområdespolygon.');});
    if(!data.route||!validPoints(data.route.path,2))throw new Error('Området behöver en öppen bussväg.');
    var ids={};ids[data.route.id||'user-route']=true;
    if(data.trafficRoutes&&!Array.isArray(data.trafficRoutes))throw new Error('trafficRoutes behöver vara en lista.');
    if((data.trafficRoutes||[]).length>8)throw new Error('Högst åtta extra bilstråk stöds.');
    (data.trafficRoutes||[]).forEach(function(r){if(!r.id||ids[r.id]||!validPoints(r.path,2)||track(r.path).length<40)throw new Error('Ogiltigt bilstråk: '+(r.id||'utan id'));if(r.lane!==undefined&&(!finite(r.lane)||r.lane<2.8||r.lane>5))throw new Error('Ogiltig filplacering.');if(r.speed!==undefined&&(!finite(r.speed)||r.speed<4||r.speed>45))throw new Error('Ogiltig modellhastighet.');ids[r.id]=true;});
    if(!data.home||!finite(data.home.x)||!finite(data.home.y))throw new Error('Hemmarkering saknas.');
    (data.stops||[]).forEach(function(s){if(!s.id||!finite(s.x)||!finite(s.y))throw new Error('Ogiltig hållplatsmarkering.');});
    return data;
  }

  function liveStamp(value){
    if(value==null)return null;
    var stamp=typeof value==='number'?value:typeof value==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(value)?Date.parse(value):NaN;
    return finite(stamp)&&stamp>=0&&stamp<=8640000000000000?stamp:NaN;
  }
  function positionTime(value){return value.observedAt==null?value.fetchedAt:value.observedAt;}
  function normalizeLiveVehicles(value,bounds){
    if(!Array.isArray(value)||value.length>64)return null;
    var byId=Object.create(null),result=[];
    for(var i=0;i<value.length;i++){
      var v=value[i];
      if(!v||typeof v!=='object'||Array.isArray(v)||typeof v.id!=='string')return null;
      var id=v.id.trim(),bearing=v.bearing==null?null:v.bearing,route=v.line==null?'':typeof v.line==='string'||finite(v.line)?String(v.line).trim():null;
      var observed=liveStamp(v.observedAt),fetched=liveStamp(v.fetchedAt);
      if(!id||id.length>128||/[\u0000-\u001f\u007f-\u009f]/.test(v.id)||!finite(v.x)||v.x<0||v.x>bounds.width||!finite(v.y)||v.y<0||v.y>bounds.height||
          bearing!==null&&(!finite(bearing)||bearing<0||bearing>360)||route===null||route.length>16||/[\u0000-\u001f\u007f-\u009f]/.test(typeof v.line==='string'?v.line:route)||
          observed!==null&&!finite(observed)||fetched!==null&&!finite(fetched)||observed===null&&fetched===null)return null;
      var row={id:id,x:v.x,y:v.y,bearing:bearing===360?0:bearing,line:route,observedAt:observed,fetchedAt:fetched},previous=byId[id];
      if(previous){
        if(positionTime(row)>positionTime(previous))byId[id]=row;
        else if(positionTime(row)===positionTime(previous)&&JSON.stringify(row)!==JSON.stringify(previous))return null;
      }else byId[id]=row;
    }
    Object.keys(byId).sort().forEach(function(id){result.push(byId[id]);});
    return result;
  }

  function track(points) {
    var segments=[],length=0;
    for(var i=1;i<points.length;i++){var a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],distance=Math.sqrt(dx*dx+dy*dy);if(distance>.001){segments.push({x:a[0],y:a[1],dx:dx,dy:dy,start:length,length:distance});length+=distance;}}
    return {segments:segments,length:length};
  }
  function sample(path,distance,out) {
    distance=clamp(distance,0,path.length);var segments=path.segments,s=segments[segments.length-1];
    if(!s){out.x=0;out.y=0;out.ux=1;out.uy=0;return out;}
    for(var i=0;i<segments.length;i++)if(distance<=segments[i].start+segments[i].length){s=segments[i];break;}
    var f=(distance-s.start)/s.length;out.x=s.x+s.dx*f;out.y=s.y+s.dy*f;out.ux=s.dx/s.length;out.uy=s.dy/s.length;return out;
  }
  function nearestDistance(path,x,y){var best=Infinity,result=0;for(var i=0;i<path.segments.length;i++){var s=path.segments[i],f=clamp(((x-s.x)*s.dx+(y-s.y)*s.dy)/(s.length*s.length),0,1),dx=x-s.x-s.dx*f,dy=y-s.y-s.dy*f,d=dx*dx+dy*dy;if(d<best){best=d;result=s.start+s.length*f;}}return result;}

  function CorevoNeighborhood(el,options) {
    if(!el||!el.getContext)throw new Error('CorevoNeighborhood behöver ett canvas-element.');
    this.canvas=el;this.ctx=el.getContext('2d',{alpha:false});if(!this.ctx)throw new Error('Canvas 2D stöds inte.');
    this.options=Object.assign({},DEFAULTS);this.options.insets=Object.assign({},DEFAULTS.insets);this.active=true;this.destroyed=false;this.raf=null;this.last=0;this.simLast=0;this.sim=0;this.pendingSeconds=0;
    this.frameWindow=0;this.windowFrames=0;this.base=null;this.sprites=[];this.actors=[];this.visibleSprites=[];this.busActors=[];this.carActors=[];this.roadActors=[];this.peopleActors=[];this.cycleActors=[];this.particles=[];this.hitPoints=[];this.atmosphere=null;
    this.liveVehicles=[];this._liveSignature='[]';this._livePaintSignature='[]';
    this.budget={buses:0,cars:0,people:0,cyclists:0,particles:0};this.roadRoutes=[];this.junctions=[];this.adaptiveLevel=0;this.drawCostEma=0;this.workCostEma=0;this.costSamples=0;this.costHigh=0;this.costLow=0;
    this.cssWidth=0;this.cssHeight=0;this.scale=1;this.offsetX=0;this.offsetY=0;this.view={x:0,y:0,zoom:1,userZoom:1};this.target={x:0,y:0,zoom:1,userZoom:1};
    this.stats={fps:0,frameMs:0,frames:0,draws:0,staticBuilds:0,targetFps:20,requestedFps:20,canvasWidth:0,canvasHeight:0,visibleSprites:0,culledSprites:0,visibleActors:0,culledActors:0};
    this._tick=this._tick.bind(this);this._resize=this.resize.bind(this);this._visibility=this._visibility.bind(this);this._click=this._click.bind(this);
    this.setOptions(Object.assign({data:global.CorevoAreaData||null},options||{}),true);this.resize();
    window.addEventListener('resize',this._resize);document.addEventListener('visibilitychange',this._visibility);el.addEventListener('click',this._click);this._schedule();
  }

  CorevoNeighborhood.prototype.setOptions=function(partial,init) {
    if(this.destroyed)return;var old=this.options,next=Object.assign({},old),opts=partial||{};
    Object.keys(DEFAULTS).forEach(function(k){if(Object.prototype.hasOwnProperty.call(opts,k))next[k]=opts[k];});
    if(['eco','balanced','still'].indexOf(next.quality)<0)next.quality='eco';if(!PALETTES[next.time])next.time='dusk';
    if(CAMERAS.indexOf(next.camera)<0)next.camera='south';if(['area','home','route'].indexOf(next.view)<0)next.view='area';
    if(['clear','rain','snow'].indexOf(next.weather)<0)next.weather='clear';if(['calm','normal','lively'].indexOf(next.activity)<0)next.activity='normal';
    next.zoom=finite(next.zoom)?clamp(next.zoom,1,1.7):1;['buses','people','traffic','cyclists','details','adaptive','routeVisible','labels','paused','reducedMotion'].forEach(function(k){next[k]=!!next[k];});
    next.buses=false; // Illustrative buses must never be confused with received live positions.
    if(Object.prototype.hasOwnProperty.call(opts,'insets')){
      if(!opts.insets||typeof opts.insets!=='object'||Array.isArray(opts.insets))throw new Error('insets behöver top, bottom och side som ändliga tal.');
      var padding={};['top','bottom','side'].forEach(function(k){var value=Object.prototype.hasOwnProperty.call(opts.insets,k)?opts.insets[k]:old.insets[k];if(!finite(value))throw new Error('Ogiltig inset: '+k);padding[k]=clamp(value,0,400);});
      next.insets=padding.top===old.insets.top&&padding.bottom===old.insets.bottom&&padding.side===old.insets.side?old.insets:padding;
    }
    if(!init&&!Object.keys(DEFAULTS).some(function(k){return next[k]!==old[k];}))return;
    var dataChange=init||next.data!==old.data,cameraChange=init||next.camera!==old.camera;
    if(dataChange)validateData(next.data);
    this.options=next;this.paint=Object.assign({},PALETTES[next.time]);
    if(next.weather==='rain'){this.paint.road=shade(PALETTES[next.time].road,.13);this.paint.ground=shade(PALETTES[next.time].ground,.08);}
    if(next.weather==='snow'){this.paint.ground=shade('#bcc8b6',this.paint.dark*.7);this.paint.park=shade('#b0c2ac',this.paint.dark*.7);this.paint.walk=shade('#c5cdbc',this.paint.dark*.55);}
    this.stats.requestedFps=next.quality==='still'?0:next.quality==='balanced'?30:20;
    if(init||next.quality!==old.quality||next.adaptive!==old.adaptive){this.adaptiveLevel=0;this.drawCostEma=0;this.workCostEma=0;this.costSamples=0;this.costHigh=0;this.costLow=0;}
    this._setFps();
    if(dataChange){this.data=next.data;this.liveVehicles.length=0;this._liveSignature='[]';this._livePaintSignature='[]';this._seedActors();}
    if(dataChange||next.quality!==old.quality||next.activity!==old.activity||next.buses!==old.buses||next.traffic!==old.traffic||next.people!==old.people||next.cyclists!==old.cyclists||next.weather!==old.weather)this._syncBudget();
    if(dataChange||cameraChange)this._configureProjection();
    this.target=this._targetFor(next.view);
    if(init||cameraChange||dataChange||!this._allowed())this._settleCamera();
    if(dataChange||cameraChange||next.time!==old.time||next.weather!==old.weather||next.details!==old.details||next.routeVisible!==old.routeVisible||next.labels!==old.labels)this._build();
    this.last=0;this.simLast=0;this.pendingSeconds=0;this.frameWindow=0;this.windowFrames=0;
    if(!init){if(next.quality!==old.quality)this.resize();else this._draw();this._schedule();}
  };
  CorevoNeighborhood.prototype._allowed=function(){return this.active&&!this.destroyed&&!document.hidden&&!this.options.paused&&!this.options.reducedMotion&&this.options.quality!=='still';};
  CorevoNeighborhood.prototype._cameraPending=function(){var v=this.view,t=this.target;return v.x!==t.x||v.y!==t.y||v.zoom!==t.zoom||v.userZoom!==t.userZoom;};
  CorevoNeighborhood.prototype._settleCamera=function(){var v=this.view,t=this.target;v.x=t.x;v.y=t.y;v.zoom=t.zoom;v.userZoom=t.userZoom;};
  CorevoNeighborhood.prototype._moving=function(){var b=this.budget;return this._cameraPending()||b.buses>0||b.cars>0||b.people>0||b.cyclists>0||b.particles>0;};
  CorevoNeighborhood.prototype._schedule=function(){if(this._allowed()&&this._moving()){if(this.raf===null)this.raf=requestAnimationFrame(this._tick);}else this._stop();};
  CorevoNeighborhood.prototype._stop=function(){if(this.raf!==null)cancelAnimationFrame(this.raf);this.raf=null;this.pendingSeconds=0;this.stats.fps=0;};
  CorevoNeighborhood.prototype.setActive=function(value){if(this.destroyed||this.active===!!value)return;this.active=!!value;this.last=0;this.simLast=0;this.pendingSeconds=0;this.frameWindow=0;this.windowFrames=0;this._schedule();};
  CorevoNeighborhood.prototype._visibility=function(){this.last=0;this.simLast=0;this.pendingSeconds=0;this.frameWindow=0;this.windowFrames=0;this._schedule();};
  CorevoNeighborhood.prototype._setFps=function(){this.stats.targetFps=this.options.quality==='still'?0:FPS_LEVELS[this.options.quality][this.options.adaptive?this.adaptiveLevel:0];};
  CorevoNeighborhood.prototype._recordCost=function(milliseconds,elapsed,workMilliseconds){
    if(!finite(milliseconds)||milliseconds<0)return;if(!finite(workMilliseconds)||workMilliseconds<0)workMilliseconds=milliseconds;this.drawCostEma=this.costSamples?mix(this.drawCostEma,milliseconds,.12):milliseconds;this.workCostEma=this.costSamples?mix(this.workCostEma,workMilliseconds,.12):workMilliseconds;this.costSamples++;
    if(!this.options.adaptive||this.options.quality==='still')return;
    // One stalled callback is not a long series of measured good or bad frames.
    elapsed=Math.min(.25,Math.max(0,elapsed));var levels=FPS_LEVELS[this.options.quality],level=this.adaptiveLevel,interval=1000/levels[level];
    this.costHigh=this.workCostEma>interval*.65?this.costHigh+elapsed:0;
    this.costLow=level>0&&this.workCostEma<1000/levels[level-1]*.4?this.costLow+elapsed:0;
    if(level<levels.length-1&&this.costHigh>=1.8&&this.costSamples>=12){this.adaptiveLevel++;this.costHigh=0;this.costLow=0;this._setFps();}
    else if(level>0&&this.costLow>=12){this.adaptiveLevel--;this.costHigh=0;this.costLow=0;this._setFps();}
  };

  CorevoNeighborhood.prototype._configureProjection=function(){
    var q=CAMERAS.indexOf(this.options.camera),d=this.data,cx=d.bounds.width*.5,cy=d.bounds.height*.5;
    var a,b,c,e;
    if(q===4){a=.82;b=0;c=0;e=.82;}else if(q===1){a=UNIT*AXIS_X;b=-UNIT*AXIS_Y;c=UNIT*AXIS_X;e=UNIT*AXIS_Y;}
    else if(q===2){a=-UNIT*AXIS_X;b=-UNIT*AXIS_Y;c=UNIT*AXIS_X;e=-UNIT*AXIS_Y;}
    else if(q===3){a=-UNIT*AXIS_X;b=UNIT*AXIS_Y;c=-UNIT*AXIS_X;e=-UNIT*AXIS_Y;}
    else {a=UNIT*AXIS_X;b=UNIT*AXIS_Y;c=-UNIT*AXIS_X;e=UNIT*AXIS_Y;}
    this.projection={a:a,b:b,c:c,d:e,x:-a*cx-c*cy,y:-b*cx-e*cy,height:q===4?0:HEIGHT,quarter:q};
    var points=[[0,0],[d.bounds.width,0],[d.bounds.width,d.bounds.height],[0,d.bounds.height]],minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,self=this;
    function include(x,y,z,pad){var p=self._point(x,y,z);pad=pad||0;minX=Math.min(minX,p.x-pad);maxX=Math.max(maxX,p.x+pad);minY=Math.min(minY,p.y-pad);maxY=Math.max(maxY,p.y+pad);}
    points.forEach(function(p){include(p[0],p[1],0,8);});
    d.buildings.forEach(function(building){building.polygon.forEach(function(p){include(p[0],p[1],building.height+(building.roof==='pitched'?12:3),3);});});
    (d.trees||[]).forEach(function(t){include(t.x,t.y,(t.r||13)*2.2,(t.r||13)*UNIT);});
    this.projection.x+=24-minX;this.projection.y+=24-minY;
    this.logicalWidth=Math.ceil(maxX-minX+48);this.logicalHeight=Math.ceil(maxY-minY+48);
    this.bounds={x:24,y:24,width:maxX-minX,height:maxY-minY};
  };
  CorevoNeighborhood.prototype._point=function(x,y,z){var p=this.projection;return {x:p.a*x+p.c*y+p.x,y:p.b*x+p.d*y+p.y-(z||0)*p.height};};
  CorevoNeighborhood.prototype._depth=function(x,y){var q=this.projection.quarter;return q===1?y-x:q===2?-x-y:q===3?x-y:x+y;};
  CorevoNeighborhood.prototype._depthVector=function(x,y){var q=this.projection.quarter;return q===1?y-x:q===2?-x-y:q===3?x-y:x+y;};
  CorevoNeighborhood.prototype.project=function(x,y,z){if(!this.projection)return {x:0,y:0};var p=this._point(x,y,z);return {x:(p.x*this.scale+this.offsetX)*this.cssWidth/this.canvas.width,y:(p.y*this.scale+this.offsetY)*this.cssHeight/this.canvas.height};};

  // observedAt is source-measured time when supplied. fetchedAt is only the receiver's fetch time.
  // The feed owner expires stale snapshots and sends []; this engine neither ages nor predicts positions.
  CorevoNeighborhood.prototype.setLiveVehicles=function(value){
    if(this.destroyed)return {accepted:false,changed:false,drawn:false,count:0,reason:'destroyed'};
    var next=normalizeLiveVehicles(value,this.data.bounds);
    if(!next)return {accepted:false,changed:false,drawn:false,count:this.liveVehicles.length,reason:'invalid-vehicles'};
    var old=Object.create(null);this.liveVehicles.forEach(function(row){old[row.id]=row;});
    next=next.map(function(row){var previous=old[row.id];return previous&&positionTime(previous)>=positionTime(row)?previous:row;});
    var signature=JSON.stringify(next);
    if(signature===this._liveSignature)return {accepted:true,changed:false,drawn:false,count:next.length};
    var paint=JSON.stringify(next.map(function(row){return [row.id,row.x,row.y,row.bearing,row.line];})),draw=paint!==this._livePaintSignature;
    this.liveVehicles=next;this._liveSignature=signature;this._livePaintSignature=paint;
    if(draw)this._draw();
    return {accepted:true,changed:true,drawn:draw,count:next.length};
  };
  CorevoNeighborhood.prototype.getLiveVehicles=function(){return this.liveVehicles.map(function(row){return Object.assign({},row);});};
  CorevoNeighborhood.prototype._drawLiveVehicles=function(c,dx,dy){
    c.save();c.scale(dx,dy);c.textAlign='center';c.textBaseline='middle';var visible=0;
    for(var i=0;i<this.liveVehicles.length;i++){
      var vehicle=this.liveVehicles[i],p=this.project(vehicle.x,vehicle.y,0);
      if(p.x<-24||p.x>this.cssWidth+24||p.y<-24||p.y>this.cssHeight+44)continue;
      visible++;c.font='600 12px Arial, sans-serif';
      // The pin anchor is exactly the received model coordinate; the upright bus glyph is deliberately not a predicted heading.
      line(c,{x:p.x,y:p.y},{x:p.x,y:p.y-14},'#f1d5a4',1.5);ellipse(c,p.x,p.y,3,3,'#f6d396');
      round(c,p.x-17,p.y-35,34,21,5,'#e5bb7f','#f6dec0');
      round(c,p.x-13,p.y-31,26,8,2,'#294e50');
      round(c,p.x-12,p.y-22,7,4,1,'#fff0c9');round(c,p.x+5,p.y-22,7,4,1,'#fff0c9');
      ellipse(c,p.x-10,p.y-13,2.6,2.8,'#172e2b');ellipse(c,p.x+10,p.y-13,2.6,2.8,'#172e2b');
      if(vehicle.line){var width=Math.max(30,Math.min(150,c.measureText(vehicle.line).width+18));round(c,p.x-width*.5,p.y-57,width,19,5,'#172e2b','#e5bb7f');c.fillStyle='#fff0c9';c.font='600 12px Arial, sans-serif';c.fillText(vehicle.line,p.x,p.y-47,132);}
    }
    this.stats.visibleLiveVehicleCount=visible;c.restore();
  };

  CorevoNeighborhood.prototype._targetFor=function(view){
    var b=this.bounds,p,zoom=1;
    if(view==='home'){
      var building=this._homeBuilding(),h=building?building.height*.4:12;p=this._point(this.data.home.x,this.data.home.y,h);zoom=2.45;
    }else if(view==='route'){
      var pts=this.data.route.path,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(var i=0;i<pts.length;i++){var r=this._point(pts[i][0],pts[i][1],0);minX=Math.min(minX,r.x);maxX=Math.max(maxX,r.x);minY=Math.min(minY,r.y);maxY=Math.max(maxY,r.y);}
      p={x:(minX+maxX)/2,y:(minY+maxY)/2};zoom=Math.min(1.14,b.width/Math.max(1,maxX-minX+100),b.height/Math.max(1,maxY-minY+100));zoom=Math.max(1,zoom);
    }else p={x:b.x+b.width*.5,y:b.y+b.height*.5};
    return {x:p.x,y:p.y,zoom:zoom,userZoom:this.options.zoom};
  };
  CorevoNeighborhood.prototype._homeBuilding=function(){for(var i=0;i<this.data.buildings.length;i++){var b=this.data.buildings[i];if(b.id===this.data.home.buildingId)return b;}return null;};
  CorevoNeighborhood.prototype.resize=function(){
    if(this.destroyed)return;var r=this.canvas.getBoundingClientRect(),cw=r.width||this.canvas.clientWidth,ch=r.height||this.canvas.clientHeight;
    if(!(cw>0&&ch>0)){if(this.cssWidth>0&&this.cssHeight>0)return;cw=900;ch=600;}
    this.cssWidth=cw;this.cssHeight=ch;var balanced=this.options.quality==='balanced',maxW=balanced?1920:1440,maxH=balanced?1080:810;
    var ratio=Math.min(window.devicePixelRatio||1,balanced?1.25:1,maxW/cw,maxH/ch),w=Math.max(1,Math.round(cw*ratio)),h=Math.max(1,Math.round(ch*ratio));
    if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
    this.stats.canvasWidth=w;this.stats.canvasHeight=h;this._draw();
  };

  CorevoNeighborhood.prototype._configureTraffic=function(){
    var main={id:this.data.route.id||'user-route',path:this.data.route.path,track:this.route,lane:3.6,speed:38,gates:[]},routes=this.roadRoutes;routes.length=0;routes.push(main);
    (this.data.trafficRoutes||[]).forEach(function(r){routes.push({id:r.id,path:r.path,track:track(r.path),lane:r.lane===undefined?3.2:r.lane,speed:r.speed===undefined?32:r.speed,gates:[]});});
    var zones=this.junctions;zones.length=0;var self=this;
    function add(route,distance,other,otherDistance,kind){var p={};sample(route.track,distance,p);var members=[{route:route,start:Math.max(0,distance-26),end:Math.min(route.track.length,distance+26)}];if(other)members.push({route:other,start:Math.max(0,otherDistance-26),end:Math.min(other.track.length,otherDistance+26)});for(var k=0;k<members.length;k++){var m=members[k];if(m.start<150)m.start=0;if(m.route.track.length-m.end<150)m.end=m.route.track.length;}zones.push({id:'',x:p.x,y:p.y,kind:kind,members:members,owner:null,queue:[]});}
    // These are illustrative single-vehicle passages, not claims about real road priorities.
    routes.forEach(function(route){var s=route.track.segments;for(var i=1;i<s.length;i++){var a=s[i-1],b=s[i],dot=(a.dx*b.dx+a.dy*b.dy)/(a.length*b.length),angle=Math.acos(clamp(dot,-1,1));if(angle>.01)add(route,b.start,null,0,'bend');}});
    for(var a=0;a<routes.length;a++)for(var b=a+1;b<routes.length;b++){
      var left=routes[a],right=routes[b];
      left.track.segments.forEach(function(s){right.track.segments.forEach(function(t){var cross=s.dx*t.dy-s.dy*t.dx;if(Math.abs(cross)<.001)return;var dx=t.x-s.x,dy=t.y-s.y,u=(dx*t.dy-dy*t.dx)/cross,v=(dx*s.dy-dy*s.dx)/cross;if(u>=0&&u<=1&&v>=0&&v<=1)add(left,s.start+u*s.length,right,t.start+v*t.length,'intersection');});});
      [left,right].forEach(function(route,index){var other=index?left:right,point={},near={};[0,route.track.length].forEach(function(d){sample(route.track,d,point);var nd=nearestDistance(other.track,point.x,point.y);sample(other.track,nd,near);if(Math.hypot(point.x-near.x,point.y-near.y)<=12&&Math.abs(point.ux*near.uy-point.uy*near.ux)>.2)add(route,d,other,nd,'intersection');});});
    }
    // Nearby gates share ownership so a vehicle cannot hold one while blocking the next.
    var changed=true;while(changed){changed=false;for(a=0;a<zones.length&&!changed;a++)for(b=a+1;b<zones.length&&!changed;b++){
      var za=zones[a],zb=zones[b],join=false;
      for(var ma=0;ma<za.members.length;ma++)for(var mb=0;mb<zb.members.length;mb++){var aa=za.members[ma],bb=zb.members[mb];if(aa.route===bb.route&&Math.max(aa.start,bb.start)-Math.min(aa.end,bb.end)<52)join=true;}
      if(join){for(mb=0;mb<zb.members.length;mb++){bb=zb.members[mb];var found=null;for(ma=0;ma<za.members.length;ma++)if(za.members[ma].route===bb.route)found=za.members[ma];if(found){found.start=Math.min(found.start,bb.start);found.end=Math.max(found.end,bb.end);}else za.members.push(bb);}if(zb.kind==='intersection')za.kind='intersection';zones.splice(b,1);changed=true;}
    }}
    zones.forEach(function(zone,index){zone.id='flow-'+(index+1);zone.members.forEach(function(member){if(member.start<150)member.start=0;if(member.route.track.length-member.end<150)member.end=member.route.track.length;member.zone=zone;member.route.gates.push(member);});});
    routes.forEach(function(route){route.gates.sort(function(a,b){return a.start-b.start;});});
  };
  CorevoNeighborhood.prototype._nextGate=function(a){
    var gates=a.route.gates,half=a.length*.5+4,best=null,nearest=Infinity;
    for(var i=0;i<gates.length;i++){var g=gates[i],exit=a.direction>0?g.end+half:g.start-half,remaining=(exit-a.distance)*a.direction;if(remaining>=-.001&&remaining<nearest){nearest=remaining;best=g;}}
    return best;
  };
  CorevoNeighborhood.prototype._exitClear=function(a,g){
    var exit=a.direction>0?g.end+a.length*.5+4:g.start-a.length*.5-4;
    for(var i=0;i<this.roadActors.length;i++){var b=this.roadActors[i];if(b!==a&&b.route===a.route&&b.direction===a.direction&&(b.distance-a.distance)*a.direction>0&&(b.distance-exit)*a.direction<(a.length+b.length)*.5+5)return false;}
    return true;
  };
  CorevoNeighborhood.prototype._junctionStep=function(){
    var zones=this.junctions,road=this.roadActors,i,j,a,z;
    for(i=0;i<road.length;i++){a=road[i];a.gate=this._nextGate(a);a.gateDistance=a.gate?((a.direction>0?a.gate.start-a.length*.5-4:a.gate.end+a.length*.5+4)-a.distance)*a.direction:Infinity;}
    for(i=0;i<zones.length;i++){
      z=zones[i];if(z.owner){var owner=z.owner;if(!owner.enabled||!owner.gate||owner.gate.zone!==z)z.owner=null;else if(owner.gateDistance>0){if(!this._exitClear(owner,owner.gate))z.owner=null;for(j=0;j<road.length&&z.owner;j++){a=road[j];if(a!==owner&&a.route===owner.route&&a.direction===owner.direction&&a.gate===owner.gate&&(a.distance-owner.distance)*owner.direction>0){z.owner=null;break;}}}}
      for(j=z.queue.length-1;j>=0;j--){a=z.queue[j];if(!a.enabled||!a.gate||a.gate.zone!==z)z.queue.splice(j,1);}
    }
    for(i=0;i<road.length;i++){
      a=road[i];if(a.gate){z=a.gate.zone;if(a.gateDistance<=75&&z.owner!==a&&z.queue.indexOf(a)<0)z.queue.push(a);}
    }
    for(i=0;i<zones.length;i++){z=zones[i];if(z.owner)continue;for(var q=0;q<z.queue.length;q++){a=z.queue[q];var front=true;for(j=0;j<road.length;j++){var lead=road[j];if(lead!==a&&lead.route===a.route&&lead.direction===a.direction&&lead.gate===a.gate&&(lead.distance-a.distance)*a.direction>0){front=false;break;}}if(front&&this._exitClear(a,a.gate)){z.owner=a;z.queue.splice(q,1);break;}}}
  };
  CorevoNeighborhood.prototype._tryRoadPose=function(a,distance,direction){
    var oldDistance=a.distance,oldDirection=a.direction;a.distance=distance;a.direction=direction;this._locateBus(a);
    for(var i=0;i<this.roadActors.length;i++){var other=this.roadActors[i];if(other!==a&&bodyOverlap(a,other,.04)){a.distance=oldDistance;a.direction=oldDirection;this._locateBus(a);return false;}}
    return true;
  };
  CorevoNeighborhood.prototype._seedActors=function(){
    this.route=track(this.data.route.path);this._configureTraffic();this.busActors.length=0;this.carActors.length=0;this.peopleActors.length=0;this.cycleActors.length=0;this.particles.length=0;this.freshActors=true;
    var self=this;this.stops=(this.data.stops||[]).map(function(s){return {id:s.id,label:s.label||s.name||s.id,distance:nearestDistance(self.route,s.x,s.y)};});this.stops.sort(function(a,b){return a.distance-b.distance;});
    var context=this.ctx;context.save();context.font='600 11px Arial, sans-serif';
    this.hitPoints=(this.data.stops||[]).map(function(stop,index){var label=stop.label||stop.name||('Hållplats '+(index+1));return {id:stop.id,type:'stop',x:0,y:0,radius:21,label:label,labelWidth:Math.min(190,context.measureText(label).width+22),labelX:0,labelY:0};});
    this.homeLabelWidth=Math.min(180,context.measureText(this.data.home.label||'Mitt hem').width+25);context.restore();
    if(this.options.buses&&this.route.length>1)for(var i=0;i<3;i++){
      var bus={id:'bus-'+(i+1),kind:'bus',enabled:false,route:this.roadRoutes[0],distance:this.route.length*([.15,.66,.41][i]),direction:i===1?-1:1,speed:0,cruiseSpeed:i?32:35,length:33.75,width:7,height:12.15,lane:3.6,x:0,y:0,ux:1,uy:0,routeX:0,routeY:0,fade:1,entry:1,depth:0,state:'driving',stopId:null,nextStopIndex:0,dwellRemaining:0,departingRemaining:0,doorFraction:0,dwellDuration:i?4.8:4.2,color:i?'#d2b17a':'#b8d1b8',lookA:{},lookB:{},sample:{}};
      bus.nextStopIndex=this._findNextStop(bus);
      this._locateBus(bus);this.busActors.push(bus);
    }
    var carColors=['#9aaea5','#b58770','#c4b797','#6d9294','#b6bea7','#8c8d84','#b29d7e'];
    if(this.route.length>1)for(var ci=0;ci<16;ci++){
      var roadRoute=this.roadRoutes[ci%this.roadRoutes.length];
      var car={id:'car-'+(ci+1),kind:'car',enabled:false,route:roadRoute,distance:roadRoute.track.length*((ci*.137+.31)%1),direction:Math.floor(ci/this.roadRoutes.length)%2?-1:1,speed:0,cruiseSpeed:roadRoute.speed+(ci%3)*1.2,length:16,width:5.2,height:5.4,lane:roadRoute.lane,x:0,y:0,ux:1,uy:0,routeX:0,routeY:0,fade:1,entry:1,depth:0,state:'driving',color:carColors[ci%carColors.length],lookA:{},lookB:{},sample:{}};
      this._locateBus(car);this.carActors.push(car);
    }
    var paths=this.data.pedestrianPaths||[],colors=['#dac49a','#ab8067','#a5b49b','#c4a65f','#7c9c9b','#c5b0a0'];
    for(var p=0;p<Math.min(38,paths.length*6);p++){
      var path=track(paths[p%paths.length].path);if(path.length<1)continue;
      var actor={id:'person-'+(p+1),kind:'person',track:path,distance:path.length*((p*.217+.13)%1),direction:p%2?-1:1,speed:6.1+(p%3)*.65,x:0,y:0,phase:p*1.8,walking:true,pauseRemaining:0,nextPause:7+p*1.3,pauseDuration:.8+(p%3)*.35,umbrella:p%3!==0,color:colors[p%colors.length],depth:0,sample:{}};
      sample(path,actor.distance,actor.sample);actor.x=actor.sample.x;actor.y=actor.sample.y;this.peopleActors.push(actor);
    }
    var wide=(this.data.paths||[]).filter(function(p){return p.width>=8;});
    for(var cy=0;cy<Math.min(8,wide.length*2);cy++){
      var cyclingTrack=track(wide[cy%wide.length].path);if(cyclingTrack.length<1)continue;
      var cyclist={id:'cycle-'+(cy+1),kind:'cyclist',pathId:wide[cy%wide.length].id,track:cyclingTrack,distance:cyclingTrack.length*((.18+cy*.113)%1),direction:cy%2?-1:1,speed:13+(cy%3)*1.4,x:0,y:0,ux:1,uy:0,phase:cy,fade:1,color:colors[(cy+2)%colors.length],depth:0,sample:{},lookA:{},lookB:{}};
      this._locateCycle(cyclist);this.cycleActors.push(cyclist);
    }
    var seed=87119;function random(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
    for(var part=0;part<48;part++)this.particles.push({x:random(),y:random(),speed:.7+random()*.7,phase:random()*Math.PI*2});
  };
  CorevoNeighborhood.prototype._findNextStop=function(bus){var i;if(bus.direction>0){for(i=0;i<this.stops.length;i++)if(this.stops[i].distance>bus.distance+.01)return i;return this.stops.length;}for(i=this.stops.length-1;i>=0;i--)if(this.stops[i].distance<bus.distance-.01)return i;return -1;};
  CorevoNeighborhood.prototype._syncBudget=function(){
    var row=BUDGETS[this.options.quality==='balanced'?'balanced':'eco'][this.options.activity],o=this.options,b=this.budget;
    b.buses=o.buses?Math.min(row[0],this.busActors.length):0;b.cars=o.traffic?Math.min(row[1],this.carActors.length):0;b.people=o.people?Math.min(row[2],this.peopleActors.length):0;b.cyclists=o.cyclists?Math.min(row[3],this.cycleActors.length):0;b.particles=o.weather==='clear'?0:Math.min(row[4],this.particles.length);
    var roads=this.roadActors,pending=[],i,a;roads.length=0;
    // Keep existing traffic in place. Reintroduced buses and cars find a free gap around every survivor.
    var pools=[this.busActors,this.carActors],counts=[b.buses,b.cars];
    for(var pool=0;pool<pools.length;pool++)for(i=0;i<pools[pool].length;i++){a=pools[pool][i];var was=a.enabled;a.enabled=i<counts[pool];if(a.enabled){if(was)roads.push(a);else pending.push(a);}}
    for(i=0;i<pending.length;i++){
      a=pending[i];var moved=false;
      for(var attempt=0;attempt<160;attempt++){
        this._locateBus(a);var safe=true;
        for(var g=0;g<a.route.gates.length;g++){var gate=a.route.gates[g];if(a.distance>=gate.start-a.length*.5-8&&a.distance<=gate.end+a.length*.5+8){safe=false;break;}}
        for(var j=0;j<roads.length&&safe;j++)if((roads[j].route===a.route&&roads[j].direction===a.direction&&Math.abs(roads[j].distance-a.distance)<(roads[j].length+a.length)*.5+32)||bodyOverlap(a,roads[j],1)){safe=false;break;}
        if(safe)break;a.distance=(a.distance+47)%a.route.track.length;moved=true;
      }
      if(!safe){a.enabled=false;continue;}
      a.entry=this.freshActors||!this._allowed()?1:0;a.speed=0;
      if(moved){a.state='driving';if(a.kind==='bus'){a.stopId=null;a.dwellRemaining=0;a.departingRemaining=0;a.doorFraction=0;a.nextStopIndex=this._findNextStop(a);}}
      this._locateBus(a);roads.push(a);
    }
    b.buses=0;b.cars=0;for(i=0;i<roads.length;i++)if(roads[i].kind==='bus')b.buses++;else b.cars++;
    this._junctionStep();this.freshActors=false;
  };
  CorevoNeighborhood.prototype._locateBus=function(bus){
    var route=bus.route.track;sample(route,bus.distance,bus.sample);sample(route,bus.distance-11,bus.lookA);sample(route,bus.distance+11,bus.lookB);
    var dx=bus.lookB.x-bus.lookA.x,dy=bus.lookB.y-bus.lookA.y,length=Math.sqrt(dx*dx+dy*dy)||1;
    bus.ux=dx/length*bus.direction;bus.uy=dy/length*bus.direction;bus.routeX=bus.sample.x;bus.routeY=bus.sample.y;
    // Two lanes stay within the illustrated road corridor; the route itself remains an open polyline.
    bus.x=bus.routeX-bus.uy*bus.lane;bus.y=bus.routeY+bus.ux*bus.lane;bus.fade=clamp(Math.min(bus.distance,route.length-bus.distance)/34,0,1)*bus.entry;
  };
  CorevoNeighborhood.prototype._locateCycle=function(a){sample(a.track,a.distance,a.sample);sample(a.track,a.distance-3,a.lookA);sample(a.track,a.distance+3,a.lookB);var dx=a.lookB.x-a.lookA.x,dy=a.lookB.y-a.lookA.y,l=Math.sqrt(dx*dx+dy*dy)||1;a.ux=dx/l*a.direction;a.uy=dy/l*a.direction;a.x=a.sample.x-a.uy*1.6;a.y=a.sample.y+a.ux*1.6;a.fade=clamp(Math.min(a.distance,a.track.length-a.distance)/10,0,1);};
  CorevoNeighborhood.prototype._trafficStep=function(dt){
    this._junctionStep();var road=this.roadActors,i,j,a;for(i=0;i<road.length;i++){a=road[i];a.beforeDistance=a.distance;a.beforeDirection=a.direction;a.beforeSpeed=a.speed;}
    var weatherFactor=this.options.weather==='snow' ? .68 : this.options.weather==='rain' ? .84 : 1,brake=this.options.weather==='snow'?12:this.options.weather==='rain'?16:19;
    for(i=0;i<road.length;i++){
      a=road[i];a.entry=Math.min(1,a.entry+dt*1.5);
      if(a.kind==='bus'&&a.state==='dwelling'){
        a.speed=0;a.dwellRemaining=Math.max(0,a.dwellRemaining-dt);a.doorFraction=a.dwellRemaining>.55?Math.min(1,a.doorFraction+dt*3):Math.max(0,a.dwellRemaining/.55);
        if(a.dwellRemaining<=.000001){a.state='departing';a.departingRemaining=3;a.doorFraction=0;}
        this._locateBus(a);continue;
      }
      var endpoint=a.direction>0?a.route.track.length:0,remainingEnd=(endpoint-a.distance)*a.direction;
      if(remainingEnd<.001){
        var canTurn=true;
        for(j=0;j<road.length;j++){var outgoing=road[j];if(outgoing!==a&&outgoing.route===a.route&&outgoing.beforeDirection===-a.direction&&Math.abs(outgoing.beforeDistance-endpoint)<(outgoing.length+a.length)*.5+12){canTurn=false;break;}}
        a.speed=0;if(canTurn&&this._tryRoadPose(a,a.distance,-a.direction)){a.state='driving';if(a.kind==='bus'){a.stopId=null;a.nextStopIndex=this._findNextStop(a);}}else a.state='queued';continue;
      }
      var next=a.kind==='bus'?this.stops[a.nextStopIndex]:null,remaining=next?(next.distance-a.distance)*a.direction:Infinity;
      var wanted=a.cruiseSpeed*weatherFactor;
      if(next&&remaining>=0)wanted=Math.min(wanted,Math.sqrt(Math.max(0,2*brake*remaining)));
      var lead=null,gap=Infinity;
      for(j=0;j<road.length;j++){var other=road[j],ahead=(other.beforeDistance-a.beforeDistance)*a.beforeDirection;if(other!==a&&other.route===a.route&&other.beforeDirection===a.beforeDirection&&ahead>0&&ahead<gap){lead=other;gap=ahead;}}
      var free=lead?gap-(a.length+lead.length)*.5:Infinity;
      if(lead)wanted=Math.min(wanted,Math.max(0,lead.beforeSpeed+(free-7)/.8),Math.sqrt(Math.max(0,2*brake*(free-5))));
      var yielding=a.gate&&a.gate.zone.owner!==a;if(yielding)wanted=Math.min(wanted,Math.sqrt(Math.max(0,2*brake*a.gateDistance)));
      var acceleration=a.kind==='bus'?9:12,newSpeed=wanted>a.speed?Math.min(wanted,a.speed+acceleration*dt):Math.max(wanted,a.speed-brake*dt);
      var travel=(a.speed+newSpeed)*.5*dt;
      if(lead&&travel>Math.max(0,free-5)){travel=Math.max(0,free-5);newSpeed=Math.min(newSpeed,travel/dt);}
      if(yielding&&travel>Math.max(0,a.gateDistance)){travel=Math.max(0,a.gateDistance);newSpeed=Math.min(newSpeed,travel/dt);}
      if(next&&remaining>=0&&travel>=remaining-.001){
        if(!this._tryRoadPose(a,next.distance,a.direction)){a.speed=0;a.state='queued';continue;}
        a.speed=0;a.state='dwelling';a.stopId=next.id;a.dwellRemaining=a.dwellDuration;a.doorFraction=0;a.nextStopIndex+=a.direction;continue;
      }
      travel=Math.min(travel,remainingEnd);if(!this._tryRoadPose(a,a.distance+travel*a.direction,a.direction)){a.speed=0;a.state='queued';continue;}a.speed=newSpeed;
      if(a.kind==='bus'){
        a.departingRemaining=Math.max(0,a.departingRemaining-dt);a.doorFraction=0;
        if((lead&&free<45||yielding&&a.gateDistance<45)&&a.speed<a.cruiseSpeed*.45){a.state='queued';if(a.departingRemaining<=0)a.stopId=null;}
        else if(a.departingRemaining>0)a.state='departing';
        else {a.stopId=null;a.state=next&&remaining<80?'approaching':'driving';}
      }else a.state=(lead&&free<40||yielding&&a.gateDistance<40)&&a.speed<15?'queued':'driving';
    }
  };
  CorevoNeighborhood.prototype._lifeStep=function(dt){
    var i,a;
    for(i=0;i<this.budget.people;i++){
      a=this.peopleActors[i];if(a.pauseRemaining>0){a.pauseRemaining=Math.max(0,a.pauseRemaining-dt);a.walking=false;continue;}
      a.walking=true;a.nextPause-=dt;
      if(a.nextPause<=0){a.pauseRemaining=a.pauseDuration;a.nextPause=12+(i%5)*3;a.walking=false;continue;}
      a.distance+=a.speed*a.direction*dt;
      if(a.distance>a.track.length){a.distance=a.track.length;a.direction=-1;a.pauseRemaining=1.1+a.pauseDuration;}if(a.distance<0){a.distance=0;a.direction=1;a.pauseRemaining=1.1+a.pauseDuration;}
      sample(a.track,a.distance,a.sample);a.x=a.sample.x;a.y=a.sample.y;a.phase+=dt*6;
    }
    for(i=0;i<this.budget.cyclists;i++){a=this.cycleActors[i];a.distance+=a.speed*a.direction*dt*(this.options.weather==='snow' ? .7 : this.options.weather==='rain' ? .85 : 1);if(a.distance>a.track.length){a.distance=2*a.track.length-a.distance;a.direction=-1;}if(a.distance<0){a.distance=-a.distance;a.direction=1;}a.phase+=dt*8;this._locateCycle(a);}
  };
  CorevoNeighborhood.prototype._update=function(dt){
    if(!finite(dt)||dt<=0)return;this.sim+=dt;var k=1-Math.exp(-dt*4.6),v=this.view,t=this.target;v.x=mix(v.x,t.x,k);v.y=mix(v.y,t.y,k);v.zoom=mix(v.zoom,t.zoom,k);v.userZoom=mix(v.userZoom,t.userZoom,k);
    if(Math.abs(v.x-t.x)<.02&&Math.abs(v.y-t.y)<.02&&Math.abs(v.zoom-t.zoom)<.00005&&Math.abs(v.userZoom-t.userZoom)<.00005)this._settleCamera();
    // Rendering frequency never changes simulation speed. Small steps prevent skipping a stop or a queued vehicle.
    var remaining=dt;while(remaining>.000001){var step=Math.min(.05,remaining);this._trafficStep(step);this._lifeStep(step);remaining-=step;}
  };

  CorevoNeighborhood.prototype._groundTransform=function(c){var p=this.projection;c.transform(p.a,p.b,p.c,p.d,p.x,p.y);};
  CorevoNeighborhood.prototype._build=function(){
    this._releaseCache();this.base=createCanvas(this.logicalWidth,this.logicalHeight);var c=this.base.getContext('2d'),data=this.data,p=this.paint,self=this;
    var edges=[[0,0],[data.bounds.width,0],[data.bounds.width,data.bounds.height],[0,data.bounds.height]];
    polygon(c,edges.map(function(v){return self._point(v[0],v[1],-7);}),p.dark>.2?'#263e37':'#465c4b');
    c.save();this._groundTransform(c);modelPath(c,edges,true);c.clip();c.fillStyle=p.ground;c.fillRect(0,0,data.bounds.width,data.bounds.height);
    (data.greens||[]).forEach(function(g,index){
      modelPath(c,g.polygon,true);c.fillStyle=self.options.weather==='snow'?p.park:g.color?shade(g.color,p.dark):p.park;c.fill();
      if(g.type==='court'||g.type==='construction'){
        c.save();modelPath(c,g.polygon,true);c.clip();var xs=g.polygon.map(function(v){return v[0];}),ys=g.polygon.map(function(v){return v[1];}),x=Math.min.apply(null,xs),y=Math.min.apply(null,ys),w=Math.max.apply(null,xs)-x,h=Math.max.apply(null,ys)-y;
        if(g.type==='court'){c.strokeStyle='rgba(230,223,189,.48)';c.lineWidth=2;c.strokeRect(x+12,y+12,w-24,h-24);c.beginPath();c.moveTo(x+w*.5,y+12);c.lineTo(x+w*.5,y+h-12);c.stroke();c.beginPath();c.ellipse(x+w*.5,y+h*.5,Math.min(22,w*.18),Math.min(22,h*.18),0,0,Math.PI*2);c.stroke();}
        else {c.fillStyle=shade('#b2aa93',p.dark);for(var gx=x+10;gx<x+w;gx+=32)for(var gy=y+8;gy<y+h;gy+=29){c.fillRect(gx,gy,24,21);}c.strokeStyle='rgba(66,77,65,.24)';c.lineWidth=2;for(gx=x+6;gx<x+w;gx+=32){c.beginPath();c.moveTo(gx,y);c.lineTo(gx,y+h);c.stroke();}}
        c.restore();
      }
    });
    (data.paths||[]).forEach(function(path){modelPath(c,path.path,false);c.lineCap='round';c.lineJoin='round';c.strokeStyle=shade('#c0b59c',p.dark);c.lineWidth=path.width||9;c.stroke();});
    (data.roads||[]).forEach(function(road){
      modelPath(c,road.path,false);c.lineCap='round';c.lineJoin='round';c.lineWidth=(road.width||28)+13;c.strokeStyle=p.walk;c.stroke();
      c.lineWidth=(road.width||28)+2;c.strokeStyle=p.edge;c.stroke();c.lineWidth=road.width||28;c.strokeStyle=p.road;c.stroke();
      if((road.width||28)>=25){c.setLineDash([11,14]);c.lineWidth=1.1;c.strokeStyle='rgba(221,216,186,.42)';c.stroke();c.setLineDash([]);}
    });
    if(this.options.weather==='rain'){
      (data.roads||[]).forEach(function(road,index){var rt=track(road.path),pt={};for(var puddle=0;puddle<3;puddle++){sample(rt,rt.length*(.17+puddle*.29),pt);c.save();c.translate(pt.x,pt.y);c.rotate(Math.atan2(pt.uy,pt.ux));ellipse(c,0,(road.width||28)*.25,10+(index%3)*3,2,'rgba(155,184,174,.17)');c.restore();}});
    }
    if(this.options.details){
      (data.crossings||[]).forEach(function(crossing){c.save();c.translate(crossing.x,crossing.y);c.rotate((crossing.angle||0)*Math.PI/180);c.fillStyle=self.options.weather==='snow'?'rgba(207,211,192,.35)':'rgba(222,220,191,.7)';for(var stripe=-7;stripe<8;stripe+=3)c.fillRect(stripe,-crossing.width*.43,1.6,crossing.width*.86);c.restore();});
      if(p.lit)(data.furniture||[]).forEach(function(f){if(f.type!=='lamp')return;var light=c.createRadialGradient(f.x,f.y,1,f.x,f.y,26);light.addColorStop(0,self.options.weather==='rain'?'rgba(240,189,105,.24)':'rgba(240,189,105,.13)');light.addColorStop(1,'rgba(240,189,105,0)');c.fillStyle=light;c.fillRect(f.x-26,f.y-26,52,52);});
    }
    if(this.options.routeVisible){modelPath(c,data.route.path,false);c.lineCap='round';c.lineJoin='round';c.lineWidth=(data.route.width||5)+6;c.strokeStyle='rgba(50,61,52,.35)';c.stroke();c.lineWidth=data.route.width||5;c.strokeStyle='#d4896d';c.stroke();c.lineWidth=1.1;c.strokeStyle='rgba(255,211,155,.58)';c.stroke();}
    // Shadows remain on the ground, so all visible facades keep their actual footprint.
    data.buildings.forEach(function(b){var poly=b.polygon,h=b.height*.43;c.beginPath();c.moveTo(poly[0][0],poly[0][1]);for(var i=1;i<poly.length;i++)c.lineTo(poly[i][0],poly[i][1]);for(i=poly.length-1;i>=0;i--)c.lineTo(poly[i][0]+h,poly[i][1]+h*.5);c.closePath();c.fillStyle=p.shadow;c.fill();});
    var home=data.home;var glow=c.createRadialGradient(home.x,home.y,3,home.x,home.y,78);glow.addColorStop(0,'rgba(242,185,105,.25)');glow.addColorStop(1,'rgba(242,185,105,0)');c.fillStyle=glow;c.fillRect(home.x-78,home.y-78,156,156);
    c.restore();
    if(this.options.labels)this._streetLabels(c);
    data.buildings.forEach(function(b){self._buildingSprite(b);});
    (data.trees||[]).forEach(function(tree,index){self._treeSprite(tree,index);});
    if(this.options.details)(data.furniture||[]).forEach(function(f){self._furnitureSprite(f);});
    this.sprites.sort(depthOrder);this.stats.staticBuilds++;
  };
  CorevoNeighborhood.prototype._streetLabels=function(c){
    var self=this;(this.data.roads||[]).forEach(function(road){
      if(!road.name||road.path.length<2)return;var path=track(road.path),middle={},left={},right={};sample(path,path.length*.47,middle);sample(path,path.length*.47-40,left);sample(path,path.length*.47+40,right);
      var a=self._point(left.x,left.y,0),b=self._point(right.x,right.y,0),p=self._point(middle.x,middle.y,0),angle=Math.atan2(b.y-a.y,b.x-a.x);if(angle>Math.PI*.5||angle<-Math.PI*.5)angle+=Math.PI;
      c.save();c.translate(p.x,p.y);c.rotate(angle);c.textAlign='center';c.textBaseline='middle';c.font='500 8px Arial, sans-serif';c.lineWidth=3;c.strokeStyle=rgba('#324744',.65);c.strokeText(road.name,0,-2);c.fillStyle='rgba(239,229,202,.78)';c.fillText(road.name,0,-2);c.restore();
    });
  };
  CorevoNeighborhood.prototype._sprite=function(points,depth,draw,pad){
    var left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;pad=pad||4;
    for(var i=0;i<points.length;i++){left=Math.min(left,points[i].x);right=Math.max(right,points[i].x);top=Math.min(top,points[i].y);bottom=Math.max(bottom,points[i].y);}
    left=Math.floor(left-pad);top=Math.floor(top-pad);right=Math.ceil(right+pad);bottom=Math.ceil(bottom+pad);
    var image=createCanvas(right-left,bottom-top),c=image.getContext('2d');c.translate(-left,-top);draw(c);this.sprites.push({canvas:image,x:left,y:top,depth:depth});
  };
  CorevoNeighborhood.prototype._buildingSprite=function(b){
    var self=this,pts=[],h=b.height,rise=b.roof==='pitched'?12:3,mid=center(b.polygon);
    b.polygon.forEach(function(v){pts.push(self._point(v[0],v[1],0));pts.push(self._point(v[0],v[1],h+rise));});
    this._sprite(pts,this._depth(mid.x,mid.y),function(c){self._building(c,b);},5);
  };
  CorevoNeighborhood.prototype._building=function(c,b){
    var self=this,poly=b.polygon,h=b.height,map=this.projection.quarter===4,p=this.paint,home=b.id===this.data.home.buildingId||b.home,base=b.color||'#b9b4a0',roof=this.options.weather==='snow'?'#d4dccc':b.roofColor||'#a88771',winding=area(poly)>=0?1:-1;
    var faces=[];
    if(!map)for(var i=0;i<poly.length;i++){
      var a=poly[i],n=poly[(i+1)%poly.length],dx=n[0]-a[0],dy=n[1]-a[1];
      if(this._depthVector(dy*winding,-dx*winding)>0)faces.push({a:a,b:n,length:Math.sqrt(dx*dx+dy*dy),depth:this._depth((a[0]+n[0])*.5,(a[1]+n[1])*.5),shade:Math.abs(dx)>Math.abs(dy) ? .03 : .17});
    }
    faces.sort(depthOrder);
    if(b.construction){
      faces.forEach(function(face){polygon(c,[self._point(face.a[0],face.a[1],0),self._point(face.b[0],face.b[1],0),self._point(face.b[0],face.b[1],h),self._point(face.a[0],face.a[1],h)],shade('#858b7b',p.dark));});
      var foundation=poly.map(function(v){return self._point(v[0],v[1],h);});polygon(c,foundation,shade(base,p.dark*.65),shade('#777f6e',p.dark),.8);
      c.save();polygon(c,foundation,null);c.clip();var minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;foundation.forEach(function(v){minX=Math.min(minX,v.x);minY=Math.min(minY,v.y);maxX=Math.max(maxX,v.x);maxY=Math.max(maxY,v.y);});c.strokeStyle='rgba(76,88,69,.19)';c.lineWidth=.7;c.beginPath();for(var hatch=minX-(maxY-minY);hatch<maxX;hatch+=11){c.moveTo(hatch,minY);c.lineTo(hatch+maxY-minY,maxY);}c.stroke();c.restore();return;
    }
    faces.forEach(function(face){
      var a=face.a,n=face.b,dx=n[0]-a[0],dy=n[1]-a[1],length=face.length;
      function at(t,z){return self._point(a[0]+dx*t,a[1]+dy*t,z);}
      polygon(c,[at(0,0),at(1,0),at(1,h),at(0,h)],shade(base,Math.min(.6,p.dark+face.shade)));
      polygon(c,[at(0,0),at(1,0),at(1,4),at(0,4)],shade('#697c6a',p.dark));
      line(c,at(0,h-2),at(1,h-2),home?'#dab587':shade('#e1d4b5',p.dark),1.3);
      var rows=Math.max(1,Math.floor((h-6)/11)),cols=Math.max(1,Math.floor(length/19));
      if(h<13||length<13)return;
      for(var row=0;row<rows;row++)for(var col=0;col<cols;col++){
        var u=(col+.5)/cols,ww=Math.min(8/length,.55/cols),z=6.5+row*11,hh=Math.min(7,h-z-5);if(hh<2)continue;
        var lit=p.lit&&((col+row*3+String(b.id).length)%5!==1),color=lit?'#d8bd86':shade('#52716c',p.dark*.5);
        polygon(c,[at(u-ww*.5,z),at(u+ww*.5,z),at(u+ww*.5,z+hh),at(u-ww*.5,z+hh)],color);
        line(c,at(u-ww*.57,z-.7),at(u+ww*.57,z-.7),shade('#d3cab0',p.dark),.7);
        if(length>65&&row>0&&col%3===1){line(c,at(u-ww*.72,z+1),at(u+ww*.72,z+1),shade('#758473',p.dark),1.4);}
      }
    });
    var roofPoints=poly.map(function(v){return self._point(v[0],v[1],h);});
    polygon(c,roofPoints,shade(roof,p.dark*.6),home?'#e6bb7c':shade('#596f61',p.dark),home?1.9:.9);
    if(b.roof==='pitched'&&poly.length===4&&!map){
      var edge0=Math.hypot(poly[1][0]-poly[0][0],poly[1][1]-poly[0][1]),edge1=Math.hypot(poly[2][0]-poly[1][0],poly[2][1]-poly[1][1]),v=poly;
      if(edge1>edge0)v=[poly[1],poly[2],poly[3],poly[0]];
      var r0=[(v[0][0]+v[3][0])*.5,(v[0][1]+v[3][1])*.5],r1=[(v[1][0]+v[2][0])*.5,(v[1][1]+v[2][1])*.5],rise=Math.min(11,Math.hypot(v[3][0]-v[0][0],v[3][1]-v[0][1])*.18);
      var roofs=[{v:[v[0],v[1],r1,r0],z:[h,h,h+rise,h+rise],depth:this._depth((v[0][0]+v[1][0])*.5,(v[0][1]+v[1][1])*.5),fill:shade(roof,p.dark*.6)},
        {v:[v[3],v[2],r1,r0],z:[h,h,h+rise,h+rise],depth:this._depth((v[3][0]+v[2][0])*.5,(v[3][1]+v[2][1])*.5),fill:shade(roof,Math.min(.6,p.dark*.6+.16))}];
      roofs.sort(depthOrder);roofs.forEach(function(face){polygon(c,face.v.map(function(pt,index){return self._point(pt[0],pt[1],face.z[index]);}),face.fill);});
      [[v[0],v[3],r0],[v[1],v[2],r1]].forEach(function(end){var d0=self._depth(end[0][0],end[0][1]),d1=self._depth(end[1][0],end[1][1]);if((d0+d1)*.5>=self._depth(center(poly).x,center(poly).y))polygon(c,[self._point(end[0][0],end[0][1],h),self._point(end[1][0],end[1][1],h),self._point(end[2][0],end[2][1],h+rise)],shade(base,p.dark+.08));});
      line(c,this._point(r0[0],r0[1],h+rise),this._point(r1[0],r1[1],h+rise),home?'#ebc292':shade('#d6ac86',p.dark),1.2);
      for(var tile=.09;tile<1;tile+=.09)line(c,this._point(mix(v[0][0],v[1][0],tile),mix(v[0][1],v[1][1],tile),h+.3),this._point(mix(r0[0],r1[0],tile),mix(r0[1],r1[1],tile),h+rise+.3),'rgba(68,57,49,.16)',.6);
    }else{
      var mid=center(poly);if(inside(mid.x,mid.y,poly)&&b.roof!=='pitched'){
        var panel=[[mid.x-11,mid.y-8],[mid.x+11,mid.y-8],[mid.x+11,mid.y+8],[mid.x-11,mid.y+8]];
        if(panel.every(function(v){return inside(v[0],v[1],poly);})){polygon(c,panel.map(function(v){return self._point(v[0],v[1],h+1);}),shade('#526f70',p.dark));line(c,this._point(mid.x,mid.y-8,h+1.2),this._point(mid.x,mid.y+8,h+1.2),'#8fa7a0',.65);}
      }
    }
  };
  CorevoNeighborhood.prototype._treeSprite=function(tree,index){
    var self=this,r=clamp(tree.r||13,5,35),p=this._point(tree.x,tree.y,0),top=this._point(tree.x,tree.y,r*1.9),map=this.projection.quarter===4,radius=r*UNIT;
    var bounds=[{x:p.x-radius*1.2,y:p.y-radius*.45},{x:p.x+radius*1.2,y:p.y+radius*.55},{x:top.x-radius*1.2,y:top.y-radius*1.1},{x:top.x+radius*1.2,y:top.y+radius}];
    this._sprite(bounds,this._depth(tree.x,tree.y),function(c){
      var dark=shade(index%3?'#6e8a66':'#78916b',self.paint.dark),light=shade(index%3?'#9da97b':'#a5b18a',self.paint.dark);
      ellipse(c,p.x+3,p.y+2,radius,radius*.43,'rgba(21,44,33,.16)');
      if(!map)line(c,p,{x:top.x,y:top.y+radius*.4},shade('#77775d',self.paint.dark),Math.max(1.2,radius*.13));
      ellipse(c,top.x,top.y,radius*.94,radius*(map?1:1.12),dark);
      ellipse(c,top.x-radius*.35,top.y-radius*.32,radius*.67,radius*.7,light);
      ellipse(c,top.x+radius*.43,top.y+radius*.1,radius*.57,radius*.71,light);
      if(self.options.weather==='snow'){ellipse(c,top.x-radius*.24,top.y-radius*.65,radius*.66,radius*.25,shade('#d9e1d0',self.paint.dark*.4));ellipse(c,top.x+radius*.54,top.y-radius*.18,radius*.4,radius*.18,shade('#cbd8c9',self.paint.dark*.4));}
    },4);
  };

  CorevoNeighborhood.prototype._orientedPoints=function(f,length,width){var angle=(f.angle||0)*Math.PI/180,ux=Math.cos(angle),uy=Math.sin(angle);return [[f.x-ux*length*.5+uy*width*.5,f.y-uy*length*.5-ux*width*.5],[f.x+ux*length*.5+uy*width*.5,f.y+uy*length*.5-ux*width*.5],[f.x+ux*length*.5-uy*width*.5,f.y+uy*length*.5+ux*width*.5],[f.x-ux*length*.5-uy*width*.5,f.y-uy*length*.5+ux*width*.5]];};
  CorevoNeighborhood.prototype._prism=function(c,points,height,wall,roof,z){var self=this;z=z||0;for(var i=0;i<points.length;i++){var a=points[i],b=points[(i+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1];if(this._depthVector(dy,-dx)>0)polygon(c,[this._point(a[0],a[1],z),this._point(b[0],b[1],z),this._point(b[0],b[1],z+height),this._point(a[0],a[1],z+height)],wall);}polygon(c,points.map(function(p){return self._point(p[0],p[1],z+height);}),roof);};
  CorevoNeighborhood.prototype._furnitureSprite=function(f){
    var self=this,length=f.length||12,width=f.width||5,height=f.height||8,points=this._orientedPoints(f,length,width),bounds=[];
    points.forEach(function(p){bounds.push(self._point(p[0],p[1],0));bounds.push(self._point(p[0],p[1],height+2));});
    this._sprite(bounds,this._depth(f.x,f.y),function(c){self._furniture(c,f);},f.type==='lamp'?18:5);
  };
  CorevoNeighborhood.prototype._furniture=function(c,f){
    var self=this,p=this.paint,length=f.length||12,width=f.width||5,height=f.height||8,points=this._orientedPoints(f,length,width),angle=(f.angle||0)*Math.PI/180,ux=Math.cos(angle),uy=Math.sin(angle),snow=this.options.weather==='snow';
    function at(along,side,z){return self._point(f.x+ux*along-uy*side,f.y+uy*along+ux*side,z);}
    if(f.type==='lamp'){
      line(c,at(0,0,0),at(0,0,height),shade('#77877a',p.dark),1.4);line(c,at(0,0,height),at(4,0,height+1),'#8c9987',1.1);
      var bulb=at(4,0,height+.5);line(c,{x:bulb.x-2,y:bulb.y},{x:bulb.x+2,y:bulb.y},p.lit?'#f4d69d':'#a9b7a1',1.7);
      if(p.lit){var glow=c.createRadialGradient(bulb.x,bulb.y,0,bulb.x,bulb.y,13);glow.addColorStop(0,'rgba(250,206,125,.33)');glow.addColorStop(1,'rgba(250,206,125,0)');c.fillStyle=glow;c.fillRect(bulb.x-13,bulb.y-13,26,26);}
    }else if(f.type==='bench'){
      this._prism(c,points,1,shade('#82745a',p.dark),snow?'#cdd7c4':shade('#c1a17a',p.dark),height*.42);
      for(var leg=-1;leg<=1;leg+=2){line(c,at(leg*length*.35,-width*.25,0),at(leg*length*.35,-width*.25,height*.42),'#425f50',1.3);line(c,at(leg*length*.35,width*.25,0),at(leg*length*.35,width*.25,height*.42),'#425f50',1.3);}
      polygon(c,[at(-length*.5,-width*.42,height*.5),at(length*.5,-width*.42,height*.5),at(length*.5,-width*.42,height),at(-length*.5,-width*.42,height)],shade('#ae916c',p.dark));
      for(var slat=-1;slat<=1;slat++)line(c,at(-length*.46,slat*width*.22,height*.44+1),at(length*.46,slat*width*.22,height*.44+1),'rgba(66,71,50,.3)',.6);
    }else if(f.type==='shelter'){
      for(var corner=0;corner<points.length;corner++)line(c,this._point(points[corner][0],points[corner][1],0),this._point(points[corner][0],points[corner][1],height),'#55746b',1.4);
      polygon(c,[at(-length*.5,-width*.5,1),at(length*.5,-width*.5,1),at(length*.5,-width*.5,height-1),at(-length*.5,-width*.5,height-1)],'rgba(121,163,153,.35)');
      this._prism(c,this._orientedPoints(f,length+2,width+2),1.4,'#738f7c',snow?'#d9dfcb':shade('#b2c2a6',p.dark),height);
      line(c,at(-length*.3,0,3),at(length*.3,0,3),shade('#c1a27d',p.dark),2.6);
    }else if(f.type==='bikeRack'){
      for(var rack=-length*.4;rack<=length*.4;rack+=length*.4){line(c,at(rack,-width*.4,0),at(rack,-width*.4,height),'#9eae97',1);line(c,at(rack,-width*.4,height),at(rack,width*.4,height),'#9eae97',1);line(c,at(rack,width*.4,height),at(rack,width*.4,0),'#9eae97',1);}
    }else if(f.type==='planter'){
      this._prism(c,points,height*.7,shade('#9a8061',p.dark),shade('#667b56',p.dark));var crown=at(0,0,height);ellipse(c,crown.x,crown.y,length*.36,width*.36,shade('#94a778',p.dark));if(snow)ellipse(c,crown.x,crown.y-1,length*.29,width*.18,'#d9e1cd');
    }
  };

  CorevoNeighborhood.prototype._person=function(c,a){
    var p=this._point(a.x,a.y,0),head=this._point(a.x,a.y,8),gait=a.walking?Math.sin(a.phase)*1.6:0,map=this.projection.quarter===4;
    ellipse(c,p.x+1,p.y+1,2.6,1.2,'rgba(13,35,27,.3)');
    if(map){ellipse(c,p.x,p.y,2.2,2.6,a.color);ellipse(c,p.x-.2,p.y-1,1.3,1.3,'#d7bc97');}
    else {
      var hip={x:p.x,y:p.y-3.5},kneeA={x:p.x-.7-gait*.6,y:p.y-1.8},kneeB={x:p.x+.7+gait*.6,y:p.y-1.8};
      line(c,hip,kneeA,'#314b48',1.1);line(c,kneeA,{x:p.x-1.1-gait,y:p.y},'#314b48',1.1);line(c,hip,kneeB,'#42574d',1.1);line(c,kneeB,{x:p.x+1.1+gait,y:p.y},'#42574d',1.1);
      line(c,hip,{x:head.x,y:head.y+2},a.color,2.7);line(c,{x:head.x-1,y:head.y+2},{x:p.x-1+gait,y:p.y-2.5},a.color,1);line(c,{x:head.x+1,y:head.y+2},{x:p.x+1-gait,y:p.y-2.5},a.color,1);ellipse(c,head.x,head.y,1.6,1.9,'#cbb08e');
    }
    if(this.options.weather==='rain'&&a.umbrella){var cover=this._point(a.x,a.y,10.7);line(c,{x:p.x+1,y:p.y-4},cover,'#a4ac98',.8);ellipse(c,cover.x,cover.y,4.5,map?4.5:2.8,shade(a.color,.1));line(c,{x:cover.x-4,y:cover.y},{x:cover.x+4,y:cover.y},'rgba(219,222,188,.45)',.5);}
  };
  CorevoNeighborhood.prototype._wheel=function(c,a,along,side,height,radius){
    var p=this._point(a.x+a.ux*along-a.uy*side,a.y+a.uy*along+a.ux*side,height),pr=this.projection;
    c.save();c.transform(pr.a*a.ux+pr.c*a.uy,pr.b*a.ux+pr.d*a.uy,0,-pr.height,p.x,p.y);ellipse(c,0,0,radius,radius,'#213b36');ellipse(c,0,0,radius*.4,radius*.4,'#b8c0aa');c.restore();
  };
  CorevoNeighborhood.prototype._bus=function(c,b){
    if(b.fade<=.01)return;var self=this,length=b.length,width=b.width,h=b.height,ux=b.ux,uy=b.uy,px=-uy,py=ux,map=this.projection.quarter===4;
    function corner(along,side,z){return self._point(b.x+ux*along+px*side,b.y+uy*along+py*side,z);}
    var roof=[corner(-length*.5,-width*.5,h),corner(length*.5,-width*.5,h),corner(length*.5,width*.5,h),corner(-length*.5,width*.5,h)];
    c.save();c.globalAlpha=b.fade;var p=this._point(b.x,b.y,0);ellipse(c,p.x+1,p.y+2,10,4,'rgba(13,31,31,.24)');
    if(!map){
      for(var side=-1;side<=1;side+=2)if(this._depthVector(px*side,py*side)>0){
        polygon(c,[corner(-length*.5,side*width*.5,1),corner(length*.5,side*width*.5,1),corner(length*.5,side*width*.5,h),corner(-length*.5,side*width*.5,h)],b.color);
        polygon(c,[corner(-length*.5+2,side*width*.5,h*.42),corner(length*.5-2,side*width*.5,h*.42),corner(length*.5-2,side*width*.5,h-1.2),corner(-length*.5+2,side*width*.5,h-1.2)],'#294d50');
        for(var division=-11;division<13;division+=5)line(c,corner(division,side*width*.5,h*.42),corner(division,side*width*.5,h-1.2),b.color,.8);
        line(c,corner(-length*.46,side*width*.5,3.6),corner(length*.46,side*width*.5,3.6),'#e3c688',1.2);
        if(side===1){var door=length*.28,open=b.doorFraction||0;polygon(c,[corner(door-2.2,side*width*.5,1.4),corner(door+2.2,side*width*.5,1.4),corner(door+2.2,side*width*.5,h-1.4),corner(door-2.2,side*width*.5,h-1.4)],open>.05?'#efcf8b':'#42665f');line(c,corner(door-open*1.7,side*width*.5,1.6),corner(door-open*1.7,side*width*.5,h-1.6),'#263e3a',.9);line(c,corner(door+open*1.7,side*width*.5,1.6),corner(door+open*1.7,side*width*.5,h-1.6),'#263e3a',.9);}
        for(var wheel=-1;wheel<=1;wheel+=2)this._wheel(c,b,wheel*length*.3,side*width*.5,2,2);
      }
      var front=this._depthVector(ux,uy)>0?1:-1;
      polygon(c,[corner(front*length*.5,-width*.5,1),corner(front*length*.5,width*.5,1),corner(front*length*.5,width*.5,h),corner(front*length*.5,-width*.5,h)],shade(b.color,.17));
      polygon(c,[corner(front*length*.5,-width*.35,h*.42),corner(front*length*.5,width*.35,h*.42),corner(front*length*.5,width*.35,h-1.2),corner(front*length*.5,-width*.35,h-1.2)],'#345b5b');
      if(this.paint.lit){var lamp=corner(front*length*.5,width*.3,2.7);ellipse(c,lamp.x,lamp.y,1.2,1,front>0?'#ffe1a6':'#d89568');}
    }
    polygon(c,roof,shade('#ddd3b1',this.paint.dark*.55),'#728d7b',.5);
    polygon(c,[corner(-4,-2,h+.1),corner(4,-2,h+.1),corner(4,2,h+.1),corner(-4,2,h+.1)],'#9eae95');
    if(b.state==='dwelling'){var indicator=corner(length*.25,0,h+.5);ellipse(c,indicator.x,indicator.y,2.1,1.5,'#f7d18d');line(c,corner(length*.25,-2.6,h+.5),corner(length*.25,2.6,h+.5),'#f7d18d',1);}
    if(map){line(c,corner(length*.5-2,-width*.4,0),corner(length*.5-2,width*.4,0),'#315758',1.6);}
    c.restore();
  };
  CorevoNeighborhood.prototype._car=function(c,a){
    if(a.fade<=.01)return;var self=this,ux=a.ux,uy=a.uy,w=a.width,l=a.length;
    function at(along,side,z){return self._point(a.x+ux*along-uy*side,a.y+uy*along+ux*side,z);}
    c.save();c.globalAlpha=a.fade;var p=at(0,0,0);ellipse(c,p.x+1,p.y+1,6.8,2.6,'rgba(12,32,27,.26)');
    for(var side=-1;side<=1;side+=2)if(this._depthVector(-uy*side,ux*side)>0){
      polygon(c,[at(-l*.5,side*w*.5,.8),at(l*.5,side*w*.5,.8),at(l*.5,side*w*.5,3.4),at(-l*.5,side*w*.5,3.4)],a.color);
      if(this.projection.quarter!==4)for(var wheel=-5;wheel<=5;wheel+=10)this._wheel(c,a,wheel,side*w*.5,1.5,1.5);
      polygon(c,[at(-4,side*w*.4,3.4),at(4,side*w*.4,3.4),at(2.5,side*w*.35,5.4),at(-2.8,side*w*.35,5.4)],'#325853');
    }
    polygon(c,[at(-l*.5,-w*.5,3.4),at(l*.5,-w*.5,3.4),at(l*.5,w*.5,3.4),at(-l*.5,w*.5,3.4)],shade(a.color,.05));
    polygon(c,[at(-3,-w*.37,5.4),at(2.6,-w*.37,5.4),at(2.6,w*.37,5.4),at(-3,w*.37,5.4)],shade(a.color,.09));
    polygon(c,[at(2.6,-w*.37,5.4),at(4.2,-w*.42,3.5),at(4.2,w*.42,3.5),at(2.6,w*.37,5.4)],'#3e625d');
    if(this.paint.lit){var front=at(l*.5,0,2);line(c,{x:front.x-1,y:front.y},{x:front.x+1.5,y:front.y},'#e8d2a1',1.3);}
    c.restore();
  };
  CorevoNeighborhood.prototype._cyclist=function(c,a){
    if(a.fade<=.01)return;var self=this;function at(along,z){return self._point(a.x+a.ux*along,a.y+a.uy*along,z);}
    var rear=at(-3,2),front=at(3,2),seat=at(-1,5.2),pedal=at(0,2.5),bar=at(2.6,6),head=at(1,8.8),leg=Math.sin(a.phase)*1.3,map=this.projection.quarter===4;
    c.save();c.globalAlpha=a.fade;c.strokeStyle='#28473d';c.lineWidth=.8;
    [rear,front].forEach(function(w){c.beginPath();c.ellipse(w.x,w.y,map?1:1.6,map?1:2,0,0,Math.PI*2);c.stroke();});
    line(c,rear,seat,'#bfa77d',.8);line(c,seat,front,'#bfa77d',.8);line(c,rear,pedal,'#bfa77d',.8);line(c,pedal,front,'#bfa77d',.8);line(c,front,bar,'#849a7f',.7);
    line(c,seat,{x:pedal.x+leg,y:pedal.y},'#3e574a',1.1);line(c,seat,{x:head.x-.6,y:head.y+2},a.color,2);line(c,{x:head.x-.6,y:head.y+2},bar,a.color,.9);ellipse(c,head.x,head.y,1.4,1.7,'#d4b99a');ellipse(c,head.x,head.y-1,1.5,.8,shade(a.color,.1));c.restore();
  };
  CorevoNeighborhood.prototype._weather=function(c,w,h){
    var snow=this.options.weather==='snow',t=this.sim;c.save();c.strokeStyle='rgba(171,204,205,.3)';c.fillStyle='rgba(229,237,223,.63)';c.lineWidth=1;c.beginPath();
    for(var i=0;i<this.budget.particles;i++){var p=this.particles[i],x=(p.x*w+t*(snow?6:31)*p.speed)%w,y=(p.y*h+t*(snow?15:133)*p.speed)%h;if(snow){x+=Math.sin(t*.6+p.phase)*6;c.moveTo(x+1.2,y);c.arc(x,y,1+p.speed*.45,0,Math.PI*2);}else{c.moveTo(x,y);c.lineTo(x+3,y+10*p.speed);}}
    if(snow)c.fill();else c.stroke();c.restore();
  };

  CorevoNeighborhood.prototype._draw=function(){
    if(this.destroyed||!this.base||!this.cssWidth)return;var started=performance.now(),c=this.ctx,cw=this.canvas.width,ch=this.canvas.height,p=this.paint;
    var atmosphere=this.atmosphere;
    if(!atmosphere||atmosphere.width!==cw||atmosphere.height!==ch||atmosphere.paint!==p){var gradient=c.createLinearGradient(0,0,cw,ch);gradient.addColorStop(0,p.sky);gradient.addColorStop(1,p.bottom);var haze=c.createRadialGradient(cw*.54,ch*.44,0,cw*.54,ch*.44,cw*.7);haze.addColorStop(0,'rgba(173,184,145,.08)');haze.addColorStop(1,'rgba(0,0,0,0)');atmosphere=this.atmosphere={width:cw,height:ch,paint:p,gradient:gradient,haze:haze};}
    c.fillStyle=atmosphere.gradient;c.fillRect(0,0,cw,ch);c.fillStyle=atmosphere.haze;c.fillRect(0,0,cw,ch);
    var densityX=cw/this.cssWidth,densityY=ch/this.cssHeight,padding=this.options.insets,insetFactor=Math.min(1,this.cssHeight/700,this.cssHeight*.75/Math.max(1,padding.top+padding.bottom)),top=padding.top*insetFactor*densityY,bottom=padding.bottom*insetFactor*densityY,side=Math.min(padding.side,this.cssWidth*.25)*densityX;
    var availableW=Math.max(1,cw-side*2),availableH=Math.max(1,ch-top-bottom),scale=Math.min(availableW/this.bounds.width,availableH/this.bounds.height)*.96*this.view.zoom*this.view.userZoom;
    this.scale=scale;this.offsetX=cw*.5-this.view.x*scale;this.offsetY=top+availableH*.5-this.view.y*scale;
    c.save();c.translate(this.offsetX,this.offsetY);c.scale(scale,scale);c.drawImage(this.base,0,0);
    var left=-this.offsetX/scale,topEdge=-this.offsetY/scale,right=(cw-this.offsetX)/scale,bottomEdge=(ch-this.offsetY)/scale;
    var visible=this.visibleSprites;visible.length=0;var i,sprite;
    for(i=0;i<this.sprites.length;i++){sprite=this.sprites[i];if(sprite.x+sprite.canvas.width>=left&&sprite.x<=right&&sprite.y+sprite.canvas.height>=topEdge&&sprite.y<=bottomEdge)visible.push(sprite);}
    this.stats.visibleSprites=visible.length;this.stats.culledSprites=this.sprites.length-visible.length;
    var actors=this.actors;actors.length=0;var total=this.roadActors.length+this.budget.people+this.budget.cyclists,a,point;
    for(i=0;i<total;i++){
      a=i<this.roadActors.length?this.roadActors[i]:i<this.roadActors.length+this.budget.people?this.peopleActors[i-this.roadActors.length]:this.cycleActors[i-this.roadActors.length-this.budget.people];
      point=this._point(a.x,a.y,0);if(point.x+30<left||point.x-30>right||point.y+15<topEdge||point.y-35>bottomEdge)continue;
      a.depth=this._depth(a.x,a.y);actors.push(a);
    }
    actors.sort(depthOrder);this.stats.visibleActors=actors.length;this.stats.culledActors=total-actors.length;var si=0,ai=0;
    while(si<visible.length||ai<actors.length){if(si<visible.length&&(ai>=actors.length||visible[si].depth<actors[ai].depth)){sprite=visible[si++];c.drawImage(sprite.canvas,sprite.x,sprite.y);}else{var actor=actors[ai++];if(actor.kind==='bus')this._bus(c,actor);else if(actor.kind==='car')this._car(c,actor);else if(actor.kind==='cyclist')this._cyclist(c,actor);else this._person(c,actor);}}
    c.restore();if(this.budget.particles)this._weather(c,cw,ch);this._markers(c,densityX,densityY);this._drawLiveVehicles(c,densityX,densityY);
    this.stats.draws++;this.stats.frameMs=Math.round((performance.now()-started)*100)/100;
  };
  CorevoNeighborhood.prototype._markers=function(c,dx,dy){
    var self=this,home=this.data.home,building=this._homeBuilding(),h=building?building.height+8:18,point=this.project(home.x,home.y,h),homeLabel=home.label||'Mitt hem';
    point.y-=9;var homeWidth=this.homeLabelWidth,homeX=clamp(point.x-homeWidth*.5,10,this.cssWidth-homeWidth-10),homeY=point.y-45;
    this.homeMarker={x:point.x,y:point.y,labelX:homeX,labelY:homeY,labelWidth:homeWidth};
    c.save();c.scale(dx,dy);c.textBaseline='middle';c.textAlign='left';
    if(this.options.labels){
      c.font='500 10px Arial, sans-serif';(this.data.landmarks||[]).forEach(function(landmark){
        var height=0;for(var k=0;k<self.data.buildings.length;k++)if(self.data.buildings[k].id===landmark.id){height=self.data.buildings[k].height+3;break;}
        var loc=self.project(landmark.x,landmark.y,height);if(loc.x<20||loc.x>self.cssWidth-40||loc.y<80||loc.y>self.cssHeight-130)return;
        c.textAlign='center';c.lineWidth=3;c.strokeStyle='rgba(27,48,39,.68)';c.strokeText(landmark.label,loc.x,loc.y);c.fillStyle='rgba(232,226,203,.86)';c.fillText(landmark.label,loc.x,loc.y);c.textAlign='left';
      });
    }
    c.font='600 11px Arial, sans-serif';
    var inset=this.options.insets,factor=Math.min(1,this.cssHeight/700,this.cssHeight*.75/Math.max(1,inset.top+inset.bottom)),clearLeft=Math.max(12,Math.min(inset.side,this.cssWidth*.25)),clearRight=this.cssWidth-clearLeft,clearTop=Math.max(12,inset.top*factor),clearBottom=this.cssHeight-Math.max(12,inset.bottom*factor)-18;
    (this.data.stops||[]).forEach(function(stop,index){
      var base=self.project(stop.x,stop.y,0),p=self.project(stop.x,stop.y,17),hit=self.hitPoints[index];p.y-=7;hit.x=p.x;hit.y=p.y;hit.visible=p.x-12>=clearLeft&&p.x+12<=clearRight&&p.y-12>=clearTop&&p.y+12<=clearBottom;hit.labelVisible=false;
      if(!hit.visible){hit.labelX=-10000;hit.labelY=-10000;return;}
      line(c,base,{x:p.x,y:p.y+8},'rgba(217,229,193,.7)',1.2);
      ellipse(c,p.x+1,p.y+2,12,12,'rgba(9,28,24,.28)');ellipse(c,p.x,p.y,10.5,10.5,'#adc99d');ellipse(c,p.x,p.y,8.1,8.1,'#355b47');
      round(c,p.x-4,p.y-5.2,8,9,1.5,'#e0e5c6');round(c,p.x-2.9,p.y-4.1,5.8,3.2,.5,'#567560');ellipse(c,p.x-2.3,p.y+4.3,1,1.2,'#e0e5c6');ellipse(c,p.x+2.3,p.y+4.3,1,1.2,'#e0e5c6');
      var label=hit.label,labelWidth=hit.labelWidth,labelX=p.x+15,labelY=p.y-13;
      if(labelX+labelWidth>self.cssWidth-12)labelX=p.x-15-labelWidth;
      function blocked(x,y){return overlaps(x,y,labelWidth,26,point.x-16,point.y-16,32,32)||overlaps(x,y,labelWidth,26,homeX-3,homeY-3,homeWidth+6,31);}
      if(blocked(labelX,labelY))labelX=p.x-15-labelWidth;
      if(labelX<8||blocked(labelX,labelY)){labelX=clamp(p.x+15,8,self.cssWidth-labelWidth-8);labelY=p.y+18;if(blocked(labelX,labelY))labelY=p.y+48;}
      hit.labelVisible=self.options.labels&&labelX>=clearLeft&&labelX+labelWidth<=clearRight&&labelY>=clearTop&&labelY+26<=clearBottom;
      if(hit.labelVisible){round(c,labelX,labelY,labelWidth,26,7,'rgba(22,43,37,.94)','rgba(190,211,170,.24)');c.fillStyle='#e0e3ca';c.fillText(label,labelX+11,labelY+13.5,labelWidth-22);}
      hit.labelX=labelX;hit.labelY=labelY;
    });
    var foot=this.project(home.x,home.y,0);line(c,foot,{x:point.x,y:point.y+11},'rgba(232,186,117,.65)',1);
    ellipse(c,point.x,point.y,13,13,'#e8bb81');polygon(c,[{x:point.x-6,y:point.y-.8},{x:point.x,y:point.y-6.3},{x:point.x+6,y:point.y-.8}],'#3d4f3e');round(c,point.x-4.3,point.y-1,8.6,7,1,'#3d4f3e');round(c,point.x-1.3,point.y+2,2.6,4,.3,'#e8bb81');
    if(this.options.labels){round(c,homeX,homeY,homeWidth,25,7,'#e5b77f');c.fillStyle='#2e473b';c.fillText(homeLabel,homeX+12,homeY+13,homeWidth-24);}
    if(this.data.attribution&&this.data.attribution.text){var credit=String(this.data.attribution.text).slice(0,120);c.font='500 10px Arial, sans-serif';c.textAlign='right';c.fillStyle='rgba(222,230,208,.82)';c.fillText(credit,this.cssWidth-14,this.cssHeight-Math.max(12,this.options.insets.bottom*Math.min(1,this.cssHeight/700))-7,Math.max(10,this.cssWidth-28));}
    c.restore();
  };
  CorevoNeighborhood.prototype._tick=function(now){
    this.raf=null;if(!this._allowed()||!this._moving()){this._stop();return;}
    var interval=1000/this.stats.targetFps;if(!this.last){this.last=now-interval;this.simLast=this.last;}
    var elapsed=now-this.last;
    if(elapsed>=interval-.5){var dt=Math.max(0,(now-this.simLast)/1000);this.simLast=now;this.last+=Math.max(1,Math.floor((elapsed+.5)/interval))*interval;
      // Keep at most one second of foreground catch-up and process at most 0.25 seconds per frame.
      // Excess stalled time is deliberately dropped; lifecycle changes discard the remaining backlog.
      this.pendingSeconds=Math.min(1,this.pendingSeconds+dt);var advance=Math.min(.25,this.pendingSeconds);this.pendingSeconds-=advance;
      var simulationStarted=performance.now();this._update(advance);this.stats.simulationMs=Math.round((performance.now()-simulationStarted)*100)/100;
      this._draw();this._recordCost(this.stats.frameMs,dt,this.stats.simulationMs+this.stats.frameMs);this.stats.frames++;if(!this.frameWindow){this.frameWindow=now;this.windowFrames=0;}else this.windowFrames++;
      if(now-this.frameWindow>=1000){this.stats.fps=Math.round(this.windowFrames*1000/(now-this.frameWindow));this.frameWindow=now;this.windowFrames=0;}
    }
    this._schedule();
  };
  CorevoNeighborhood.prototype._click=function(event){
    if(this.destroyed||!this.active||typeof this.options.onSelect!=='function')return;var r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;
    var x=(event.clientX-r.left)*this.cssWidth/r.width,y=(event.clientY-r.top)*this.cssHeight/r.height,best=null,distance=Infinity;
    for(var i=0;i<this.hitPoints.length;i++){var h=this.hitPoints[i];if(!h.visible)continue;var d=Math.hypot(x-h.x,y-h.y),label=h.labelVisible&&x>=h.labelX&&x<=h.labelX+h.labelWidth&&y>=h.labelY&&y<=h.labelY+26;if((d<h.radius||label)&&d<distance){best=h;distance=d;}}
    if(best)this.options.onSelect({type:'stop',id:best.id});
  };
  CorevoNeighborhood.prototype.getStats=function(){
    var result=Object.assign({},this.stats),allowed=this._allowed(),moving=allowed&&this._moving();result.version='0.3.0';result.liveVehicleCount=this.destroyed?0:this.liveVehicles.length;result.paused=!allowed;result.idle=allowed&&!moving;result.animationActive=moving;result.cameraMoving=allowed&&this._cameraPending();if(!moving)result.fps=0;
    result.camera=this.options.camera;result.view=this.options.view;result.zoom=this.options.zoom;result.quality=this.options.quality;result.time=this.options.time;result.weather=this.options.weather;result.activity=this.options.activity;result.insets=Object.assign({},this.options.insets);result.projectionCaches=this.base?1:0;
    result.adaptiveLevel=this.adaptiveLevel;result.drawCostEmaMs=Math.round(this.drawCostEma*100)/100;result.workCostEmaMs=Math.round(this.workCostEma*100)/100;result.simulationMs=this.stats.simulationMs||0;result.simulationBacklogSeconds=Math.round(this.pendingSeconds*100)/100;result.trafficRouteCount=this.roadRoutes.length;result.junctionCount=this.junctions.length;
    result.busCount=this.destroyed?0:this.budget.buses;result.carCount=this.destroyed?0:this.budget.cars;result.peopleCount=this.destroyed?0:this.budget.people;result.cyclistCount=this.destroyed?0:this.budget.cyclists;result.weatherParticles=this.destroyed?0:this.budget.particles;result.entities=result.busCount+result.carCount+result.peopleCount+result.cyclistCount;result.objects=this.destroyed?0:this.sprites.length;
    result.cacheBytes=this.base?this.base.width*this.base.height*4:0;for(var i=0;i<this.sprites.length;i++)result.cacheBytes+=this.sprites[i].canvas.width*this.sprites[i].canvas.height*4;return result;
  };
  CorevoNeighborhood.prototype.getSimulation=function(){
    var self=this;
    return {simulationSeconds:this.sim,buses:this.busActors.map(function(b){var next=self.stops[b.nextStopIndex];return {id:b.id,enabled:b.enabled,state:b.state,direction:b.direction,distance:b.distance,routeId:b.route.id,routeLength:self.route.length,progress:b.distance/self.route.length,speed:b.speed,x:b.x,y:b.y,length:b.length,width:b.width,height:b.height,stopId:b.stopId,nextStopId:next?next.id:null,distanceToNextStop:next?Math.max(0,(next.distance-b.distance)*b.direction):null,dwellRemaining:b.dwellRemaining,doorsOpen:b.doorFraction>.05};}),cars:this.carActors.map(function(a){return {id:a.id,enabled:a.enabled,state:a.state,direction:a.direction,distance:a.distance,routeId:a.route.id,routeLength:a.route.track.length,progress:a.distance/a.route.track.length,speed:a.speed,x:a.x,y:a.y,length:a.length,width:a.width};}),stops:(this.stops||[]).map(function(s){return {id:s.id,label:s.label,routeDistance:s.distance};}),junctions:this.junctions.map(function(z){return {id:z.id,x:z.x,y:z.y,kind:z.kind,ownerId:z.owner?z.owner.id:null,queueIds:z.queue.map(function(a){return a.id;}),routes:z.members.map(function(m){return {routeId:m.route.id,startDistance:m.start,endDistance:m.end};})};})};
  };
  CorevoNeighborhood.prototype._releaseCache=function(){if(this.base){this.base.width=1;this.base.height=1;this.base=null;}for(var i=0;i<this.sprites.length;i++){this.sprites[i].canvas.width=1;this.sprites[i].canvas.height=1;}this.sprites.length=0;};
  CorevoNeighborhood.prototype.destroy=function(){if(this.destroyed)return;this.destroyed=true;this._stop();window.removeEventListener('resize',this._resize);document.removeEventListener('visibilitychange',this._visibility);this.canvas.removeEventListener('click',this._click);this._releaseCache();this.liveVehicles.length=0;this._liveSignature='[]';this._livePaintSignature='[]';this.stats.visibleLiveVehicleCount=0;this.visibleSprites.length=0;this.actors.length=0;this.busActors.length=0;this.carActors.length=0;this.roadActors.length=0;this.roadRoutes.length=0;this.junctions.length=0;this.peopleActors.length=0;this.cycleActors.length=0;this.particles.length=0;this.hitPoints.length=0;this.stops.length=0;this.atmosphere=null;this.options.onSelect=null;this.stats.visibleSprites=0;this.stats.culledSprites=0;this.stats.visibleActors=0;this.stats.culledActors=0;};

  global.CorevoNeighborhood=CorevoNeighborhood;
})(window);
