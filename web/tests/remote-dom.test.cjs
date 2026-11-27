'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');

const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const script=fs.readFileSync(path.join(root,'app.js'),'utf8');
const until=async (fn,message='condition',timeout=2500)=>{
  const end=Date.now()+timeout;
  while(Date.now()<end){if(fn())return;await new Promise(resolve=>setTimeout(resolve,5));}
  assert.fail('Timed out: '+message);
};

function app(options={}) {
  const dom=new JSDOM(html,{url:'https://remote.example/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  const calls=[],secrets=[];
  let authenticated=options.authenticated??true;
  let profile={revision:'0',preferences:{favorites:[],theme:'dark',sort:'manual',layout:'dashboard'}};
  let tokenCounter=0;
  let csrf='test-csrf';
  let pauseCount=0;
  let user={id:'user-1',username:'owner',displayName:'Owner',role:options.role||'owner'};
  const tv={connected:options.connected??true,model:'Test TV',foreground:'home',source:'Home',revision:'a'.repeat(64),
    apps:[{id:'home',name:'Corevo Home'},{id:'tube',name:'YouTube'},{id:'music',name:'Music & Radio'}],
    capabilities:{keys:['up','down','left','right','ok','back','home','vol-up','vol-down','mute','play','pause'],launch:true,pointer:false,text:false,stream:false},
    lease:{ownerId:null,ownerName:null,expiresAt:0,mine:false}};
  if(options.otherLease)tv.lease={ownerId:'other',ownerName:'Alex',expiresAt:Date.now()+100000,mine:false};
  const session=()=>({authenticated,user:authenticated?user:undefined,csrfToken:authenticated?csrf:undefined,
    setupRequired:options.setupRequired||false,environment:options.environment||'stable',version:'R5 test'});
  w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
  w.HTMLMediaElement.prototype.pause=function(){pauseCount++;};
  w.HTMLMediaElement.prototype.load=function(){};
  w.HTMLMediaElement.prototype.canPlayType=()=>'';
  w.HTMLElement.prototype.setPointerCapture=function(){};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(value){this.open=false;if(value!==undefined)this.returnValue=value;this.dispatchEvent(new w.Event('close'));};
  Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async value=>secrets.push(value)}});
  w.fetch=async (input,request={})=>{
    const route=new URL(input,w.location.origin).pathname.replace('/api/v1','');
    const method=request.method||'GET';
    const body=request.body?JSON.parse(request.body):null;
    calls.push({route,method,body,headers:request.headers});
    const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    if(options.intercept){const override=await options.intercept({route,method,body,calls,tv,reply});if(override)return override;}
    if(route==='/session')return reply(session());
    if(['/auth/login','/auth/setup','/auth/redeem'].includes(route)){
      authenticated=true;csrf='test-csrf';if(options.userAfterLogin)user=options.userAfterLogin;
      return reply(session());
    }
    if(route==='/auth/logout'){authenticated=false;return reply({});}
    if(!authenticated)return reply({error:{code:'authentication-required',message:'Logga in.'}},401);
    if(method!=='GET')assert.equal(request.headers['X-CSRF-Token'],csrf,'every authenticated mutation sends CSRF');
    if(route==='/profile'){
      if(method==='PUT'){
        assert.equal(body.baseRevision,profile.revision);
        profile={revision:String(Number(profile.revision)+1),preferences:body.preferences};
      }
      return reply(profile);
    }
    if(route==='/media/config')return reply(options.media||{available:false,kind:'hls',url:null,reason:'Ingen verklig bildkälla är konfigurerad.'});
    if(route==='/tv/state')return reply(tv);
    if(route==='/tv/lease'){
      tv.lease=body.action==='release'?{ownerId:null,ownerName:null,mine:false,expiresAt:0}:{ownerId:user.id,ownerName:user.displayName,mine:true,expiresAt:Date.now()+120000};
      return reply(tv.lease);
    }
    if(route==='/tv/command'){
      assert.equal(body.expectedRevision,tv.revision);
      assert.ok(body.idempotencyKey);
      tv.revision='b'.repeat(64);
      return reply({status:'verified',operationId:'test-op',state:tv});
    }
    if(route==='/users')return reply({users:[user,{id:'user-2',username:'alex',displayName:'Alex',role:'controller'}]});
    if(route==='/invites')return method==='GET'?reply({invites:[]}):reply({id:'invite-1',token:'invite-test-secret',role:body.role,displayName:body.displayName,expiresAt:Date.now()+86400000},201);
    if(route==='/tokens')return method==='GET'?reply({tokens:[]}):reply({id:'token-'+ ++tokenCounter,token:'test-token-secret',name:body.name,scopes:body.scopes,expiresAt:Date.now()+86400000},201);
    if(route.startsWith('/tokens/')||route.startsWith('/users/')||route.startsWith('/invites/'))return reply({});
    return reply({error:{code:'not-found',message:'Unexpected route '+route}},404);
  };
  w.eval(script);
  return {w,dom,calls,tv,secrets,$:id=>w.document.getElementById(id),profile:()=>profile,
    pauseCount:()=>pauseCount,close:async()=>{await new Promise(resolve=>setTimeout(resolve,10));w.close();},submit:id=>w.document.getElementById(id).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}))};
}

test('login uses the real form contract; absent video stays honest and the remote is ready',async t=>{
  const a=app({authenticated:false});t.after(a.close);
  await until(()=>!a.$('auth').hidden);
  const form=a.$('auth-form');form.elements.username.value='owner';form.elements.password.value='test-password-long';a.submit('auth-form');
  await until(()=>a.$('connection').textContent.includes('Ansluten'));
  assert.equal(a.$('player').hidden,true);
  assert.match(a.$('stream-description').textContent,/Ingen verklig bildkälla/);
  assert.equal(a.w.document.querySelector('[data-key=up]').disabled,false);
  assert.equal(a.$('pointer-option').hidden,true);
  assert.equal(a.calls.find(c=>c.route==='/auth/login').body.username,'owner');
  assert.equal(form.elements.password.value,'');
  assert.equal(a.w.document.querySelectorAll('.navigation button').length,3);
});

test('D-pad works directly; commands bind revision and idempotency; swipe is an actual key action',async t=>{
  const a=app();t.after(a.close);await until(()=>a.$('connection').textContent.includes('Ansluten'));
  await until(()=>!a.w.document.querySelector('[data-key=up]').disabled);
  assert.equal(a.$('lease-button'),null);
  a.w.document.querySelector('[data-key=up]').click();await until(()=>a.calls.some(c=>c.route==='/tv/command'));
  assert.equal(a.calls.find(c=>c.route==='/tv/command').body.key,'up');
  await until(()=>!a.w.document.querySelector('[data-key=up]').disabled);
  a.$('mode-touch').click();assert.equal(a.$('touchpad').hidden,false);assert.equal(a.$('dpad').hidden,true);
  for(const [type,x,y] of [['pointerdown',100,100],['pointerup',170,100]]){
    const event=new a.w.Event(type,{bubbles:true,cancelable:true});Object.assign(event,{pointerId:1,clientX:x,clientY:y});a.$('touchpad').dispatchEvent(event);
  }
  await until(()=>a.calls.filter(c=>c.route==='/tv/command').length===2);
  const commands=a.calls.filter(c=>c.route==='/tv/command');assert.equal(commands[1].body.key,'right');
  assert.notEqual(commands[0].body.idempotencyKey,commands[1].body.idempotencyKey);
});

test('personal favorites and sorting never send a physical command, and survive view changes',async t=>{
  const a=app();t.after(a.close);await until(()=>a.$('catalog').children.length===3);
  a.w.document.querySelector('[data-favorite=tube]').click();await until(()=>a.profile().preferences.favorites.includes('tube'));
  a.w.document.querySelector('[data-tab=personal]').click();await until(()=>a.$('favorites').children.length===1);
  a.w.document.querySelector('#personal-catalog [data-favorite=music]').click();await until(()=>a.$('favorites').children.length===2);
  a.w.document.querySelector('[data-move="-1"][data-id=music]').click();await until(()=>a.profile().preferences.favorites[0]==='music');
  await until(()=>!a.$('preferences-form').querySelector('button').disabled);
  a.$('preferences-form').elements.theme.value='light';a.submit('preferences-form');await until(()=>a.w.document.documentElement.dataset.theme==='light');
  assert.equal(a.calls.filter(c=>c.route==='/tv/command'||c.route==='/tv/lease').length,0);
});

test('a legacy control reservation does not block the web remote',async t=>{
  const a=app({otherLease:true});t.after(a.close);
  const up=a.w.document.querySelector('[data-key=up]');
  await until(()=>a.$('connection').textContent.includes('Ansluten'));
  await until(()=>!up.disabled);
  up.click();
  await until(()=>a.calls.some(c=>c.route==='/tv/command'));
  assert.equal(a.calls.some(c=>c.route==='/tv/lease'),false);
});

test('viewer and development clients cannot send physical control from the interface',async t=>{
  for(const options of [{role:'viewer'},{environment:'development'}]){
    const a=app(options);t.after(a.close);await until(()=>a.$('catalog').children.length===3);
    const home=a.w.document.querySelector('[data-key=home]');
    assert.equal(home.disabled,true);
    home.click();assert.equal(a.calls.filter(c=>c.route==='/tv/command').length,0);
    if(options.environment)assert.match(a.$('control-hint').textContent,/utveckling/i);
    else assert.equal(a.$('household').hidden,true);
  }
});

test('a revision conflict refreshes status without replaying the command',async t=>{
  const a=app({intercept:({route,reply})=>route==='/tv/command'?reply({error:{code:'revision-conflict',message:'Changed'}},409):null});t.after(a.close);
  await until(()=>a.$('catalog').children.length===3);await until(()=>!a.w.document.querySelector('[data-key=up]').disabled);
  a.w.document.querySelector('[data-key=up]').click();await until(()=>a.$('toast').textContent.includes('TV-läget'));
  await new Promise(resolve=>setTimeout(resolve,40));assert.equal(a.calls.filter(c=>c.route==='/tv/command').length,1);
});

test('outcome_unknown and rejected are not reported as success',async t=>{
  for(const result of ['outcome_unknown','rejected']){
    const a=app({intercept:({route,reply})=>route==='/tv/command'?reply({status:result,operationId:'op-test'}):null});t.after(a.close);
    await until(()=>a.$('catalog').children.length===3);await until(()=>!a.w.document.querySelector('[data-key=up]').disabled);
    a.w.document.querySelector('[data-key=up]').click();await until(()=>a.$('toast').classList.contains('error'));
    assert.match(a.$('toast').textContent,result==='rejected'?/avvisade/:/okänt/);
    assert.equal(a.calls.filter(c=>c.route==='/tv/command').length,1);
  }
});

test('invites and scoped tokens show once; secrets are cleared when the dialog closes',async t=>{
  const a=app();t.after(a.close);await until(()=>a.$('catalog').children.length===3);
  a.w.document.querySelector('[data-tab=settings]').click();await until(()=>a.$('users').children.length===2);
  a.$('invite-form').elements.displayName.value='Alex';a.submit('invite-form');await until(()=>a.$('secret-dialog').open);
  assert.equal(a.$('secret-value').value,'invite-test-secret');a.$('close-secret').click();assert.equal(a.$('secret-value').value,'');
  a.$('token-form').elements.name.value='CorevoMCP';a.$('token-form').elements.scopes.value='control';a.submit('token-form');
  await until(()=>a.$('secret-value').value==='test-token-secret');a.$('copy-secret').click();await until(()=>a.secrets.length===1);
  assert.deepEqual(a.calls.find(c=>c.route==='/tokens'&&c.method==='POST').body.scopes,['read','control']);
  a.$('close-secret').click();assert.equal(a.$('secret-value').value,'');
});

test('bootstrap and invite redemption have separate explicit fields',async t=>{
  const a=app({authenticated:false,setupRequired:true});t.after(a.close);await until(()=>!a.$('bootstrap-field').hidden);
  assert.equal(a.$('auth-switch').hidden,true);assert.equal(a.$('invite-field').hidden,true);
  const form=a.$('auth-form').elements;form.bootstrapToken.value='operator-install-key';form.displayName.value='Owner';form.username.value='owner';form.password.value='long-test-password';a.submit('auth-form');
  await until(()=>a.calls.some(c=>c.route==='/auth/setup'));
  assert.equal(a.calls.find(c=>c.route==='/auth/setup').body.bootstrapToken,'operator-install-key');
  const b=app({authenticated:false});t.after(b.close);await until(()=>!b.$('auth').hidden);b.$('auth-switch').click();
  assert.equal(b.$('invite-field').hidden,false);assert.equal(b.$('bootstrap-field').hidden,true);
});

test('configured media rejects external URLs and missing decoder honestly',async t=>{
  const external=app({media:{available:true,kind:'hls',url:'https://other.invalid/private.m3u8'}});t.after(external.close);
  await until(()=>external.$('stream-title').textContent==='Bildkällan kunde inte öppnas');assert.equal(external.$('player').hidden,true);
  const internal=app({media:{available:true,kind:'hls',url:'/api/v1/media/index.m3u8'}});t.after(internal.close);
  await until(()=>internal.$('stream-title').textContent==='Den här webbläsaren saknar videostöd');assert.equal(internal.$('player').hidden,true);
});

test('logout clears the authenticated UI and stops the media element',async t=>{
  const a=app();t.after(a.close);await until(()=>a.$('catalog').children.length===3);const pauses=a.pauseCount();
  a.$('logout').click();await until(()=>!a.$('auth').hidden);
  assert.equal(a.$('application').hidden,true);assert.ok(a.pauseCount()>pauses);
});

const secondUser={id:'user-2',username:'alex',displayName:'Alex',role:'owner'};
async function loginAgain(a){
  const form=a.$('auth-form').elements;form.username.value='alex';form.password.value='another-test-password';
  a.submit('auth-form');await until(()=>a.$('account-name').textContent==='Alex'&&!a.$('application').hidden);
  await until(()=>a.$('catalog').children.length===3);
}

test('late one-time token or invite responses cannot reopen secrets after logout or account change',async t=>{
  for(const route of ['/tokens','/invites'])for(const signInAgain of [false,true]){
    let finish;
    const a=app({userAfterLogin:secondUser,intercept:({route:path,method,reply})=>
      path===route&&method==='POST'?new Promise(resolve=>{finish=()=>resolve(reply({token:'old-account-secret',expiresAt:Date.now()+60000}));}):null});
    t.after(a.close);await until(()=>a.$('catalog').children.length===3);
    a.w.document.querySelector('[data-tab=settings]').click();await until(()=>a.$('users').children.length===2);
    const formId=route==='/tokens'?'token-form':'invite-form';
    const form=a.$(formId);form.elements[route==='/tokens'?'name':'displayName'].value='Test client';a.submit(formId);
    await until(()=>typeof finish==='function');a.$('logout').click();await until(()=>!a.$('auth').hidden);
    if(signInAgain)await loginAgain(a);
    finish();await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(a.$('secret-dialog').open,false,route+' must not disclose old secret');
    assert.equal(a.$('secret-value').value,'');
    assert.equal(form.querySelector('button').disabled,false,'new session must not inherit a busy form');
    assert.equal(a.$('account-name').textContent,signInAgain?'Alex':'Owner');
    assert.equal(a.$('application').hidden,!signInAgain);
  }
});

test('a previous account late 401 cannot log out the current account',async t=>{
  let finish;let held=false;
  const a=app({userAfterLogin:secondUser,intercept:({route,method,reply})=>{
    if(route==='/tokens'&&method==='GET'&&!held){held=true;return new Promise(resolve=>{finish=()=>resolve(reply({error:{code:'authentication-required',message:'Old session expired'}},401));});}
  }});t.after(a.close);await until(()=>a.$('catalog').children.length===3);
  a.w.document.querySelector('[data-tab=settings]').click();await until(()=>typeof finish==='function');
  a.$('logout').click();await until(()=>!a.$('auth').hidden);await loginAgain(a);finish();
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(a.$('application').hidden,false);assert.equal(a.$('auth').hidden,true);
  assert.equal(a.$('account-name').textContent,'Alex');
});

test('late profile writes cannot replace the next user preferences',async t=>{
  let finish;
  const a=app({userAfterLogin:secondUser,intercept:({route,method,body,reply})=>
    route==='/profile'&&method==='PUT'?new Promise(resolve=>{finish=()=>resolve(reply({revision:'1',preferences:body.preferences}));}):null});
  t.after(a.close);await until(()=>a.$('catalog').children.length===3);
  a.w.document.querySelector('[data-favorite=tube]').click();await until(()=>typeof finish==='function');
  a.$('logout').click();await until(()=>!a.$('auth').hidden);await loginAgain(a);finish();
  await new Promise(resolve=>setTimeout(resolve,25));a.w.document.querySelector('[data-tab=personal]').click();
  assert.equal(a.$('favorites').children.length,0);
  assert.equal(a.$('preferences-form').querySelector('button').disabled,false);
  assert.equal(a.calls.filter(c=>c.route==='/profile'&&c.method==='PUT').length,1);
});

test('late physical command receipts cannot write launch history under another account',async t=>{
  let finish;
  const a=app({userAfterLogin:secondUser,intercept:({route,reply,tv})=>
    route==='/tv/command'?new Promise(resolve=>{finish=()=>resolve(reply({status:'verified',operationId:'old-op',state:tv}));}):null});
  t.after(a.close);await until(()=>a.$('catalog').children.length===3);
  await until(()=>!a.w.document.querySelector('[data-launch=tube]').disabled);
  a.w.document.querySelector('[data-launch=tube]').click();await until(()=>typeof finish==='function');
  a.$('logout').click();await until(()=>!a.$('auth').hidden);await loginAgain(a);finish();
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(a.w.localStorage.getItem('corevo.r5.recent.user-2'),null);
  assert.equal(a.$('toast').hidden,true);
});

test('keyboard arrows work with a remote button focused; Enter retains native activation and editing is untouched',async t=>{
  const a=app();t.after(a.close);await until(()=>a.$('catalog').children.length===3);
  await until(()=>!a.w.document.querySelector('[data-key=up]').disabled);
  const key=(element,value)=>{element.focus();element.dispatchEvent(new a.w.KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));};
  key(a.w.document.querySelector('[data-key=up]'),'ArrowUp');await until(()=>a.calls.filter(c=>c.route==='/tv/command').length===1);
  assert.equal(a.calls.find(c=>c.route==='/tv/command').body.key,'up');
  await until(()=>!a.w.document.querySelector('[data-key=up]').disabled);
  key(a.w.document.querySelector('[data-key=up]'),'Enter');key(a.$('app-search'),'ArrowDown');
  await new Promise(resolve=>setTimeout(resolve,15));assert.equal(a.calls.filter(c=>c.route==='/tv/command').length,1);
  key(a.w.document.querySelector('[data-key=up]'),'ArrowDown');
  await until(()=>a.calls.filter(c=>c.route==='/tv/command').length===2);
  assert.equal(a.calls.filter(c=>c.route==='/tv/command')[1].body.key,'down');
});
