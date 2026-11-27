'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {create}=require('./quick-home.js');
function fixture(){
 let events={},timers=[],data=[],apps=[{id:'example.video',name:'Video'}],calls=[],saved=new Map(),posts=[];
 const env={tizen:{application:{getCurrentApplication:()=>({getRequestedAppControl:()=>({appControl:{data}})})}},document:{hidden:false,addEventListener(){}},window:{addEventListener:(event,fn)=>events[event]=fn,setTimeout:fn=>timers.push(fn)},storage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},apps:()=>apps,catalog:()=>apps.map(a=>({...a,locked:true})),route:(...args)=>calls.push(args),post:async body=>posts.push(body)};
 const api=create(env);
 return {env,api,calls,saved,posts,events,timers,setApps:a=>apps=a,request:(id,nonce='1'.repeat(32))=>data=[{key:'corevo.quick.target',value:[id]},{key:'corevo.quick.requestId',value:[nonce]}],setData:v=>data=v};
}
test('Selection uses the owning app route, preserves the app identity and rejects replay',()=>{const f=fixture();f.request('example.video');assert.equal(f.api.receive(),true);assert.equal(f.calls[0][1].name,'Video');assert.equal(f.api.receive(),false);assert.equal(f.calls.length,1);});
test('Hidden Home defers a request until visible and inventory is ready',()=>{const f=fixture();f.request('example.video');f.env.document.hidden=true;assert.equal(f.api.receive(),false);f.env.document.hidden=false;f.setApps(null);assert.equal(f.api.receive(),false);f.setApps([{id:'example.video',name:'Video'}]);assert.equal(f.api.receive(),true);});
test('Unknown, Samsung Home and malformed requests cannot launch apps',()=>{const f=fixture();for(const id of ['missing','com.samsung.tv.csfs','GarageHome.launcher','example.video;sh']){f.request(id);assert.equal(f.api.receive(),false);}f.request('example.video','bad');assert.equal(f.api.receive(),false);f.setData([{key:'corevo.quick.target',value:['example.video']},{key:'corevo.quick.target',value:['example.video']}]);assert.equal(f.api.receive(),false);assert.equal(f.calls.length,0);});
test('All existing Home panels route once without requiring app inventory',()=>{const f=fixture();f.setApps(null);['home','panel:inputs','panel:settings','panel:audio'].forEach((id,i)=>{f.request(id,String(i).repeat(32));assert.equal(f.api.receive(),true);assert.equal(f.calls[i][0],id);});});
test('Failed persistent nonce storage fails closed',()=>{const f=fixture();f.request('example.video');f.env.storage.setItem=()=>{};assert.equal(f.api.receive(),false);assert.equal(f.calls.length,0);});
test('Catalog retains locks and deduplicates unchanged submissions',async()=>{const f=fixture();await Promise.all([f.api.publish(),f.api.publish()]);assert.equal(f.posts.length,1);assert.equal(f.posts[0].apps[0].locked,true);await f.api.publish();assert.equal(f.posts.length,1);f.setApps([{id:'example.audio',name:'Audio'}]);await f.api.publish();assert.equal(f.posts.length,2);});
test('Transient catalog failure can be retried on the next UI event',async()=>{const f=fixture();let attempts=0;f.env.post=async()=>{if(++attempts===1)throw Error('offline');};await f.api.publish();await f.api.publish();assert.equal(attempts,2);});

test('TV focus defers one read so a native AppControl arriving after focus is still handled',()=>{const f=fixture();f.events.focus();assert.equal(f.calls.length,0);assert.equal(f.timers.length,1);f.request('panel:settings');f.timers[0]();assert.equal(f.calls[0][0],'panel:settings');f.events.focus();assert.equal(f.calls.length,1,'Focus must not replay the same request');});

test('Native transport metadata does not discard a valid Corevo request',()=>{const f=fixture();f.setData([{key:'http://tizen.org/appcontrol/data/caller_appid',value:['native-home']},{key:'corevo.quick.target',value:['panel:settings']},{key:'corevo.quick.requestId',value:['c'.repeat(32)]}]);assert.equal(f.api.receive(),true);assert.equal(f.calls[0][0],'panel:settings');});

test('Cached inventory can receive through the owner while only verified inventory may publish',async()=>{
  const f=fixture();let verified=false;f.env.verified=()=>verified;
  await f.api.publish();
  assert.equal(f.posts.length,0,'Validated cached cards must not replace the native authoritative catalog');
  f.request('example.video','d'.repeat(32));
  assert.equal(f.api.receive(),true,'A cached app request must still reach the owning PIN/openApp route');
  assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'example.video');assert.equal(f.calls[0][1].name,'Video');
  assert.equal(f.api.receive(),false);assert.equal(f.calls.length,1,'A repeated request must still be rejected');
  verified=true;await f.api.publish();
  assert.equal(f.posts.length,1,'An SDK-verified catalog may publish afterward');
  assert.equal(f.posts[0].apps[0].id,'example.video');assert.equal(f.posts[0].apps[0].locked,true);
  await f.api.publish();assert.equal(f.posts.length,1,'Verification must retain existing catalog deduplication');
});
