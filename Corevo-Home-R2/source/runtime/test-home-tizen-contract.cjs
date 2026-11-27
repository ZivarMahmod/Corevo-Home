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
const tubeId='xvvl3S1TT1.TizenTubeStandalone', zinaId='1234567890.ZinaTV';
let runtimeOnline = true, running = true, resourceHits = [], commands = [], cardOrder = [demoId,zinaId,tubeId];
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
      if (command.action === 'close') running = false;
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
    return res.end("window.GARAGE_CONFIG={tvIp:'127.0.0.1',previewRuntime:true};");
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
    await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.pathname.includes('/launcher/')){
      localStorage.setItem('gh.order',JSON.stringify(['${tubeId}','${demoId}']));
      localStorage.setItem('gh.locked',JSON.stringify(['xvvl3S1bvH.TizenBrewStandalone']));
      localStorage.setItem('gh.pin',JSON.stringify('p0'));
      window.__launches=[];
      window.tizen={application:{
        getAppsInfo(ok){ok([
          {id:'${demoId}',name:'Netflix',show:true},
          {id:'${tubeId}',name:'TizenTube',show:true},
          {id:'${zinaId}',name:'ZinaTV',show:true},
          {id:'xvvl3S1bvH.TizenBrewStandalone',name:'TizenBrew',show:true},
          {id:'9Ur5IzDKqV.TizenYouTube',name:'YouTube',show:true},
          {id:'COREVOLIVE.Live',name:'Corevo Live',show:true}
        ]);},
        launch(appId,ok){window.__launches.push(appId);if(ok)ok();},
        getCurrentApplication(){return {appInfo:{id:'GarageHome.launcher'}};}
      }};
    }`});
    await go('/launcher/index.html');
    await delay(400);
    const getVisible = () => js("Array.from(document.querySelectorAll('#appsRow .tile')).map(e=>e.dataset.launch)");
    assert.deepEqual(await getVisible(),[demoId,zinaId,tubeId]);
    assert.equal(await js("document.querySelector('#salesCard').hidden"),false);
    await click('#salesCard');
    assert.equal(await js("window.__launches.includes('COREVOLIVE.Live')"),true);
    assert.equal(commands[0].action,'layout');
    assert.deepEqual(commands[0].visible.map(app=>app.id),[demoId,zinaId,tubeId]);
    assert.deepEqual(commands[0].locked,[tubeId]);
    assert.equal(Object.hasOwn(commands[0],'pin'),false);
    await click('.tile[data-launch="'+tubeId+'"]');
    await delay(250);
    assert.equal(commands.some(cmd=>cmd.action==='inputGuard' && cmd.active===true),true);
    assert.match(await js("document.querySelector('#modal h3').textContent"),/PIN/);
    await key('Escape',27);
    await delay(200);
    assert.equal(commands.some(cmd=>cmd.action==='inputGuard' && cmd.active===false),true);
    await click('.tile[data-launch="'+zinaId+'"]');
    assert.equal(await js("window.__launches.includes('"+zinaId+"')"),true);
    cardOrder=[zinaId,tubeId,demoId];
    await delay(5600);
    assert.deepEqual(await getVisible(),[zinaId,tubeId,demoId]);
    assert.equal(await js("document.querySelector('.focused').dataset.launch"),zinaId);
    assert.deepEqual(errors,[]);
    ws.close();
    console.log(JSON.stringify({passed:true,browser:'Chrome headless',mode:'local UI with injected runtime responses',commands:commands.map(c=>c.action),resourceReads:resourceHits.length,verified:['canonical mobile order adoption and focus retention','R1 lock follows the TizenTube alias','legacy YouTube/TizenBrew not duplicated','input guard release and PIN never transmitted','ZinaTV launch uses existing app ID','independent Corevo Live excluded']},null,2));
  } finally {
    proc.kill();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; }).finally(()=>{staticServer.close();runtime.close();});
