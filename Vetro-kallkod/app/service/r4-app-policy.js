'use strict';

var ID = /^[A-Za-z0-9_.-]{1,120}$/;
var STORE = 'com.samsung.tv.store';
var IMMUTABLE = ['GarageHome', 'vetrotvapp', STORE];
var KEEP_APPS = [
    'GarageHome.launcher', 'vetrotvapp.app', 'vetrotvapp.svc', STORE, 'org.volt.apps',
    'xvvl3S1TT1.TizenTubeStandalone', '9Ur5IzDKqV.TizenYouTube', 'rJeHak5zRg.Spotify',
    'IF0phQzw47.ZinaTV', 'xvvl3S1bvH.TizenBrewStandalone', 'GaragePlay.player',
    'org.tizen.tv-viewer', 'com.samsung.tv.cobalt-yt'
];
var STOP_APPS = [
    'xvvl3S1TT1.TizenTubeStandalone', '9Ur5IzDKqV.TizenYouTube', 'rJeHak5zRg.Spotify',
    'IF0phQzw47.ZinaTV', 'xvvl3S1bvH.TizenBrewStandalone', 'GaragePlay.player',
    'org.tizen.netflix-app', 'org.tizen.primevideo', 'MCmYXNxgcu.DisneyPlus', '5exPmCT0nz.svtplay',
    'wYESlsUoe4.TV4', 'skysh0WTIM.SkyShowtime', 'sntmlv8LDm.SFAnytime', 'GHI3a0zMSx.XboxGamePass',
    'vbUQClczfR.Wuakitv'
];
var CANDIDATES = {
    'org.tizen.netflix-app': 'Netflix', 'org.tizen.primevideo': 'Prime Video', MCmYXNxgcu: 'Disney+',
    'com.samsung.tv.aria-video': 'Apple TV', GHI3a0zMSx: 'Xbox', skysh0WTIM: 'SkyShowtime',
    sntmlv8LDm: 'SF Anytime', vbUQClczfR: 'Rakuten TV', wYESlsUoe4: 'TV4 Play', '5exPmCT0nz': 'SVT Play'
};

function identity(value) { return typeof value === 'string' && ID.test(value); }
function decision(reason) { return {allowed: !reason, reason: reason || null}; }
function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

function catalog(rows) {
    var byApp = Object.create(null);
    var packages = Object.create(null);
    var keep = Object.create(null);
    IMMUTABLE.forEach(function (id) { keep[id] = true; });
    rows.forEach(function (row) {
        if (!row || !identity(row.appId) || !identity(row.packageId)) return;
        if (!packages[row.packageId]) packages[row.packageId] = [];
        packages[row.packageId].push(row);
        if (KEEP_APPS.indexOf(row.appId) >= 0 || row.protected === true || row.system === true) keep[row.packageId] = true;
        if (has(byApp, row.appId)) { byApp[row.appId] = null; return; }
        byApp[row.appId] = row;
    });
    // Keep explicit media packages too when a registry only exposes a service sibling.
    ['xvvl3S1TT1', '9Ur5IzDKqV', 'rJeHak5zRg', 'IF0phQzw47', 'xvvl3S1bvH', 'GaragePlay'].forEach(function (id) {
        keep[id] = true;
    });
    function protectDependencies(id) {
        (packages[id] || []).forEach(function (row) {
            (Array.isArray(row.dependencies) ? row.dependencies : []).forEach(function (dependency) {
                var target = dependency && dependency.packageId;
                if (identity(target) && !keep[target]) {
                    keep[target] = true;
                    protectDependencies(target);
                }
            });
        });
    }
    Object.keys(keep).forEach(protectDependencies);

    function actions(row) {
        if (!row || byApp[row.appId] !== row) {
            return {launch: decision('identity-unavailable'), manualStop: decision('identity-unavailable'),
                autoStop: decision('identity-unavailable'), uninstall: decision('identity-unavailable'),
                restore: decision('identity-unavailable'), flags: decision('identity-unavailable')};
        }
        var visible = row.show === true && row.component !== 'svcapp';
        var mutable = row.system === false && row.protected === false;
        var siblings = packages[row.packageId] || [];
        var store = row.packageId === STORE;
        var familyRemovable = siblings.length > 0 && siblings.every(function (member) {
            return byApp[member.appId] === member && member.removable === true && member.system === false &&
                member.protected === false && Array.isArray(member.dependents) && !member.dependents.length;
        });
        var protectedPackage = !!keep[row.packageId];
        return {launch: decision(row.disabled !== false ? 'disabled-or-state-unknown' : !visible ? 'no-launchable-entry' : null),
            manualStop: decision(store || IMMUTABLE.indexOf(row.packageId) >= 0 || !visible || !mutable ||
                row.disabled !== false || STOP_APPS.indexOf(row.appId) < 0 ? 'stop-not-allowed' : null),
            autoStop: decision('atomic-media-stop-unavailable'),
            uninstall: decision(protectedPackage ? 'kept-package' : !has(CANDIDATES, row.packageId) ?
                'outside-cleanup-scope' : !familyRemovable ? 'dependency-or-package-state' : 'verified-restore-required'),
            restore: decision('verified-restore-required'),
            flags: decision(protectedPackage ? 'kept-package' : !mutable || typeof row.disabled !== 'boolean' ? 'package-state-unknown' : null)};
    }

    function storeApp() {
        var eligible = (packages[STORE] || []).filter(function (app) { return actions(app).launch.allowed; });
        var web = eligible.filter(function (app) { return app.appId === 'org.volt.apps'; });
        return web.length === 1 ? web[0].appId : eligible.length === 1 ? eligible[0].appId : null;
    }

    function lookup(id) { return identity(id) && byApp[id] || null; }
    function recovery() {
        return Object.keys(CANDIDATES).map(function (packageId) {
            var members = packages[packageId] || [];
            var representative = members.find(function (row) { return row.show === true; }) || members[0];
            var decision = representative ? actions(representative).uninstall : null;
            return {id: packageId, packageId: packageId, name: CANDIDATES[packageId],
                installed: members.length > 0, version: representative && representative.version || null,
                canRestore: false, restoreStatus: 'not-verified', reason: decision ? decision.reason : 'verified-restore-required'};
        });
    }
    return {lookup: lookup, actions: actions, storeApp: storeApp, recovery: recovery};
}

function legacyGuard(request, rows) {
    if (!request || ['stop', 'uninstall', 'flags', 'toggle'].indexOf(request.action) === -1) return;
    var registry = catalog(rows);
    var row = registry.lookup(request.appId);
    var rule = registry.actions(row);
    if (request.action === 'stop') throw Object.assign(new Error('Use the revision-bound Corevo stop route.'), {statusCode: 409, code: 'guarded-stop-required'});
    var action = request.action === 'toggle' ? 'flags' : request.action;
    if (!rule[action].allowed) throw Object.assign(new Error(rule[action].reason), {statusCode: 409, code: rule[action].reason});
}

module.exports = {catalog: catalog, legacyGuard: legacyGuard, ID: ID};
