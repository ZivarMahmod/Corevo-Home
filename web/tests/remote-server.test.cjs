'use strict';
// Real HTML/JS -> HTTP -> create_app -> SQLite -> explicit fake TV adapter.
// Only browser platform APIs absent in jsdom are shimmed. No API payloads are mocked.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const readline=require('node:readline');
const {once}=require('node:events');
const {JSDOM,CookieJar,VirtualConsole}=require('jsdom');

const project=path.resolve(__dirname,'../..');
const bootstrap='R5_dom_integration_bootstrap_only_NOT_PRODUCTION';
const password='synthetic-local fixture password only';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async(fn,message,timeout=10000)=>{
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await fn())return;await pause(10);}
  assert.fail('Timed out: '+message);
};

async function fixture(t){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'corevo-web-server-'));
  let processHandle=null,origin='',stderr='';
  const events=[];
  const stop=async()=>{
    const running=processHandle;processHandle=null;
    if(!running||running.exitCode!==null)return;
    const ended=once(running,'exit');running.kill('SIGTERM');
    let timer;
    try{await Promise.race([ended,new Promise((_,reject)=>{timer=setTimeout(()=>{running.kill('SIGKILL');reject(Error('Fixture shutdown timed out'));},5000);})]);}
    finally{clearTimeout(timer);}
  };
  t.after(async()=>{await stop();await fs.rm(directory,{recursive:true,force:true});});
  const start=async(port=0)=>{
    stderr='';
    const child=spawn(process.env.COREVO_TEST_PYTHON||'python3',[
      path.join(__dirname,'server-fixture.py'),'--data-dir',path.join(directory,'data'),'--port',String(port)
    ],{cwd:project,stdio:['ignore','pipe','pipe']});
    processHandle=child;
    child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
    const lines=readline.createInterface({input:child.stdout});
    const ready=new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('exit',code=>reject(Error('Local fixture exited before ready ('+code+'): '+stderr)));
      lines.on('line',line=>{
        const value=JSON.parse(line);events.push(value);
        if(value.event==='ready'){origin=value.origin;resolve();}
      });
    });
    let timer;
    try{await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Local fixture did not become ready: '+stderr)),10000);})]);}
    finally{clearTimeout(timer);}
  };
  await start();
  return {get origin(){return origin;},events,stop,start,directory};
}

async function browser(backend,jar=new CookieJar()){
  const origin=backend.origin;
  const [html,script]=await Promise.all([
    fetch(origin+'/').then(response=>{assert.equal(response.status,200);return response.text();}),
    fetch(origin+'/app.js').then(response=>{assert.equal(response.status,200);return response.text();})
  ]);
  const errors=[],requests=[],pending=new Set();let closed=false,pauseCount=0;
  const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',error=>errors.push(error.message));
  const dom=new JSDOM(html,{url:origin+'/',runScripts:'outside-only',pretendToBeVisual:true,cookieJar:jar,virtualConsole});
  const w=dom.window;
  w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
  w.HTMLMediaElement.prototype.pause=function(){pauseCount++;};
  w.HTMLMediaElement.prototype.load=function(){};
  w.HTMLMediaElement.prototype.canPlayType=()=>'';
  w.HTMLElement.prototype.setPointerCapture=function(){};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(value){this.open=false;if(value!==undefined)this.returnValue=value;this.dispatchEvent(new w.Event('close'));};
  w.fetch=(input,options={})=>{
    const perform=async()=>{
      if(closed)throw Error('Browser has closed');
      const url=new URL(input,origin);
      assert.equal(url.origin,origin,'fixture browser must never leave loopback origin');
      const method=options.method||'GET';
      const headers=new Headers(options.headers);
      const cookie=jar.getCookieStringSync(url.href);
      if(cookie)headers.set('Cookie',cookie);
      if(!['GET','HEAD'].includes(method))headers.set('Origin',origin);
      // Bridge only transport semantics normally supplied by a browser.
      const controller=new AbortController();
      const abort=()=>controller.abort();
      if(options.signal?.aborted)abort();
      options.signal?.addEventListener('abort',abort,{once:true});
      let response;
      try{response=await fetch(url,{...options,headers,signal:controller.signal});}
      catch(error){errors.push('HTTP transport: '+error.message);throw error;}
      finally{options.signal?.removeEventListener('abort',abort);}
      for(const value of response.headers.getSetCookie())jar.setCookieSync(value,url.href);
      requests.push({path:url.pathname,method,status:response.status});
      return response;
    };
    const request=perform();pending.add(request);request.then(()=>pending.delete(request),()=>pending.delete(request));return request;
  };
  w.eval(script);
  return {w,jar,errors,requests,$:id=>w.document.getElementById(id),pauseCount:()=>pauseCount,
    submit:id=>w.document.getElementById(id).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})),
    close:async()=>{closed=true;dom.window.close();await Promise.allSettled([...pending]);}};
}

async function setupThroughUi(a){
  await until(()=>{
    if(a.$('auth-error').textContent)assert.fail('Bootstrap: '+a.$('auth-error').textContent+'; '+a.errors.join('; '));
    return !a.$('auth').hidden&&!a.$('bootstrap-field').hidden;
  },'real bootstrap form');
  const form=a.$('auth-form').elements;
  form.bootstrapToken.value=bootstrap;form.displayName.value='Local Owner';form.username.value='localowner';form.password.value=password;
  a.submit('auth-form');
  await until(()=>!a.$('application').hidden&&a.$('catalog').children.length===3,'real bootstrap and initialized session');
  assert.equal(a.$('account-name').textContent,'Local Owner');
  assert.equal(a.$('auth-error').textContent,'');
  assert.equal(form.password.value,'');assert.equal(form.bootstrapToken.value,'');
  assert.equal(a.requests.find(item=>item.path==='/api/v1/auth/setup').status,200);
}

test('real server: UI bootstrap creates cookie session; direct commands reach the adapter',async t=>{
  const backend=await fixture(t);const a=await browser(backend);t.after(a.close);
  await setupThroughUi(a);
  const cookie=a.jar.getCookiesSync(backend.origin).find(item=>item.key==='corevo_session');
  assert.ok(cookie?.httpOnly,'server session is HttpOnly');assert.equal(cookie.sameSite,'strict');
  assert.equal(a.w.document.cookie,'','HttpOnly session cannot be read by page JavaScript');
  assert.equal(a.$('player').hidden,true);assert.match(a.$('stream-description').textContent,/Ingen bildkälla/);
  await until(()=>!a.w.document.querySelector('[data-key=up]').disabled,'control available through real backend');
  a.w.document.querySelector('[data-key=up]').click();
  await until(()=>backend.events.some(item=>item.event==='command'&&item.key==='up'),'adapter received key');
  await until(()=>!a.w.document.querySelector('[data-launch="Fixture.Video"]').disabled,'command receipt reconciled');
  a.w.document.querySelector('[data-launch="Fixture.Video"]').click();
  await until(()=>a.$('foreground').textContent==='Fixture Video','adapter foreground effect reflected in UI');
  assert.deepEqual(backend.events.filter(item=>item.event==='command').map(item=>item.action),['key','launch']);
  assert.ok(a.requests.some(item=>item.path==='/api/v1/tv/command'&&item.status===202),'submitted key has a real202 receipt');
  assert.ok(a.requests.some(item=>item.path==='/api/v1/tv/command'&&item.status===200),'verified launch has a real200 receipt');
  assert.equal(a.requests.some(item=>item.path==='/api/v1/tv/lease'),false);
  assert.equal(a.requests.some(item=>item.status>=400),false);assert.deepEqual(a.errors,[]);
});

test('real server: personal favorite persists through DOM reload and a Python/SQLite restart',async t=>{
  const backend=await fixture(t);let a=await browser(backend);t.after(()=>a.close());
  await setupThroughUi(a);
  a.w.document.querySelector('[data-favorite="Fixture.Music"]').click();
  await until(()=>a.requests.some(item=>item.path==='/api/v1/profile'&&item.method==='PUT'&&item.status===200),'profile persisted by API');
  await until(()=>a.w.document.querySelector('[data-favorite="Fixture.Music"]').getAttribute('aria-pressed')==='true','saved favorite rendered');
  const jar=a.jar,port=Number(new URL(backend.origin).port);await a.close();await backend.stop();await backend.start(port);
  a=await browser(backend,jar);
  await until(()=>a.$('catalog').children.length===3,'persisted session restored after server restart');
  a.w.document.querySelector('[data-tab=personal]').click();
  await until(()=>a.$('favorites').textContent.includes('Fixture Music'),'persisted profile rendered after restart');
  assert.equal(a.$('favorites').children.length,1);
  assert.equal(backend.events.filter(item=>item.event==='command').length,0,'personal profile writes never dispatch TV commands');
  assert.equal(a.$('auth').hidden,true);assert.deepEqual(a.errors,[]);
});

test('real server: UI logout clears controls, revokes the session cookie and stops media',async t=>{
  const backend=await fixture(t);const a=await browser(backend);t.after(a.close);
  await setupThroughUi(a);
  await until(()=>!a.w.document.querySelector('[data-key=up]').disabled,'control available');
  const oldCookie=a.jar.getCookieStringSync(backend.origin),pauses=a.pauseCount();
  a.$('logout').click();await until(()=>!a.$('auth').hidden,'logout completed');
  assert.equal(a.$('application').hidden,true);assert.ok(a.pauseCount()>pauses);
  assert.ok([...a.w.document.querySelectorAll('[data-key]')].every(button=>button.disabled));
  assert.equal(a.jar.getCookieStringSync(backend.origin),'');
  const rejected=await fetch(backend.origin+'/api/v1/tv/state',{headers:{Cookie:oldCookie}});
  assert.equal(rejected.status,401,'old session is revoked in actual SQLite, not only hidden in UI');
  const session=await fetch(backend.origin+'/api/v1/session').then(response=>response.json());
  assert.equal(session.authenticated,false);assert.equal(session.setupRequired,false);
  assert.equal(backend.events.filter(item=>item.event==='command').length,0);assert.deepEqual(a.errors,[]);
});
