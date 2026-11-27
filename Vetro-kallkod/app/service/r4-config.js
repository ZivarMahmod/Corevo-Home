'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const Layout = {
    layoutId: ['tv', 'compact', 'business', 'gallery'],
    theme: ['light', 'dark', 'auto'],
    preset: ['mint', 'ocean', 'graphite', 'sand', 'forest', 'plum', 'amber', 'mono'],
    density: ['normal', 'compact'],
    textScale: ['normal', 'large']
};
const id = /^[A-Za-z0-9_.-]{1,120}$/;
const revision = /^(0|[a-f0-9]{32})$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const allowedSources = {
    sales: ['sales'], kiosks: ['sales'], chart: ['sales'], clock: ['clock'], weather: ['weather'],
    inventory: ['inventory'], calendar: ['calendar'], alerts: ['alerts']
};

function failure(status, code) {
    const error = new Error(code);
    error.status = error.statusCode = status;
    error.code = code;
    return error;
}

function requireValid(condition, code) {
    if (!condition) throw failure(400, code || 'invalid_layout');
}

function plain(value, keys) {
    requireValid(value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).every(key => keys.indexOf(key) !== -1));
}

function ids(value, max) {
    requireValid(Array.isArray(value) && value.length <= max && new Set(value).size === value.length &&
        value.every(item => typeof item === 'string' && id.test(item)));
    return value.slice();
}

function minute(value) { return Number.isInteger(value) && value >= 0 && value < 1440; }
function day(value) {
    if (typeof value !== 'string' || !date.test(value)) return false;
    const time = new Date(value + 'T00:00:00Z');
    return Number.isFinite(time.getTime()) && time.toISOString().slice(0, 10) === value;
}

function validateLayout(value) {
    plain(value, Object.keys(Layout).concat(['pinnedAppIds', 'favoriteControlIds', 'background', 'themeSchedule']));
    const layout = {};
    for (const key of Object.keys(Layout)) {
        requireValid(Layout[key].indexOf(value[key]) !== -1);
        layout[key] = value[key];
    }
    layout.pinnedAppIds = ids(value.pinnedAppIds, 30);
    layout.favoriteControlIds = ids(value.favoriteControlIds, 12);
    plain(value.background, ['id', 'dim']);
    requireValid(typeof value.background.id === 'string' && id.test(value.background.id) &&
        Number.isInteger(value.background.dim) && value.background.dim >= 0 && value.background.dim <= 85);
    layout.background = { id: value.background.id, dim: value.background.dim };
    plain(value.themeSchedule, ['start', 'end']);
    requireValid(minute(value.themeSchedule.start) && minute(value.themeSchedule.end) && value.themeSchedule.start !== value.themeSchedule.end);
    layout.themeSchedule = { start: value.themeSchedule.start, end: value.themeSchedule.end };
    return layout;
}

function signageValidator(options) {
    const extra = options.enabledSources || [];
    const assets = options.assetIds || [];
    const scenes = options.sceneIds || [];
    return function validateSignage(value) {
        plain(value, ['zones', 'playlist']);
        requireValid(Array.isArray(value.zones) && value.zones.length > 0 && value.zones.length <= 3 &&
            Array.isArray(value.playlist) && value.playlist.length <= 14, 'invalid_signage');
        const zones = value.zones.map(zone => {
            plain(zone, ['id', 'widget', 'sourceId', 'visibleFrom', 'visibleUntil', 'priority']);
            requireValid(typeof zone.id === 'string' && id.test(zone.id) && Number.isInteger(zone.priority) &&
                zone.priority >= 0 && zone.priority <= 9, 'invalid_signage_zone');
            const callbacks = ['inventory', 'calendar', 'alerts'].indexOf(zone.widget) !== -1;
            const sources = Object.prototype.hasOwnProperty.call(allowedSources, zone.widget) && allowedSources[zone.widget];
            requireValid(zone.widget === 'image' ? assets.indexOf(zone.sourceId) !== -1 :
                !!sources && sources.indexOf(zone.sourceId) !== -1 && (!callbacks || extra.indexOf(zone.widget) !== -1),
                'signage_source_unavailable');
            requireValid((zone.visibleFrom === undefined || minute(zone.visibleFrom)) &&
                (zone.visibleUntil === undefined || minute(zone.visibleUntil)) &&
                (zone.visibleFrom === undefined) === (zone.visibleUntil === undefined) &&
                (zone.visibleFrom === undefined || zone.visibleFrom !== zone.visibleUntil), 'invalid_signage_window');
            return Object.assign({}, zone);
        });
        requireValid(new Set(zones.map(zone => zone.id)).size === zones.length, 'duplicate_signage_zone');
        const playlist = value.playlist.map(entry => {
            plain(entry, ['sceneId', 'durationSec', 'days', 'startMinute', 'endMinute', 'startDate', 'endDate']);
            requireValid(scenes.indexOf(entry.sceneId) !== -1 && Number.isInteger(entry.durationSec) &&
                entry.durationSec >= 30 && entry.durationSec <= 3600 &&
                minute(entry.startMinute) && minute(entry.endMinute) && entry.startMinute !== entry.endMinute &&
                Array.isArray(entry.days) && entry.days.length > 0 && entry.days.length <= 7 &&
                new Set(entry.days).size === entry.days.length &&
                entry.days.every(number => Number.isInteger(number) && number >= 0 && number <= 6) &&
                (entry.startDate === undefined || day(entry.startDate)) &&
                (entry.endDate === undefined || day(entry.endDate)) &&
                (!entry.startDate || !entry.endDate || entry.startDate <= entry.endDate), 'invalid_signage_schedule');
            return Object.assign({}, entry, { days: entry.days.slice() });
        });
        return { zones, playlist };
    };
}

function createRevisionStore(options) {
    if (!path.isAbsolute(options.path) || typeof options.validate !== 'function') throw new Error('invalid_store_configuration');
    const file = options.path;
    const validate = options.validate;
    const empty = { current: { revision: '0', layout: null }, previous: null };

    function record() {
        let fd;
        try {
            const before = fs.lstatSync(file);
            if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size >= 32768) throw Error('invalid_store_file');
            const constants = fs.constants || {};
            fd = constants.O_NOFOLLOW ? fs.openSync(file, (constants.O_RDONLY || 0) | constants.O_NOFOLLOW) : fs.openSync(file, 'r');
            const stat = fs.fstatSync(fd);
            if (!stat.isFile() || stat.nlink !== 1 || stat.size !== before.size || stat.dev !== before.dev || stat.ino !== before.ino) {
                throw Error('invalid_store_file');
            }
            const buffer = typeof Buffer.alloc === 'function' ? Buffer.alloc(stat.size) : new Buffer(stat.size);
            let bytes = 0;
            while (bytes < stat.size) {
                const n = fs.readSync(fd, buffer, bytes, stat.size - bytes, bytes);
                if (n <= 0) throw Error('invalid_store_file');
                bytes += n;
            }
            const saved = JSON.parse(buffer.toString('utf8'));
            if (!saved.current || !revision.test(saved.current.revision) || saved.current.revision === '0' ||
                (saved.previous && !revision.test(saved.previous.revision))) throw Error('invalid_store_record');
            saved.current.layout = validate(saved.current.layout);
            if (saved.previous && saved.previous.revision !== '0') saved.previous.layout = validate(saved.previous.layout);
            return saved;
        } catch (error) {
            if (error.code === 'ENOENT') return empty;
            throw failure(503, 'config_store_unavailable');
        } finally {
            if (fd !== undefined) fs.closeSync(fd);
        }
    }

    function view(saved) {
        return { revision: saved.current.revision, previousRevision: saved.previous && saved.previous.revision, layout: saved.current.layout };
    }

    function save(value) {
        plain(value, ['baseRevision', 'layout', 'undo']);
        requireValid(typeof value.baseRevision === 'string' && revision.test(value.baseRevision) &&
            (value.layout !== undefined && value.undo === undefined || value.layout === undefined && value.undo === true), 'invalid_config_mutation');
        const saved = record();
        if (value.baseRevision !== saved.current.revision) throw failure(409, 'config_revision_conflict');
        if (value.undo && (!saved.previous || saved.previous.layout === null)) throw failure(409, 'config_undo_unavailable');
        const nextLayout = validate(value.undo ? saved.previous.layout : value.layout);
        if (JSON.stringify(nextLayout) === JSON.stringify(saved.current.layout)) return view(saved);
        const next = { current: { revision: crypto.randomBytes(16).toString('hex'), layout: nextLayout }, previous: saved.current };
        const candidate = file + '.' + next.current.revision;
        try {
            fs.writeFileSync(candidate, JSON.stringify(next), { flag: 'wx', mode: 0o600 });
            fs.renameSync(candidate, file);
        } catch (error) {
            try { fs.unlinkSync(candidate); } catch (missing) { /* The last committed record stays readable. */ }
            throw failure(503, 'config_store_unavailable');
        }
        return view(next);
    }

    return { read: function () { return view(record()); }, save: save };
}

module.exports = { createRevisionStore, validateLayout, signageValidator };
