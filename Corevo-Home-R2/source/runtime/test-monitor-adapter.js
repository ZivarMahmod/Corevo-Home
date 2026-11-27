'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const HOME = 'GarageHome.launcher';
const IPTV = 'IF0phQzw47.ZinaTV';
const LIVE = 'COREVOLIVE.Live';
const global = {window: {}, document: {hidden: false}, setTimeout: fn => fn()};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../home/launcher/monitor-adapter.js'), 'utf8'), global);

(async function () {
    let off = false;
    let stopped = null;
    let calls = 0;
    let cachedAfter = true;
    let sampleAt = Date.now() - 100;
    const source = global.window.CorevoMonitor.create(async (route, data) => {
        if (off) throw Error('offline');
        if (route === '/components/action') {
            stopped = data.appId;
            return {verified: true};
        }
        calls++;
        const processes = [
            {appId: HOME, pid: 5, ppid: 3, startTicks: '12', rssBytes: 512},
            {appId: LIVE, pid: 6, ppid: 3, startTicks: '13', rssBytes: 2048},
            {appId: LIVE, pid: 7, ppid: 6, startTicks: '16', rssBytes: 1024},
            {appId: 'org.tizen.tv-viewer', pid: 9, ppid: 2, startTicks: '17', rssBytes: 1024}
        ];
        const after = stopped && !cachedAfter;
        if (stopped && cachedAfter) cachedAfter = false;
        if (after) sampleAt++;
        return {ts: sampleAt, bootId: 'fixture', processes: after ? processes.filter(p => p.appId !== stopped) : processes,
            memory: {totalBytes: 1000, availableBytes: 300}, cpu: {percent: 42}};
    }, () => ({[HOME]: {name: 'Hem'}, [IPTV]: {name: 'IPTV'}}), {canStop: () => !global.document.hidden});
    const result = await Promise.all([source.running(false), source.resources('full')]);
    assert.equal(calls, 1);
    assert.equal(result[0].apps.length, 2);
    assert.equal(result[0].apps.find(app => app.id === LIVE).rssKb, 3);
    assert.equal(result[0].apps.some(app => app.id === IPTV), false);
    assert.equal(result[1].memory.usedBytes, 700);
    assert.equal(result[0].apps.some(app => app.canAuto), false);
    await assert.rejects(source.close({apps: [LIVE], confirmMedia: false, revision: result[0].revision}));
    await assert.rejects(source.close({apps: [HOME], confirmMedia: true, revision: result[0].revision}));
    global.document.hidden = true;
    await assert.rejects(source.close({apps: [LIVE], confirmMedia: true, revision: result[0].revision}));
    global.document.hidden = false;
    const close = await source.close({apps: [LIVE], confirmMedia: true, revision: result[0].revision});
    assert.equal(close.results[0].status, 'stopped');
    assert.equal(stopped, LIVE);
    off = true;
    assert.equal((await source.resources('summary')).status, 'fresh');
    const disconnected = global.window.CorevoMonitor.create(async () => { throw Error('offline'); }, () => ({}), {});
    assert.equal((await disconnected.resources('summary')).status, 'unknown');
    console.log('PASS Vetro monitor adapter groups real rows, deduplicates reads, blocks protected/hidden stop, checks fresh stop readback');
}()).catch(error => { console.error(error); process.exitCode = 1; });
