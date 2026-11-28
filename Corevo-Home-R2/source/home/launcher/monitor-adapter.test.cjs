'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const HOME = 'GarageHome.launcher';
const IPTV = 'IF0phQzw47.ZinaTV';
const LIVE = 'COREVOLIVE.Live';
const global = {window: {}, document: {hidden: false}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, './monitor-adapter.js'), 'utf8'), global);

(async function () {
    let off = false;
    let calls = 0;
    const sampleAt = Date.now() - 100;
    const source = global.window.CorevoMonitor.create(async route => {
        if (off) throw Error('offline');
        assert.match(route, /^\/monitor\?scope=(full|summary)$/);
        calls++;
        const processes = [
            {appId: HOME, pid: 5, ppid: 3, startTicks: '12', rssBytes: 512},
            {appId: LIVE, pid: 6, ppid: 3, startTicks: '13', rssBytes: 2048},
            {appId: LIVE, pid: 7, ppid: 6, startTicks: '16', rssBytes: 1024},
            {appId: 'org.tizen.tv-viewer', pid: 9, ppid: 2, startTicks: '17', rssBytes: 1024}
        ];
        return {ts: sampleAt, bootId: 'fixture', processes,
            memory: {totalBytes: 1000, availableBytes: 300}, cpu: {percent: 42}};
    }, () => ({[HOME]: {name: 'Hem'}, [IPTV]: {name: 'IPTV'}}));
    const result = await Promise.all([source.running(false), source.resources('full')]);
    assert.equal(calls, 1);
    assert.equal(result[0].apps.length, 2);
    assert.equal(result[0].apps.find(app => app.id === LIVE).rssKb, 3);
    assert.equal(result[0].apps.some(app => app.id === IPTV), false);
    assert.equal(result[1].memory.usedBytes, 700);
    assert.equal(result[0].apps.some(app => app.canAuto), false);
    assert.equal(result[0].apps.find(app => app.id === HOME).canClose, false);
    assert.equal(source.isUserApp(IPTV), true);
    assert.equal(source.isUserApp(HOME), false);
    assert.equal(source.close, undefined, 'Legacy monitor has no mutating API');
    global.document.hidden = true;
    assert.equal((await source.running(true)).apps.some(app => app.canClose), false);
    global.document.hidden = false;
    off = true;
    assert.equal((await source.resources('summary')).status, 'fresh');
    const disconnected = global.window.CorevoMonitor.create(async () => { throw Error('offline'); }, () => ({}));
    assert.equal((await disconnected.resources('summary')).status, 'unknown');
    console.log('PASS Vetro monitor adapter groups real rows, deduplicates reads, preserves protected/hidden eligibility, and stays read-only');
}()).catch(error => { console.error(error); process.exitCode = 1; });
