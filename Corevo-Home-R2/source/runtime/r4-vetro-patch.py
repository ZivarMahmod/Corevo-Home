"""Assemble reviewed R4 source changes against the signed installed Vetro payload."""

from pathlib import Path


RUNTIME = Path(__file__).resolve().parent
MODULES = ('r4-app-policy.js', 'r4-native-queue.js', 'r4-operations.js', 'r4-runtime.js', 'resources.js')


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError('Installed Vetro source does not match R4 integration')
    return source.replace(old, new, 1)


def runtime_payload(baseline):
    """Return only named source payload replacements; caller signs and verifies them."""
    main = baseline['service/main.js'].decode('utf-8')
    auth = baseline['service/garage-auth.js'].decode('utf-8')
    monitor = baseline['service/system-monitor.js'].decode('utf-8')
    autostart = baseline['service/garage-autostart.js'].decode('utf-8')
    original_queue = """var commandQueue=Promise.resolve(), queuedCommands=0;
function agentExecute(cmd, timeoutMs) {
    if(queuedCommands>=32)return Promise.reject(new Error('TV is busy; try again in a few seconds'));
    queuedCommands++;
    var result=commandQueue.then(function(){return platform.execute(cmd,timeoutMs||30000);});
    commandQueue=result.catch(function(){});
    return result.finally(function(){queuedCommands--;});
}"""
    main = replace_once(main, original_queue, """var nativeQueue = require('./r4-native-queue.js').createQueue(function(cmd, timeout) {
    return platform.execute(cmd, timeout);
});
function agentExecute(cmd, timeoutMs, control) {
    return nativeQueue.submit(cmd, timeoutMs, control);
}""")
    main = replace_once(main, "    if (corevoR3(req, res, url)) return;", """    if (corevoR4.route(req, res, url)) return;
    if (corevoR3(req, res, url)) return;
    if (garageAuth.tvApp(req) && (url === '/exec' || url === '/install' ||
        (req.method === 'POST' && ['/debloat','/quick','/wins','/hbbtv','/dns','/dock','/leftovers','/input','/remap','/remap/run','/tv-menu','/mqtt','/home-order'].indexOf(url) !== -1))) {
        return serveJson(res,{error:'Paired device required'},403);
    }
    if (req.method === 'POST' && url === '/tv-settings') {
        return serveJson(res,{error:'Use revision-bound Corevo settings'},409);
    }""")
    main = replace_once(main, "http.createServer(function (req, res) {", """var packagePolicy = require('./r4-app-policy.js');
var r4Config = require('./r4-config.js');
var r4Data = '/opt/usr/home/owner/apps_rw/vetrotvapp/data/';
var corevoR4 = require('./r4-runtime.js').createRuntime({
    execute: agentExecute, inventory: inventory, monitor: monitor, queue: nativeQueue, port: PORT,
    powerState: require('./garage-autostart.js').powerState, readJsonBody: readJsonBody,
    principal: garageAuth.principal, journalFile: r4Data + 'corevo-r4-operations.json',
    configStore: r4Config.createRevisionStore({path: r4Data + 'corevo-r4-layout.json',validate:r4Config.validateLayout}),
    signageStore: r4Config.createRevisionStore({path: r4Data + 'corevo-r4-signage.json',
        validate:r4Config.signageValidator({enabledSources:['sales','clock','weather'],assetIds:[],sceneIds:[]})}),
    readTemperature: function () { return readTelemetry().soctemp_c; }
});
http.createServer(function (req, res) {""")
    main = replace_once(main, "try { a=ComponentActions.validate(p,d.apps); }",
                        "try { packagePolicy.legacyGuard(p,d.apps); a=ComponentActions.validate(p,d.apps); }")
    main = replace_once(main, "catch(e) { e.statusCode=400;throw e; }",
                        "catch(e) { e.statusCode=e.statusCode||400;throw e; }")
    main = replace_once(main, "var capability=ComponentActions.availability(row,d.apps,TOGGLE_IDS).toggle;",
                        "packagePolicy.legacyGuard({action:'toggle',appId:id},d.apps);var capability=ComponentActions.availability(row,d.apps,TOGGLE_IDS).toggle;")
    main = replace_once(main, "        agentExecute(cmd, 10000).then(function (r) {",
                        """        var disconnected = false;
        res.on('close', function() { disconnected = true; });
        agentExecute(cmd, 10000, {kind:'interactive',waitMs:1500,cancelled:function(){return disconnected;}}).then(function (r) {""")
    main = replace_once(main, "return agentExecute(command,10000).then(function(r){if(r.exit_code||r.timed_out)throw new Error(r.stderr||'native action failed');",
                        "return agentExecute(command,10000,{kind:'interactive',waitMs:1500}).then(function(r){if(r.exit_code||r.timed_out)throw new Error(r.stderr||'native action failed');")
    main = replace_once(main, """    // The key that opens Garage Home (Home) also wakes Samsung's Home: close it behind us.
    if(actions.some(function(a){return a.type==='launch'&&/^GarageHome\\./.test(a.appId||'');}))require('./garage-autostart.js').homeGuard(agentExecute);
""", '')
    main = replace_once(main, "    execute: agentExecute, powerState:", """    execute: function (cmd, timeout) {
        return agentExecute(cmd, timeout, {kind:'interactive',waitMs:1500});
    }, powerState:""")
    main = replace_once(main, "    if (req.method === 'POST' && url === '/tv-settings') {",
                        """    if (req.method === 'POST' && url === '/components/action' && garageAuth.tvApp(req)) {
        return serveJson(res,{error:'Use revision-bound Corevo app actions'},409);
    }
    if (req.method === 'POST' && url === '/tv-settings') {""")
    auth = replace_once(auth, "module.exports = {gate: gate,", """function principal(req) {
    var session = sessionOf(req);
    return session && originOk(req) ? 'paired-' + session.hash : null;
}

module.exports = {principal: principal, gate: gate,""")
    monitor = replace_once(monitor, "freeBytes:mem.MemFree===undefined?null:mem.MemFree,",
                           "freeBytes:mem.MemFree===undefined?null:mem.MemFree,cacheBytes:mem.Cached===undefined?null:mem.Cached,")
    monitor = replace_once(monitor, "stream.pending=this.execute(cmd,15000).then(",
                           "stream.pending=this.execute(cmd,15000,{kind:scope==='full'?'diagnostic':'normal',waitMs:6000}).then(")
    monitor = replace_once(monitor, "this.execute(UNITS_RUNNING,15000)",
                           "this.execute(UNITS_RUNNING,15000,{kind:'diagnostic',waitMs:6000})")
    monitor = replace_once(monitor, "self.execute(UNITS_FILES,60000)",
                           "self.execute(UNITS_FILES,60000,{kind:'diagnostic',waitMs:6000})")
    begin = autostart.index('function start(agentReady, launch, foreground, execute) {')
    end = autostart.index('// Leaving an app', begin)
    autostart = autostart[:begin] + """function start(agentReady, launch, foreground, execute) {
    var startupDone = false, pending = false, previous = null, checking = false, coldChecked = false;
    function observeBoot() {
        if (!execute || coldChecked || !agentReady()) return Promise.resolve();
        coldChecked = true;
        return execute('cat /proc/uptime', 3000).then(function (result) {
            var age = parseFloat(result.stdout);
            if (result.exit_code === 0 && !result.timed_out && age >= 0 && age <= 120)
                pending = true;
        }, function () {});
    }
    var timer = setInterval(function () {
        if (checking || !agentReady()) return;
        checking = true;
        if (!startupDone && execute) {
            startupDone = true;
            ensureSelfStart(execute).then(function () { return autorunOff(execute); });
        }
        observeBoot().then(function () {
            return new Promise(function (resolve) {
                var timeout = setTimeout(function () { resolve(null); }, 3200);
                powerState(function (state) { clearTimeout(timeout); resolve(state); });
            });
        }).then(function (state) {
            if (state === 'on' && previous === 'standby') pending = true;
            if (state) previous = state;
            if (state !== 'on' || !pending || !foreground || !execute) return;
            pending = false;
            return execute(EXIT_CMD, 3000).then(function (r) {
                if (r.exit_code !== 0 || r.timed_out) return;
                var ids = String(r.stdout || '').trim().split('\\n').map(function (line) {
                    var m = /value = (.*?) \\(String\\)$/.exec(line); return m ? m[1] : null;
                });
                if (ids.length !== 2 || (ids[1] && ids[1] !== ids[0])) return;
                if (!TV_SIDE.test(ids[0]) && ids[0] !== 'org.tizen.welcome-mode') return;
                var full = 'memory/appfw/current_fullscreen_appid';
                var partial = 'memory/appfw/current_partial_appid';
                function unchanged(key, value) {
                    return '[ "$(vconftool get ' + key + ')" = "' + key + ', value = ' + value + ' (String)" ]';
                }
                var cmd = 'if ' + unchanged(full, ids[0]) + ' && ' + unchanged(partial, ids[1]) +
                    '; then /usr/bin/app_launcher -s ' + APP_ID + '; fi';
                return execute(cmd, 3000, {kind:'normal',waitMs:900});
            }, function () {});
        }).then(function () { checking = false; }, function () { checking = false; });
    }, POLL_MS);
    if (timer.unref) timer.unref();
    return timer;
}

""" + autostart[end:]
    output = {'service/main.js': main.encode('utf-8'), 'service/garage-auth.js': auth.encode('utf-8'),
              'service/system-monitor.js': monitor.encode('utf-8'), 'service/garage-autostart.js': autostart.encode('utf-8')}
    r3 = baseline['service/corevo-r3-settings.js'].decode('utf-8')
    r3 = replace_once(r3, "var URL = require('url').URL;", "var parseQuery = require('querystring').parse;")
    r3 = replace_once(r3, """            var categories;
            try { categories = new URL(req.url, 'http://localhost').searchParams.getAll('category'); }
            catch (error) { reply(res, 400, {error: 'Invalid settings URL'}); return true; }
            var category = categories.length === 0 ? 'picture' : categories.length === 1 ? categories[0] : null;""", """            var category;
            try {
                if (typeof req.url !== 'string' || req.url.length > 4096 || req.url.charAt(0) !== '/') throw new Error('Invalid URL');
                var queryIndex = req.url.indexOf('?');
                var query = parseQuery(queryIndex < 0 ? '' : req.url.slice(queryIndex + 1), '&', '=', {maxKeys: 12});
                category = query.category === undefined ? 'picture' : query.category;
            }
            catch (error) { reply(res, 400, {error: 'Invalid settings URL'}); return true; }""")
    output['service/corevo-r3-settings.js'] = r3.encode('utf-8')
    for module in MODULES:
        output['service/' + module] = (RUNTIME / module).read_bytes()
    output['service/r4-config.js'] = (RUNTIME.parent / 'remote/r4-config.js').read_bytes()
    return output
