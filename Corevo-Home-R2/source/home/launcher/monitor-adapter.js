(function () {
  'use strict';

  var MANUAL = ['IF0phQzw47.ZinaTV', 'xvvl3S1TT1.TizenTubeStandalone',
    'xvvl3S1bvH.TizenBrewStandalone', 'rJeHak5zRg.Spotify', 'COREVOLIVE.Live', 'GaragePlay.player',
    'org.tizen.netflix-app', 'org.tizen.primevideo', 'MCmYXNxgcu.DisneyPlus', '5exPmCT0nz.svtplay', 'wYESlsUoe4.TV4',
    'skysh0WTIM.SkyShowtime', 'sntmlv8LDm.SFAnytime', 'GHI3a0zMSx.XboxGamePass', 'vbUQClczfR.Wuakitv',
    'org.tizen.browser', '9Ur5IzDKqV.TizenYouTube'];
  var HOME = 'GarageHome.launcher';
  var LIVE = 'COREVOLIVE.Live';
  var ID = /^[A-Za-z0-9_.-]+$/;
  var HOME_SAMPLE_MS = 10000;
  var SUMMARY_SAMPLE_MS = 2500;
  var FULL_SAMPLE_MS = 15000;

  function create(call, inventory, options) {
    var samples = Object.create(null);
    var pending = Object.create(null);
    var active = null;
    var outcomes = Object.create(null);

    function sample(kind, force, cadence) {
      var current = samples[kind];
      if (pending[kind]) return pending[kind];
      var interval = cadence || (kind === 'full' ? FULL_SAMPLE_MS : SUMMARY_SAMPLE_MS);
      if (!force && kind === 'summary' && samples.full && (!current || samples.full.ts > current.ts)) current = samples.full;
      if (!force && current && Date.now() - current.ts >= 0 && Date.now() - current.ts < interval) return Promise.resolve(current);
      var prior = active || Promise.resolve();
      pending[kind] = prior.then(function () { return call('/monitor?scope=' + kind); }).then(function (data) {
        if (!data || !data.bootId || !Number.isFinite(data.ts) || !data.memory ||
          (kind === 'full' && !Array.isArray(data.processes))) throw new Error('Ofullständigt Vetro-prov');
        if (samples.summary && samples.summary.bootId !== data.bootId) delete samples.summary;
        if (samples.full && samples.full.bootId !== data.bootId) delete samples.full;
        samples[kind] = data;
        return data;
      }).then(function (data) { delete pending[kind]; return data; }, function (error) {
        delete pending[kind]; throw error;
      });
      var job = pending[kind];
      active = job.then(function () {}, function () {});
      var slot = active;
      slot.then(function () { if (active === slot) active = null; });
      return pending[kind];
    }

    function resources(scope) {
      var interval = scope === 'full' ? FULL_SAMPLE_MS : scope === 'home' ? HOME_SAMPLE_MS : SUMMARY_SAMPLE_MS;
      var kind = scope === 'full' ? 'full' : 'summary';
      var failed = false;
      return sample(kind, false, interval).catch(function () { failed = true; return samples[kind]; }).then(function (data) {
        if (!data) return {status: 'unknown', source: 'Vetro 0.3.2', intervalMs: interval};
        var age = Date.now() - data.ts;
        var stale = failed || age < 0 || age > interval * 2;
        var m = data.memory;
        var used = Number.isFinite(m.totalBytes) && Number.isFinite(m.availableBytes) && m.availableBytes <= m.totalBytes ?
          m.totalBytes - m.availableBytes : null;
        var temp = data.telemetry && data.telemetry.soctemp_c;
        var result = Object.assign({}, data, {status: stale ? 'stale' : 'fresh', stale: stale,
          source: 'Vetro /monitor', sampleAt: data.ts, ageMs: age, intervalMs: interval,
          storageStale: !Number.isFinite(data.storageTs) || Math.abs(Date.now() - data.storageTs) > 60000,
          memory: Object.assign({}, m, {usedBytes: used, definition: 'MemTotal − MemAvailable'}),
          cpuDefinition: 'Total across all online cores', processCpuDefinition: '100% per core',
          temperatures: Number.isFinite(temp) ? [{label: 'SoC', value: temp, unit: '°C'}] : []});
        if (kind === 'summary') {
          delete result.processes;
          delete result.processCount;
        } else {
          var rows = result.processes || [];
          result.threadsCount = rows.every(function (row) { return Number.isInteger(row.threads); }) ?
            rows.reduce(function (sum, row) { return sum + row.threads; }, 0) : null;
          result.homeRssBytes = rows.filter(function (row) { return row.appId === HOME; }).reduce(function (sum, row) {
            return sum === null || !Number.isFinite(row.rssBytes) ? null : sum + row.rssBytes;
          }, rows.some(function (row) { return row.appId === HOME; }) ? 0 : null);
        }
        return result;
      });
    }

    function running(force, newerThan) {
      return sample('full', force).then(function (data) {
        if (newerThan && data.ts <= newerThan) {
          return new Promise(function (resolve) { setTimeout(resolve, 2100); }).then(function () {
            return sample('full', true);
          });
        }
        return data;
      }).then(function (data) {
        var apps = inventory();
        var groups = Object.create(null);
        data.processes.forEach(function (process) {
          var key = process.appId;
          if (typeof key !== 'string' || !ID.test(key) || (!apps[key] && key !== LIVE)) return;
          if (!groups[key]) groups[key] = [];
          groups[key].push(process);
        });
        var age = Date.now() - data.ts;
        var fresh = age >= 0 && age <= (force ? 5000 : FULL_SAMPLE_MS + 3000);
        var rows = Object.keys(groups).sort().map(function (key) {
          var processes = groups[key];
          var leaders = processes.filter(function (process) {
            return !processes.some(function (member) { return member.pid === process.ppid; });
          });
          var leader = leaders.length === 1 && leaders[0];
          var instance = leader && /^\d+$/.test(String(leader.startTicks)) ? leader.pid + ':' + leader.startTicks : null;
          var hasRss = processes.every(function (process) { return Number.isFinite(process.rssBytes); });
          return {id: key, name: apps[key] ? apps[key].name : 'Corevo Live', state: key === HOME && !document.hidden ? 'foreground' : 'unknown',
            media: 'unknown', canClose: fresh && !!instance && !document.hidden && MANUAL.indexOf(key) !== -1,
            canAuto: false, instance: instance,
            rssKb: hasRss ? Math.round(processes.reduce(function (sum, process) { return sum + process.rssBytes; }, 0) / 1024) : null};
        });
        return {status: fresh ? 'fresh' : 'unknown', bootId: data.bootId, sampleAt: data.ts, apps: rows, outcomes: outcomes,
          policy: {enabled: false, active: false, contact: 'unknown', location: null, seconds: 120, eligible: 0,
            protected: rows.filter(function (row) { return !row.canClose; }).length,
            unknown: rows.filter(function (row) { return row.canClose; }).length},
          revision: data.bootId + '|' + rows.map(function (row) { return row.id + ':' + row.instance; }).join('|')};
      });
    }

    function close(body) {
      var results = [];
      if (!options.canStop() || body.confirmMedia !== true || typeof body.revision !== 'string' ||
        !Array.isArray(body.apps) || !body.apps.length || body.apps.length > 16 ||
        body.apps.some(function (key) { return MANUAL.indexOf(key) === -1; })) {
        return Promise.reject(new Error('Stopp kräver uttryckligt val i Hem'));
      }
      var selected = Object.create(null);
      body.revision.split('|').slice(1).forEach(function (entry) {
        var split = entry.indexOf(':');
        selected[entry.slice(0, split)] = entry.slice(split + 1);
      });
      return running(true).then(function (start) {
        if (start.bootId !== body.revision.split('|')[0] || start.status !== 'fresh') throw new Error('Apparna har ändrats. Prova igen');
        return body.apps.reduce(function (chain, key) {
          return chain.then(function () {
            return running(true).then(function (current) {
              var now = current.apps.find(function (row) { return row.id === key; });
              if (!now || !now.canClose || !options.canStop() || current.bootId !== start.bootId || now.instance !== selected[key]) {
                return {appId: key, status: 'changed-before-stop'};
              }
              return call('/components/action', {action: 'stop', appId: key}).catch(function () { return {}; }).then(function (ack) {
                return running(true, current.sampleAt).then(function (after) {
                  var row = after.apps.find(function (entry) { return entry.id === key; });
                  var status = ack.verified && !row && after.bootId === start.bootId && after.status === 'fresh' &&
                    after.sampleAt > current.sampleAt ? 'stopped' :
                    row && row.instance && row.instance !== now.instance ? 'restarted-or-replaced' : 'stop-unconfirmed';
                  return {appId: key, status: status};
                });
              });
            }).then(function (result) { outcomes[key] = result.status; results.push(result); });
          });
        }, Promise.resolve()).then(function () { return {results: results}; });
      });
    }

    return {running: running, resources: resources, close: close, isUserApp: function (id) { return MANUAL.indexOf(id) !== -1; }};
  }

  window.CorevoMonitor = {create: create};
}());
