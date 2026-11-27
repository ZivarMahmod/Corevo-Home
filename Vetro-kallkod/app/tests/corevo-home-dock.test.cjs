"use strict";
const assert = require('assert').strict;
const fs = require('fs');
const os = require('os');
const path = require('path');
const {Dock} = require('../service/dock.js');
function fixture(extra) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'corevo-home-dock-'));
  const dock=new Dock(Object.assign({dir,runDir:'/opt/usr/home/owner/share/corevo-home/run',unit:'corevo-home-dock',stateFile:path.join(dir,'state.json'),appsFile:path.join(dir,'approved.tsv'),inputsFile:path.join(dir,'inputs.tsv'),quickHome:true,permanentHome:true},extra));
  dock.writeState({enabled:false,customApp:'GarageHome.launcher',customSince:1,autorunWas:1});
  fs.writeFileSync(dock.appsFile,'netflix\tNetflix\torg.tizen.netflix-app\n');
  return {dir,dock};
}
(async function(){
 let {dock}=fixture();
 let script=dock.startScript();
 assert.ok(script.includes('--quick-home'), 'native quick mode enabled');
 assert.ok(script.includes('--exclusive-home'), 'physical Home is intercepted before Samsung handles it');
 assert.ok(!script.includes('--kill-on-home'), 'exclusive ownership does not race Samsung with delayed kill loops');
 assert.ok(script.includes('--apps '+"'"+dock.appsFile+"'"), 'full approved catalog used in custom quick mode');
 assert.ok(script.includes('TVLAUNCHER_DIR='+"'"+dock.runDir+"'"));
 assert.ok(script.includes('--unit=corevo-home-dock'));
 assert.ok(script.includes('Restart=on-failure'), 'systemd recovers a crashed permanent owner');
 assert.ok(script.includes('StartLimitIntervalSec=0'), 'uses the start-limit assignment accepted by the actual TV');
 assert.ok(!script.includes('StartLimitInterval=0'));
 assert.ok(!script.includes('setsid nohup'), 'permanent Home must run outside the root agent lifecycle');
 assert.ok(script.includes(dock.runDir+'/tvlauncher.pid'));
 assert.ok(!script.includes('/home/owner/tvlauncher.pid'), 'legacy updater cannot stop the Corevo owner');
 assert.ok(!script.includes('systemctl stop vetro-dock.service'));
 assert.ok(script.includes('--home-launch GarageHome.launcher'));
 dock.leaveCustom=()=>{throw Error('must not clear permanent ownership');};
 assert.equal(await dock.giveUpCustom('app unavailable'), 'retrying');
 assert.equal(dock.readState().customApp,'GarageHome.launcher');
 assert.equal(dock.readState().autorunWas,1);
 assert.match(dock.lastError,/Corevo Home.*retained/);
 // A quick restart must never replace the approved row with Samsung's catalog or a one-app list.
 let used=false;
 dock.writeCatalog=()=>{throw Error('unauthorised catalog refresh');};
 dock.writeCustomList=()=>{throw Error('one-app catalog');};
 dock.execute=async()=>{used=true;return {exit_code:0,stdout:''};};
 dock.waitRunning=async()=>({running:true});
 await dock.launch(true);
 assert.ok(used);
 assert.equal(dock.refreshPending,false);
 // Ordinary Vetro's legacy custom behavior remains available to its current callers.
 const legacy=new Dock({stateFile:dock.stateFile,appsFile:dock.appsFile});
 assert.ok(!legacy.startScript().includes('--quick-home'));
 assert.ok(legacy.startScript().includes('--unit=vetro-dock'));
 assert.ok(legacy.startScript().includes('setsid nohup'), 'existing non-Corevo fallback is preserved');
 let left=false; legacy.leaveCustom=async()=>{left=true;};
 assert.equal(await legacy.giveUpCustom('gone'),'reverted'); assert.ok(left);
 assert.throws(()=>new Dock({unit:'x;evil'}),/unit/);
 assert.throws(()=>new Dock({runDir:'/tmp/../owner'}),/run directory/);
 console.log('Corevo Home dock: quick catalog, permanent recovery and isolated runtime checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
