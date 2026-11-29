'use strict';

const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');
const loadService = require('./service-harness.cjs');
const {createRoutes} = require('../service/corevo-r3-settings.js');
const dashboard = require('../service/dashboard.js');

const settingPath = '/corevo/r3/settings';
const picturePath = settingPath + '?category=picture';
const legacyPath = '/tv-settings';
const home = 'GarageHome.launcher';
const bootId = '0a714cbc-4a7f-44bd-af89-40353ed0d7e9';

function serviceFixture(trustedTestProfile = false) {
  let clock = Date.now();
  let source = -1;
  let outcome = 'verified';
  const settings = {Backlight: 40, Contrast: 45, Sharpness: 10, ColorStrength: 25};
  const setters = [];
  const requests = [];
  const native = async command => {
    const setter = /Set(Backlight|Contrast|Sharpness|ColorStrength) (?:ii|yi) (\d+) 0/.exec(command);
    if (setter) {
      setters.push(setter[1]);
      if (outcome === 'verified') settings[setter[1]] = Number(setter[2]);
      return {exit_code: 0, stdout: outcome};
    }
    if (command.startsWith('echo __backlight__')) {
      return {exit_code: 0, stdout: Array.from(command.matchAll(/echo __(\w+)__/g), ([, id]) => `__${id}__\nii 3 0\n`).join('')};
    }
    if (!command.includes('/proc/sys/kernel/random/boot_id')) return {exit_code: 1, stdout: ''};
    const context = [bootId, `memory/system/source_type, value = ${source} (Int32)`,
      `memory/appfw/current_fullscreen_appid, value = ${home} (String)`,
      `memory/appfw/current_partial_appid, value = ${home} (String)`, 'ii 589824 0', 'ii 0 0', '3329.20 9482.02'];
    const values = Object.entries(settings).filter(([name]) => command.includes(`Get${name} i 0`))
      .map(([name, value]) => `${name === 'Backlight' ? 'ii' : 'yi'} ${value} 0`);
    return {exit_code: 0, stdout: context.concat(values, values.length ? context : []).join('\n')};
  };
  const powerState = done => done('on');
  const service = loadService(path.join(__dirname, '..'), {
    setInterval: () => ({unref() {}}),
    dependencies: {
      './platform.js': {start() {}, execute: native, status: () => ({agent: {connected: false}})},
      './garage-autostart.js': {start() {}, powerState},
      './corevo-r3-settings.js': {createRoutes(options) {
        assert.equal(options.deviceProfile, undefined);
        assert.equal(options.deviceInfo, undefined);
        const overrides = {execute: native, now: () => clock, powerState};
        if (trustedTestProfile) {
          // Reference identity is injected only into this test factory. No physical TV is used.
          overrides.deviceProfile = 'q75a-2310';
          overrides.deviceInfo = {model: 'QE55Q75AATXXC', firmware: 'T-NKM2DEUC-2310.0', verified: true};
        }
        return createRoutes({...options, ...overrides});
      }}
    }
  });

  function request(method, url, body) {
    requests.push({method, url, body});
    return new Promise(resolve => {
      const req = new EventEmitter();
      Object.assign(req, {method, url, headers: {'content-type': 'application/json'}, socket: {remoteAddress: '127.0.0.1'}});
      let status;
      service.router(req, {setHeader() {}, writeHead(value) { status = value; }, end(data) { resolve({status, data: JSON.parse(data)}); }});
      if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    });
  }

  return {
    setters, requests, request,
    changeSource() { source = 13; clock += 500; },
    nextOutcome(value) { outcome = value; clock += 500; }
  };
}

function browser(fixture) {
  const ui = new JSDOM(dashboard(), {runScripts: 'outside-only', url: 'http://vetro.fixture.invalid/'});
  const {window} = ui;
  window.setInterval = () => 0;
  window.fetch = async (url, options) => {
    const method = options.method || 'GET';
    const body = options.body && JSON.parse(options.body);
    if (![legacyPath, picturePath, settingPath].includes(url)) {
      const data = url.startsWith('/apps') ? {apps: [], summary: {total: 0}} : url === '/remap' ? {rules: []} : {};
      return {ok: true, json: async () => data};
    }
    const reply = await fixture.request(method, url, body);
    return {ok: reply.status >= 200 && reply.status < 300, json: async () => reply.data};
  };
  vm.runInContext(window.document.querySelector('script').textContent, ui.getInternalVMContext());
  const editor = () => window.document.querySelector('#setting-contrast');
  return {window, editor, close: () => window.close(), refresh: () => window.loadTVSettings(), async save(value) {
    editor().value = value;
    return window.document.querySelector('#settingGroups').onclick({target: window.document.querySelector('[data-setting="contrast"]')});
  }};
}

async function main() {
  const publicFixture = serviceFixture();
  const publicUi = browser(publicFixture);
  try {
    await publicUi.refresh();
    assert.equal(publicUi.editor(), null);
    const publicPicture = (await publicFixture.request('GET', picturePath)).data;
    assert.equal(publicPicture.items.find(row => row.id === 'contrast').value, 45);
    assert.equal(publicPicture.items.some(row => row.canWrite), false);
    const rejected = await publicFixture.request('POST', legacyPath, {id: 'contrast', value: 40, expected: 45});
    assert.deepEqual(rejected, {status: 409, data: {error: 'Use revision-bound Corevo settings'}});
    assert.deepEqual(publicFixture.setters, []);
  } finally {
    publicUi.close();
  }

  const trusted = serviceFixture(true);
  const ui = browser(trusted);
  try {
    const snapshot = (await trusted.request('GET', picturePath)).data;
    const contrast = snapshot.items.find(row => row.id === 'contrast');
    assert.match(contrast.revision, /^[a-f0-9]{32}$/);
    assert.notEqual(contrast.revision, snapshot.context.revision);
    await ui.refresh();
    assert.equal(ui.editor().value, '45', 'the legacy Store fixture returned 3');
    await ui.save('40');
    assert.equal(ui.editor().value, '40');
    assert.match(ui.window.operationEntries[0].message, /45 → 40 read back/);
    assert.deepEqual(trusted.requests.filter(req => req.method === 'POST'), [
      {method: 'POST', url: settingPath, body: {id: 'contrast', value: 40, revision: contrast.revision}}
    ]);
    assert.deepEqual(trusted.setters, ['Contrast']);

    trusted.changeSource();
    await ui.save('41');
    assert.equal(ui.window.operationEntries[0].state, 'warning');
    assert.equal(ui.editor(), null);
    assert.deepEqual(trusted.setters, ['Contrast']);

    await ui.refresh();
    trusted.nextOutcome('outcome_unknown');
    await ui.save('42');
    assert.equal(ui.window.operationEntries[0].state, 'warning');
    assert.equal(ui.editor(), null);
    assert.deepEqual(trusted.setters, ['Contrast', 'Contrast']);
    assert.equal(trusted.requests.filter(req => req.method === 'POST').length, 3);
    assert.equal(trusted.requests.some(req => req.method === 'POST' && req.url === legacyPath), false);
  } finally {
    ui.close();
  }
  console.log('PASS settings contract: dashboard, real Vetro main/R3 routes, public refusal, verified write, context conflict and unknown outcome');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
