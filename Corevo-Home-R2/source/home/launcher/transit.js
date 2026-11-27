/* Official transit data, shared by the existing Home card and stop dialog. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CorevoTransit = api;
})(typeof window === 'object' ? window : this, function () {
  'use strict';
  var STOPS = [];
  var UNCONFIGURED = {id:'',name:'Välj egna hållplatser i installationen',areaId:null};
  var ORIGIN = 'https://tpsapi.ostgotatrafiken.se';
  function findStop(stops,id) { return stops.filter(function (value) { return value.id === id; })[0] || stops[0] || UNCONFIGURED; }
  function stop(id) { return findStop(STOPS,id); }
  function text(value, size) { return typeof value === 'string' && value.length > 0 && value.length <= size && !/[\x00-\x1f]/.test(value); }
  function finite(value) { return typeof value === 'number' && isFinite(value); }
  function configure(value) {
    STOPS.splice(0,STOPS.length);
    if (!value || value.provider !== 'ostgotatrafiken' || !Array.isArray(value.stops) || !value.stops.length || value.stops.length > 12) return false;
    var ids = Object.create(null), valid = value.stops.every(function (item) {
      if (!item || typeof item.id !== 'string' || !/^stop-[a-z0-9-]{1,48}$/.test(item.id) || !text(item.name,80) || !finite(item.areaId) ||
          Math.floor(item.areaId) !== item.areaId || item.areaId < 1 || item.areaId > 2147483647 || ids[item.id]) return false;
      ids[item.id] = true; return true;
    });
    if (!valid) return false;
    value.stops.forEach(function (item) { STOPS.push({id:item.id,name:item.name,areaId:item.areaId}); });
    return true;
  }
  function instant(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
    var parsed = Date.parse(value); return isFinite(parsed) ? parsed : null;
  }
  function parseDepartures(data, id, now) {
    if (!data || !finite(data.serverLoadTime) || data.serverLoadTime > now + 30000 || now - data.serverLoadTime > 90000 ||
        !Array.isArray(data.groups) || data.groups.length > 20) throw new Error('INVALID_DEPARTURES');
    var rows = [], seen = Object.create(null);
    data.groups.forEach(function (group) {
      if (!Array.isArray(group) || group.length > 200) throw new Error('INVALID_DEPARTURES');
      group.forEach(function (entry) {
        var line = entry && entry.Line;
        if (!line) return;
        var omitted = line.TimeOmitted === true;
        var scheduled = omitted ? null : instant(line.JourneyDateTime), predicted = omitted ? null : line.HasRealtime ? instant(line.OgtDeviatedJourneyDateTime) : scheduled;
        var platform = line.OgtStopPointData && line.OgtStopPointData.stopPointAlias;
        if (!text(line.LineName,16) || !text(line.Towards,120) || !text(line.RouteLinkKey,160) ||
            typeof line.HasRealtime !== 'boolean' || typeof line.IsCanceled !== 'boolean' || !text(platform,12) ||
            line.TimeOmitted !== undefined && typeof line.TimeOmitted !== 'boolean' ||
            !omitted && (scheduled === null || predicted === null || Math.abs(predicted - scheduled) > 21600000 ||
            predicted > now + 86400000 || scheduled > now + 86400000)) throw new Error('INVALID_DEPARTURE');
        if (!omitted && predicted < now - 30000) return;
        var key = line.RouteLinkKey + '|' + scheduled + '|' + platform;
        if (seen[key]) return; seen[key] = true;
        rows.push({id:key,line:line.LineName,destination:line.Towards,platform:platform,scheduledAt:scheduled,
          expectedAt:predicted,timeOmitted:omitted,realtime:!omitted && line.HasRealtime,cancelled:line.IsCanceled,journeyKey:line.RouteLinkKey,
          runNo:finite(line.RunNo) ? line.RunNo : null});
      });
    });
    rows.sort(function (a,b) { return (a.expectedAt === null ? Infinity : a.expectedAt) - (b.expectedAt === null ? Infinity : b.expectedAt); });
    return {stopId:stop(id).id,sourceAt:data.serverLoadTime,fetchedAt:now,departures:rows.slice(0,30)};
  }
  function create(options) {
    options = options || {};
    var fetcher = options.fetch, now = options.now || Date.now;
    var later = options.setTimeout || setTimeout, cancel = options.clearTimeout || clearTimeout;
    var stops = STOPS.map(function (item) { return {id:item.id,name:item.name,areaId:item.areaId}; });
    var configured = stops.length > 0;
    function currentStop(id) { return findStop(stops,id); }
    var selected = currentStop(options.stopId).id, active = false, destroyed = false, generation = 0;
    var timer = null, controller = null, requestTimer = null, pending = null, due = 0, failures = 0;
    var snapshots = Object.create(null), errors = Object.create(null);
    function state() {
      var saved = snapshots[selected], current = now(), stale = !!saved && current - saved.sourceAt > 90000;
      return {stopId:selected,stop:currentStop(selected),status:!configured ? 'unconfigured' : pending && !saved ? 'loading' : errors[selected] ? saved ? 'stale' : 'error' :
        stale ? 'stale' : saved ? saved.departures.length ? 'online' : 'empty' : 'loading',
        departures:saved ? saved.departures.filter(function (row) { return row.timeOmitted || row.expectedAt >= current - 30000; }) : [],
        sourceAt:saved ? saved.sourceAt : null,fetchedAt:saved ? saved.fetchedAt : null,
        gpsStatus:'unavailable',vehicles:[],active:active,pending:!!pending};
    }
    function emit() { if (!destroyed && typeof options.change === 'function') options.change(state()); }
    function clearRequest() {
      if (requestTimer !== null) cancel(requestTimer); requestTimer = null;
      if (controller) controller.abort(); controller = null;
    }
    function stopWork() {
      if (pending) due = snapshots[selected] ? snapshots[selected].fetchedAt + 30000 : 0;
      generation++;
      if (timer !== null) cancel(timer); timer = null;
      clearRequest(); pending = null;
    }
    function schedule(delay) {
      if (!active || destroyed) return;
      if (timer !== null) cancel(timer);
      timer = later(function () { timer = null; read(false); }, Math.max(0,delay));
    }
    function read(force) {
      if (!configured || !active || destroyed) return Promise.resolve(state());
      if (pending) return pending;
      if (now() < due) { schedule(due - now()); return Promise.resolve(state()); }
      var epoch = generation, id = selected, stopInfo = currentStop(id);
      due = now() + 30000;
      controller = typeof AbortController === 'function' ? new AbortController() : null;
      var currentController = controller;
      var timeoutPromise = new Promise(function (_, reject) {
        requestTimer = later(function () {
          requestTimer = null;
          if (currentController) currentController.abort();
          reject(new Error('TRANSIT_TIMEOUT'));
        },8000);
      });
      var url = ORIGIN + '/api/v1/StopAreas/Departures?stopAreaId=' + stopInfo.areaId +
        '&maxNumberOfResultPerColumn=6&columnsPerPageCount=1&pagesCount=1';
      pending = Promise.race([Promise.resolve().then(function () {
        return fetcher(url,{credentials:'omit',cache:'no-store',redirect:'error',signal:currentController && currentController.signal});
      }).then(function (response) {
        if (!response.ok) throw new Error('TRANSIT_HTTP');
        return response.json();
      }),timeoutPromise]).then(function (data) {
        if (destroyed || !active || epoch !== generation || selected !== id) return;
        snapshots[id] = parseDepartures(data,id,now()); errors[id] = false; failures = 0;
      }).catch(function () {
        if (destroyed || !active || epoch !== generation || selected !== id) return;
        errors[id] = true; failures++; due = now() + Math.min(300000,30000 * Math.pow(2,Math.min(3,failures - 1)));
      }).then(function () {
        if (epoch !== generation) return state();
        if (requestTimer !== null) cancel(requestTimer); requestTimer = null; controller = null; pending = null;
        emit(); schedule(Math.max(0,due - now())); return state();
      });
      emit(); return pending;
    }
    return {state:state,read:read,
      setActive:function (value) {
        value = value === true && configured;
        if (destroyed || active === value) return;
        active = value;
        if (!active) stopWork(); else { emit(); read(false); }
      },
      select:function (id) {
        var next = currentStop(id).id;
        if (next === selected || destroyed) return;
        stopWork(); selected = next; due = snapshots[next] ? snapshots[next].fetchedAt + 30000 : 0; failures = 0;
        emit(); if (active) read(false);
      },
      destroy:function () { if (!destroyed) { active = false; stopWork(); destroyed = true; } }
    };
  }
  return {create:create,parseDepartures:parseDepartures,stops:STOPS,stop:stop,configure:configure};
});
