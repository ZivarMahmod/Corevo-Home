'use strict';

// Run from the repository root: node --test Corevo-Home-R2/source/runtime/r4-runtime.test.cjs
// Optional legacy payload check: python Corevo-Home-R2/source/runtime/r4-vetro-patch.py is a module.
// Import runtime_payload with importlib, apply it to the signed 0.3.3 WGT zip entries,
// and run node.exe --check on each returned file, using official Node 4.4.7:
// https://nodejs.org/dist/v4.4.7/win-x64/node.exe
// SHA-256 dccadddf0091b1686108061a34e247c552a71b7e1e9f17cd61bead8c041cdd7c

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {EventEmitter} = require('node:events');
const {catalog, legacyGuard} = require('./r4-app-policy');
const {createQueue} = require('./r4-native-queue');
const {createStore} = require('./r4-operations');
const {createRuntime} = require('./r4-runtime');

const spotify = 'rJeHak5zRg.Spotify';
const home = 'GarageHome.launcher';
const boot = '00000000-0000-4000-8000-000000000001';
function app(appId, packageId, overrides) {
    return Object.assign({appId, packageId, name: appId, show: true, component: 'uiapp', system: false,
        protected: false, removable: true, disabled: false, dependents: [], dependencies: []}, overrides);
}

test('package rights are independent, protect siblings, and require restore evidence', () => {
    const player = app(spotify, 'rJeHak5zRg');
    const sibling = app('rJeHak5zRg.service', 'rJeHak5zRg', {component: 'svcapp'});
    const disney = app('MCmYXNxgcu.DisneyPlus', 'MCmYXNxgcu');
    const store = app('org.volt.apps', 'com.samsung.tv.store');
    const rows = [player, sibling, disney, store];
    const rules = catalog(rows);
    assert.equal(rules.actions(player).launch.allowed, true);
    assert.equal(rules.actions(player).manualStop.allowed, true);
    assert.equal(rules.actions(player).autoStop.allowed, false);
    assert.equal(rules.actions(sibling).uninstall.reason, 'kept-package');
    assert.equal(rules.actions(disney).uninstall.reason, 'verified-restore-required');
    assert.equal(rules.storeApp(), store.appId);
    assert.equal(rules.recovery().length, 10);
    assert.throws(() => legacyGuard({action: 'stop', appId: spotify}, rows), {code: 'guarded-stop-required'});
    assert.throws(() => legacyGuard({action: 'uninstall', appId: sibling.appId}, rows), {code: 'kept-package'});
});

test('native queue prioritizes interactive work and expires undispatched work', async () => {
    let now = 100;
    let release;
    const calls = [];
    const queue = createQueue(command => {
        calls.push(command);
        return command === 'current' ? new Promise(resolve => { release = resolve; }) : Promise.resolve({exit_code: 0});
    }, {clock: () => now});
    const current = queue.submit('current', 300);
    await new Promise(resolve => setImmediate(resolve));
    const diagnostic = queue.submit('diagnostic', 300, {kind: 'diagnostic', waitMs: 500});
    const expires = queue.submit('expired', 300, {kind: 'interactive', waitMs: 2}).catch(error => error.code);
    const interactive = queue.submit('interactive', 300, {kind: 'interactive', waitMs: 500});
    now += 3;
    release({exit_code: 0});
    await Promise.all([current, diagnostic, interactive]);
    assert.equal(await expires, 'expired');
    assert.deepEqual(calls, ['current', 'interactive', 'diagnostic']);
    assert.equal(queue.stats().totals.expired, 1);
});

test('undetermined operations persist across restart without replay', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'corevo-r4-ops-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const file = path.join(directory, 'operations.json');
    const journal = createStore(file, () => 100);
    const input = {appId: spotify, idempotencyKey: 'test-request-001'};
    const op = journal.add('owner', input, 'digest');
    journal.update(op, 'submitted');
    const reopened = createStore(file, () => 110);
    assert.equal(reopened.lookup('owner', op.operationId).status, 'outcome_unknown');
    assert.equal(reopened.lookup('other', op.operationId), null);
    assert.equal(reopened.existing('owner', input.idempotencyKey, 'other').conflict, true);
});

test('routes enforce origin, confirmation, current revision, readback and idempotency', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'corevo-r4-route-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const now = 100000;
    let stopped = false;
    const writes = [];
    const context = [boot, 'memory/appfw/current_fullscreen_appid, value = ' + home + ' (String)',
        'memory/appfw/current_partial_appid, value = ' + home + ' (String)',
        'memory/system/source_type, value = -1 (Int32)'].join('\n');
    const runtime = createRuntime({
        now: () => now, port: 8099, journalFile: path.join(directory, 'operations.json'),
        powerState: callback => callback('on'), queue: {stats: () => ({})},
        principal: req => req.headers.authorization === 'fixture-owner' ? 'paired-owner' : null,
        inventory: () => Promise.resolve({apps: [app(spotify, 'rJeHak5zRg')]}),
        readJsonBody: (req, res, callback) => callback(req.body),
        monitor: {snapshot: () => Promise.resolve({bootId: boot, ts: now,
            processes: stopped ? [] : [{appId: spotify, pid: 21, ppid: 2, startTicks: '113', rssBytes: 10000}],
            memory: {totalBytes: 100, availableBytes: 42, cacheBytes: 12}})},
        execute(command) {
            let stdout = context;
            if (command.indexOf('app_launcher -k') !== -1) { writes.push(command); stopped = true; stdout = 'submitted'; }
            if (command === 'cat /proc/uptime') stdout = '3201.00 5422.53';
            if (command === '/usr/bin/app_launcher -S') stdout = 'appId (PID)';
            return Promise.resolve({exit_code: 0, stdout});
        }
    });
    function request(method, url, body, peer = {}, headers = {}) {
        return new Promise(resolve => {
            const req = {method, url, body, socket: {remoteAddress: peer.address || '127.0.0.1'},
                headers: Object.assign({'content-type': 'application/json', host: '127.0.0.1:8099', origin: 'null'}, headers)};
            const res = new EventEmitter();
            let status;
            res.setHeader = () => {};
            res.writeHead = value => { status = value; };
            res.end = value => setImmediate(() => resolve({status, data: JSON.parse(value)}));
            assert.equal(runtime.route(req, res, url.split('?')[0]), true);
        });
    }
    const remote = {address: '192.0.2.2'};
    assert.equal((await request('GET', '/corevo/r4/apps', null, remote, {authorization: 'fixture-owner'})).status, 403);
    assert.equal((await request('GET', '/corevo/r4/apps', null, remote, {origin: 'http://tv.invalid'})).status, 403);
    assert.equal((await request('GET', '/corevo/r4/apps')).data.recovery.length, 10);
    const running = (await request('GET', '/corevo/r4/running')).data;
    assert.equal(running.targetId, 'local-tv', 'runtime identity must not claim a particular TV model');
    assert.equal(running.apps[0].canClose, true);
    assert.equal(running.policy.active, false);
    const body = {appId: spotify, revision: running.revision, confirmMedia: true, idempotencyKey: 'phone-operation-001'};
    assert.equal((await request('POST', '/corevo/r4/stop', {...body, confirmMedia: false})).status, 400);
    const stale = await request('POST', '/corevo/r4/stop', {...body, revision: '0'.repeat(32), idempotencyKey: 'phone-operation-002'});
    assert.equal(stale.data.status, 'skipped_changed');
    assert.equal(writes.length, 0);
    const first = await request('POST', '/corevo/r4/stop', body);
    assert.equal(first.data.status, 'verified');
    assert.match(writes[0], /\/proc\/21\/stat/);
    assert.match(writes[0], /limit=3202\.00/);
    const second = await request('POST', '/corevo/r4/stop', body);
    assert.equal(second.data.operationId, first.data.operationId);
    assert.equal(writes.length, 1);
    assert.equal((await request('GET', '/corevo/r4/operations?id=' + first.data.operationId, null, remote,
        {origin: 'http://tv.invalid', authorization: 'fixture-owner'})).status, 404);
});
