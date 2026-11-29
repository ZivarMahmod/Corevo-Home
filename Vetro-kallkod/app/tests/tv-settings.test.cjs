'use strict';

const assert = require('node:assert/strict');
const {Store, decode, parseIntrospect, parseIntrospectXml, ITEMS, networkDecode} = require('../service/tv-settings.js');
const method = (name, input, output) => `<method name="${name}">${[...input].map(type => `<arg type="${type}" direction="in"/>`).join('')}${[...output].map(type => `<arg type="${type}" direction="out"/>`).join('')}</method>`;
const xml = (led = 'ii') => '<node><interface name="org.freedesktop.DBus.Peer"><method name="Ping"/></interface>' +
  '<interface name="org.tizen.tv.avoc.AvOutputControl">' +
  method('GetBlurReduction', 'i', 'ii') + method('SetBlurReduction', 'iy', 'i') +
  method('GetJuddlerReduction', 'i', 'ii') + method('SetJuddlerReduction', 'iy', 'i') +
  method('GetLedClearMotion', 'i', 'ii') + method('SetLedClearMotion', led, 'i') +
  method('GetHdmiBlackLevel', 'i', 'ii') + method('GetBacklight', 'i', 'ii') + method('SetBacklight', 'ii', 'i') +
  '</interface></node>';
const table = '.GetBlurReduction                 method    i         ii           -\n' +
  '.SetBlurReduction                 method    iy        i            -\n';

function fixture({xmlText = xml(), tableText = '', pause} = {}) {
  const calls = [];
  const store = new Store(async command => {
    calls.push(command);
    if (command.includes('--xml-interface')) return {stdout: xmlText, exit_code: xmlText ? 0 : 1};
    if (command.includes('introspect')) return {stdout: tableText, exit_code: 0};
    if (pause) await pause;
    const stdout = Array.from(command.matchAll(/echo __(\w+)__/g), ([, id]) => {
      const value = id === 'contrast' ? 'yi 45 0' : id === 'pictureMode' ? 'ii 0 -1' : 'ii 3 0';
      return `__${id}__\n${value}\n`;
    }).join('');
    return {stdout, exit_code: 0};
  });
  return {store, calls};
}

async function main() {
  assert.equal(decode('yi 45 0\n'), 45);
  assert.throws(() => decode('ii 4 -1'), /unavailable/);
  assert.throws(() => decode('garbage'), /Unrecognized/);
  const parsed = parseIntrospectXml(xml());
  assert.equal(parsed.count, 9);
  assert.deepEqual(parsed.methods.SetBlurReduction, {input: 'iy', reply: 'i'});
  assert.deepEqual(parsed.methods.GetBlurReduction, {input: 'i', reply: 'ii'});
  assert.equal(parsed.methods.Ping, undefined);
  assert.equal(parseIntrospectXml('').count, 0);
  assert.equal(parseIntrospect(table).methods.SetBlurReduction.input, 'iy');
  assert.equal(parseIntrospect(table.replace('.SetBlurReduction', '.SetBlurRed…')).count, 0);
  assert.deepEqual(ITEMS.filter(item => item.gated).map(item => item.id), ['blurReduction', 'judderReduction', 'ledClearMotion', 'hdmiBlackLevel']);

  let release;
  const {store, calls} = fixture({pause: new Promise(resolve => { release = resolve; })});
  const pending = store.read();
  assert.equal(store.read(), pending);
  release();
  const read = await pending;
  const byId = Object.fromEntries(read.items.map(row => [row.id, row]));
  assert.equal(byId.blurReduction.probe, 'confirmed');
  assert.equal(byId.hdmiBlackLevel.probe, 'missing');
  assert.equal(byId.backlight.probe, 'confirmed');
  assert.equal(byId.sharpness.probe, 'missing');
  assert.equal(byId.contrast.value, 45);
  assert.equal(byId.contrast.group, 'picture');
  assert.equal(byId.earc.group, 'audio');
  assert.equal(byId.hdr.access, 'state');
  assert.equal(byId.ecoSensorState.access, 'state');
  assert.equal(byId.backlight.access, 'read-only');
  assert.match(byId.backlight.readOnlyReason, /read-only/i);
  assert.equal(byId.filmmakerAuto.boolean, true);
  assert.deepEqual(byId.ledClearMotion.options, ['Off', 'On', 'Auto']);
  assert.equal(byId.pictureMode.value, null);
  assert.match(byId.pictureMode.error, /code -1/);
  assert.match(byId.pictureMode.readOnlyReason, /unavailable/);
  assert.ok(read.items.every(row => row.writable === false));
  assert.equal(store.write, undefined);
  assert.deepEqual(read.api, {status: 'ok', methods: 9});
  assert.equal(await store.read(), read);
  assert.equal(calls.length, 2, 'concurrent and cached reads share the same read and introspection');

  const mismatch = await fixture({xmlText: xml('iy')}).store.read();
  assert.equal(mismatch.items.find(row => row.id === 'ledClearMotion').probe, 'signature-mismatch');
  assert.ok(mismatch.items.every(row => row.writable === false));
  const fromTable = await fixture({xmlText: '', tableText: table}).store.read();
  assert.equal(fromTable.api.status, 'ok');
  assert.equal(fromTable.items.find(row => row.id === 'blurReduction').probe, 'confirmed');
  assert.ok(fromTable.items.every(row => row.writable === false));
  const unavailable = await fixture({xmlText: ''}).store.read();
  assert.equal(unavailable.api.status, 'unavailable');
  assert.equal(unavailable.items.find(row => row.id === 'backlight').probe, null);
  assert.ok(unavailable.items.every(row => row.writable === false));

  const network = networkDecode('not JSON\n__ADDR__\n2: eth0    inet 192.0.2.91/24 scope global eth0\n');
  assert.equal(network.writable, false);
  assert.ok(network.configurationError);
  console.log('PASS TV settings: read-only values/state, cache and pending, introspection fallback and network reporting');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
