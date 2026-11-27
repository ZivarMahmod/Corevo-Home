const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const http = require('node:http');
const root = process.argv[2];
const out = process.argv[3];
const chrome = process.env.COREVO_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'corevo-home-r2-chrome-'));
const delay = (ms = 120) => new Promise(resolve => setTimeout(resolve, ms));
const bytes = n => n * 1024 * 1024;
const demoId = 'org.tizen.netflix-app';
let runtimeOnline = true, running = true, resourceHits = [], commands = [], cardOrder = [];
const runtime = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.end();
  if (!runtimeOnline) { res.statusCode = 503; return res.end('{"error":"offline"}'); }
  if (req.url.startsWith('/corevo/api/resources')) {
    resourceHits.push(req.url);
    return res.end(JSON.stringify({status:'fresh',source:'fixture',sampleAt:Date.now(),intervalMs:2000,
      memory:{totalBytes:bytes(2048),usedBytes:bytes(1024),availableBytes:bytes(1024),definition:'Total - Available',swapFreeBytes:0,swapTotalBytes:0},
      cpu:{percent:18,cores:4},storage:{mount:'/opt',usedBytes:bytes(512),availableBytes:bytes(256)},temperatures:[], uptimeSeconds:4350,
      processes:[{name:'fixture process',appId:demoId,pid:654,cpuPercent:3,rssBytes:bytes(192)}]}));
  }
  if (req.url === '/corevo/api/running') return res.end(JSON.stringify({revision:'r2',apps:[{id:demoId,name:'Netflix',
    state:running ? 'background-grace' : 'stopped', rssKb:196608, media:'inactive', remainingMs:100000,canClose:running,canAuto:true,mode:'auto',seconds:120}]}));
  if (req.url === '/corevo/api/state') return res.end(JSON.stringify({model:'Q75A fixture',revision:'q2',foreground:'GarageHome.launcher', order:cardOrder,features:{}, privacy:{enabled:false}}));
  if (req.url === '/corevo/api/command') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const command = JSON.parse(body);
      commands.push(command);
      if (command.action === 'close') {
        running = false;
        return res.end(JSON.stringify({results: [{appId: demoId, status: 'stopped'}]}));
      }
      if (command.action === 'layout') cardOrder = command.order;
      if (command.action === 'pair') return res.end(JSON.stringify({code:'123456',expiresAt:Date.now()+120000}));
      res.end('{"ok":true}');
    });
    return;
  }
  if (req.url === '/corevo/api/devices') return res.end('{"devices":[{"id":"d-1","label":"Test phone"}]}');
  res.end('{"ok":true}');
});
const staticServer = http.createServer((req, res) => {
  const filename = req.url === '/' ? '/launcher/index.html' : req.url === '/launcher/garage-config.js' ? '' : req.url.split('?')[0];
  if (!filename) {
    res.setHeader('Content-Type','application/javascript');
    return res.end("window.GARAGE_CONFIG={tvIp:'127.0.0.1',previewRuntime:true,place:{city:'Example city',lat:60,lon:10}};");
  }
  if (req.url === '/icon-preview') {
    res.setHeader('Content-Type','text/html');
    return res.end('<!doctype html><style>html,body{margin:0}body{width:256px;height:256px;display:grid;place-items:center;background:#e8f4de}img{width:240px;height:240px}</style><img src="/launcher/corevo-symbol.svg">');
  }
  const file = path.join(root, filename);
  if (!fs.existsSync(file)) { res.statusCode=404; return res.end('not found'); }
  const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.txt':'text/plain'};
  res.setHeader('Content-Type', (mime[path.extname(file)] || 'text/plain')+';charset=utf-8');
  res.end(fs.readFileSync(file));
});
const listen = (server, port) => new Promise((resolve, reject) => {
  server.on('error', reject);
  server.listen(port, '127.0.0.1', () => resolve(server.address().port));
});
(async () => {
  const port = await listen(staticServer, 0);
  await listen(runtime, 8099);
  const proc = spawn(chrome, ['--headless=new','--disable-gpu','--disable-extensions','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'], {windowsHide:true,stdio:'ignore'});
  try {
    const active = path.join(profile, 'DevToolsActivePort');
    for (let i=0; i<60 && !fs.existsSync(active); i++) await delay(100);
    const cdpPort = Number(fs.readFileSync(active,'utf8').split(/\r?\n/)[0]);
    const tabs = await fetch('http://127.0.0.1:'+cdpPort+'/json/list').then(r=>r.json());
    const ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
    await new Promise(resolve=>ws.addEventListener('open',resolve,{once:true}));
    const jobs = new Map(), errors = [];
    let id = 0;
    ws.addEventListener('message',event=>{
      const msg=JSON.parse(event.data);
      if(msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception.description);
      if(msg.id && jobs.has(msg.id)) {
        const task=jobs.get(msg.id);
        jobs.delete(msg.id);
        if(msg.error) task.reject(new Error(msg.error.message)); else task.resolve(msg.result);
      }
    });
    const cdp = (method, params={}) => new Promise((resolve,reject)=>{
      const request=++id; jobs.set(request,{resolve,reject});ws.send(JSON.stringify({id:request,method,params}));
    });
    const js = async expression => {
      const reply=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception.description);
      return reply.result.value;
    };
    const go = async pathname => {
      await cdp('Page.navigate',{url:'http://127.0.0.1:'+port+pathname});
      for(let i=0;i<60;i++){
        await delay(80);
        const loaded=await js("document.readyState==='complete' && location.pathname===" + JSON.stringify(pathname)).catch(()=>false);
        if(loaded) return;
      }
      throw new Error('navigation timeout');
    };
    const click = async selector => js("document.querySelector("+JSON.stringify(selector)+").click()");
    const modal = async label => js("Array.from(document.querySelectorAll('#modal .m-item')).find(e=>e.textContent.trim().includes("+JSON.stringify(label)+")).click()");
    const key = async (k, eventCode) => {
      for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key:k,code:k,windowsVirtualKeyCode:eventCode,nativeVirtualKeyCode:eventCode});
    };
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
    await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`if (location.pathname.includes('/launcher/')) {
      localStorage.setItem('gh.order', JSON.stringify(['org.tizen.netflix-app']));
      localStorage.setItem('gh.locked', JSON.stringify(['org.tizen.netflix-app']));
      const realFetch = window.fetch.bind(window);
      window.fetch = (url, options) => new URL(url, location.href).hostname === 'api.open-meteo.com'
        ? Promise.resolve(new Response(JSON.stringify({current:{temperature_2m:0.4,weather_code:0,is_day:1},
          daily:{time:['2026-11-14'],weather_code:[0],temperature_2m_max:[2],temperature_2m_min:[-2]}})))
        : realFetch(url, options);
    }`});
    await go('/launcher/index.html');
    assert.equal(await js('document.title'),'Corevo Home');
    assert.equal(await js('document.fonts.check("400 20px Outfit")'),true);
    assert.equal(await js("document.querySelector('#appsRow .tile').dataset.launch"),demoId);
    assert.equal(await js("document.querySelector('#appsRow .tile').classList.contains('locked')"),true);
    assert.equal(await js("document.querySelector('#salesCard').hidden"),false);
    assert.equal(await js("document.querySelector('#wxCity').textContent"),'Example city');
    assert.equal(await js("document.querySelector('#settingsButton').textContent.trim()"),'Corevo-inställningar');
    assert.equal(await js("document.querySelector('#switcherButton').textContent.trim()"),'Öppna appar');
    assert.equal(await js(`document.querySelector('.clock').getBoundingClientRect().right <= 1825 &&
      document.querySelector('#weather').getBoundingClientRect().right <= document.querySelector('#topbar .chip').getBoundingClientRect().left`),true);
    assert.equal(await js(`document.querySelector('[data-launch="org.tizen.menu"] .name').textContent`),'Samsung-inställningar');
    await key('ArrowUp',38);
    await key('ArrowLeft',37);
    assert.notEqual(await js("document.querySelector('#heroTitle').textContent"),'Netflix');
    await key('ArrowRight',39);
    assert.equal(await js("document.querySelector('.focused').id"),'salesCard');
    await key('ArrowDown',40);
    await cdp('Page.captureScreenshot',{format:'png'}).then(result=>fs.writeFileSync(path.join(out,'home.png'),Buffer.from(result.data,'base64')));
    await key('ArrowDown',40);
    assert.equal(await js("document.querySelector('.focused').dataset.launch"),'sources');
    await key('Enter',13);
    assert.match(await js("document.querySelector('#modal').textContent"),/HDMI 1/);
    await key('Escape',27);
    await click('#searchButton');
    await js("const input=document.querySelector('#homeSearch');input.value='hdmi 2';input.dispatchEvent(new Event('input'));");
    assert.equal(await js("document.querySelectorAll('#searchResults .m-item').length"),3);
    await key('Enter',13);
    await key('ArrowDown',40);
    await key('Enter',13);
    assert.match(await js("document.querySelector('#toast').textContent"),/HDMI 2/);
    await click('#settingsButton');
    await modal('Utseende');
    await modal('Ljust tema');
    assert.equal(await js("getComputedStyle(document.documentElement).backgroundColor"),'rgb(246, 247, 243)');
    await modal('Mörkt tema');
    assert.equal(await js("getComputedStyle(document.documentElement).backgroundColor"),'rgb(13, 24, 20)');
    await modal('Rörelse: standard');
    assert.equal(await js("document.body.classList.contains('reduce-motion')"),true);
    await modal('Tillbaka');
    await modal('Om och licenser');
    await modal('Garage Home-licens');
    await delay();
    assert.match(await js("document.querySelector('#licenseBody').textContent"),/Required Notice/);
    await key('Escape',27);
    await modal('Tillbaka');
    await modal('Skärmsläckare');
    await modal('Visning:');
    await modal('Visning:');
    await modal('Visa datum:');
    await modal('Förhandsvisa');
    assert.equal(await js("document.querySelector('#ambient-mode').dataset.mode"),'color');
    assert.equal(await js("document.querySelector('#ambient-mode').classList.contains('show')"),true);
    await key('Enter',13);
    assert.equal(await js("document.querySelector('#ambient-mode').classList.contains('show')"),false);
    assert.match(await js("document.querySelector('#modal h3').textContent"),/Ambient/);
    await key('Escape',27);
    await key('Escape',27);
    await click('#resourcesButton');
    await delay();
    assert.match(await js("document.querySelector('#resourceData').textContent"),/CPU totalt18 %/);
    await modal('Visa processer');
    await delay();
    assert.match(await js("document.querySelector('#resourceData').textContent"),/fixture process/);
    await cdp('Page.captureScreenshot',{format:'png'}).then(result=>fs.writeFileSync(path.join(out,'resources.png'),Buffer.from(result.data,'base64')));
    await key('Escape',27);
    await key('Escape',27);
    const reads = resourceHits.length;
    await delay(2200);
    assert.equal(resourceHits.length,reads,'resource polling persists after closing');
    await click('#switcherButton');
    await delay();
    assert.match(await js("document.querySelector('#taskList').textContent"),/Netflix/);
    await key('Enter',13);
    await key('ArrowRight',39);
    assert.match(await js("document.querySelector('#modal .focused').textContent"),/Stäng markerade \(1\)/);
    await key('Enter',13);
    await delay(300);
    assert.match(await js("document.querySelector('#taskNote').textContent"),/Stängda 1 av 1/);
    assert.equal(commands.find(command=>command.action==='close').revision,'r2');
    await key('Escape',27);
    await click('#settingsButton');
    await modal('Fler Corevo-inställningar');
    await modal('Telefonfjärr');
    await modal('Visa anslutningskod');
    await delay(250);
    assert.equal(await js("document.querySelector('#modal .pair-code').textContent"),'123456');
    assert.match(await js("document.querySelector('#modal').textContent"),/8099\/corevo/);
    await key('Escape',27);
    await modal('Parade telefoner');
    await delay();
    await modal('Test phone');
    await modal('Återkalla');
    await delay();
    assert.equal(commands.find(command=>command.action==='revoke').deviceId,'d-1');
    await key('Escape',27);
    await key('Escape',27);
    runtimeOnline=false;
    await click('#resourcesButton');
    await delay();
    assert.match(await js("document.querySelector('#resourceNote').textContent"),/otillgänglig/);
    await key('Escape',27);
    assert.equal(await js("document.querySelector('#appsRow .tile').dataset.launch"),demoId);
    assert.deepEqual(errors,[]);
    await cdp('Emulation.setDeviceMetricsOverride',{width:256,height:256,deviceScaleFactor:1,mobile:false});
    await go('/icon-preview');
    await js("document.querySelector('img').decode()");
    await cdp('Page.captureScreenshot',{format:'png'}).then(result=>fs.writeFileSync(path.join(out,'app-icon.png'),Buffer.from(result.data,'base64')));
    ws.close();
    console.log(JSON.stringify({passed:true,browser:'Chrome headless',mode:'local UI with injected runtime responses',commands:commands.map(c=>c.action),resourceReads:resourceHits.length,verified:['stored order and PIN markers','D-pad/OK/back','source search','weather and settings labels fit top bar','theme/reduced motion','licences','Ambient preview/wake','resource view and polling teardown','confirmed app close UI','phone QR and revoke','offline fallback']},null,2));
  } finally {
    proc.kill();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; }).finally(()=>{staticServer.close();runtime.close();});
