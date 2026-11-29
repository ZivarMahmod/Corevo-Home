'use strict';
// Real Home DOM and production scripts. jsdom is not a layout or hardware proof.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const root=__dirname;
const ownTransit={provider:'ostgotatrafiken',stops:[{id:'stop-north',name:'Example North',areaId:101},{id:'stop-home',name:'Example Park',areaId:102},{id:'stop-east',name:'Example East',areaId:103}],gps:{bounds:[9,19,11,21],groupLineId:70001,line:'X1',anchors:[{latitude:10,longitude:20,x:400,y:300},{latitude:10.5,longitude:20,x:400,y:600},{latitude:10,longitude:20.5,x:900,y:300}],width:1600,height:1100}};
const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
const fixtureApps=[
  {id:'R6Fixture0.youtube',name:'YouTube',show:true,icon:''},
  {id:'R6Fixture0.svt',name:'SVT Play',show:true,icon:''},
  {id:'R6Fixture0.zina',name:'ZinaTV',show:true,icon:''},
  {id:'R6Fixture0.player',name:'Local Player',show:true,icon:'https://fixture.invalid/icon.png'},
  {id:'R6Fixture0.smarters',name:'IPTV Smarters',show:true,icon:'https://fixture.invalid/missing.png'},
  {id:'R6Fixture0.spotify',name:'Spotify - Music and Podcasts',show:true,icon:''}
];
function home(saved={}, application=null, config=null, url='http://preview.local/launcher/index.html', beforeRun=null) {
  const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{
    url,runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,errors=[],requests=[];
  if(application)w.tizen={application};
  // This UI fixture opts into the optional example scene. Neutral tests set off explicitly.
  w.GARAGE_CONFIG=Object.assign({areaMode:'mock'},config || {});
  w.addEventListener('error',event=>errors.push(event.message));
  w.fetch=async(url,options={})=>{requests.push({url,method:options.method||'GET',body:options.body});throw Error('No external fixture service');};
  w.matchMedia=()=>({matches:false});
  w.HTMLMediaElement.prototype.pause=function(){};
  w.HTMLMediaElement.prototype.load=function(){};
  const style=w.document.createElement('style');style.textContent=fs.readFileSync(path.join(root,'style.css'),'utf8');w.document.head.appendChild(style);
  // Layout remains unavailable in jsdom: only visibility and eligibility stand in.
  w.HTMLElement.prototype.getClientRects=function(){
    for(let p=this;p;p=p.parentElement)if(w.getComputedStyle(p).display==='none')return [];
    return [{width:200,height:100}];
  };
  for(const [key,value] of Object.entries(saved))w.localStorage.setItem(key,JSON.stringify(value));
  w.PREVIEW_APPS=fixtureApps;
  if(beforeRun)beforeRun(w);
  for(const file of ['qrcode.js','monitor-adapter.js','quick-home.js','transit.js','bus-gps.js', ...(fs.existsSync(path.join(root,'daylight.js'))?['daylight.js']:[]), 'app.js'])w.eval(fs.readFileSync(path.join(root,file),'utf8'));
  const $=selector=>w.document.querySelector(selector);
  const menu=label=>{const item=[...w.document.querySelectorAll('#modal .m-item')].find(node=>node.textContent.trim().includes(label));assert.ok(item,label);item.click();};
  const key=code=>w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{keyCode:code,bubbles:true,cancelable:true}));
  return {w,$,menu,key,errors,requests,close:()=>{w.dispatchEvent(new w.Event('pagehide'));w.close();}};
}

test('Quick Settings wraps in both directions and scrolls to the focused item',t=>{
  const a=home();t.after(a.close);
  const scrolled=[];
  a.w.HTMLElement.prototype.scrollIntoView=function(){scrolled.push(this);};
  a.$('#settingsButton').click();
  a.menu('Snabbinställningar');
  const items=[...a.w.document.querySelectorAll('#quickRows .m-item')];
  assert.ok(items.length>2);
  assert.equal(a.w.document.activeElement,items[0]);
  a.key(38);
  assert.equal(a.w.document.activeElement,items.at(-1));
  assert.equal(scrolled.at(-1),items.at(-1));
  a.key(40);
  assert.equal(a.w.document.activeElement,items[0]);
  assert.equal(scrolled.at(-1),items[0]);
  a.key(40);
  assert.equal(a.w.document.activeElement,items[1]);
  a.key(37);
  assert.equal(a.w.document.activeElement.textContent,'Snabbval');
  a.key(39);
  assert.equal(a.w.document.activeElement.dataset.anchor,items[1].dataset.anchor);
  a.key(27);
  assert.equal(a.w.document.activeElement.dataset.anchor,'quick-settings');
  a.key(27);
  assert.equal(a.w.document.activeElement.id,'settingsButton');
  a.$('#settingsButton').click();a.menu('Snabbinställningar');
  assert.equal(a.w.document.activeElement.dataset.anchor,items[1].dataset.anchor);
});

test('Search restores the selected result when returning from Quick Settings',t=>{
  const a=home();t.after(a.close);
  a.$('#searchButton').click();
  const input=a.$('#homeSearch');
  input.value='Snabb';
  input.dispatchEvent(new a.w.Event('input'));
  a.key(27);a.key(40);a.key(13);
  assert.equal(a.$('#dialogTitle').textContent,'Snabbinställningar');
  a.key(27);
  assert.equal(a.$('#homeSearch').value,'Snabb');
  assert.match(a.w.document.activeElement.textContent,/Snabbinställningar/);
});

test('Appearance returns to the originating search result and keeps a draft through a gallery visit',t=>{
  const a=home();t.after(a.close);
  a.$('#searchButton').click();
  const input=a.$('#homeSearch');
  input.value='Utseende';
  input.dispatchEvent(new a.w.Event('input'));
  a.key(27);a.key(40);a.key(13);
  a.menu('Text · Normal');
  a.menu('Motivgalleri');
  a.key(27);
  assert.equal(a.w.document.activeElement.textContent,'Motivgalleri');
  assert.match(a.$('.appearance-columns').textContent,/Text · Stor/);
  assert.doesNotMatch(a.$('.appearance-columns').textContent,/Layout ·/);
  a.key(27);
  assert.equal(a.$('#homeSearch').value,'Utseende');
  assert.match(a.w.document.activeElement.textContent,/Utseende/);
  assert.equal(a.w.document.documentElement.dataset.textScale,'normal');
});

test('Ambient restores the exact settings entry and keeps expanded choices on child return',t=>{
  const a=home();t.after(a.close);
  a.$('#settingsButton').click();
  a.menu('Utseende och Ambient');
  a.menu('Ambient och förhandsvisning');
  a.menu('Fler visningsval');
  a.menu('Widgetar och placering');
  a.key(27);
  assert.equal(a.w.document.activeElement.textContent,'Widgetar och placering');
  a.key(27);
  assert.equal(a.w.document.activeElement.dataset.anchor,'appearance-ambient');
  a.key(27);
  a.$('#settingsButton').click();
  assert.equal(a.w.document.activeElement.dataset.anchor,'appearance-ambient');
});

test('Settings search keeps the query, selected result and original category when backing out',t=>{
  const a=home();t.after(a.close);
  a.$('#settingsButton').click();
  a.menu('Utseende och Ambient');
  a.menu('Sök inställningar');
  const input=a.$('#settingsSearch');
  input.value='licenser';
  input.dispatchEvent(new a.w.Event('input'));
  a.menu('Om och licenser');
  assert.equal(a.w.document.activeElement.dataset.anchor,'system-about');
  a.key(27);
  assert.equal(a.$('#settingsSearch').value,'licenser');
  assert.match(a.w.document.activeElement.textContent,/Om och licenser/);
  a.key(27);
  assert.equal(a.w.document.activeElement.dataset.anchor,'settings-search');
  assert.equal(a.$('#systemCategories .chosen').textContent,'Utseende och Ambient');
});

test('PIN waits for explicit confirmation, reports failure and clears digits on Back',async t=>{
  const id='R6Fixture0.youtube';
  const a=home({'gh.pin':'p0','gh.locked':[id]});t.after(a.close);
  const tile=a.$('#appsRow [data-launch="'+id+'"]');
  tile.click();
  for(let i=0;i<4;i++)a.key(49);
  await new Promise(resolve=>setTimeout(resolve,175));
  assert.equal(a.w.document.activeElement.getAttribute('aria-label'),'Bekräfta PIN');
  assert.equal(a.w.document.querySelectorAll('.dots .on').length,4);
  a.$('[aria-label="Bekräfta PIN"]').click();
  assert.match(a.$('#dialogDescription').textContent,/Fel PIN-kod/);
  assert.equal(a.w.document.querySelectorAll('.dots .on').length,0);
  a.key(27);
  assert.equal(a.w.document.activeElement,tile);
});

const r3Context={revision:'a'.repeat(32)};
const r3Row={id:'backlight',name:'Panelbelysning',type:'integer',value:49,min:0,max:50,step:1,
  canRead:true,canWrite:true,revision:'b'.repeat(32)};
const nextR3Revision='c'.repeat(32);
const fixtureResponse=(data,status=200)=>({ok:status===200,status,json:async()=>JSON.parse(JSON.stringify(data))});
const settleUI=()=>new Promise(resolve=>setImmediate(resolve));

function openPictureSettings(a,quick) {
  a.$('#settingsButton').click();
  if (quick) {
    a.menu('Snabbinställningar');
    a.key(37); a.key(40); a.key(39);
  } else a.$('[data-anchor="category/picture"]').click();
}

test('Quick Settings changes a local draft, cancels with Back and writes once after OK',async t=>{
  const a=home({},null,{previewRuntime:true});t.after(a.close);
  const calls=[];
  const context=r3Context;
  let value=49;
  a.w.fetch=async(url,options={})=>{
    if(!url.includes('/corevo/r3/settings')) throw Error('Unavailable fixture route');
    if(options.method==='POST'){
      const command=JSON.parse(options.body);
      const previous=value;
      calls.push(command); value=command.value;
      return fixtureResponse({status:'verified',changed:true,previous,value,revision:nextR3Revision,context});
    }
    return fixtureResponse({status:'fresh',context,items:[{...r3Row,value}]});
  };
  openPictureSettings(a,true);
  await settleUI();
  a.key(13); a.key(13);
  await settleUI();
  assert.deepEqual(calls,[]);
  assert.match(a.$('#quickStatus').textContent,/ingen ändring/);
  a.key(13); a.key(39); a.key(39);
  assert.equal(a.$('#quickRows .editing b').textContent,'50');
  assert.deepEqual(calls,[]);
  a.key(27);
  await settleUI();
  assert.equal(a.$('#quickRows .focused b').textContent,'49');
  a.key(13); a.key(39); a.key(13); a.key(13);
  await settleUI();
  assert.deepEqual(calls,[{id:'backlight',value:50,revision:r3Row.revision}]);
  assert.match(a.$('#quickStatus').textContent,/Sparat och återläst/);
  a.w.fetch=async(url,options={})=>{
    if(options.method==='POST'){
      calls.push({path:new URL(url).pathname,body:JSON.parse(options.body)});
      return fixtureResponse({status:'conflict',code:'SETTING_CONTEXT_CHANGED'},409);
    }
    if(!url.includes('/corevo/r3/settings')) throw Error('Unavailable fixture route');
    return fixtureResponse({status:'fresh',context:{revision:'d'.repeat(32)},
      items:[{...r3Row,value:4,revision:'e'.repeat(32)}]});
  };
  a.key(13); a.key(37); a.key(13);
  await settleUI();
  assert.equal(calls.length,2);
  assert.equal(calls[1].path,'/corevo/r3/settings');
  assert.match(a.$('#quickStatus').textContent,/TV-läget har ändrats/);
  assert.equal(a.$('#quickRows .focused b').textContent,'4');
});

test('Both settings views keep incomplete R3 capability rows read-only',async t=>{
  const cases=[
    {revision:undefined},{revision:'invalid'},{canRead:false},{canWrite:false},{value:true},{value:'49'},
    {min:0.5},{max:51},{value:51},{step:2},{id:'brightness'}
  ];
  for (const [index,patch] of cases.entries()) {
    await t.test(JSON.stringify(patch),async t=>{
      const quick=index%2===0 && !patch.id;
      const a=home({},null,{previewRuntime:true});t.after(a.close);
      const row={...r3Row,...patch}, posts=[];
      a.w.fetch=async(url,options={})=>{
        if(options.method==='POST')posts.push(url);
        if(!url.includes('/corevo/r3/settings'))throw Error('Unavailable fixture route');
        return fixtureResponse({status:'fresh',context:r3Context,items:[row]});
      };
      openPictureSettings(a,quick);
      await settleUI();
      const item=a.$((quick?'#quickRows ':'#systemControls ')+`[data-anchor="${row.id}"]`);
      assert.ok(item);
      item.click(); a.key(39); a.key(13);
      assert.equal(a.$('.setting-editor,#quickRows .editing'),null);
      assert.deepEqual(posts,[]);
    });
  }
  for (const [name,context] of [['missing',undefined],['invalid',{revision:'context'}]]) {
    await t.test(name+' context',async t=>{
      const a=home({},null,{previewRuntime:true});t.after(a.close);
      const posts=[];
      a.w.fetch=async(url,options={})=>{
        if(options.method==='POST')posts.push(url);
        return fixtureResponse({status:'fresh',context,items:[r3Row]});
      };
      openPictureSettings(a,false);
      await settleUI();
      a.$('#systemControls [data-anchor="backlight"]').click();
      assert.equal(a.$('.setting-editor'),null);
      assert.deepEqual(posts,[]);
    });
  }
});

test('Picture editor accepts only a matching R3 readback',async t=>{
  const cases=[
    ['verified',{}],['missing previous',{previous:undefined}],['wrong previous',{previous:48}],
    ['wrong value',{value:48}],['invalid revision',{revision:'next'}],['different context',{context:{revision:'f'.repeat(32)}}],
    ['unknown',{status:'unknown'}]
  ];
  for (const [name,patch] of cases) {
    await t.test(name,async t=>{
      const a=home({},null,{previewRuntime:true});t.after(a.close);
      const posts=[];
      a.w.fetch=async(url,options={})=>{
        if(options.method==='POST') {
          posts.push({path:new URL(url).pathname,body:JSON.parse(options.body)});
          return fixtureResponse({status:'verified',changed:true,previous:49,value:50,
            revision:nextR3Revision,context:r3Context,...patch});
        }
        if(!url.includes('/corevo/r3/settings'))throw Error('Unavailable fixture route');
        return fixtureResponse({status:'fresh',context:r3Context,items:[r3Row]});
      };
      openPictureSettings(a,false);
      await settleUI();
      a.$('#systemControls [data-anchor="backlight"]').click();
      a.key(39); a.key(13); a.key(13);
      await settleUI();
      assert.deepEqual(posts,[{path:'/corevo/r3/settings',body:{id:'backlight',value:50,revision:r3Row.revision}}]);
      if(name==='verified') assert.match(a.$('#systemFeedback').textContent,/Sparat och återläst/);
      else {
        assert.match(a.$('#settingValue').textContent,/Läs om värdet/);
        assert.equal(a.$('[data-setting-before]').textContent,'49');
        assert.doesNotMatch(a.$('#settingValue').textContent,/Sparat och återläst/);
      }
    });
  }
});

test('Home retains external settings capability after R3 404',async t=>{
  const a=home({},null,{previewRuntime:true,runtime:'corevo-r4'});t.after(a.close);
  const posts=[];
  a.w.fetch=async(url,options={})=>{
    const route=new URL(url).pathname;
    if(route==='/corevo/r3/settings')return fixtureResponse({status:'unsupported'},404);
    if(route==='/corevo/api/settings')return fixtureResponse({status:'fresh',context:{revision:'external-context'},items:[
      {id:'external-picture',name:'Extern bildkontroll',value:true,canWrite:true,revision:'external-setting'}
    ]});
    if(route==='/corevo/api/state')return fixtureResponse({revision:'external-state'});
    if(route==='/corevo/api/command'){
      posts.push(JSON.parse(options.body));
      return fixtureResponse({status:'verified',value:false,changed:true,revision:'external-next'});
    }
    throw Error('Unavailable fixture route');
  };
  openPictureSettings(a,false);
  await settleUI();
  a.$('#systemControls [data-anchor="external-picture"]').click();
  a.key(39); a.key(13);
  await settleUI();
  assert.equal(posts.length,1);
  const {id,issuedAt,...payload}=posts[0];
  assert.match(id,/^home-/);
  assert.ok(Number.isFinite(issuedAt));
  assert.deepEqual(payload,{action:'setting',settingId:'external-picture',value:false,expected:true,
    contextRevision:'external-context',settingRevision:'external-setting',revision:'external-state'});
  assert.match(a.$('#systemFeedback').textContent,/Sparat och återläst/);
});

test('Connections shows ConnMan IPv4 and accepts older Vetro response shapes',async t=>{
  const cases=[
    [{Address:'192.0.2.1',address:'192.0.2.2'},'192.0.2.1'],
    [{Address:{},address:'192.0.2.2'},'192.0.2.2'],
    ['192.0.2.3','192.0.2.3'],
    [{Address:' ',address:2},'Okänt']
  ];
  for (const [ipv4,label] of cases) {
    await t.test(label,async t=>{
      const a=home({},null,{previewRuntime:true,runtime:'vetro-monitor'});t.after(a.close);
      const reads=[];
      a.w.fetch=async(url)=>{
        const route=new URL(url);
        reads.push(route.pathname+route.search);
        if(route.pathname==='/corevo/r3/settings')return fixtureResponse({status:'unsupported'},404);
        if(route.pathname==='/tv-settings')return fixtureResponse({network:{active:{ipv4,type:'wifi',interface:'wlan0'}}});
        throw Error('Unavailable fixture route');
      };
      a.$('#settingsButton').click();
      a.$('[data-anchor="category/connections"]').click();
      await settleUI();
      const row=a.$('#systemControls [data-anchor="network-ip"]');
      assert.equal(row.querySelector('b').textContent,'IPv4');
      assert.equal(row.querySelector('.system-value').textContent,label);
      assert.ok(reads.includes('/corevo/r3/settings?category=connections'));
      assert.ok(reads.includes('/tv-settings'));
    });
  }
});

test('Confirmation starts on Cancel and ignores unavailable stop actions',async t=>{
  const a=home({},null,{previewRuntime:true});t.after(a.close);
  const stops=[];
  a.w.fetch=async(url,opts={})=>{
    if(url.endsWith('/corevo/r4/stop')) stops.push(opts.body);
    if(!url.includes('/corevo/r4/running')) throw Error('Unconfigured fixture route');
    return {ok:true,json:async()=>({status:'fresh',revision:'fixture',apps:[
      {id:'R6Fixture0.youtube',name:'YouTube',state:'background-grace',media:'active',canClose:true,
        mode:'auto',instanceKey:'running-fixture'}
    ]})};
  };
  a.$('#switcherButton').click();
  await new Promise(resolve=>setImmediate(resolve));
  const unavailable=a.$('[data-anchor=selected]');
  assert.equal(unavailable.getAttribute('aria-disabled'),'true');
  unavailable.click();a.key(13);
  assert.equal(a.$('[data-anchor=confirm]'),null);
  a.menu('Markera');a.menu('Stäng valda');
  assert.equal(a.w.document.activeElement.dataset.anchor,'cancel');
  assert.equal(a.$('[data-anchor=confirm]').dataset.tone,'danger');
  assert.equal(a.$('#taskNote').getAttribute('role'),'status');
  a.key(13);
  assert.equal(a.$('[data-anchor=confirm]'),null);
  a.menu('Stäng valda');
  a.key(27);
  assert.equal(a.$('[data-anchor=confirm]'),null);
  assert.equal(a.w.document.activeElement.dataset.anchor,'selected');
  assert.deepEqual(stops,[]);
});

test('Ambient gallery saves motif and clock settings together and discards an abandoned draft',t=>{
  const a=home();t.after(a.close);
  const stored=()=>JSON.parse(a.w.localStorage.getItem('gh.corevo.ambient'));
  a.$('#settingsButton').click();
  a.menu('Utseende och Ambient');
  a.menu('Ambient och förhandsvisning');
  a.menu('Motivgalleri');
  a.menu('Skärgård');
  a.menu('Klocka');a.menu('Klocka');
  a.menu('Dimning');
  assert.equal(a.$('#motifClock').textContent,'Analog · Hörn');
  assert.equal(stored(),null);
  a.key(27);a.menu('Motivgalleri');
  assert.equal(a.$('#motifName').textContent,'Norrsken');
  assert.equal(a.$('#motifDim').textContent,'20 %');
  a.menu('Öken');a.menu('Rörelse');a.menu('Spara utseende');
  const saved=stored();
  assert.deepEqual([saved.artId,saved.clockStyle,saved.dim,saved.motion],['desert','digital',20,true]);
});

test('Cold start restores a chosen app by ID and ignores an obsolete view when opted out',t=>{
  const saved={'gh.corevo.resumeView':true,'gh.corevo.startView':{page:'apps',row:2,id:'R6Fixture0.spotify',scroll:0}};
  const a=home(saved);t.after(a.close);
  assert.equal(a.$('[aria-current=page]').dataset.tab,'apps');
  assert.equal(a.w.document.activeElement.dataset.launch,'R6Fixture0.spotify');
  const b=home({...saved,'gh.corevo.resumeView':false});t.after(b.close);
  assert.equal(b.$('[aria-current=page]').dataset.tab,'home');
});

test('App filter keeps pinned order and restores the same card after Home and a visibility cycle',t=>{
  const a=home({'gh.corevo.ui':{pinnedAppIds:['R6Fixture0.spotify','R6Fixture0.youtube']}});t.after(a.close);
  a.$('[data-tab=apps]').click();
  a.$('[data-app-filter=favorites]').click();
  assert.deepEqual([...a.w.document.querySelectorAll('#appsGrid [data-launch]')].map(node=>node.dataset.launch),
    ['R6Fixture0.spotify','R6Fixture0.youtube']);
  a.key(40);a.key(39);
  const expected=a.w.document.activeElement.dataset.launch;
  assert.equal(expected,'R6Fixture0.youtube');
  a.$('[data-tab=home]').click();a.$('[data-tab=apps]').click();
  assert.equal(a.w.document.activeElement.dataset.launch,expected);
  Object.defineProperty(a.w.document,'hidden',{configurable:true,value:true});
  a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
  Object.defineProperty(a.w.document,'hidden',{configurable:true,value:false});
  a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
  assert.equal(a.w.document.activeElement.dataset.launch,expected);
});

test('App library separates focused filters from active filters and opens the current card options',t=>{
  const a=home({'gh.corevo.ui':{pinnedAppIds:['R6Fixture0.spotify','R6Fixture0.youtube']}});t.after(a.close);
  a.$('[data-tab=apps]').click();
  a.key(39);
  assert.equal(a.w.document.activeElement.dataset.appFilter,'favorites');
  assert.equal(a.$('[data-app-filter=all]').getAttribute('aria-pressed'),'true');
  a.$('[data-app-filter=favorites]').click();
  assert.equal(a.$('[data-app-filter=favorites]').getAttribute('aria-pressed'),'true');
  a.key(40);a.key(39);a.key(39);
  assert.equal(a.w.document.activeElement.id,'appFeatureOptions');
  assert.match(a.$('#appFeatureName').textContent,/YouTube/);
  a.$('#appFeatureOptions').click();
  assert.match(a.$('#dialogTitle').textContent,/YouTube/);
  a.key(27);a.key(37);
  assert.equal(a.w.document.activeElement.dataset.launch,'R6Fixture0.youtube');
});

test('Samsung Appar shows the manual route when the TV rejects direct launch',async t=>{
  const a=home();t.after(a.close);
  const launches=[];
  a.w.fetch=async(url,options={})=>{
    if(url.endsWith('/corevo/r4/apps'))return {ok:true,json:async()=>({
      storeAppId:'org.volt.apps',apps:[{appId:'org.volt.apps',installed:true}]
    })};
    if(url.endsWith('/apps/launch'))launches.push(JSON.parse(options.body).appId);
    return {ok:false,status:503,json:async()=>({error:'unavailable'})};
  };
  a.$('[data-tab=apps]').click();
  a.$('#appOptions').click();a.menu('Samsung Appar');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(launches,['org.volt.apps']);
  assert.match(a.$('#modal').textContent,/Host PC IP.*12345/);
  a.key(27);
  assert.equal(a.$('#modal').classList.contains('show'),false);
});

test('Samsung Appar tries the installed Tizen app when Vetro is unavailable',async t=>{
  const launched=[];
  const a=home({}, {
    getAppsInfo:callback=>callback([{id:'org.volt.apps',name:'Samsung Apps',show:true,iconPath:''}]),
    launch:(id,done)=>{launched.push(id);done();}
  });
  t.after(a.close);
  a.$('[data-tab=apps]').click();
  a.$('#appOptions').click();a.menu('Samsung Appar');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(launched.filter(id=>id==='org.volt.apps'),['org.volt.apps']);
  assert.equal(a.$('#modal').classList.contains('show'),false);
});

test('Known readable app artwork has one visible name while retaining the complete accessible name',t=>{
  const a=home();t.after(a.close);
  a.$('[data-tab=apps]').click();
  for(const id of ['R6Fixture0.youtube','R6Fixture0.svt','R6Fixture0.zina','R6Fixture0.spotify']){
    const tile=a.$('#appsGrid [data-launch="'+id+'"]');
    assert.equal(tile.dataset.artwork,'wordmark');
    assert.ok(tile.querySelector('.app-art').textContent.trim());
    assert.equal(a.w.getComputedStyle(tile.querySelector('.label')).display,'none');
    assert.equal(tile.getAttribute('aria-label'),tile.dataset.name);
    assert.equal(tile.querySelector('.app-art').getAttribute('aria-hidden'),'true');
  }
  assert.deepEqual(a.errors,[]);
});

test('Unknown icon captions remain visible, and a failed image becomes a readable fallback',t=>{
  const a=home();t.after(a.close);a.$('[data-tab=apps]').click();
  const tile=a.$('#appsGrid [data-launch="R6Fixture0.player"]');
  assert.equal(tile.dataset.artwork,'icon');
  assert.notEqual(a.w.getComputedStyle(tile.querySelector('.label')).display,'none');
  const image=tile.querySelector('img');
  assert.equal(image.alt,'');
  image.dispatchEvent(new a.w.Event('error'));
  assert.equal(tile.dataset.artwork,'fallback');
  assert.equal(tile.querySelector('.fallback').textContent,'Local Player');
  assert.equal(tile.getAttribute('aria-label'),'Local Player');
  assert.equal(tile.querySelector('img'),null);
  assert.equal(a.w.getComputedStyle(tile.querySelector('.label')).display,'none');
  const art=a.$('#appsGrid [data-launch="R6Fixture0.smarters"]');
  art.querySelector('img').dispatchEvent(new a.w.Event('error'));
  assert.equal(art.querySelector('.fallback').textContent,'IPTV Smarters');
  assert.equal(art.dataset.artwork,'fallback');
  assert.deepEqual(a.errors,[]);
});

test('Category sorting retains its useful category caption without restoring repeated wordmark names',t=>{
  const a=home();t.after(a.close);a.$('[data-tab=apps]').click();a.$('#appSort').click();a.menu('Kategori');
  const tiles=a.w.document.querySelectorAll('#appsGrid .self-labelled');
  assert.ok(tiles.length>=4);
  for(const tile of tiles){
    assert.ok(tile.classList.contains('has-category'));
    assert.notEqual(a.w.getComputedStyle(tile.querySelector('.label')).display,'none');
    assert.equal(a.w.getComputedStyle(tile.querySelector('.app-label-name')).display,'none');
    assert.ok(tile.querySelector('.app-group').textContent.trim());
  }
  assert.deepEqual(a.errors,[]);
});

test('Quick-panel position follows arrows and Tab; Back returns focus without sending a TV command',t=>{
  const a=home();t.after(a.close);const before=a.w.document.activeElement;
  a.key(10133);
  assert.equal(a.$('[data-focus-position]').textContent,'1 / 9');
  a.key(39);a.key(39);
  assert.equal(a.$('[data-focus-position]').textContent,'3 / 9');
  a.key(9);
  assert.equal(a.$('[data-focus-position]').textContent,'4 / 9');
  assert.ok(a.$('[role=dialog]').contains(a.w.document.activeElement));
  a.key(27);
  assert.equal(a.$('#modal').classList.contains('show'),false);
  assert.equal(a.w.document.activeElement,before);
  assert.ok(a.requests.every(request=>request.method==='GET'));
  assert.deepEqual(a.errors,[]);
});

test('Navigation announces the current page and the ad status screen never claims verified filtering',t=>{
  const a=home();t.after(a.close);
  assert.equal(a.$('[aria-current=page]').dataset.tab,'home');
  a.$('[data-tab=apps]').click();assert.equal(a.$('[aria-current=page]').dataset.tab,'apps');
  a.$('#settingsButton').click();a.menu('Appar och resurser');a.menu('Reklam och appstatus');
  assert.match(a.$('[role=dialog]').textContent,/Förhandsvisning/);
  assert.match(a.$('[role=dialog]').textContent,/Reklamstatus är inte verifierad/);
  assert.match(a.$('[role=dialog]').textContent,/Ingen filterstatus är ansluten/);
  assert.equal(a.w.document.querySelectorAll('#modal .m-item').length,1);
  a.key(40);assert.equal(a.$('.ad-status-scroll').scrollTop,180);
  a.key(38);assert.equal(a.$('.ad-status-scroll').scrollTop,0);
  assert.ok(a.requests.every(request=>request.method==='GET'));
  assert.deepEqual(a.errors,[]);
});

test('Native inventory identifies the YouTube client without an unverified ad-free promise',()=>{
  let result;
  const ctx=vm.createContext({hasTizen:true,TIZENTUBE:'fixture.tube',TIZENBREW:'fixture.brew',
    tizen:{application:{getAppsInfo:callback=>callback([{id:'fixture.tube',name:'TizenTube',iconPath:'',show:true}])}}});
  for(const name of ['iconUrl','getApps']){
    const body=source.match(new RegExp('^  function '+name+'\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}','m'));
    assert.ok(body);vm.runInContext(body[0],ctx);
  }
  ctx.getApps(value=>{result=value;});
  assert.equal(result[0].name,'YouTube · TizenTube');
  assert.doesNotMatch(result[0].name,/reklamfri/i);
});

function luminance(hex){
  let digits=hex.replace('#','');if(digits.length===3)digits=digits.split('').map(x=>x+x).join('');
  const rgb=digits.match(/.{2}/g).map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4));
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
function contrast(a,b){const l=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (l[0]+.05)/(l[1]+.05);}
test('Default dark and light palette preserves readable text and focused-control contrast',t=>{
  const a=home();t.after(a.close);
  for(const light of [false,true]){
    a.w.document.documentElement.classList.toggle('theme-light',light);
    const css=a.w.getComputedStyle(a.w.document.documentElement),value=name=>css.getPropertyValue(name).trim();
    for(const pair of [['--chalk','--night'],['--muted','--deep'],['--focus-text','--mint']])
      assert.ok(contrast(value(pair[0]),value(pair[1]))>=4.5,light+' '+pair.join('/')+' contrast');
  }
});


test('Native quick selection reuses the restored Home PIN dialog rather than direct launch',async t=>{
  let request=null,launched=[];
  const app={getAppsInfo:cb=>cb(fixtureApps.map(a=>({...a}))),getCurrentApplication:()=>({getRequestedAppControl:()=>request}),launch:id=>launched.push(id)};
  const a=home({'gh.locked':['R6Fixture0.spotify'],'gh.pin':'p2086473605'},app);t.after(a.close);
  request={appControl:{data:[{key:'corevo.quick.target',value:['R6Fixture0.spotify']},{key:'corevo.quick.requestId',value:['a'.repeat(32)]}]}};
  a.w.dispatchEvent(new a.w.Event('appcontrol'));
  assert.match(a.$('#dialogTitle').textContent,/PIN/);
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(launched.filter(id=>id==='R6Fixture0.spotify').length,0,'The native selector must not bypass the saved PIN');
  assert.equal(a.w.localStorage.getItem('gh.pin'),JSON.stringify('p2086473605'));
  assert.deepEqual(a.errors,[]);
});


test('Open from the app menu follows the same PIN check as the card',async t=>{
  const id='R6Fixture0.youtube';
  const a=home({'gh.pin':'p0','gh.locked':[id]});t.after(a.close);
  for(let i=0;i<40&&a.w.document.activeElement.dataset.launch!==id;i++)a.key(9);
  const tile=a.w.document.activeElement;
  assert.equal(tile.dataset.launch,id);
  a.key(13);
  await new Promise(resolve=>setTimeout(resolve,600));
  tile.dispatchEvent(new a.w.KeyboardEvent('keyup',{keyCode:13,bubbles:true}));
  assert.equal(a.w.document.activeElement.textContent,'Öppna');
  a.key(13);
  assert.match(a.$('#dialogTitle').textContent,/Ange PIN för att öppna YouTube/);
  a.key(27);
  assert.equal(a.w.document.activeElement,tile);
  assert.deepEqual(a.errors,[]);
});


test('Down reaches the nearest app in an incomplete final row without changing filters',t=>{
  const a=home();t.after(a.close);
  a.$('[data-tab=apps]').click();
  const cards=[...a.w.document.querySelectorAll('#appsGrid .tile')];
  assert.equal(cards.length,6);
  cards.forEach((card,i)=>Object.defineProperty(card,'offsetTop',{value:i<4?0:100}));
  a.key(40);
  a.key(39);a.key(39);a.key(39);
  assert.equal(a.w.document.activeElement,cards[3]);
  a.key(40);
  assert.equal(a.w.document.activeElement,cards[5]);
  a.key(38);
  assert.equal(a.w.document.activeElement,cards[1]);
  assert.equal(a.$('[data-app-filter=all]').getAttribute('aria-pressed'),'true');
});


test('Sorting restores the app selected before changing order',t=>{
  const a=home({'gh.corevo.ui':{pinnedAppIds:['R6Fixture0.spotify','R6Fixture0.youtube']}});t.after(a.close);
  a.$('[data-tab=apps]').click();
  a.key(40);a.key(39);
  const selected=a.w.document.activeElement.dataset.launch;
  assert.equal(selected,'R6Fixture0.youtube');
  a.$('#appSort').click();
  a.menu('A–Ö');
  a.key(40);
  assert.equal(a.w.document.activeElement.dataset.launch,selected);
  assert.equal(a.$('#appFeatureName').textContent,'YouTube');
});


test('A native TV Home key does not open a second web quick selector',async t=>{
  const app={getAppsInfo:cb=>cb(fixtureApps.map(a=>({...a}))),getCurrentApplication:()=>({getRequestedAppControl:()=>null}),launch:()=>{}};
  const a=home({},app);t.after(a.close);
  a.key(10133);
  await new Promise(resolve=>setTimeout(resolve,40));
  assert.equal(a.$('#modal').classList.contains('show'),false,'The native owner already handles Home');
  assert.deepEqual(a.errors,[]);
});


test('Common settings put Bluetooth, sound, picture, sources and favorites one step from the category',t=>{
  const a=home();t.after(a.close);a.$('#settingsButton').click();
  assert.equal(a.$('#systemCategories .chosen').textContent,'Vanliga val');
  const labels=[...a.w.document.querySelectorAll('#systemControls .m-item b')].map(x=>x.textContent);
  assert.deepEqual(labels,['Bluetooth-ljud','Ljud och ljudutgång','Bild','HDMI och Live-TV','Ordna favoriter','Tema och bakgrund']);
  a.key(39);assert.match(a.w.document.activeElement.textContent,/Bluetooth-ljud/);
  a.key(27);assert.equal(a.w.document.activeElement.id,'settingsButton');
});

test('Bluetooth opens the real installed TV audio panel through the existing launch path',async t=>{
  let launched=[];
  const app={getAppsInfo:cb=>cb(fixtureApps.map(a=>({...a}))),getCurrentApplication:()=>({getRequestedAppControl:()=>null}),launch:(id,ok)=>{launched.push(id);if(ok)ok();}};
  const a=home({},app);t.after(a.close);a.$('#settingsButton').click();a.menu('Bluetooth-ljud');
  await new Promise(resolve=>setTimeout(resolve,45));
  const request=a.requests.find(x=>x.url.endsWith('/apps/launch')&&JSON.parse(x.body||'{}').appId==='org.tizen.btaudiolist');
  assert.ok(request,'The actual Q75A Bluetooth app is the native destination');
  assert.ok(launched.includes('org.tizen.btaudiolist'),'Existing Tizen fallback stays available');
  assert.deepEqual(a.errors,[]);
});

test('A saved Bluetooth quick control keeps its place without replacing existing user choices',t=>{
  const saved={'gh.corevo.ui':{quick:['bluetooth','mute','sources']}};
  const a=home(saved);t.after(a.close);
  assert.deepEqual([...a.w.document.querySelectorAll('#ctrlRow [data-control]')].map(x=>x.dataset.control),['bluetooth','mute','sources','all']);
  assert.deepEqual(JSON.parse(a.w.localStorage.getItem('gh.corevo.ui')),saved['gh.corevo.ui']);
});


test('Guest Home cannot enter Kvarteret customization or use its native Bluetooth action',async t=>{
  let selectPlace=null;
  const launched=[];
  const app={getAppsInfo:cb=>cb(fixtureApps.map(a=>({...a}))),getCurrentApplication:()=>({getRequestedAppControl:()=>null}),
    launch:(id,ok)=>{launched.push(id);if(ok)ok();}};
  const a=home({'gh.corevo.scene':{id:'guest'}},app,null,undefined,w=>{
    // Rendering is a boundary here: exercise the real launcher's guest callback guard.
    w.CorevoKvarteret={create(options){selectPlace=options.onSelect;return{update:()=>({}),destroy(){}};}};
  });t.after(a.close);
  assert.equal(a.$('#kvarteretSettings').hidden,true);
  a.$('#kvarteretSettings').click();
  assert.equal(a.$('#modal').classList.contains('show'),false,'A hidden owner control must not activate through a click');
  assert.equal(typeof selectPlace,'function');
  for(const place of ['kiosk','park','overview'])selectPlace(place);
  assert.equal(a.$('#modal').classList.contains('show'),false,'Canvas shortcuts must not bypass guest restrictions');
  assert.equal(a.w.localStorage.getItem('gh.corevo.kvarteret'),null);
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.ok(!launched.includes('org.tizen.btaudiolist'));
  assert.ok(!a.requests.some(x=>x.url.endsWith('/apps/launch')));
  assert.deepEqual(a.errors,[]);
});

test('Kvarteret choices persist only in the active virtual room and reload there',t=>{
  const url='http://preview.local/virtual/personal/index.html';
  const a=home({},null,null,url);t.after(a.close);
  a.$('#kvarteretSettings').click();
  a.menu('Kameravinkel');a.menu('Rörelse');a.key(27);
  const roomKey='corevo.virtual.personal.gh.corevo.kvarteret';
  assert.deepEqual(JSON.parse(a.w.localStorage.getItem(roomKey)),{motion:true,camera:'east',time:'auto'});
  assert.equal(a.w.localStorage.getItem('gh.corevo.kvarteret'),null,'Virtual choices must not spill into default Home storage');
  const saved=Object.fromEntries(Object.keys(a.w.localStorage).map(key=>[key,JSON.parse(a.w.localStorage.getItem(key))]));
  const b=home(saved,null,null,url);t.after(b.close);b.$('#kvarteretSettings').click();
  assert.match(b.$('#modal').textContent,/Kameravinkel · Vinkel 2/);
  assert.match(b.$('#modal').textContent,/Rörelse · På/);
  const c=home(saved,null,null,'http://preview.local/virtual/developer/index.html');t.after(c.close);c.$('#kvarteretSettings').click();
  assert.match(c.$('#modal').textContent,/Kameravinkel · Vinkel 1/,'Another virtual room must retain its own defaults');
  assert.match(c.$('#modal').textContent,/Rörelse · Av/);
  assert.deepEqual(a.errors.concat(b.errors,c.errors),[]);
});

test('A deferred transit callback cannot start external reads after privacy is enabled',t=>{
  const queued=[];
  const a=home({},null,null,undefined,w=>{
    const later=w.setTimeout.bind(w);
    w.setTimeout=(fn,ms,...args)=>{
      if(ms===250){queued.push(()=>fn(...args));return 123456;}
      return later(fn,ms,...args);
    };
  });t.after(a.close);
  assert.ok(queued.length>0,'The first Home transit read should be queued');
  assert.equal(a.$('#homeDeparturesBoard iframe'),null,'Home must use the shared native card');
  assert.ok(!a.requests.some(x=>/tpsapi|posroiapi/.test(x.url)),'Initial reads wait for visible eligibility');
  a.$('#settingsButton').click();a.menu('System och åtkomst');a.menu('Integritetsläge');
  assert.equal(a.$('#homeOverview').dataset.private,'true');
  assert.equal(a.$('.home-departures').hidden,true);
  queued.forEach(callback=>callback());
  assert.equal(a.$('#homeDeparturesBoard').children.length,0,'A late callback must recheck privacy before creating external content');
  assert.ok(!a.requests.some(x=>/tpsapi|posroiapi/.test(x.url)),'Private Home must not begin external traffic reads');
  assert.deepEqual(a.errors,[]);
});


test('Legacy 404 config capability permits a local Kvarteret palette save without replacing favorites',async t=>{
  const savedUI={revision:'shared-old-revision',preset:'forest',theme:'dark',background:{id:'none',dim:0},
    pinnedAppIds:['R6Fixture0.spotify','R6Fixture0.youtube'],quick:['bluetooth','mute','sources']};
  const seen=[];
  const a=home({'gh.corevo.ui':savedUI},null,{runtime:'vetro-monitor',previewRuntime:true},undefined,w=>{
    w.fetch=async(url,options={})=>{
      if(url.endsWith('/corevo/r4/config')){
        seen.push({method:options.method||'GET'});
        return new Response('<html>Not Found</html>',{status:404,headers:{'Content-Type':'text/html'}});
      }
      throw Error('No other fixture endpoint');
    };
  });t.after(a.close);
  await new Promise(resolve=>setTimeout(resolve,35));
  assert.ok(seen.some(x=>x.method==='GET'),'The owner must first observe the missing legacy config endpoint');
  assert.deepEqual(JSON.parse(a.w.localStorage.getItem('gh.corevo.ui')),savedUI,'A capability read must not itself change settings');
  a.$('#kvarteretSettings').click();a.menu('Använd Kvarterets färger');
  await new Promise(resolve=>setTimeout(resolve,40));
  const next=JSON.parse(a.w.localStorage.getItem('gh.corevo.ui'));
  assert.equal(next.revision,'local');
  assert.equal(next.preset,'mint');
  assert.equal(next.theme,'auto');
  assert.deepEqual(next.quick,savedUI.quick);
  assert.deepEqual(next.pinnedAppIds,savedUI.pinnedAppIds);
  assert.equal(a.w.document.documentElement.dataset.preset,'mint');
  assert.ok(!seen.some(x=>x.method==='POST'),'An unsupported endpoint must not receive a speculative write');
  assert.deepEqual(a.errors,[]);
});

test('Network failures and server errors cannot turn an old shared appearance into a local overwrite',async t=>{
  for(const failure of ['network','503','nonlegacy404'])await t.test(failure,async t=>{
    const savedUI={revision:'shared-old-revision',preset:'forest',theme:'dark',background:{id:'none',dim:15},
      pinnedAppIds:['R6Fixture0.spotify','R6Fixture0.youtube'],quick:['bluetooth','mute','sources']};
    let reads=0;
    const a=home({'gh.corevo.ui':savedUI},null,{runtime:failure==='nonlegacy404'?'corevo-native':'vetro-monitor',previewRuntime:true},undefined,w=>{
      w.fetch=async(url)=>{
        if(url.endsWith('/corevo/r4/config')){
          reads++;
          if(failure==='network')throw TypeError('Failed to fetch');
          return new Response('<html>Unavailable</html>',{status:failure==='503'?503:404,headers:{'Content-Type':'text/html'}});
        }
        throw Error('No other fixture endpoint');
      };
    });t.after(a.close);
    await new Promise(resolve=>setTimeout(resolve,35));
    assert.ok(reads>0);
    a.$('#kvarteretSettings').click();a.menu('Använd Kvarterets färger');
    await new Promise(resolve=>setTimeout(resolve,40));
    assert.deepEqual(JSON.parse(a.w.localStorage.getItem('gh.corevo.ui')),savedUI,'An unconfirmed capability failure must preserve shared settings');
    assert.equal(a.w.document.documentElement.dataset.preset,'forest');
    assert.deepEqual(a.errors,[]);
  });
});


test('Solar appearance follows configured place and visibility time without rewriting saved choices',async t=>{
  let clock=Date.parse('2026-03-20T11:00:00Z'),hidden=false;
  const savedUI={revision:'local',theme:'auto',preset:'mint',background:{id:'none',dim:0},
    quick:['bluetooth','mute','sources'],pinnedAppIds:['R6Fixture0.spotify','R6Fixture0.youtube']};
  function controlledWindow(w){
    const NativeDate=w.Date;
    w.Date=class extends NativeDate{
      constructor(...args){super(...(args.length?args:[clock]));}
      static now(){return clock;}
    };
    Object.defineProperty(w.document,'hidden',{configurable:true,get:()=>hidden});
  }
  function rgb(value){
    const text=value.trim().toLowerCase();
    if(/^#[a-f0-9]{3}$/.test(text))return text.slice(1).split('').map(c=>parseInt(c+c,16));
    if(/^#[a-f0-9]{6}$/.test(text))return [1,3,5].map(i=>parseInt(text.slice(i,i+2),16));
    const match=text.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
    assert.ok(match,'Solar background must expose a concrete supported color: '+text);
    return match.slice(1).map(Number);
  }
  const a=home({'gh.corevo.ui':savedUI},null,{place:{city:'Example city',lat:60,lon:10}},undefined,controlledWindow);t.after(a.close);
  const doc=a.w.document.documentElement;
  const dayColor=rgb(doc.style.getPropertyValue('--night'));
  assert.ok(dayColor.every(channel=>channel>=160),'At equinox noon the automatic background must be naturally light');
  assert.equal(doc.classList.contains('theme-light'),true);
  const originalStorage=a.w.localStorage.getItem('gh.corevo.ui');

  // The same instant is night at the opposite longitude: the owner's existing location must matter.
  const opposite=home({'gh.corevo.ui':savedUI},null,{place:{city:'Solar fixture',lat:58.4,lon:-164.4}},undefined,controlledWindow);t.after(opposite.close);
  assert.deepEqual(rgb(opposite.w.document.documentElement.style.getPropertyValue('--night')),[0,0,0]);
  hidden=true;a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
  clock=Date.parse('2026-03-20T23:00:00Z');hidden=false;
  a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.deepEqual(rgb(doc.style.getPropertyValue('--night')),[0,0,0],'Returning after sunset must recompute an exactly black night background');
  assert.equal(doc.classList.contains('theme-light'),false);
  assert.equal(a.w.localStorage.getItem('gh.corevo.ui'),originalStorage,'Derived sunlight must not rewrite saved preferences');

  async function selectManual(label,expected){
    for(let i=0;i<3&&a.$('#modal').classList.contains('show');i++)a.key(27);
    a.$('#settingsButton').click();a.menu('Tema och bakgrund');a.menu(label);a.menu('Spara');
    await new Promise(resolve=>setTimeout(resolve,25));
    const next=JSON.parse(a.w.localStorage.getItem('gh.corevo.ui'));
    assert.equal(next.theme,expected,'Manual themes remain selectable through the original settings owner');
    assert.equal(doc.style.getPropertyValue('--night'),'','Manual choice must release the solar inline background');
    assert.deepEqual(next.quick,savedUI.quick);
    assert.deepEqual(next.pinnedAppIds,savedUI.pinnedAppIds);
  }
  await selectManual('Ljust','light');assert.equal(doc.classList.contains('theme-light'),true);
  await selectManual('Mörkt','dark');assert.equal(doc.classList.contains('theme-light'),false);
  assert.deepEqual(a.errors.concat(opposite.errors),[]);
});


test('Authoritative app inventory creates a cache; cold cache paints before a deduplicated SDK read',async t=>{
  const cacheKey='gh.corevo.apps.cache.v1';
  const sdkRows=fixtureApps.map(a=>({id:a.id,name:a.name,show:true,iconPath:''}));
  const nativeBase={getCurrentApplication:()=>({getRequestedAppControl:()=>null}),launch:()=>{}};
  const savedUI={revision:'local',pinnedAppIds:['R6Fixture0.youtube','R6Fixture0.svt','R6Fixture0.spotify'],
    quick:['bluetooth','mute','sources']};
  const a=home({'gh.corevo.ui':savedUI},{...nativeBase,getAppsInfo:ok=>ok(sdkRows)}, {runtime:'vetro-monitor'});t.after(a.close);
  await new Promise(resolve=>setTimeout(resolve,25));
  const cached=JSON.parse(a.w.localStorage.getItem(cacheKey));
  assert.equal(cached.version,1);
  assert.ok(Number.isFinite(cached.at)&&Math.abs(Date.now()-cached.at)<5000);
  assert.equal(cached.apps.length,sdkRows.length);
  assert.deepEqual(cached.apps.map(x=>x.id).sort(),sdkRows.map(x=>x.id).sort());
  assert.ok(cached.apps.every(x=>typeof x.icon==='string'&&typeof x.show==='boolean'));
  const status=a.$('#inventoryStatus');assert.ok(status.hidden||!status.textContent.trim(),'Verified SDK success must clear the pending status');

  let succeed=null,reads=0;
  const b=home({'gh.corevo.ui':savedUI,[cacheKey]:cached},{...nativeBase,getAppsInfo:ok=>{reads++;succeed=ok;}}, {runtime:'vetro-monitor'});t.after(b.close);
  assert.equal(b.w.document.querySelectorAll('#appsRow .tile').length,3,'Cached favorites must paint synchronously on a cold start');
  assert.equal(b.$('#inventoryStatus').hidden,false);
  assert.match(b.$('#inventoryStatus').textContent,/sparad|senast|kontroller|hämtar|väntar/i,'Cached metadata must be visibly distinguished from verified inventory');
  b.w.document.dispatchEvent(new b.w.Event('visibilitychange'));
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(reads,1,'An in-flight native inventory request must be deduplicated');
  assert.ok(!b.requests.some(x=>x.url.endsWith('/plugins/corevo-home/api/catalog')),'Cached metadata must not replace the authoritative native quick catalog');
  for(let i=0;i<40&&b.w.document.activeElement.dataset.launch!=='R6Fixture0.spotify';i++)b.key(9);
  assert.equal(b.w.document.activeElement.dataset.launch,'R6Fixture0.spotify');
  succeed(sdkRows.filter(x=>x.id!=='R6Fixture0.svt').map(x=>({...x,name:x.id==='R6Fixture0.spotify'?'Spotify Updated':x.name})));
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(b.$('#appsRow [data-launch="R6Fixture0.svt"]'),null,'A removed installed app must disappear after the SDK reply');
  assert.equal(b.$('#appsRow [data-launch="R6Fixture0.spotify"]').dataset.name,'Spotify Updated');
  assert.equal(b.w.document.activeElement.dataset.launch,'R6Fixture0.spotify','Reconciliation must preserve the selected app by identity');
  assert.ok(b.$('#inventoryStatus').hidden||!b.$('#inventoryStatus').textContent.trim());
  const nextCache=JSON.parse(b.w.localStorage.getItem(cacheKey));
  assert.equal(nextCache.apps.find(x=>x.id==='R6Fixture0.spotify').name,'Spotify Updated');
  assert.ok(!nextCache.apps.some(x=>x.id==='R6Fixture0.svt'));
  assert.deepEqual(JSON.parse(b.w.localStorage.getItem('gh.corevo.ui')),savedUI,'Hydration and reconciliation must not replace favorites or quick controls');
  assert.deepEqual(a.errors.concat(b.errors),[]);
});

test('Expired or malformed app cache cannot populate a native cold start',async t=>{
  const row={id:'R6Fixture0.youtube',name:'YouTube',icon:'',show:true};
  const valid={version:1,at:Date.now(),apps:[row]};
  const cases={expired:{...valid,at:Date.now()-7*86400000-1},wrongVersion:{...valid,version:99},
    unsafeIcon:{...valid,apps:[{...row,icon:'javascript:alert(1)'}]},
    externalIcon:{...valid,apps:[{...row,icon:'https://fixture.invalid/icon.png'}]},
    invalidId:{...valid,apps:[{...row,id:'not a valid app id'}]},
    overLimit:{...valid,apps:Array.from({length:1001},(_,i)=>({...row,id:'R6Fixture0.app'+i}))}};
  for(const [name,cached] of Object.entries(cases))await t.test(name,async t=>{
    const app={getAppsInfo:()=>{},getCurrentApplication:()=>({getRequestedAppControl:()=>null}),launch:()=>{}};
    const a=home({'gh.corevo.apps.cache.v1':cached},app,{runtime:'vetro-monitor'});t.after(a.close);
    assert.equal(a.w.document.querySelectorAll('#appsRow .tile').length,0,'Untrusted cache must not create launchable cards');
    assert.equal(a.$('#inventoryStatus').hidden,false);
    assert.ok(a.$('#inventoryStatus').textContent.trim());
    // Let startup fetch failures settle before jsdom removes its document on close.
    await new Promise(resolve=>setTimeout(resolve,25));
    assert.deepEqual(a.errors,[]);
  });
});

test('Native inventory failure retains cached cards and is distinct from a verified empty SDK result',async t=>{
  const row={id:'R6Fixture0.youtube',name:'YouTube',icon:'',show:true};
  const cached={version:1,at:Date.now(),apps:[row]};
  const nativeBase={getCurrentApplication:()=>({getRequestedAppControl:()=>null}),launch:()=>{}};
  const failing={...nativeBase,getAppsInfo:(ok,fail)=>fail({name:'UnknownError',message:'SDK unavailable'})};
  const a=home({'gh.corevo.apps.cache.v1':cached},failing,{runtime:'vetro-monitor'});t.after(a.close);
  const b=home({},failing,{runtime:'vetro-monitor'});t.after(b.close);
  const c=home({},{...nativeBase,getAppsInfo:ok=>ok([])},{runtime:'vetro-monitor'});t.after(c.close);
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(a.w.document.querySelectorAll('#appsRow .tile').length,1,'A transient SDK error must retain validated cached metadata');
  for(const view of [a,b]){
    assert.equal(view.$('#inventoryStatus').hidden,false);
    assert.match(view.$('#inventoryStatus').textContent,/kunde|misslyck|fel|otillgäng|sparad|senast/i,'SDK failure needs explicit visible feedback');
    assert.ok(!view.requests.some(x=>x.url.endsWith('/plugins/corevo-home/api/catalog')),'Failure is not authoritative empty inventory');
  }
  assert.equal(b.w.document.querySelectorAll('#appsRow .tile').length,0);
  assert.ok(c.$('#inventoryStatus').hidden||!c.$('#inventoryStatus').textContent.trim(),'A genuine successful empty inventory is a different state from failure');
  assert.equal(JSON.parse(c.w.localStorage.getItem('gh.corevo.apps.cache.v1')).apps.length,0);
  assert.deepEqual(a.errors.concat(b.errors,c.errors),[]);
});

test('Stop dialog switches immediately between real departure owners without a 30-second loading gap',async t=>{
  // TESTDATA: official TPS envelope with fixed labels identifying the requested stop.
  // No external service is contacted; each valid foreground response resolves immediately.
  const calls=[],names={101:'TESTDATA Example North',102:'TESTDATA Example Park',103:'TESTDATA Example East'};
  const a=home({},null,{areaMode:'custom',transit:ownTransit},'http://preview.local/launcher/index.html',w=>{
    w.CorevoAreaData={mode:'custom'};
    w.fetch=async(url,options={})=>{
      const request=new URL(String(url),w.location.href);
      if(request.origin!=='https://tpsapi.ostgotatrafiken.se')throw Error('No external fixture service');
      const id=request.searchParams.get('stopAreaId');calls.push({id,signal:options.signal});
      if(options.signal&&options.signal.aborted)throw new w.DOMException('Aborted TESTDATA request','AbortError');
      assert.ok(names[id],'Only explicitly configured example stop IDs may be requested');
      const now=Date.now(),departure=new Date(now+300000).toISOString();
      return {ok:true,json:async()=>({serverLoadTime:now,versionNumber:27,sortOrder:'DepartureTime',
        groups:[[{Line:{RouteLinkKey:'TESTDATA-'+id,RunNo:49,OgtStopPointData:{stopPointAlias:'A'},
          JourneyDateTime:departure,OgtDeviatedJourneyDateTime:departure,HasRealtime:true,
          IsCanceled:false,TimeOmitted:false,LineName:'15',Towards:names[id]}}]]})};
    };
  });
  t.after(a.close);
  a.$('#homeDepartureDetails').click();
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.match(a.$('#transitRows').textContent,/TESTDATA Example North/);
  assert.doesNotMatch(a.$('#transitStatus').textContent,/Hämtar avgångar/);
  for(const [label,id] of [['Example Park','102'],['Example East','103']]){
    a.menu(label);
    await new Promise(resolve=>setTimeout(resolve,30));
    assert.match(a.$('#transitRows').textContent,new RegExp(names[id]),
      'Switching the stop must render its completed response immediately, without waiting for the next 30-second poll');
    assert.doesNotMatch(a.$('#transitStatus').textContent,/Hämtar avgångar/);
    assert.equal(calls.filter(call=>call.id===id&&!call.signal?.aborted).length,1,
      'Each selected stop needs one non-aborted request rather than a cancelled request or duplicate polling');
  }
  assert.deepEqual(a.errors,[]);
});

test('Pagehide stops both public bus owners without reactivating them through visible-page callbacks',async t=>{
  const clients={},calls=[];
  const a=home({},null,{areaMode:'custom',transit:ownTransit},'http://preview.local/launcher/index.html',w=>{
    w.CorevoAreaData={mode:'custom'};
    for(const [name,key] of [['CorevoTransit','transit'],['CorevoBusGPS','gps']]){
      let loaded;
      Object.defineProperty(w,name,{configurable:true,get:()=>loaded,set:api=>{
        loaded={...api,create(options){const handle=api.create(options);clients[key]=handle;return handle;}};
      }});
    }
    w.fetch=async(url,options={})=>{
      const origin=new URL(String(url),w.location.href).origin;
      if(!['https://tpsapi.ostgotatrafiken.se','https://posroiapi.ostgotatrafiken.se'].includes(origin))throw Error('No external fixture service');
      calls.push({url,signal:options.signal});
      if(options.signal&&options.signal.aborted)throw new w.DOMException('Aborted TESTDATA request','AbortError');
      // TESTDATA: valid empty public-source snapshots; no live network requests.
      return {ok:true,json:async()=>origin.includes('tpsapi')?{serverLoadTime:Date.now(),groups:[]}:[]};
    };
  });
  t.after(()=>{Object.defineProperty(a.w.document,'hidden',{configurable:true,value:true});a.close();});
  a.$('#homeDepartureDetails').click();
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(a.w.document.hidden,false,'This regression exercises unload before a hidden event');
  assert.deepEqual([clients.transit.state().active,clients.gps.state().active],[true,true]);
  const before=calls.length;
  a.w.dispatchEvent(new a.w.Event('pagehide'));
  assert.deepEqual([clients.transit.state().active,clients.gps.state().active],[false,false],
    'Public owner change callbacks must not reactivate live sources during page teardown');
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(calls.length,before,'Leaving the page must not create another live-source request');
  assert.deepEqual([clients.transit.state().pending,clients.gps.state().pending],[false,false]);
  a.w.dispatchEvent(new a.w.Event('pageshow'));
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.deepEqual([clients.transit.state().active,clients.gps.state().active],[true,true],
    'Returning to the visible Home restores both existing live owners');
  assert.equal(calls.length,before,'Fresh cached snapshots retain their polling TTLs through page restoration');
  assert.deepEqual(a.errors,[]);
});

test('Neutral installation leaves live sources unconfigured and guide uses existing navigation',async t=>{
 const a=home({},null,{areaMode:'off',place:null,transit:null});t.after(a.close);await new Promise(resolve=>setTimeout(resolve,350));
 assert.equal(a.w.CorevoTransit.stops.length,0);
 assert.equal(a.w.CorevoBusGPS.url,null);
 assert.ok(!a.requests.some(x=>/tpsapi|posroiapi|open-meteo/.test(x.url)));
 assert.match(a.$('#homeDeparturesBoard').textContent,/Välj dina egna/);
 a.$('#setupButton').click();assert.match(a.$('#modal').textContent,/1\. TV och installation/);
 a.menu('2. Appar och favoriter');assert.equal(a.$('#apps').classList.contains('active'),true);
 assert.deepEqual(a.errors,[]);
});
test('A package can omit the map without hiding installed apps or configuration guide',t=>{
 const a=home({},null,{areaMode:'off'});t.after(a.close);
 assert.equal(a.$('#kvarteretStage').hidden,true);
 a.$('#setupButton').click();assert.match(a.$('#modal').textContent,/3\. Område · av/);a.menu('3. Område');assert.equal(a.$('#kvarteretStage').hidden,false);
 assert.deepEqual(a.errors,[]);
});

test('Configured runtime preserves shared order, the TizenTube lock alias and private PIN input',async t=>{
  const tube='xvvl3S1TT1.TizenTubeStandalone',brew='xvvl3S1bvH.TizenBrewStandalone';
  const zina='R6Fixture0.zina',spotify='R6Fixture0.spotify',commands=[],launched=[];
  let order=[zina,tube,spotify];
  const apps=[{id:tube,name:'TizenTube',show:true},{id:brew,name:'TizenBrew',show:true},
    {id:zina,name:'ZinaTV',show:true},{id:spotify,name:'Spotify',show:true}];
  const application={getAppsInfo:ok=>ok(apps),getCurrentApplication:()=>({getRequestedAppControl:()=>null}),launch:id=>launched.push(id)};
  const a=home({'gh.order':[brew,spotify,zina],'gh.locked':[brew],'gh.pin':'p0'},application,
    {runtime:'corevo-r4',areaMode:'off'},undefined,w=>{
      w.fetch=async(url,options={})=>{
        if(url.endsWith('/corevo/api/state'))return {ok:true,json:async()=>({revision:'legacy-fixture',order})};
        if(url.endsWith('/corevo/api/command')){commands.push(JSON.parse(options.body));return {ok:true,json:async()=>({ok:true})};}
        if(url.endsWith('/status'))return {ok:true,json:async()=>({agent:{connected:true}})};
        return {ok:false,status:404,json:async()=>({error:'Unavailable fixture route'})};
      };
    });
  t.after(a.close);
  await new Promise(resolve=>setImmediate(resolve));
  const visible=()=>[...a.w.document.querySelectorAll('#appsRow [data-launch]')].map(node=>node.dataset.launch);
  assert.deepEqual(visible(),order);
  const layout=commands.find(command=>command.action==='layout');
  assert.ok(layout);
  assert.deepEqual(layout.order,order);
  assert.deepEqual(layout.locked,[tube]);
  assert.equal(layout.revision,'legacy-fixture');
  a.$('[data-launch="'+tube+'"]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(a.$('#dialogTitle').textContent,/PIN/);
  for(let i=0;i<4;i++)a.key(49);
  a.key(27);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(commands.filter(command=>command.action==='inputGuard').map(command=>command.active),[true,false]);
  assert.equal(launched.includes(tube),false);
  assert.ok(commands.every(command=>!Object.hasOwn(command,'pin')));
  assert.ok(!JSON.stringify(commands).includes('p0'));
  order=[spotify,zina,tube];
  a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(visible(),order);
  assert.deepEqual(a.errors,[]);
});

test('Configured runtime pairing and device revocation keep revision-bound commands',async t=>{
  const commands=[];
  let devices=[{id:'fixture-phone',label:'Test phone'}];
  const a=home({},null,{runtime:'corevo-r4',areaMode:'off',previewRuntime:true,tvIp:'192.0.2.10'},undefined,w=>{
    w.fetch=async(url,options={})=>{
      if(url.endsWith('/corevo/api/state'))return {ok:true,json:async()=>({revision:'pair-fixture'})};
      if(url.endsWith('/corevo/api/devices'))return {ok:true,json:async()=>({devices})};
      if(url.endsWith('/corevo/api/command')){
        const command=JSON.parse(options.body);commands.push(command);
        if(command.action==='pair')return {ok:true,json:async()=>({code:'123456',expiresAt:Date.now()+120000})};
        if(command.action==='revoke')devices=[];
        return {ok:true,json:async()=>({ok:true})};
      }
      return {ok:false,status:404,json:async()=>({error:'Unavailable fixture route'})};
    };
  });
  t.after(a.close);
  a.$('#ctrlRow [data-control="all"]').click();a.menu('Telefonfjärr');a.menu('Visa anslutningskod');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(a.$('.pair-code').textContent,'123456');
  assert.match(a.$('#modal').textContent,/192\.0\.2\.10:8099\/corevo\//);
  assert.equal(commands.find(command=>command.action==='pair').revision,'pair-fixture');
  a.menu('Tillbaka');a.menu('Parade telefoner');
  await new Promise(resolve=>setImmediate(resolve));
  a.menu('Test phone');
  assert.equal(a.w.document.activeElement.textContent,'Avbryt');
  assert.equal(commands.some(command=>command.action==='revoke'),false);
  a.menu('Återkalla');
  await new Promise(resolve=>setImmediate(resolve));
  const revoke=commands.find(command=>command.action==='revoke');
  assert.equal(revoke.deviceId,'fixture-phone');
  assert.equal(revoke.revision,'pair-fixture');
  assert.match(a.$('#modal').textContent,/Inga parade telefoner/);
  assert.deepEqual(a.errors,[]);
});
