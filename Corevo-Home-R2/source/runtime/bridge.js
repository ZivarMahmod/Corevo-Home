'use strict';

var crypto = require('crypto');
var fs = require('fs');
var path = require('path');
var life = require('./lifecycle.js');
var createResources = require('./resources.js').createResources;
var createRouter = require('./router.js').createRouter;
var HOME = 'GarageHome.launcher';
var LIVE = 'COREVOLIVE.Live';
var LIVE_WGT = '/opt/usr/apps/COREVOLIVE/res/wgt';
var DATA = '/opt/usr/home/owner/apps_rw/vetrotvapp/data';
var SETTINGS = path.join(DATA, 'corevo-policy.json');
var CONF = require('./device-config.json');
var LIVE_FILES = CONF.liveHashes;
var MANUAL = [LIVE, 'IF0phQzw47.ZinaTV', 'xvvl3S1TT1.TizenTubeStandalone',
    'xvvl3S1bvH.TizenBrewStandalone', 'rJeHak5zRg.Spotify'];

function readPrivate(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) {
        if (error.code !== 'ENOENT') console.error('Corevo: kunde inte läsa sparade inställningar');
        return fallback;
    }
}
function storePrivate(file, value) {
    var temp = file + '.new';
    fs.writeFileSync(temp, JSON.stringify(value), {mode: 384});
    fs.renameSync(temp, file);
}

function init(options) {
    var key = String(fs.readFileSync(path.join(DATA, 'corevo-auth.key'), 'utf8')).trim();
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Corevo Homes TV-nyckel saknas');
    var readForeground = life.createForegroundReader(options.execute, options.powerState);
    var resources = createResources({monitor: options.monitor, readTemperature: options.readTemperature});
    var policy = readPrivate(SETTINGS, {});
    var log = [];
    var observed = false;
    var enabled = policy.enabled === true;
    var watch = null;
    var watchRunning = false;
    var released = false;
    var liveEligible = Object.keys(LIVE_FILES).length > 0;
    var lastKnown = 0;

    function appHashes() {
        var names = Object.keys(LIVE_FILES);
        if (!names.length) return Promise.resolve(false);
        return options.execute('sha256sum ' + names.map(function (name) { return LIVE_WGT + '/' + name; }).join(' '), 4000)
            .then(function (result) {
                if (result.exit_code || result.timed_out) return false;
                var lines = result.stdout.trim().split('\n');
                return lines.length === names.length && lines.every(function (line) {
                    var m = /^([a-f0-9]{64})\s+(.+)$/.exec(line);
                    return m && LIVE_FILES[path.basename(m[2])] === m[1];
                });
            }, function () { return false; });
    }
    function media(id, fg, instance) {
        if (id !== LIVE || !liveEligible || fg.partialAppId ||
            (fg.fullAppId !== HOME && fg.fullAppId !== LIVE)) return null;
        return appHashes().then(function (verified) {
            return verified ? {state: 'inactive', instance: instance, observedAt: fg.observedAt} : null;
        });
    }
    var lifecycle = life.createLifecycle({
        readApps: function () { return options.inventory(false); },
        readForeground: readForeground,
        readAppStatus: life.createAppStatusReader(options.execute),
        readMonitor: resources.snapshot,
        stopApp: options.stopApp,
        allowContext: function (fg) { return fg.fullAppId === HOME || fg.fullAppId === LIVE; },
        watchApp: function (id) { return id === LIVE && lastKnown > 0; },
        readMedia: media,
        manualIds: MANUAL,
        autoIds: liveEligible ? [LIVE] : [],
        policies: policy.apps,
        savePolicies: function (apps) {
            var next = {enabled: enabled, apps: apps};
            storePrivate(SETTINGS, next);
            policy = next;
        },
        onDecision: function (event) {
            if (event.status === 'observed-would-close' && event.appId === LIVE) observed = true;
            log.push(Object.assign({at: Date.now()}, event));
            if (log.length > 32) log.shift();
        }
    });
    function checkLive() {
        if (released || watchRunning || !lastKnown) return;
        watchRunning = true;
        options.execute('app_launcher -r COREVOLIVE.Live', 4000).then(function (result) {
            if (!result.timed_out && /^result:\s*running\s*$/im.test(result.stdout || '')) lastKnown = Date.now();
        }, function () {}).then(function () {
            if (Date.now() - lastKnown > 12000) {
                lastKnown = 0;
                lifecycle.refreshWatch();
                clearInterval(watch);
                watch = null;
            }
            watchRunning = false;
        });
    }
    lifecycle.start();
    if (enabled) lifecycle.enableAutomation();
    var router = createRouter({
        lifecycle: lifecycle, resources: resources, readForeground: readForeground,
        readJSON: options.readJSON, inventory: function () { return options.inventory(false); },
        launch: options.launch, key: options.key, icon: options.icon,
        homeKey: Buffer.from(key, 'hex'), storage: path.join(DATA, 'corevo-remote.json'),
        host: CONF.host + ':' + options.port, loopbackHost: '127.0.0.1:' + options.port, port: options.port,
        staticDir: path.join(__dirname, 'remote'), onError: console.error
    });
    return {
        route: router.route,
        homeAuthorized: router.homeAuthorized,
        noteLaunch: function (id) {
            lifecycle.noteLaunch(id);
            if (id === LIVE && liveEligible) {
                lastKnown = Date.now();
                lifecycle.refreshWatch();
                if (!watch) {
                    watch = setInterval(checkLive, 7000);
                    if (watch.unref) watch.unref();
                }
            }
        },
        diagnostics: function () {
            return {release: CONF.release, policy: enabled ? 'active' : 'observe', observed: observed, decisions: log.slice()};
        },
        activate: function () {
            if (!observed) throw new Error('Saknar verifierat observationsprov på TV:n');
            if (!enabled) {
                var next = {enabled: true, apps: policy.apps || {}};
                storePrivate(SETTINGS, next);
                policy = next;
                enabled = true;
                lifecycle.enableAutomation();
            }
            return {enabled: enabled};
        },
        shutdown: function () {
            released = true;
            if (watch) clearInterval(watch);
            lifecycle.shutdown();
            resources.shutdown();
        }
    };
}

module.exports = {init: init};
