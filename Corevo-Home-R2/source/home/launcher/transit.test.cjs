'use strict';
const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const transit=require('./transit.js');
const CONFIG={provider:'ostgotatrafiken',stops:[{id:'stop-north',name:'Example Alpha',areaId:101},{id:'stop-home',name:'Example Beta',areaId:202},{id:'stop-east',name:'Example Gamma',areaId:303}]};
beforeEach(()=>transit.configure(CONFIG));

// SYNTHETIC TESTDATA: provider response structure, with invented IDs and geography.
// No test uses the network; times are fixed and measured against an injected clock.
const NOW=Date.parse('2026-11-27T17:23:01+01:00');
function line(extra={}) {
  return {RouteLinkKey:'synthetic-journey-001',RunNo:49,
    OgtStopPointData:{ll:[1.004,2.006],stopPointId:'B',stopPointAlias:'B',stopPointAliasId:'b'},
    StopPointAliasFormatted:'B',IsTimingPoint:false,TimeOmitted:false,Deviations:[],
    JourneyDateTime:'2026-11-27T17:24:00+01:00',OgtDeviatedJourneyDateTime:'2026-11-27T17:25:00+01:00',
    OgtTimeUntilDepOrArr:'<span class="approx">1 min</span>',HasRealtime:true,HasPosRoi:true,
    IsCanceled:false,IsDeparture:true,LineName:'X7',LineNrReal:12345,LineTypeId:128,
    LineTypeName:'Tätortstrafik',Towards:'Example terminus',TrainNo:0,FootNotes:[],IsWalk:false,...extra};
}
function data(lines=[line()],at=NOW) {return {versionNumber:27,sortOrder:'DepartureTime',groups:[lines.map(Line=>({Line}))],serverLoadTime:at};}
function response(body) {return {ok:true,json:async()=>body};}
function deferred() {let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
async function drain() {for(let n=0;n<16;n++)await Promise.resolve();}
function clock(start=NOW) {
  let at=start,id=0;const tasks=new Map();
  return {now:()=>at,setTimeout:(fn,delay)=>{tasks.set(++id,{fn,at:at+delay});return id;},
    clearTimeout:key=>tasks.delete(key),jump:value=>{at=value;},
    pending:()=>tasks.size,
    async advance(ms) {const end=at+ms;let guard=0;
      while(true) {const next=[...tasks].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
        if(!next)break;assert.ok(++guard<1000,'Timer loop must stay bounded');tasks.delete(next[0]);at=next[1].at;next[1].fn();await drain();}
      at=end;await drain();
    }};
}
function client(fetch,extra={}) {const time=clock(),events=[];const api=transit.create({fetch,...time,change:s=>events.push(s),...extra});return {api,time,events};}

test('Neutral transit is explicitly unconfigured and cannot fetch or schedule work',async()=>{
  assert.equal(transit.configure(null),false);
  assert.deepEqual(transit.stops,[]);assert.equal(transit.stop('stop-home').areaId,null);
  let calls=0;const f=client(()=>{calls++;throw Error('No source was selected');});
  assert.equal(f.api.state().status,'unconfigured');
  f.api.setActive(true);await f.api.read(true);f.api.select('stop-east');await f.time.advance(300000);
  assert.equal(f.api.state().status,'unconfigured');assert.equal(f.api.state().active,false);
  assert.equal(calls,0);assert.equal(f.time.pending(),0);f.api.destroy();
});

test('Invalid own stop configuration fails closed instead of falling back to another place',()=>{
  for(const value of [{provider:'unknown',stops:CONFIG.stops},{provider:'ostgotatrafiken',stops:[]},
    {...CONFIG,stops:[...CONFIG.stops,CONFIG.stops[0]]},
    {...CONFIG,stops:[{id:'stop-test',name:'Example',areaId:0}]},
    {...CONFIG,stops:[{id:'stop-test',name:'Example',areaId:true}]},
    {...CONFIG,stops:[{id:'../home',name:'Example',areaId:1}]},
    {...CONFIG,stops:[{id:'stop-test',name:'Example\nunsafe',areaId:1}]}]){
    transit.configure(CONFIG);assert.equal(transit.configure(value),false);assert.deepEqual(transit.stops,[]);
  }
});

test('Explicit own stop IDs resolve to scene identities without bundled places',()=>{
  assert.deepEqual(transit.stops.map(s=>[s.id,s.areaId]),[
    ['stop-north',101],['stop-home',202],['stop-east',303]]);
  assert.equal(transit.stop('stop-home').name,'Example Beta');
});
test('Official TPS fixture retains predicted vs scheduled times, cancellation and source freshness',()=>{
  const scheduled=line({RouteLinkKey:'scheduled',HasRealtime:false,OgtDeviatedJourneyDateTime:'untrusted text'});
  const cancelled=line({RouteLinkKey:'cancelled',IsCanceled:true});
  const result=transit.parseDepartures(data([line(),scheduled,cancelled]),'stop-north',NOW);
  assert.equal(result.sourceAt,NOW);assert.equal(result.fetchedAt,NOW);
  const live=result.departures.find(row=>row.journeyKey===line().RouteLinkKey);
  assert.equal(live.scheduledAt,Date.parse(line().JourneyDateTime));
  assert.equal(live.expectedAt,Date.parse(line().OgtDeviatedJourneyDateTime));
  assert.equal(live.realtime,true);assert.equal(live.platform,'B');assert.equal(live.runNo,49);
  assert.equal(result.departures[0].journeyKey,'scheduled');
  assert.equal(result.departures[0].expectedAt,result.departures[0].scheduledAt);
  assert.equal(result.departures.find(row=>row.journeyKey==='cancelled').cancelled,true);
  assert.equal(result.vehicles,undefined,'A departure estimate cannot create a GPS vehicle');
  assert.equal(live.OgtTimeUntilDepOrArr,undefined,'Provider HTML is not a rendered departure field');
});
test('Departure parser deduplicates journeys, drops elapsed departures and bounds returned rows',()=>{
  const rows=Array.from({length:40},(_,i)=>line({RouteLinkKey:'journey-'+i}));
  rows.push(rows[0],line({RouteLinkKey:'elapsed',JourneyDateTime:'2026-11-27T17:20:00+01:00',OgtDeviatedJourneyDateTime:'2026-11-27T17:20:00+01:00'}));
  const result=transit.parseDepartures(data(rows),'stop-east',NOW);
  assert.equal(result.stopId,'stop-east');assert.equal(result.departures.length,30);
  assert.equal(new Set(result.departures.map(row=>row.id)).size,30);
  assert.equal(result.departures.some(row=>row.journeyKey==='elapsed'),false);
});
test('Stale, future, malformed and oversized departure payloads fail instead of becoming verified empty',()=>{
  for(const body of [null,{},data([],NOW-90001),data([],NOW+30001),
    {...data(),groups:Array(21).fill([])},{...data(),groups:[Array(201).fill({Line:line()})]},
    data([line({JourneyDateTime:'2026-11-27T17:24:00'})]),
    data([line({HasRealtime:'true'})]),data([line({Towards:'x'.repeat(121)})]),
    data([line({OgtDeviatedJourneyDateTime:'2026-11-29T17:25:00+01:00'})])]) {
    assert.throws(()=>transit.parseDepartures(body,'stop-north',NOW),/INVALID_DEPART/);
  }
  assert.deepEqual(transit.parseDepartures(data([]),'stop-home',NOW).departures,[]);
});
test('Foreground departure owner deduplicates reads and polls only every 30 seconds',async()=>{
  const calls=[];const f=client((url,options)=>{calls.push({url,options,at:f.time.now()});return Promise.resolve(response(data([],f.time.now())));});
  await f.api.read();assert.equal(calls.length,0);
  f.api.setActive(true);const first=f.api.read();assert.equal(f.api.read(),first);await first;
  assert.equal(calls.length,1);assert.match(calls[0].url,/stopAreaId=101&/);
  assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.cache,'no-store');
  assert.equal(calls[0].options.redirect,'error');assert.equal(f.api.state().status,'empty');
  await f.time.advance(29999);assert.equal(calls.length,1);
  await f.time.advance(1);assert.equal(calls.length,2);
  f.api.setActive(false);await f.time.advance(120000);assert.equal(calls.length,2);
  assert.equal(f.time.pending(),0);f.api.destroy();
});
test('Hiding or changing a stop aborts the request and ignores its late response',async()=>{
  const calls=[];const f=client((url,options)=>{const wait=deferred();calls.push({url,options,wait});return wait.promise;});
  f.api.setActive(true);await drain();const initial=calls[0];
  f.api.setActive(false);assert.equal(initial.options.signal.aborted,true);
  initial.wait.resolve(response(data()));await drain();assert.equal(f.api.state().sourceAt,null);
  f.api.select('stop-home');f.api.setActive(true);await drain();const old=calls[1];
  f.api.select('stop-east');await drain();const current=calls[2];
  assert.match(old.url,/stopAreaId=202&/);assert.match(current.url,/stopAreaId=303&/);
  assert.equal(old.options.signal.aborted,true);
  old.wait.resolve(response(data()));await drain();assert.equal(f.api.state().sourceAt,null);
  current.wait.resolve(response(data([])));await drain();
  assert.equal(f.api.state().stopId,'stop-east');assert.equal(f.api.state().status,'empty');
  f.api.destroy();assert.equal(f.time.pending(),0);
});
test('Timeout and HTTP failure remain errors, use backoff and never verify an empty result',async()=>{
  const calls=[];const f=client((url,options)=>{calls.push({at:f.time.now(),signal:options.signal});return new Promise(()=>{});});
  f.api.setActive(true);await drain();await f.time.advance(8000);
  assert.equal(calls[0].signal.aborted,true);assert.equal(f.api.state().status,'error');
  assert.equal(f.api.state().sourceAt,null);assert.deepEqual(f.api.state().departures,[]);
  await f.time.advance(29999);assert.equal(calls.length,1);
  await f.time.advance(1);assert.equal(calls.length,2);f.api.destroy();
  const retryTimes=[];const failed=client(()=>{retryTimes.push(failed.time.now());return Promise.resolve({ok:false});});
  failed.api.setActive(true);await drain();
  for(const gap of [30000,60000,120000])await failed.time.advance(gap);
  assert.deepEqual(retryTimes.map((t,i)=>i?t-retryTimes[i-1]:0),[0,30000,60000,120000]);
  assert.equal(failed.api.state().status,'error');failed.api.destroy();
});
test('Cached departures retain stale/error identity and expire by provider response time',async()=>{
  let count=0;const f=client(()=>++count===1?Promise.resolve(response(data())):Promise.reject(Error('offline')));
  f.api.setActive(true);await drain();assert.equal(f.api.state().status,'online');
  await f.time.advance(30000);assert.equal(f.api.state().status,'stale');
  assert.equal(f.api.state().sourceAt,NOW);assert.equal(f.api.state().departures.length,1);
  f.time.jump(NOW+200000);
  assert.equal(f.api.state().status,'stale');assert.deepEqual(f.api.state().departures,[]);
  f.api.destroy();
});

test('Operator-omitted times stay explicit, sort after known departures and never acquire a countdown',async()=>{
  const omitted=line({RouteLinkKey:'omitted-time',TimeOmitted:true,
    JourneyDateTime:'2026-11-27T17:20:00+01:00',OgtDeviatedJourneyDateTime:'2026-11-27T17:20:00+01:00'});
  const compatible=line({RouteLinkKey:'legacy-without-flag'});delete compatible.TimeOmitted;
  const body=data([omitted,compatible]);
  const parsed=transit.parseDepartures(body,'stop-north',NOW);
  assert.deepEqual(parsed.departures.map(row=>row.journeyKey),['legacy-without-flag','omitted-time']);
  assert.equal(parsed.departures[0].timeOmitted,false,'A missing provider flag remains backward compatible');
  const unavailable=parsed.departures[1];
  assert.equal(unavailable.timeOmitted,true);assert.equal(unavailable.scheduledAt,null);
  assert.equal(unavailable.expectedAt,null);assert.equal(unavailable.realtime,false,
    'Provider suppression must not be exposed as a normal clock or live countdown');
  for(const value of ['true',1,null])assert.throws(
    ()=>transit.parseDepartures(data([line({TimeOmitted:value})]),'stop-north',NOW),/INVALID_DEPART/);
  const f=client(()=>Promise.resolve(response(body)));
  f.api.setActive(true);await drain();
  assert.equal(f.api.state().departures.find(row=>row.journeyKey==='omitted-time').expectedAt,null,
    'The owning state must retain an omitted-time row without filtering null as an expired timestamp');
  f.time.jump(NOW+200000);
  assert.deepEqual(f.api.state().departures.map(row=>row.journeyKey),['omitted-time']);
  f.api.destroy();
});

test('Returning to an unfulfilled stop starts a fresh request immediately and ignores its prior generation',async()=>{
  const calls=[];const f=client((url,options)=>{const wait=deferred();calls.push({wait,signal:options.signal});return wait.promise;});
  f.api.setActive(true);await drain();assert.equal(calls.length,1);
  f.api.setActive(false);assert.equal(calls[0].signal.aborted,true);
  f.api.setActive(true);await drain();
  assert.equal(calls.length,2,'A cancelled first read must not leave a 30-second cooldown on reentry');
  assert.equal(f.time.now(),NOW);assert.equal(calls[1].signal.aborted,false);
  calls[0].wait.resolve(response(data([line({Towards:'TESTDATA stale generation'})])));
  await drain();assert.equal(f.api.state().sourceAt,null,'The old generation cannot fill the resumed view');
  calls[1].wait.resolve(response(data([line({Towards:'TESTDATA current generation'})])));
  await drain();assert.equal(f.api.state().status,'online');
  assert.equal(f.api.state().departures[0].destination,'TESTDATA current generation');
  f.api.destroy();assert.equal(f.time.pending(),0);
});
