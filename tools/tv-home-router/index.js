"use strict";
// User plugin: owns only Corevo's component/state/unit. The signed Vetro package is unchanged.
var fs = require('fs'), path = require('path');
var HOME = 'GarageHome.launcher';
var DATA = '/opt/usr/home/owner/share/corevo-home';
var LEGACY = '/opt/usr/home/owner/share/vetro-dock.json';
var ID = /^[A-Za-z0-9_.-]{1,120}$/;
var FORBIDDEN = /^(?:GarageHome\.launcher|com\.samsung\.tv\.(?:csfs|home\.sidebar|home\.media|coba\.newhome))$/;
var MAX_BODY = 32768, MAX_APPS = 37;
var PANELS = 'inputs\tKällor\tpanel:inputs\nsettings\tInställningar\tpanel:settings\naudio\tLjud\tpanel:audio\n';
function quote(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
function wrap(s) { return 'echo ' + Buffer.from(s).toString('base64') + ' | base64 -d | sh'; }
function json(res, code, value) { if (res.finished) return; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.writeHead(code); res.end(JSON.stringify(value)); }
function readObject(file, missing) {
    try { var value = JSON.parse(fs.readFileSync(file,'utf8')); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object'); return value; }
    catch (e) { if (e.code === 'ENOENT') return missing; throw e; }
}
function validateCatalog(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(function(k){return k !== 'apps';}) || !Array.isArray(body.apps)) throw new Error('Expected apps array');
    if (body.apps.length > MAX_APPS) throw new Error('At most 37 visible apps fit the native quick selector');
    var seen = {};
    return body.apps.map(function (app) {
        if (!app || typeof app !== 'object' || Array.isArray(app) || Object.keys(app).some(function(k){return ['id','name','locked'].indexOf(k)<0;})) throw new Error('Unknown app field');
        if (typeof app.id !== 'string' || !ID.test(app.id)) throw new Error('Invalid app id');
        if (seen[app.id]) throw new Error('Duplicate app id'); seen[app.id] = true;
        if (typeof app.name !== 'string' || !app.name.trim() || app.name.length > 120 || /[\u0000-\u001f\u007f]/.test(app.name)) throw new Error('Invalid app name');
        if (app.locked !== undefined && typeof app.locked !== 'boolean') throw new Error('Invalid locked flag');
        return {id:app.id,name:app.name.trim().replace(/\s+/g,' ').slice(0,40),locked:app.locked === true};
    }).filter(function (app) { return !FORBIDDEN.test(app.id); });
}
function render(apps, metadata) {
    return '# Approved visible Corevo apps; selection is authorised again by Home\n' + apps.map(function (app,i) {
        var meta = metadata[app.id] || {};
        var slug = 'app'+i; // Titles may collide with each other or the three panel slugs.
        var label = (app.locked ? 'Låst: ' : '') + app.name;
        // No fallback app or kill-first command is emitted. Only Home may authorise a launch.
        return [slug,label.slice(0,40),app.id,'',meta.icon || ''].join('\t').replace(/\t+$/,'');
    }).join('\n') + (apps.length ? '\n' : '') + PANELS;
}
// Only these transport failures are cleared by a confirmed running native process.
// Settings, catalog, ownership and ambiguous command-outcome errors remain visible.
var TRANSIENT_AGENT_ERROR = /^(?:(?:The dock has not started after [0-9]+ tries; Vetro keeps trying\. )|(?:Corevo Home ownership retained; recovery is retrying: the launcher process did not start after [0-9]+ tries\. ))?(?:no root agent connected|root agent disconnected)$/;
function transientAgentError(value) { return typeof value === 'string' && TRANSIENT_AGENT_ERROR.test(value); }
function localRequest(req) {
    var peer = (req.socket || req.connection || {}).remoteAddress;
    var origin = req.headers && req.headers.origin;
    return (peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1') && (origin === undefined || origin === 'null');
}
function readBody(req) {
    return new Promise(function(resolve,reject){
        var chunks=[],size=0,done=false;
        var timer=setTimeout(function(){finish(new Error('Request body timeout'));},10000);
        function finish(error,value){if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value);}
        req.on('data',function(chunk){if(done)return;size+=chunk.length;if(size>MAX_BODY)return finish(new Error('Request body too large'));chunks.push(chunk);});
        req.on('end',function(){if(done)return;try{finish(null,JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch(e){finish(new Error('Invalid JSON'));}});
        req.on('error',function(e){finish(e);}); req.on('aborted',function(){finish(new Error('Request aborted'));});
    });
}
function metadataReader(ctx) {
    var catalog = require('./service/dock-catalog.js');
    return function () {
        return ctx.execute(wrap(catalog.script()),20000).then(function(result){
            if (!result || result.exit_code || result.timed_out) throw new Error('TV app icons unavailable');
            var parsed = catalog.parse(result.stdout), resultMap = {};
            Object.keys(parsed.registry).forEach(function(key){var app=parsed.registry[key],icon=parsed.icons[key]||parsed.packageIcons[app.appId];resultMap[app.appId]={slug:catalog.slugify(app.title),icon:catalog.iconPathOk(icon||'')?icon:null};});
            return resultMap;
        });
    };
}
function create(ctx, Dock, options) {
    options = options || {};
    var save = options.atomicWrite;
    if (!save) throw new Error('Atomic state writer is required');
    var legacyFile=options.legacyFile || LEGACY;
    var dataDir=options.dataDir || DATA;
    if(!fs.existsSync(dataDir))fs.mkdirSync(dataDir,448);
    if(!fs.statSync(dataDir).isDirectory())throw new Error('Corevo data directory is not a directory');
    var interval=options.setInterval || setInterval, cancel=options.clearInterval || clearInterval;
    var stateFile=path.join(dataDir,'home-state.json'), approvedFile=path.join(dataDir,'approved-apps.json');
    var dock = new Dock({execute:ctx.execute,dir:path.join(dataDir,'native'),runDir:path.join(dataDir,'run'),unit:'corevo-home-dock',stateFile:stateFile,appsFile:path.join(dataDir,'apps.tsv'),inputsFile:path.join(dataDir,'inputs.tsv'),customAppsFile:path.join(dataDir,'unused-custom.tsv'),quickHome:true,permanentHome:true});
    var stopped=true,timer=null,working=null,prepared=false,retired=false,autorunReady=false,pending=false,refresh=false;
    var approved=null,metadata={},generation=0,lastError=null,warning=null,handoffRequired=false;
    var last={running:null,pid:null},lastProbe=0,at=null;
    function ownerAvailable() {
        var old;
        try { old=readObject(legacyFile,{enabled:false,customApp:null}); }
        catch(e) { handoffRequired=true;throw new Error('Existing Vetro launcher state is unreadable; retire it through /dock before Corevo takes ownership'); }
        handoffRequired=old.enabled === true || !!old.customApp;
        if(handoffRequired)throw new Error('Existing Vetro launcher still owns Home; use /dock disableCustom/disable before Corevo takes ownership');
        return old;
    }
    function prepare() {
        if(prepared)return;
        var own=readObject(stateFile,null);
        if(own && (own.customApp !== HOME || own.enabled === true))throw new Error('Corevo owner state conflicts with its required Home target');
        if(!own)dock.writeState({enabled:false,since:null,customApp:HOME,customSince:Date.now(),customHomeDisabled:false,noMotion:true,fixTizenTube:true,showHomeSources:false,useSourceImages:false,autorunWas:null});
        var stored=readObject(approvedFile,null);
        if(stored)approved=validateCatalog(stored);
        if(!fs.existsSync(dock.appsFile))save(dock.appsFile,render(approved||[],metadata));
        save(dock.inputsFile,'# Inputs are controlled by Corevo Home\n');
        prepared=true;
    }
    function verifyRetired() {
        if(retired)return Promise.resolve();
        var script='p=$(cat /home/owner/tvlauncher.pid 2>/dev/null)\n'+
            'case "$p" in ""|*[!0-9]*) p=;; esac\n'+
            'if [ -n "$p" ] && tr "\\0" " " < /proc/$p/cmdline 2>/dev/null | grep -F -q tvlauncher-dotnet.dll; then echo "legacy=$p"; '+
            'elif systemctl is-active --quiet vetro-dock.service; then echo "legacy=unit"; else echo "legacy=0"; fi';
        return ctx.execute(wrap(script),8000).then(function(r){
            if(!r || r.exit_code || r.timed_out || !/^legacy=0\s*$/.test(r.stdout||'')){
                handoffRequired=true;throw new Error('Existing Vetro native owner has not stopped; retire its unit and verify its PID before Corevo takes ownership');
            }
            retired=true;
        });
    }
    function acceptProbe(observation) {
        if (observation.error) {
            // A current failed read is unknown, never the previous tick's successful PID.
            last = {running:null,pid:null};
            lastError = dock.lastError || observation.error.message;
            return;
        }
        last = observation.value;
        lastProbe = observation.at;
        if (last.running && (transientAgentError(dock.lastError) || !dock.lastError && transientAgentError(lastError))) {
            dock.lastError = null;
            dock.failures = 0;
            dock.nextTry = 0;
        }
        if (dock.lastError) lastError = dock.lastError;
        else if (last.running || !transientAgentError(lastError)) lastError = null;
    }
    function tick() {
        if(stopped)return Promise.resolve();
        if(working)return working;
        var beforeProbe = dock.probeObservation;
        working=Promise.resolve().then(function(){
            ownerAvailable();prepare();
            return verifyRetired();
        }).then(function(){
            if(stopped)return;
            if(!dock.installed())throw new Error('Corevo native Home component is not installed');
            if(!autorunReady)return dock.turnOffAutorun().then(function(){autorunReady=true;},function(e){warning=e.message;});
        }).then(function(){
            if(stopped)return;
            if(pending && approved){
                var current=generation;
                return (options.metadata || function(){return Promise.resolve({});})().catch(function(e){warning=e.message;return metadata;}).then(function(map){
                    if(stopped || current!==generation)return;
                    metadata=map; save(dock.appsFile,render(approved,metadata));pending=false;refresh=true;
                });
            }
        }).then(function(){
            if(stopped)return;
            if(refresh && !dock.busy){refresh=false;return dock.refresh().catch(function(e){refresh=true;throw e;});}
            return dock.supervise(true);
        }).then(function(){
            if(stopped)return;
            // Supervision/start already observes the process. Reuse only a completed outcome
            // from this tick, including failure; skipped/backoff cycles still make a fresh probe.
            if (dock.probeObservation && dock.probeObservation !== beforeProbe) return acceptProbe(dock.probeObservation);
            return dock.probe().then(function(value){
                acceptProbe({value:value,error:null,at:Date.now()});
            },function(error){
                acceptProbe({value:null,error:error,at:Date.now()});
            });
        }).catch(function(e){lastError=e.message;}).then(function(){working=null;});
        return working;
    }
    function inputCapture() {
        try {
            var value=readObject(path.join(dataDir,'run','home-capture.json'),null);
            if(!last.running || !value || value.pid !== last.pid || !Number.isInteger(value.expected) || !Number.isInteger(value.intercepted)) return {state:'unknown'};
            return {state:value.complete === true && value.expected > 0 && value.intercepted === value.expected ? 'complete' : 'partial',expected:value.expected,intercepted:value.intercepted};
        } catch(e) {return {state:'unknown'};}
    }
    function status(){var capture=inputCapture();return {inputCapture:capture,owner:'corevo-home',target:HOME,permanent:true,quickHome:true,unit:'corevo-home-dock',componentInstalled:dock.installed(),running:last.running,pid:last.pid,checkedAt:lastProbe||null,stopped:stopped,handoffRequired:handoffRequired,catalogCount:approved?approved.length:0,catalogAt:at,catalogPending:pending||refresh,error:lastError || (capture.state === 'partial' ? 'Physical Home interception is incomplete' : null),warning:warning};}
    function submit(body){
        var apps=validateCatalog(body),serialized=JSON.stringify({apps:apps});
        // Refuse writes during another owner's control, including after an operator re-enables Vetro.
        ownerAvailable();prepare();
        var changed=JSON.stringify(approved)!==JSON.stringify(apps);
        if(changed){save(approvedFile,serialized);approved=apps;generation++;pending=true;at=Date.now();tick();}
        return {ok:true,count:apps.length,changed:changed,pending:pending||refresh};
    }
    function home(){
        ownerAvailable();
        if(stopped)throw new Error('Corevo Home router is stopped');
        return dock.probe().then(function(p){
            if(!p.running)throw new Error('Corevo native Home router is not running');
            // A FIFO writer must not wait forever if the process dies between the probe and write.
            var script='test -p '+quote(dock.fifo)+' || exit 1\n'+
                '(echo home > '+quote(dock.fifo)+') & w=$!\n'+
                '(sleep 2; kill "$w" 2>/dev/null) & guard=$!\n'+
                'wait "$w"; result=$?; kill "$guard" 2>/dev/null; exit "$result"';
            return ctx.execute(wrap(script),5000).then(function(r){if(!r||r.exit_code||r.timed_out)throw new Error('Corevo Home command was not delivered');return {ok:true,delivered:true};});
        });
    }
    var instance={
        start:function(){if(!stopped)return;stopped=false;timer=interval(tick,15000);tick();},
        // Native ownership survives service/plugin shutdown; maintenance stops its distinct unit explicitly.
        stop:function(){stopped=true;if(timer)cancel(timer);timer=null;},
        status:status,
        route:function(req,res,sub){
            if(sub==='status' && req.method==='GET'){json(res,200,status());return true;}
            if(sub!=='catalog' && sub!=='home'){json(res,404,{ok:false,error:'Not found'});return true;}
            if(req.method!=='POST'){json(res,405,{ok:false,error:'Method not allowed'});return true;}
            if(!localRequest(req)){json(res,403,{ok:false,error:'TV loopback request required'});return true;}
            if(!/^application\/json(?:\s*;|$)/i.test((req.headers||{})['content-type']||'')){json(res,415,{ok:false,error:'JSON required'});return true;}
            readBody(req).then(function(body){
                if(sub==='catalog')return submit(body);
                if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length)throw new Error('Home expects an empty object');
                return home();
            }).then(function(value){json(res,200,value);},function(e){json(res,/Existing Vetro|not running|router is stopped/.test(e.message)?409:400,{ok:false,error:e.message});});
            return true;
        }
    };
    // Read-only test seam; never exposed as an HTTP route or configuration option.
    instance.testing={tick:tick,dock:dock};
    return instance;
}
module.exports=function(ctx){
    var atomic=require('./service/atomic-file.js');
    return create(ctx,require('./service/dock.js').Dock,{atomicWrite:function(file,text){atomic.write(fs,file,text,{mode:384});},metadata:metadataReader(ctx)});
};
module.exports.testing={validateCatalog:validateCatalog,render:render,create:create};
