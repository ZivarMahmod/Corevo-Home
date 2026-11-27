'use strict';

var crypto = require('crypto');
var parseQuery = require('querystring').parse;
var appPolicy = require('./r4-app-policy');
var createResources = require('./resources').createResources;
var createStore = require('./r4-operations').createStore;

var CONTEXT = ['memory/appfw/current_fullscreen_appid', 'memory/appfw/current_partial_appid', 'memory/system/source_type'];
var BOOT_COMMAND = 'cat /proc/sys/kernel/random/boot_id';
var READ_CONTEXT = [BOOT_COMMAND].concat(CONTEXT.map(function (key) { return 'vconftool get ' + key; })).join(' && ');
var REVISION = /^[a-f0-9]{32}$/;
var KEY = /^[A-Za-z0-9_.:-]{12,90}$/;

function hash(value) { return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function output(result) {
    if (!result || result.exit_code !== 0 || result.timed_out) throw new Error('TV state unavailable');
    return String(result.stdout || '').trim();
}

function contextOf(text, at) {
    var lines = text.split(/\r?\n/);
    if (lines.length !== 4 || !/^[a-f0-9-]{36}$/.test(lines[0])) throw new Error('Incomplete TV context');
    function value(index, type) {
        var prefix = CONTEXT[index] + ', value = ';
        var suffix = ' (' + type + ')';
        var line = lines[index + 1];
        if (line.indexOf(prefix) !== 0 || line.slice(-suffix.length) !== suffix) throw new Error('Incomplete TV context');
        return line.slice(prefix.length, -suffix.length);
    }
    var full = value(0, 'String');
    var partial = value(1, 'String');
    var source = value(2, 'Int32');
    if (!appPolicy.ID.test(full) || (partial && !appPolicy.ID.test(partial)) || !/^-?\d+$/.test(source)) {
        throw new Error('Invalid TV context');
    }
    return {bootId: lines[0], foreground: full, partial: partial === full ? '' : partial,
        rawPartial: partial, sourceType: Number(source), observedAt: at};
}

function group(processes) {
    var found = Object.create(null);
    processes.forEach(function (process) {
        if (!process || typeof process.appId !== 'string' || !appPolicy.ID.test(process.appId) || process.kernel) return;
        if (!found[process.appId]) found[process.appId] = [];
        found[process.appId].push(process);
    });
    return found;
}

function instance(members) {
    var parents = members.filter(function (member) {
        return !members.some(function (candidate) { return candidate.pid === member.ppid; });
    });
    var row = parents.length === 1 ? parents[0] : null;
    return row && Number.isInteger(row.pid) && row.pid > 0 && /^\d+$/.test(String(row.startTicks)) &&
        ['Z', 'X', 'x'].indexOf(row.state) < 0 ? {pid: row.pid, ticks: String(row.startTicks)} : null;
}

function guardedStop(ctx, appId, leader, uptimeLimit) {
    // The package registry, sampled identity and validated app ID come from the
    // device. No request string becomes a command operand.
    function check(command, expected) { return '[ "$(' + command + ')" = \'' + expected + '\' ]'; }
    function property(key, value, type) { return check('vconftool get ' + key, key + ', value = ' + value + ' (' + type + ')'); }
    var processCheck = 'sed \'s/^.*) //\' /proc/' + leader.pid + '/stat 2>/dev/null | awk \'{ print $20 }\'';
    var lookup = '/usr/bin/app_launcher -S | awk \'$1 == "' + appId + '" && $2 == "(' + leader.pid + ')" { count++ } END { print count+0 }\'';
    var deadline = "awk -v limit=" + uptimeLimit.toFixed(2) + " 'NR==1 { exit !($1 <= limit) }' /proc/uptime";
    var tests = [check(BOOT_COMMAND, ctx.bootId), check(lookup, '1'), check(processCheck, leader.ticks),
        property(CONTEXT[2], ctx.sourceType, 'Int32'), property(CONTEXT[1], ctx.rawPartial, 'String'),
        property(CONTEXT[0], ctx.foreground, 'String'), deadline];
    return 'if ! ( ' + tests.join(' && ') + ' ); then echo skipped_changed; exit 0; fi\n' +
        'if /usr/bin/app_launcher -k ' + appId + ' >/dev/null 2>&1; then echo submitted; else echo outcome_unknown; fi';
}

function verifyArguments(body) {
    return !!body && typeof body.appId === 'string' && appPolicy.ID.test(body.appId) &&
        typeof body.revision === 'string' && REVISION.test(body.revision) && body.confirmMedia === true &&
        typeof body.idempotencyKey === 'string' && KEY.test(body.idempotencyKey);
}

function queryOf(url) {
    if (typeof url !== 'string' || url.length > 4096 || url.charAt(0) !== '/') throw new Error('Invalid URL');
    var index = url.indexOf('?');
    var query = parseQuery(index < 0 ? '' : url.slice(index + 1), '&', '=', {maxKeys: 12});
    return function (key) { return typeof query[key] === 'string' ? query[key] : null; };
}

function createRuntime(options) {
    // Local runtime identity is not a device-model compatibility assertion.
    var TARGET = typeof options.targetId === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(options.targetId) ? options.targetId : 'local-tv';
    var now = options.now || Date.now;
    var execute = options.execute;
    var resources = createResources({monitor: options.monitor, now: now, readTemperature: options.readTemperature});
    var store = createStore(options.journalFile, now);
    var runningRead = null;
    var busy = false;

    function power() {
        return new Promise(function (resolve) {
            var timer = setTimeout(function () { resolve(null); }, 3200);
            try { options.powerState(function (state) { clearTimeout(timer); resolve(state); }); }
            catch (error) { clearTimeout(timer); resolve(null); }
        });
    }

    function registry(refresh) {
        return options.inventory(!!refresh).then(function (result) {
            if (!result || result.registryError || !Array.isArray(result.apps)) throw new Error('App registry unavailable');
            return result.apps;
        });
    }

    function context(cancelled) {
        var at = now();
        var control = cancelled ? {kind: 'interactive', waitMs: 1700, cancelled: cancelled} : {kind: 'normal', waitMs: 2300, readKey: 'r4-context'};
        return Promise.all([execute(READ_CONTEXT, 4000, control), power()])
            .then(function (results) {
                if (results[1] !== 'on' || now() < at || now() - at > 3000) throw new Error('TV context unavailable');
                return contextOf(output(results[0]), at);
            });
    }

    function snapshot(cancelled) {
        return Promise.all([registry(false), resources.snapshot('full', false), context(cancelled)]).then(function (values) {
            var raw = values[0];
            var sampled = values[1];
            var ctx = values[2];
            var age = now() - sampled.ts;
            if (sampled.bootId !== ctx.bootId || age < 0 || age > 18000 || now() - ctx.observedAt > 3500) {
                throw new Error('TV context is stale');
            }
            var groups = group(sampled.processes);
            var policy = appPolicy.catalog(raw);
            var revisionBase = [ctx.bootId, ctx.foreground, ctx.rawPartial, ctx.sourceType];
            var apps = raw.filter(function (row) {
                return row.show === true && row.component !== 'svcapp' && row.system === false && groups[row.appId];
            }).map(function (row) {
                var members = groups[row.appId];
                var leader = instance(members);
                var foreground = row.appId === ctx.foreground || row.appId === ctx.partial;
                var stoppable = policy.actions(row).manualStop.allowed;
                var total = members.every(function (p) { return Number.isFinite(p.rssBytes); }) ?
                    Math.round(members.reduce(function (sum, p) { return sum + p.rssBytes; }, 0) / 1024) : null;
                return {id: row.appId, packageId: row.packageId, name: row.name || row.appId,
                    state: foreground ? 'foreground' : stoppable ? 'protected-media' : 'protected',
                    media: 'unknown', rssKb: total, remainingMs: null, canAuto: false, canClose: !!leader && stoppable && !foreground && !ctx.partial,
                    reason: stoppable ? 'media-unknown' : 'system-protection', mode: 'manual', seconds: 120,
                    iconUrl: row.iconPath ? '/apps/icon?appId=' + encodeURIComponent(row.appId) : null,
                    instanceKey: leader ? hash([ctx.bootId, row.appId, leader.pid, leader.ticks]).slice(0, 32) : null,
                    instance: leader};
            }).sort(function (a, b) { return a.id.localeCompare(b.id); });
            var revision = hash(revisionBase.concat(apps.map(function (row) { return [row.id, row.instance, row.canClose]; }))).slice(0, 32);
            return {context: ctx, revision: revision, apps: apps, sampleAt: sampled.ts};
        });
    }

    function running() {
        if (runningRead) return runningRead;
        runningRead = snapshot().then(function (result) {
            return {targetId: TARGET, status: 'fresh', revision: result.revision, sampleAt: result.sampleAt,
                apps: result.apps.map(function (row) { var item = Object.assign({}, row); delete item.instance; return item; }),
                policy: {active: false, enabled: false, eligible: 0, seconds: 120, contact: 'online',
                    location: null, unknown: result.apps.length,
                    protected: result.apps.filter(function (row) { return row.state === 'protected'; }).length,
                    reason: 'atomic-media-stop-unavailable'}};
        }).finally(function () { runningRead = null; });
        return runningRead;
    }

    function launchableApps() {
        return registry(false).then(function (rows) {
            var grouped = appPolicy.catalog(rows);
            var apps = rows.filter(function (row) { return row.show === true && grouped.lookup(row.appId) === row; })
                .map(function (row) {
                    var rules = grouped.actions(row);
                    var actions = {};
                    var reasons = {};
                    Object.keys(rules).forEach(function (key) {
                        actions[key] = rules[key].allowed;
                        reasons[key] = rules[key].reason;
                    });
                    return {appId: row.appId, packageId: row.packageId, name: row.name || row.appId, installed: true,
                        show: true, version: row.version || null, size: row.size || null, actions: actions, reasons: reasons};
                });
            return {status: 'fresh', targetId: TARGET, storeAppId: grouped.storeApp(), apps: apps, recovery: grouped.recovery()};
        });
    }

    function reconcile(op) {
        if (op.status !== 'outcome_unknown' || !op.instance || busy || now() - op.updatedAt < 10000) {
            return Promise.resolve(store.view(op));
        }
        busy = true;
        return recheck(op.appId, op.instance.bootId, op.instance).then(function (status) {
            // A new request requires a new revision. If the same instance is
            // still running after the native deadline, report readback rather
            // than asserting that the original command never ran.
            if (status === 'verified' || status === 'restarted' || status === 'still-running' || status === 'boot-changed') {
                return store.update(op, status === 'boot-changed' ? 'expired' : status,
                    status === 'still-running' ? 'same-instance-after-deadline' : status === 'boot-changed' ? 'boot-changed' : 'reconciled');
            }
            return store.view(op);
        }).catch(function () { return store.view(op); }).finally(function () { busy = false; });
    }

    function recheck(appId, bootId, leader) {
        return Promise.all([resources.snapshot('full', true), context()]).then(function (values) {
            var after = values[0];
            var currentContext = values[1];
            if (currentContext.bootId !== bootId) return 'boot-changed';
            if (after.bootId !== bootId || now() - after.ts > 4000 || now() < after.ts) return 'outcome_unknown';
            var runningApps = group(after.processes);
            if (!runningApps[appId]) {
                return execute('/usr/bin/app_launcher -S', 3000, {kind: 'interactive', waitMs: 1700})
                    .then(function (result) {
                        var text = output(result);
                        if (!/appId\s*\(PID\)/.test(text)) return 'outcome_unknown';
                        return text.split(/\r?\n/).some(function (line) { return line.trim().split(/\s+/)[0] === appId; }) ?
                            'outcome_unknown' : 'verified';
                    });
            }
            var current = instance(runningApps[appId]);
            return !current ? 'outcome_unknown' : current.pid !== leader.pid || current.ticks !== leader.ticks ?
                'restarted' : 'still-running';
        });
    }

    function prepareStop(principal, body, cancelled) {
        var digest = hash([TARGET, body.appId, body.revision, body.confirmMedia]);
        var prior = store.existing(principal, body.idempotencyKey, digest);
        if (prior) return Promise.resolve(prior);
        if (busy) return Promise.resolve({busy: true});
        if (store.unresolved(body.appId)) return Promise.resolve({needsReconcile: true});
        busy = true;
        var at = now();
        var op;
        var dispatch = false;
        return Promise.resolve().then(function () {
            op = store.add(principal, body, digest);
            return snapshot(cancelled);
        }).then(function (sample) {
            var app = sample.apps.find(function (row) { return row.id === body.appId; });
            if (!app || !app.canClose || body.revision !== sample.revision) return store.update(op, 'skipped_changed', 'app-revision-changed');
            if (cancelled() || now() - at > 3500) return store.update(op, 'expired', 'stop-expired');
            return execute('cat /proc/uptime', 2000, {kind: 'interactive', waitMs: 1200, cancelled: cancelled}).then(function (native) {
                var uptime = /^(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?$/.exec(output(native));
                if (!uptime || now() - at > 3500 || cancelled()) return store.update(op, 'expired', 'stop-expired');
                op.instance = {bootId: sample.context.bootId, pid: app.instance.pid, ticks: app.instance.ticks};
                store.update(op, 'submitted');
                dispatch = true;
                var command = guardedStop(sample.context, app.id, app.instance, Number(uptime[1]) + 1);
                return execute(command, 4000, {kind: 'interactive', waitMs: 900}).then(function (result) {
                    var ack = output(result);
                    if (ack === 'skipped_changed') return store.update(op, 'skipped_changed', 'dispatch-context-changed');
                    if (ack !== 'submitted') return store.update(op, 'outcome_unknown', 'native-stop-unknown');
                    return recheck(app.id, sample.context.bootId, app.instance).then(function (status) {
                        var terminal = status === 'verified' || status === 'restarted' ? status : 'outcome_unknown';
                        return store.update(op, terminal, terminal === 'verified' ? null : 'instance-readback');
                    });
                });
            });
        }).catch(function (error) {
            if (!op) return {storeUnavailable: true};
            try {
                return {row: store.update(op, error.code === 'expired' || error.code === 'cancelled' ? 'expired' :
                    dispatch ? 'outcome_unknown' : 'rejected', 'tv-operation-incomplete')};
            } catch (failure) { return {row: store.view(op)}; }
        }).then(function (result) { return result.operationId ? {row: result} : result; })
            .finally(function () { busy = false; });
    }

    function reply(res, code, value) {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(code, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
            'X-Content-Type-Options': 'nosniff'});
        res.end(JSON.stringify(value));
    }

    function configRoute(req, res, store) {
        if (!store) { reply(res, 404, {error: 'Configuration is not installed', code: 'not-implemented'}); return; }
        function respond(work) {
            try { reply(res, 200, work()); }
            catch (error) {
                reply(res, error.statusCode || 503, {error: error.code || 'Configuration unavailable', code: error.code || 'configuration-unavailable'});
            }
        }
        if (req.method === 'GET') return respond(function () { return store.read(); });
        if (req.method !== 'POST') return reply(res, 405, {error: 'Method not allowed'});
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return reply(res, 415, {error: 'JSON required'});
        return options.readJsonBody(req, res, function (body) { respond(function () { return store.save(body); }); }, 65536);
    }

    function route(req, res, pathname) {
        if (['/corevo/r4/apps','/corevo/r4/running','/corevo/r4/stop','/corevo/r4/operations','/corevo/r4/resources','/corevo/r4/queue',
            '/corevo/r4/config','/corevo/r4/signage'].indexOf(pathname) < 0) return false;
        var origin = req.headers.origin;
        var peer = req.socket && req.socket.remoteAddress;
        var local = (origin === 'null' || origin === undefined) && /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(peer || '') &&
            (req.headers.host === '127.0.0.1:' + options.port || req.headers.host === 'localhost:' + options.port);
        var principal = local ? 'local-tv' : options.principal(req);
        if ((origin === 'null' && !local) || !principal) {
            reply(res, 403, {error: 'Paired TV access required', code: 'permission-required'}); return true;
        }
        if (origin === 'null') {
            res.setHeader('access-control-allow-origin', 'null');
            res.setHeader('vary', 'Origin');
        }
        var query;
        try { query = queryOf(req.url); }
        catch (error) { reply(res, 400, {error: 'Invalid URL'}); return true; }
        if (req.method === 'OPTIONS' && origin === 'null' && local) {
            res.writeHead(204, {'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type'});
            res.end();
        } else if (pathname === '/corevo/r4/config' || pathname === '/corevo/r4/signage') {
            configRoute(req, res, pathname === '/corevo/r4/config' ? options.configStore : options.signageStore);
        } else if (pathname === '/corevo/r4/stop' && req.method === 'POST') {
            if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
                reply(res, 415, {error: 'Content-Type application/json required'}); return true;
            }
            var closed = false;
            res.on('close', function () { closed = true; });
            options.readJsonBody(req, res, function (body) {
                if (!verifyArguments(body)) return reply(res, 400, {error: 'Expected appId, revision, confirmMedia and idempotencyKey'});
                prepareStop(principal, body, function () { return closed; }).then(function (result) {
                    if (result.conflict) return reply(res, 409, {error: 'Idempotency conflict', code: 'idempotency-conflict'});
                    if (result.busy) return reply(res, 409, {error: 'App action busy', code: 'busy'});
                    if (result.needsReconcile) return reply(res, 409, {error: 'Previous app stop requires readback', code: 'outcome-unknown'});
                    if (!result.row) return reply(res, 503, {error: 'App operation journal unavailable'});
                    reply(res, 200, result.row);
                });
            }, 1024);
        } else if (req.method === 'GET' && pathname !== '/corevo/r4/stop') {
            var work;
            if (pathname === '/corevo/r4/apps') work = launchableApps();
            if (pathname === '/corevo/r4/running') work = running();
            if (pathname === '/corevo/r4/resources') work = resources.read(query('scope') || 'summary', query('view'));
            if (pathname === '/corevo/r4/queue') work = Promise.resolve(options.queue.stats());
            if (pathname === '/corevo/r4/operations') {
                var found = store.lookup(principal, query('id'));
                if (!found) reply(res, 404, {error: 'Operation not found'});
                else reconcile(found).then(function (row) { reply(res, 200, row); });
                return true;
            }
            work.then(function (result) { reply(res, 200, result); }, function () {
                reply(res, 503, {status: 'unknown', code: 'tv-state-unavailable', error: 'Current TV state unavailable'});
            });
        } else {
            reply(res, 405, {error: 'Method not allowed'});
        }
        return true;
    }

    return {route: route};
}

module.exports = {createRuntime: createRuntime, guardedStop: guardedStop, contextOf: contextOf};
