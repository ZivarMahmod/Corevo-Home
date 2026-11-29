"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
test('Public Home: fictional map, neutral no-network defaults, 2D/3D, fullscreen, focus and idle budget',{timeout:60000},async t=>{
 const root=__dirname,out=process.env.COREVO_KV_TEST_OUTPUT||path.resolve(root,'../../../../.artifacts/browser');fs.mkdirSync(out,{recursive:true});
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');let name;try{name=decodeURIComponent(u.pathname)}catch(_){res.writeHead(400);return res.end()};const p=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!p.startsWith(root+path.sep)||p.endsWith('.cjs')){res.writeHead(404);return res.end()};fs.readFile(p,(err,bytes)=>{if(err){res.writeHead(404);return res.end('Missing resource')};const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes)})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.COREVO_CHROMIUM_PATH||chromium.executablePath(),args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1920,height:1080},reducedMotion:'no-preference',serviceWorkers:'block'});const page=await context.newPage();page.setDefaultTimeout(5000);const errors=[],hosts=new Set();page.on('pageerror',e=>errors.push(e.message));
 let fixtureConfig={runtime:'vetro-monitor',tvIp:'',place:null,areaMode:'mock',transit:null};const fixtureTransitRequests=[];
 await context.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===origin){if(u.pathname==='/garage-config.js')return route.fulfill({contentType:'text/javascript',body:'window.GARAGE_CONFIG='+JSON.stringify(fixtureConfig)+';'});return route.continue();}
  if(fixtureConfig.transit&&u.origin==='https://tpsapi.ostgotatrafiken.se'&&u.pathname==='/api/v1/StopAreas/Departures'&&u.searchParams.get('stopAreaId')==='101'){
   fixtureTransitRequests.push(u.pathname);return route.fulfill({contentType:'application/json',body:JSON.stringify({serverLoadTime:Date.now(),groups:[]})});
  }hosts.add(u.hostname);
  return route.abort('blockedbyclient');});
 await context.addInitScript(()=>{if(!localStorage.getItem('gh.corevo.kvarteret'))localStorage.setItem('gh.corevo.kvarteret',JSON.stringify({time:'day',motion:false}));let api;Object.defineProperty(window,'CorevoKvarteret',{configurable:true,get(){return api},set(value){api={...value,create(options){const scene=value.create(options);window.__scene=scene;return scene}}}});window.addEventListener('DOMContentLoaded',()=>{const b=document.createElement('div');b.textContent='TESTDATA · fiktivt område · exempelappar';b.style.cssText='position:fixed;z-index:9999;top:0;left:40%;background:#6d3820;color:white;font:14px Arial;padding:4px 8px;pointer-events:none';document.body.appendChild(b)})});
 const stats=()=>page.evaluate(()=>__scene.stats());const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
 try{
  await page.goto(origin,{waitUntil:'load'});await page.waitForFunction(()=>window.__scene&&__scene.stats().allocated);await page.waitForFunction(()=>document.querySelector('#homeDeparturesBoard').textContent.includes('Välj dina egna'));
  assert.equal(await page.locator('#businessOverview').count(),0);assert.equal(await page.locator('script[src="dashboard.js"]').count(),0);assert.equal(await page.evaluate(()=>CorevoAreaData.buildings.some(b=>b.home===true)),false);
  const initial=await stats();assert.equal(initial.animationActive,false);assert.equal(initial.busCount,0);assert.equal(initial.liveVehicleCount,0);
  const card=await page.locator('#kvarteretStage').boundingBox();const favorites=await page.locator('#appsRow').boundingBox();assert.ok(card.width>=1080&&card.height>=600);assert.ok(favorites.y+favorites.height<=1080);
  const idle=await page.evaluate(()=>{const n=__scene.stats().draws;for(let i=0;i<50;i++)__scene.update({active:true});return __scene.stats().draws-n});assert.equal(idle,0);await shot('home-overview');
  await page.locator('#kvarteretView2d').click();assert.equal((await stats()).camera,'map');await page.locator('#kvarteretExpand').click();assert.deepEqual(await page.locator('#kvarteretStage').boundingBox(),{x:0,y:0,width:1920,height:1080});
  const expanded=await stats();assert.equal(expanded.created,initial.created);assert.ok(expanded.canvasWidth<=1440&&expanded.canvasHeight<=810);assert.equal(expanded.animationActive,false);await shot('map-2d');
  const planSignature=await page.evaluate(()=>{const c=document.querySelector('canvas'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<p.length;i+=28)n=(n+p[i])%1000000007;return n});
  await page.keyboard.press('ArrowUp');assert.equal(await page.evaluate(()=>document.activeElement.id),'kvarteretView2d');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');assert.equal((await stats()).camera,'south');
  const perspectiveSignature=await page.evaluate(()=>{const c=document.querySelector('canvas'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<p.length;i+=28)n=(n+p[i])%1000000007;return n});assert.notEqual(perspectiveSignature,planSignature,'2D and 3D must actually paint different map projections');await shot('map-3d');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#kvarteretExpand').getAttribute('aria-expanded'),'false');assert.equal(await page.evaluate(()=>document.activeElement.id),'kvarteretExpand');
  await page.locator('#kvarteretView2d').click();await page.reload();await page.waitForFunction(()=>window.__scene&&__scene.stats().allocated);assert.equal((await stats()).camera,'map');await page.locator('#kvarteretView3d').click();assert.equal((await stats()).camera,'south');
  await page.locator('[data-tab="apps"]').click();await page.waitForFunction(()=>!__scene.stats().allocated);assert.equal((await stats()).cacheBytes,0);await page.locator('[data-tab="home"]').click();await page.waitForFunction(()=>__scene.stats().allocated);
  await page.locator('#kvarteretSettings').click();await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.id),'kvarteretSettings');
  await page.locator('#setupButton').click();assert.match(await page.locator('#modal').textContent(),/1\. TV och installation/);
  await page.locator('#modal .m-item').filter({hasText:'3. Område'}).click();assert.equal(await page.locator('#kvarteretStage').isVisible(),false);assert.equal((await stats()).allocated,false);
  await page.locator('#modal .m-item').filter({hasText:'3. Område'}).click();await page.keyboard.press('Escape');await page.waitForFunction(()=>__scene.stats().allocated);
  assert.equal(await page.evaluate(()=>CorevoAreaData.mode),'mock');
  await page.locator('#setupButton').click();await page.locator('#modal .m-item').filter({hasText:'3. Område'}).click();await page.keyboard.press('Escape');await shot('home-launcher');
  assert.deepEqual(errors,[]);assert.deepEqual([...hosts],[],'Neutral Home must not contact any external provider or owner service');
  // TESTDATA: opt into a fictional stop only after the neutral no-network assertion.
  // The route above supplies an empty successful response; no provider request leaves the browser.
  fixtureConfig={...fixtureConfig,areaMode:'off',transit:{provider:'ostgotatrafiken',stops:[{id:'stop-test',name:'TESTDATA Example stop',areaId:101}]}};
  await page.reload();await page.waitForFunction(()=>document.querySelector('#homeDeparturesBoard').textContent.includes('Inga kommande avgångar'));
  assert.equal(await page.locator('#kvarteretStage').isVisible(),false);assert.equal(await page.locator('.home-departures').isVisible(),true);
  const transitOverview=await page.locator('#homeOverview').boundingBox(),transitCard=await page.locator('.home-departures').boundingBox();
  assert.ok(Math.abs(transitCard.x-transitOverview.x)<1,'Without a map, transit starts in the sole overview column');
  assert.ok(Math.abs(transitCard.width-transitOverview.width)<1,'Without a map, transit fills the overview instead of creating an empty implicit column');
  assert.equal(fixtureTransitRequests.length,1);assert.deepEqual(errors,[]);assert.deepEqual([...hosts],[]);await shot('transit-without-map');
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({testData:true,physicalTV:false,card,initial,expanded,idleExtraDraws:idle,externalHosts:[...hosts],fictionalMap:true,transitWithoutMap:{overview:transitOverview,card:transitCard,mockedRequests:fixtureTransitRequests.length},errors},null,2));
 }finally{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('Home controls fit both TV viewports and migrate saved appearance and Ambient choices', {timeout:120000}, async t => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.COREVO_CHROMIUM_PATH || chromium.executablePath(), args:['--no-sandbox']});
  t.after(() => browser.close());
  t.diagnostic(`Chromium ${browser.version()}`);
  const origin = 'http://home.test';
  const apps = Array.from({length:12}, (_, i) => ({id:`FixtureApp.app${i}`, name:`TESTDATA App ${i}`, show:true, icon:''}));
  const version = 'TESTDATA_VERSION_'.repeat(12);
  const catalog = {status:'fresh', device:{verified:true}, jobs:[], apps:[{
    file:'fixture.wgt', name:'TESTDATA Catalog app', description:'Synthetic catalog fixture', flags:[],
    installed:true, update:'available', compatibility:'verified', installedVersion:version, version:`${version}2`
  }]};
  const near = (actual, expected, label) => assert.ok(Math.abs(actual-expected) <= 0.1, `${label}: ${actual} vs ${expected}`);
  const style = (locator, property, pseudo) => locator.evaluate((node, [prop, part]) => getComputedStyle(node, part).getPropertyValue(prop), [property, pseudo]);
  const pixels = async (locator, property) => parseFloat(await style(locator, property));
  const assertOffsets = async (locator, pseudo) => {
    for (const side of ['top','right','bottom','left']) assert.equal(await style(locator, side, pseudo), '0px');
  };

  for (const [width, height] of [[1280,720],[1920,1080]]) {
    for (const theme of ['dark','light']) {
      for (const textScale of ['normal','large']) {
        await t.test(`${width}×${height}, ${theme}, ${textScale}`, async () => {
          const context = await browser.newContext({viewport:{width,height}, reducedMotion:'reduce', serviceWorkers:'block'});
          const external = [];
          try {
            // Serve production scripts and assets with test data on a local, intercepted origin.
            await context.route('**/*', async route => {
              const url = new URL(route.request().url());
              if (url.origin !== origin) { external.push(url.hostname); return route.abort(); }
              if (url.pathname === '/garage-config.js') return route.fulfill({contentType:'text/javascript', body:'window.GARAGE_CONFIG={areaMode:"off"};'});
              if (url.pathname === '/preview-apps.js') return route.fulfill({contentType:'text/javascript', body:`window.PREVIEW_APPS=${JSON.stringify(apps)};`});
              if (url.pathname === '/api/v1/community') return route.fulfill({json:catalog});
              const file = path.resolve(__dirname, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
              if (!file.startsWith(__dirname + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({status:404});
              // Check how the fallback lays out when the engine ignores overflow-wrap:anywhere.
              if (url.pathname === '/style.css' && textScale === 'normal') {
                const body = fs.readFileSync(file, 'utf8').replace(/overflow-wrap:\s*anywhere\s*;/g, '');
                return route.fulfill({contentType:'text/css', body});
              }
              return route.fulfill({path:file});
            });
            const information = theme === 'dark';
            await context.addInitScript(({theme,textScale,information,locked}) => {
              localStorage.setItem('gh.corevo.ui', JSON.stringify({theme,textScale,accent:information?'blue':'amber',density:'compact'}));
              localStorage.setItem('gh.corevo.ambient', JSON.stringify({mode:information?'clock':'color', clockStyle:'digital', dim:40, mark:false}));
              localStorage.setItem('gh.pin', JSON.stringify('fixture-pin'));
              localStorage.setItem('gh.locked', JSON.stringify([locked]));
            }, {theme,textScale,information,locked:apps[0].id});
            const page = await context.newPage();
            page.setDefaultTimeout(5000);
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            const menu = (name, parent='#modal') => page.locator(parent).getByRole('button', {name, exact:true});
            const openSearchView = async (query, result) => {
              await page.locator('#searchButton').click();
              await page.locator('#homeSearch').fill(query);
              await menu(result).click();
            };
            await page.goto(origin);
            await page.evaluate(() => document.fonts.ready);
            const documentRoot = page.locator('html');
            assert.equal(await documentRoot.getAttribute('data-preset'), information?'ocean':'amber');
            assert.equal(await documentRoot.getAttribute('data-accent'), null);
            assert.equal(await documentRoot.getAttribute('data-text-scale'), textScale);
            assert.equal(await documentRoot.getAttribute('data-density'), 'compact');
            assert.equal(await documentRoot.evaluate(node => node.classList.contains('theme-light')), theme === 'light');

            await page.locator('[data-tab="apps"]').click();
            const tools = page.locator('#appTools');
            const [filters, actions] = await tools.locator(':scope > div').all();
            const [filterBox, actionBox, toolbarBox, headingBox] = await Promise.all([
              filters.boundingBox(), actions.boundingBox(), tools.boundingBox(), page.locator('#apps .page-title').boundingBox()
            ]);
            assert.ok(actionBox.x - (filterBox.x + filterBox.width) >= 20);
            assert.ok(Math.abs(filterBox.y + filterBox.height/2 - actionBox.y - actionBox.height/2) <= 0.1);
            near(filterBox.y - headingBox.y - headingBox.height, 18, 'Toolbar first row');
            near(toolbarBox.y + toolbarBox.height - filterBox.y - filterBox.height, 19, 'Toolbar bottom border');
            assert.ok(await tools.evaluate(node => node.scrollWidth <= node.clientWidth));
            for (const group of [filters,actions]) {
              const boxes = await Promise.all((await group.getByRole('button').all()).map(button => button.boundingBox()));
              for (let i=1; i<boxes.length; i++) near(boxes[i].x-boxes[i-1].x-boxes[i-1].width, 7, 'Toolbar button gap');
            }
            await assertOffsets(page.locator('#appFeatureArt'), '::after');

            await page.locator('#appUpdates').click();
            await page.locator('#modal .m-item').filter({hasText:'TESTDATA Catalog app'}).click();
            const versions = page.locator('.catalog-versions > div');
            assert.equal(await versions.count(), 2);
            for (const column of await versions.all()) {
              assert.equal(await style(column.locator('dd'), 'overflow-wrap'), textScale === 'normal' ? 'break-word' : 'anywhere');
              assert.ok(await column.evaluate(node => node.scrollWidth <= node.clientWidth && node.querySelector('dd').textContent.startsWith('TESTDATA_VERSION_')));
            }
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            await page.locator('[data-tab="home"]').click();

            await openSearchView('Snabbinställningar','Snabbinställningar Vy');
            await menu('Bild','#quickGroups').click();
            const valueRow = page.locator('#quickRows .quick-setting').filter({has:page.locator('.quick-value')}).first();
            await valueRow.evaluate(node => {
              node.firstElementChild.firstChild.textContent = 'TESTDATA Långt namn för högupplöst ljust bildläge och panelreglering';
              node.lastElementChild.textContent = 'TESTDATA 1 234 567 kWh';
            });
            const labelBox = await valueRow.locator(':scope > span').boundingBox();
            const valueBox = await valueRow.locator(':scope > .quick-value').boundingBox();
            assert.ok(valueBox.x - labelBox.x - labelBox.width >= 11.9);
            assert.ok(valueBox.x + valueBox.width <= (await valueRow.boundingBox()).x + (await valueRow.boundingBox()).width);
            await page.keyboard.press('Escape');
            await menu('Tillbaka').click();

            await openSearchView('Utseende','Utseende Inställning');
            const save = await menu('Spara','.appearance-actions').boundingBox();
            const cancel = await menu('Avbryt','.appearance-actions').boundingBox();
            near(cancel.x - save.x - save.width, 12, 'Appearance action gap');
            await menu('Motivgalleri').click();
            const previewClock = page.locator('.motif-clock');
            near(await pixels(previewClock.locator('b'), 'font-size'), Math.min(78,width*.04), 'Motif clock size');
            near(await pixels(previewClock.locator('span'), 'font-size'), Math.min(25,width*.014), 'Motif date size');
            near(await pixels(page.locator('#motifName'), 'font-size'), Math.min(56,width*.03), 'Motif caption size');
            assert.equal(await style(page.locator('.motif-caption'), 'color'), 'rgb(250, 250, 250)');
            await assertOffsets(page.locator('.motif-light'));
            await page.locator('#motifClock').click();
            await page.locator('#motifClock').click();
            near((await previewClock.locator('.am-dial').boundingBox()).width, Math.min(134,width*.07), 'Motif dial width');
            await menu('Förhandsvisa').click();
            const ambient = page.locator('#ambient-mode');
            await ambient.waitFor({state:'visible'});
            const ambientClock = ambient.locator('.am-clock');
            near((await ambientClock.locator('.am-dial').boundingBox()).width, Math.min(215,width*.11), 'Ambient dial width');
            near(await pixels(ambientClock, 'bottom'), Math.max(68,height*.09), 'Ambient corner offset');
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            await menu('Avbryt').click();
            await menu('Tillbaka').click();

            await openSearchView('Ambient','Ambient Inställning');
            await menu('Förhandsvisa').click();
            await ambient.waitFor({state:'visible'});
            assert.equal(await ambient.getAttribute('data-mode'), information?'information':'still');
            assert.equal(await ambient.getAttribute('data-solid'), information?'false':'true');
            assert.equal(await ambient.getAttribute('data-clock-position'), 'corner');
            assert.equal(await ambient.locator('.am-mark').isVisible(), false);
            near(await pixels(ambientClock, 'bottom'), information?height*.46:Math.max(68,height*.09), 'Migrated Ambient offset');
            near(await pixels(ambientClock.locator('b'), 'font-size'), width*.08, 'Ambient clock size');
            near(await pixels(ambientClock.locator('span'), 'font-size'), Math.max(24,width*.017), 'Ambient date size');
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            const search = page.locator('#homeSearch');
            await search.fill('');
            const results = page.locator('#searchResults');
            const maxHeight = Math.min(510,height*.48);
            near(await pixels(results,'max-height'), maxHeight, 'Search results limit');
            near((await results.boundingBox()).height, maxHeight, 'Many search results');
            await search.fill('TESTDATA App 11');
            assert.equal(await results.getByRole('button').count(),1);
            assert.ok((await results.boundingBox()).height < maxHeight);
            await menu('Tillbaka').click();

            await page.locator('#appsRow').getByRole('button', {name:apps[0].name,exact:true}).click();
            await page.keyboard.type('1111');
            const confirm = menu('Bekräfta PIN');
            assert.equal(await confirm.getAttribute('aria-disabled'),'false');
            assert.equal(await confirm.evaluate(node => node === document.activeElement),true);
            const pinKey = await confirm.boundingBox();
            near(pinKey.height, Math.min(88,height*.08), 'PIN key height');
            assert.ok(pinKey.y>=0 && pinKey.y+pinKey.height<=height, 'PIN confirmation is inside the viewport');
            assert.deepEqual(errors,[]);
            assert.deepEqual(external,[]);
          } finally {
            await context.close();
          }
        });
      }
    }
  }
});
