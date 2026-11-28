/* Behavioral regression checks against production functions. No TV, network or browser process. */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function harness(names, globals = {}) {
  const context = vm.createContext({...globals});
  for (const name of names) {
    const match = source.match(new RegExp('^  function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}', 'm'));
    assert.ok(match, 'Production function exists: ' + name);
    vm.runInContext(match[0], context, {filename: 'app.js:' + name});
  }
  return context;
}

function catalogContext(extra = {}) {
  const noOp = () => {};
  const actions = ['openMediaControls', 'openDim', 'openSources', 'openTasks', 'startArrange', 'openResources',
    'openAppearance', 'openAmbientSettings', 'toggleLight', 'openScenes', 'openRadio', 'openWeather',
    'openPublicBoard', 'openDashboard', 'openPhone', 'openSettings', 'openBluetoothAudio'];
  const globals = Object.fromEntries(actions.map(name => [name, noOp]));
  return harness(['quickControls', 'selectedQuickControls'], {
    ...globals, control: (id, name, action, value) => ({id, name, action, value}), readAudio: () => null,
    sleepLabel: () => 'Insomningstimer', guestMode: () => false, uiSettings: {quick: []}, ...extra
  });
}

function newsHarness(fetcher) {
  const {JSDOM} = require('jsdom');
  const dom = new JSDOM('<div id="modal"></div>');
  const timers = new Map(), requests = [];
  let now = 1000000, timerId = 0, actions;
  const ctx = harness(['openPublicBoard'], {
    document: dom.window.document, CONFIG: {publicBoardUrl: 'https://fixture.invalid/news/'},
    virtualRoom: null, boardLoad: Object.create(null), AbortController,
    Date: {now: () => now}, store: () => null, esc: String,
    $: id => dom.window.document.getElementById(id), menuItem: label => '<button>' + label + '</button>',
    openModal(html, options) {
      ctx.closeModal();
      ctx.$('modal').innerHTML = html;
      ctx.modal = options;
    },
    closeModal() {
      if (ctx.modal && ctx.modal.dispose) ctx.modal.dispose();
      ctx.modal = null;
      ctx.$('modal').textContent = '';
    },
    bindItems(value) { actions = value; },
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, {fn, at: now + delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch(url, options = {}) { requests.push({url, options}); return fetcher(url, options); }
  });
  async function settle() { for (let i = 0; i < 8; i++) await Promise.resolve(); }
  return {
    ctx, requests, settle, open: () => ctx.openPublicBoard('news'), select: index => actions[index](),
    delays: () => [...timers.values()].map(timer => timer.at - now).sort((a, b) => a - b),
    async advance(ms) {
      const until = now + ms;
      for (;;) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > until) break;
        now = next[1].at;
        timers.delete(next[0]); next[1].fn(); await settle();
      }
      now = until;
    },
    close() { ctx.closeModal(); dom.window.close(); }
  };
}

test('News retries empty and failed feeds at its existing cadence, then stops on close', async t => {
  for (const kind of ['empty', 'failed']) await t.test(kind, async t => {
    const a = newsHarness(async () => {
      if (kind === 'failed') throw new Error('offline');
      return {ok: true, json: async () => ({items: []})};
    });
    t.after(a.close);
    a.open(); await a.settle();
    assert.deepEqual(a.delays(), [130000]);
    await a.advance(130000);
    assert.equal(a.requests.length, 2);
    a.ctx.closeModal();
    assert.deepEqual(a.delays(), []);
    await a.advance(260000);
    assert.equal(a.requests.length, 2, 'A closed panel must not restart its fetch loop');
  });
});

test('News feed changes release the previous headline rotation before a failed response', async t => {
  const a = newsHarness(async url => {
    if (url.endsWith('national')) throw new Error('offline');
    return {ok: true, json: async () => ({items: [{title: 'Headline'}]})};
  });
  t.after(a.close);
  a.open(); await a.settle();
  assert.deepEqual(a.delays(), [10000, 130000]);
  a.select(1); await a.settle();
  assert.deepEqual(a.delays(), [130000], 'The old detached headline must not keep rotating');
  assert.match(a.ctx.$('publicBoard').textContent, /Källan kan inte nås/);
  a.ctx.closeModal();
  assert.deepEqual(a.delays(), []);
});

test('Closing news aborts its request and ignores a late response', async t => {
  let finish;
  const a = newsHarness(() => new Promise(resolve => { finish = resolve; }));
  t.after(a.close);
  a.open();
  const signal = a.requests[0].options.signal;
  assert.ok(signal, 'The panel owns its in-flight request');
  a.ctx.closeModal();
  assert.equal(signal.aborted, true);
  finish({ok: true, json: async () => ({items: [{title: 'Late headline'}]})});
  await a.settle();
  assert.deepEqual(a.delays(), []);
  await a.advance(260000);
  assert.equal(a.requests.length, 1);
  assert.equal(a.ctx.$('modal').textContent, '');
});

test('Legacy running-app fallback stays read-only and cannot bypass a refused R4 request', async () => {
  const routes = [];
  const unavailable = Object.assign(new Error('No R4 endpoint'), {httpStatus: 404});
  const ctx = harness(['readRunning'], {
    window: {}, document: {hidden: false}, virtualView: null,
    vetro: async () => { throw unavailable; }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'monitor-adapter.js'), 'utf8'), ctx);
  const appId = 'IF0phQzw47.ZinaTV';
  ctx.legacyMonitor = ctx.window.CorevoMonitor.create(async route => {
    routes.push(route);
    return {ts: Date.now(), bootId: 'fixture', memory: {totalBytes: 1000, availableBytes: 300},
      processes: [{appId, pid: 6, ppid: 3, startTicks: '13', rssBytes: 2048}]};
  }, () => ({[appId]: {name: 'ZinaTV'}}));

  const fallback = await ctx.readRunning(true);
  assert.equal(fallback.status, 'fresh');
  assert.equal(fallback.apps.length, 1);
  assert.equal(fallback.apps[0].canClose, false);
  assert.equal(fallback.apps[0].canAuto, false);
  assert.equal(fallback.r4, undefined);
  assert.deepEqual(routes, ['/monitor?scope=full']);

  const refused = Object.assign(new Error('Refused'), {httpStatus: 403});
  ctx.vetro = async () => { throw refused; };
  await assert.rejects(ctx.readRunning(true), error => error === refused);
  assert.equal(routes.length, 1, 'An authorization error must not downgrade to the monitor fallback');

  ctx.vetro = async () => ({apps: [{id: appId, canClose: true, canAuto: false}]});
  const native = await ctx.readRunning(true);
  assert.equal(native.r4, true);
  assert.equal(native.apps[0].canClose, true, 'The supported R4 stop capability remains available');
});

test('Home and the bottom panel render the same selected controls in saved order', () => {
  const row = {children: [], appendChild(node) { this.children.push(node); }};
  Object.defineProperty(row, 'innerHTML', {set() { this.children = []; }});
  let html = '';
  const ctx = catalogContext({uiSettings: {quick: ['radio', 'sleep', 'mute', 'weather']},
    $: () => row, document: {activeElement: null}, focusedTile: null,
    actionTile: (_icon, _label, action) => ({dataset: {}, _action: action}),
    openAllControls() {}, openFullHome() {}, closeModal() {}, radioActive: false,
    esc: String, icon: () => '', clearTimeout() {}, armQuickTimer() {}, bindItems() {},
    openModal(value) { html = value; ctx.modal = {}; }
  });
  for (const name of ['renderControls', 'openQuickHome']) {
    const match = source.match(new RegExp('^  function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}', 'm'));
    vm.runInContext(match[0], ctx);
  }
  ctx.renderControls();
  ctx.openQuickHome();
  const home = row.children.map(node => node.dataset.control).filter(id => id !== 'all');
  const panel = [...html.matchAll(/data-control="([^"]+)"/g)].map(match => match[1]).filter(id => !['back','all','home'].includes(id));
  assert.deepEqual(home, ['radio','sleep','mute','weather']);
  assert.deepEqual(panel, home);
});

test('Guest controls remove owner operations without changing remaining order', () => {
  const ctx = catalogContext({uiSettings: {quick: ['appearance','radio','tasks','mute','phone','sources']}, guestMode: () => true});
  assert.deepEqual(plain(ctx.selectedQuickControls().map(entry => entry.id)), ['radio','mute','sources']);
  assert.equal(new Set(ctx.quickControls().map(entry => entry.id)).size, ctx.quickControls().length);
});

test('Stored controls discard unknown IDs and duplicates before applying the six-item limit', () => {
  const ctx = catalogContext({wallpaperId: value => value || 'none', validMinute: (value, fallback) => Number.isInteger(value) ? value : fallback});
  for (const name of ['APP_SORTS','LAYOUTS','PRESETS','THEMES','MOTION','DEFAULT_UI']) {
    const declaration = source.match(new RegExp('^  var ' + name + ' = [\\s\\S]*?;', 'm'));
    assert.ok(declaration);
    vm.runInContext(declaration[0],ctx);
  }
  for (const name of ['uniqueIds','normalizeUi']) {
    const definition = source.match(new RegExp('^  function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}', 'm'));
    vm.runInContext(definition[0],ctx);
  }
  const config = ctx.normalizeUi({favoriteControlIds:['removed','radio','radio','mute','weather','news','sources','sleep','theme'],
    appSort:'wrong',dashboardMode:'wrong'});
  assert.deepEqual(plain(config.quick),['radio','mute','weather','news','sources','sleep']);
  assert.deepEqual(plain(config.favoriteControlIds),plain(config.quick));
  assert.equal(config.appSort,'manual');
  assert.deepEqual(plain(ctx.normalizeUi({quick:[]}).quick),[], 'An explicitly empty selection stays empty');
});

test('App sorting preserves manual favorites and supports Swedish names, recent and category', () => {
  const apps = [{id:'s.music',name:'Spotify'}, {id:'a.netflix',name:'Netflix'}, {id:'s.game',name:'Xbox'},
    {id:'a.other',name:'Övrig app'}, {id:'a.youtube',name:'YouTube'}];
  const recent = {'a.netflix':20, 'a.youtube':40};
  const ctx = harness(['appCategory', 'sortedLibraryApps', 'rememberLaunch'], {
    userApps: apps, uiSettings: {appSort:'manual'}, cleanName: name => name,
    appPreferenceId: id => id, store: (_key, value) => value || recent, guestMode: () => false,
    Date: {now: () => 50}
  });
  assert.deepEqual(plain(ctx.sortedLibraryApps()), apps);
  ctx.uiSettings.appSort = 'name';
  assert.deepEqual(plain(ctx.sortedLibraryApps().map(app => app.name)), ['Netflix','Spotify','Xbox','YouTube','Övrig app']);
  ctx.uiSettings.appSort = 'recent';
  assert.deepEqual(plain(ctx.sortedLibraryApps().slice(0,2).map(app => app.name)), ['YouTube','Netflix']);
  ctx.uiSettings.appSort = 'category';
  assert.deepEqual(plain(ctx.sortedLibraryApps().map(app => ctx.appCategory(app))), ['Film och TV','Film och TV','Musik och radio','Spel','Övrigt']);
  assert.equal(apps[0].name, 'Spotify', 'Sorting must not mutate Home order');
});

test('Unsupported virtual launch never pretends to open or dispatches to a physical TV', () => {
  const events = [];
  const ctx = harness(['launch'], {virtualView: {launch: id => { events.push(['virtual', id]); return false; }},
    hasTizen:false, toast: text => events.push(['notice',text]), rememberLaunch: () => events.push(['recent']),
    stopRadio: () => events.push(['stop-radio']), openDashboard() {}, openSources() {},
    vetro: () => { throw new Error('Physical dispatch is forbidden'); }
  });
  ctx.launch('org.tizen.netflix-app','Netflix');
  assert.equal(events.length,2);
  assert.match(events[1][1], /Netflix kan inte köras i Egen TV/);
  ctx.virtualView.launch = () => true;
  ctx.launch('a.youtube','YouTube');
  assert.deepEqual(events.slice(2), [['recent'],['stop-radio']]);
});

test('Focus eligibility rejects hidden, disabled, zero-layout and ancestor-hidden controls', () => {
  const ctx = harness(['visibleControl'], {getComputedStyle: node => node.style});
  const visible = () => ({hidden:false, disabled:false, closest: () => null, style:{display:'block',visibility:'visible'}, getClientRects: () => [{}]});
  assert.equal(ctx.visibleControl(visible()),true);
  for (const change of [node => {node.hidden=true;}, node => {node.disabled=true;}, node => {node.closest=() => ({});},
    node => {node.style.display='none';}, node => {node.style.visibility='hidden';}, node => {node.getClientRects=() => [];}]) {
    const node=visible(); change(node); assert.equal(ctx.visibleControl(node),false);
  }
});

test('Ambient keeps the old image until crossfade completes and releases it once', () => {
  const released = [], timers = new Map(); let timer = 0;
  function photo() {
    const classes = new Set(); let src;
    return {style:{}, offsetWidth:1920,
      classList:{add: key => classes.add(key), remove: key => classes.delete(key), toggle(key,on) { if(on) classes.add(key); else classes.delete(key); }},
      get src() {return src;}, set src(value) {src=value;}, getAttribute: () => src, removeAttribute() {src=undefined;}};
  }
  const photos = {photoA:photo(), photoB:photo()};
  const ctx = harness(['finishAmbientFade','swapAmbientImage'], {$: id => photos[id], ambientActivePhoto:0,
    ambientObjectUrl:null, ambientFadeTimer:null, ambientFadeCleanup:null, ambientDisplay:{fit:'contain'},
    uiSettings:{motion:'visual',reduceMotion:false}, window:{matchMedia:() => ({matches:false})},
    setTimeout: action => {timers.set(++timer,action); return timer;}, clearTimeout: id => timers.delete(id),
    releaseAmbientImage: url => released.push(url)});
  ctx.swapAmbientImage('blob:first');
  assert.equal(photos.photoA.src,'blob:first');
  ctx.swapAmbientImage('blob:second');
  assert.equal(photos.photoA.src,'blob:first');
  assert.equal(photos.photoB.src,'blob:second');
  assert.equal(photos.photoB.style.transitionDuration,'450ms');
  assert.deepEqual(released,[]);
  [...timers.values()][0]();
  assert.equal(photos.photoA.src,undefined);
  assert.deepEqual(released,['blob:first']);
  ctx.uiSettings.reduceMotion=true;
  ctx.swapAmbientImage('blob:third');
  assert.equal(photos.photoA.src,'blob:third');
  assert.equal(photos.photoB.src,undefined);
  assert.equal(photos.photoA.style.transitionDuration,'0ms');
  assert.deepEqual(released,['blob:first','blob:second']);
});


test('Samsung TV-Store keeps its own title instead of being branded TV Plus',()=>{
  const ctx=vm.createContext({ART:[]});
  const start=source.indexOf('  var WORDMARKS ='),end=source.indexOf('  function artOf(');
  assert.ok(start>=0&&end>start);
  vm.runInContext(source.slice(start,end),ctx);
  const fn=source.match(/^  function artOf\([^\n]*\) \{[\s\S]*?^  \}/m);
  vm.runInContext(fn[0],ctx);
  assert.equal(ctx.artOf({id:'store.example',name:'Apps2Samsung TV-Store'}),null);
  assert.match(ctx.artOf({id:'tvplus.example',name:'Samsung TV Plus'})[2],/TV Plus/);
});
