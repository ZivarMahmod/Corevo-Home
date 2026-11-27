'use strict';

var SECOND = 1000;
var HISTORY_WINDOW = 300 * SECOND;
var STORAGE_MAX_AGE = 45 * SECOND;
var SOURCE = 'Vetro system-monitor';
var CADENCE = {home: 10 * SECOND, summary: 2500, full: 15 * SECOND};

function number(value) {
    return typeof value === 'number' && isFinite(value) && value >= 0 ? value : null;
}

function createResources(options) {
    var monitor = options.monitor;
    var now = options.now || Date.now;
    var leases = Object.create(null);
    var streams = {summary: {}, full: {}};
    var history = [];
    var historyBoot = null;
    var stopped = false;
    var active = null;

    function touch(view, scope, time) {
        Object.keys(leases).forEach(function (key) {
            if (leases[key].until <= time) delete leases[key];
        });
        if (typeof view !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(view)) return;
        if (!leases[view] && Object.keys(leases).length >= 32) return;
        leases[view] = {scope: scope, until: time + 2 * CADENCE[scope]};
    }

    function remember(snapshot) {
        if (!snapshot.bootId) return;
        if (snapshot.bootId !== historyBoot) {
            historyBoot = snapshot.bootId;
            history = [];
        }
        var time = snapshot.ts;
        if (history.length && time <= history[history.length - 1].sampleAt) return;
        var memory = snapshot.memory || {};
        var total = number(memory.totalBytes);
        var available = number(memory.availableBytes);
        if (total === null || available === null || available > total) return;
        history.push({sampleAt: time, totalBytes: total, availableBytes: available});
        history = history.filter(function (item) { return time - item.sampleAt <= HISTORY_WINDOW; }).slice(-151);
    }

    function render(sample, scope, stream, interval) {
        var d = sample || {};
        var m = d.memory || {};
        var time = now();
        var age = sample && time >= sample.ts ? time - sample.ts : null;
        var status = age === null ? 'unknown' : age > interval + SECOND || stream.failed ? 'stale' : 'fresh';
        var storageAge = d.storageTs && time >= d.storageTs ? time - d.storageTs : null;
        var total = number(m.totalBytes);
        var available = number(m.availableBytes);
        var result = {
            status: status,
            stale: status !== 'fresh',
            source: SOURCE,
            sampleAt: age === null ? null : sample.ts,
            ageMs: age,
            intervalMs: interval,
            memory: sample ? {
                totalBytes: total,
                availableBytes: available,
                usedBytes: total !== null && available !== null && total >= available ? total - available : null,
                definition: 'MemTotal - MemAvailable',
                cacheBytes: number(m.cacheBytes),
                cacheDefinition: 'Linux /proc/meminfo Cached',
                swapTotalBytes: number(m.swapTotalBytes),
                swapFreeBytes: number(m.swapFreeBytes)
            } : null,
            cpu: d.cpu ? {percent: number(d.cpu.percent), cores: d.cpu.cores || []} : null,
            cpuDefinition: 'Total across all online cores',
            processCpuDefinition: '100% per core',
            cpuScale: 'tv-total',
            processCpuScale: 'one-core',
            storage: d.storage || null,
            storageSampleAt: storageAge === null ? null : d.storageTs,
            storageStale: storageAge === null || storageAge > STORAGE_MAX_AGE,
            uptimeSeconds: number(d.uptimeSeconds),
            temperatures: sample && stream.temperatureAt === d.ts && stream.temperatures ? stream.temperatures : [],
            zram: d.zram || null,
            network: d.network || []
        };
        if (scope === 'full') {
            result.processes = Array.isArray(d.processes) ? d.processes.map(function (p) {
                return {name: p.name, appId: p.appId || null, pid: p.pid, rssBytes: number(p.rssBytes),
                    cpuPercent: number(p.cpuPercent), state: p.state || null, threads: number(p.threads), kernel: p.kernel === true};
            }) : null;
            result.processCount = number(d.processCount);
            result.threadsCount = result.processes && result.processes.every(function (p) { return p.threads !== null; }) ?
                result.processes.reduce(function (sum, p) { return sum + p.threads; }, 0) : null;
            result.processRssDefinition = 'RSS includes shared pages';
            result.history = history.filter(function (item) { return time >= item.sampleAt && time - item.sampleAt <= HISTORY_WINDOW; });
        }
        return result;
    }

    function sample(kind, interval, force) {
        var time = now();
        var stream = streams[kind];
        var cache = stream.sample;
        if (stopped) return Promise.reject(new Error('Resource collector is stopped'));
        if (stream.pending) {
            if (!force || stream.force) return stream.pending;
            return stream.pending.then(function () { return sample(kind, interval, true); });
        }
        if (!force && cache && time >= cache.ts && time - cache.ts < interval && !stream.failed) {
            return Promise.resolve(cache);
        }
        if (!force && stream.attemptAt !== undefined && time >= stream.attemptAt && time - stream.attemptAt < interval) {
            return Promise.resolve(cache);
        }
        stream.attemptAt = time;
        stream.force = force;
        var prior = active || Promise.resolve();
        stream.pending = prior.then(function () {
            if (stopped) throw new Error('Resource collector is stopped');
            return monitor.snapshot(kind, force);
        }).then(function (snapshot) {
            if (!snapshot || !number(snapshot.ts) || snapshot.ts > now() || !snapshot.memory || !snapshot.bootId ||
                (kind === 'full' && !Array.isArray(snapshot.processes))) throw new Error('Incomplete Vetro sample');
            Object.keys(streams).forEach(function (key) {
                var other = streams[key];
                if (other.sample && other.sample.bootId !== snapshot.bootId) {
                    other.sample = null;
                    other.attemptAt = undefined;
                }
            });
            stream.sample = snapshot;
            stream.failed = false;
            remember(snapshot);
            if (kind === 'full' && options.readTemperature) {
                var temp;
                try { temp = options.readTemperature(); } catch (error) { temp = null; }
                stream.temperatures = typeof temp === 'number' && isFinite(temp) ?
                    [{label: 'SoC', value: temp, unit: '°C', source: 'Vetro telemetry thermal sensor'}] : [];
                stream.temperatureAt = snapshot.ts;
            }
            return snapshot;
        }).catch(function () {
            stream.failed = true;
            return stream.sample;
        }).then(function (snapshot) {
            stream.pending = null;
            stream.force = false;
            return snapshot;
        });
        active = stream.pending.then(function () {}, function () {});
        var slot = active;
        slot.then(function () { if (active === slot) active = null; });
        return stream.pending;
    }

    function snapshot(kind, force) {
        if (kind !== 'summary' && kind !== 'full') return Promise.reject(new Error('Unsupported resource scope'));
        return sample(kind, CADENCE[kind], !!force).then(function (value) {
            if (!value || streams[kind].failed) throw new Error('Vetro sample unavailable');
            return value;
        });
    }

    function read(scope, view) {
        if (scope !== 'summary' && scope !== 'full' && scope !== 'home') return Promise.reject(new Error('Unsupported resource scope'));
        if (stopped) return Promise.reject(new Error('Resource collector is stopped'));
        var time = now();
        var interval = CADENCE[scope];
        var kind = scope === 'full' ? 'full' : 'summary';
        var stream = streams[kind];
        touch(view, scope, time);
        var full = streams.full.sample;
        if (kind === 'summary' && full && !streams.full.failed && (!stream.sample || full.ts > stream.sample.ts)) {
            if (time >= full.ts && time - full.ts < interval) return Promise.resolve(render(full, scope, streams.full, interval));
        }
        return sample(kind, interval, false).then(function (d) { return render(d, scope, stream, interval); });
    }

    function release(view) { if (typeof view === 'string') delete leases[view]; }

    function shutdown() {
        stopped = true;
        leases = Object.create(null);
        history = [];
    }

    return {read: read, snapshot: snapshot, release: release, shutdown: shutdown};
}

module.exports = {createResources: createResources};
