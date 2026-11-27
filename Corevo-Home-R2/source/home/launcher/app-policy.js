/* Existing Home inventory rules shared by the installed views. */
(function (root, factory) {
  if (typeof module === 'object') module.exports = factory();
  else root.CorevoAppPolicy = factory();
}(typeof window === 'object' ? window : this, function () {
  'use strict';
  var order = [/zinatv/i, /youtube/i, /netflix/i, /disney/i, /prime/i, /digitalb/i, /klani/i, /spotify/i, /skyshowtime/i];
  function preferenceId(id) { return id === 'xvvl3S1TT1.TizenTubeStandalone' ? 'xvvl3S1bvH.TizenBrewStandalone' : id; }
  function rank(app) {
    for (var i = 0; i < order.length; i++) if (order[i].test(app.id + ' ' + app.name)) return i;
    return order.length;
  }
  function pick(all, mine) {
    var seen = Object.create(null), tube = 'xvvl3S1TT1.TizenTubeStandalone', brew = 'xvvl3S1bvH.TizenBrewStandalone';
    var standalone = all.some(function (a) { return a.id === tube; });
    mine = Array.isArray(mine) ? mine : [];
    return all.map(function (a) {
      if (a.id === (standalone ? tube : brew)) return Object.assign({}, a, {name: 'YouTube · ' + (standalone ? 'TizenTube' : 'TizenBrew'), show: true});
      if(a.id==='org.volt.apps')return Object.assign({},a,{name:'Samsung Appar'});
      return a;
    }).filter(function (a) {
      if (standalone && a.id === brew) return false;
      if (!a.show || /Service$|SecurityCenter|emanual|primevideo-dummy|^vetrotvapp/.test(a.id) || a.id.indexOf('GarageHome') === 0 || /^CorevoLive(?:\.|$)/i.test(a.id)) return false;
      if (!/^[A-Za-z0-9]{10}\.[A-Za-z0-9_-]+$/.test(a.id) && ['org.tizen.netflix-app','org.tizen.primevideo','org.volt.apps'].indexOf(a.id) < 0) return false;
      if (seen[a.id]) return false;
      return (seen[a.id] = true);
    }).sort(function (a, b) {
      var ia = mine.indexOf(preferenceId(a.id)), ib = mine.indexOf(preferenceId(b.id));
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });
  }
  function locked(id, ids) { return !Array.isArray(ids) || ids.indexOf(preferenceId(id)) >= 0; }
  return {pick:pick,preferenceId:preferenceId,locked:locked};
}));
