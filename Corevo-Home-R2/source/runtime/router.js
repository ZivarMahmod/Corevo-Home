'use strict';

var crypto = require('crypto');
var fs = require('fs');
var path = require('path');
var URL = require('url').URL;

var HOME_APP = 'GarageHome.launcher';
var LIVE_APP = 'COREVOLIVE.Live';
var APP_ID = /^[A-Za-z0-9_.-]{1,120}$/;
var COOKIE = 'corevo_remote';
var AMBIENT = {enabled: true, minutes: 5, mode: 'clock', interval: 60, date: true};
var SOURCES = [
    {id: 'hdmi1', name: 'HDMI 1', key: 'XF86DiscretHDMI1', type: 13},
    {id: 'hdmi2', name: 'HDMI 2', key: 'XF86DiscretHDMI2', type: 14},
    {id: 'hdmi3', name: 'HDMI 3', key: 'XF86DiscretHDMI3', type: 15},
    {id: 'hdmi4', name: 'HDMI 4', key: 'XF86DiscretHDMI4', type: 16},
    {id: 'tv', name: 'Live TV', key: 'XF86DiscretSourceTV', type: 0}
];
var KEYS = {
    up: 'Up', down: 'Down', left: 'Left', right: 'Right', ok: 'Return', back: 'XF86Back',
    play: 'XF86AudioPlay', pause: 'XF86AudioPause',
    volumeUp: 'XF86AudioRaiseVolume', volumeDown: 'XF86AudioLowerVolume', mute: 'XF86AudioMute'
};
var STATIC = {
    '/corevo/': ['index.html', 'text/html; charset=utf-8'],
    '/corevo/remote.js': ['remote.js', 'text/javascript; charset=utf-8'],
    '/corevo/remote.css': ['remote.css', 'text/css; charset=utf-8'],
    '/corevo/corevo-symbol.svg': ['corevo-symbol.svg', 'image/svg+xml'],
    '/corevo/outfit.woff2': ['outfit.woff2', 'font/woff2']
};
var CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
    "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function object(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function problem(code, message) { var error = new Error(message); error.statusCode = code; return error; }
function check(condition, code, message) { if (!condition) throw problem(code, message); }
function id() { return crypto.randomBytes(12).toString('hex'); }
function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function unique(values) { return Array.isArray(values) && new Set(values).size === values.length; }

function createRouter(options) {
    var now = options.now || Date.now;
    var readJSON = options.readJSON;
    var storage = options.storage;
    var lifecycle = options.lifecycle;
    var resources = options.resources;
    var lanHost = options.host;
    var launchOwner = id();
    var revisionNumber = 0;
    var layoutRev = 0;
    var ready = false;
    var inputGuard = false;
    var layout = {visible: [], order: [], locked: []};
    var ambient = Object.assign({}, AMBIENT);
    var privacy = false;
    var devices = [];
    var pending = null;
    var lastPairAt = 0;
    var pairAttempts = [];
    var recent = new Map();
    var commands = Promise.resolve();
    var queueSize = 0;
    var foregroundCache = null;
    var foregroundRequest = null;

    if (storage) {
        try {
            var saved = JSON.parse(fs.readFileSync(storage, 'utf8'));
            if (validAmbient(saved.ambient)) ambient = saved.ambient;
            if (typeof saved.privacy === 'boolean') privacy = saved.privacy;
            if (object(saved.layout) && Array.isArray(saved.layout.order)) layout.order = saved.layout.order.slice(0, 150);
            if (Array.isArray(saved.devices)) devices = saved.devices.filter(function (d) {
                return object(d) && /^[a-f0-9]{24}$/.test(d.id) && /^[a-f0-9]{64}$/.test(d.hash) &&
                    typeof d.label === 'string' && Number.isFinite(d.expiresAt) && d.expiresAt > now();
            }).slice(0, 8);
        } catch (error) {
            if (error.code !== 'ENOENT') options.onError('Corevo Remote saved preferences could not be loaded');
        }
    }

    function validAmbient(value) {
        return object(value) && typeof value.enabled === 'boolean' && typeof value.date === 'boolean' &&
            [2, 5, 10, 15, 30].indexOf(value.minutes) !== -1 &&
            ['clock', 'slideshow', 'color'].indexOf(value.mode) !== -1 &&
            [30, 60, 120].indexOf(value.interval) !== -1;
    }

    function persist(next) {
        if (!storage) return;
        var bytes = JSON.stringify(Object.assign({layout: layout, ambient: ambient, privacy: privacy, devices: devices}, next));
        var temp = storage + '.new';
        fs.writeFileSync(temp, bytes, {mode: 384});
        fs.renameSync(temp, storage);
    }

    function send(res, code, data, extra) {
        res.writeHead(code, Object.assign({
            'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'
        }, extra));
        res.end(JSON.stringify(data));
    }

    function failure(res, err) {
        var code = err.statusCode || 503;
        send(res, code, {error: code === 503 ? 'TV:n kunde inte bekräfta åtgärden' : err.message, code: err.code || null});
    }

    function local(req) {
        var host = req.headers.host || '';
        return !!req.socket && /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress) &&
            (host === options.loopbackHost || host === 'localhost:' + options.port) &&
            (req.headers.origin === undefined || req.headers.origin === 'null');
    }

    function homeAuthorized(req) {
        var credential = req.headers['x-corevo-home'];
        return typeof credential === 'string' && /^[a-f0-9]{64}$/.test(credential) &&
            options.homeKey && crypto.timingSafeEqual(Buffer.from(credential, 'hex'), options.homeKey);
    }

    function client(req) {
        var match = new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})(?:;|$)').exec(req.headers.cookie || '');
        if (!match) return null;
        var hash = Buffer.from(sha(match[1]), 'hex');
        return devices.find(function (device) {
            return device.expiresAt > now() && crypto.timingSafeEqual(hash, Buffer.from(device.hash, 'hex'));
        }) || null;
    }

    function foreground(force) {
        if (foregroundRequest) return foregroundRequest;
        if (!force && foregroundCache && now() - foregroundCache.at < 1000) return Promise.resolve(foregroundCache.data);
        foregroundRequest = Promise.resolve().then(options.readForeground).catch(function () { return null; }).then(function (data) {
            if (data && (!Number.isFinite(data.observedAt) || now() - data.observedAt > 4000)) data = null;
            foregroundCache = {at: now(), data: data};
            foregroundRequest = null;
            return data;
        });
        return foregroundRequest;
    }

    function state(fg) {
        var connected = !!fg && fg.powerState === 'on';
        var foregroundId = connected ? fg.fullAppId : null;
        var source = connected && SOURCES.find(function (row) { return row.type === fg.sourceType; });
        var overlay = connected && !!fg.partialAppId;
        var info;
        try { info = typeof options.deviceInfo === 'function' ? options.deviceInfo() : options.deviceInfo; }
        catch (error) { info = null; }
        return {
            model: info && typeof info.model === 'string' && /^[^\x00-\x1f]{1,80}$/.test(info.model) ? info.model : null,
            revision: [launchOwner, revisionNumber, connected ? fg.bootId : 'unknown', foregroundId || '',
                overlay ? fg.partialAppId : '', source ? source.id : ''].join(':'),
            layoutRev: layoutRev, layoutReady: ready, serverTime: now(),
            foreground: foregroundId, connected: connected, overlay: overlay,
            activeSource: source ? source.id : null,
            apps: ready ? layout.visible.map(function (entry) {
                return {id: entry.id, name: entry.name, locked: layout.locked.indexOf(entry.id) !== -1,
                    icon: '/corevo/api/icon?appId=' + encodeURIComponent(entry.id)};
            }) : [],
            order: layout.order.slice(), sources: SOURCES.map(function (row) { return {id: row.id, name: row.name}; }),
            ambient: ambient, privacy: privacy, casting: null,
            features: {remote: true, layout: true, running: true, resources: true, ambient: true, textInput: false,
                transport: 'lan-http', pwa: false, live: false, capture: false}
        };
    }

    function setLayout(p, fg) {
        check(unique(p.order) && unique(p.locked) && Array.isArray(p.visible) && p.visible.length <= 150 &&
            p.order.length === p.visible.length && p.locked.length <= p.visible.length, 400, 'Ogiltig applista');
        var entries = p.visible.map(function (row) {
            check(object(row) && typeof row.id === 'string' && APP_ID.test(row.id) && typeof row.name === 'string' &&
                row.name.length > 0 && row.name.length <= 100 && !/[\x00-\x1f\x7f]/.test(row.name), 400, 'Ogiltig app');
            return {id: row.id, name: row.name};
        });
        var ids = entries.map(function (entry) { return entry.id; });
        check(unique(ids) && p.order.every(function (key) { return ids.indexOf(key) !== -1; }) &&
            p.locked.every(function (key) { return ids.indexOf(key) !== -1; }), 400, 'Appordningen stämmer inte med applistan');
        return options.inventory().then(function (result) {
            check(!result.registryError, 503, 'Appregistret svarar inte');
            var installed = new Set(result.apps.filter(function (row) {
                return row.disabled !== true && row.appId !== HOME_APP && row.appId !== LIVE_APP &&
                    row.appId !== '9Ur5IzDKqV.TizenYouTube' && (row.show === true ||
                        ['xvvl3S1TT1.TizenTubeStandalone','xvvl3S1bvH.TizenBrewStandalone'].indexOf(row.appId) !== -1);
            }).map(function (row) { return row.appId; }));
            var allowed = entries.filter(function (entry) { return installed.has(entry.id); });
            var next = {visible: allowed, order: p.order.filter(function (key) { return installed.has(key); }),
                locked: p.locked.filter(function (key) { return installed.has(key); })};
            if (JSON.stringify(next) !== JSON.stringify(layout)) {
                persist({layout: next});
                layout = next;
                layoutRev++;
                revisionNumber++;
            }
            ready = true;
            return state(fg);
        });
    }

    function pair() {
        var time = now();
        check(!lastPairAt || time - lastPairAt >= 2000, 429, 'Vänta innan du hämtar en ny kod');
        check(devices.filter(function (row) { return row.expiresAt > time; }).length < 8, 409, 'Återkalla en telefon först');
        lastPairAt = time;
        var code = String(100000 + crypto.randomBytes(4).readUInt32BE(0) % 900000);
        pending = {code: code, expiresAt: time + 120000, tries: 0};
        return {code: code, expiresAt: pending.expiresAt, url: 'http://' + lanHost + '/corevo/'};
    }

    function confirmPair(res, p) {
        var time = now();
        pairAttempts = pairAttempts.filter(function (at) { return time - at < 60000; });
        check(pairAttempts.length < 12, 429, 'För många försök. Vänta en minut');
        pairAttempts.push(time);
        check(pending && pending.expiresAt > time && pending.tries < 5, 401, 'Visa en ny kod på TV:n');
        pending.tries++;
        check(typeof p.code === 'string' && /^\d{6}$/.test(p.code) &&
            crypto.timingSafeEqual(Buffer.from(p.code), Buffer.from(pending.code)), 401, 'Koden stämmer inte');
        var key = crypto.randomBytes(32).toString('hex');
        var device = {id: id(), hash: sha(key), label: String(p.label || 'Telefon').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 48) || 'Telefon',
            pairedAt: time, expiresAt: time + 30 * 86400000};
        var next = devices.filter(function (row) { return row.expiresAt > time; }).concat(device);
        persist({devices: next});
        devices = next;
        pending = null;
        send(res, 200, {ok: true}, {'Set-Cookie': COOKIE + '=' + key + '; Path=/corevo/; Max-Age=2592000; HttpOnly; SameSite=Strict'});
    }

    function mobileApp(key) {
        return ready && layout.visible.some(function (row) { return row.id === key; }) && layout.locked.indexOf(key) === -1;
    }

    function observe(checkState, deadline) {
        return foreground(true).then(function (fg) {
            if (fg && checkState(fg)) return {status: 'verified', foreground: fg.fullAppId, sourceType: fg.sourceType};
            if (now() >= deadline) return {status: 'sent'};
            return new Promise(function (resolve) { setTimeout(resolve, 350); }).then(function () { return observe(checkState, deadline); });
        });
    }

    function apply(p, tv, device) {
        if (['close', 'closeInactive', 'policy'].indexOf(p.action) !== -1) {
            check(tv, 403, 'Åtgärden görs på TV:n');
            return lifecycle[p.action](p);
        }
        if (p.action === 'noteLaunch') {
            check(tv && typeof p.appId === 'string' && APP_ID.test(p.appId), 403, 'Åtgärden görs på TV:n');
            lifecycle.noteLaunch(p.appId);
            return Promise.resolve({ok: true});
        }
        return foreground(true).then(function (fg) {
            check(now() - p.issuedAt <= (tv ? 15000 : 6500), 409, 'Kommandot har gått ut');
            check(p.revision === state(fg).revision, 409, 'TV-läget ändrades. Försök igen');
            if (tv) {
                if (p.action === 'layout') return setLayout(p, fg);
                if (p.action === 'pair') return pair();
                if (p.action === 'revoke' || p.action === 'revokeAll') {
                    var left = p.action === 'revokeAll' ? [] : devices.filter(function (row) { return row.id !== p.deviceId; });
                    persist({devices: left}); devices = left;
                    if (p.action === 'revokeAll') pending = null;
                    return {ok: true};
                }
                if (p.action === 'inputGuard') {
                    check(typeof p.active === 'boolean', 400, 'Ogiltigt låstillstånd');
                    if (inputGuard !== p.active) { inputGuard = p.active; revisionNumber++; }
                    return {ok: true};
                }
                if (p.action === 'ambient') {
                    check(validAmbient(p), 400, 'Ogiltig Ambient-inställning');
                    var settings = {enabled: p.enabled, minutes: p.minutes, mode: p.mode, interval: p.interval, date: p.date};
                    persist({ambient: settings}); ambient = settings; revisionNumber++; return state(fg);
                }
                if (p.action === 'privacy') {
                    check(typeof p.enabled === 'boolean', 400, 'Ogiltigt integritetsläge');
                    persist({privacy: p.enabled}); privacy = p.enabled; revisionNumber++; return state(fg);
                }
            }
            check(tv || devices.indexOf(device) !== -1 && device.expiresAt > now(), 401, 'Para telefonen igen');
            if (p.action === 'reorder') {
                check(ready && unique(p.order) && p.order.length === layout.order.length &&
                    p.order.every(function (key) { return layout.order.indexOf(key) !== -1; }), 400, 'Ogiltig appordning');
                var next = Object.assign({}, layout, {order: p.order.slice()});
                persist({layout: next}); layout = next; layoutRev++; revisionNumber++;
                return state(fg);
            }
            check(['home', 'launch', 'source', 'key'].indexOf(p.action) !== -1, 403, 'Kommandot stöds inte för mobilstyrning');
            check(fg && fg.powerState === 'on', 409, 'TV:n är frånkopplad eller i vänteläge');
            if (p.action === 'home' || p.action === 'launch') {
                var appId = p.action === 'home' ? HOME_APP : p.appId;
                check(!inputGuard && !fg.partialAppId && (p.action === 'home' || mobileApp(appId)), 403, 'Appen är låst eller en dialog är öppen');
                return options.launch(appId).then(function () {
                    return observe(function (data) { return data.fullAppId === appId; }, now() + 2800);
                });
            }
            if (p.action === 'source') {
                var source = SOURCES.find(function (row) { return row.id === p.source; });
                check(source && !inputGuard && !fg.partialAppId, 403, 'Källan är inte tillgänglig');
                return options.key(source.key).then(function () {
                    return observe(function (data) { return data.sourceType === source.type && data.fullAppId !== HOME_APP; }, now() + 2200);
                });
            }
            check(Object.prototype.hasOwnProperty.call(KEYS, p.key), 400, 'Knappen stöds inte');
            var volume = ['volumeUp','volumeDown','mute'].indexOf(p.key) !== -1;
            check(volume || (!inputGuard && !fg.partialAppId && ready && !layout.locked.length &&
                (fg.fullAppId === HOME_APP || mobileApp(fg.fullAppId))), 403, 'Använd TV:ns fjärrkontroll i denna vy');
            return options.key(KEYS[p.key]).then(function () { return {status: 'sent'}; });
        });
    }

    function enqueue(p, tv, device) {
        var time = now();
        check(typeof p.id === 'string' && /^[A-Za-z0-9_-]{4,72}$/.test(p.id) &&
            typeof p.revision === 'string' && p.revision.length <= 240 && Number.isFinite(p.issuedAt) &&
            p.issuedAt <= time + 3500 && time - p.issuedAt <= (tv ? 15000 : 6500), 400, 'Kommandot är ogiltigt eller har gått ut');
        var key = (tv ? 'tv' : device.id) + ':' + p.id;
        var bodyHash = sha(JSON.stringify(p));
        var existing = recent.get(key);
        if (existing) {
            check(existing.hash === bodyHash, 409, 'Kommandonumret är redan använt');
            return existing.promise;
        }
        recent.forEach(function (entry, index) { if (time - entry.at > 30000) recent.delete(index); });
        check(queueSize < 8 && recent.size < 256, 429, 'TV:n är upptagen. Försök igen');
        queueSize++;
        var task = commands.then(function () {
            check(now() - p.issuedAt <= (tv ? 15000 : 6500), 409, 'Kommandot har gått ut');
            check(tv || devices.indexOf(device) !== -1 && device.expiresAt > now(), 401, 'Para telefonen igen');
            return apply(p, tv, device);
        });
        recent.set(key, {hash: bodyHash, promise: task, at: time});
        commands = task.then(function () { queueSize--; }, function () { queueSize--; });
        return task;
    }

    function sendFile(res, file) {
        fs.readFile(path.join(options.staticDir, file[0]), function (error, data) {
            if (error) return send(res, 404, {error: 'Sidan saknas'});
            res.writeHead(200, {'Content-Type': file[1], 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY',
                'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache'});
            res.end(data);
        });
    }

    function route(req, res, routePath) {
        if (routePath !== '/corevo' && routePath.indexOf('/corevo/') !== 0) return false;
        var loopback = local(req);
        var tv = loopback && homeAuthorized(req);
        var origin = req.headers.origin;
        var method = req.method;
        if (loopback) {
            if (origin === 'null') { res.setHeader('Access-Control-Allow-Origin', 'null'); res.setHeader('Vary', 'Origin'); }
            if (method === 'OPTIONS') {
                res.writeHead(204, {'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Corevo-Home'});
                res.end();
                return true;
            }
        } else if (req.headers.host !== lanHost || (origin !== undefined && origin !== 'http://' + lanHost) ||
                req.headers['sec-fetch-site'] === 'cross-site' || (method === 'POST' && origin !== 'http://' + lanHost)) {
            send(res, 403, {error: 'Begäran är inte från Corevo Remote'});
            return true;
        }
        if (method === 'GET' && routePath === '/corevo') {
            res.writeHead(302, {Location: '/corevo/'}); res.end(); return true;
        }
        if (method === 'GET' && Object.prototype.hasOwnProperty.call(STATIC, routePath)) {
            sendFile(res, STATIC[routePath]); return true;
        }
        if (loopback && !tv) { send(res, 401, {error: 'Corevo Homes TV-nyckel saknas'}); return true; }
        if (!tv && method === 'POST' && routePath === '/corevo/api/pair') {
            readJSON(req, res, function (p) {
                try { confirmPair(res, p); } catch (e) { failure(res, e); }
            }, 2048);
            return true;
        }
        var device = tv ? null : client(req);
        if (!tv && !device) { send(res, 401, {error: 'Para telefonen med en kod från TV:n'}); return true; }
        if (method === 'POST' && routePath === '/corevo/api/command') {
            readJSON(req, res, function (p) {
                Promise.resolve().then(function () { return enqueue(p, tv, device); })
                    .then(function (result) { send(res, 200, result); }, function (error) { failure(res, error); });
            }, 24576);
            return true;
        }
        if (method !== 'GET') { send(res, 405, {error: 'Åtgärden stöds inte'}); return true; }
        var job, query;
        if (routePath === '/corevo/api/resources' || routePath === '/corevo/api/icon') {
            try { query = new URL(req.url, 'http://127.0.0.1').searchParams; }
            catch (error) { send(res, 400, {error: 'Ogiltig adress'}); return true; }
        }
        if (routePath === '/corevo/api/state') job = foreground(false).then(state);
        else if (routePath === '/corevo/api/running') job = lifecycle.running().then(function (result) {
            if (tv) return result;
            return {status: result.status, apps: result.apps.filter(function (row) { return mobileApp(row.id); }).map(function (row) {
                return {id: row.id, name: row.name, state: row.state, media: row.media};
            })};
        });
        else if (routePath === '/corevo/api/resources' && tv) {
            var view = query.get('view'), scope = query.get('scope');
            if (!view || !/^[A-Za-z0-9_-]{1,72}$/.test(view) || ['summary', 'full', 'home'].indexOf(scope) < 0) {
                send(res, 400, {error: 'Ogiltig mätvy'}); return true;
            }
            job = resources.read(scope, view);
        } else if (routePath === '/corevo/api/devices' && tv) {
            job = Promise.resolve({devices: devices.filter(function (row) { return row.expiresAt > now(); }).map(function (row) {
                return {id: row.id, name: row.label, label: row.label, pairedAt: row.pairedAt, expiresAt: row.expiresAt};
            })});
        } else if (routePath === '/corevo/api/icon') {
            var app = query.get('appId');
            if (!mobileApp(app)) { send(res, 404, {error: 'Ikonen saknas'}); return true; }
            options.icon(req, res);
            return true;
        } else {
            send(res, tv ? 404 : 403, {error: 'Funktionen är inte tillgänglig'});
            return true;
        }
        job.then(function (data) { send(res, 200, data); }, function (error) { failure(res, error); });
        return true;
    }

    return {route: route, homeAuthorized: function (req) { return local(req) && homeAuthorized(req); }};
}

module.exports = {createRouter: createRouter};
