/* Kvarteret scene lifecycle inside the existing Corevo Home owner. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CorevoKvarteret = api;
})(typeof window === 'object' ? window : this, function (root) {
  'use strict';
  function create(options) {
    options = options || {};
    var canvas = options.canvas, World = options.World, Data = options.Data || root.CorevoAreaData;
    var doc = options.document || root.document;
    var win = doc && doc.defaultView || root;
    var scene = null, destroyed = false, failed = false, error = null, created = 0, applied = '', appliedVehicles = '';
    var wanted = {active:false, motion:false, camera:'south', time:'dusk', view:'area', zoom:1, weather:'clear', vehicles:[]};
    var vehicleSignature = '[]', vehicleError = null;
    var media = null;
    try { if (typeof win.matchMedia === 'function') media = win.matchMedia('(prefers-reduced-motion: reduce)'); }
    catch (ignored) { /* An unavailable media query must not prevent Home from starting. */ }
    function reduced() { return !!(media && media.matches); }
    function report() {
      error = {code: 'SCENE_UNAVAILABLE', message: 'Kvartersvyn kunde inte visas. Dina appar fungerar fortfarande.'};
      if (typeof options.onError === 'function') {
        try { options.onError(error); } catch (ignored) { /* A presentation failure cannot break lifecycle cleanup. */ }
      }
    }
    function release() {
      var previous = scene;
      scene = null;
      applied = '';
      appliedVehicles = '';
      try { if (previous) previous.destroy(); }
      catch (ignored) { report(); }
      // Keep the DOM element and its CSS size, but release its backing raster.
      try { if (canvas) { canvas.width = 1; canvas.height = 1; } }
      catch (ignored) { /* A detached or unavailable canvas must not block Home. */ }
    }
    function visible() { return wanted.active && !(doc && doc.hidden) && !destroyed; }
    function selectPlace(place) {
      if (visible() && typeof options.onSelect === 'function') options.onSelect(place);
    }
    function sceneOptions() {
      return {data:Data, quality:'eco', activity:'calm', time:wanted.time==='dawn'?'day':wanted.time,
        weather:wanted.weather, paused:!wanted.motion, reducedMotion:reduced(),
        buses:false, traffic:wanted.motion, people:wanted.motion, cyclists:wanted.motion,
        camera:wanted.camera, view:wanted.view, zoom:wanted.zoom,
        insets:{top:100,bottom:110,side:26}, onSelect:selectPlace};
    }
    function copyVehicles(value) {
      if (!Array.isArray(value) || value.length > 64) return null;
      var result = [];
      for (var i=0;i<value.length;i++) {
        var v=value[i];
        if (!v || typeof v!=='object' || Array.isArray(v) || typeof v.id!=='string' || v.id.length>128 ||
            typeof v.x!=='number' || !isFinite(v.x) || typeof v.y!=='number' || !isFinite(v.y) ||
            v.bearing!=null && (typeof v.bearing!=='number' || !isFinite(v.bearing)) ||
            v.line!=null && typeof v.line!=='string' && typeof v.line!=='number' ||
            typeof v.line==='number' && !isFinite(v.line) ||
            typeof v.line==='string' && v.line.length>16 ||
            v.observedAt!=null && typeof v.observedAt!=='string' && typeof v.observedAt!=='number' ||
            v.fetchedAt!=null && typeof v.fetchedAt!=='string' && typeof v.fetchedAt!=='number' ||
            typeof v.observedAt==='string' && v.observedAt.length>64 ||
            typeof v.fetchedAt==='string' && v.fetchedAt.length>64 ||
            v.observedAt==null && v.fetchedAt==null) return null;
        result.push({id:v.id,x:v.x,y:v.y,bearing:v.bearing==null?null:v.bearing,line:v.line==null?'':String(v.line),
          observedAt:v.observedAt==null?null:v.observedAt,fetchedAt:v.fetchedAt==null?null:v.fetchedAt});
      }
      result.sort(function (a,b) { return a.id<b.id?-1:a.id>b.id?1:0; });
      return result;
    }
    function sync() {
      if (!visible()) { release(); return; }
      if (failed) return;
      try {
        if (!canvas || typeof canvas.getContext !== 'function' || typeof World !== 'function') throw new Error('UNAVAILABLE');
        var next = [wanted.camera,wanted.time,wanted.motion,wanted.view,wanted.zoom,wanted.weather,reduced()].join('|');
        if (!scene) { scene = new World(canvas, sceneOptions()); created++; }
        else if (next !== applied) scene.setOptions(sceneOptions());
        applied = next;
        if (vehicleSignature !== appliedVehicles) {
          if (typeof scene.setLiveVehicles==='function') {
            var accepted=scene.setLiveVehicles(wanted.vehicles);
            vehicleError=accepted && accepted.accepted===false?'INVALID_VEHICLES':null;
          } else if (wanted.vehicles.length) vehicleError='LIVE_VEHICLES_UNAVAILABLE';
          appliedVehicles=vehicleSignature;
        }
      } catch (ignored) {
        failed = true;
        release();
        report();
      }
    }
    function stats() {
      var value = {paused: true, animationActive: false, fps: 0, cacheBytes: 0,
        canvasWidth: canvas && canvas.width || 0, canvasHeight: canvas && canvas.height || 0, liveVehicleCount:0};
      if (scene) {
        try { value = Object.assign(value, scene.getStats()); }
        catch (ignored) { /* Diagnostics must not interfere with the launcher. */ }
      }
      return Object.assign(value, {active: visible(), allocated: !!scene, running: !!scene && value.animationActive === true,
        created: created, motion: wanted.motion, reducedMotion: reduced(), error: error, liveVehicleError:vehicleError, destroyed: destroyed});
    }
    function update(next) {
      if (destroyed) return stats();
      next = next || {};
      if (typeof next.active === 'boolean') wanted.active = next.active;
      if (typeof next.motion === 'boolean') wanted.motion = next.motion;
      if (['south', 'east', 'north', 'west', 'map'].indexOf(next.camera) >= 0) wanted.camera = next.camera;
      if (['dawn', 'day', 'dusk', 'night'].indexOf(next.time) >= 0) wanted.time = next.time;
      if (next.time==='auto') {
        var phase=next.phase;
        if (typeof options.resolveTime==='function') { try { phase=options.resolveTime(); } catch (ignored) {} }
        if (['dawn','day','dusk','night'].indexOf(phase)>=0) wanted.time=phase;
      }
      if (['area','home','route'].indexOf(next.view)>=0) wanted.view=next.view;
      if (typeof next.zoom==='number' && isFinite(next.zoom)) wanted.zoom=Math.max(1,Math.min(1.7,next.zoom));
      if (['clear','rain','snow'].indexOf(next.weather)>=0) wanted.weather=next.weather;
      if (Object.prototype.hasOwnProperty.call(next,'vehicles')) {
        var vehicles=copyVehicles(next.vehicles);
        if (vehicles) { wanted.vehicles=vehicles; vehicleSignature=JSON.stringify(vehicles); vehicleError=null; }
        else vehicleError='INVALID_VEHICLES';
      }
      if (!wanted.active) { failed = false; error = null; }
      sync();
      return stats();
    }
    function onVisibility() { sync(); }
    function onMotion() { sync(); }
    if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibility);
    if (media) {
      if (typeof media.addEventListener === 'function') media.addEventListener('change', onMotion);
      else if (typeof media.addListener === 'function') media.addListener(onMotion);
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      wanted.active = false;
      release();
      if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibility);
      if (media) {
        if (typeof media.removeEventListener === 'function') media.removeEventListener('change', onMotion);
        else if (typeof media.removeListener === 'function') media.removeListener(onMotion);
      }
    }
    function resize() {
      if (scene && visible()) {
        try { scene.resize(); } catch (ignored) { release(); failed = true; report(); }
      }
      return stats();
    }
    return {update: update, stats: stats, resize: resize, destroy: destroy};
  }
  return {create: create};
});
