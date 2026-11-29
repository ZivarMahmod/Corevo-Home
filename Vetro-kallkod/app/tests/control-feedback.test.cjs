'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../service/dashboard.js')(),nodes={},calls=[];
const el=id=>nodes[id]||(nodes[id]={value:'',checked:false,disabled:false,hidden:true,textContent:'',innerHTML:'',focus(){}});
let response={},fault={},pending=null,timeoutPicture=false;
const sandbox={document:{getElementById:el,querySelectorAll:()=>[],addEventListener(){}},setInterval(){},setTimeout(fn,ms){if(timeoutPicture&&ms===15000)return setImmediate(fn);},clearTimeout(timer){if(timer)clearImmediate(timer);},console,confirm:()=>true,
 fetch:async(url,opts)=>{let p=opts&&opts.body?JSON.parse(opts.body):null;calls.push({url,p});let key=(p?'POST ':'GET ')+url;
 if(pending&&key===pending.key)await pending.promise;if(fault[key])throw Error(fault[key]);
 let d=response[key];if(typeof d==='function')d=d(p);
 if(d===undefined)d=url.startsWith('/apps')?{apps:[],summary:{total:0}}:url==='/remap'?{rules:[]}:url==='/input'?{devices:[],status:{policy:{mode:'off'},events:[]}}:url.startsWith('/monitor')?{ts:Date.now(),memory:{totalBytes:1,availableBytes:0},cpu:{percent:0,cores:[]},processes:[],network:[]}:{};
 return {ok:!d.httpStatus,json:async()=>d};}
};
vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],sandbox);
const tick=()=>new Promise(r=>setImmediate(r)),latest=()=>sandbox.operationEntries[0],event=b=>({target:{closest:selector=>selector==='[data-setting]'?b:null}});
const rawPicture='/corevo/r3/settings',getPicture='GET '+rawPicture+'?category=picture',postPicture='POST '+rawPicture;
const context={revision:'c'.repeat(32)},row={id:'contrast',value:45,min:0,max:50,step:1,revision:'a'.repeat(32),canRead:true,canWrite:true};
const picture={status:'fresh',context,items:[row]};
const readback={status:'verified',changed:true,previous:45,value:40,revision:'b'.repeat(32),context};
const hasEditor=()=>el('settingGroups').innerHTML.includes('id="setting-contrast"');
(async()=>{
 await tick();
 el('dnsEnabled').checked=true;el('dnsDomains').value='ADS.example.com\nads.example.com';response['POST /dns']={enabled:true,applied:true,domains:['ads.example.com'],resolvers:['192.0.2.5'],namespaceWarnings:[]};
 let release;pending={key:'POST /dns',promise:new Promise(r=>release=r)};
 const dns=el('saveDns').onclick();assert.equal(el('saveDns').disabled,true);await el('saveDns').onclick();await tick();assert.equal(calls.filter(c=>c.url==='/dns'&&c.p).length,1);release();pending=null;await dns;
 assert.equal(latest().resultLabel,'State read');assert.match(latest().message,/DNS servers unchanged/);assert.match(latest().message,/not been verified/);assert.equal(el('saveDns').disabled,false);
 response['POST /dns'].namespaceWarnings=['skipped_namespace:7'];await el('saveDns').onclick();assert.equal(latest().state,'warning');
 response['POST /dns'].applied=false;await el('saveDns').onclick();assert.equal(latest().state,'warning');
 el('mqttEnabled').checked=true;el('mqttPort').value='1883';el('mqttPassword').value='SECRET_DO_NOT_LOG';response['POST /mqtt']={config:{enabled:true},status:{state:'connecting'}};response['GET /mqtt']={config:{enabled:true},status:{state:'connecting'}};
 await el('saveMqtt').onclick();assert.equal(latest().resultLabel,'Saved');assert.match(latest().message,/not confirmed/);assert.ok(!el('operationItems').innerHTML.includes('SECRET_DO_NOT_LOG'));assert.equal(el('mqttPassword').value,'');
 fault['GET /mqtt']='Diagnostica offline';await el('saveMqtt').onclick();assert.equal(latest().state,'warning');assert.match(latest().message,/Configuration saved/);assert.match(latest().message,/View refresh failed/);delete fault['GET /mqtt'];
 const rule={id:'rule_one',enabled:true,trigger:{type:'physical',value:'68'},actions:[{type:'launch',appId:'example.app'}]};response['POST /remap']=p=>({rules:p.rules,persisted:false});await sandbox.saveRuleSet([rule],'Aggiunta',el('saveRule'));assert.equal(latest().state,'warning');assert.match(latest().message,/in memory/);assert.match(latest().message,/lost on restart/);
 response['POST /remap']=p=>({rules:p.rules,persisted:true});await sandbox.saveRuleSet([],'Delete shortcut',el('saveRule'));assert.equal(latest().state,'success');assert.match(latest().message,/interception resumes automatically/);assert.match(latest().message,/Test the actions separately/);
 response['POST /remap']={rules:[],persisted:true};await sandbox.saveRuleSet([rule],'Aggiunta',el('saveRule'));assert.equal(latest().state,'warning');assert.match(latest().message,/do not match/);
 response['GET /tv-settings']={items:[{id:'contrast',label:'Contrast',value:41,writable:true,group:'picture'}],network:{},device:{}};
 el('setting-contrast').value='40';const b={dataset:{setting:'contrast'},disabled:false,textContent:'Save'};
 const save=()=>el('settingGroups').onclick(event(b)), posts=()=>calls.filter(c=>c.url===rawPicture&&c.p);
 for(const unavailable of [{...picture,items:[{...row,canWrite:false}]},{...picture,items:[{...row,canRead:false,value:null}]},
   {...picture,items:[]},{status:'fresh',items:'invalid'},{...picture,context:{revision:'invalid'}},
   ...[404,401,403,409,503].map(httpStatus=>({httpStatus,error:'Picture unavailable'}))]){
  response[getPicture]=unavailable;await sandbox.loadTVSettings();assert.equal(hasEditor(),false);await save();assert.equal(posts().length,0);
  if(unavailable.httpStatus||unavailable.items==='invalid')assert.match(el('settingGroups').innerHTML,/>41</);
  if(unavailable.items?.length===0||unavailable.items?.[0]?.canRead===false)assert.match(el('settingGroups').innerHTML,/>Unknown</);
 }
 pending={key:getPicture,promise:new Promise(()=>{})};timeoutPicture=true;await sandbox.loadTVSettings();
 pending=null;timeoutPicture=false;assert.match(el('settingStatus').textContent,/timed out/);assert.equal(hasEditor(),false);
 let stale;
 response[getPicture]=picture;
 // Give the older GET its own deferred response before starting a newer failed refresh.
 const originalFetch=sandbox.fetch;sandbox.fetch=(url,opts)=>url===rawPicture+'?category=picture'?
   new Promise(resolve=>{stale=()=>resolve({ok:true,json:async()=>picture});}):originalFetch(url,opts);
 const earlier=sandbox.loadTVSettings();sandbox.fetch=originalFetch;
 response[getPicture]={httpStatus:503,error:'TV offline'};await sandbox.loadTVSettings();stale();await earlier;
 assert.equal(hasEditor(),false);assert.match(el('settingStatus').textContent,/TV offline/);

 response[getPicture]=picture;await sandbox.loadTVSettings();assert.equal(hasEditor(),true);
 assert.match(el('settingGroups').innerHTML,/value="45"/,'editor uses the R3 value, not the legacy value');
 release=null;pending={key:postPicture,promise:new Promise(r=>release=r)};
 response[postPicture]=readback;const saving=save();assert.equal(hasEditor(),false);
 sandbox.settingsSection='network';sandbox.renderTVSettings();await save();await tick();
 assert.deepEqual(posts().map(c=>c.p),[{id:'contrast',value:40,revision:'a'.repeat(32)}]);
 release();pending=null;await saving;sandbox.settingsSection='picture';sandbox.renderTVSettings();
 assert.equal(latest().resultLabel,'Value read back');assert.match(latest().message,/45 → 40/);assert.equal(sandbox.settingBusy,false);

 for(const invalid of [{previous:44},{previous:undefined},{value:41},{status:'submitted'},{revision:undefined},
   {context:{revision:'d'.repeat(32)}},{httpStatus:409,error:'Changed context'},{httpStatus:503,status:'outcome_unknown',error:'Unknown outcome'}]){
  await sandbox.loadTVSettings();const before=posts().length;response[postPicture]={...readback,...invalid};await save();
  assert.equal(latest().state,'warning');assert.doesNotMatch(latest().message,/read back from the TV/);
  assert.equal(hasEditor(),false);await save();assert.equal(posts().length,before+1);
 }
 response[postPicture]=readback;await sandbox.loadTVSettings();fault[getPicture]='Picture refresh offline';await save();
 assert.match(latest().message,/45 → 40 read back/);assert.match(latest().message,/View refresh failed/);delete fault[getPicture];
 response[getPicture]=picture;await sandbox.loadTVSettings();el('setting-contrast').value='45';
 response[postPicture]={...readback,changed:false,value:45,revision:row.revision};await save();assert.match(latest().message,/Already 45/);
 assert.ok(!calls.some(c=>c.url==='/tv-settings'&&c.p));
 sandbox.hbbtvData={value:20,off:false};sandbox.settingsSection='privacy';response['POST /hbbtv']={off:true,value:19,changed:true};response['GET /hbbtv']={off:true,value:19};response['GET /privacy']={hbbtv:{},adId:{},acr:{},agreements:[]};await el('settingGroups').onchange({target:{dataset:{hbbtvSwitch:''},checked:false}});assert.equal(latest().resultLabel,'Value read back');assert.match(latest().message,/HbbTV off/);assert.match(latest().message,/20 → 19/);assert.match(latest().message,/red button/);assert.equal(sandbox.hbbtvData.value,19,'Quick settings and TV settings share the HbbTV state');
 response['POST /input']={status:{policy:{mode:'filter',connected:false}}};await sandbox.policy('filter');assert.equal(latest().state,'warning');assert.match(latest().message,/not confirmed/);
 response['POST /input']={status:{policy:{mode:'filter',connected:true}}};await sandbox.policy('filter');assert.equal(latest().state,'success');assert.match(latest().message,/Test a configured key/);
 assert.match(html,/<input id="filter" type="checkbox" role="switch">/);
 response['GET /input']={devices:[],status:{policy:{mode:'off'},preference:{enabled:true},events:[]}};await sandbox.pollInput();assert.equal(el('filter').checked,true,'saved switch remains on while waiting for the device');
 response['POST /input']={status:{policy:{mode:'off',connected:false}}};response['GET /input'].status.preference.enabled=false;el('filter').checked=false;await el('filter').onchange();assert.equal(calls.filter(c=>c.url==='/input'&&c.p).at(-1).p.mode,'off');assert.equal(el('filter').checked,false);
 fault['POST /input']='disk full';el('filter').checked=true;await el('filter').onchange();assert.equal(el('filter').checked,false,'failed save restores the confirmed switch state');delete fault['POST /input'];
 console.log('PASS control feedback: DNS scope, MQTT saved vs connected, secret omission, rule durability, settings readback, HbbTV visual limits, input connectivity');
})().catch(e=>{console.error(e);process.exitCode=1});
