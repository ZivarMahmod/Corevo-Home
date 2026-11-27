'use strict';

var assert = require('assert');
var lifecycle = require('./lifecycle');
var createResources = require('./resources').createResources;
var OWN = 'COREVOLIVE.Live';
var MEDIA = 'IF0phQzw47.ZinaTV';
var HOME = 'GarageHome.launcher';
var START = 1700000000000;

function setup() {
    var clock = 0;
    var foreground = OWN;
    var partial = '';
    var sourceType = 13;
    var boot = '9f4b8185-93ea-407a-8ec9-d2a198ef1f01';
    var power = 'on';
    var media = 'inactive';
    var snapshotAge = 0;
    var hooks = {};
    var decisions = [];
    var calls = [];
    var known = [HOME, OWN, MEDIA].map(function (id) {
        return {appId: id, show: true, system: false, protected: false, disabled: false, name: id};
    });
    var procs = [HOME, OWN, MEDIA, OWN].map(function (id, i) {
        return {appId: id, pid: 100 + i, ppid: i === 3 ? 101 : 1, startTicks: i + 1, rssBytes: 8192};
    });
    var engine = lifecycle.createLifecycle({
        now: function () { return START + clock; }, monotonicNow: function () { return clock; },
        readApps: function () { return {apps: known}; },
        readForeground: function () {
            return {bootId: boot, observedAt: START + clock, powerState: power, fullAppId: foreground, partialAppId: partial, sourceType: sourceType};
        },
        readMonitor: function () {
            return {bootId: boot, ts: START + clock - snapshotAge, processes: procs.slice()};
        },
        readAppStatus: function () {
            if (hooks.appStatus) return hooks.appStatus();
            return {observedAt: START + clock, rows: procs.map(function (p) { return {id: p.appId, pid: p.pid}; })};
        },
        readMedia: function (id, fg, instance) {
            if (id !== OWN) return null;
            return {instance: instance, observedAt: START + clock, state: media};
        },
        stopApp: function (id, guard) {
            if (hooks.beforeGuard) hooks.beforeGuard();
            return guard().then(function (safe) {
                if (!safe) return false;
                calls.push({id: id, time: clock, expected: guard.expected});
                if (hooks.onStop) return hooks.onStop(id);
                procs = procs.filter(function (p) { return p.appId !== id; });
                return {ok: true};
            });
        },
        savePolicies: function (next) { hooks.saved = next; },
        manualIds: [OWN, MEDIA, HOME], autoIds: [OWN],
        onDecision: function (decision) { decisions.push(decision); }
    });

    return {
        engine: engine, calls: calls, decisions: decisions, hooks: hooks,
        foreground: function (value) { foreground = value; }, partial: function (value) { partial = value; },
        source: function (value) { sourceType = value; },
        power: function (value) { power = value; }, media: function (value) { media = value; },
        boot: function (value) { boot = value; }, snapshotAge: function (value) { snapshotAge = value; },
        replaceInstance: function () { procs[1].startTicks++; },
        advance: function (ms) { clock += ms; },
        over: function (ms) {
            var chain = Promise.resolve();
            while (ms > 0) {
                var step = Math.min(ms, 2000);
                chain = chain.then(function (n) { return function () { clock += n; return engine.tick(); }; }(step));
                ms -= step;
            }
            return chain;
        }
    };
}

function row(state, id) { return state.apps.filter(function (item) { return item.id === id; })[0]; }
function depart(s) {
    return s.engine.running().then(function () {
        s.engine.noteLaunch(HOME);
        s.foreground(HOME);
        return s.engine.running();
    });
}
function rejects(promise, code) {
    return promise.then(function () { throw new Error('Expected rejection: ' + code); }, function (error) { assert.strictEqual(error.code, code); });
}

function testForegroundReaders() {
    var bootId = '9f4b8185-93ea-407a-8ec9-d2a198ef1f01';
    var read = lifecycle.createForegroundReader(function () {
        return Promise.resolve({exit_code: 0, stdout: bootId + '\nmemory/appfw/current_fullscreen_appid, value = ' + OWN +
            ' (String)\nmemory/appfw/current_partial_appid, value =  (String)\nmemory/system/source_type, value = 13 (Int32)\n'});
    }, function (cb) { cb('on'); });
    var apps = lifecycle.createAppStatusReader(function () {
        return Promise.resolve({exit_code: 0, stdout: 'pid: 101 appid: ' + OWN + ' status: 3\npid: 100 appid: ' + HOME + ' status: 4\nCOREVO_READ_END\n'});
    });
    return Promise.all([read(), apps()]).then(function (data) {
        assert.strictEqual(data[0].fullAppId, OWN);
        assert.strictEqual(data[0].partialAppId, '');
        assert.strictEqual(data[0].bootId, bootId);
        assert.strictEqual(data[0].sourceType, 13);
        assert.deepStrictEqual(data[1].rows, [{pid: 101, id: OWN}, {pid: 100, id: HOME}]);
    });
}

function testAuto() {
    var s = setup();
    return depart(s).then(function (state) {
        assert.strictEqual(row(state, OWN).state, 'background-grace');
        assert.strictEqual(row(state, OWN).remainingMs, 120000);
        assert.strictEqual(row(state, OWN).rssKb, 16);
        assert.strictEqual(row(state, MEDIA).media, 'unknown');
        assert.strictEqual(row(state, HOME).canClose, false);
        return s.over(120000);
    }).then(function (event) {
        assert.strictEqual(event.status, 'observed-would-close');
        assert.strictEqual(s.calls.length, 0);
        s.engine.enableAutomation();
        s.engine.noteLaunch(OWN);
        s.foreground(OWN);
        return depart(s);
    }).then(function () { return s.over(119999); }).then(function () {
        assert.strictEqual(s.calls.length, 0);
        return s.over(1);
    }).then(function (event) {
        assert.strictEqual(event.status, 'stopped');
        assert.strictEqual(s.calls.length, 1);
        assert.strictEqual(s.calls[0].expected.pid, 101);
        return s.engine.running();
    }).then(function (state) { assert.strictEqual(row(state, OWN), undefined); });
}

function testCancel(cause) {
    var s = setup();
    s.engine.enableAutomation();
    return depart(s).then(function () { return s.over(50000); }).then(function () {
        cause(s);
        return s.engine.running();
    }).then(function (state) {
        assert.strictEqual(row(state, OWN).remainingMs, null);
        return s.over(120000);
    }).then(function () { assert.strictEqual(s.calls.length, 0); });
}

function testManual() {
    var s = setup();
    return depart(s).then(function (state) {
        return s.engine.close({revision: state.revision, apps: [MEDIA], confirmMedia: false});
    }).then(function (result) {
        assert.strictEqual(result.results[0].status, 'protected');
        return s.engine.close({revision: result.revision, apps: [HOME, MEDIA], confirmMedia: true});
    }).then(function (result) {
        assert.deepStrictEqual(result.results.map(function (r) { return r.status; }), ['protected', 'stopped']);
        assert.deepStrictEqual(s.calls.map(function (call) { return call.id; }), [MEDIA]);
        return s.engine.running();
    }).then(function (state) {
        return s.engine.policy({revision: state.revision, appId: OWN, mode: 'keep', seconds: 60});
    }).then(function (state) {
        assert.deepStrictEqual(s.hooks.saved[OWN], {mode: 'keep', seconds: 60});
        return s.engine.closeInactive({revision: state.revision});
    }).then(function (result) { assert.deepStrictEqual(result.results, []); });
}

function testRevisionAndGuard() {
    var s = setup();
    var original;
    return depart(s).then(function (state) {
        original = state.revision;
        return s.engine.running();
    }).then(function (same) {
        assert.strictEqual(same.revision, original);
        s.replaceInstance();
        return rejects(s.engine.close({revision: original, apps: [OWN]}), 'stale_revision');
    }).then(function () { return s.engine.running(); }).then(function (state) {
        s.hooks.beforeGuard = function () { s.engine.noteLaunch(OWN); s.foreground(OWN); };
        return s.engine.close({revision: state.revision, apps: [OWN]});
    }).then(function (result) {
        assert.strictEqual(result.results[0].status, 'changed-before-stop');
        assert.strictEqual(s.calls.length, 0);
    });
}

function testReadback() {
    var s = setup();
    s.hooks.onStop = function () { s.replaceInstance(); return {ok: true}; };
    return depart(s).then(function (state) {
        return s.engine.close({revision: state.revision, apps: [OWN]});
    }).then(function (result) {
        assert.strictEqual(result.results[0].status, 'restarted-or-replaced');
        return s.engine.close({revision: result.revision, apps: [OWN]});
    }).then(function (result) {
        assert.strictEqual(result.results[0].status, 'protected');
        assert.strictEqual(s.calls.length, 1);
        var missing = setup();
        missing.hooks.appStatus = function () { return null; };
        return depart(missing).then(function (state) { return missing.engine.close({revision: state.revision, apps: [OWN]}); });
    }).then(function (result) { assert.strictEqual(result.results[0].status, 'stop-unconfirmed'); });
}

function testBackgroundReplacement() {
    var s = setup();
    s.engine.enableAutomation();
    return s.engine.running().then(function () {
        s.replaceInstance();
        s.foreground(HOME);
        return s.engine.running();
    }).then(function (state) {
        assert.strictEqual(row(state, OWN).remainingMs, null);
        return s.over(120000);
    }).then(function () { assert.strictEqual(s.calls.length, 0); });
}

function testGuardAfterLaunch() {
    var s = setup();
    s.hooks.onStop = function () { return {ok: true}; };
    return depart(s).then(function (state) {
        s.hooks.beforeGuard = function () { s.engine.noteLaunch('other.app'); };
        return s.engine.close({revision: state.revision, apps: [OWN]});
    }).then(function (result) {
        assert.strictEqual(result.results[0].status, 'changed-before-stop');
        assert.strictEqual(s.calls.length, 0);
    });
}

function testResources() {
    var now = START;
    var calls = [];
    var failure = false;
    var collector = createResources({now: function () { return now; }, monitor: {snapshot: function (scope, force) {
        calls.push([scope, force]);
        if (failure) return Promise.reject(new Error('not available'));
        return Promise.resolve({ts: now, bootId: 'x', memory: {totalBytes: 100, availableBytes: 40},
            cpu: {percent: null}, processes: scope === 'full' ? [{name: 'test', pid: 1, rssBytes: 42}] : undefined});
    }}});
    return Promise.all([collector.read('summary', 'tv'), collector.read('summary', 'phone')]).then(function (state) {
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(state[0].memory.usedBytes, 60);
        assert.strictEqual(state[0].cpu.percent, null);
        assert.strictEqual(state[0].sampleAt, state[1].sampleAt);
        assert.strictEqual(state[0].status, 'fresh');
        assert.strictEqual(state[0].processes, undefined);
        now += 2600;
        return collector.read('summary', 'tv');
    }).then(function (state) {
        assert.strictEqual(state.sampleAt, now);
        return Promise.all([collector.read('full', 'phone'), collector.read('full', 'tv')]);
    }).then(function (state) {
        assert.strictEqual(calls.length, 3);
        assert.strictEqual(state[0].processes[0].rssBytes, 42);
        now += 9000;
        return collector.read('full', 'phone');
    }).then(function () {
        assert.strictEqual(calls.length, 3);
        now += 6500;
        failure = true;
        return collector.read('full', 'phone');
    }).then(function (state) {
        assert.strictEqual(calls.length, 4);
        assert.strictEqual(state.status, 'stale');
        collector.release('phone');
        collector.release('tv');
        collector.shutdown();
    });
}

var tests = [
    ['actual foreground and AUL formats', testForegroundReaders],
    ['observe then enable, 120 s grace and fresh stop readback', testAuto],
    ['cancel on return', function () { return testCancel(function (s) { s.foreground(OWN); }); }],
    ['cancel on partial app', function () { return testCancel(function (s) { s.partial('overlay'); }); }],
    ['cancel on unknown source', function () { return testCancel(function (s) { s.source(null); }); }],
    ['cancel on unknown media', function () { return testCancel(function (s) { s.media('unknown'); }); }],
    ['cancel on active media', function () { return testCancel(function (s) { s.media('active'); }); }],
    ['cancel on monitor outage', function () { return testCancel(function (s) { s.snapshotAge(20000); }); }],
    ['cancel on monitor pause', function () { return testCancel(function (s) { s.advance(60000); }); }],
    ['cancel on standby', function () { return testCancel(function (s) { s.power('standby'); }); }],
    ['cancel on reboot', function () { return testCancel(function (s) { s.boot('boot-changed'); }); }],
    ['manual media confirmation and protected Home', testManual],
    ['revision and final race guard', testRevisionAndGuard],
    ['no grace after process replacement on departure', testBackgroundReplacement],
    ['new launch generation fences concurrent stop', testGuardAfterLaunch],
    ['app manager/process readback and cooldown', testReadback],
    ['shared samples, fresh and stale states, throttled full detail', testResources]
];

tests.reduce(function (chain, test) {
    return chain.then(test[1]).then(function () { process.stdout.write('ok - ' + test[0] + '\n'); });
}, Promise.resolve()).catch(function (error) {
    process.stderr.write(String(error.stack || error) + '\n');
    process.exitCode = 1;
});
