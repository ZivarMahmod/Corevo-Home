"use strict";
const assert=require('assert').strict, fs=require('fs'), os=require('os'), path=require('path'), EventEmitter=require('events');
const plugin=require('./index.js'), t=plugin.testing;
function response(){return {headers:{},setHeader(k,v){this.headers[k]=v;},writeHead(code){this.code=code;},end(s){this.text=s;this.ended=true;this.done&&this.done();}};}
async function request(router,sub,body,extra){const req=new EventEmitter();Object.assign(req,{method:'POST',headers:{'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'}},extra);const res=response();const done=new Promise(r=>res.done=r);router.route(req,res,sub);process.nextTick(()=>{if(!res.ended){req.emit('data',Buffer.from(JSON.stringify(body)));req.emit('end');}});await done;return {status:res.code,body:JSON.parse(res.text)};}
function fixture(legacy){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'corevo-home-plugin-')),state=path.join(dir,'legacy.json');fs.writeFileSync(state,JSON.stringify(legacy||{enabled:false,customApp:null}));let scripts=[],timers=[],calls=0;class FakeDock{constructor(o){Object.assign(this,o);this.busy=false;this.lastError=null;this.failures=0;}installed(){return true;}writeState(s){fs.writeFileSync(this.stateFile,JSON.stringify(s));}readState(){return JSON.parse(fs.readFileSync(this.stateFile));}turnOffAutorun(){calls++;return Promise.resolve();}supervise(){return Promise.resolve('running');}refresh(){this.refreshed=(this.refreshed||0)+1;return Promise.resolve();}stopDock(){this.stopped=true;return Promise.resolve();}probe(){return Promise.resolve({running:true,pid:123});}}
const ctx={dir,execute:async cmd=>{scripts.push(cmd);return {exit_code:0,stdout:Buffer.from(cmd.split(' ')[1],'base64').toString().includes('legacy=0')?'legacy=0\n':''};}};
const router=t.create(ctx,FakeDock,{dataDir:dir,legacyFile:state,setInterval:fn=>{timers.push(fn);return 1;},clearInterval:()=>{},atomicWrite:(file,text)=>fs.writeFileSync(file,text),metadata:()=>Promise.resolve({})});return {dir,state,router,scripts,timers,ctx,calls:()=>calls};}
(async()=>{
 assert.throws(()=>t.validateCatalog({apps:[{id:'x\n;bad',name:'X'}]}),/app id/);
 assert.throws(()=>t.validateCatalog({apps:[{id:'ok',name:'X\tY'}]}),/name/);
 assert.throws(()=>t.validateCatalog({apps:Array.from({length:38},(_,i)=>({id:'id'+i,name:'App'}))}),/37/);
 assert.throws(()=>t.validateCatalog({apps:[{id:'x',name:'X'},{id:'x',name:'Y'}]}),/Duplicate/);
 assert.throws(()=>t.validateCatalog({apps:[{id:'x',name:'X',icon:'/tmp/bad'}]}),/field/);
 assert.deepEqual(t.validateCatalog({apps:[{id:'com.samsung.tv.csfs',name:'Samsung'},{id:'GarageHome.launcher',name:'Home'},{id:'netflix',name:'Netflix',locked:true}]}),[{id:'netflix',name:'Netflix',locked:true}]);
 let collision=t.render([{id:'a',name:'Same',locked:false},{id:'b',name:'Same',locked:false}],{a:{slug:'inputs'},b:{slug:'inputs'}});assert.match(collision,/app0\tSame\ta/);assert.match(collision,/app1\tSame\tb/);assert.equal(collision.split('\n').filter(line=>line.startsWith('inputs\t')).length,1);
 let text=t.render([{id:'locked',name:'Film',locked:true}],{});
 assert.match(text,/Låst: Film\tlocked/);assert.match(text,/panel:inputs/);assert.match(text,/panel:settings/);assert.match(text,/panel:audio/);
 assert.ok(!text.includes('sys:'));assert.ok(!text.includes('key:'));assert.ok(!text.includes('killFirst'));
 let f=fixture(); f.router.start(); await f.router.testing.tick();
 assert.equal(f.router.status().inputCapture.state,'unknown','missing kernel evidence is not success');
 fs.mkdirSync(path.join(f.dir,'run'),{recursive:true});
 const capture=path.join(f.dir,'run','home-capture.json');
 fs.writeFileSync(capture,JSON.stringify({pid:123,expected:2,intercepted:1,complete:false}));
 assert.equal(f.router.status().inputCapture.state,'partial');assert.match(f.router.status().error,/incomplete/);
 fs.writeFileSync(capture,JSON.stringify({pid:123,expected:2,intercepted:2,complete:true}));
 assert.equal(f.router.status().inputCapture.state,'complete');assert.equal(f.router.status().error,null);
 fs.writeFileSync(capture,JSON.stringify({pid:999,expected:2,intercepted:2,complete:true}));
 assert.equal(f.router.status().inputCapture.state,'unknown','a stale PID cannot claim current ownership');
 let r=await request(f.router,'catalog',{apps:[{id:'a',name:'Netflix',locked:true}]});assert.equal(r.status,200);assert.equal(r.body.count,1);
 await f.router.testing.tick();assert.equal(f.router.testing.dock.refreshed,1);
 r=await request(f.router,'catalog',{apps:[{id:'a',name:'Netflix',locked:true}]});assert.equal(r.body.changed,false);await f.router.testing.tick();assert.equal(f.router.testing.dock.refreshed,1,'unchanged inventory causes no restart');
 r=await request(f.router,'home',{});assert.equal(r.status,200);assert.ok(f.scripts.some(s=>Buffer.from(s.split(' ')[1],'base64').toString().includes('echo home > ')));assert.ok(!f.scripts.some(s=>s.includes('XF86Home')));
 r=await request(f.router,'catalog',{apps:[]},{socket:{remoteAddress:'192.168.1.12'}});assert.equal(r.status,403);
 r=await request(f.router,'catalog',{apps:[]},{headers:{'content-type':'application/json',origin:'http://bad.local'}});assert.equal(r.status,403);
 r=await request(f.router,'catalog',{apps:[{id:'bad;exec',name:'bad'}]});assert.equal(r.status,400);
 r=await request(f.router,'catalog',{apps:[{id:'x',name:'x'.repeat(40000)}]});assert.equal(r.status,400);assert.match(r.body.error,/too large/);
 r=await request(f.router,'home',{id:'bypass'});assert.equal(r.status,400);
 f.router.stop();await Promise.resolve();assert.ok(!f.router.testing.dock.stopped,'native Home ownership survives plugin stop');
 f=fixture({enabled:false,customApp:'GarageHome.launcher'});f.router.start();await f.router.testing.tick();assert.equal(f.calls(),0,'active old owner must be retired first');assert.equal(f.router.status().handoffRequired,true);assert.equal(f.scripts.length,0);
 f.router.stop();f=fixture();f.ctx.execute=async()=>({exit_code:0,stdout:'legacy=456\n'});f.router.start();await f.router.testing.tick();assert.equal(f.calls(),0,'live old PID must block new owner even when old JSON is off');assert.equal(f.router.status().handoffRequired,true);f.router.stop();
 f=fixture();fs.writeFileSync(f.state,'bad JSON');f.router.start();await f.router.testing.tick();assert.equal(f.router.status().handoffRequired,true,'malformed old state fails closed');f.router.stop();
 console.log('Corevo Home plugin: validation, single owner, API origin, policy relay and catalog checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
