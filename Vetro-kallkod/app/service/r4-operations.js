'use strict';

var crypto = require('crypto');
var fs = require('fs');

function createStore(file, now) {
    var rows = [];
    var disabled = false;
    var retentionMs = 24 * 60 * 60000;
    try {
        var data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(data) || data.length > 128) throw new Error('Invalid operation history');
        rows = data.filter(function (row) {
            return row && /^[a-f0-9]{24}$/.test(row.operationId) && typeof row.createdAt === 'number' &&
                typeof row.principal === 'string' && typeof row.key === 'string' && typeof row.digest === 'string';
        }).map(function (row) {
            if (row.status === 'submitted') row.status = 'outcome_unknown';
            if (row.status === 'queued') row.status = 'expired';
            return row;
        });
    } catch (error) {
        if (error.code !== 'ENOENT') disabled = true;
    }

    function persist() {
        if (disabled) throw new Error('Operation journal unavailable');
        var temp = file + '.' + crypto.randomBytes(8).toString('hex') + '.new';
        var body = Buffer.from(JSON.stringify(rows), 'utf8');
        var fd = fs.openSync(temp, 'wx', 384);
        try {
            try {
                var offset = 0;
                while (offset < body.length) {
                    var bytes = fs.writeSync(fd, body, offset, body.length - offset, null);
                    if (!bytes) throw new Error('Operation journal write incomplete');
                    offset += bytes;
                }
                fs.fsyncSync(fd);
            } finally { fs.closeSync(fd); }
            fs.renameSync(temp, file);
        } catch (error) {
            try { fs.unlinkSync(temp); } catch (missing) { /* Previous journal stays intact. */ }
            throw error;
        }
    }

    function publicRow(row) {
        return {operationId: row.operationId, appId: row.appId, status: row.status,
            code: row.code || null, createdAt: row.createdAt, updatedAt: row.updatedAt};
    }

    function existing(principal, key, digest) {
        var match = rows.find(function (row) { return row.principal === principal && row.key === key; });
        if (!match) return null;
        if (match.digest !== digest) return {conflict: true};
        return {row: publicRow(match)};
    }

    function add(principal, request, digest) {
        var time = now();
        rows = rows.filter(function (row) { return time - row.createdAt < retentionMs ||
            row.status === 'outcome_unknown' || row.status === 'submitted'; });
        if (rows.length >= 128) throw new Error('Operation journal is full');
        var row = {operationId: crypto.randomBytes(12).toString('hex'), key: request.idempotencyKey, digest: digest,
            principal: principal, appId: request.appId, status: 'queued', createdAt: time, updatedAt: time};
        rows.push(row);
        try { persist(); } catch (error) { rows.pop(); throw error; }
        return row;
    }

    function update(row, status, code) {
        row.status = status;
        row.code = code;
        row.updatedAt = now();
        try { persist(); }
        catch (error) {
            disabled = true;
            row.status = 'outcome_unknown';
            row.code = 'journal-unavailable';
            throw error;
        }
        return publicRow(row);
    }

    function unresolved(appId) {
        return rows.find(function (row) { return row.appId === appId &&
            ['submitted','outcome_unknown'].indexOf(row.status) !== -1; });
    }

    function lookup(principal, operationId) {
        var row = rows.find(function (entry) { return entry.principal === principal && entry.operationId === operationId; });
        return row || null;
    }

    return {existing: existing, add: add, update: update, view: publicRow, unresolved: unresolved, lookup: lookup};
}

module.exports = {createStore: createStore};
