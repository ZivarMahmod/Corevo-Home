"use strict";
// Real Dock + router, with only the TV transport replaced. No TV/API access.
const assert=require('assert').strict,fs=require('fs'),os=require('os'),path=require('path');
const {Dock}=require('../../Vetro-kallkod/app/service/dock.js');
const plugin=require('./index.js');
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'corevo-supervision-'));
 const legacy=path.join(dir,'legacy.json');fs.writeFileSync(legacy,JSON.stringify({enabled:false,customApp:null}));
 fs.mkdirSync(path.join(dir,'native','res'),{recursive:true});fs.writeFileSync(path.join(dir,'native','tvlauncher-dotnet.dll'),'fixture');fs.writeFileSync(path.join(dir,'native','res','glass_tile.png'),'fixture');
 const tv={mode:'running',pid:321,probes:0,starts:0,scripts:[],interval:null};
 const execute=async command=>{
  const script=Buffer.from(command.split(' ')[1],'base64').toString();tv.scripts.push(script);
  if(script.includes('legacy=0'))return {exit_code:0,stdout:'legacy=0\n'};
  if(script.includes('vconftool get'))return {exit_code:0,stdout:'db/menu/smart_hub/ontvsetting/auto_start, value = 0 (Int32)\n'};
  if(script.includes('systemd-run')){tv.starts++;tv.mode='running';tv.pid++;return {exit_code:0,stdout:'started\n'};}
  if(script.includes('echo "dock=')){
   tv.probes++;if(tv.mode==='disconnected')throw Error('no root agent connected');
   return {exit_code:0,stdout:(tv.mode==='running'?'dock='+tv.pid:'dock=')+'\nhome=0\nlog:\n'};
  }
  throw Error('Unexpected fixture command');
 };
 const router=plugin.testing.create({dir,execute},Dock,{dataDir:dir,legacyFile:legacy,atomicWrite:(file,text)=>fs.writeFileSync(file,text),metadata:async()=>({}),setInterval:(fn,ms)=>{tv.interval=ms;return 1;},clearInterval:()=>{}});
 router.testing.dock.sleep=async()=>{};
 return {router,dock:router.testing.dock,tv};
}
(async()=>{
 let f=fixture();f.router.start();await f.router.testing.tick();assert.equal(f.tv.interval,15000);
 f.tv.probes=0;
 for(let i=0;i<3;i++)await f.router.testing.tick();
 assert.equal(f.tv.probes,3,'one fresh root process probe per healthy 15-second tick');
 assert.equal(f.tv.starts,0,'healthy ticks do not restart the native owner');
 // Overlapping scheduler calls share one in-flight cycle rather than queue a second probe.
 const execute=f.dock.execute;let release,began;const started=new Promise(resolve=>{began=resolve;});
 f.dock.execute=command=>{if(Buffer.from(command.split(' ')[1],'base64').toString().includes('echo "dock='))return new Promise(resolve=>{release=()=>resolve(execute(command));began();});return execute(command);};
 const first=f.router.testing.tick(),second=f.router.testing.tick();assert.equal(first,second);await started;release();await first;f.dock.execute=execute;
 // A previous successful sample is never reused when supervision skips during backoff/busy.
 f.dock.nextTry=Date.now()+60000;f.tv.pid=999;f.tv.probes=0;
 await f.router.testing.tick();assert.equal(f.tv.probes,1);assert.equal(f.router.status().pid,999);
 f.dock.nextTry=0;f.dock.busy=true;f.tv.pid=1000;f.tv.probes=0;
 await f.router.testing.tick();assert.equal(f.tv.probes,1);assert.equal(f.router.status().pid,1000);f.dock.busy=false;
 // A failed current observation must not preserve the previous successful running/PID.
 f.tv.mode='disconnected';f.tv.probes=0;await f.router.testing.tick();
 assert.equal(f.tv.probes,1,'a failed current sample is not probed twice');
 assert.equal(f.router.status().running,null);assert.equal(f.router.status().pid,null);assert.match(f.router.status().error,/no root agent connected/);
 // Backoff must still get a fresh check; real recovery clears only the transient agent error.
 f.tv.mode='running';f.tv.pid=1001;f.tv.probes=0;await f.router.testing.tick();
 assert.equal(f.tv.probes,1);assert.equal(f.router.status().pid,1001);assert.equal(f.router.status().error,null);assert.equal(f.dock.lastError,null);assert.equal(f.dock.nextTry,0);assert.equal(f.dock.failures,0);
 for(const error of ['root agent disconnected','The dock has not started after 4 tries; Vetro keeps trying. no root agent connected','Corevo Home ownership retained; recovery is retrying: the launcher process did not start after 6 tries. root agent disconnected']){
  f.dock.lastError=error;f.dock.nextTry=Date.now()+60000;f.dock.failures=4;f.tv.probes=0;
  await f.router.testing.tick();assert.equal(f.tv.probes,1);assert.equal(f.router.status().error,null,error);assert.equal(f.dock.nextTry,0);
 }
 // Transport success without a running native process is not full Home recovery.
 f.dock.lastError='no root agent connected';f.dock.nextTry=Date.now()+60000;f.tv.mode='absent';
 await f.router.testing.tick();assert.equal(f.router.status().running,false);assert.equal(f.router.status().error,'no root agent connected');
 f.tv.mode='running';await f.router.testing.tick();assert.equal(f.router.status().error,null);
 for(const error of ['Corevo Home approved app list is missing','The launcher is on, but Autorun Smart Hub could not be switched off: no root agent connected','root agent execute timeout; command outcome unknown']){
  f.dock.lastError=error;await f.router.testing.tick();assert.equal(f.router.status().error,error,'unrelated/ambiguous problem remains visible');
 }
 // An unreadable process during backoff does not erase a separate existing problem.
 f.dock.lastError='Corevo Home approved app list is missing';f.dock.nextTry=Date.now()+60000;f.tv.mode='disconnected';
 await f.router.testing.tick();assert.equal(f.router.status().running,null);assert.equal(f.router.status().error,'Corevo Home approved app list is missing');
 f.tv.mode='running';await f.router.testing.tick();assert.equal(f.router.status().error,'Corevo Home approved app list is missing');
 // A genuinely missing process is started and observed again in this tick, without a cached success.
 f.dock.lastError=null;f.dock.nextTry=0;f.tv.mode='absent';f.tv.probes=0;
 await f.router.testing.tick();assert.equal(f.tv.starts,1);assert.equal(f.tv.probes,2,'restart requires initial observation plus running readback');assert.equal(f.router.status().running,true);
 // Legacy callers retain original success shape, rejection identity and supervision return values.
 const legacy=new Dock({execute:async()=>({exit_code:0,stdout:'dock=22\nhome=0\nlog:\n'})});legacy.installed=()=>true;legacy.readState=()=>({enabled:true,customApp:null});
 assert.deepEqual(await legacy.probe(),{running:true,pid:22,samsungHome:false,log:''});assert.equal(await legacy.supervise(true),'running');legacy.lastError='no root agent connected';assert.equal(await legacy.supervise(true),'running');assert.equal(legacy.lastError,'no root agent connected','legacy error policy is unchanged');
 const failure=Error('fixture transport failed');legacy.execute=async()=>{throw failure;};await assert.rejects(legacy.probe(),e=>e===failure);
 const warned=fixture();warned.dock.turnOffAutorun=async()=>{throw Error('Autorun setting could not be verified');};warned.router.start();await warned.router.testing.tick();
 warned.tv.mode='disconnected';await warned.router.testing.tick();warned.tv.mode='running';await warned.router.testing.tick();assert.equal(warned.router.status().error,null);assert.equal(warned.router.status().warning,'Autorun setting could not be verified','separate warning survives transport recovery');warned.router.stop();
 f.router.stop();console.log('Corevo supervision: 3 healthy ticks = 3 root probes; fresh recovery/backoff/failure and legacy contracts passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
