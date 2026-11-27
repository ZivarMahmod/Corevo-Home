'use strict';

var crypto = require('crypto');
var FRESH_MS = 4000;
var POLL_MS = 2000;
var MAX_GAP_MS = 6500;
var COOLDOWN_MS = 120000;
var DEFAULT_SECONDS = 120;
var FOCUS_RETRY_MS = 10000;
var QUEUE_LIMIT = 16;
var ID = /^[A-Za-z0-9_.-]{1,180}$/;
var MODES = ['auto', 'keep', 'manual'];
var SECONDS = [30, 60, 120, 300];
var FOREGROUND_COMMAND = 'cat /proc/sys/kernel/random/boot_id && ' +
    'vconftool get memory/appfw/current_fullscreen_appid && ' +
    'vconftool get memory/appfw/current_partial_appid; ' +
    'vconftool get memory/system/source_type 2>/dev/null || true';
var APP_STATUS_COMMAND = "aul_test getallappstatus 2>&1 && printf '\\nCOREVO_READ_END\\n'";
var REQUIRED = /^(?:vetrotvapp|GarageHome|GaragePlay|CorevoHome|COREVOHOME|org\.tizen\.(?:tv-viewer|menu)|com\.samsung\.tv\.(?:csfs|coba|multiscreen|quickpanel))(?:\.|$)/i;

function monotonicNow() {
    var time = process.hrtime();
    return time[0] * 1000 + time[1] / 1000000;
}

function createForegroundReader(execute, powerState) {
    return function () {
        var startedAt = Date.now();
        return Promise.all([
            execute(FOREGROUND_COMMAND, FRESH_MS),
            new Promise(function (resolve) { powerState(resolve); })
        ]).then(function (results) {
            var shell = results[0];
            if (!shell || shell.exit_code !== 0 || shell.timed_out) throw new Error('Foreground read unavailable');
            var lines = String(shell.stdout || '').trim().split(/\r?\n/);
            var bootId = lines.shift();
            var values = lines.map(function (line) { return /value\s*=\s*(.*?)\s*\(String\)\s*$/.exec(line); }).filter(Boolean);
            if (!/^[a-f0-9-]{36}$/i.test(bootId) || values.length !== 2) throw new Error('Foreground read incomplete');
            function id(value) { return value.replace(/^['"]|['"]$/g, ''); }
            var full = id(values[0][1]);
            var partial = id(values[1][1]);
            if (!ID.test(full) || (partial && !ID.test(partial))) throw new Error('Unknown foreground value');
            var source = lines.map(function (line) { return /memory\/system\/source_type,\s*value\s*=\s*(-?\d+)\s*\(Int32\)/.exec(line); }).filter(Boolean);
            return {bootId: bootId, powerState: results[1], fullAppId: full, partialAppId: partial === full ? '' : partial,
                sourceType: source.length === 1 ? Number(source[0][1]) : null, observedAt: startedAt};
        });
    };
}

function createAppStatusReader(execute) {
    return function () {
        var startedAt = Date.now();
        return execute(APP_STATUS_COMMAND, FRESH_MS).then(function (result) {
            if (!result || result.exit_code !== 0 || result.timed_out) throw new Error('App status read unavailable');
            var rows = [];
            var output = String(result.stdout || '');
            if (!/COREVO_READ_END\s*$/.test(output)) throw new Error('App status read incomplete');
            var pattern = /pid:\s*(\d+)\s+appid:\s*([A-Za-z0-9_.-]+)[^=]*?status:\s*(\d+)/g;
            var value;
            while ((value = pattern.exec(output))) rows.push({pid: +value[1], id: value[2]});
            if (!rows.length || rows.length !== (output.match(/\bappid:/g) || []).length) throw new Error('App status read incomplete');
            return {rows: rows, observedAt: startedAt};
        });
    };
}

function fault(code, message) {
    var error = new Error(message);
    error.code = code;
    error.statusCode = code === 'invalid_request' ? 400 : 409;
    return error;
}

function validPolicy(mode, seconds) {
    return MODES.indexOf(mode) !== -1 && SECONDS.indexOf(seconds) !== -1;
}

function createLifecycle(options) {
    var wall = options.now || Date.now;
    var now = options.monotonicNow || monotonicNow;
    var manualIds = (options.manualIds || []).slice();
    var autoIds = (options.autoIds || []).slice();
    var policies = Object.create(null);
    var timers = Object.create(null);
    var focusInstances = Object.create(null);
    var cooldowns = Object.create(null);
    var closing = Object.create(null);
    var outcomes = Object.create(null);
    var previous = null;
    var lastTick = null;
    var lastFocusRead = null;
    var current = null;
    var revisionKey = null;
    var version = 0;
    var launchGeneration = 0;
    var runId = crypto.randomBytes(8).toString('hex');
    var queue = Promise.resolve();
    var pending = 0;
    var runningRead = null;
    var started = false;
    var enabled = false;
    var timer = null;

    Object.keys(options.policies || {}).forEach(function (id) {
        var entry = options.policies[id];
        if (manualIds.indexOf(id) >= 0 && entry && validPolicy(entry.mode, entry.seconds)) policies[id] = entry;
    });

    function activePolicy(id) {
        return policies[id] || {mode: autoIds.indexOf(id) >= 0 ? 'auto' : 'manual', seconds: DEFAULT_SECONDS};
    }
    function activeAuto(id) {
        return !!options.readMedia && autoIds.indexOf(id) >= 0 && activePolicy(id).mode === 'auto' &&
            (!options.watchApp || options.watchApp(id));
    }
    function automaticContext(fg) {
        return fg && typeof fg.sourceType === 'number' && isFinite(fg.sourceType) && fg.sourceType >= 0 &&
            (!options.allowContext || options.allowContext(fg));
    }
    function serialize(work) {
        if (pending >= QUEUE_LIMIT) return Promise.reject(fault('busy', 'App control queue is busy'));
        pending++;
        var result = queue.then(work);
        queue = result.then(function () { pending--; }, function () { pending--; });
        return result;
    }
    function safe(work) { return Promise.resolve().then(work).catch(function () { return null; }); }
    function fresh(time, maxAge) { return typeof time === 'number' && wall() >= time && wall() - time <= (maxAge || FRESH_MS); }
    function foregroundKnown(fg) {
        return fg && fg.powerState === 'on' && fresh(fg.observedAt) && typeof fg.bootId === 'string' && fg.bootId &&
            ID.test(fg.fullAppId || '') && typeof fg.partialAppId === 'string' && (!fg.partialAppId || ID.test(fg.partialAppId));
    }
    function sameInstance(a, b) {
        return !!a && !!b && a.bootId === b.bootId && a.pid === b.pid && String(a.startTicks) === String(b.startTicks);
    }
    function observedMemoryDelta(before, after) {
        if (!before || !after || !before.memory || !after.memory || before.bootId !== after.bootId || before.ts >= after.ts) return null;
        var a = before.memory.availableBytes;
        var b = after.memory.availableBytes;
        if (typeof a !== 'number' || typeof b !== 'number' || !isFinite(a) || !isFinite(b) || a < 0 || b < 0) return null;
        return {beforeAvailableBytes: a, afterAvailableBytes: b, deltaAvailableBytes: b - a,
            beforeSampleAt: before.ts, afterSampleAt: after.ts};
    }
    function isForeground(id, fg) { return fg.fullAppId === id || fg.partialAppId === id; }
    function report(result) {
        if (!options.onDecision) return;
        try { options.onDecision(result); } catch (error) { /* diagnostics cannot change a safety decision */ }
    }

    function observe(fg) {
        var observed = now();
        var gap = lastTick !== null && (observed < lastTick || observed - lastTick > MAX_GAP_MS);
        var old = previous;
        var bootChanged = old && fg && old.bootId !== fg.bootId;
        lastTick = observed;
        if (gap || bootChanged || !foregroundKnown(fg)) {
            timers = Object.create(null);
            focusInstances = Object.create(null);
            old = null;
        }
        if (bootChanged) {
            cooldowns = Object.create(null);
            outcomes = Object.create(null);
        }
        if (!foregroundKnown(fg)) {
            previous = null;
            return null;
        }
        if (fg.partialAppId || !automaticContext(fg)) {
            timers = Object.create(null);
            focusInstances = Object.create(null);
        }
        delete timers[fg.fullAppId];
        previous = fg;
        if (old && automaticContext(old) && automaticContext(fg) && !old.partialAppId && !fg.partialAppId &&
            old.fullAppId !== fg.fullAppId && activeAuto(old.fullAppId)) {
            return {id: old.fullAppId, since: observed, bootId: fg.bootId, generation: launchGeneration};
        }
        return null;
    }

    function byApp(processes) {
        var groups = Object.create(null);
        processes.forEach(function (process) {
            if (typeof process.appId !== 'string' || !ID.test(process.appId) || process.kernel) return;
            if (!groups[process.appId]) groups[process.appId] = [];
            groups[process.appId].push(process);
        });
        return groups;
    }

    function instanceFor(id, members, bootId) {
        var pids = members.map(function (p) { return p.pid; });
        var parents = members.filter(function (p) { return pids.indexOf(p.ppid) === -1; });
        if (parents.length !== 1 || !bootId) return null;
        var root = parents[0];
        if (!(root.pid > 0) || !/^\d+$/.test(String(root.startTicks)) || root.state === 'Z' || root.state === 'X') return null;
        return {id: id, bootId: bootId, pid: root.pid, startTicks: root.startTicks};
    }

    function mediaFor(id, fg, instance) {
        if (!options.readMedia || !instance || !foregroundKnown(fg)) return Promise.resolve('unknown');
        return safe(function () { return options.readMedia(id, fg, instance); }).then(function (reading) {
            if (!reading || !fresh(reading.observedAt) || !sameInstance(reading.instance, instance)) return 'unknown';
            return ['inactive', 'active'].indexOf(reading.state) >= 0 ? reading.state : 'unknown';
        });
    }

    function collect(fg, departure, force, generation) {
        return Promise.all([
            safe(options.readApps),
            safe(function () { return options.readMonitor('full', !!force); })
        ]).then(function (values) {
            var registry = values[0];
            var snapshot = values[1];
            var groups = snapshot && Array.isArray(snapshot.processes) ? byApp(snapshot.processes) : null;
            var registryKnown = registry && !registry.registryError && Array.isArray(registry.apps);
            var maxAge = force ? FRESH_MS : 18000;
            var coherent = !!(registryKnown && groups && foregroundKnown(fg) && fresh(snapshot.ts, maxAge) && fg.bootId === snapshot.bootId &&
                generation === launchGeneration);
            var apps = registry && Array.isArray(registry.apps) && groups ? registry.apps.filter(function (app) {
                return app && typeof app.appId === 'string' && app.show === true && groups[app.appId] &&
                    !/^(?:svcapp|service)$/i.test(app.component || '');
            }) : [];
            return Promise.all(apps.map(function (app) {
                var id = app.appId;
                var members = groups[id];
                var instance = instanceFor(id, members, snapshot.bootId);
                var allowed = !!(coherent && instance && app.system === false && app.protected === false && app.disabled === false &&
                    !REQUIRED.test(id) && !REQUIRED.test(app.packageId || '') && manualIds.indexOf(id) >= 0);
                return (allowed ? mediaFor(id, fg, instance) : Promise.resolve('unknown')).then(function (media) {
                    return {app: app, id: id, instance: instance, allowed: allowed, media: media, members: members};
                });
            })).then(function (rows) {
                coherent = coherent && foregroundKnown(fg) && fresh(snapshot.ts, maxAge) && generation === launchGeneration;
                if (!coherent) timers = Object.create(null);
                var result = {coherent: coherent, groups: groups, registryKnown: registryKnown, rows: rows, fg: fg,
                    snapshot: snapshot, generation: generation};
                if (coherent) {
                    var time = now();
                    if (activeAuto(fg.fullAppId) && !fg.partialAppId && automaticContext(fg)) {
                        var focused = rows.filter(function (row) { return row.id === fg.fullAppId; })[0];
                        if (focused && focused.allowed) focusInstances[focused.id] = focused.instance;
                    }
                    Object.keys(timers).forEach(function (id) {
                        var row = rows.filter(function (item) { return item.id === id; })[0];
                        if (!row || !sameInstance(row.instance, timers[id].instance) || row.media !== 'inactive' ||
                            isForeground(id, fg) || fg.partialAppId || !automaticContext(fg) || !activeAuto(id)) delete timers[id];
                    });
                    if (departure && time - departure.since <= FRESH_MS && !fg.partialAppId && departure.bootId === fg.bootId && departure.generation === launchGeneration &&
                        !cooldowns[departure.id]) {
                        var candidate = rows.filter(function (row) { return row.id === departure.id; })[0];
                        if (candidate && candidate.allowed && sameInstance(candidate.instance, focusInstances[candidate.id]) &&
                            candidate.media === 'inactive' && !isForeground(candidate.id, fg)) {
                            timers[candidate.id] = {instance: candidate.instance, since: departure.since,
                                until: departure.since + activePolicy(candidate.id).seconds * 1000};
                            report({appId: candidate.id, status: 'grace-started', since: departure.since,
                                seconds: activePolicy(candidate.id).seconds});
                        }
                    }
                    if (departure) delete focusInstances[departure.id];
                }
                return result;
            });
        });
    }

    function refresh(force) {
        var generation = launchGeneration;
        return safe(options.readForeground).then(function (fg) {
            var departure = observe(fg);
            return collect(fg, departure, force || !!departure, generation).then(function (data) {
                if (force && (!data.snapshot || !fresh(data.snapshot.ts))) timers = Object.create(null);
                return data;
            });
        });
    }

    function publicResult(data) {
        var time = now();
        var apps = data.rows.map(function (row) {
            var id = row.id;
            var active = data.coherent && isForeground(id, data.fg);
            var remaining = data.coherent && timers[id] ? Math.max(0, Math.ceil(timers[id].until - time)) : null;
            var policy = activePolicy(id);
            var reason = !data.coherent ? 'foreground-unknown' : !row.allowed ? 'system-protection' :
                row.media === 'active' ? 'media-active' : row.media !== 'inactive' ? 'media-unknown' :
                policy.mode === 'keep' || autoIds.indexOf(id) < 0 ? 'automatic-protection' : null;
            var state = !data.coherent || !row.instance ? 'unknown' : active ? 'foreground' :
                closing[id] ? 'closing' : remaining !== null ? 'background-grace' :
                outcomes[id] === 'stop-unconfirmed' ? 'stop-unconfirmed' :
                !row.allowed || policy.mode === 'keep' ? 'protected' : row.media !== 'inactive' ? 'protected-media' : 'background';
            var result = {
                id: id, name: row.app.name || id, state: state,
                rssKb: row.members.every(function (p) { return typeof p.rssBytes === 'number' && isFinite(p.rssBytes); }) ?
                    Math.round(row.members.reduce(function (sum, p) { return sum + p.rssBytes; }, 0) / 1024) : null,
                media: data.coherent ? row.media : 'unknown', remainingMs: remaining,
                canClose: !!(data.coherent && row.allowed && !active && !data.fg.partialAppId && !closing[id] && !cooldowns[id]),
                canAuto: !!(data.coherent && row.allowed && autoIds.indexOf(id) >= 0 && row.media === 'inactive'),
                mode: policy.mode, seconds: policy.seconds,
                iconUrl: row.app.iconUrl || (row.app.iconPath ? '/apps/icon?appId=' + encodeURIComponent(id) : null),
                reason: reason
            };
            if (outcomes[id]) result.lastClose = outcomes[id];
            return result;
        }).sort(function (a, b) { return a.id.localeCompare(b.id); });
        var instances = data.rows.map(function (row) { return row.instance; }).sort(function (a, b) {
            return (a ? a.id : '').localeCompare(b ? b.id : '');
        });
        var key = JSON.stringify([data.coherent, data.fg && data.fg.bootId, data.fg && data.fg.fullAppId,
            data.fg && data.fg.partialAppId, instances, launchGeneration, apps.map(function (app) {
                return [app.id, app.state, app.media, app.canClose, app.canAuto, app.mode, app.seconds, app.lastClose || null];
            })]);
        if (key !== revisionKey) {
            version++;
            revisionKey = key;
        }
        current = {revision: runId + '-' + version, status: data.coherent ? 'fresh' : 'unknown',
            sampleAt: data.snapshot && data.snapshot.ts || null, rssDefinition: 'App process RSS sum includes shared pages', apps: apps};
        return current;
    }

    function expireCooldowns() {
        var time = now();
        Object.keys(cooldowns).forEach(function (id) { if (time >= cooldowns[id]) delete cooldowns[id]; });
    }

    function checked(request) {
        expireCooldowns();
        if (!request || !current || request.revision !== current.revision) return Promise.reject(fault('stale_revision', 'Refresh the running app list'));
        return refresh(true).then(function (data) {
            var result = publicResult(data);
            if (result.revision !== request.revision) throw fault('stale_revision', 'App state changed, refresh the running app list');
            if (!data.coherent) throw fault('state_unknown', 'Foreground or process state unavailable');
            return data;
        });
    }

    function eligible(data, id, reason, confirmMedia) {
        var row = data.rows.filter(function (item) { return item.id === id; })[0];
        if (!data.coherent || !fresh(data.snapshot.ts) || !row || !row.allowed || isForeground(id, data.fg) || data.fg.partialAppId || cooldowns[id]) return null;
        if (reason === 'inactive' && activePolicy(id).mode === 'keep') return null;
        if (reason === 'auto' && (!automaticContext(data.fg) || !activeAuto(id) || !timers[id] || now() < timers[id].until ||
            !sameInstance(row.instance, timers[id].instance))) return null;
        if (row.media !== 'inactive' && (reason !== 'manual' || confirmMedia !== true)) return null;
        return row;
    }

    function stop(data, id, reason, confirmMedia) {
        var candidate = eligible(data, id, reason, confirmMedia);
        if (!candidate) return Promise.resolve({appId: id, status: 'protected'});
        var generation = launchGeneration;
        var guardPassed = false;
        var beforeStop = null;
        function guard() {
            return refresh(true).then(function (freshData) {
                var row = eligible(freshData, id, reason, confirmMedia);
                guardPassed = !!row && generation === launchGeneration && sameInstance(row.instance, candidate.instance);
                if (guardPassed) {
                    beforeStop = freshData.snapshot;
                    cooldowns[id] = now() + COOLDOWN_MS;
                    delete timers[id];
                }
                return guardPassed;
            });
        }
        guard.expected = candidate.instance;
        guard.valid = function () { return guardPassed && generation === launchGeneration; };
        closing[id] = true;
        return safe(function () { return options.stopApp(id, guard); }).then(function (ack) {
            if (!guardPassed) return {appId: id, status: 'changed-before-stop'};
            return Promise.all([refresh(true), options.readAppStatus ? safe(options.readAppStatus) : null]).then(function (checks) {
                var after = checks[0];
                var statusRead = checks[1];
                var status = 'stop-unconfirmed';
                var available = after.groups && after.registryKnown && after.snapshot.bootId === candidate.instance.bootId && fresh(after.snapshot.ts);
                var observed = available && after.groups[id];
                var appState = statusRead && fresh(statusRead.observedAt) && Array.isArray(statusRead.rows) && statusRead.rows.length;
                var appStillRunning = appState && statusRead.rows.some(function (row) { return row.id === id; });
                if (available && after.coherent && appState && !observed && !appStillRunning && !isForeground(id, after.fg)) status = 'stopped';
                var instance = observed && instanceFor(id, observed, after.snapshot.bootId);
                if (instance && !sameInstance(candidate.instance, instance)) status = 'restarted-or-replaced';
                return {appId: id, status: status, accepted: ack !== null && ack !== false && (!ack || ack.ok !== false),
                    memoryDelta: available ? observedMemoryDelta(beforeStop, after.snapshot) : null};
            });
        }).then(function (result) {
            delete closing[id];
            outcomes[id] = result.status;
            report(result);
            return result;
        });
    }

    function closeSet(request, reason) {
        return serialize(function () {
            return checked(request).then(function (data) {
                var ids = reason === 'manual' ? request.apps : data.rows.map(function (row) { return row.id; }).filter(function (id) {
                    return eligible(data, id, reason, false);
                });
                if (!Array.isArray(ids) || ids.length > 32 || ids.some(function (id) { return typeof id !== 'string' || !ID.test(id); })) {
                    throw fault('invalid_request', 'Provide a list of valid application IDs');
                }
                var results = [];
                return ids.filter(function (id, i) { return ids.indexOf(id) === i; }).reduce(function (chain, id) {
                    return chain.then(function () { return stop(data, id, reason, request.confirmMedia); }).then(function (result) { results.push(result); });
                }, Promise.resolve()).then(function () {
                    return refresh(false).then(function (freshData) {
                        return {results: results, revision: publicResult(freshData).revision};
                    });
                });
            });
        });
    }

    function tick() {
        expireCooldowns();
        var generation = launchGeneration;
        return safe(options.readForeground).then(function (fg) {
            var departure = observe(fg);
            var expired = Object.keys(timers).filter(function (id) { return now() >= timers[id].until; });
            var focusNeeded = foregroundKnown(fg) && automaticContext(fg) && !fg.partialAppId && activeAuto(fg.fullAppId) && !focusInstances[fg.fullAppId];
            var time = now();
            var focusDue = focusNeeded && (lastFocusRead === null || lastFocusRead.id !== fg.fullAppId ||
                time - lastFocusRead.at >= FOCUS_RETRY_MS);
            if (!departure && !expired.length && !focusDue) return null;
            if (focusDue) lastFocusRead = {id: fg.fullAppId, at: time};
            return collect(fg, departure, true, generation).then(function (data) {
                if (!expired.length) return publicResult(data);
                if (!enabled) {
                    var candidate = eligible(data, expired[0], 'auto', false);
                    delete timers[expired[0]];
                    var observation = {appId: expired[0], status: candidate ? 'observed-would-close' : 'observed-protected'};
                    report(observation);
                    publicResult(data);
                    return observation;
                }
                return stop(data, expired[0], 'auto', false).then(function (result) {
                    delete timers[expired[0]];
                    return refresh(false).then(function (freshData) { publicResult(freshData); return result; });
                });
            });
        });
    }

    function updateWatch() {
        var needed = started && autoIds.some(activeAuto);
        if (!needed) {
            if (timer) clearInterval(timer);
            timer = null;
            return;
        }
        if (timer) return;
        var tickPending = false;
        timer = setInterval(function () {
            if (tickPending) return;
            tickPending = true;
            serialize(tick).then(function () { tickPending = false; }, function () { tickPending = false; });
        }, POLL_MS);
        if (timer.unref) timer.unref();
    }

    function running() {
        if (!runningRead) {
            runningRead = serialize(function () { expireCooldowns(); return refresh(false).then(publicResult); }).then(function (data) {
                runningRead = null;
                return data;
            }, function (error) {
                runningRead = null;
                throw error;
            });
        }
        return runningRead;
    }

    return {
        running: running,
        close: function (request) { return closeSet(request, 'manual'); },
        closeInactive: function (request) { return closeSet(request, 'inactive'); },
        policy: function (request) {
            return serialize(function () {
                if (!request || typeof request.appId !== 'string' || !validPolicy(request.mode, request.seconds)) {
                    throw fault('invalid_request', 'Unknown app policy');
                }
                var id = request.appId;
                if (REQUIRED.test(id) || manualIds.indexOf(id) < 0 || (request.mode === 'auto' && autoIds.indexOf(id) < 0)) {
                    throw fault('policy_protected', 'App policy is protected');
                }
                return checked(request).then(function (data) {
                    var next = Object.assign(Object.create(null), policies);
                    next[id] = {mode: request.mode, seconds: request.seconds};
                    return Promise.resolve().then(function () { return options.savePolicies(next); }).then(function () {
                        policies = next;
                        delete timers[id];
                        updateWatch();
                        return publicResult(data);
                    });
                });
            });
        },
        noteLaunch: function (id) {
            launchGeneration++;
            if (typeof id === 'string') {
                delete timers[id];
                delete focusInstances[id];
                if (lastFocusRead && lastFocusRead.id === id) lastFocusRead = null;
            }
            current = null;
        },
        start: function () { started = true; updateWatch(); },
        enableAutomation: function () { enabled = true; updateWatch(); },
        refreshWatch: updateWatch,
        shutdown: function () {
            started = false;
            enabled = false;
            timers = Object.create(null);
            focusInstances = Object.create(null);
            lastFocusRead = null;
            previous = null;
            launchGeneration++;
            updateWatch();
        },
        tick: function () { return serialize(tick); }
    };
}

module.exports = {createLifecycle: createLifecycle, createForegroundReader: createForegroundReader,
    createAppStatusReader: createAppStatusReader};
