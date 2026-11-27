'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const root=__dirname;
const pause=()=>new Promise(resolve=>setTimeout(resolve,20));

function home(saved={}) {
  const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{
    url:'http://preview.local/launcher/index.html',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window, errors=[];
  w.addEventListener('error',event=>errors.push(event.message));
  w.fetch=async()=>{throw new Error('No fixture service configured');};
  w.matchMedia=()=>({matches:false});
  w.HTMLMediaElement.prototype.pause=function(){};
  w.HTMLMediaElement.prototype.load=function(){};
  const style=w.document.createElement('style');style.textContent=fs.readFileSync(path.join(root,'style.css'),'utf8');w.document.head.appendChild(style);
  // jsdom has no layout engine. This stand-in only enables focus eligibility tests;
  // real pixel measurements remain in r3-preview.cjs and must run in a real browser.
  w.HTMLElement.prototype.getClientRects=function(){
    for(let node=this;node;node=node.parentElement)if(w.getComputedStyle(node).display==='none')return [];
    return [{width:200,height:100}];
  };
  for(const [key,value] of Object.entries(saved))w.localStorage.setItem(key,JSON.stringify(value));
  for(const file of ['preview-apps.js','qrcode.js','monitor-adapter.js','quick-home.js','transit.js','bus-gps.js','app.js'])w.eval(fs.readFileSync(path.join(root,file),'utf8'));
  const $=selector=>w.document.querySelector(selector);
  const menu=label=>{
    const item=[...w.document.querySelectorAll('#modal .m-item')].find(node=>node.textContent.trim().includes(label));
    assert.ok(item,'Menu item exists: '+label);item.click();
  };
  const key=(code,shiftKey=false)=>w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{keyCode:code,bubbles:true,cancelable:true,shiftKey}));
  return {w,$,menu,key,errors,storage:()=>Object.fromEntries(Object.keys(w.localStorage).map(key=>[key,JSON.parse(w.localStorage.getItem(key))])),close:()=>w.close()};
}

test('Full Home startup is honest in preview and creates accessible working controls',async t=>{
  const a=home();t.after(a.close);await pause();
  assert.deepEqual(a.errors,[]);
  assert.equal(a.$('#connection').textContent,'Förhandsvisning');
  assert.equal(a.$('#businessOverview'),null,'public Home must not ship the private sales card');
  assert.equal(a.w.document.querySelectorAll('#ctrlRow button').length,7);
  assert.ok([...a.w.document.querySelectorAll('#ctrlRow button')].every(button=>button.getAttribute('aria-label')));
  a.$('#ctrlRow [data-control=all]').click();
  assert.ok(a.$('[role=dialog]').contains(a.w.document.activeElement));
  a.menu('Ordna favoriter');
  assert.equal(a.$('#modal').classList.contains('show'),false);
  assert.equal(a.w.document.body.classList.contains('arranging'),true);
  a.key(27);
  assert.equal(a.w.document.body.classList.contains('arranging'),false);
});

test('Pin edits reach Home, Snabbval and persisted reload without a runtime',async t=>{
  const a=home();t.after(a.close);
  a.$('#ctrlRow [data-control=all]').click();a.menu('Anpassa snabbkontroller');
  a.menu('Vald · Ljud av/på');await pause();
  a.menu('Radio');await pause();
  a.key(27);a.key(27);
  const ids=[...a.w.document.querySelectorAll('#ctrlRow [data-control]')].map(node=>node.dataset.control).filter(id=>id!=='all');
  assert.deepEqual(ids,['volume-down','volume-up','sleep','sources','appearance','radio']);
  a.key(10133);
  assert.deepEqual([...a.w.document.querySelectorAll('.quick-card')].map(node=>node.dataset.control).filter(id=>!['all','back','home'].includes(id)),ids);
  const b=home(a.storage());t.after(b.close);
  assert.deepEqual([...b.w.document.querySelectorAll('#ctrlRow [data-control]')].map(node=>node.dataset.control).filter(id=>id!=='all'),ids);
  assert.deepEqual(a.errors.concat(b.errors),[]);
});

test('Settings search exposes all results including entries beyond the old limit',async t=>{
  const a=home();t.after(a.close);
  a.$('#settingsButton').click();a.menu('Sök inställningar');
  const count=a.w.document.querySelectorAll('#settingsMatches .m-item').length-2;
  assert.ok(count>15);
  assert.equal(a.$('#settingsMatchCount').textContent,count+' träffar · alla visas');
  const input=a.$('#settingsSearch');input.value='licenser';input.dispatchEvent(new a.w.Event('input'));
  assert.match(a.$('#settingsMatches').textContent,/Om och licenser/);
  assert.equal(a.w.document.activeElement,input,'Typing must not steal the input focus');
  a.key(27);a.key(27);a.key(27);
  assert.equal(a.$('#modal').classList.contains('show'),false);
  assert.equal(a.w.document.activeElement.id,'settingsButton');
  assert.deepEqual(a.errors,[]);
});

test('App sort menu changes only the library and survives reload',async t=>{
  const a=home();t.after(a.close);
  const pins=[...a.w.document.querySelectorAll('#appsRow .tile')].map(node=>node.dataset.launch);
  a.$('button[data-tab=apps]').click();a.$('#appSort').click();a.menu('Namn A–Ö');
  const names=[...a.w.document.querySelectorAll('#appsGrid .tile')].map(node=>node.dataset.name);
  assert.deepEqual(names,names.slice().sort((left,right)=>left.localeCompare(right,'sv-SE')));
  assert.deepEqual([...a.w.document.querySelectorAll('#appsRow .tile')].map(node=>node.dataset.launch),pins);
  const b=home(a.storage());t.after(b.close);b.$('button[data-tab=apps]').click();
  assert.match(b.$('#appSort').textContent,/Namn A–Ö/);
  b.$('#appSort').click();b.menu('Kategori');
  assert.equal(b.w.document.querySelectorAll('#appsGrid .app-group').length,names.length);
  assert.deepEqual(a.errors.concat(b.errors),[]);
});

test('Guest Tab traversal never enters hidden owner controls or hidden pages',async t=>{
  const a=home({'gh.corevo.scene':{id:'guest'}});t.after(a.close);
  assert.equal(a.$('#settingsButton').hidden,true);assert.equal(a.$('#switcherButton').hidden,true);
  const visited=[];
  for(let i=0;i<40;i++){
    a.key(9);const active=a.w.document.activeElement;visited.push(active.id);
    assert.ok(active.getClientRects().length);assert.equal(active.closest('[hidden]'),null);
    assert.equal(active.classList.contains('owner-control'),false);
  }
  assert.ok(!visited.some(id=>['settingsButton','switcherButton','appSort','salesDetails','salesRefresh'].includes(id)));
  assert.deepEqual(a.errors,[]);
});
