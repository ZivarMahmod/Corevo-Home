'use strict';

var assert = require('node:assert/strict');
var createRoutes = require('../service/corevo-r3-settings').createRoutes;
var HOME = 'GarageHome.launcher';
var BOOT = '0a714cbc-4a7f-44bd-af89-40353ed0d7e9';
var SETTINGS = '/corevo/r3/settings';
var CONTEXT = '/corevo/r3/context';

function fixture(profileOptions) {
    var clock = 1794651321000;
    var source = -1;
    var partial = HOME;
    var power = 'on';
    var result = 'verified';
    var values = {Backlight: 40, Contrast: 50, Sharpness: 10, ColorStrength: 25};
    var reads = [];
    var writes = [];
    var route = createRoutes(Object.assign({
        now: function () { return clock; },
        powerState: function (done) { done(power); },
        readJsonBody: function (req, res, done, maximum) { assert.equal(maximum, 1024); done(req.body); },
        readLegacy: function () { return {ts: clock, items: [
            {id: 'backlight', group: 'picture', value: 30, writable: true},
            {id: 'pictureMode', group: 'picture', value: 589824, writable: false},
            {id: 'earc', group: 'audio', value: 1, writable: true},
            {id: 'unsafe', group: 'picture', value: 1, writable: true}
        ]}; },
        readNetwork: function () {
            return {active: {interface: 'wlan0', state: 'online', type: 'wifi',
                ipv4: {Address: '192.0.2.1'}, nameservers: ['198.51.100.9'], signal: 95}};
        },
        execute: function (command) {
            if (command.indexOf('Set') >= 0) {
                writes.push(command);
                var changed = /Set(Backlight|Contrast|Sharpness|ColorStrength) (?:ii|yi) (\d+) 0/.exec(command);
                assert.ok(changed);
                if (result === 'verified') values[changed[1]] = Number(changed[2]);
                return Promise.resolve({exit_code: 0, stdout: result});
            }
            reads.push(command);
            var output = [BOOT, 'memory/system/source_type, value = ' + source + ' (Int32)',
                'memory/appfw/current_fullscreen_appid, value = ' + HOME + ' (String)',
                'memory/appfw/current_partial_appid, value = ' + partial + ' (String)',
                'ii 589824 0', 'ii 0 0', '3329.20 9482.02'];
            var before = output.slice();
            Object.keys(values).forEach(function (name) {
                if (command.indexOf('Get' + name + ' i 0') >= 0) output.push((name === 'Backlight' ? 'ii ' : 'yi ') + values[name] + ' 0');
            });
            if (output.length > before.length) output = output.concat(before);
            return Promise.resolve({exit_code: 0, stdout: output.join('\n')});
        }
    }, profileOptions === undefined ? {deviceProfile: 'q75a-2310', deviceInfo: {
        model: 'QE55Q75AATXXC', firmware: 'T-NKM2DEUC-2310.0', verified: true
    }} : profileOptions));
    return {
        reads: reads, writes: writes,
        moveSource: function (next) { source = next; clock += 500; },
        overlay: function (next) { partial = next; clock += 500; },
        power: function (next) { power = next; },
        outcome: function (next) { result = next; clock += 500; },
        request: function (method, url, body, options) {
            options = options || {};
            return new Promise(function (resolve) {
                var answer = {headers: {}};
                var res = {
                    setHeader: function (k, v) { answer.headers[k] = v; },
                    writeHead: function (status, headers) { answer.status = status; Object.assign(answer.headers, headers); },
                    end: function (data) { answer.json = data ? JSON.parse(data) : null; setImmediate(function () { resolve(answer); }); }
                };
                var req = {method: method, url: url, body: body, socket: {remoteAddress: options.peer || '127.0.0.1'},
                    headers: options.headers || {'content-type': 'application/json'}};
                assert.equal(route(req, res, url.split('?')[0]), true);
            });
        }
    };
}

async function main() {
    var unknown = fixture({});
    var unknownRead = (await unknown.request('GET', SETTINGS)).json;
    assert.equal(unknownRead.model, null);
    assert.equal(unknownRead.firmware, null);
    assert.equal(unknownRead.items.some(function (item) { return item.canWrite; }), false);
    assert.equal(unknownRead.items[0].value, 40, 'native reads remain available');
    var elevate = await unknown.request('POST', SETTINGS, {id: 'backlight', value: 39,
        revision: 'a'.repeat(32), deviceProfile: 'q75a-2310', deviceInfo: {
            model: 'QE55Q75AATXXC', firmware: 'T-NKM2DEUC-2310.0', verified: true}});
    assert.equal(elevate.json.code, 'DEVICE_PROFILE_REQUIRED');
    assert.equal(unknown.writes.length, 0, 'client fields cannot grant a server device profile');
    var identity = {model: 'Another-TV', firmware: 'Other-firmware', verified: true};
    var other = fixture({deviceProfile: 'q75a-2310', deviceInfo: function () { return identity; }});
    var otherRead = (await other.request('GET', SETTINGS)).json;
    assert.equal(otherRead.model, 'Another-TV');
    assert.equal(otherRead.items.some(function (item) { return item.canWrite; }), false);
    assert.equal((await other.request('POST', SETTINGS, {id: 'backlight', value: 39, revision: 'a'.repeat(32)})).json.code, 'DEVICE_PROFILE_REQUIRED');
    assert.equal(other.writes.length, 0);
    identity = {model: 'QE55Q75AATXXC', firmware: 'T-NKM2DEUC-2310.0', verified: true};
    var beforeDrift = (await other.request('GET', SETTINGS)).json.items[0];
    assert.equal(beforeDrift.canWrite, true);
    identity.verified = false;
    assert.equal((await other.request('POST', SETTINGS, {id: 'backlight', value: 39, revision: beforeDrift.revision})).json.code, 'DEVICE_PROFILE_REQUIRED');
    assert.equal(other.writes.length, 0, 'server verification is rechecked for every write');
    var f = fixture();
    var contexts = await Promise.all([f.request('GET', CONTEXT), f.request('GET', CONTEXT)]);
    assert.equal(f.reads.length, 1);
    assert.equal(contexts[0].json.status, 'fresh');
    assert.equal(contexts[0].json.sourceType, -1);
    assert.equal(contexts[0].json.foreground, HOME);
    assert.equal(contexts[0].json.partialAppId, '');
    assert.equal(contexts[0].json.bootId, BOOT);
    assert.equal(contexts[0].headers['cache-control'], 'no-store');
    var first = (await f.request('GET', SETTINGS + '?category=picture')).json;
    var row = first.items.find(function (item) { return item.id === 'backlight'; });
    assert.equal(row.value, 40);
    assert.equal(first.items.filter(function (item) { return item.canWrite; }).length, 4);
    assert.equal(first.items.some(function (item) { return item.id === 'unsafe'; }), false);
    var change = await f.request('POST', SETTINGS, {id: 'backlight', revision: row.revision, value: 39});
    assert.equal(change.json.status, 'verified');
    assert.equal(change.json.value, 39);
    assert.match(f.writes[0], /SetBacklight ii 39 0/);
    assert.match(f.writes[0], /GetBacklight i 0\)" = 'ii 40 0'/);
    assert.match(f.writes[0], /awk -v limit=3331\.20/);
    assert.equal((await f.request('GET', SETTINGS)).json.items[0].value, 39);
    f.moveSource(13);
    var stale = await f.request('POST', SETTINGS, {id: 'backlight', revision: change.json.revision, value: 40});
    assert.equal(stale.status, 409);
    assert.equal(f.writes.length, 1);
    var fresh = (await f.request('GET', SETTINGS)).json.items[0];
    var unknownAfter = null;
    f.outcome('outcome_unknown');
    unknownAfter = await f.request('POST', SETTINGS, {id: 'backlight', revision: fresh.revision, value: 38});
    assert.equal(unknownAfter.status, 503);
    assert.equal(unknownAfter.json.status, 'outcome_unknown');
    assert.equal(f.writes.length, 2);
    f.outcome('verified');
    var retry = await f.request('POST', SETTINGS, {id: 'backlight', revision: fresh.revision, value: 38});
    assert.equal(retry.json.code, 'SETTING_REFRESH_REQUIRED');
    assert.equal(f.writes.length, 2);
    assert.equal((await f.request('POST', SETTINGS, {id: 'earc', revision: fresh.revision, value: 1})).status, 400);
    assert.equal((await f.request('POST', SETTINGS, {id: 'backlight', revision: fresh.revision, value: '1;echo hi'})).status, 400);
    assert.equal(f.writes.length, 2);
    fresh = (await f.request('GET', SETTINGS)).json.items[0];
    assert.equal((await f.request('POST', SETTINGS, {id: 'backlight', revision: fresh.revision, value: 40})).json.status, 'verified');
    assert.equal(f.writes.length, 3);
    f.overlay('org.tizen.dialog');
    var overlay = (await f.request('GET', SETTINGS)).json;
    assert.equal(overlay.items.some(function (item) { return item.canWrite; }), false);
    assert.equal(overlay.context.partialAppId, 'org.tizen.dialog');
    f.power('standby');
    assert.equal((await f.request('GET', CONTEXT)).json.status, 'unknown');
    var network = await f.request('GET', SETTINGS + '?category=connections');
    assert.equal(network.json.items.some(function (item) { return item.value === '192.0.2.1'; }), true);
    assert.equal(JSON.stringify(network.json).indexOf('198.51.100.9'), -1);
    var opaque = {'origin': 'null'};
    assert.equal((await f.request('OPTIONS', SETTINGS, null, {headers: opaque})).status, 204);
    assert.equal((await f.request('OPTIONS', SETTINGS, null, {headers: opaque, peer: '192.0.2.10'})).status, 403);
    assert.equal((await f.request('POST', SETTINGS, null, {headers: {'content-type': 'text/plain'}})).status, 415);
    assert.equal((await f.request('POST', CONTEXT, null)).status, 405);
    assert.equal((await f.request('GET', SETTINGS + '?category=picture&category=sound')).status, 400);
    console.log('PASS R3 context, direct reads, bounded settings, freshness, conflict, timeout, and narrow HTTP routes');
}

main().catch(function (error) { console.error(error); process.exitCode = 1; });
