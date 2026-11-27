'use strict';
const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const gps=require('./bus-gps.js');
const CONFIG={bounds:[0.99,1.99,1.03,2.03],groupLineId:12345,line:'X7',width:1000,height:800,anchors:[{latitude:1,longitude:2,x:0,y:0},{latitude:1.01,longitude:2,x:0,y:800},{latitude:1,longitude:2.01,x:1000,y:0}]};
beforeEach(()=>gps.configure(CONFIG));

// SYNTHETIC TESTDATA: invented coordinates, provider IDs and names; never live calls.
// Flat 12-field records: groupLineNrReal, presentationLineNr, lineNrReal,
// runNo, startStopId, nextStopId, nextStopName, nextStopDepartureTimeText,
// latitude, longitude, bearing, specialGraphics.
const NOW=Date.parse('2026-11-27T16:27:18Z');
const actualRow=[12345,'X7',77,49,101,202,'Example stop','2 min',1.004,2.006,70,null];
const outsideSceneRow=[12345,'X7',77,50,303,101,'Example terminal','Nästa',1.02,2.02,82,null];
function row(changes={}) {const result=actualRow.slice();Object.entries(changes).forEach(([k,v])=>result[+k]=v);return result;}
function response(body) {return {ok:true,json:async()=>body};}
function deferred() {let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
async function drain() {for(let n=0;n<16;n++)await Promise.resolve();}
function clock(start=NOW) {
  let at=start,id=0;const tasks=new Map();
  return {now:()=>at,setTimeout:(fn,delay)=>{tasks.set(++id,{fn,at:at+delay});return id;},
    clearTimeout:key=>tasks.delete(key),jump:value=>{at=value;},pending:()=>tasks.size,
    async advance(ms) {const end=at+ms;let guard=0;
      while(true) {const next=[...tasks].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
        if(!next)break;assert.ok(++guard<1000,'Timer loop must stay bounded');tasks.delete(next[0]);at=next[1].at;next[1].fn();await drain();}
      at=end;await drain();
    }};
}
function client(fetch,extra={}) {const time=clock(),events=[];const api=gps.create({fetch,...time,change:s=>events.push(s),...extra});return {api,time,events};}

test('Neutral GPS has no endpoint, projection, requests or timers until configured',async()=>{
  assert.equal(gps.configure(null),false);assert.equal(gps.url,null);assert.equal(gps.project(1,2),null);
  assert.throws(()=>gps.parse(actualRow,NOW),/GPS_UNCONFIGURED/);
  let calls=0;const f=client(()=>{calls++;throw Error('No map registration was selected');});
  f.api.setActive(true);await f.api.read();await f.time.advance(300000);
  assert.equal(f.api.state().status,'unconfigured');assert.equal(f.api.state().active,false);
  assert.deepEqual(f.api.state().vehicles,[]);assert.equal(calls,0);assert.equal(f.time.pending(),0);f.api.destroy();
});

test('Invalid bounds, selectors and degenerate anchors fail closed without a default area',()=>{
  for(const value of [{...CONFIG,bounds:[1,2,0,3]},{...CONFIG,bounds:[-91,2,1,3]},
    {...CONFIG,groupLineId:0},{...CONFIG,line:'<unsafe>'},{...CONFIG,width:Infinity},
    {...CONFIG,anchors:[CONFIG.anchors[0],CONFIG.anchors[0],CONFIG.anchors[2]]},
    {...CONFIG,anchors:CONFIG.anchors.map(p=>({...p,x:0,y:0}))},
    {...CONFIG,anchors:[{...CONFIG.anchors[0],latitude:10},...CONFIG.anchors.slice(1)]}]){
    gps.configure(CONFIG);assert.equal(gps.configure(value),false);assert.equal(gps.url,null);
  }
});

test('Synthetic provider fixture keeps received coordinates and distinguishes fetch time from unknown observation time',()=>{
  const result=gps.parse(actualRow.concat(outsideSceneRow),NOW);
  assert.equal(result.feedCount,2);assert.equal(result.vehicles.length,1,'Out-of-scene vehicles must not be painted on the illustrated map');
  const bus=result.vehicles[0];
  assert.equal(bus.id,'ogtX7:49');assert.equal(bus.runNo,49);assert.equal(bus.line,'X7');
  assert.equal(bus.latitude,1.004);assert.equal(bus.longitude,2.006);assert.equal(bus.nextStopId,202);
  assert.equal(bus.fetchedAt,NOW);assert.equal(result.fetchedAt,NOW);
  assert.equal(bus.observedAt,null);assert.equal(result.observedAt,null);
  assert.ok(Number.isFinite(bus.bearing));assert.ok(bus.bearing>=0&&bus.bearing<360);
  assert.deepEqual({x:bus.x,y:bus.y},gps.project(bus.latitude,bus.longitude));
  assert.equal(bus.nextStopDepartureTimeText,undefined,'Human ETA text must not become a source timestamp');
});
test('GPS selects operator groupLineNrReal 12345 rather than the local lineNrReal 77',()=>{
  assert.match(gps.url,/filterInBounds=12345/);
  assert.equal(new URL(gps.url).searchParams.get('bounds'),'0.99,1.99,1.03,2.03');
  assert.equal(gps.parse(row({0:77,2:12345}),NOW).vehicles.length,0);
  assert.equal(gps.parse(row({2:999}),NOW).vehicles.length,1,'The group ID is the authoritative selector');
});
test('Three geographic anchors project to their registered scene pixels without hidden rounding',()=>{
  for(const [lat,lon,x,y] of [[1,2,0,0],[1.01,2,0,800],[1,2.01,1000,0]]) {
    const p=gps.project(lat,lon);assert.ok(Math.abs(p.x-x)<1e-7);assert.ok(Math.abs(p.y-y)<1e-7);
  }
  assert.equal(gps.project(NaN,2),null);assert.equal(gps.project(3,2),null);
  assert.equal(gps.project(1,'2'),null);assert.equal(gps.project(1,3),null);
});
test('Malformed GPS envelopes, oversize payloads and invalid selected records fail closed',()=>{
  for(const value of [null,{}, {data:actualRow},actualRow.slice(1),Array(12012).fill(0)]) {
    assert.throws(()=>gps.parse(value,NOW),/INVALID_GPS/);
  }
  for(const value of [row({3:NaN}),row({3:-1}),row({8:'1.004'}),row({9:Infinity}),
    row({10:361}),row({10:-1}),row({1:'77'})])assert.throws(()=>gps.parse(value,NOW),/INVALID_GPS_VEHICLE/);
  assert.throws(()=>gps.parse(actualRow,NaN),/INVALID_GPS/);
  assert.deepEqual(gps.parse([],NOW),{vehicles:[],feedCount:0,fetchedAt:NOW,observedAt:null});
});
test('GPS deduplicates run IDs and bounds the number of visible records',()=>{
  const rows=Array.from({length:12},(_,i)=>row({3:i+1})).flat();
  const result=gps.parse(actualRow.concat(actualRow,rows),NOW);
  assert.equal(result.feedCount,14);assert.equal(result.vehicles.length,8);
  assert.equal(new Set(result.vehicles.map(bus=>bus.id)).size,8);
});
test('Foreground GPS deduplicates requests, polls every 10 seconds and never extrapolates position',async()=>{
  const calls=[];const f=client((url,options)=>{calls.push({url,options,at:f.time.now()});return Promise.resolve(response(actualRow));});
  await f.api.read();assert.equal(calls.length,0);
  f.api.setActive(true);const first=f.api.read();assert.equal(f.api.read(),first);await first;
  assert.equal(calls.length,1);assert.equal(calls[0].url,gps.url);
  assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.cache,'no-store');
  assert.equal(calls[0].options.redirect,'error');assert.equal(f.api.state().status,'online');
  const initial=f.api.state().vehicles.map(bus=>({...bus}));
  await f.time.advance(9999);assert.equal(calls.length,1);
  assert.deepEqual(f.api.state().vehicles,initial,'Elapsed time must not generate interpolated or forecast GPS movement');
  await f.time.advance(1);assert.equal(calls.length,2);
  assert.equal(f.api.state().vehicles[0].latitude,initial[0].latitude);
  assert.equal(f.api.state().vehicles[0].fetchedAt,NOW+10000);
  assert.equal(f.api.state().vehicles[0].observedAt,null);
  f.api.setActive(false);assert.deepEqual(f.api.state().vehicles,[]);
  await f.time.advance(120000);assert.equal(calls.length,2);assert.equal(f.time.pending(),0);f.api.destroy();
});
test('GPS older than 30 seconds disappears even when the event loop resumed after a pause',async()=>{
  const f=client(()=>Promise.resolve(response(actualRow)));
  f.api.setActive(true);await drain();assert.equal(f.api.state().vehicles.length,1);
  f.time.jump(NOW+30000);assert.equal(f.api.state().vehicles.length,1);
  f.time.jump(NOW+30001);const state=f.api.state();
  assert.equal(state.status,'stale');assert.deepEqual(state.vehicles,[]);
  assert.equal(state.fetchedAt,NOW);assert.equal(state.observedAt,null);f.api.destroy();
});
test('Hiding GPS aborts pending work and a late reply cannot repopulate markers or schedule polling',async()=>{
  const calls=[];const f=client((url,options)=>{const wait=deferred();calls.push({wait,signal:options.signal});return wait.promise;});
  f.api.setActive(true);await drain();f.api.setActive(false);
  assert.equal(calls[0].signal.aborted,true);assert.equal(f.time.pending(),0);
  calls[0].wait.resolve(response(actualRow));await drain();
  assert.equal(f.api.state().fetchedAt,null);assert.deepEqual(f.api.state().vehicles,[]);assert.equal(f.time.pending(),0);
  f.api.setActive(true);await drain();assert.equal(calls.length,2,
    'An unfulfilled cancelled first request must retry immediately when the GPS view returns');
  assert.equal(f.time.now(),NOW,'Reentry must not wait for the old ten-second polling deadline');
  calls[1].wait.resolve(response(actualRow));await drain();assert.equal(f.api.state().vehicles.length,1);
  const count=f.events.length;f.api.destroy();await f.time.advance(120000);
  assert.equal(f.events.length,count);assert.equal(calls.length,2);assert.equal(f.time.pending(),0);
});
test('GPS network errors clear previous markers and exponential retries stay bounded at two minutes',async()=>{
  let successes=true;const times=[];const f=client(()=>{
    times.push(f.time.now());return successes?Promise.resolve(response(actualRow)):Promise.reject(Error('offline'));
  });
  f.api.setActive(true);await drain();assert.equal(f.api.state().vehicles.length,1);
  successes=false;await f.time.advance(10000);
  assert.equal(f.api.state().status,'error');assert.deepEqual(f.api.state().vehicles,[]);
  assert.equal(f.api.state().fetchedAt,NOW);
  for(const gap of [10000,20000,40000,80000,120000,120000])await f.time.advance(gap);
  assert.deepEqual(times.map((at,i)=>i?at-times[i-1]:0),[0,10000,10000,20000,40000,80000,120000,120000]);
  successes=true;await f.time.advance(120000);assert.equal(f.api.state().status,'online');
  assert.equal(f.api.state().vehicles.length,1);f.api.destroy();
});
test('GPS timeout aborts at five seconds, remains an error and observes retry cooldown',async()=>{
  const calls=[];const f=client((url,options)=>{calls.push({at:f.time.now(),signal:options.signal});return new Promise(()=>{});});
  f.api.setActive(true);await drain();await f.time.advance(4999);
  assert.equal(f.api.state().status,'loading');assert.equal(calls[0].signal.aborted,false);
  await f.time.advance(1);assert.equal(calls[0].signal.aborted,true);
  assert.equal(f.api.state().status,'error');assert.deepEqual(f.api.state().vehicles,[]);
  await f.time.advance(9999);assert.equal(calls.length,1);
  await f.time.advance(1);assert.equal(calls.length,2);f.api.destroy();
});
