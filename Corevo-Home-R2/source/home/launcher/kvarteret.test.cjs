'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Scene = require('./kvarteret.js');

function fixture(extra) {
  const listeners = new Map(), mediaListeners = new Set(), instances = [];
  const media = {matches: false, addListener: fn => mediaListeners.add(fn), removeListener: fn => mediaListeners.delete(fn)};
  const document = {hidden: false, defaultView: {matchMedia: () => media},
    addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); }};
  const canvas = {width: 800, height: 400, getContext: () => ({})};
  class World {
    constructor(element, options) { this.canvas = element; this.options = options; this.dead = false; this.updates = 0; this.liveCalls=0; this.live=[]; canvas.width = 800; canvas.height = 400; instances.push(this); }
    setOptions(options) { this.updates++; this.options = options; }
    setLiveVehicles(vehicles) { this.liveCalls++; this.live=vehicles.map(v=>({...v})); return {accepted:true,count:this.live.length}; }
    getStats() { return {cacheBytes: 500, paused: this.options.paused || this.options.reducedMotion,
      animationActive: !this.options.paused && !this.options.reducedMotion, liveVehicleCount:this.live.length, fps: this.options.paused || this.options.reducedMotion ? 0 : 20}; }
    destroy() { this.dead = true; }
  }
  const api = Scene.create(Object.assign({canvas, World, document}, extra));
  return {api, canvas, document, media, instances, listeners, mediaListeners};
}
test('scene is allocated lazily and static by default', () => {
  const f = fixture();
  assert.equal(f.instances.length, 0);
  const s = f.api.update({active: true});
  assert.equal(f.instances.length, 1);
  assert.equal(s.allocated, true);
  assert.equal(s.running, false);
  assert.equal(s.fps, 0);
  assert.equal(f.instances[0].options.quality, 'eco');
  assert.equal(f.instances[0].options.paused, true);
  assert.equal(f.instances[0].options.traffic, false);
  assert.equal(f.instances[0].options.people, false);
});
test('inactive view releases scene/cache and main raster; reentry recreates', () => {
  const f = fixture();
  f.api.update({active: true, camera: 'east', time: 'night'});
  let s = f.api.update({active: false});
  assert.equal(f.instances[0].dead, true);
  assert.equal(s.allocated, false);
  assert.equal(s.cacheBytes, 0);
  assert.equal(f.canvas.width, 1);
  assert.equal(f.canvas.height, 1);
  s = f.api.update({active: true});
  assert.equal(s.created, 2);
  assert.equal(f.instances[1].options.camera, 'east');
  assert.equal(f.instances[1].options.time, 'night');
});
test('unchanged UI updates do not reconfigure or redraw the static scene', () => {
  const f = fixture();
  f.api.update({active: true, time: 'day'});
  for (let i = 0; i < 20; i++) f.api.update({active: true, time: 'day'});
  assert.equal(f.instances[0].updates, 0);
  f.api.update({time: 'night'});
  assert.equal(f.instances[0].updates, 1);
});
test('document visibility releases without waiting for a parent timer', () => {
  const f = fixture();
  f.api.update({active: true, motion: true});
  f.document.hidden = true;
  f.listeners.get('visibilitychange')();
  assert.equal(f.api.stats().allocated, false);
  assert.equal(f.instances[0].dead, true);
  f.document.hidden = false;
  f.listeners.get('visibilitychange')();
  assert.equal(f.api.stats().created, 2);
});
test('explicit motion works while OS reduced motion always takes priority', () => {
  const f = fixture();
  assert.equal(f.api.update({active: true, motion: true}).running, true);
  f.media.matches = true;
  for (const fn of f.mediaListeners) fn();
  assert.equal(f.api.stats().running, false);
  assert.equal(f.api.stats().reducedMotion, true);
  assert.equal(f.instances.length, 1);
  f.media.matches = false;
  for (const fn of f.mediaListeners) fn();
  assert.equal(f.api.stats().running, true);
});
test('unsupported canvas and failed constructors do not throw or repeatedly retry', () => {
  for (const extra of [{canvas: null}, {World: function () { throw new Error('broken canvas'); }}]) {
    let notices = 0;
    const f = fixture(Object.assign({onError: () => notices++}, extra));
    assert.doesNotThrow(() => f.api.update({active: true}));
    assert.equal(f.api.stats().allocated, false);
    assert.equal(f.api.stats().error.code, 'SCENE_UNAVAILABLE');
    f.api.update({active: true});
    assert.equal(notices, 1);
    f.api.update({active: false});
    f.api.update({active: true});
    assert.equal(notices, 2);
  }
});
test('destroy is idempotent and removes visibility/motion listeners', () => {
  const f = fixture();
  f.api.update({active: true});
  f.api.destroy(); f.api.destroy();
  assert.equal(f.api.stats().destroyed, true);
  assert.equal(f.api.stats().allocated, false);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.mediaListeners.size, 0);
  assert.equal(f.api.update({active: true}).allocated, false);
});
test('selection is sent to the owner while visible and ignored after leaving', () => {
  const seen = [], f = fixture({onSelect: value => seen.push(value)});
  f.api.update({active: true});
  const choose = f.instances[0].options.onSelect;
  choose('station');
  f.api.update({active: false});
  choose('kiosk');
  assert.deepEqual(seen, ['station']);
});
test('neighborhood options preserve the owning model, map view, resolved light and real weather',()=>{
  const data={id:'test-area'},f=fixture({Data:data});
  f.api.update({active:true,motion:true,camera:'map',view:'home',zoom:9,time:'dawn',weather:'snow'});
  const options=f.instances[0].options;
  assert.equal(options.data,data);
  assert.equal(options.camera,'map');
  assert.equal(options.view,'home');
  assert.equal(options.zoom,1.7);
  assert.equal(options.time,'day');
  assert.equal(options.weather,'snow');
  assert.equal(options.quality,'eco');
  assert.equal(options.activity,'calm');
  assert.equal(options.buses,false);
  assert.equal(options.traffic,true);
  assert.equal(options.people,true);
  assert.equal(options.cyclists,true);
  f.api.update({motion:false,time:'auto',phase:'night',zoom:-2});
  assert.equal(f.instances[0].options.time,'night');
  assert.equal(f.instances[0].options.zoom,1);
  assert.equal(f.instances[0].options.traffic,false);
  assert.equal(f.instances[0].options.people,false);
  assert.equal(f.instances[0].options.cyclists,false);
  assert.equal(f.instances[0].options.buses,false);
});
test('received vehicle snapshots are copied, deduplicated across updates and cleared explicitly',()=>{
  const f=fixture(),time=Date.now();
  f.api.update({active:true});
  const initial=f.instances[0].liveCalls;
  const a={id:'bus-a',x:20,y:30,bearing:45,line:'15',observedAt:null,fetchedAt:time};
  const b={id:'bus-b',x:40,y:50,bearing:null,line:'15',observedAt:null,fetchedAt:time};
  f.api.update({vehicles:[a,b]});
  assert.equal(f.instances[0].liveCalls,initial+1);
  a.x=999;
  assert.equal(f.instances[0].live[0].x,20);
  assert.equal(f.instances[0].live[0].observedAt,null);
  f.api.update({vehicles:[b,{...a,x:20}]});
  f.api.update({active:true});
  assert.equal(f.instances[0].liveCalls,initial+1,'reordering and unchanged owner sync must not resubmit GPS');
  f.api.update({vehicles:[{...a,x:NaN}]});
  assert.equal(f.api.stats().liveVehicleError,'INVALID_VEHICLES');
  assert.equal(f.instances[0].liveCalls,initial+1);
  f.api.update({vehicles:[]});
  assert.equal(f.api.stats().liveVehicleCount,0);
  assert.equal(f.instances[0].liveCalls,initial+2);
});
test('latest received snapshot is applied once after a released scene is recreated',()=>{
  const f=fixture(),vehicle={id:'bus',x:20,y:30,line:'15',fetchedAt:Date.now()};
  f.api.update({active:true,vehicles:[vehicle]});
  f.api.update({active:false});
  f.api.update({vehicles:[{...vehicle,x:25,fetchedAt:vehicle.fetchedAt+1000}]});
  assert.equal(f.instances.length,1);
  f.api.update({active:true});
  assert.equal(f.instances.length,2);
  assert.equal(f.instances[1].liveCalls,1);
  assert.equal(f.instances[1].live[0].x,25);
});
