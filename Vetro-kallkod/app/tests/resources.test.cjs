'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createResources} = require('../service/resources');

test('resources share fresh samples, throttle full details and retain stale observations', async t => {
    let now = 1700000000000;
    const calls = [];
    let failure = false;
    const collector = createResources({now: () => now, monitor: {snapshot(scope, force) {
        calls.push([scope, force]);
        if (failure) return Promise.reject(new Error('not available'));
        return Promise.resolve({ts: now, bootId: 'x', memory: {totalBytes: 100, availableBytes: 40},
            cpu: {percent: null}, processes: scope === 'full' ? [{name: 'test', pid: 1, rssBytes: 42}] : undefined});
    }}});
    t.after(() => collector.shutdown());
    const summary = await Promise.all([collector.read('summary', 'tv'), collector.read('summary', 'phone')]);
    assert.equal(calls.length, 1);
    assert.equal(summary[0].memory.usedBytes, 60);
    assert.equal(summary[0].cpu.percent, null);
    assert.equal(summary[0].sampleAt, summary[1].sampleAt);
    assert.equal(summary[0].status, 'fresh');
    assert.equal(summary[0].processes, undefined);

    now += 2600;
    assert.equal((await collector.read('summary', 'tv')).sampleAt, now);
    const full = await Promise.all([collector.read('full', 'phone'), collector.read('full', 'tv')]);
    assert.equal(calls.length, 3);
    assert.equal(full[0].processes[0].rssBytes, 42);
    now += 9000;
    await collector.read('full', 'phone');
    assert.equal(calls.length, 3);
    now += 6500;
    failure = true;
    assert.equal((await collector.read('full', 'phone')).status, 'stale');
    assert.equal(calls.length, 4);
    collector.release('phone');
    collector.release('tv');
});
