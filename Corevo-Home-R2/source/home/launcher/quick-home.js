(function (root) {
  'use strict';
  var LAST = 'corevo.home.quick.lastRequest';
  var FORBIDDEN = /^(?:GarageHome\.launcher|com\.samsung\.tv\.(?:csfs|home\.sidebar|home\.media|coba\.newhome))$/;
  function create(env) {
    var sent = null, flight = null, wanted = null;
    function receive() {
      if (!env.tizen || env.document.hidden) return false;
      try {
        var req = env.tizen.application.getCurrentApplication().getRequestedAppControl();
        var data = req && req.appControl && req.appControl.data;
        if (!Array.isArray(data)) return false;
        var targets = data.filter(function (d) { return d && d.key === 'corevo.quick.target'; });
        var requests = data.filter(function (d) { return d && d.key === 'corevo.quick.requestId'; });
        if (targets.length !== 1 || requests.length !== 1 || !Array.isArray(targets[0].value) || targets[0].value.length !== 1 || !Array.isArray(requests[0].value) || requests[0].value.length !== 1) return false;
        var id = targets[0].value[0], nonce = requests[0].value[0];
        if (typeof id !== 'string' || typeof nonce !== 'string' || !/^[a-f0-9]{32}$/i.test(nonce)) return false;
        var special = ['home','panel:inputs','panel:settings','panel:audio'].indexOf(id) >= 0;
        var apps = env.apps(), app = apps && apps.find(function (a) { return a.id === id; });
        if (!special && (!/^[A-Za-z0-9_.-]{1,120}$/.test(id) || FORBIDDEN.test(id) || !app)) return false;
        nonce = nonce.toLowerCase();
        if (env.storage.getItem(LAST) === nonce) return false;
        env.storage.setItem(LAST, nonce);
        if (env.storage.getItem(LAST) !== nonce) return false;
        env.route(id, app); // The owning UI's openApp performs the existing PIN check.
        return true;
      } catch (e) { return false; }
    }
    function publish() {
      if (!env.tizen || !env.apps() || (env.verified && !env.verified())) return Promise.resolve();
      wanted = JSON.stringify({apps:env.catalog().filter(function (a) { return !FORBIDDEN.test(a.id); }).slice(0,37)});
      if (flight || wanted === sent) return flight || Promise.resolve();
      var body = wanted;
      flight = Promise.resolve().then(function () { return env.post(JSON.parse(body)); }).then(function () {
        sent = body; flight = null;
        if (wanted !== sent) return publish();
      }, function () { flight = null; });
      return flight;
    }
    env.window.addEventListener('appcontrol', receive);
    env.window.addEventListener('focus', function () { receive(); env.window.setTimeout(receive,120); });
    env.document.addEventListener('visibilitychange', function () { if (!env.document.hidden) { receive(); publish(); } });
    return {receive:receive,publish:publish};
  }
  var api = {create:create};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CorevoQuickHome = api;
})(typeof window === 'object' ? window : this);
