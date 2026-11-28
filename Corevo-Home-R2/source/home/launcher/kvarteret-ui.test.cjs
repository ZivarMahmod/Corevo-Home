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
