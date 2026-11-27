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
