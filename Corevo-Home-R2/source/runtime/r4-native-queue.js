'use strict';

function monotonic() {
    var elapsed = process.hrtime();
    return elapsed[0] * 1000 + elapsed[1] / 1000000;
}

function fault(code) {
    var error = new Error(code === 'busy' ? 'TV command queue is busy' : 'TV command expired before dispatch');
    error.code = code;
    return error;
}

function createQueue(execute, options) {
    options = options || {};
    var now = options.clock || monotonic;
    var queue = [];
    var history = [];
    var running = false;
    var scheduled = false;
    var totals = {submitted: 0, expired: 0, cancelled: 0, coalesced: 0, busy: 0};

    function putHistory(entry, start, phase) {
        history.push({kind: entry.kind, phase: phase, queue_wait_ms: Math.max(0, Math.round(start - entry.at)),
            execution_ms: phase === 'expired' || phase === 'cancelled' ? null : Math.max(0, Math.round(now() - start)),
            deadline_ms: entry.deadline - entry.at});
        if (history.length > 64) history.shift();
    }

    function schedule() {
        if (running || scheduled || !queue.length) return;
        scheduled = true;
        setImmediate(function () { scheduled = false; next(); });
    }

    function next() {
        if (running || !queue.length) return;
        var index = queue.findIndex(function (item) { return item.kind === 'interactive'; });
        var entry = queue.splice(index < 0 ? 0 : index, 1)[0];
        var start = now();
        if (start >= entry.deadline) {
            putHistory(entry, start, 'expired');
            totals.expired++;
            entry.reject(fault('expired'));
            schedule();
            return;
        }
        if (entry.cancelled && entry.cancelled()) {
            putHistory(entry, start, 'cancelled');
            totals.cancelled++;
            entry.reject(fault('cancelled'));
            schedule();
            return;
        }
        running = true;
        totals.submitted++;
        Promise.resolve().then(function () { return execute(entry.command, entry.timeout); }).then(function (result) {
            putHistory(entry, start, result && result.timed_out ? 'outcome_unknown' : 'completed');
            entry.resolve(result);
        }, function (error) {
            putHistory(entry, start, 'outcome_unknown');
            entry.reject(error);
        }).then(function () { running = false; schedule(); });
    }

    function submit(command, timeout, control) {
        control = control || {};
        var kind = control.kind || 'normal';
        if (control.readKey && !control.cancelled) {
            var prior = queue.find(function (entry) { return entry.readKey === control.readKey; });
            if (prior) { totals.coalesced++; return prior.promise; }
        }
        if (queue.length >= 16 || (kind === 'interactive' && queue.filter(function (entry) { return entry.kind === kind; }).length >= 4)) {
            totals.busy++;
            return Promise.reject(fault('busy'));
        }
        var at = now();
        var entry = {command: command, timeout: timeout || 30000, kind: kind, readKey: control.readKey,
            at: at, deadline: at + (control.waitMs || (kind === 'interactive' ? 2000 : 15000)), cancelled: control.cancelled};
        entry.promise = new Promise(function (resolve, reject) { entry.resolve = resolve; entry.reject = reject; });
        queue.push(entry);
        schedule();
        return entry.promise;
    }

    return {submit: submit, stats: function () {
        return {pending: queue.length, running: running, totals: Object.assign({}, totals), history: history.slice()};
    }};
}

module.exports = {createQueue: createQueue};
