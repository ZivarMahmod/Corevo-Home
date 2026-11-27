'use strict';

var crypto = require('crypto');
var parseQuery = require('querystring').parse;
var CONTEXT = '/corevo/r3/context';
var SETTINGS = '/corevo/r3/settings';
var HOME = 'GarageHome.launcher';
// Reference capability profile, never a claim about the connected device.
var PROFILE = {id: 'q75a-2310', model: 'QE55Q75AATXXC', firmware: 'T-NKM2DEUC-2310.0'};
var AVOC = 'busctl --system call org.tizen.tv.avoc /org/tizen/tv/avoc org.tizen.tv.avoc.AvOutputControl ';
var BOOT = 'cat /proc/sys/kernel/random/boot_id';
var SOURCE = 'memory/system/source_type';
var FOREGROUND = 'memory/appfw/current_fullscreen_appid';
var PARTIAL = 'memory/appfw/current_partial_appid';
var GET_PICTURE_MODE = AVOC + 'GetPictureMode i 0';
var GET_HDR = AVOC + 'GetHdrStatus';
var READ_CONTEXT = [BOOT, 'vconftool get ' + SOURCE, 'vconftool get ' + FOREGROUND,
    'vconftool get ' + PARTIAL, GET_PICTURE_MODE, GET_HDR, 'cat /proc/uptime'].join(' && ');
var ID = /^[A-Za-z0-9_.-]{1,120}$/;
var CATEGORIES = ['picture', 'sound', 'connections', 'sources', 'system'];
var PICTURE = {
    backlight: {label: 'Panelbelysning', get: 'GetBacklight', set: 'SetBacklight', signature: 'ii', max: 50},
    contrast: {label: 'Kontrast', get: 'GetContrast', set: 'SetContrast', signature: 'yi', max: 50},
    sharpness: {label: 'Skärpa', get: 'GetSharpness', set: 'SetSharpness', signature: 'yi', max: 20},
    color: {label: 'Färg', get: 'GetColorStrength', set: 'SetColorStrength', signature: 'yi', max: 50}
};
var LABELS = {
    pictureMode: 'Bildläge', colorTone: 'Färgton', brightness: 'Intern ljusstyrka', colorSpace: 'Färgrymd',
    localDimming: 'Lokal dimning', gameMode: 'Spelläge', hdr: 'HDR-status', motionLighting: 'Rörelsebelysning',
    ecoSensor: 'Ljussensor', ecoSensorState: 'Ljussensorstatus', minimumBacklight: 'Minsta panelbelysning',
    filmmakerAuto: 'Automatiskt Filmmaker-läge', motionPlus: 'Motion Plus', blurReduction: 'Reducera oskärpa',
    judderReduction: 'Reducera ryckighet', ledClearMotion: 'LED Clear Motion', hdmiBlackLevel: 'HDMI-svartnivå',
    cleanView: 'Digital Clean View', dynamicContrast: 'Kontrastförbättring', filmMode: 'Filmläge',
    soundMode: 'Ljudläge', autoVolume: 'Automatisk volym', balance: 'Balans',
    digitalAudioFormat: 'Digitalt ljudformat', earc: 'eARC'
};

function own(object, key) { return Object.prototype.hasOwnProperty.call(object, key); }

function reply(res, code, payload) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(code, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
        'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
}

function validOutput(result) {
    if (!result || result.exit_code !== 0 || result.timed_out) throw new Error('Native read unavailable');
    return String(result.stdout || '').trim().split(/\r?\n/);
}

function readProperty(line, key, type, test) {
    var prefix = key + ', value = ';
    var suffix = ' (' + type + ')';
    if (line.indexOf(prefix) !== 0 || line.slice(-suffix.length) !== suffix) throw new Error('Native context incomplete');
    var value = line.slice(prefix.length, -suffix.length);
    if (!test(value)) throw new Error('Native context invalid');
    return value;
}

function nativeNumber(line, signature) {
    var match = new RegExp('^' + signature + ' (-?\\d+) 0$').exec(line);
    if (!match) throw new Error('Native value unavailable');
    return Number(match[1]);
}

function readContext(lines, at) {
    if (lines.length < 7 || !/^[a-f0-9-]{36}$/.test(lines[0])) throw new Error('Boot context unavailable');
    var uptime = /^(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?$/.exec(lines[6]);
    if (!uptime) throw new Error('Monotonic time unavailable');
    var full = readProperty(lines[2], FOREGROUND, 'String', function (value) { return ID.test(value); });
    var partial = readProperty(lines[3], PARTIAL, 'String', function (value) { return value === '' || ID.test(value); });
    return {bootId: lines[0], sourceType: Number(readProperty(lines[1], SOURCE, 'Int32', function (value) {
        return /^-?\d+$/.test(value);
    })), foreground: full, rawPartial: partial, partialAppId: partial === full ? '' : partial,
    pictureMode: nativeNumber(lines[4], 'ii'), hdr: nativeNumber(lines[5], 'ii'), sampleAt: at, uptime: Number(uptime[1])};
}

function exactContext(a, b) {
    return a.bootId === b.bootId && a.sourceType === b.sourceType && a.foreground === b.foreground &&
        a.rawPartial === b.rawPartial && a.pictureMode === b.pictureMode && a.hdr === b.hdr;
}

function hash(context, id, value) {
    return crypto.createHash('sha256').update(JSON.stringify([context.bootId, context.sourceType,
        context.foreground, context.rawPartial, context.pictureMode, context.hdr, id, value])).digest('hex').slice(0, 32);
}

function label(context) {
    if (!context) return 'TV:ns kontext är otillgänglig';
    if (context.foreground !== HOME && context.foreground !== 'org.tizen.tv-viewer') return 'Aktiv TV-app';
    if (context.foreground === HOME) return 'Corevo Home · aktuell bildprofil';
    if (context.sourceType >= 13 && context.sourceType <= 16) return 'HDMI ' + (context.sourceType - 12);
    return context.sourceType === 0 ? 'Vanlig TV' : 'Aktuell TV-källa';
}

function contextView(context) {
    if (!context) return null;
    return {label: label(context), revision: hash(context, 'context', 0), sourceType: context.sourceType,
        foreground: context.foreground, partialAppId: context.partialAppId,
        pictureMode: context.pictureMode, hdr: context.hdr, sampleAt: context.sampleAt};
}

function check(command, expected) {
    return '[ "$(' + command + ')" = \'' + expected + '\' ]';
}

function contextChecks(context) {
    return [
        check(BOOT, context.bootId),
        check('vconftool get ' + SOURCE, SOURCE + ', value = ' + context.sourceType + ' (Int32)'),
        check('vconftool get ' + FOREGROUND, FOREGROUND + ', value = ' + context.foreground + ' (String)'),
        check('vconftool get ' + PARTIAL, PARTIAL + ', value = ' + context.rawPartial + ' (String)'),
        check(GET_PICTURE_MODE, 'ii ' + context.pictureMode + ' 0'),
        check(GET_HDR, 'ii ' + context.hdr + ' 0')
    ].join(' && ');
}

function changeCommand(context, spec, oldValue, value) {
    var getter = AVOC + spec.get + ' i 0';
    var checks = contextChecks(context);
    var old = check(getter, spec.signature + ' ' + oldValue + ' 0');
    var next = check(getter, spec.signature + ' ' + value + ' 0');
    var notExpired = "awk -v limit=" + (context.uptime + 2).toFixed(2) + " 'NR==1 { exit !($1 <= limit) }' /proc/uptime";
    return [
        'if ! ( ' + checks + ' && ' + old + ' && ' + notExpired + ' ); then echo conflict; exit 0; fi',
        'result=$(' + AVOC + spec.set + ' ' + spec.signature + ' ' + value + ' 0 2>&1); rc=$?',
        'if [ "$rc" != 0 ] || [ "$result" != "i 0" ]; then echo rejected; exit 0; fi',
        'if ( ' + checks + ' && ' + next + ' ); then echo verified; else echo outcome_unknown; fi'
    ].join('\n');
}

function setting(id, name, value, sampleAt, reason) {
    var readable = value !== null && value !== undefined;
    return {id: id, name: name, value: readable ? value : null, canRead: readable, canWrite: false,
        verification: readable ? 'device-read' : 'unknown', reason: reason || 'read-only',
        sampleAt: sampleAt || null, revision: null, type: typeof value === 'number' ? 'integer' : typeof value,
        min: null, max: null, step: null, values: null};
}

function createRoutes(options) {
    var execute = options.execute;
    var now = options.now || Date.now;
    var readLegacy = options.readLegacy;
    var readNetwork = options.readNetwork;
    var contexts = null;
    var reads = Object.create(null);
    var busy = false;
    var lockedAfterUnknown = false;
    var uncertaintyGeneration = 0;
    var lastWrite = -Infinity;

    function identity() {
        var info;
        try { info = typeof options.deviceInfo === 'function' ? options.deviceInfo() : options.deviceInfo; }
        catch (error) { info = null; }
        function field(name) { return info && typeof info[name] === 'string' && /^[^\x00-\x1f]{1,80}$/.test(info[name]) ? info[name] : null; }
        return {model: field('model'), firmware: field('firmware'), verified: !!info && info.verified === true};
    }

    function profileAllowed() {
        var info = identity();
        return options.deviceProfile === PROFILE.id && info.verified && info.model === PROFILE.model && info.firmware === PROFILE.firmware;
    }

    function power() {
        return new Promise(function (resolve) {
            var deadline = setTimeout(function () { resolve(null); }, 3200);
            try {
                options.powerState(function (state) { clearTimeout(deadline); resolve(state || null); });
            } catch (error) {
                clearTimeout(deadline);
                resolve(null);
            }
        });
    }

    function collect(ids) {
        var at = now();
        var commands = ids.map(function (id) { return AVOC + PICTURE[id].get + ' i 0'; });
        var command = [READ_CONTEXT].concat(commands, ids.length ? [READ_CONTEXT] : []).join(' && ');
        return Promise.all([execute(command, 4000), power()]).then(function (results) {
            var lines = validOutput(results[0]);
            var context = readContext(lines, at);
            var expected = 7 + ids.length + (ids.length ? 7 : 0);
            if (lines.length !== expected || results[1] !== 'on' || now() - at > 3000 || now() < at) {
                throw new Error('Native context stale');
            }
            if (ids.length) {
                var end = readContext(lines.slice(7 + ids.length), at);
                if (!exactContext(context, end)) throw new Error('Native context changed while reading settings');
                context.uptime = end.uptime;
            }
            var values = {};
            ids.forEach(function (id, i) {
                var value = nativeNumber(lines[7 + i], PICTURE[id].signature);
                if (value < 0 || value > PICTURE[id].max) throw new Error('Native value out of range');
                values[id] = value;
            });
            return {context: context, values: values};
        });
    }

    function current() {
        if (contexts) return contexts;
        contexts = collect([]).then(function (sample) { return sample.context; }, function () { return null; })
            .then(function (context) { contexts = null; return context; });
        return contexts;
    }

    function contextEndpoint(res) {
        return current().then(function (context) {
            var payload = context ? Object.assign(contextView(context), {bootId: context.bootId, powerState: 'on'}) :
                {sampleAt: null, bootId: null, foreground: null, partialAppId: null, sourceType: null, pictureMode: null, hdr: null, powerState: null};
            var info = identity();
            return reply(res, 200, Object.assign(payload, {status: context ? 'fresh' : 'unknown', model: info.model, firmware: info.firmware}));
        });
    }

    function optional(work) {
        return Promise.resolve().then(work).catch(function () { return null; });
    }

    function sourceLabel(type) {
        return type === 0 ? 'Vanlig TV' : type >= 13 && type <= 16 ? 'HDMI ' + (type - 12) : 'Appkälla';
    }

    function listSettings(category) {
        if (reads[category]) return reads[category];
        var native = category === 'picture' ? optional(function () { return collect(Object.keys(PICTURE)); }) :
            current().then(function (context) { return context ? {context: context} : null; });
        var legacy = category === 'picture' || category === 'sound' ? optional(readLegacy) : Promise.resolve(null);
        var network = category === 'connections' ? optional(readNetwork) : Promise.resolve(null);
        reads[category] = Promise.all([native, legacy, network]).then(function (results) {
            var ownSample = results[0];
            var old = results[1];
            var networkState = results[2];
            var context = ownSample ? ownSample.context : null;
            var items = [];
            if (category === 'picture') {
                Object.keys(PICTURE).forEach(function (id) {
                    var spec = PICTURE[id];
                    var value = ownSample && ownSample.values[id];
                    var row = setting(id, spec.label, value, context && context.sampleAt,
                        context && context.partialAppId ? 'foreground-overlay' : 'context-safe-writer-unavailable');
                    if (context && !context.partialAppId && profileAllowed()) {
                        Object.assign(row, {canWrite: true, min: 0, max: spec.max, step: 1, reason: null,
                            verification: 'written-read-back', revision: hash(context, id, value)});
                    }
                    items.push(row);
                });
            }
            if (old && Array.isArray(old.items)) {
                old.items.forEach(function (item) {
                    if (!own(LABELS, item.id) || (category === 'picture' && item.group === 'audio') ||
                        (category === 'sound' && item.group !== 'audio')) return;
                    var stale = typeof old.ts !== 'number' || now() - old.ts > 5000 || now() < old.ts;
                    var value = !stale && !item.error && typeof item.value === 'number' ? item.value : null;
                    items.push(setting(item.id, LABELS[item.id], value, stale ? null : old.ts));
                });
            }
            if (category === 'connections') {
                var active = networkState && !networkState.configurationError && networkState.active;
                if (active) {
                    items.push(setting('network-interface', 'Nätverksgränssnitt', active.interface, now()));
                    items.push(setting('network-state', 'Nätverksstatus', active.state, now()));
                    items.push(setting('network-type', 'Anslutningstyp', active.type, now()));
                    items.push(setting('network-ip', 'IPv4', active.ipv4 && active.ipv4.Address, now()));
                    items.push(setting('network-signal', 'Signalstyrka', active.signal, now()));
                }
            }
            if (category === 'sources' && context) items.push(setting('source', 'Vald TV-källa', sourceLabel(context.sourceType), context.sampleAt));
            if (category === 'system') {
                items.push(setting('model', 'TV-modell', identity().model, context && context.sampleAt));
                items.push(setting('firmware', 'TV-programvara', identity().firmware, context && context.sampleAt));
            }
            return {status: context || items.some(function (row) { return row.canRead; }) ? 'fresh' : 'unknown',
                context: contextView(context), items: items, sampleAt: context && context.sampleAt, model: identity().model, firmware: identity().firmware};
        }).then(function (result) { delete reads[category]; return result; }, function (error) { delete reads[category]; throw error; });
        return reads[category];
    }

    function apply(body, res) {
        if (!body || typeof body.id !== 'string' || !own(PICTURE, body.id) ||
            typeof body.revision !== 'string' || !/^[a-f0-9]{32}$/.test(body.revision) ||
            !Number.isInteger(body.value) || body.value < 0 || body.value > PICTURE[body.id].max) {
            return reply(res, 400, {status: 'failed', code: 'INVALID_SETTING', error: 'Invalid setting value or revision'});
        }
        if (!profileAllowed()) return reply(res, 409, {status: 'blocked', code: 'DEVICE_PROFILE_REQUIRED', error: 'Verified server device profile required'});
        if (busy || now() - lastWrite < 250) return reply(res, 409, {status: 'conflict', code: 'SETTING_BUSY', error: 'Setting busy'});
        if (lockedAfterUnknown) return reply(res, 409, {status: 'conflict', code: 'SETTING_REFRESH_REQUIRED', error: 'Read current settings first'});
        busy = true;
        var spec = PICTURE[body.id];
        var submitted = false;
        return collect([body.id]).then(function (before) {
            if (!profileAllowed()) return reply(res, 409, {status: 'blocked', code: 'DEVICE_PROFILE_REQUIRED', error: 'Verified server device profile required'});
            var context = before.context;
            var previous = before.values[body.id];
            if (context.partialAppId || hash(context, body.id, previous) !== body.revision || now() - context.sampleAt > 1000) {
                return reply(res, 409, {status: 'conflict', code: 'SETTING_CONTEXT_CHANGED', error: 'Setting value or context changed'});
            }
            if (previous === body.value) return reply(res, 200, {status: 'verified', changed: false, previous: previous,
                value: previous, revision: body.revision, context: contextView(context)});
            lastWrite = now();
            submitted = true;
            return execute(changeCommand(context, spec, previous, body.value), 6000).then(function (result) {
                var lines = validOutput(result);
                var outcome = lines.length === 1 ? lines[0] : null;
                if (outcome === 'conflict') return reply(res, 409, {status: 'conflict', code: 'SETTING_CONTEXT_CHANGED', error: 'Setting value or context changed'});
                if (outcome === 'rejected') return reply(res, 422, {status: 'failed', code: 'NATIVE_SETTER_REJECTED', error: 'TV rejected this setting'});
                if (outcome !== 'verified') throw new Error('Setting not verified');
                return reply(res, 200, {status: 'verified', changed: true, previous: previous, value: body.value,
                    revision: hash(context, body.id, body.value), context: contextView(context)});
            });
        }).catch(function () {
            if (submitted) {
                lockedAfterUnknown = true;
                uncertaintyGeneration++;
            }
            return reply(res, 503, submitted ?
                {status: 'outcome_unknown', code: 'TV_RESULT_NOT_OBSERVED', error: 'Setting outcome not verified'} :
                {status: 'unknown', code: 'SETTING_CONTEXT_UNAVAILABLE', error: 'Setting context unavailable'});
        }).finally(function () { busy = false; });
    }

    return function route(req, res, url) {
        if (url !== CONTEXT && url !== SETTINGS) return false;
        var headers = req.headers || {};
        var peer = req.socket && req.socket.remoteAddress;
        var loopback = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
        if (headers.origin === 'null') {
            if (!loopback) {
                reply(res, 403, {error: 'Opaque origin is restricted to TV-local apps'});
                return true;
            }
            res.setHeader('Access-Control-Allow-Origin', 'null');
            res.setHeader('Vary', 'Origin');
        }
        if (req.method === 'OPTIONS' && headers.origin === 'null' && loopback) {
            res.writeHead(204, {'Access-Control-Allow-Methods': url === CONTEXT ? 'GET, OPTIONS' : 'GET, POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type'});
            res.end();
        } else if (req.method === 'GET' && url === CONTEXT) {
            contextEndpoint(res);
        } else if (req.method === 'GET') {
            var category;
            try {
                if (typeof req.url !== 'string' || req.url.length > 4096 || req.url.charAt(0) !== '/') throw new Error('Invalid URL');
                var queryIndex = req.url.indexOf('?');
                var query = parseQuery(queryIndex < 0 ? '' : req.url.slice(queryIndex + 1), '&', '=', {maxKeys: 12});
                category = query.category === undefined ? 'picture' : query.category;
            }
            catch (error) { reply(res, 400, {error: 'Invalid settings URL'}); return true; }
            if (CATEGORIES.indexOf(category) < 0) reply(res, 400, {error: 'Invalid settings category'});
            else {
                var refreshGeneration = lockedAfterUnknown && !busy && !reads[category] ? uncertaintyGeneration : null;
                listSettings(category).then(function (result) {
                    if (category === 'picture' && !busy && refreshGeneration === uncertaintyGeneration &&
                        result.items.some(function (row) { return row.canWrite; })) lockedAfterUnknown = false;
                    reply(res, 200, result);
                }, function () {
                    reply(res, 503, {status: 'unknown', error: 'Settings are unavailable'});
                });
            }
        } else if (req.method === 'POST' && url === SETTINGS) {
            if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')) {
                reply(res, 415, {error: 'Content-Type application/json required'});
            } else {
                options.readJsonBody(req, res, function (body) { apply(body, res); }, 1024);
            }
        } else {
            reply(res, 405, {error: 'Method not allowed'});
        }
        return true;
    };
}

module.exports = {createRoutes: createRoutes};
