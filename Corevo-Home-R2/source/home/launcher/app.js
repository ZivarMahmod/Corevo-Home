/* Corevo Home: a TV launcher for Samsung Tizen. ES2017 only: Tizen 6 is Chromium 76. */
(function () {
  'use strict';

  var SELF = 'GarageHome';
  var TIZENBREW = 'xvvl3S1bvH.TizenBrewStandalone';
  var TIZENTUBE = 'xvvl3S1TT1.TizenTubeStandalone';
  var STORE_ID = /^[A-Za-z0-9]{10}\.[A-Za-z0-9_-]+$/;
  var EXTRA_APPS = ['org.tizen.netflix-app', 'org.tizen.primevideo'];
  var HIDDEN = /Service$|SecurityCenter|emanual|primevideo-dummy|^vetrotvapp/;
  // Row order: these first, in this order, then the rest.
  var ORDER = [/youtube/i, /netflix/i, /disney/i, /prime/i, /digitalb/i, /klani/i, /spotify/i, /skyshowtime/i];

  var hasTizen = typeof tizen !== 'undefined';
  // Vetro's local service (root). Corevo Home uses it for keys, brightness and launching system apps.
  // Optional overrides (e.g. from the desktop preview): window.GARAGE_CONFIG = {tvIp: '…'}.
  var CONFIG = window.GARAGE_CONFIG || {};
  var LOCAL_TIME_ZONE = CONFIG.timeZone || undefined;
  try { new Intl.DateTimeFormat('sv-SE', {timeZone:LOCAL_TIME_ZONE}).format(0); } catch (_) { LOCAL_TIME_ZONE = undefined; }
  function areaEnabled() {
    var chosen = store('gh.corevo.area.enabled');
    return chosen === true || chosen !== false && (CONFIG.areaMode === 'mock' || CONFIG.areaMode === 'custom');
  }
  function customArea() { return CONFIG.areaMode === 'custom' && window.CorevoAreaData && window.CorevoAreaData.mode === 'custom'; }
  var TV_LAN_IP = CONFIG.tvIp || '';   // only a fallback: the TV normally reports its own address
  var VETRO = hasTizen ? 'http://127.0.0.1:8099' : 'http://' + (TV_LAN_IP || '127.0.0.1') + ':8099';

  // [match, glow rgb, one-line description]
  var BRANDS = [
    [/garageplay|garageiptv/i, '14, 150, 138', 'Your IPTV channels, folders and favorites'],
    [/digitalb/i, '225, 35, 35', 'Live channels and TV on demand'],
    [/netflix/i, '229, 9, 20', 'Series, films and documentaries'],
    [/disney/i, '30, 70, 200', 'Disney, Pixar, Marvel and Star Wars'],
    [/prime/i, '0, 168, 225', 'Prime originals, films and live sport'],
    [/youtube/i, '235, 30, 30', 'Videos, music and live streams'],
    [/spotify/i, '30, 215, 96', 'Music and podcasts'],
    [/skyshowtime/i, '130, 70, 230', 'Films and series from Sky and Paramount'],
    [/rakuten|wuaki/i, '191, 0, 30', 'Films to rent, buy or watch free'],
    [/sweet/i, '255, 70, 120', 'Live channels and films'],
    [/iptv|smarters/i, '110, 60, 170', 'Your IPTV channels'],
    [/klani/i, '227, 27, 35', 'Live TV and on demand'],
    [/^max$|hbo/i, '0, 40, 230', 'HBO series, films and more'],
    [/apple ?tv/i, '120, 120, 130', 'Apple originals, films and series'],
    [/paramount/i, '0, 100, 255', 'Paramount films, series and live TV'],
    [/hulu/i, '28, 231, 131', 'Series, films and originals'],
    [/peacock/i, '90, 90, 255', 'NBC series, films and live sport'],
    [/pluto/i, '255, 225, 0', 'Free live channels and films'],
    [/tv ?plus/i, '20, 40, 160', 'Free live channels from Samsung'],
    [/tubi/i, '116, 8, 255', 'Free films and series'],
    [/twitch/i, '145, 70, 255', 'Live streams and gaming'],
    [/plex/i, '229, 160, 13', 'Your media library and free films'],
    [/jellyfin/i, '0, 164, 220', 'Your own media server'],
    [/emby/i, '82, 181, 75', 'Your own media server'],
    [/crunchyroll/i, '244, 117, 33', 'Anime series and films'],
    [/dazn/i, '248, 252, 0', 'Live sport and replays'],
    [/apple ?music/i, '250, 35, 59', 'Music, radio and lyrics'],
    [/deezer/i, '162, 56, 255', 'Music and podcasts'],
    [/tidal/i, '200, 200, 200', 'Hi-fi music'],
    [/amazon ?music/i, '37, 209, 218', 'Music and podcasts'],
    [/smartthings/i, '21, 191, 255', 'Your smart home on the TV'],
    [/mubi/i, '200, 200, 200', 'Hand-picked cinema'],
    [/viaplay/i, '255, 30, 86', 'Series, films and live sport'],
    [/canal/i, '200, 200, 200', 'Films, series and sport'],
    [/raiplay/i, '10, 95, 255', 'Rai channels and on demand'],
    [/zdf/i, '250, 125, 25', 'ZDF channels and on demand'],
    [/ard ?mediathek|\bard\b/i, '0, 75, 150', 'ARD channels and on demand'],
    [/iplayer/i, '255, 76, 152', 'BBC channels and on demand'],
    [/itvx/i, '222, 235, 82', 'ITV channels and on demand'],
    [/steam/i, '102, 192, 244', 'Play your PC games on the TV'],
    [/xbox/i, '16, 124, 16', 'Cloud gaming with Xbox'],
    [/geforce/i, '118, 185, 0', 'Cloud gaming with GeForce NOW'],
    [/tring/i, '227, 6, 19', 'Live channels and on demand'],
    [/zattoo/i, '255, 119, 0', 'Live TV channels'],
    [/youtube ?kids/i, '235, 30, 30', 'Videos for children']
  ];

  // One line style for every drawn icon (24px grid, 1.75 stroke, round joins).
  var ICONS = {
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    tv: '<rect x="2.5" y="6.5" width="19" height="13" rx="2.5"/><path d="M8 2.5l4 4 4-4M8 22h8"/>',
    source: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/><path d="M9.5 8.5l2.5 2.5 2.5-2.5"/>',
    gallery: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.75"/><path d="M21 16l-5-5-8 9"/>',
    web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>',
    radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="m5 8 13-5M7 12h7M7 16h4"/><circle cx="17" cy="15" r="1.5"/>',
    home: '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
    store: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><path d="M17 13.5v7M13.5 17h7"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    voldown: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 12h5"/>',
    volup: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 12h5M18.5 9.5v5"/>',
    sleep: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/><path d="M15 3.5h4l-4 4h4"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    pulse: '<path d="M2 12h4l3-6 4 12 3-6h6"/>',
    wifi: '<path d="M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0"/><circle cx="12" cy="21" r=".6"/>',
    bluetooth: '<path d="M12 2v20l6-5L6 7m6-5 6 5L6 17"/>',
    tasks: '<rect x="3" y="3.5" width="18" height="17" rx="2.5"/><path d="M7 8.5h3M7 12h3M7 15.5h3M13 8.5h4M13 12h4M13 15.5h4"/>',
  };
  function icon(name) { return '<svg class="ico" viewBox="0 0 24 24">' + ICONS[name] + '</svg>'; }

  // Artwork for apps whose installed icon is missing or a placeholder.
  // {icon} is replaced with the app's installed icon (an <img> without one is left out).
  var ART = [
    [/garageplay|garageiptv|garage player/i, 'linear-gradient(135deg, #1d4a4d, #0f2326)', '<div class="art-gp"><svg viewBox="150 110 270 330"><path d="M176 148 Q176 128 194 138 L322 214 Q340 225 322 236 L194 312 Q176 322 176 302 Z" fill="#9fe6dc"/><path d="M352 150 a110 110 0 0 1 0 150" fill="none" stroke="#9fe6dc" stroke-width="20" stroke-linecap="round" opacity=".85"/><path d="M392 116 a160 160 0 0 1 0 218" fill="none" stroke="#9fe6dc" stroke-width="20" stroke-linecap="round" opacity=".5"/><rect x="166" y="364" width="180" height="62" rx="16" fill="#9fe6dc"/><text x="256" y="408" text-anchor="middle" font-weight="800" font-size="40" letter-spacing="7" fill="#0f2326">IPTV</text></svg><span><b>garage</b>player</span></div>'],
    [/smarters/i, 'linear-gradient(135deg, #1d2b64, #5b2a86)', '<img class="art-wide" src="{icon}" alt="">'],
    [/digitalb/i, '#e60004', '<div class="art-logo"><img src="{icon}" alt=""><span>DigitAlb</span></div>'],
    [/spotify/i, '#121212', '<div class="art-logo"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#1ed760"/><path d="M6.2 9.2c3.9-1.2 8.3-.8 11.6 1.1M6.8 12.5c3.2-.9 6.7-.6 9.5 1M7.4 15.6c2.6-.7 5.2-.4 7.4.8" fill="none" stroke="#121212" stroke-width="1.7" stroke-linecap="round"/></svg><span>Spotify</span></div>'],
    [/youtube(?! ?kids)/i, '#0f0f0f', '<div class="art-yt"><svg viewBox="0 0 28 20"><rect width="28" height="20" rx="5" fill="#ff0033"/><path d="M11 5.5v9l7.8-4.5z" fill="#fff"/></svg><span>YouTube</span></div>'],
    [/primevideo|prime video/i, '#0f171e', '<div class="art-pv"><span>prime video</span><svg viewBox="0 0 60 12"><path d="M2 3c16 9 38 9 54 0" fill="none" stroke="#1399ff" stroke-width="3" stroke-linecap="round"/><path d="M50 1l7 2-4 6" fill="none" stroke="#1399ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div>']
  ];
  // Branded buttons for common TV apps: brand colours and a styled name (not the brand's logo).
  // [match, background, text colour, label, extra style]
  var WORDMARKS = [
    [/netflix/i, '#000', '#e50914', 'NETFLIX', 'font-weight:800;letter-spacing:2px'],
    [/^svt(?:\s*play)?$/i, '#101820', '#f3f6fa', 'svt play', 'font-weight:800;letter-spacing:-1px'],
    [/^zina\s*tv$/i, '#131b28', '#f3f6fa', 'ZinaTV', 'font-weight:700;letter-spacing:-1px'],
    [/disney/i, 'linear-gradient(135deg, #0b1a5a, #1d47b8)', '#fff', 'Disney+', 'font-weight:700'],
    [/^max$/i, '#0026ff', '#fff', 'max', 'font-weight:800;font-size:54px;letter-spacing:-2px'],
    [/hbo/i, 'linear-gradient(135deg, #2b0a5c, #6b2bd6)', '#fff', 'HBO Max', 'font-weight:800'],
    [/youtube ?kids/i, '#ff0033', '#fff', 'YouTube Kids', 'font-weight:800'],
    [/apple ?music/i, 'linear-gradient(135deg, #fa233b, #fb5c74)', '#fff', 'Music', 'font-weight:600'],
    [/apple ?tv/i, '#000', '#fff', 'Apple TV', 'font-weight:600'],
    [/paramount/i, 'linear-gradient(135deg, #0047cc, #0a7cff)', '#fff', 'Paramount+', 'font-weight:700'],
    [/hulu/i, '#1ce783', '#0b0c0f', 'hulu', 'font-weight:800;font-size:50px;letter-spacing:-1px'],
    [/peacock/i, '#000', '#fff', 'peacock', 'font-weight:700'],
    [/pluto/i, '#000', '#fff200', 'Pluto TV', 'font-weight:800'],
    [/tv ?plus/i, '#1428a0', '#fff', 'TV Plus', 'font-weight:700'],
    [/tubi/i, '#7408ff', '#ffff13', 'tubi', 'font-weight:800;font-size:50px'],
    [/twitch/i, '#9146ff', '#fff', 'twitch', 'font-weight:800'],
    [/plex/i, '#1f2326', '#e5a00d', 'plex', 'font-weight:800;font-size:48px'],
    [/jellyfin/i, 'linear-gradient(135deg, #aa5cc3, #00a4dc)', '#fff', 'Jellyfin', 'font-weight:700'],
    [/emby/i, '#52b54b', '#fff', 'emby', 'font-weight:700'],
    [/crunchyroll/i, '#f47521', '#fff', 'crunchyroll', 'font-weight:700;font-size:32px'],
    [/dazn/i, '#0c161c', '#f8fc00', 'DAZN', 'font-weight:800;letter-spacing:2px'],
    [/deezer/i, '#a238ff', '#fff', 'deezer', 'font-weight:800'],
    [/tidal/i, '#000', '#fff', 'TIDAL', 'font-weight:700;letter-spacing:6px'],
    [/amazon ?music/i, '#0f1b2a', '#25d1da', 'amazon music', 'font-weight:700;font-size:32px'],
    [/smartthings/i, '#15bfff', '#fff', 'SmartThings', 'font-weight:700;font-size:34px'],
    [/mubi/i, '#000', '#fff', 'MUBI', 'font-weight:800;letter-spacing:6px'],
    [/viaplay/i, '#1a0f2e', '#ff1e56', 'viaplay', 'font-weight:800'],
    [/canal/i, '#000', '#fff', 'CANAL+', 'font-weight:800;letter-spacing:1px'],
    [/raiplay/i, '#0a5fff', '#fff', 'RaiPlay', 'font-weight:700'],
    [/zdf/i, '#fa7d19', '#fff', 'ZDF', 'font-weight:800;letter-spacing:2px'],
    [/ard ?mediathek|\bard\b/i, '#004b96', '#fff', 'ARD', 'font-weight:800;letter-spacing:2px'],
    [/iplayer/i, 'linear-gradient(135deg, #ff4c98, #f54997)', '#fff', 'iPlayer', 'font-weight:700'],
    [/itvx/i, '#deeb52', '#101010', 'ITVX', 'font-weight:800;letter-spacing:1px'],
    [/steam/i, 'linear-gradient(135deg, #171a21, #2a475e)', '#fff', 'STEAM LINK', 'font-weight:800;font-size:32px;letter-spacing:1px'],
    [/xbox/i, '#107c10', '#fff', 'XBOX', 'font-weight:800;letter-spacing:4px'],
    [/geforce/i, '#000', '#76b900', 'GeForce NOW', 'font-weight:800;font-size:32px'],
    [/rakuten|wuaki/i, '#bf001e', '#fff', 'Rakuten TV', 'font-weight:700'],
    [/skyshowtime/i, 'linear-gradient(135deg, #3d1a7a, #7a3cf0)', '#fff', 'SkyShowtime', 'font-weight:700;font-size:34px'],
    [/sweet/i, 'linear-gradient(135deg, #ff4678, #ff8a5c)', '#fff', 'SWEET.TV', 'font-weight:800'],
    [/klani/i, '#e31b23', '#fff', 'Klani IM', 'font-weight:800'],
    [/tring/i, '#e30613', '#fff', 'TRING', 'font-weight:800;letter-spacing:3px'],
    [/zattoo/i, '#ff7700', '#fff', 'zattoo', 'font-weight:800']
  ].map(function (w) {
    return [w[0], w[1], '<div class="art-word" style="color:' + w[2] + ';' + w[4] + '">' + w[3] + '</div>'];
  });
  function artOf(app) {
    var key = app.id + ' ' + app.name;
    for (var i = 0; i < ART.length; i++) if (ART[i][0].test(key)) return ART[i];
    // Wordmarks match the name only, so e.g. "IPTV Smarters Max" (above) isn't mistaken for Max.
    for (var w = 0; w < WORDMARKS.length; w++) if (WORDMARKS[w][0].test(app.name)) return WORDMARKS[w];
    return null;
  }

  var TV_ROW = [
    {id: 'sources', name: 'Källor', icon: 'source'},
    {id: 'com.samsung.tv.coba.livetv', name: 'Live-TV', icon: 'tv'},
    {id: 'com.samsung.tv.gallery', name: 'Galleri', icon: 'gallery'},
    {id: 'org.tizen.browser', name: 'Internet', icon: 'web'},
    {id: 'org.tizen.menu', name: 'Samsung-inställningar', icon: 'settings'}
  ];

  var $ = function (id) { return document.getElementById(id); };
  var virtualRoom = !hasTizen && /^\/virtual\/(personal|developer)\/index\.html$/.test(location.pathname) ?
    location.pathname.split('/')[2] : '';
  var virtualView = virtualRoom && window.parent !== window && window.parent.corevoVirtual;
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  function store(key, value) {
    try {
      if (virtualRoom) key = 'corevo.virtual.' + virtualRoom + '.' + key;
      if (arguments.length > 1) localStorage.setItem(key, JSON.stringify(value));
      else return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (e) { return null; }
  }
  /* ---------- Vetro (local root service) ---------- */
  var corevoCredential = null;
  function readCorevoCredential() {
    if (!hasTizen || !tizen.filesystem) return Promise.resolve(null);
    if (corevoCredential) return corevoCredential;
    corevoCredential = new Promise(function (resolve) {
      tizen.filesystem.resolve('wgt-private', function (dir) {
        try { dir.resolve('corevo-auth.key').readAsText(function (value) {
          value = String(value).trim();
          resolve(/^[a-f0-9]{64}$/.test(value) ? value : null);
        }, function () { resolve(null); }); }
        catch (e) { resolve(null); }
      }, function () { resolve(null); }, 'r');
    }).catch(function () { return null; }).then(function (key) {
      if (!key) corevoCredential = null;
      return key;
    });
    return corevoCredential;
  }
  function vetro(path, body) {
    var opts = body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {};
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) opts.signal = controller.signal;
    var deadline = controller ? setTimeout(function () { controller.abort(); }, 5000) : null;
    var credential = path.indexOf('/corevo/api/') === 0 || path === '/auth/pending' ? readCorevoCredential() : Promise.resolve(null);
    return credential.then(function (key) {
      if (key) opts.headers = Object.assign({}, opts.headers, {'X-Corevo-Home': key});
      return fetch(VETRO + path, opts);
    }).then(function (r) {
      return r.json().catch(function (error) { if (!r.ok) error.httpStatus = r.status; throw error; }).then(function (d) {
        if (!r.ok || d.ok === false) {
          var err = new Error(d.error || d.code || d.status || String(r.status));
          err.httpStatus = r.status;
          err.result = d;
          throw err;
        }
        return d;
      });
    }).then(function (result) { clearTimeout(deadline); return result; }, function (err) { clearTimeout(deadline); throw err; });
  }
  var legacyRuntime = CONFIG.runtime === 'vetro-monitor';
  var legacyMonitor = legacyRuntime && window.CorevoMonitor && window.CorevoMonitor.create(vetro, function () {
    var byId = Object.create(null);
    userApps.forEach(function (app) { byId[app.id] = app; });
    allApps.forEach(function (app) {
      if (!byId[app.id] && legacyMonitor.isUserApp(app.id)) byId[app.id] = app;
    });
    return byId;
  });
  function readRunning(force) {
    if (virtualView) return Promise.resolve(virtualView.running());
    return vetro('/corevo/r4/running').then(function (data) {
      return Object.assign({r4: true}, data);
    }).catch(function (error) {
      if (error.httpStatus && error.httpStatus !== 404) throw error;
      var fallback = legacyMonitor ? legacyMonitor.running(force === true) : vetro('/corevo/api/running');
      return fallback.then(function (data) {
        return Object.assign({}, data, {apps: (data.apps || []).map(function (app) {
          return Object.assign({}, app, {canClose: false, canAuto: false});
        })});
      });
    });
  }
  function pressKey(key) { return vetro('/control', {key: key}); }

  // With our certificate Vetro's service does not start at boot. If it is down, start it:
  // directly if the TV allows it, otherwise by opening Vetro's app, which starts it and closes again.
  function ensureVetro() {
    if (!hasTizen) return;
    var last = store('gh.vetroKick') || 0;
    if (Date.now() - last < 2 * 60000) return;
    fetch(VETRO + '/status').catch(function () {
      store('gh.vetroKick', Date.now());
      var viaApp = function () {
        var ctrl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/default', null, null, null,
          [new tizen.ApplicationControlData('action', ['start-service'])]);
        try { tizen.application.launchAppControl(ctrl, 'vetrotvapp.app', function () {}, function () {}); } catch (e) {}
      };
      try { tizen.application.launch('vetrotvapp.svc', function () {}, viaApp); } catch (e) { viaApp(); }
    });
  }
  // Plain-language reason a Vetro request failed.
  function vetroProblem(e) {
    return /root agent/.test(e && e.message) ? 'Vetros lokala TV-styrning är frånkopplad.'
      : 'Vetro kan inte nås just nu.';
  }

  /* ---------- shared TV state ---------- */
  var runtimeState = null, layoutDirty = true, stateBusy = false, layoutBusy = false;
  var commandSequence = 0, localOrderVersion = 0;
  var dirtyOrder = store('gh.corevo.orderPending') === true;
  var resourceClient = 'home-' + Date.now().toString(36);

  function command(action, payload, revision) {
    var body = Object.assign({}, payload, {
      id: resourceClient + '-' + (++commandSequence),
      revision: revision,
      issuedAt: Date.now(),
      action: action
    });
    return vetro('/corevo/api/command', body);
  }
  function readState() {
    return vetro('/corevo/api/state').then(function (d) { runtimeState = d; return d; });
  }
  function stateCommand(action, payload) {
    return readState().then(function (d) { return command(action, payload, d.revision); });
  }
  function publishLayout(orderChanged) {
    if (orderChanged) {
      localOrderVersion++;
      dirtyOrder = true;
      store('gh.corevo.orderPending', true);
    }
    layoutDirty = true;
    syncLayout();
    if (quickHome) quickHome.publish();
  }
  function adoptOrder(order) {
    if (!Array.isArray(order) || !order.length || arranging || moving || dirtyOrder) return;
    var mapped = order.map(appPreferenceId);
    if (JSON.stringify(mapped) === JSON.stringify(userApps.map(function (a) { return appPreferenceId(a.id); }))) return;
    store('gh.order', mapped);
    render(allApps);
  }
  function syncLayout() {
    if (legacyRuntime || !hasTizen || !hasInventory || layoutBusy || !layoutDirty) return;
    layoutBusy = true;
    var submittedOrderVersion;
    readState().then(function (d) {
      adoptOrder(d.order);
      submittedOrderVersion = localOrderVersion;
      var visible = userApps.map(function (a) { return {id: a.id, name: cleanName(a.name)}; });
      layoutDirty = false;
      setNetworkStatus(true);
      return command('layout', {
        order: visible.map(function (a) { return a.id; }),
        locked: visible.filter(function (a) { return isLocked(a.id); }).map(function (a) { return a.id; }),
        visible: visible
      }, d.revision);
    }).then(function () {
      if (localOrderVersion !== submittedOrderVersion) return;
      if (dirtyOrder) {
        dirtyOrder = false;
        store('gh.corevo.orderPending', false);
      }
    }).catch(function () { layoutDirty = true; setNetworkStatus(false); }).then(function () { layoutBusy = false; });
  }
  function syncState() {
    if (document.hidden || ambientOn || stateBusy || layoutBusy || (!hasTizen && !CONFIG.previewRuntime)) return;
    if (legacyRuntime) {
      stateBusy = true;
      return vetro('/status').then(function (d) { setNetworkStatus(!!(d.agent && d.agent.connected)); })
        .catch(function () { setNetworkStatus(false); }).then(function () { stateBusy = false; });
    }
    if (layoutDirty && hasInventory && hasTizen) return syncLayout();
    stateBusy = true;
    readState().then(function (d) {
      setNetworkStatus(true);
      if (pendingAmbient && pendingAmbient !== 'sending') {
        writeAmbient();
      } else if (d.ambient && !pendingAmbient) {
        var remoteAmbient = normalizeAmbient(Object.assign({}, ambientSettings, d.ambient));
        if (JSON.stringify(remoteAmbient) !== JSON.stringify(ambientSettings)) {
          ambientSettings = remoteAmbient;
          store('gh.corevo.ambient', ambientSettings);
          resetIdle();
        }
      }
      var privacy = typeof d.privacy === 'boolean' ? d.privacy : d.privacy && d.privacy.enabled;
      if (pendingPrivacy && pendingPrivacy !== 'sending') {
        writePrivacy();
      } else if (typeof privacy === 'boolean' && !pendingPrivacy && privacy !== uiSettings.privacy) {
        uiSettings.privacy = privacy;
        store('gh.corevo.ui', uiSettings);
        applyUiSettings();
      }
      if (!layoutDirty && !layoutBusy && hasInventory) adoptOrder(d.order);
    }).catch(function () { setNetworkStatus(false); }).then(function () { stateBusy = false; });
  }
  function setNetworkStatus(connected) {
    $('connection').textContent = virtualRoom ? 'Egen vy · ingen TV-spegling' : !hasTizen ?
      'Förhandsvisning' : connected ? 'Lokal styrning' : 'Styrning offline';
    $('connection').classList.toggle('offline', hasTizen && !connected);
  }

  /* ---------- app list ---------- */
  function iconUrl(path) {
    if (!path) return '';
    return /^(file|https?):/.test(path) ? path : 'file://' + path;
  }
  function getApps(cb, fail) {
    if (hasTizen) {
      tizen.application.getAppsInfo(function (list) {
        var standalone = list.some(function (a) { return a.id === TIZENTUBE; });
        cb(list.map(function (a) {
          var youtube = a.id === (standalone ? TIZENTUBE : TIZENBREW);
          return {id: a.id, name: youtube ? 'YouTube · ' + (standalone ? 'TizenTube' : 'TizenBrew') : a.name, icon: iconUrl(a.iconPath),
            show: !!(youtube || (a.show && !(standalone && a.id === TIZENBREW)))};
        }));
      }, fail);
    } else {
      cb((window.PREVIEW_APPS || []).slice());
    }
  }
  function appPreferenceId(id) {
    return id === TIZENTUBE ? TIZENBREW : id;
  }
  function brandOf(app) {
    var key = app.id + ' ' + app.name;
    for (var i = 0; i < BRANDS.length; i++) if (BRANDS[i][0].test(key)) return BRANDS[i];
    return [null, '14, 150, 138', ''];
  }
  function orderOf(app) {
    var key = app.id + ' ' + app.name;
    for (var i = 0; i < ORDER.length; i++) if (ORDER[i].test(key)) return i;
    return ORDER.length;
  }
  function cleanName(name) { return String(name || '').replace(/ - .*$/, ''); }
  function pickUserApps(all) {
    var seen = Object.create(null);
    var mine = store('gh.order') || [];
    return all.filter(function (a) {
      if (!a.show || HIDDEN.test(a.id) || a.id.indexOf(SELF) === 0 || /^CorevoLive(?:\.|$)/i.test(a.id)) return false;
      if (!STORE_ID.test(a.id) && EXTRA_APPS.indexOf(a.id) < 0) return false;
      var key = a.id;
      if (seen[key]) return false;
      return (seen[key] = true);
    }).sort(function (a, b) {
      // Your own order (Move in the app menu) wins; apps you haven't placed follow in the default order.
      var ia = mine.indexOf(appPreferenceId(a.id)), ib = mine.indexOf(appPreferenceId(b.id));
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
      return orderOf(a) - orderOf(b) || a.name.localeCompare(b.name);
    });
  }

  var APP_SORTS = {manual: 'Egen ordning', name: 'Namn A–Ö', recent: 'Senast öppnade', category: 'Kategori'};
  function appCategory(app) {
    var name = app.id + ' ' + app.name;
    if (/spotify|music|deezer|tidal|radio/i.test(name)) return 'Musik och radio';
    if (/steam|xbox|geforce|game/i.test(name)) return 'Spel';
    if (/youtube|netflix|disney|prime|tv|video|plex|jellyfin|emby|max|hbo|film|play/i.test(name)) return 'Film och TV';
    return 'Övrigt';
  }
  function sortedLibraryApps() {
    var mode = uiSettings.appSort, recent = store('gh.corevo.recentApps') || {};
    if (mode === 'manual') return userApps.slice();
    return userApps.slice().sort(function (a, b) {
      if (mode === 'recent') {
        var at = Number(recent[appPreferenceId(a.id)]) || 0, bt = Number(recent[appPreferenceId(b.id)]) || 0;
        if (at !== bt) return bt - at;
      }
      if (mode === 'category') {
        var group = appCategory(a).localeCompare(appCategory(b), 'sv-SE');
        if (group) return group;
      }
      return cleanName(a.name).localeCompare(cleanName(b.name), 'sv-SE');
    });
  }
  function rememberLaunch(id) {
    if (guestMode()) return;
    var previous = store('gh.corevo.recentApps') || {}, next = {};
    next[appPreferenceId(id)] = Date.now();
    Object.keys(previous).sort(function (a, b) { return previous[b] - previous[a]; }).slice(0, 99).forEach(function (key) {
      if (key !== appPreferenceId(id) && Number.isFinite(previous[key])) next[key] = previous[key];
    });
    store('gh.corevo.recentApps', next);
  }
  function openAppSort() {
    var entries = Object.keys(APP_SORTS).map(function (mode) {
      return [(uiSettings.appSort === mode ? 'Valt · ' : '') + APP_SORTS[mode], function () {
        updateUi('appSort', mode);
        closeModal();
        buildGrid();
        refocus();
      }];
    });
    showMenu('Sortera appar', entries.concat([['Tillbaka', closeModal]]), {cls: 'menu',
      detail: 'Gäller appbiblioteket på den här enheten. Favoriter på Hem behåller din egen ordning. Kategorier grupperas efter appens namn.'});
  }

  var appFilter = 'all';
  var appCardAnchor;
  function openAppTools() {
    var visible = items('grid');
    var card = visible.find(function (tile) { return slotOf(tile) === appCardAnchor; });
    var entries = [];
    if (card) entries.push([card.dataset.name + ' · Appalternativ', function () {
      appMenu(card.dataset.launch, card.dataset.name, true, card);
    }]);
    entries.push(['Appalternativ för alla appar', openManageApps], ['Upptäck', function () { openCommunity(false); }],
      ['Öppna appar', openTasks], ['Hämta igen', openLibrary], ['Samsung Appar', openSamsungApps], ['Tillbaka', closeModal]);
    showMenu('Hantera appar', entries, {cls: 'menu'});
  }
  function withIcon(html, icon) {
    return icon ? html.replace('{icon}', icon) : html.replace(/<img[^>]*\{icon\}[^>]*>/, '');
  }

  /* ---------- tiles ---------- */
  function tileFor(app, opts) {
    var el = document.createElement('button');
    el.type = 'button';
    el.tabIndex = -1;
    el.setAttribute('aria-label', cleanName(app.name));
    el.className = 'tile focusable';
    el.dataset.launch = app.id;
    el.dataset.name = cleanName(app.name);
    if (app.icon && !app.svg) {
      var brand = brandOf(app);
      el.style.background = 'linear-gradient(150deg, rgba(' + brand[1] + ', .20), var(--deep) 80%)';
    }
    var art = !app.svg && artOf(app);
    if (art) {
      var drawing = document.createElement('div');
      drawing.className = 'app-art';
      drawing.setAttribute('aria-hidden', 'true');
      drawing.innerHTML = withIcon(art[2], app.icon);
      el.style.background = art[1];
      el.appendChild(drawing);
      // Only our own readable wordmarks can replace a caption. An unknown
      // installed icon is never assumed to contain the application's name.
      var readable = !!drawing.textContent.trim();
      el.classList.toggle('self-labelled', readable);
      el.dataset.artwork = readable ? 'wordmark' : 'icon';
      drawing.querySelectorAll('img').forEach(function (image) {
        image.decoding = 'async';
        image.onerror = function () {
          image.onerror = null;
          if (image.parentNode) image.parentNode.removeChild(image);
          if (!drawing.textContent.trim() && !drawing.querySelector('img,svg')) {
            drawing.appendChild(fallback(app));
            el.classList.add('self-labelled');
            el.dataset.artwork = 'fallback';
          }
        };
      });
      if (!readable && !drawing.querySelector('img,svg')) {
        drawing.appendChild(fallback(app));
        el.classList.add('self-labelled');
        el.dataset.artwork = 'fallback';
      }
    } else if (app.svg) {
      el.innerHTML = icon(app.svg) + '<div class="name">' + esc(app.name) + '</div>';
    } else if (app.icon) {
      var img = new Image();
      img.alt = '';
      img.decoding = 'async';
      el.dataset.artwork = 'icon';
      function showFallback() {
        img.onload = img.onerror = null;
        if (img.parentNode === el) el.replaceChild(fallback(app), img);
        el.classList.add('self-labelled');
        el.dataset.artwork = 'fallback';
      }
      img.onload = function () {
        // Tiny icons are usually the generic Tizen placeholder.
        if (img.naturalWidth < 130) showFallback();
        else if (img.naturalWidth >= 250) img.className = 'cover';
      };
      img.onerror = showFallback;
      el.appendChild(img);
      img.src = app.icon;
    } else {
      el.appendChild(fallback(app));
      el.classList.add('self-labelled');
      el.dataset.artwork = 'fallback';
    }
    if (opts && opts.label) {
      var l = document.createElement('div');
      l.className = 'label';
      var label = document.createElement('span');
      label.className = 'app-label-name';
      label.textContent = cleanName(app.name);
      l.appendChild(label);
      el.appendChild(l);
    }
    if (!app.svg) {
      var badge = document.createElement('div'); badge.className = 'lock-badge'; badge.innerHTML = icon('lock'); el.appendChild(badge);
      el.classList.toggle('locked', isLocked(app.id));
    }
    return el;
  }
  function fallback(app) {
    var d = document.createElement('div'); d.className = 'fallback'; d.textContent = cleanName(app.name); return d;
  }
  // A widget tile: drawn icon + label, runs `action` on OK.
  function actionTile(iconName, label, action) {
    var el = document.createElement('button');
    el.type = 'button';
    el.tabIndex = -1;
    el.setAttribute('aria-label', label);
    el.className = 'tile focusable';
    el.innerHTML = icon(iconName) + '<div class="name">' + esc(label) + '</div>';
    el._action = action;
    return el;
  }

  /* Kvarteret is part of the existing Home page; all actions keep the original router. */
  var homeHasFocus = true, homePageActive = true, kvarteretVisible = true;
  var kvarteret = null, kvarteretSaved = store('gh.corevo.kvarteret') || {};
  var kvarteretPrefs = {motion: kvarteretSaved.motion === true,
    camera: ['south', 'east', 'north', 'west', 'map'].indexOf(kvarteretSaved.camera) >= 0 ? kvarteretSaved.camera : 'south',
    time: ['auto', 'dawn', 'day', 'dusk', 'night'].indexOf(kvarteretSaved.time) >= 0 ? kvarteretSaved.time : 'auto'};
  if (kvarteretPrefs.camera === 'map' && ['south','east','north','west'].indexOf(kvarteretSaved.camera3d) >= 0) kvarteretPrefs.camera3d = kvarteretSaved.camera3d;
  if (['area','home','route'].indexOf(kvarteretSaved.view) >= 0) kvarteretPrefs.view = kvarteretSaved.view;
  if (typeof kvarteretSaved.zoom === 'number' && kvarteretSaved.zoom >= 1 && kvarteretSaved.zoom <= 1.7) kvarteretPrefs.zoom = kvarteretSaved.zoom;
  var daylightCacheKey = '', daylightCache = null;
  function daylightState() {
    var location = place();
    if (!window.CorevoDaylight || !location) return null;
    var key = Math.floor(Date.now() / 60000) + '|' + location.lat + '|' + location.lon;
    if (key !== daylightCacheKey) {
      daylightCacheKey = key;
      daylightCache = window.CorevoDaylight.resolve({now:Date.now(),latitude:location.lat,longitude:location.lon});
    }
    return daylightCache && daylightCache.configured ? daylightCache : null;
  }
  var daylightVariables = ['--night','--deep','--deep-2','--chalk','--muted','--mint','--teal','--focus-text','--line','--photo-wash','--warning'];
  function applySolarTheme(appearance) {
    if (!appearance) return;
    var doc = document.documentElement;
    var solar = appearance.theme === 'auto' ? daylightState() : null;
    doc.dataset.solar = solar ? 'true' : 'false';
    daylightVariables.forEach(function (key) {
      var value = solar && solar.variables[key];
      if (value) { if (doc.style.getPropertyValue(key) !== value) doc.style.setProperty(key, value); }
      else if (doc.style.getPropertyValue(key)) doc.style.removeProperty(key);
    });
    var label = $('daylightStatus');
    if (label) label.textContent = solar ? {day:'Naturligt dagsljus',dawn:'Ljusnar med solen',dusk:'Mörknar med solen',night:'Mjukt nattljus'}[solar.phase] : 'Allt samlat på ett ställe.';
  }
  function kvarteretTime() {
    if (kvarteretPrefs.time !== 'auto') return kvarteretPrefs.time;
    var solar = daylightState();
    if (solar) return solar.phase;
    var hour = new Date().getHours();
    return hour < 5 || hour >= 22 ? 'night' : hour < 9 ? 'dawn' : hour < 17 ? 'day' : 'dusk';
  }
  function syncKvarteret() {
    if (!state) return;
    syncLiveSources();
    if (!areaEnabled()) { if (kvarteret) kvarteret.update({active:false}); return; }
    if (!window.CorevoKvarteret || !$('kvarteretCanvas')) return;
    if (!kvarteret) kvarteret = window.CorevoKvarteret.create({canvas: $('kvarteretCanvas'), World: window.CorevoNeighborhood, Data: window.CorevoAreaData,
      document: document, onSelect: function (place) {
        if (modal || guestMode()) return;
        if (place && place.type === 'stop') openTransit(place.id);
        else if (place === 'station') openPublicBoard('bus');
        else openKvarteret();
      }, onError: function () { $('kvarteretError').hidden = false; $('kvarteretError').textContent = 'Miljön kunde inte visas. Dina appar och kontroller fungerar fortfarande.'; }});
    // Native panels or a child frame may blur a still-visible Home. Keep its static image.
    var active = homePageActive && !document.hidden && kvarteretVisible && state.page === 'home' && !ambientOn;
    var sceneState = kvarteret.update({active: active, motion: kvarteretPrefs.motion && homeHasFocus && !modal && !(uiSettings && uiSettings.reduceMotion),
      camera: kvarteretPrefs.camera, time: kvarteretTime(), view: kvarteretPrefs.view || 'area', zoom: kvarteretPrefs.zoom || 1,
      weather: sceneWeather(), vehicles: busGPS ? busGPS.state().vehicles : []});
    if (sceneState && !sceneState.error) $('kvarteretError').hidden = true;
    var plan = kvarteretPrefs.camera === 'map';
    $('kvarteretView2d').setAttribute('aria-pressed', String(plan));
    $('kvarteretView3d').setAttribute('aria-pressed', String(!plan));
    $('kvarteretCanvas').setAttribute('aria-label', (customArea() ? 'Egen karta' : 'Fiktivt exempelområde') + (plan ? ' i 2D, planvy uppifrån' : ' i 3D, sned vy'));
    var reduced = !!(uiSettings && uiSettings.reduceMotion) || !!(sceneState && sceneState.reducedMotion);
    $('kvarteretMode').textContent = kvarteretPrefs.motion && reduced ? 'Minskad rörelse' : kvarteretPrefs.motion && modal ? 'Rörelse pausad' : kvarteretPrefs.motion ? 'Rörelse på' : 'Stilla miljö';
    $('kvarteretAreaLabel').textContent = customArea() ? 'EGEN KARTA · LOKAL KONFIGURATION' : 'FIKTIVT EXEMPEL · INGEN VERKLIG ADRESS';
    $('kvarteretCaption').textContent = {dawn:'En mjuk start på dagen.', day:'Lugnt, varmt och nära.', dusk:'Dags att landa en stund.', night:'Ett lugnt kvarter i nattljus.'}[kvarteretTime()];
  }
  function saveKvarteret() {
    if (guestMode()) return;
    if (store('gh.corevo.kvarteret', kvarteretPrefs) === null) toast('Valet gäller tills appen stängs. Det kunde inte sparas.');
    syncKvarteret();
  }
  function chooseKvarteretCamera(camera) {
    if (guestMode()) return;
    if (camera === 'map' && kvarteretPrefs.camera !== 'map') kvarteretPrefs.camera3d = kvarteretPrefs.camera;
    kvarteretPrefs.camera = camera;
    if (camera !== 'map') delete kvarteretPrefs.camera3d;
    saveKvarteret();
  }
  var mapReturnScroll = 0;
  function setMapExpanded(expanded) {
    if (!state || state.page !== 'home' || expanded && guestMode() || state.mapExpanded === expanded) return;
    if (expanded) mapReturnScroll = $('home').scrollTop;
    state.mapExpanded = expanded;
    document.documentElement.dataset.mapExpanded = String(expanded);
    $('kvarteretExpand').textContent = expanded ? 'Visa översikt' : 'Helskärm';
    $('kvarteretExpand').setAttribute('aria-expanded', String(expanded));
    state.row = expanded ? 0 : ROWS.home.indexOf('overview');
    if (expanded) state.cols.map = 0;
    else state.cols.overview = items('overview').indexOf($('kvarteretExpand'));
    $('home').scrollTop = expanded ? 0 : mapReturnScroll;
    syncKvarteret();
    if (kvarteret) kvarteret.resize();
    refocus();
  }
  function openKvarteret() {
    if (guestMode()) return;
    var cameras = {south:'Vinkel 1',east:'Vinkel 2',north:'Vinkel 3',west:'Vinkel 4',map:'2D uppifrån'};
    var light = {auto:'Följ solen',dawn:'Morgon',day:'Dag',dusk:'Skymning',night:'Natt'};
    function cycle(key, values) {
      var current = kvarteretPrefs[key];
      if (current === undefined) current = key === 'view' ? 'area' : key === 'zoom' ? 1 : current;
      var next = values[(values.indexOf(current) + 1) % values.length];
      if (key === 'camera') chooseKvarteretCamera(next);
      else { kvarteretPrefs[key] = next; saveKvarteret(); }
      openKvarteret();
    }
    showMenu('Ditt kvarter', [
      [state.mapExpanded ? 'Visa översikt' : 'Visa kartan i helskärm', function () { closeModal(); setMapExpanded(!state.mapExpanded); }],
      ['Kameravinkel · ' + cameras[kvarteretPrefs.camera], function () { cycle('camera', Object.keys(cameras)); }],
      ['Ljus · ' + light[kvarteretPrefs.time], function () { cycle('time', Object.keys(light)); }],
      ['Rörelse · ' + (kvarteretPrefs.motion ? 'På' : 'Av'), function () { kvarteretPrefs.motion = !kvarteretPrefs.motion; saveKvarteret(); openKvarteret(); }],
      ['Använd Kvarterets färger', function () {
        if (!store('gh.corevo.beforeKvarteretAppearance')) store('gh.corevo.beforeKvarteretAppearance',
          {preset:uiSettings.preset,theme:uiSettings.theme,background:uiSettings.background});
        setAppearance(Object.assign({}, uiSettings, {preset:'mint',theme:'auto',background:{id:'none',dim:0}}), sharedRevision || 'local').then(function (saved) {
          if (saved) { toast('Kvarterets färger är valda'); closeModal(); } else { toast(configStatus); openKvarteret(); }
        });
      }],
      ['Bluetooth-ljud', function () { openApp('org.tizen.btaudiolist', 'Bluetooth-ljud'); }],
      ['Tidigare färger', function () {
        var previous = store('gh.corevo.beforeKvarteretAppearance');
        if (!previous) return toast('Inget tidigare färgval har ersatts.');
        setAppearance(Object.assign({}, uiSettings, previous), sharedRevision || 'local').then(function (saved) {
          if (saved) { toast('Tidigare utseende är återställt'); closeModal(); }
        });
      }],
      ['Utsnitt · ' + ({area:'Hela området',home:'Referenspunkten',route:'Bussvägen'}[kvarteretPrefs.view || 'area']), function () { cycle('view',['area','home','route']); }],
      ['Zoom · ' + Math.round((kvarteretPrefs.zoom || 1) * 100) + ' %', function () { cycle('zoom',[1,1.2,1.4,1.7]); }],
      ['Hållplatser och GPS', function () { openTransit(); }],
      ['Kartkälla och precision', openAreaSources],
      ['Tillbaka', closeModal]
    ], {cls:'menu', detail:customArea() ? 'Egen lokalt konfigurerad karta. GPS kräver en vald källa och matchande koordinatregistrering. Rörelse är av som standard.' : 'Fiktivt exempelområde utan verklig adress, geografi eller busspositioner. Väder och solstyrda färger kräver en plats som du själv väljer.'});
  }

  /* Home overview owns only the public map and departures. */
  function homeLocal(value) {
    var parts = {};
    new Intl.DateTimeFormat('sv-SE', {timeZone:LOCAL_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(value)).forEach(function (part) { parts[part.type] = part.value; });
    return {date:parts.year+'-'+parts.month+'-'+parts.day,hour:Number(parts.hour)%24,minute:Number(parts.minute)};
  }
  var homeBoardTimer = null;
  function paintHomeOverview() {
    $('homeOverview').hidden = false;
    $('homeOverview').dataset.business = 'false';
    $('homeOverview').dataset.map = String(areaEnabled());
    $('kvarteretStage').hidden = !areaEnabled();
    $('homeOverview').dataset.private = privateView() ? 'true' : 'false';
    var departuresVisible = !privateView() && !!transit && transit.state().status !== 'unconfigured';
    document.querySelector('.home-departures').hidden = !departuresVisible;
    $('homeOverview').dataset.transit = String(departuresVisible);
    $('homeOverview').hidden = !areaEnabled() && !departuresVisible;
    ['kvarteretView2d','kvarteretView3d','kvarteretExpand','kvarteretSettings'].forEach(function (id) { $(id).hidden = !!guestMode(); });
    if (guestMode() && state.mapExpanded) setMapExpanded(false);
    syncKvarteret();
    var board = $('homeDeparturesBoard');
    if (privateView() || document.hidden || state.page !== 'home' || ambientOn) {
      clearTimeout(homeBoardTimer); homeBoardTimer = null; liveReady = false; syncLiveSources(); board.textContent = ''; return;
    }
    if (homeBoardTimer) return;
    if (liveReady) { syncLiveSources(); paintTransit(); return; }
    homeBoardTimer = setTimeout(function () {
      homeBoardTimer = null;
      if (!privateView() && state.page === 'home' && !ambientOn && !document.hidden) {
        liveReady = true; syncLiveSources(); paintTransit();
      }
    }, 250);
  }

  /* ---------- rendering ---------- */
  var userApps = [], allApps = [], hasInventory = false;
  var appsSignature = '', deferredInventory;
  var inventoryPending = false, inventoryCacheShown = false, inventoryCacheTried = false;
  var APP_CACHE = 'gh.corevo.apps.cache.v1', APP_CACHE_AGE = 7 * 86400000;
  function inventoryStatus(message) {
    $('inventoryStatus').textContent = message || '';
    $('inventoryStatus').hidden = !message;
    // Pending/error is not evidence of an empty installed-app list.
    $('emptyApps').hidden = !hasInventory || !!pinnedApps().length;
  }
  function validCachedApp(app) {
    return !!app && typeof app.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(app.id) &&
      typeof app.name === 'string' && app.name.length > 0 && app.name.length <= 200 &&
      app.icon === '' && typeof app.show === 'boolean';
  }
  function readAppsCache() {
    var cached = store(APP_CACHE), now = Date.now(), seen = Object.create(null);
    if (!cached || cached.version !== 1 || typeof cached.at !== 'number' || !isFinite(cached.at) ||
        cached.at > now + 300000 || now - cached.at > APP_CACHE_AGE || !Array.isArray(cached.apps) ||
        cached.apps.length > 1000 || !cached.apps.every(function (app) {
          if (!validCachedApp(app) || seen[app.id]) return false;
          seen[app.id] = true; return true;
        })) return null;
    return cached.apps;
  }
  function saveAppsCache(all) {
    var seen = Object.create(null);
    // Retain metadata only; icons always come from the current SDK result.
    var apps = all.map(function (app) { return {id:app.id,name:app.name,icon:'',show:!!app.show}; })
      .filter(function (app) {
        if (!validCachedApp(app) || seen[app.id]) return false;
        seen[app.id] = true; return true;
      });
    if (apps.length <= 1000) store(APP_CACHE, {version:1,at:Date.now(),apps:apps});
  }
  function refreshApps() {
    if (inventoryPending) return;
    if (hasTizen && !inventoryCacheTried) {
      inventoryCacheTried = true;
      var cached = readAppsCache();
      if (cached) { inventoryCacheShown = true; render(cached); }
    }
    if (hasTizen) inventoryStatus(inventoryCacheShown && !hasInventory ?
      'Visar sparad applista · kontrollerar TV:n …' : 'Kontrollerar TV:ns appar …');
    inventoryPending = true;
    function failed() {
      inventoryPending = false;
      inventoryStatus(inventoryCacheShown || hasInventory ?
        'Kunde inte uppdatera · visar senast lästa appar' : 'TV:ns applista kunde inte läsas. Öppna Hem igen för att försöka på nytt.');
    }
    try { getApps(function (all) {
      inventoryPending = false;
      hasInventory = true;
      inventoryCacheShown = false;
      if (hasTizen) saveAppsCache(all);
      inventoryStatus('');
      var signature = JSON.stringify(all);
      if (signature === appsSignature) {
        deferredInventory = null;
        if (state.page === 'apps' && !$('appsGrid').firstChild) buildGrid();
        if (!document.querySelector('.page .focused, #topbar .focused')) refocus();
        return;
      }
      var focused = current();
      if (appsSignature && focused && focused.dataset.launch &&
          all.some(function (app) { return app.id === focused.dataset.launch && app.show !== false; })) {
        deferredInventory = {apps: all, signature: signature};
        return;
      }
      deferredInventory = null;
      appsSignature = signature;
      render(all);
      publishLayout();
    }, failed); } catch (error) { failed(); }
  }

  function pinnedApps() {
    var pins = uiSettings.pinnedAppIds;
    if (Array.isArray(pins)) return pins.map(function (id) {
      return userApps.find(function (app) { return app.id === id || appPreferenceId(app.id) === id; });
    }).filter(Boolean);
    var preferred = userApps.filter(function (app) {
      return app.id === TIZENTUBE || app.id === TIZENBREW || /spotify|zinatv/i.test(app.name);
    });
    return preferred.concat(userApps.filter(function (app) {
      return app.id !== '9Ur5IzDKqV.TizenYouTube' && preferred.indexOf(app) === -1;
    })).slice(0, 6);
  }
  function render(all) {
    var focused = current();
    var focusedId = focused && focused.dataset.launch;
    var installed = Object.create(null);
    all.forEach(function (a) { installed[a.id] = a; });
    userApps = pickUserApps(all);
    allApps = all;
    var row = $('appsRow'); row.innerHTML = '';
    var favorites = pinnedApps();
    $('emptyApps').hidden = !hasInventory || !!favorites.length;
    favorites.forEach(function (a) { row.appendChild(tileFor(a, {label: true})); });

    var tv = $('tvRow'); tv.innerHTML = '';
    TV_ROW.filter(function (t) { return !hasTizen || installed[t.id] || t.id === 'sources'; })
      .forEach(function (t) { tv.appendChild(tileFor({id: t.id, name: t.name, svg: t.icon})); });

    // The Apps grid repeats every tile (and decodes every icon again): build it only while it's open.
    if (state.page === 'apps') buildGrid(); else $('appsGrid').innerHTML = '';

    var saved = viewFocus[state.page];
    var anchor = focusedId || (saved && saved.row === state.row && saved.id) ||
      (state.page === 'home' && rowName() === 'apps' && store('gh.corevo.lastHomeApp'));
    if (anchor && rowName() !== 'top') {
      var next = items(rowName()).findIndex(function (tile) { return slotOf(tile) === anchor || appPreferenceId(tile.dataset.launch) === anchor; });
      if (next !== -1) state.cols[rowName()] = next;
    }
    refocus();
    if (quickHome) { quickHome.publish(); quickHome.receive(); }
  }


  var communityToken = '';
  var communityStates = {
    fresh: '', stale: 'Katalogen är gammal.', offline: 'Offline. Visar senast verifierade katalog om den finns.',
    error: 'Katalogen kunde inte verifieras.'
  };
  var communityJobs = {waiting_approval: 'Väntar på godkännande', installing: 'Installerar',
    installed: 'Installerad', failed: 'Misslyckad'};

  function communityBase() {
    try {
      var endpoint = new URL(CONFIG.communityOrigin || (!hasTizen ? location.origin : ''));
      if (endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) return '';
      if (endpoint.protocol === 'https:' || !hasTizen && endpoint.origin === location.origin) return endpoint.origin;
    } catch (e) {}
    return '';
  }
  function communityCall(base, path, data) {
    var headers = {Accept: 'application/json'};
    if (communityToken) headers.Authorization = 'Bearer ' + communityToken;
    if (data) headers['Content-Type'] = 'application/json';
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 40000);
    return fetch(base + '/api/v1/community' + path, {method: data ? 'POST' : 'GET', headers: headers,
      credentials: communityToken ? 'omit' : 'same-origin', redirect: 'error',
      signal: controller.signal, body: data ? JSON.stringify(data) : undefined}).then(function (response) {
        if (response.status === 401) communityToken = '';
        return response.json().then(function (value) {
          if (!response.ok) { var error = new Error(value.error && value.error.message); error.status = response.status; throw error; }
          return value;
        });
    }).finally(function () { clearTimeout(timeout); });
  }
  function communityAccess(base, updates) {
    openModal('<h3>Åtkomst till katalogen</h3><p class="m-text">Ange en befintlig Corevo-åtkomstnyckel. Nyckeln sparas inte.</p>' +
      '<input class="search-field" id="communityAccess" aria-label="Corevo-åtkomstnyckel" type="password" ' +
      'autocomplete="off" maxlength="150">' + menuItem('Anslut') + menuItem('Tillbaka'), {cls: 'menu'});
    function connect() {
      var field = $('communityAccess');
      communityToken = field.value.trim();
      field.value = '';
      if (communityToken) openCommunity(updates);
    }
    bindItems([connect, closeModal]);
    $('communityAccess').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.stopPropagation(); connect(); }
    });
  }
  function communityInfo(row, index, base, back) {
    var compatibility = {verified: 'Verifierad', incompatible: 'Ej kompatibel', unknown: 'Okänd'};
    var flagNames = {root: 'Root', 'closed-source': 'Sluten källkod', 'self-updating': 'Uppdaterar sig själv'};
    var details = [row.version, row.variant, row.minTizen && 'Tizen ' + row.minTizen + '+',
      row.installed === null && 'Installationsstatus okänd',
      row.certificate === 'partner' ? 'Partnercertifikat' : 'Publikt certifikat',
      row.settings && ('Särskilda inställningar' + (row.settingNames && row.settingNames.length ? ': ' + row.settingNames.join(', ') : '')), row.flags.map(function (flag) { return flagNames[flag] || flag; }).join(', ')]
      .filter(Boolean).join(' · ');
    var versions = row.installedVersion ? '<dl class="catalog-versions"><div><dt>På TV:n</dt><dd>' +
      esc(row.installedVersion) + '</dd></div><div><dt>I katalogen</dt><dd>' +
      esc(row.version || 'Okänd') + '</dd></div></dl>' : '';
    var job = index.jobs.find(function (entry) { return entry.file === row.file && entry.snapshot === index.snapshot; });
    var hasActiveJob = job && (job.status === 'waiting_approval' || job.status === 'installing');
    var html = '<h3>' + esc(row.name) + '</h3><p class="m-text">' + esc(row.description) + '</p><p class="m-text">' +
      esc(compatibility[row.compatibility] || 'Okänd') + ' · ' + esc(details) + '</p>' + versions +
      '<p id="communityJobStatus" class="m-text" role="status">' + (job ? esc(communityJobs[job.status] || job.status) : '') + '</p>';
    var actions = [];
    if (row.source) { html += menuItem('Appens källkod och support'); actions.push(function () { window.open(row.source, '_blank', 'noopener'); }); }
    if (row.installed === true && userApps.some(function (app) { return app.id === row.appId; })) {
      html += menuItem('Öppna');
      actions.push(function () { closeModal(); openApp(row.appId, row.name); });
    }
    if (hasActiveJob) {
      html += menuItem('Läs jobbstatus');
      actions.push(back);
    } else if (index.status === 'fresh' && index.installerConfigured && row.compatibility === 'verified' &&
        (row.installed === false || row.update === 'available')) {
      var pending = false, requestKey;
      html += menuItem(row.installed ? 'Begär uppdatering' : 'Begär installation');
      actions.push(function () {
        if (pending || job && (job.status === 'waiting_approval' || job.status === 'installing')) return;
        if (!requestKey) requestKey = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (n) {
          return ('0' + n.toString(16)).slice(-2);
        }).join('');
        pending = true;
        var active = modal;
        $('communityJobStatus').textContent = 'Skickar begäran …';
        communityCall(base, '/jobs', {file: row.file, snapshot: index.snapshot, requestKey: requestKey}).then(function (result) {
          job = result;
          if (active === modal) $('communityJobStatus').textContent = communityJobs[result.status] || result.status;
        }).catch(function (error) {
          if (active === modal) $('communityJobStatus').textContent = error.message || 'Begäran kunde inte bekräftas.';
        }).finally(function () { pending = false; });
      });
    }
    actions.push(back);
    openModal(html + menuItem('Tillbaka'), {cls: 'menu', onBack: back});
    bindItems(actions);
  }
  function openCommunity(updates, page) {
    if (guestMode()) { communityToken = ''; return; }
    var title = updates ? 'Uppdateringar' : 'Upptäck';
    var storeApp = allApps.find(function (app) { return app.id === 'A2STVStore.Store'; });
    var storeLink = storeApp ? menuItem('Öppna Apps2Samsung TV-Store') : '';
    function openStore() { closeModal(); openApp(storeApp.id, 'Apps2Samsung TV-Store'); }
    var base = communityBase();
    var back = function () { openCommunity(updates, page); };
    if (!base) {
      openModal('<h3>' + title + '</h3><p class="m-text">Communitykatalogen är inte konfigurerad för den här TV:n.</p>' +
        storeLink + menuItem('Tillbaka'), {cls: 'menu'});
      bindItems(storeApp ? [openStore, closeModal] : [closeModal]);
      return;
    }
    if (hasTizen && !communityToken) { communityAccess(base, updates); return; }
    openModal('<h3>' + title + '</h3><p class="m-text" role="status">Läser katalogen …</p>' + menuItem('Tillbaka'), {cls: 'menu'});
    bindItems([closeModal]);
    var active = modal;
    communityCall(base, '').then(function (index) {
      if (active !== modal || guestMode()) return;
      var position = page || 0;
      var rows = index.apps.filter(function (row) { return updates ? row.update === 'available' : !row.installed; });
      var count = index.apps.filter(function (row) { return row.update === 'available'; }).length;
      $('appUpdates').textContent = index.status === 'fresh' && index.device.verified ?
        'Uppdateringar' + (count ? ' (' + count + ')' : '') : 'Uppdateringar · okänt';
      var status = communityStates[index.status] || '';
      if (updates && !index.device.verified) status += (status ? ' ' : '') + 'Installerade versioner kan inte bekräftas.';
      var html = '<h3>' + title + '</h3><p class="m-text" role="status">' + esc(status ||
        (rows.length ? index.release || '' : updates ? 'Inga verifierbara uppdateringar.' : 'Inga communityappar att visa.')) + '</p>';
      var actions = [];
      html += '<div class="m-scroll">';
      rows.slice(position, position + 20).forEach(function (row) {
        html += menuItem(row.name + (row.variant ? ' · ' + row.variant : '') +
          (row.installedVersion && row.update === 'available' && row.version ? ' · ' + row.installedVersion + ' → ' + row.version :
            row.installed === true && row.update === 'available' ? ' · Uppdatering' : row.compatibility !== 'verified' ? ' · Visa information' : ''));
        actions.push(function () { communityInfo(row, index, base, back); });
      });
      index.jobs.slice(0, 8).forEach(function (job) {
        html += '<p class="m-text">' + esc(job.name + ' · ' + (communityJobs[job.status] || job.status)) + '</p>';
      });
      html += '</div>';
      if (position) { html += menuItem('Föregående sida'); actions.push(function () { openCommunity(updates, position - 20); }); }
      if (position + 20 < rows.length) { html += menuItem('Nästa sida'); actions.push(function () { openCommunity(updates, position + 20); }); }
      actions.push(back, function () {
        window.open('https://github.com/Apps2Samsung/tizen-community-packages', '_blank', 'noopener');
      });
      if (storeApp) actions.push(openStore);
      actions.push(closeModal);
      openModal(html + menuItem('Uppdatera') + menuItem('Apps2Samsung communitykatalog') + storeLink + menuItem('Tillbaka'), {cls: 'menu'});
      bindItems(actions);
    }).catch(function (error) {
      if (active !== modal) return;
      $('appUpdates').textContent = 'Uppdateringar · okänt';
      if (error.status === 401 && hasTizen) { communityAccess(base, updates); return; }
      openModal('<h3>' + title + '</h3><p class="m-text">' +
        esc(error.status === 401 ? 'Logga in på Corevo för att läsa katalogen.' : 'Katalogen kan inte nås just nu.') +
        '</p>' + menuItem('Försök igen') + storeLink + menuItem('Tillbaka'), {cls: 'menu'});
      bindItems(storeApp ? [back, openStore, closeModal] : [back, closeModal]);
    });
  }


  /* ---------- 5-way navigation ---------- */
  var ROWS = {home: ['top', 'overview', 'apps', 'tv', 'controls'], apps: ['top', 'app-tools', 'grid', 'app-context']};
  var viewFocus = Object.create(null);
  var ROW_EL = {apps: 'appsRow', tv: 'tvRow', controls: 'ctrlRow', grid: 'appsGrid'};
  var state = {page: 'home', mapExpanded: false, row: 2, cols: {map: 0, top: 0, 'app-tools': 0, overview: 0, apps: 0, tv: 0, controls: 0, grid: 0, 'app-context': 0}};
  var focusedTile, focusSaveTimer;

  function pageRows() { return state.page === 'home' && state.mapExpanded ? ['map'] : ROWS[state.page]; }
  function rowName() { return pageRows()[state.row]; }
  function mapControls() { return [$('kvarteretView2d'), $('kvarteretView3d'), $('kvarteretExpand'), $('kvarteretSettings')].filter(visibleControl); }
  function children(id) { return Array.prototype.slice.call($(id).children); }
  function items(name) {
    if (name === 'app-tools') return guestMode() ? [] :
      Array.prototype.filter.call($('appTools').querySelectorAll('.focusable'), visibleControl);
    if (name === 'app-context') return [$('appFeatureOptions')].filter(visibleControl);
    if (name === 'top') {
      return Array.prototype.slice.call(document.querySelectorAll('#topbar .focusable')).filter(visibleControl);
    }
    if (name === 'map') return mapControls();
    if (name === 'overview') return mapControls().concat([$('homeDepartureDetails')].filter(visibleControl));
    return ROW_EL[name] ? children(ROW_EL[name]).filter(function (el) {
      return visibleControl(el) && (!guestMode() || !el.classList.contains('owner-control'));
    }) : [];
  }
  function visibleControl(el) {
    return !!el && !el.hidden && !el.disabled && !el.closest('[hidden]') &&
      getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0;
  }
  function focusElement(el) {
    if (!el || modal && !modal.el.contains(el) || modal && modal.input === document.activeElement) return;
    try { el.focus({preventScroll: true}); } catch (e) { el.focus(); }
  }
  function current() { var list = items(rowName()); return list[Math.min(state.cols[rowName()], list.length - 1)]; }

  function refocus() {
    var name = rowName(), list = items(name);
    if (!list.length) {
      if (state.row > 0 && state.page === 'home' && name === 'apps' && items('tv').length) { state.row++; return refocus(); }
      if (state.row > 0) { state.row--; return refocus(); }
      return;
    }
    state.cols[name] = Math.max(0, Math.min(state.cols[name] || 0, list.length - 1));
    var el = list[state.cols[name]];
    if (name === 'grid') { appCardAnchor = slotOf(el); paintAppFeature(el); }
    if (el !== focusedTile) {
      if (focusedTile) focusedTile.classList.remove('focused');
      el.classList.add('focused');
      focusedTile = el;
      if (name === 'apps' && !moving && !arranging && !guestMode()) {
        clearTimeout(focusSaveTimer);
        focusSaveTimer = setTimeout(function () { store('gh.corevo.lastHomeApp', appPreferenceId(el.dataset.launch)); }, 350);
      }
    }
    scrollInto(name, el);
    document.querySelectorAll('#topbar .focusable, .page .focusable').forEach(function (node) { node.tabIndex = node === el ? 0 : -1; });
    if (!modal && !ambientOn) focusElement(el);
    if (name !== 'top' && name !== 'map') viewFocus[state.page] = {row: state.row, id: slotOf(el), scroll: $(state.page).scrollTop};
    if (!el.dataset.launch && deferredInventory) {
      var next = deferredInventory;
      deferredInventory = null;
      appsSignature = next.signature;
      render(next.apps);
      publishLayout();
    }
  }

  function slotOf(element) {
    return element && (element.dataset.launch || element.dataset.control || element.dataset.anchor || element.dataset.tab || element.id);
  }
  function parentGeometry(node) {
    var top = node.offsetTop, left = node.offsetLeft;
    return {top: top, left: left, bottom: top + node.offsetHeight, right: left + node.offsetWidth};
  }
  function columns(tiles) {
    if (!tiles.length) return 1;
    var top = tiles[0].offsetTop;
    var nextRow = tiles.findIndex(function (tile) { return tile.offsetTop > top + 2; });
    return nextRow === -1 ? tiles.length : nextRow;
  }
  function scrollInto(name, el) {
    if (name === 'top' || name === 'map') return;
    var page = $(state.page), scroller = page.querySelector('.scroller'), padding = 14;
    if (name === 'apps' || name === 'tv' || name === 'controls') {
      var row = el.parentNode, card = parentGeometry(el);
      var width = row.clientWidth;
      var offset = row.scrollLeft;
      if (card.left < offset + padding) row.scrollLeft = Math.max(0, card.left - padding);
      else if (card.right > offset + width - padding) row.scrollLeft = card.right - width + padding;
    }
    var cardTop = el.getBoundingClientRect().top, pageTop = page.getBoundingClientRect().top;
    var top = cardTop - pageTop + page.scrollTop, bottom = top + el.offsetHeight;
    if (top < page.scrollTop + padding) page.scrollTop = Math.max(0, top - padding);
    else if (bottom > page.scrollTop + page.clientHeight - padding) {
      page.scrollTop = Math.min(scroller.offsetHeight - page.clientHeight, bottom - page.clientHeight + padding);
    }
  }
  function move(dx, dy) {
    var name = rowName(), list = items(name);
    if (!list.length) return;
    var grid = name === 'grid' || name === 'apps';
    var count = grid ? columns(list) : list.length;
    var position = state.cols[name] || 0;
    // The Home mosaic has cards at different heights; follow their visible positions.
    if (name === 'overview') {
      var origin = list[position].getBoundingClientRect(), nearest = -1, score = Infinity;
      list.forEach(function (element, index) {
        if (index === position) return;
        var rect = element.getBoundingClientRect();
        if (dy && (rect.right + 48 < origin.left || rect.left - 48 > origin.right)) return;
        var x = rect.left + rect.width / 2 - origin.left - origin.width / 2;
        var y = rect.top + rect.height / 2 - origin.top - origin.height / 2;
        var along = dx ? x * dx : y * dy, across = Math.abs(dx ? y : x);
        if (along < 8) return;
        var candidate = along + across * 2;
        if (candidate < score) { score = candidate; nearest = index; }
      });
      if (nearest !== -1) { state.cols[name] = nearest; return refocus(); }
      if (dx) return;
    }
    if (dx) {
      if (name === 'app-context' && dx < 0) { state.row--; return refocus(); }
      if (name === 'grid' && dx > 0 && (position % count === count - 1 || position === list.length - 1) &&
          items('app-context').length) { state.row++; return refocus(); }
      var start = grid ? Math.floor(position / count) * count : 0;
      state.cols[name] = Math.max(start, Math.min(list.length - 1, start + count - 1, position + dx));
      return refocus();
    }
    var nextGridRow = (Math.floor(position / count) + dy) * count;
    if (grid && nextGridRow >= 0 && nextGridRow < list.length) {
      state.cols[name] = Math.min(nextGridRow + position % count, list.length - 1);
      return refocus();
    }
    var rows = pageRows(), next = state.row + dy;
    while (next >= 0 && next < rows.length && !items(rows[next]).length) next += dy;
    if (next < 0 || next >= rows.length) return;
    state.row = next;
    refocus();
  }

  var featuredTile;
  function paintAppFeature(tile) {
    var pane = $('appFeature');
    if (!tile || guestMode()) {
      pane.hidden = true;
      featuredTile = null;
      return;
    }
    pane.hidden = false;
    if (tile === featuredTile) return;
    featuredTile = tile;
    var app = userApps.find(function (entry) { return entry.id === tile.dataset.launch; });
    var art = $('appFeatureArt');
    var graphic = tile.querySelector('.app-art, img, .fallback');
    art.innerHTML = '';
    if (graphic) art.appendChild(graphic.cloneNode(true));
    art.style.background = tile.style.background;
    $('appFeatureName').textContent = tile.dataset.name;
    $('appFeatureMeta').textContent = (app ? appCategory(app) : 'Installerad') +
      (app && pinnedApps().indexOf(app) !== -1 ? ' · Favorit' : '');
  }
  function buildGrid() {
    var grid = $('appsGrid'); grid.innerHTML = '';
    var apps = sortedLibraryApps();
    if (!guestMode() && appFilter === 'all' && uiSettings.appSort === 'manual') {
      var favorites = pinnedApps();
      apps = favorites.concat(apps.filter(function (app) { return favorites.indexOf(app) === -1; }));
    }
    if (!guestMode() && appFilter === 'favorites') apps = pinnedApps();
    if (!guestMode() && appFilter === 'recent') {
      var recent = store('gh.corevo.recentApps') || {};
      apps = apps.filter(function (app) { return recent[appPreferenceId(app.id)] > 0; }).sort(function (a, b) {
        return recent[appPreferenceId(b.id)] - recent[appPreferenceId(a.id)];
      });
    }
    apps.forEach(function (a) {
      var tile = tileFor(a, {label: true});
      if (uiSettings.appSort === 'category') {
        var group = document.createElement('span'); group.className = 'app-group'; group.textContent = appCategory(a);
        tile.querySelector('.label').appendChild(group);
        tile.classList.add('has-category');
      }
      grid.appendChild(tile);
    });
    document.querySelectorAll('[data-app-filter]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.appFilter === appFilter));
    });
    var retained = Array.prototype.findIndex.call(grid.children, function (tile) { return slotOf(tile) === appCardAnchor; });
    state.cols.grid = Math.max(0, retained);
    paintAppFeature(grid.children[state.cols.grid]);
    var empty = $('appsFilterEmpty');
    empty.hidden = apps.length > 0;
    empty.textContent = appFilter === 'favorites' ? 'Inga favoriter har fästs.' :
      appFilter === 'recent' ? 'Inga nyligen öppnade appar.' : 'Inga installerade appar kan visas.';
    $('appSort').textContent = 'Sortera · ' + APP_SORTS[uiSettings.appSort];
  }
  function setPage(page) {
    if (state.mapExpanded) setMapExpanded(false);
    if (page !== state.page && rowName() !== 'top') {
      viewFocus[state.page] = {row: state.row, id: slotOf(current()), scroll: $(state.page).scrollTop};
    }
    state.page = page;
    document.querySelectorAll('.page').forEach(function (p) { p.classList.toggle('active', p.id === page); });
    if (page !== 'home') {
      clearTimeout(homeBoardTimer); homeBoardTimer = null; liveReady = false; $('homeDeparturesBoard').textContent = '';
    } else paintHomeOverview();
    syncKvarteret();
    if (page === 'apps') buildGrid(); else $('appsGrid').innerHTML = '';
    document.querySelectorAll('.tab').forEach(function (t) {
      var active = t.dataset.tab === page;
      t.classList.toggle('active', active);
      if (active) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    var saved = viewFocus[page];
    state.row = saved ? saved.row : page === 'home' ? 2 : 1;
    if (saved) {
      var list = items(rowName());
      var index = list.findIndex(function (el) { return slotOf(el) === saved.id; });
      if (index !== -1) state.cols[rowName()] = index;
      $(page).scrollTop = saved.scroll;
    }
    if (page === 'home') paintSignage();
    else stopSignage();
    resetIdle();
  }

  function saveStartView() {
    if (guestMode() || store('gh.corevo.resumeView') !== true) return;
    var saved = viewFocus[state.page];
    if (saved) store('gh.corevo.startView', {page: state.page, row: saved.row, id: saved.id, scroll: saved.scroll});
  }
  function activate() {
    var el = current();
    if (!el) return;
    if (el.dataset.tab) {
      setPage(el.dataset.tab);
      state.cols.top = items('top').indexOf(el);
      return refocus();
    }
    if (el._action) return el._action(el);
    if (el.dataset.launch) openApp(el.dataset.launch, el.dataset.name);
  }

  // Long-press OK on an app opens its menu (lock / unlock).
  function longPress() {
    var el = current();
    if (el && el.dataset.launch && (rowName() === 'apps' || rowName() === 'grid')) appMenu(el.dataset.launch, el.dataset.name, true, el);
  }

  /* ---------- launching ---------- */
  function openApp(id, name) {
    if (isLocked(id)) return askPin('Ange PIN för att öppna ' + name, function () { launch(id, name); });
    launch(id, name);
  }
  // Samsung's system apps (Settings, Live TV...) ignore launches from a Public-certificate app, often while
  // reporting success, so they go through Vetro (root) first. "key:NAME" ids press a remote key instead.
  var launchPending = false, launchTimer;
  function pauseAmbientForLaunch() {
    launchPending = true;
    clearTimeout(idleTimer);
    clearTimeout(launchTimer);
    launchTimer = setTimeout(function () { launchPending = false; resetIdle(); }, 8000);
  }
  var SYSTEM_APP = /^(org\.tizen\.|com\.samsung\.tv\.)/;
  function launch(id, name) {
    if (id === 'sources') return openSources();
    if (virtualView) {
      if (virtualView.launch(id)) { rememberLaunch(id); stopRadio(); return; }
      return toast((name || 'Appen') + ' kan inte köras i Egen TV. Öppna den på din Samsung via fjärrkontrollvyn.');
    }
    if (!hasTizen) return toast('Förhandsvisning: ' + (name || id));
    if (launchPending) return;
    saveStartView();
    stopRadio();
    pauseAmbientForLaunch();
    toast('Öppnar ' + (name || 'appen') + ' …');
    var viaTizen = function (fallback) {
      try { tizen.application.launch(id, function () { rememberLaunch(id); }, fallback); } catch (e) { fallback(); }
    };
    var viaVetro = function (fallback) {
      vetro('/apps/launch', {appId: id}).then(function () { rememberLaunch(id); }).catch(function (e) {
        if (fallback) fallback(); else toast('Kunde inte öppna ' + (name || 'appen') + '. ' + vetroProblem(e));
      });
    };
    function open() {
      if (SYSTEM_APP.test(id) || id === TIZENTUBE) viaVetro(function () { viaTizen(function () { toast('Kunde inte öppna ' + (name || 'appen') + '.'); }); });
      else viaTizen(function () { viaVetro(); });
    }
    if (runtimeState && runtimeState.features && runtimeState.features.running) {
      Promise.race([command('noteLaunch', {appId: id}, runtimeState.revision).catch(function () {}),
        new Promise(function (resolve) { setTimeout(resolve, 180); })]).then(open);
    } else open();
  }

  var SOURCES = [
      ['HDMI 1', 'XF86DiscretHDMI1'], ['HDMI 2', 'XF86DiscretHDMI2'],
      ['HDMI 3', 'XF86DiscretHDMI3'], ['HDMI 4', 'XF86DiscretHDMI4'],
      ['Live-TV', 'XF86DiscretSourceTV']
  ];
  function launchSource(source) {
    closeModal();
    if (!hasTizen) return toast('Förhandsvisning: ' + source[0]);
    stopRadio();
    pauseAmbientForLaunch();
    pressKey(source[1]).catch(function () { toast('Kunde inte byta till ' + source[0] + '. Prova igen när Corevo Home har startat klart.'); });
  }
  function openSources(onBack) {
    openModal('<h3>Källor</h3>' + SOURCES.map(function (source) {
      return '<div class="m-item m-row"><span>' + source[0] + '</span></div>';
    }).join(''), {cls: 'menu', onBack: onBack});
    bindItems(SOURCES.map(function (source) {
      return function () { launchSource(source); };
    }));
  }

  /* ---------- pairing code: Vetro asks the TV to show it when a browser or script signs in ---------- */
  var pairShown = null;
  function checkPairing() {
    if (!hasTizen || document.hidden || privateView()) return;
    vetro('/auth/pending').then(function (d) {
      if (d.code && d.code !== pairShown && !modal) {
        pairShown = d.code;
        openModal('<h3>Para Vetro-administrationen</h3><p class="m-text">' + esc(d.name) + ' begär administratörsåtkomst. Ange koden bara om du startade parningen.</p>' +
          '<div class="pair-code">' + esc(d.code.slice(0, 3) + ' ' + d.code.slice(3)) + '</div>' +
          '<p class="m-text">Koden går ut efter två minuter.</p><div class="m-item m-row"><span>Stäng</span></div>', {cls: 'pair'});
        bindItems([closeModal]);
      } else if (!d.code && pairShown) {
        pairShown = null;
        if (modal && modal.el.classList.contains('pair')) { closeModal(); toast('Vetro-parningen avslutades'); }
      }
    }).catch(function () {});
  }

  /* ---------- modal sheets (PIN pad, app menu, news) ---------- */
  var modal = null;
  function openModal(html, opts) {
    var returnFocus = opts.anchor || (modal ? modal.returnFocus : document.activeElement);
    var returnSlot = opts.anchor || !modal ? slotOf(returnFocus) : modal.returnSlot;
    closeModal({replacing: true});
    clearTimeout(idleTimer);
    var el = $('modal');
    el.innerHTML = '<section class="sheet ' + (opts.cls || '') + '" role="dialog" aria-modal="true" tabindex="-1">' + html + '</section>';
    el.classList.add('show');
    el.classList.toggle('preview-layer', (opts.cls || '').indexOf('preview-controls') !== -1);
    el.classList.toggle('side-layer', /(^| )menu( |$)/.test(opts.cls || '') || opts.cls === 'quick-settings');
    el.classList.toggle('quick-layer', opts.cls === 'quick-home');
    el.classList.toggle('app-menu-layer', !!opts.anchor);
    var sheet = el.querySelector('.sheet');
    var title = el.querySelector('h3');
    if (title) { title.id = 'dialogTitle'; sheet.setAttribute('aria-labelledby', title.id); }
    var detail = sheet.querySelector('.dialog-detail');
    if (detail) { detail.id = 'dialogDescription'; sheet.setAttribute('aria-describedby', detail.id); }
    modal = {el: el, cols: opts.cols || 1, index: opts.index || 0, wrapVertical: opts.wrapVertical,
      onBack: opts.onBack, dispose: opts.dispose, returnFocus: returnFocus, returnSlot: returnSlot};
    syncKvarteret();
    modalFocus();
    ['topbar', 'home', 'apps'].forEach(function (id) { $(id).setAttribute('aria-hidden', 'true'); });
  }
  function closeModal(options) {
    if (!modal) return;
    var returnFocus = modal.returnFocus, returnSlot = modal.returnSlot;
    if (modal.dispose) modal.dispose();
    modal.el.classList.remove('show', 'preview-layer', 'quick-layer', 'side-layer', 'app-menu-layer');
    modal.el.innerHTML = '';
    modal = null;
    if (!options || options.replacing !== true) syncKvarteret();
    ['topbar', 'home', 'apps'].forEach(function (id) { $(id).removeAttribute('aria-hidden'); });
    if (returnFocus && document.documentElement.contains(returnFocus) && visibleControl(returnFocus)) focusElement(returnFocus);
    else if (returnSlot) {
      var list = items(rowName());
      var found = list.findIndex(function (node) { return slotOf(node) === returnSlot; });
      if (found !== -1) state.cols[rowName()] = found;
      refocus();
    }
    resetIdle();
  }
  function modalItems() { return Array.prototype.slice.call(modal.el.querySelectorAll('.m-item')).filter(visibleControl); }
  function modalFocus() {
    var list = modalItems();
    modal.index = Math.max(0, Math.min(modal.index, list.length - 1));
    list.forEach(function (x, i) {
      x.classList.toggle('focused', i === modal.index);
      x.tabIndex = i === modal.index ? 0 : -1;
      if (x.tagName !== 'BUTTON') x.setAttribute('role', 'button');
    });
    var f = list[modal.index], sheet = modal.el.querySelector('.sheet');
    if (f && f.scrollIntoView && (f.closest('.m-scroll') || sheet.scrollHeight > sheet.clientHeight)) {
      f.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }
    focusElement(f || sheet);
    var position = modal.el.querySelector('[data-focus-position]');
    if (position) {
      position.textContent = (list.length ? modal.index + 1 : 0) + ' / ' + list.length;
      if (quickOpen) armQuickTimer();
    }
  }
  function modalKey(code) {
    var list = modalItems(), c = modal.cols, i = modal.index;
    if (modal.onKey && modal.onKey(code, i)) return;
    if (modal.navigate && [37, 38, 39, 40].indexOf(code) !== -1) {
      modal.index = modal.navigate(code, i, list.length);
      modalFocus();
      return;
    }
    if (modal.scrollTarget && (code === 38 || code === 40)) {
      modal.scrollTarget.scrollTop += code === 38 ? -180 : 180;
      return;
    }
    if (code === 37 && i % c > 0) modal.index--;
    else if (code === 39 && i % c < c - 1 && i + 1 < list.length) modal.index++;
    else if (code === 38 && i - c >= 0) modal.index -= c;
    else if (code === 40 && i + c < list.length) modal.index += c;
    else if (code === 38 && modal.wrapVertical && list.length) modal.index = list.length - 1;
    else if (code === 40 && modal.wrapVertical && list.length) modal.index = 0;
    else if (code === 13 && list[i] && list[i]._action && list[i].getAttribute('aria-disabled') !== 'true') return list[i]._action();
    else if (code >= 48 && code <= 57 && modal.digit) return modal.digit(String(code - 48));
    else if (code === 10009 || code === 27 || code === 8) { var cb = modal.onBack; closeModal(); if (cb) cb(); return; }
    modalFocus();
  }
  function bindItems(actions) {
    modalItems().forEach(function (x, i) {
      x._action = actions[i];
      x.onclick = actions[i] ? function (event) {
        event.stopPropagation();
        resetIdle();
        modal.index = i;
        modalFocus();
        if (x.getAttribute('aria-disabled') !== 'true') actions[i]();
      } : null;
    });
  }

  /* ---------- kids lock ---------- */
  function lockedIds() { return store('gh.locked') || []; }
  function isLocked(id) { return lockedIds().indexOf(appPreferenceId(id)) >= 0; }
  function hashPin(pin) { var h = 5381; for (var i = 0; i < pin.length; i++) h = (h * 33 + pin.charCodeAt(i)) >>> 0; return 'p' + h; }
  function setLocked(id, on) {
    var key = appPreferenceId(id);
    var ids = lockedIds().filter(function (x) { return x !== key; });
    if (on) ids.push(key);
    store('gh.locked', ids);
    publishLayout();
    document.querySelectorAll('.tile[data-launch="' + id + '"]').forEach(function (t) { t.classList.toggle('locked', on); });
  }
  function positionAppMenu(panel, card) {
    var margin = 20, gap = 12;
    var bounds = card.getBoundingClientRect();
    var width = window.innerWidth, height = window.innerHeight;
    var below = height - margin - bounds.bottom - gap;
    var above = bounds.top - margin - gap;
    panel.style.maxHeight = '';
    var placeAbove = below < panel.offsetHeight && above > below;
    var available = placeAbove ? above : below;
    var left = Math.max(margin, Math.min(width - panel.offsetWidth - margin, bounds.left));
    // Let a tall menu scroll on its chosen side, except when the card fills the viewport.
    if (available >= 140) panel.style.maxHeight = Math.floor(available) + 'px';
    var top = placeAbove ? bounds.top - gap - panel.offsetHeight : bounds.bottom + gap;
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(Math.max(margin, Math.min(height - panel.offsetHeight - margin, top))) + 'px';
  }
  function appMenu(id, name, movable, anchor) {
    if (guestMode()) return;
    var row = anchor && (anchor.parentNode === $('appsGrid') ? 'grid' : 'apps');
    var index = row && items(row).indexOf(anchor);
    if (!row || index === -1) anchor = null;
    var locked = isLocked(id), html = '<h3>' + esc(name) + '</h3>' + menuItem('Öppna');
    var actions = [function () { closeModal(); openApp(id, name); }];
    var currentPins = pinnedApps().map(function (app) { return app.id; });
    var pinned = currentPins.indexOf(id) !== -1;
    if (movable && pinned) {
      html += '<div class="m-item m-row">' + icon('move') + '<span>Flytta på Hem</span></div>';
      actions.push(function () { closeModal(); startMove(id); });
    }
    if (movable) {
      html += menuItem(pinned ? 'Ta bort från favoriter' : 'Fäst på Hem');
      actions.push(function () {
        closeModal();
        savePinned(pinned ? currentPins.filter(function (appId) { return appId !== id; }) : currentPins.concat(id))
          .then(function (ok) { toast(ok ? 'Favoriter sparade' : configStatus); });
      });
    }
    html += '<div class="m-item m-row">' + icon('lock') + '<span>' + (locked ? 'Ta bort PIN-lås' : 'Lås med PIN') + '</span></div>';
    actions.push(function () {
      closeModal();
      if (!store('gh.pin')) return choosePin(function () { setLocked(id, true); toast(name + ' är låst'); });
      askPin(locked ? 'Ange PIN för att låsa upp ' + name : 'Ange PIN för att låsa ' + name, function () {
        setLocked(id, !locked);
        toast(locked ? name + ' är upplåst' : name + ' är låst');
      });
    });
    if (store('gh.order')) {
      html += '<div class="m-item m-row"><span>Återställ appordning</span></div>';
      actions.push(function () { closeModal(); store('gh.order', null); render(allApps); publishLayout(true); toast('Appordningen återställdes'); });
    }
    html += menuItem('Avbryt');
    actions.push(closeModal);
    openModal(html, {cls: anchor ? 'app-menu' : 'menu', anchor: anchor});
    bindItems(actions);
    if (!anchor) return;
    if (rowName() !== 'app-context') state.row = pageRows().indexOf(row);
    state.cols[row] = index;
    refocus();
    var panel = modal.el.querySelector('.app-menu');
    var slot = slotOf(anchor);
    function place() {
      var card = items(row).find(function (tile) { return slotOf(tile) === slot; });
      if (card) positionAppMenu(panel, card);
    }
    place();
    window.addEventListener('resize', place);
    modal.dispose = function () { window.removeEventListener('resize', place); };
  }

  /* ---------- arranging apps (Move / Arrange apps) ---------- */
  var moving = null, arranging = false, moveReturn = null, originalPins = null;
  function startArrange() {
    if (guestMode()) return;
    closeModal();
    moveReturn = state.page;
    setPage('home');
    arranging = true;
    state.row = ROWS.home.indexOf('apps');
    if (!pinnedApps().length) { stopArrange(); return toast('Inga fästa appar. Välj Appar för att fästa en.'); }
    refocus();
    document.body.classList.add('arranging');
    $('moveHelp').hidden = false;
    $('moveHelp').textContent = 'Ordna favoriter · Välj med OK · Tillbaka avslutar';
  }
  function stopArrange() {
    if (moving) endMove(true);
    arranging = false;
    document.body.classList.remove('arranging');
    $('moveHelp').hidden = true;
    if (moveReturn && moveReturn !== state.page) { setPage(moveReturn); refocus(); }
    moveReturn = null;
    resetIdle();
  }
  function startMove(id) {
    if (guestMode()) return;
    var app = userApps.find(function (row) { return row.id === id; });
    if (!app) return;
    if (!pinnedApps().some(function (row) { return row.id === id; })) {
      return toast('Fäst appen på Hem innan du flyttar den.');
    }
    if (!arranging) moveReturn = state.page;
    setPage('home');
    state.row = ROWS.home.indexOf('apps');
    state.cols.apps = pinnedApps().findIndex(function (row) { return row.id === id; });
    moving = id;
    originalPins = children('appsRow');
    refocus();
    paintMoving();
    $('moveHelp').hidden = false;
    $('moveHelp').textContent = 'Flytta ' + cleanName(app.name) + ' med pilarna · OK sparar · Tillbaka avbryter';
  }
  function paintMoving() {
    children('appsRow').forEach(function (tile) { tile.classList.toggle('moving', tile.dataset.launch === moving); });
  }
  function moveBy(step) {
    var tiles = children('appsRow'), i = tiles.findIndex(function (tile) { return tile.dataset.launch === moving; }), j = i + step;
    if (i < 0 || j < 0 || j >= tiles.length || tiles[i] === tiles[j]) return;
    $('appsRow').insertBefore(tiles[i], j > i ? tiles[j].nextElementSibling : tiles[j]);
    state.cols.apps = j;
    refocus();
  }
  function savePinned(ids) {
    var next = Object.assign({}, uiSettings, {pinnedAppIds: ids});
    return setAppearance(next, sharedRevision === null ? 'local' : sharedRevision).then(function (saved) {
      if (saved) render(allApps);
      return saved;
    });
  }
  function endMove(cancelled) {
    if (!moving) return;
    var id = moving;
    moving = null;
    var ordered = children('appsRow').map(function (tile) { return tile.dataset.launch; });
    if (cancelled && originalPins) originalPins.forEach(function (tile) { $('appsRow').appendChild(tile); });
    originalPins = null;
    state.cols.apps = Math.max(0, children('appsRow').findIndex(function (tile) { return tile.dataset.launch === id; }));
    paintMoving();
    refocus();
    $('moveHelp').hidden = !arranging;
    if (arranging) $('moveHelp').textContent = 'Ordna favoriter · Välj med OK · Tillbaka avslutar';
    else if (moveReturn && moveReturn !== state.page) { setPage(moveReturn); refocus(); }
    if (!arranging) moveReturn = null;
    if (cancelled) return;
    savePinned(ordered).then(function (saved) {
      if (!saved) render(allApps);
      toast(saved ? 'Favoriter sparade' : configStatus);
    });
  }
  function choosePin(done) {
    pinPad('Välj en fyrsiffrig PIN-kod', function (first) {
      pinPad('Ange samma PIN-kod igen', function (second) {
        if (first !== second) { toast('PIN-koderna stämmer inte. Försök igen.'); return choosePin(done); }
        store('gh.pin', hashPin(first));
        done();
      });
    });
  }
  function askPin(title, ok, message) {
    pinPad(title, function (pin) {
      if (hashPin(pin) === store('gh.pin')) return ok();
      askPin(title, ok, 'Fel PIN-kod. Försök igen.');
    }, message);
  }
  var inputGuard = Promise.resolve();
  function setInputGuard(active) {
    if (!hasTizen) return;
    inputGuard = inputGuard.then(function () { return stateCommand('inputGuard', {active: active}); }).catch(function () {});
  }
  function pinPad(title, done, message) {
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'], pin = '';
    setInputGuard(true);
    openModal('<div class="pin-info"><span class="pin-symbol" aria-hidden="true">' + icon('lock') + '</span><h3>' +
      esc(title) + '</h3><p class="m-text dialog-detail" role="status">' +
      esc(message || 'Ange fyra siffror och välj Fortsätt.') + '</p>' +
      '<div class="dots" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div><div class="pad">' +
      keys.map(function (k) {
        return '<button type="button" class="m-item key"' + (k === 'del' ? ' aria-label="Ta bort sista siffran"' :
          k === 'ok' ? ' aria-label="Bekräfta PIN" aria-disabled="true"' : '') + '>' +
          (k === 'del' ? '⌫' : k === 'ok' ? 'Fortsätt' : k) + '</button>';
      }).join('') + '</div>', {cls: 'pin', cols: 3, index: 4, dispose: function () {
      pin = '';
      setInputGuard(false);
    }});
    var paint = function () {
      var dots = modal.el.querySelectorAll('.dots i');
      for (var d = 0; d < dots.length; d++) dots[d].className = d < pin.length ? 'on' : '';
      modalItems()[11].setAttribute('aria-disabled', String(pin.length !== 4));
    };
    var digit = function (k) {
      if (pin.length >= 4) return;
      pin += k; paint();
      if (pin.length === 4) { modal.index = 11; modalFocus(); }
    };
    bindItems(keys.map(function (k) {
      if (k === 'del') return function () { pin = pin.slice(0, -1); paint(); };
      if (k === 'ok') return function () {
        var entered = pin;
        closeModal();
        done(entered);
      };
      return function () { digit(k); };
    }));
    modal.digit = digit;
  }

  /* ---------- quick controls ---------- */
  function key(name, label) {
    return function () { pressKey(name).catch(function (e) { toast(label + ' är otillgänglig. ' + vetroProblem(e)); }); };
  }

  // Sleep timer: a Tizen alarm relaunches Corevo Home, which then turns the TV off through Vetro.
  var SLEEP_STEPS = [0, 15, 30, 60, 90];
  function sleepState() { var s = store('gh.sleep'); return s && s.at > Date.now() ? s : null; }
  function sleepLabel() {
    var s = sleepState();
    return s ? 'Av om ' + Math.max(1, Math.round((s.at - Date.now()) / 60000)) + ' min' : 'Insomningstimer';
  }
  function cycleSleep(el) {
    var s = sleepState(), mins = s ? Math.round((s.at - Date.now()) / 60000) : 0;
    var next = SLEEP_STEPS.filter(function (m) { return m > mins + 1; })[0] || 0;
    if (s && hasTizen && s.id) { try { tizen.alarm.remove(s.id); } catch (e) {} }
    if (!next) { store('gh.sleep', null); toast('Insomningstimern är av'); }
    else {
      var id = null;
      if (hasTizen) {
        var ctrl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/default', null, null, null,
          [new tizen.ApplicationControlData('action', ['sleep'])]);
        var alarm = new tizen.AlarmRelative(next * 60);
        tizen.alarm.add(alarm, tizen.application.getCurrentApplication().appInfo.id, ctrl);
        id = alarm.id;
      }
      store('gh.sleep', {id: id, at: Date.now() + next * 60000});
      toast('TV:n stängs av om ' + next + ' minuter');
    }
    if (el) el.querySelector('.name').textContent = sleepLabel();
    tick();
  }
  function checkSleepRequest() {
    if (!hasTizen) return;
    try {
      var req = tizen.application.getCurrentApplication().getRequestedAppControl();
      var data = req && req.appControl.data || [];
      var asked = data.some(function (d) { return d.key === 'action' && d.value[0] === 'sleep'; });
      var s = store('gh.sleep');
      if (asked && s && Math.abs(s.at - Date.now()) < 5 * 60000) { store('gh.sleep', null); sleepCountdown(); }
    } catch (e) {}
  }
  function sleepCountdown() {
    var left = 15, timer;
    openModal('<h3>Insomningstimer</h3><p class="m-text" id="sleepText"></p>' + menuItem('Fortsätt titta'), {
      cls: 'menu', dispose: function () { clearInterval(timer); }
    });
    $('sleepText').textContent = 'TV:n stängs av om 15 sekunder.';
    bindItems([function () { closeModal(); toast('Insomningstimern avbröts'); }]);
    timer = setInterval(function () {
      if (--left > 0) $('sleepText').textContent = 'TV:n stängs av om ' + left + ' sekunder.';
      else {
        closeModal();
        pressKey('XF86PowerOff').catch(function () { toast('TV:n kunde inte stängas av.'); });
      }
    }, 1000);
  }

  function renderControls() {
    var row = $('ctrlRow'), active = document.activeElement, focused = focusedTile;
    var anchor = focused && focused.dataset.control;
    row.innerHTML = '';
    selectedQuickControls(function () { renderControls(); }).forEach(function (entry) {
      var tile = actionTile(entry.icon, entry.name, entry.action);
      tile.dataset.control = entry.id;
      tile.dataset.anchor = 'control:' + entry.id;
      row.appendChild(tile);
    });
    var more = actionTile('settings', 'Alla kontroller', function () { openAllControls(); });
    more.dataset.control = 'all';
    more.dataset.anchor = 'control:all';
    row.appendChild(more);
    if (anchor && state && rowName() === 'controls') {
      var index = children('ctrlRow').findIndex(function (tile) { return tile.dataset.control === anchor; });
      state.cols.controls = Math.max(0, index);
      if (active === focused) refocus();
    }
  }
  function toggleLight() {
    if (guestMode()) return;
    var theme = lightTheme(uiSettings) ? 'dark' : 'light';
    updateUi('theme', theme);
    toast(theme === 'light' ? 'Ljust läge' : 'Mörkt läge');
  }
  function openDim(index, onBack) {
    if (guestMode()) return;
    var amount = uiSettings.background.dim;
    var back = onBack || closeModal;
    showMenu('Dimma Hem och skärmsläckaren', [
      ['Hem · ' + amount + ' %', function () {
        updateUi('background', Object.assign({}, uiSettings.background, {dim: nextOption([0, 20, 40, 60], amount)}));
        openDim(0, onBack);
      }],
      ['Skärmsläckare · ' + ambientSettings.dim + ' %', function () {
        ambientSettings.dim = nextOption([0, 20, 40, 60], ambientSettings.dim);
        store('gh.corevo.ambient', ambientSettings);
        openDim(1, onBack);
      }],
      ['Panelbelysning', function () { openSettings('picture', 'backlight', function () { openDim(2, onBack); }); }],
      ['Tillbaka', back]
    ], {cls:'menu', index: index, onBack: onBack, detail:'Separata reglage för Hem, skärmsläckaren och TV:ns faktiska panelbelysning.'});
  }

  /* ---------- running apps ---------- */
  var MEDIA_NAMES = {active: 'aktiv uppspelning', inactive: 'ingen aktiv media', unknown: 'uppspelning okänd'};
  var APP_STATES = {
    foreground: 'I förgrunden', background: 'I bakgrunden', 'background-grace': 'Väntar på stängning',
    'protected-media': 'Uppspelning skyddad', protected: 'Skyddad', unknown: 'Status okänd',
    closing: 'Stänger', stopped: 'Stängd', 'stop-unconfirmed': 'Stopp ej bekräftat'
  };

  function menuItem(label) {
    return '<button type="button" class="m-item m-row" tabindex="-1"><span>' + esc(label) + '</span></button>';
  }
  var searchTerm = '';
  function openSearch(returnLabel) {
    openModal('<h3>Sök i Corevo Home</h3><div class="search-layout"><div class="search-entry"><label for="homeSearch">' +
      '<span aria-hidden="true">' + icon('search') + '</span>Sökord</label>' +
      '<input id="homeSearch" class="search-field" type="text" maxlength="64" placeholder="Sök appar, källor och inställningar">' +
      menuItem('Redigera sökning') + '</div><div class="search-results"><p id="searchCount" class="search-count" role="status"></p>' +
      '<div class="m-scroll" id="searchResults"></div>' + menuItem('Tillbaka') + '</div></div>', {cls: 'search-sheet'});
    var input = $('homeSearch');
    input.value = guestMode() ? '' : searchTerm;
    modal.input = input;
    function paint() {
      if (!guestMode()) searchTerm = input.value;
      var term = input.value.trim().toLocaleLowerCase('sv-SE');
      var current = modalItems()[modal.index];
      var anchor = current && current.dataset.searchAnchor || returnLabel;
      var typing = document.activeElement === input;
      var entries = userApps.map(function (a) {
        return [cleanName(a.name) + ' · App', function () { closeModal(); openApp(a.id, a.name); }, a.id];
      }).concat(SOURCES.map(function (source) {
        return [source[0] + ' · Källa', function () { launchSource(source); }];
      }), guestMode() ? [] : [
        ['Snabbinställningar · Vy', function () { openQuickSettings(function () { openSearch('Snabbinställningar · Vy'); }); }],
        ['Utseende · Inställning', function () { openAppearance(function () { openSearch('Utseende · Inställning'); }); }],
        ['Ambient · Inställning', function () { openAmbientSettings(null, function () { openSearch('Ambient · Inställning'); }); }],
        ['Motivgalleri · Vy', function () { openAmbientGallery(null, null, null, function () { openSearch('Motivgalleri · Vy'); }); }],
      ]).filter(function (entry) { return entry[0].toLocaleLowerCase('sv-SE').indexOf(term) !== -1; });
      $('searchCount').textContent = entries.length === 1 ? '1 träff' : entries.length ? entries.length + ' träffar' : 'Inga träffar';
      $('searchResults').innerHTML = entries.map(function (entry) {
        var split = entry[0].lastIndexOf(' · ');
        var type = entry[0].slice(split + 3);
        var glyph = {App: 'store', Källa: 'source', Vy: 'tasks', Inställning: 'settings'}[type];
        return '<button type="button" class="m-item search-result" data-search-anchor="' + esc(entry[2] || entry[0]) + '">' +
          '<span class="search-result-icon" aria-hidden="true">' + icon(glyph) + '</span><strong>' +
          esc(entry[0].slice(0, split)) + '</strong><span class="search-type">' + esc(type) + '</span></button>';
      }).join('');
      bindItems([function () { input.focus(); }].concat(entries.map(function (entry) { return entry[1]; }), closeModal));
      var remembered = entries.findIndex(function (entry) { return (entry[2] || entry[0]) === anchor; });
      modal.index = remembered !== -1 ? remembered + 1 : 0;
      if (!typing) modalFocus();
    }
    modal.onKey = function (code, index) {
      if ([27, 10009].indexOf(code) === -1 || index === 0 || index === modalItems().length - 1) return false;
      modal.index = 0;
      modalFocus();
      input.focus();
      return true;
    };
    input.addEventListener('input', paint);
    paint();
    if (typeof returnLabel !== 'string') input.focus();
  }
  function showMenu(title, entries, options) {
    options = options || {};
    var detail = options.detail ? '<p class="m-text dialog-detail">' + esc(options.detail) + '</p>' : '';
    openModal('<h3>' + esc(title) + '</h3>' + detail + '<div class="m-scroll">' +
      entries.map(function (entry) { return menuItem(entry[0]); }).join('') + '</div>', options);
    bindItems(entries.map(function (entry) { return entry[1]; }));
    if (options.currentIndex >= 0 && modalItems()[options.currentIndex]) {
      modalItems()[options.currentIndex].setAttribute('aria-current', 'true');
    }
    if (options.dangerIndex !== undefined) {
      var action = modalItems()[options.dangerIndex];
      if (action) action.dataset.tone = 'danger';
    }
  }
  function appName(app) {
    var known = allApps.find(function (a) { return a.id === app.id; });
    return cleanName(known ? known.name : app.name || app.id);
  }
  function appStatus(app) {
    return (APP_STATES[app.state] || APP_STATES.unknown) + ' · ' +
      (MEDIA_NAMES[app.media] || MEDIA_NAMES.unknown) + ' · ' +
      (typeof app.rssKb === 'number' ? mb(app.rssKb * 1024) + ' RSS' : 'RSS okänt') +
      (app.remainingMs > 0 ? ' · ' + Math.ceil(app.remainingMs / 1000) + ' s' : '');
  }
  function openTasks() {
    if (guestMode()) return openScenes();
    var busy = false, closing = false, snapshot = null, timer, selected = Object.create(null);
    openModal('<h3>Öppna appar</h3><p id="taskNote" class="m-text" role="status"></p><div class="m-scroll" id="taskList"></div>' +
      '<div id="taskActions" class="task-actions"></div>', {cls: 'tasks app-drawer',
      dispose: function () { clearTimeout(timer); }});
    var sheet = modal, lastPaint = '', operationNote = '', confirmation = null;
    function inactive(app) { return app.canClose && app.state !== 'foreground' && app.media === 'inactive' && app.mode !== 'keep'; }
    function policyText() {
      var policy = snapshot && snapshot.policy;
      if (!policy) return 'Automatisk stängning · Ej tillgänglig';
      if (!policy.eligible) return 'Ingen app kan stängas automatiskt med nuvarande signaler';
      if (!policy.enabled || policy.active === false) return 'Automatisk stängning · Av';
      if (policy.contact !== 'online') return 'Automatisk stängning · Pausad';
      return 'Automatisk stängning · Aktiv i ' + (policy.location === 'virtual' ? 'virtuella vyn' : policy.location === 'giada' ? 'Giada' : 'TV:n') +
        ' · ' + policy.seconds + ' s · ' + policy.eligible + ' tillåtna';
    }
    function draw(message, anchor) {
      if (modal !== sheet) return;
      var apps = (snapshot && snapshot.apps || []).filter(function (app) { return app.id !== SELF + '.launcher' && app.state !== 'stopped'; });
      var prior = modalItems()[modal.index];
      anchor = anchor || (prior && prior.dataset.anchor);
      Object.keys(selected).forEach(function (id) {
        if (!apps.some(function (app) { return app.id === id && app.canClose && app.instanceKey === selected[id]; })) delete selected[id];
      });
      var ids = Object.keys(selected);
      var actions = [];
      var note = message || operationNote || (snapshot && snapshot.status !== 'fresh' ? 'Körstatus är okänd.' :
        !apps.length ? 'Inga öppna användarappar.' : virtualView ? 'Appar som körs i den virtuella vyn.' : 'RSS inkluderar delade minnessidor.');
      var text = confirmation ? note : note + ' · ' + policyText();
      if (snapshot && !snapshot.r4) text += ' · Skyddad stoppväg saknas';
      if ($('taskNote').textContent !== text) $('taskNote').textContent = text;
      $('taskNote').classList.toggle('task-warning', !!confirmation);
      var signature = JSON.stringify([apps.map(function (app) {
        return [app.id, app.name, app.state, app.media, app.rssKb, app.remainingMs == null ? null : Math.ceil(app.remainingMs / 1000),
          app.canClose, app.canAuto, app.lastClose, app.mode, app.instanceKey];
      }), ids, closing, !!confirmation, !!(snapshot && snapshot.policy)]);
      if (signature === lastPaint) return;
      lastPaint = signature;
      $('taskList').innerHTML = apps.map(function (app) {
        var art = allApps.find(function (entry) { return entry.id === app.id; });
        var img = art && art.icon ? '<img class="running-icon" src="' + esc(art.icon) + '" alt="">' : '';
        var row = '<div class="task-line">' + img + '<div class="task-description"><b>' + esc(appName(app)) +
          '</b><span>' + esc(appStatus(app)) + '</span></div>';
        if (confirmation) return row + '</div>';
        actions.push(function () { if (!closing) { closeModal(); openApp(app.id, appName(app)); } });
        actions.push(function () {
          if (closing || busy || !app.canClose || !app.instanceKey) return;
          if (selected[app.id]) delete selected[app.id]; else selected[app.id] = app.instanceKey || false;
          draw('', app.id + ':mark');
        });
        var checked = selected[app.id] ? '☑' : '☐';
        return row +
          '<button class="m-item m-row" data-anchor="' + esc(app.id) + ':open">Öppna</button>' +
          '<button class="m-item m-row" data-anchor="' + esc(app.id) + ':mark" aria-pressed="' + !!selected[app.id] +
          '" aria-disabled="' + (!app.canClose || closing) + '">' + checked + ' Markera</button></div>';
      }).join('');
      var buttons = [
        ['Stäng valda (' + ids.length + ')', function () { if (ids.length) confirmStop(ids, false); }, 'selected'],
        ['Stäng alla inaktiva', function () {
          var eligible = apps.filter(inactive).map(function (app) { return app.id; });
          if (eligible.length) confirmStop(eligible, true); else toast('Ingen verifierat inaktiv app kan stängas.');
        }, 'inactive'],
        ['Uppdatera', function () { update('', true); }, 'refresh'],
        ['Tillbaka', closeModal, 'back']
      ];
      if (confirmation) buttons = [['Bekräfta stopp', function () {
        var pending = confirmation;
        confirmation = null;
        requestClose(pending.source, pending.ids, true);
      }, 'confirm'], ['Avbryt', cancelStop, 'cancel']];
      else if (snapshot && snapshot.policy && snapshot.policy.canConfigure) buttons.splice(3, 0, ['120-sekunderspolicy', openGlobalPolicy, 'policy']);
      $('taskActions').innerHTML = buttons.map(function (entry) {
        return '<button class="m-item m-row" data-anchor="' + entry[2] + '"' +
          (entry[2] === 'confirm' ? ' data-tone="danger"' : '') + '>' + esc(entry[0]) + '</button>';
      }).join('');
      var stopSelected = $('taskActions').querySelector('[data-anchor="selected"]');
      if (stopSelected) stopSelected.setAttribute('aria-disabled', String(!ids.length || closing));
      bindItems(actions.concat(buttons.map(function (entry) { return entry[1]; })));
      var found = modalItems().findIndex(function (item) { return item.dataset.anchor === anchor; });
      modal.index = found === -1 ? Math.min(modal.index, apps.length * 2) : found;
      modal.navigate = function (code, index, length) {
        if (confirmation) return code === 39 ? 1 : code === 37 ? 0 : index;
        var end = apps.length * 2;
        if (code === 39) return index < end ? (index % 2 === 0 ? index + 1 : index) : Math.min(length - 1, index + 1);
        if (code === 37) return index < end ? (index % 2 ? index - 1 : index) : Math.max(end, index - 1);
        if (code === 38) return index >= end && end ? Math.max(0, end - 2) : Math.max(index % 2, index - 2);
        if (code === 40) return index < end ? Math.min(end, index + 2) : index;
        return index;
      };
      modalFocus();
    }
    function cancelStop() {
      confirmation = null;
      operationNote = '';
      draw('', 'selected');
      timer = setTimeout(update, 5000);
    }
    sheet.onKey = function (code) {
      if (!confirmation || [8, 27, 10009].indexOf(code) === -1) return false;
      cancelStop();
      return true;
    };
    function update(message, force) {
      if (busy || closing || modal !== sheet || document.hidden) return Promise.resolve();
      busy = true;
      return readRunning(force).then(function (data) {
        snapshot = data;
        draw(message);
      }).catch(function () {
        snapshot = null;
        draw(message || 'Kunde inte läsa körande appar.');
      }).then(function () {
        busy = false;
        clearTimeout(timer);
        if (modal === sheet && snapshot && snapshot.r4 && !confirmation) timer = setTimeout(function () { update(); }, 5000);
      });
    }
    function openGlobalPolicy() {
      var policy = snapshot.policy;
      var entries = [
        [policy.enabled ? 'Stäng av automatiken' : 'Aktivera 120 sekunder', function () {
          closeModal();
          command('policyGlobal', {enabled: !policy.enabled}, snapshot.revision).then(openTasks, function () {
            toast('Automatiken kunde inte ändras.'); openTasks();
          });
        }], ['Tillbaka', openTasks]
      ];
      showMenu('120-sekunderspolicy', entries, {cls: 'menu', onBack: openTasks, detail: policyText() +
        ' · Skyddade ' + (policy.protected || 0) + ' · Okända ' + (policy.unknown || 0)});
    }
    function confirmStop(ids, allInactive) {
      if (closing || busy || !snapshot || !snapshot.r4 || confirmation) return;
      var source = snapshot;
      var warning = !allInactive && source.apps.some(function (app) {
        return ids.indexOf(app.id) !== -1 && app.media !== 'inactive';
      });
      if (!warning) return requestClose(source, ids, false, allInactive);
      confirmation = {source: source, ids: ids};
      clearTimeout(timer);
      operationNote = 'Aktiv eller okänd uppspelning kan avbrytas. Bekräfta för att stänga.';
      draw('', 'cancel');
    }
    function requestClose(source, ids, confirmed, allInactive) {
      if (closing || !source.r4) return;
      closing = true;
      operationNote = 'Stänger och läser tillbaka …';
      draw('', 'selected');
      var results = [];
      ids.reduce(function (previous, id) {
        return previous.then(function (latest) {
          if (modal !== sheet || document.hidden || !latest || !latest.r4) return null;
          var app = latest.apps.find(function (item) { return item.id === id; });
          var original = source.apps.find(function (item) { return item.id === id; });
          if (!app || !original || !original.instanceKey || app.instanceKey !== original.instanceKey) {
            results.push({appId: id, status: 'skipped_changed'});
            return latest;
          }
          if (!app.canClose || (allInactive && !inactive(app)) || (app.media !== 'inactive' && !confirmed)) {
            results.push({appId: id, status: 'protected'});
            return latest;
          }
          var body = {
            appId: id, revision: latest.revision, confirmMedia: true,
            idempotencyKey: resourceClient + '-stop-' + (++commandSequence)
          };
          var stop = virtualView ? Promise.resolve(virtualView.stop(id, latest.revision, app.instanceKey, confirmed)) : vetro('/corevo/r4/stop', body);
          return stop.then(function (result) {
            results.push(Object.assign({appId: id}, result));
            return readRunning(true);
          }).catch(function (error) {
            results.push({appId: id, status: error.httpStatus === 409 ? 'conflict' : 'unknown'});
            return null; // A possibly accepted action must be observed before retry.
          });
        });
      }, Promise.resolve(source)).then(function (current) {
        if (modal !== sheet) return;
        var stopped = results.filter(function (row) {
          return row.status === 'verified';
        });
        if (!current || !current.r4) stopped = [];
        else stopped = stopped.filter(function (row) {
          return !current.apps.some(function (app) { return app.id === row.appId && app.state !== 'stopped'; });
        });
        var detail = results.filter(function (row) { return stopped.indexOf(row) === -1; }).map(function (row) {
          var app = source.apps.find(function (candidate) { return candidate.id === row.appId; });
          return appName(app || {id: row.appId}) + ' · ' + (['conflict', 'skipped_changed'].indexOf(row.status) !== -1 ? 'Ändrades före stopp' :
            row.status === 'protected' ? 'Skyddad' : row.status === 'restarted' ? 'Startade om' : 'Stopp ej bekräftat');
        });
        selected = Object.create(null);
        closing = false;
        operationNote = 'Bekräftat stängda ' + stopped.length + ' av ' + ids.length + '.' + (detail.length ? ' ' + detail.join(' · ') : '');
        if (current) snapshot = current;
        draw('', 'refresh');
        update(operationNote, true);
      });
    }
    draw('Hämtar appar från TV:n …');
    update();
  }

  /* ---------- live resources ---------- */
  function mb(bytes) {
    return typeof bytes === 'number' && isFinite(bytes) ? Math.round(bytes / 1048576).toLocaleString('sv-SE') + ' MiB' : 'okänt';
  }
  function pct(value) {
    return typeof value === 'number' && isFinite(value) ? Math.round(value) + ' %' : 'Mäter / okänt';
  }
  function resources(scope, view) {
    return vetro('/corevo/r4/resources?scope=' + scope + '&view=' + resourceClient + '-' + view).catch(function (error) {
      if (error.httpStatus && error.httpStatus !== 404) throw error;
      if (legacyMonitor) return legacyMonitor.resources(scope);
      return vetro('/corevo/api/resources?scope=' + (scope === 'home' ? 'summary' : scope) + '&view=' + resourceClient + '-' + view);
    });
  }
  function resourceLabel(d) {
    if (!d || d.stale || d.status !== 'fresh') return 'Resurser · okänt';
    var ram = d.memory && d.memory.totalBytes && typeof d.memory.usedBytes === 'number' ? pct(100 * d.memory.usedBytes / d.memory.totalBytes) : 'okänt';
    return 'RAM ' + ram + ' · CPU ' + (d.cpu && d.cpu.percent !== null ? pct(d.cpu.percent) : 'mäter');
  }
  var indicatorBusy = false;
  function updateIndicator() {
    var text = $('resourceIndicator');
    text.hidden = !uiSettings.indicator || privateView();
    if (text.hidden || document.hidden || state.page !== 'home' || modal || ambientOn || indicatorBusy ||
      (!hasTizen && !CONFIG.previewRuntime)) return;
    indicatorBusy = true;
    resources('home', 'indicator').then(function (d) { text.textContent = resourceLabel(d); })
      .catch(function () { text.textContent = resourceLabel(); })
      .then(function () { indicatorBusy = false; });
  }
  function processList(d, search, system, page) {
    var rows = (d.processes || []).filter(function (row) {
      return (system ? !row.appId : !!row.appId) && (!search ||
        String(row.name || row.appId || '').toLocaleLowerCase('sv-SE').indexOf(search) !== -1);
    });
    if (!system) {
      var groups = Object.create(null);
      rows.forEach(function (row) {
        var group = groups[row.appId] || (groups[row.appId] = {name: row.appId, count: 0, rssBytes: null, cpuPercent: null});
        group.count++;
        if (Number.isFinite(row.rssBytes)) group.rssBytes = (group.rssBytes || 0) + row.rssBytes;
        if (Number.isFinite(row.cpuPercent)) group.cpuPercent = (group.cpuPercent || 0) + row.cpuPercent;
      });
      rows = Object.keys(groups).map(function (id) { return groups[id]; });
    }
    rows.sort(function (a, b) { return (b.cpuPercent || 0) - (a.cpuPercent || 0) || (b.rssBytes || 0) - (a.rssBytes || 0); });
    var pages = Math.max(1, Math.ceil(rows.length / 12));
    page = Math.min(page, pages - 1);
    var html = rows.slice(page * 12, page * 12 + 12).map(function (row) {
      return '<div class="resource-line"><b>' + esc(row.name || row.appId || 'Okänd process') + '</b><span>' +
        esc((system ? 'PID ' + row.pid : row.count + ' processer') + ' · RSS ' + mb(row.rssBytes) + ' · CPU ' + pct(row.cpuPercent)) + '</span></div>';
    }).join('') || '<p class="m-text">Inga träffar i provet.</p>';
    return '<p class="m-text">' + (system ? 'System · skrivskyddad' : 'Grupperade appar') + ' · Sida ' + (page + 1) + ' av ' + pages +
      ' · CPU-skala ' + esc(d.processCpuScale || d.cpuScale || 'ej angiven') + '</p>' + html;
  }
  function resourceMetrics(d) {
    var rows = [
      ['CPU totalt', d.cpu ? pct(d.cpu.percent) + ' av hela TV:n' : 'Mäter / okänt'],
      ['Corevo Home · RSS', mb(d.homeRssBytes)],
      ['Processer / trådar', (Number.isFinite(d.processCount) ? d.processCount : 'okänt') + ' / ' +
        (Number.isFinite(d.threadsCount) ? d.threadsCount : 'okänt')],
      ['RAM', d.memory ? mb(d.memory.usedBytes) + ' använt · ' + mb(d.memory.availableBytes) + ' tillgängligt · ' +
        mb(d.memory.totalBytes) + ' totalt (' + (d.memory.definition || 'metod ej angiven') + ')' : 'Okänt'],
      ['Lagring' + (d.storage && d.storage.mount ? ' ' + d.storage.mount : ''), d.storage ?
        mb(d.storage.usedBytes) + ' använt · ' + mb(d.storage.availableBytes) + ' ledigt' +
        (d.storageStale ? ' · gammalt prov' : '') : 'Okänt'],
      ['RAM-cache', d.memory ? mb(d.memory.cacheBytes == null ? d.memory.cachedBytes : d.memory.cacheBytes) : 'Okänt'],
      ['Swap', d.memory && d.memory.swapTotalBytes != null ? mb(d.memory.swapFreeBytes) + ' ledigt av ' + mb(d.memory.swapTotalBytes) : 'Okänt'],
      ['zram', d.zram && typeof d.zram.totalBytes === 'number' ? mb(d.zram.totalBytes) : 'Okänt'],
      ['Nätverk', Array.isArray(d.network) && d.network.length ? d.network.map(function (item) {
        return item.interface || item.name || item.iface || '';
      }).filter(Boolean).join(', ') || 'Okänt' : 'Okänt'],
      ['Drifttid', typeof d.uptimeSeconds === 'number' ? Math.floor(d.uptimeSeconds / 3600) + ' h ' +
        Math.floor(d.uptimeSeconds % 3600 / 60) + ' min' : 'Okänt']
    ];
    (d.temperatures || []).forEach(function (t) { rows.push([t.name || t.label || 'Temperatur', t.value + ' ' + (t.unit || '')]); });
    return rows.map(function (row) {
      return '<div class="resource-line"><b>' + esc(row[0]) + '</b><span>' + esc(row[1]) + '</span></div>';
    }).join('');
  }
  function openResources(full) {
    if (privateView()) return toast('Resurser döljs i integritetsläge.');
    var timer, busy = false, interval = full === true ? 15000 : 2500;
    openModal('<h3>' + (full === true ? 'Processer' : 'Resurser') + '</h3><p id="resourceNote" class="m-text">Mäter …</p>' +
      (full === true ? '<input id="processSearch" class="search-field" type="text" placeholder="Sök efter app eller process">' : '') +
      '<div id="resourceData" class="resource-data"></div>' + (full === true ?
        menuItem('Sök') + menuItem('Appar / System') + menuItem('Föregående sida') + menuItem('Nästa sida') : menuItem('Visa processer')) +
      menuItem('Tillbaka'), {
        cls: 'news', dispose: function () { clearInterval(timer); },
        onBack: full === true ? function () { openResources(false); } : undefined
      });
    var sheet = modal, processSample, page = 0, search = '', system = false, lastDisplay = '';
    function paintProcessPage() {
      if (!processSample || modal !== sheet) return;
      var html = processList(processSample, search, system, page);
      if (html !== lastDisplay) { $('resourceData').innerHTML = html; lastDisplay = html; }
    }
    if (full === true) {
      var input = $('processSearch');
      modal.input = input;
      input.addEventListener('input', function () {
        search = input.value.trim().toLocaleLowerCase('sv-SE'); page = 0; paintProcessPage();
      });
      bindItems([function () { input.focus(); }, function () { system = !system; page = 0; paintProcessPage(); },
        function () { page = Math.max(0, page - 1); paintProcessPage(); },
        function () {
          var pages = processSample && $('resourceData').textContent.match(/Sida (\d+) av (\d+)/);
          if (pages && Number(pages[1]) < Number(pages[2])) { page++; paintProcessPage(); }
        }, function () { openResources(false); }]);
    } else bindItems([function () { openResources(true); }, closeModal]);
    function update() {
      if (busy || modal !== sheet || document.hidden) return;
      busy = true;
      resources(full === true ? 'full' : 'summary', 'view').then(function (d) {
        if (modal !== sheet) return;
        $('resourceNote').textContent = (d.status === 'stale' ? 'Gammalt prov · ' :
          d.status !== 'fresh' ? 'Mäter / okänt · ' : '') +
          (d.sampleAt ? new Date(d.sampleAt).toLocaleTimeString('sv-SE', {timeZone: LOCAL_TIME_ZONE}) : 'Ingen provtid') +
          ' · ' + (d.source || 'Källa okänd') + ' · ' + Math.round((d.intervalMs || interval) / 1000) + ' s';
        if (full === true) { processSample = d; paintProcessPage(); }
        else {
          var html = resourceMetrics(d);
          if (html !== lastDisplay) { $('resourceData').innerHTML = html; lastDisplay = html; }
        }
      }).catch(function () {
        if (modal !== sheet) return;
        $('resourceNote').textContent = 'Resursmätning är otillgänglig.';
        $('resourceData').textContent = '';
        lastDisplay = '';
      }).then(function () { busy = false; });
    }
    update();
    timer = setInterval(update, interval);
  }

  /* ---------- phone remote ---------- */
  function qrSvg(text) {
    var qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount(), d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
    return '<svg viewBox="-2 -2 ' + (n + 4) + ' ' + (n + 4) + '" shape-rendering="crispEdges"><rect x="-2" y="-2" width="' + (n + 4) + '" height="' + (n + 4) + '" fill="#fff"/><path d="' + d + '" fill="#0f2326"/></svg>';
  }
  function openPhone() {
    if (privateView()) return toast('Telefonparning döljs i integritetsläge.');
    if (legacyRuntime) return showMenu('Telefonfjärr', [['Tillbaka', closeModal]], {
      cls: 'menu', detail: 'Corevo Remote behöver den nya TV-tjänsten. Använd Samsungs SmartThings-fjärr på ditt lokala nätverk.'
    });
    showMenu('Telefonfjärr', [
      ['Visa anslutningskod', showQrLarge],
      ['Parade telefoner', showDevices],
      ['Tillbaka', closeModal]
    ], {cls: 'menu'});
  }
  function showQrLarge() {
    showMenu('Telefonfjärr', [['Tillbaka', openPhone]], {cls: 'menu', detail: 'Hämtar engångskod …'});
    var sheet = modal;
    function retry(message) {
      if (modal === sheet) showMenu('Telefonfjärr', [['Försök igen', showQrLarge], ['Tillbaka', openPhone]],
        {cls: 'menu', onBack: openPhone, detail: message});
    }
    stateCommand('pair', {}).then(function (result) {
      if (modal !== sheet) return;
      tvIp(function (ip) {
        if (modal !== sheet) return;
        if (!ip || !result.code || !Number.isFinite(Number(result.expiresAt)) || Number(result.expiresAt) <= Date.now()) {
          return retry('En giltig engångskod eller nätverksadress saknas.');
        }
        var url = 'http://' + ip + ':8099/corevo/';
        openModal('<h3>Telefonfjärr</h3><div class="qr big">' + qrSvg(url) + '</div><p class="m-text">' +
          esc(url) + '</p><div class="pair-code">' + esc(result.code) + '</div><p class="m-text" id="pairExpiry"></p>' +
          menuItem('Hämta ny kod') + menuItem('Tillbaka'), {cls: 'menu qr-sheet', index: 1,
            onBack: openPhone, dispose: function () { clearInterval(pairTimer); }});
        bindItems([showQrLarge, openPhone]);
        function showExpiry() {
          var left = Math.ceil((Number(result.expiresAt) - Date.now()) / 1000);
          $('pairExpiry').textContent = left > 0 ? 'Koden gäller i ' + left + ' sekunder' : 'Koden har gått ut.';
          if (left <= 0) { modal.el.querySelector('.pair-code').textContent = '–'; clearInterval(pairTimer); }
        }
        var pairTimer = setInterval(showExpiry, 1000);
        showExpiry();
      });
    }).catch(function () {
      retry('Parning är otillgänglig.');
    });
  }
  function showDevices() {
    showMenu('Parade telefoner', [['Tillbaka', openPhone]], {cls: 'menu', detail: 'Hämtar enheter …'});
    var sheet = modal;
    vetro('/corevo/api/devices').then(function (result) {
      if (modal !== sheet) return;
      var devices = Array.isArray(result.devices) ? result.devices : [];
      var entries = devices.map(function (device) {
        return [device.label || device.name || 'Telefon', function () { confirmRevoke(device); }];
      });
      if (devices.length) entries.push(['Återkalla alla', function () { confirmRevoke(); }]);
      entries.push(['Tillbaka', openPhone]);
      showMenu('Parade telefoner', entries, {
        cls: 'menu', onBack: openPhone, detail: devices.length ? 'Välj en telefon för att återkalla åtkomst.' : 'Inga parade telefoner.'
      });
    }).catch(function () {
      if (modal === sheet) showMenu('Parade telefoner', [['Tillbaka', openPhone]], {cls: 'menu', detail: 'Enhetslistan är otillgänglig.'});
    });
  }
  function confirmRevoke(device) {
    showMenu(device ? 'Återkalla telefon?' : 'Återkalla alla telefoner?', [
      ['Återkalla', function () {
        stateCommand(device ? 'revoke' : 'revokeAll', device ? {deviceId: device.id} : {}).then(function () {
          toast('Åtkomst återkallad'); showDevices();
        }).catch(function () { toast('Kunde inte återkalla åtkomst'); });
      }],
      ['Avbryt', showDevices]
    ], {cls: 'menu', index: 1, dangerIndex: 0, onBack: showDevices,
      detail: device ? 'Telefonen måste paras igen för att få åtkomst.' : 'Alla parade telefoner måste paras igen.'});
  }
  function tvIp(cb) {
    if (!hasTizen || !tizen.systeminfo) return cb(TV_LAN_IP);
    var tried = 0, done = false;
    ['ETHERNET_NETWORK', 'WIFI_NETWORK'].forEach(function (prop) {
      try {
        tizen.systeminfo.getPropertyValue(prop, function (v) {
          tried++;
          if (!done && v && v.ipAddress && v.ipAddress !== '0.0.0.0') { done = true; cb(v.ipAddress); }
          else if (tried === 2 && !done) cb(TV_LAN_IP);
        }, function () { tried++; if (tried === 2 && !done) cb(TV_LAN_IP); });
      } catch (e) { tried++; if (tried === 2 && !done) cb(TV_LAN_IP); }
    });
  }

  /* ---------- Appearance and Ambient ---------- */
  var AMBIENT_MINUTES = [2, 5, 10, 15, 30];
  var AMBIENT_MODES = ['still', 'slideshow', 'information'];
  var AMBIENT_NAMES = {still: 'Stillbild', slideshow: 'Lugnt bildspel', information: 'Information'};
  var AMBIENT_INTERVALS = [30, 60, 120];
  var BACKGROUNDS = [
    ['forest', 'Skog', '#102920'], ['night', 'Natt', '#141b36'], ['stone', 'Kalksten', '#dedbd0'],
    ['morning', 'Morgon', '#e6ecdd'], ['coast', 'Kust', '#143b46'], ['ridgewood', 'Ås', '#402d3c']
  ];
  var AMBIENT_ART = [
    {id: 'aurora', name: 'Norrsken', place: 'Fjällsjö', color: '#69dbbb'},
    {id: 'archipelago', name: 'Skärgård', place: 'Stilla morgon', color: '#f4b085'},
    {id: 'desert', name: 'Öken', place: 'Sista ljuset', color: '#f5a47a'}
  ];
  function ambientArtUrl(id) { return 'ambient-' + id + '.svg'; }
  var WALLPAPERS = ['none', 'gradient'].concat(BACKGROUNDS.map(function (entry) { return entry[0]; }));
  var LAYOUTS = {tv: 'TV-rader', compact: 'Kompakt appgrid', business: 'Corevo-översikt', gallery: 'Bildorienterat Hem'};
  var PRESETS = {mint: 'Kvarteret', ocean: 'Ocean Blue', graphite: 'Graphite', sand: 'Sand', forest: 'Forest',
    plum: 'Plum', amber: 'Amber', mono: 'Monochrome'};
  var THEMES = {light: 'Ljust', dark: 'Mörkt', auto: 'Följ solen'};
  var MOTION = {fast: 'Snabb', balanced: 'Balanserad', visual: 'Visuell'};
  var SCENES = {tv: 'TV', corevo: 'Corevo', music: 'Musik', ambient: 'Ambient', guest: 'Gäst'};
  var DEFAULT_UI = {schemaVersion: 4, revision: 'local', layoutId: 'tv', theme: 'auto', wallpaper: false,
    preset: 'mint', density: 'normal', textScale: 'normal', motion: 'balanced', themeSchedule: {start: 420, end: 1140},
    background: {id: 'none', dim: 0}, reduceMotion: false, indicator: false, privacy: false,
    appSort: 'manual',
    quick: ['mute', 'volume-down', 'volume-up', 'sleep', 'sources', 'appearance']};
  var ambientOn = false, idleTimer, ambientTimer, previewReturn, scene = 0, pendingAmbient = false, pendingPrivacy = false;
  var ambientGeneration = 0, ambientDisplay = null, wallpaperDraft = null;
  var ambientSettings = normalizeAmbient(store('gh.corevo.ambient'));
  var uiSettings = normalizeUi(store('gh.corevo.ui'));
  var sharedRevision = uiSettings.revision === 'local' ? null : uiSettings.revision, sharedAvailable = false, sharedUnsupported = false, configBusy = false, configStatus = 'Lokalt på TV:n';
  var sceneSelection = store('gh.corevo.scene') || null, draftLight;
  function guestMode() { return sceneSelection && sceneSelection.id === 'guest'; }
  function privateView() { return uiSettings.privacy || guestMode(); }
  function normalizeUi(saved) {
    var config = Object.assign({}, DEFAULT_UI, saved || {});
    config.layoutId = LAYOUTS[config.layoutId] ? config.layoutId : 'tv';
    config.theme = THEMES[config.theme] ? config.theme : 'dark';
    config.preset = saved && !saved.preset ? ({blue: 'ocean', amber: 'amber'}[saved.accent] || 'mint') :
      PRESETS[config.preset] ? config.preset : 'mint';
    config.density = config.density === 'compact' ? 'compact' : 'normal';
    config.textScale = config.textScale === 'large' ? 'large' : 'normal';
    config.motion = MOTION[config.motion] ? config.motion : 'balanced';
    config.appSort = APP_SORTS[config.appSort] ? config.appSort : 'manual';
    var schedule = config.themeSchedule || {};
    config.themeSchedule = {start: validMinute(schedule.start, 420), end: validMinute(schedule.end, 1140)};
    if (config.themeSchedule.start === config.themeSchedule.end) config.themeSchedule.end = (config.themeSchedule.start + 720) % 1440;
    var bg = saved && saved.background;
    config.background = {id: wallpaperId(bg ? bg.id : config.wallpaper), dim: bg && Number.isInteger(bg.dim) && bg.dim >= 0 && bg.dim <= 85 ? bg.dim : 0};
    config.wallpaper = config.background.id;
    var pins = config.pinnedAppIds;
    if (Array.isArray(pins)) config.pinnedAppIds = uniqueIds(pins, 30);
    var controls = config.favoriteControlIds || config.quick;
    var availableControls = quickControls().map(function (entry) { return entry.id; });
    config.quick = config.favoriteControlIds = uniqueIds(controls, 30).filter(function (id) {
      return availableControls.indexOf(id) !== -1;
    }).slice(0, 6);
    return config;
  }
  function uniqueIds(items, limit) {
    return Array.isArray(items) ? items.filter(function (id, i) {
      return typeof id === 'string' && /^[A-Za-z0-9_.-]+$/.test(id) && items.indexOf(id) === i;
    }).slice(0, limit) : [];
  }
  function validMinute(value, fallback) { return Number.isInteger(value) && value >= 0 && value < 1440 ? value : fallback; }
  function minutesLabel(value) { return ('0' + Math.floor(value / 60)).slice(-2) + ':' + ('0' + value % 60).slice(-2); }
  function lightTheme(config) {
    if (config.theme !== 'auto') return config.theme === 'light';
    var solar = daylightState();
    if (solar) return solar.light;
    var local = homeLocal(Date.now()), time = local.hour * 60 + local.minute;
    var from = config.themeSchedule.start, until = config.themeSchedule.end;
    return from < until ? time >= from && time < until : from > until && (time >= from || time < until);
  }
  function configurable(config) {
    var pinned = Array.isArray(config.pinnedAppIds) ? config.pinnedAppIds : pinnedApps().map(function (app) { return app.id; });
    return {layoutId: config.layoutId, theme: config.theme, preset: config.preset, density: config.density,
      textScale: config.textScale, pinnedAppIds: pinned, favoriteControlIds: config.quick,
      background: config.background, themeSchedule: config.themeSchedule};
  }
  function persistUi(config) {
    uiSettings = normalizeUi(config);
    store('gh.corevo.ui', uiSettings);
    applyUiSettings();
  }
  function readSharedConfig() {
    if ((!hasTizen && !CONFIG.previewRuntime) || document.hidden || privateView() || configBusy) return Promise.resolve(null);
    return vetro('/corevo/r4/config').then(function (result) {
      sharedAvailable = true; sharedUnsupported = false;
      if (typeof result.revision !== 'string') throw new Error('invalid config revision');
      return result;
    }).catch(function (error) {
      sharedAvailable = false;
      sharedUnsupported = legacyRuntime && !!error && error.httpStatus === 404;
      return null;
    });
  }
  function syncSharedConfig() {
    if (wallpaperDraft || moving || arranging) return;
    return readSharedConfig().then(function (result) {
      if (!result || wallpaperDraft || configBusy || sharedRevision === result.revision) return;
      sharedRevision = result.revision;
      if (!result.layout) return;
      persistUi(Object.assign({}, uiSettings, result.layout, {revision: sharedRevision}));
      if (hasInventory || inventoryCacheShown) render(allApps);
    });
  }
  function setAppearance(config, revision) {
    if (configBusy || guestMode()) return Promise.resolve(false);
    if (!sharedAvailable) {
      if (!sharedUnsupported && sharedRevision !== null && revision !== 'local') {
        configStatus = 'Frånkopplad · sparade delade inställningar har företräde';
        return Promise.resolve(false);
      }
      if (sharedUnsupported) { sharedRevision = null; config = Object.assign({}, config, {revision:'local'}); }
      persistUi(config);
      configStatus = 'Sparat lokalt på TV:n';
      return Promise.resolve(true);
    }
    configBusy = true;
    return vetro('/corevo/r4/config', {baseRevision: revision, layout: configurable(config)}).then(function (data) {
      if (typeof data.revision !== 'string' || !data.layout) throw new Error('invalid state');
      sharedRevision = data.revision;
      persistUi(Object.assign({}, config, data.layout, {revision: sharedRevision}));
      configStatus = 'Sparat och synkat';
      return true;
    }).catch(function (error) {
      configStatus = error.httpStatus === 409 ? 'Inställningen ändrades på en annan enhet. Avbryt och läs om.' : 'Kunde inte spara. Kontrollera anslutningen.';
      return false;
    }).then(function (saved) { configBusy = false; return saved; });
  }

  function normalizeAmbient(config) {
    config = config || {};
    return {
      enabled: config.enabled !== false,
      minutes: AMBIENT_MINUTES.indexOf(config.minutes) !== -1 ? config.minutes : 5,
      mode: AMBIENT_MODES.indexOf(config.mode) !== -1 ? config.mode :
        config.mode === 'clock' ? 'information' : config.mode === 'color' ? 'still' : 'slideshow',
      solid: config.solid === true || config.mode === 'color',
      interval: AMBIENT_INTERVALS.indexOf(config.interval) !== -1 ? config.interval : 60,
      date: config.date !== false,
      clock: config.clock !== false,
      clockStyle: config.clockStyle === 'analog' ? 'analog' : 'digital',
      weather: config.weather === true,
      mark: config.mark !== false,
      dim: [0, 20, 40, 60].indexOf(config.dim) !== -1 ? config.dim : 20,
      position: config.position === 'center' ? 'center' : 'corner',
      fit: config.fit === 'contain' ? 'contain' : 'cover',
      album: ['selected', 'photos', 'art'].indexOf(config.album) !== -1 ? config.album : 'all',
      artId: AMBIENT_ART.some(function (art) { return art.id === config.artId; }) ? config.artId : AMBIENT_ART[0].id,
      motion: config.motion === true,
      photoId: isLocalPhoto(config.photoId) ? config.photoId : null
    };
  }
  function nextOption(options, value) { return options[(options.indexOf(value) + 1) % options.length]; }
  var PHOTO_QUOTA = 64 * 1024 * 1024, PHOTO_MAX = 15 * 1024 * 1024, PHOTO_PIXELS = 40000000;
  var photoDb, loadedPhoto, loadedPhotoUrl, wallpaperLoading, wallpaperRequest = 0, photoAlbum = [];
  function isLocalPhoto(value) { return typeof value === 'string' && /^photo-[0-9a-f]{24}$/.test(value); }
  function photoDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error('storage'));
    if (!photoDb) photoDb = new Promise(function (resolve, reject) {
      var req = window.indexedDB.open('corevo-home-photos' + (virtualRoom ? '-' + virtualRoom : ''), 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore('images', {keyPath: 'id'});
        req.result.createObjectStore('metadata', {keyPath: 'id'});
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { photoDb = null; reject(new Error('storage')); };
      req.onblocked = function () { photoDb = null; reject(new Error('storage')); };
    });
    return photoDb;
  }
  function photoRead(storeName, key) {
    return photoDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var store = db.transaction(storeName, 'readonly').objectStore(storeName);
        var req = key ? store.get(key) : store.getAll();
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(new Error('storage')); };
      });
    });
  }
  function photoSave(row) {
    return photoDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var transaction = db.transaction(['images', 'metadata'], 'readwrite');
        var meta = transaction.objectStore('metadata'), req = meta.getAll(), denied = false;
        req.onsuccess = function () {
          var size = req.result.reduce(function (total, item) { return total + item.bytes; }, 0);
          if (size + row.blob.size > PHOTO_QUOTA || req.result.length >= 100) {
            denied = true; transaction.abort(); return;
          }
          transaction.objectStore('images').add({id: row.id, blob: row.blob});
          meta.add({id: row.id, name: row.name, bytes: row.blob.size, thumbnail: row.thumbnail, createdAt: Date.now()});
        };
        transaction.oncomplete = function () { resolve(row.id); };
        transaction.onabort = transaction.onerror = function () { reject(new Error(denied ? 'quota' : 'storage')); };
      });
    });
  }
  function photoRemove(id) {
    return photoDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var transaction = db.transaction(['images', 'metadata'], 'readwrite');
        transaction.objectStore('images').delete(id);
        transaction.objectStore('metadata').delete(id);
        transaction.oncomplete = resolve;
        transaction.onabort = transaction.onerror = function () { reject(new Error('storage')); };
      });
    });
  }
  function fileBytes(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Uint8Array(reader.result)); };
      reader.onerror = function () { reject(new Error('file')); };
      reader.readAsArrayBuffer(file);
    });
  }
  function inspectPhoto(bytes, type) {
    var view = new DataView(bytes.buffer), length = bytes.length;
    var width = 0, height = 0, offset, chunk, segment, marker;
    if (type === 'image/png' && length >= 33 &&
        view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
      width = view.getUint32(16);
      height = view.getUint32(20);
      for (offset = 8; offset + 12 <= length; offset += chunk + 12) {
        chunk = view.getUint32(offset);
        if (chunk > length - offset - 12 || view.getUint32(offset + 4) === 0x6163544c) throw new Error('format');
        if (view.getUint32(offset + 4) === 0x49454e44) break;
      }
    } else if (type === 'image/jpeg' && length >= 12 && view.getUint16(0) === 0xffd8) {
      for (offset = 2; offset + 8 < length && bytes[offset] === 255;) {
        marker = bytes[offset + 1];
        segment = view.getUint16(offset + 2);
        if ([0xc0, 0xc1, 0xc2].indexOf(marker) !== -1 && segment >= 7) {
          height = view.getUint16(offset + 5);
          width = view.getUint16(offset + 7);
          break;
        }
        if (segment < 2 || marker === 0xda || offset + segment + 2 > length) break;
        offset += segment + 2;
      }
    }
    if (!width || !height || width * height > PHOTO_PIXELS || width > 12000 || height > 12000) throw new Error('format');
  }
  function photoCanvas(image, width, height, crop) {
    var canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    var ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('format');
    ctx.fillStyle = '#121713';
    ctx.fillRect(0, 0, width, height);
    var scale = (crop ? Math.max : Math.min)(width / image.naturalWidth, height / image.naturalHeight);
    var w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    return canvas;
  }
  function importPhoto(file, crop) {
    if (!file || !['image/jpeg', 'image/png'].includes(file.type) || file.size <= 0 || file.size > PHOTO_MAX) return Promise.reject(new Error('format'));
    return fileBytes(file).then(function (bytes) {
      inspectPhoto(bytes, file.type);
      var input = URL.createObjectURL(file);
      return new Promise(function (resolve, reject) {
        var image = new Image();
        image.onload = function () {
          URL.revokeObjectURL(input);
          try {
            if (image.naturalWidth * image.naturalHeight > PHOTO_PIXELS) throw new Error('format');
            var thumb = photoCanvas(image, 240, 135, crop), output = photoCanvas(image, 1920, 1080, crop);
            output.toBlob(function (blob) {
              if (!blob) { reject(new Error('format')); return; }
              var id = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)), function (n) {
                return ('0' + n.toString(16)).slice(-2);
              }).join('');
              resolve({id: 'photo-' + id, name: file.name.slice(0, 80), blob: blob, thumbnail: thumb.toDataURL('image/jpeg', .64)});
            }, 'image/jpeg', .86);
          } catch (error) { reject(error); }
        };
        image.onerror = function () { URL.revokeObjectURL(input); reject(new Error('format')); };
        image.src = input;
      });
    }).then(photoSave);
  }
  function openPhotoImport() {
    if (guestMode()) return;
    var file, busy = false, mode = 'Visa hela bilden';
    openModal('<h3>Importera egen bild</h3><p class="m-text">JPEG eller PNG · högst 15 MiB. Bilden sparas här på TV:n.</p>' +
      '<input id="photoInput" type="file" accept="image/jpeg,image/png" class="search-field" hidden>' +
      '<img id="photoPreview" alt="Förhandsvisning" hidden><p id="photoStatus" class="m-text"></p>' +
      menuItem('Välj fil') + menuItem('Visning: Visa hela bilden') + menuItem('Spara bild') +
      menuItem('Tillbaka'), {cls: 'menu', onBack: openPhotoAlbum});
    var sheet = modal, input = $('photoInput'), previewUrl;
    modal.dispose = function () { if (previewUrl) URL.revokeObjectURL(previewUrl); };
    input.addEventListener('change', function () {
      file = input.files[0];
      if (!file || file.size > PHOTO_MAX) { $('photoStatus').textContent = 'Filen är för stor eller saknas.'; file = null; return; }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      var selected = file;
      fileBytes(selected).then(function (bytes) {
        if (modal !== sheet || file !== selected) return;
        inspectPhoto(bytes, selected.type);
        previewUrl = URL.createObjectURL(selected);
        $('photoPreview').src = previewUrl;
        $('photoPreview').hidden = false;
        $('photoStatus').textContent = selected.name.slice(0, 80);
      }).catch(function () {
        if (modal !== sheet || file !== selected) return;
        file = null;
        $('photoPreview').hidden = true;
        $('photoStatus').textContent = 'Välj en giltig, stillastående JPEG- eller PNG-bild.';
      });
    });
    bindItems([function () { input.click(); }, function () {
      mode = mode === 'Visa hela bilden' ? 'Fyll rutan' : 'Visa hela bilden';
      $('photoPreview').style.objectFit = mode === 'Fyll rutan' ? 'cover' : 'contain';
      modalItems()[1].textContent = 'Visning: ' + mode;
    }, function () {
      if (busy || !file) return;
      busy = true;
      $('photoStatus').textContent = 'Sparar optimerad kopia …';
      importPhoto(file, mode === 'Fyll rutan').then(function () {
        if (modal === sheet) openPhotoAlbum();
      }).catch(function (failure) {
        if (modal === sheet) $('photoStatus').textContent = failure.message === 'quota' ? 'Bildalbumet är fullt.' : 'Bilden kunde inte sparas.';
      }).then(function () { busy = false; });
    }, openPhotoAlbum]);
  }
  function openPhotoAlbum(page) {
    if (guestMode()) return;
    page = Number(page) || 0;
    showMenu('Mina bilder', [['Importera bild', openPhotoImport], ['Tillbaka', function () { openSettings('appearance'); }]],
      {cls: 'menu', onBack: function () { openSettings('appearance'); }, detail: 'Läser bildalbumet …'});
    var sheet = modal;
    photoRead('metadata').then(function (rows) {
      if (sheet !== modal || guestMode()) return;
      photoAlbum = rows.sort(function (a, b) { return a.createdAt - b.createdAt; });
      var entries = [['Importera bild', openPhotoImport]];
      var group = photoAlbum.slice(page * 4, page * 4 + 4);
      group.forEach(function (photo) { entries.push([photo.name, function () { openPhotoActions(photo, page); }]); });
      if (page > 0) entries.push(['Föregående sida', function () { openPhotoAlbum(page - 1); }]);
      if (photoAlbum.length > (page + 1) * 4) entries.push(['Nästa sida', function () { openPhotoAlbum(page + 1); }]);
      entries.push(['Tillbaka', function () { openSettings('appearance'); }]);
      var bytes = rows.reduce(function (total, row) { return total + row.bytes; }, 0);
      showMenu('Mina bilder', entries, {cls: 'menu', detail: rows.length + ' bilder · ' + mb(bytes) + ' av 64 MiB',
        onBack: function () { openSettings('appearance'); }});
      group.forEach(function (photo, i) {
        if (!/^data:image\/jpeg;base64,/.test(photo.thumbnail || '')) return;
        var img = new Image(); img.className = 'local-preview'; img.alt = ''; img.src = photo.thumbnail;
        modalItems()[i + 1].insertBefore(img, modalItems()[i + 1].firstChild);
      });
    }).catch(function () {
      if (sheet === modal) showMenu('Mina bilder', [['Tillbaka', function () { openSettings('appearance'); }]], {cls: 'menu',
        detail: 'Den lokala bildlagringen kan inte öppnas.', onBack: function () { openSettings('appearance'); }});
    });
  }
  function openPhotoActions(photo, page) {
    function backToAlbum() { openPhotoAlbum(page); }
    showMenu(photo.name, [
      ['Använd på Hem', function () {
        var config = Object.assign({}, uiSettings, {background: {id: photo.id, dim: uiSettings.background.dim}});
        setAppearance(config, sharedRevision === null ? 'local' : sharedRevision).then(function (ok) {
          if (ok) backToAlbum();
          else toast(configStatus);
        });
      }], ['Visa i Ambient', function () {
        ambientSettings.album = 'photos';
        ambientSettings.photoId = photo.id;
        store('gh.corevo.ambient', ambientSettings);
        backToAlbum();
      }], ['Ta bort lokal bild', function () {
        showMenu('Ta bort bilden?', [['Ta bort', function () {
          if (uiSettings.background.id === photo.id || ambientSettings.photoId === photo.id) {
            toast('Välj en annan bakgrund och Ambient-bild före borttagning.'); return;
          }
          photoRemove(photo.id).then(backToAlbum).catch(function () { toast('Bilden kunde inte tas bort.'); });
        }], ['Avbryt', backToAlbum]], {cls: 'menu', index: 1, dangerIndex: 0, onBack: backToAlbum,
          detail: 'Gäller den importerade kopian på TV:n.'});
      }], ['Tillbaka', backToAlbum]
    ], {cls: 'menu', onBack: backToAlbum});
  }
  function clearLocalWallpaper() {
    wallpaperRequest++;
    if (loadedPhotoUrl) URL.revokeObjectURL(loadedPhotoUrl);
    loadedPhotoUrl = loadedPhoto = wallpaperLoading = null;
    $('ambient').style.removeProperty('--wallpaper');
  }
  function localWallpaper(id) {
    if (loadedPhoto === id || wallpaperLoading === id) return;
    clearLocalWallpaper();
    wallpaperLoading = id;
    var request = wallpaperRequest;
    photoRead('images', id).then(function (row) {
      if (!row || request !== wallpaperRequest || guestMode() || document.hidden) return;
      loadedPhoto = id;
      loadedPhotoUrl = URL.createObjectURL(row.blob);
      $('ambient').style.setProperty('--wallpaper', 'url("' + loadedPhotoUrl + '")');
    }).catch(function () {}).then(function () {
      if (request === wallpaperRequest) wallpaperLoading = null;
    });
  }

  function wallpaperId(value) {
    return WALLPAPERS.indexOf(value) !== -1 || isLocalPhoto(value) ? value : value === true ? 'forest' : 'none';
  }
  function wallpaperName(id) {
    var found = BACKGROUNDS.find(function (entry) { return entry[0] === id; });
    return found ? found[1] : isLocalPhoto(id) ? 'Egen bild' : id === 'gradient' ? 'Gradient' : 'Enfärgad';
  }
  function artUrl(id) { return 'backgrounds.svg#' + id; }
  var motionPreference = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  function applyMotionPreference() {
    document.body.classList.toggle('reduce-motion', uiSettings.reduceMotion || !!(motionPreference && motionPreference.matches));
    syncKvarteret();
  }
  if (motionPreference && motionPreference.addEventListener) motionPreference.addEventListener('change', applyMotionPreference);
  else if (motionPreference && motionPreference.addListener) motionPreference.addListener(applyMotionPreference);
  function applyUiSettings() {
    var appearance = wallpaperDraft || uiSettings;
    var activeScene = sceneSelection && sceneSelection.id;
    var doc = document.documentElement;
    doc.classList.toggle('theme-light', wallpaperDraft && appearance.theme === 'auto' ? draftLight : lightTheme(appearance));
    doc.dataset.preset = appearance.preset;
    applySolarTheme(appearance);
    doc.dataset.layout = activeScene === 'corevo' ? 'business' : activeScene === 'music' ? 'gallery' : appearance.layoutId;
    doc.dataset.density = appearance.density;
    doc.dataset.textScale = appearance.textScale;
    doc.dataset.motion = appearance.motion;
    doc.dataset.focusStyle = store('gh.corevo.strongFocus') === true ? 'strong' : 'standard';
    doc.dataset.scene = activeScene || 'tv';
    applyMotionPreference();
    $('resourceIndicator').hidden = !uiSettings.indicator || privateView();
    var bg = appearance.background;
    var root = $('ambient');
    root.dataset.wallpaper = guestMode() && isLocalPhoto(bg.id) ? 'none' : wallpaperId(bg.id);
    if (isLocalPhoto(root.dataset.wallpaper) && !document.hidden) localWallpaper(root.dataset.wallpaper);
    else if (loadedPhotoUrl || wallpaperLoading) clearLocalWallpaper();
    root.style.setProperty('--wallpaper-dim', String(bg.dim / 100));
    $('settingsButton').hidden = !!guestMode();
    $('setupButton').hidden = !!guestMode();
    $('switcherButton').hidden = !!guestMode();
    paintHomeOverview();
    renderControls();
    if (hasInventory) refocus();
    if (typeof paintSignage === 'function') paintSignage();
  }
  function updateUi(key, value) {
    var next = Object.assign({}, uiSettings);
    next[key] = value;
    if (key === 'quick') next.favoriteControlIds = value;
    persistUi(next);
    if (key === 'privacy' && hasTizen && !legacyRuntime) {
      pendingPrivacy = true;
      writePrivacy();
    }
  }
  function writePrivacy() {
    var value = uiSettings.privacy;
    pendingPrivacy = 'sending';
    stateCommand('privacy', {enabled: value}).then(function () {
      pendingPrivacy = value !== uiSettings.privacy;
    }).catch(function () { pendingPrivacy = true; });
  }
  function canAmbient(preview) {
    return !document.hidden && (!hasTizen || document.hasFocus()) && !radioActive &&
      (preview === true || state.page === 'home') && !modal && !moving && !arranging && !launchPending;
  }
  function resetIdle() {
    ambientGeneration++;
    clearTimeout(idleTimer);
    if (!ambientOn && ambientSettings && ambientSettings.enabled && canAmbient()) {
      idleTimer = setTimeout(startAmbient, (window.PREVIEW_IDLE_MINUTES || ambientSettings.minutes) * 60000);
    }
  }
  var ambientContextStatus = hasTizen ? 'unknown' : 'fresh';
  function actualHome() {
    if (!hasTizen) return Promise.resolve(true);
    return vetro('/corevo/r3/context').then(function (data) {
      var age = Date.now() - data.sampleAt;
      var fresh = data.status === 'fresh' && typeof data.sampleAt === 'number' && age >= -1000 && age <= 5000 &&
        typeof data.bootId === 'string' && data.bootId.length > 0;
      ambientContextStatus = fresh ? 'fresh' : 'unknown';
      return fresh && data.foreground === SELF + '.launcher' && data.partialAppId === '' &&
        !data.overlay && !data.casting && !data.mediaActive;
    }).catch(function (error) {
      if (!legacyRuntime && error.httpStatus === 404) {
        return readState().then(function (data) {
          ambientContextStatus = data.connected && data.foreground ? 'fresh' : 'unknown';
          return ambientContextStatus === 'fresh' && data.foreground === SELF + '.launcher' && !data.overlay && !data.casting;
        }).catch(function () { ambientContextStatus = 'unknown'; return false; });
      }
      ambientContextStatus = 'unknown';
      return false;
    });
  }
  var ambientObjectUrl, ambientFadeTimer, ambientFadeCleanup, ambientActivePhoto = 0;
  function ambientImage(config, index) {
    if (config.mode === 'information' || config.solid || guestMode()) return Promise.resolve(null);
    if (config.album === 'art') return Promise.resolve(ambientArtUrl(config.artId));
    var selected = wallpaperId((wallpaperDraft || uiSettings).wallpaper);
    if (config.album === 'selected' && isLocalPhoto(selected)) {
      return photoRead('images', selected).then(toPhotoUrl, function () { return null; });
    }
    if (config.album === 'photos') {
      return photoRead('metadata').then(function (album) {
        album.sort(function (a, b) { return a.createdAt - b.createdAt; });
        if (!album.length) return null;
        var offset = album.findIndex(function (photo) { return photo.id === config.photoId; });
        return photoRead('images', album[(Math.max(0, offset) + index) % album.length].id).then(toPhotoUrl);
      }).catch(function () { return null; });
    }
    if (config.album === 'selected' && !BACKGROUNDS.some(function (bg) { return bg[0] === selected; })) return Promise.resolve(null);
    var artworks = BACKGROUNDS.map(function (art) { return artUrl(art[0]); }).concat(AMBIENT_ART.map(function (art) {
      return ambientArtUrl(art.id);
    }));
    return Promise.resolve(config.album === 'selected' ? artUrl(selected) : artworks[index % artworks.length]);
  }
  function toPhotoUrl(row) { return row ? URL.createObjectURL(row.blob) : null; }
  function releaseAmbientImage(url) { if (url && url.indexOf('blob:') === 0) URL.revokeObjectURL(url); }
  function loadAmbientImage(config, index) {
    return ambientImage(config, index).then(function (url) {
      return prepareAmbientImage(url).then(function (ready) {
        if (!ready) releaseAmbientImage(url);
        return ready;
      });
    });
  }
  function prepareAmbientImage(url) {
    if (!url) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var img = new Image(), timeout;
      function finish(result) {
        clearTimeout(timeout);
        img.onload = null;
        img.onerror = null;
        if (!result) img.removeAttribute('src');
        resolve(result);
      }
      img.onload = function () { finish(url); };
      img.onerror = function () { finish(null); };
      timeout = setTimeout(function () { finish(null); }, 2500);
      img.src = url;
    });
  }
  function ambientClockDial() {
    var marks = Array.from({length: 12}, function (_, index) {
      return '<path d="M60 13v' + (index % 3 === 0 ? '7' : '4') + '" transform="rotate(' + (index * 30) + ' 60 60)"/>';
    }).join('');
    return '<svg class="am-dial" viewBox="0 0 120 120" aria-hidden="true"><circle class="dial-face" cx="60" cy="60" r="57"/>' +
      '<g class="dial-ticks">' + marks + '</g><path class="dial-hours" d="M60 63V33"/>' +
      '<path class="dial-minutes" d="M60 64V21"/><circle class="dial-pin" cx="60" cy="60" r="3"/></svg>';
  }
  function paintAmbientClock(clock, config) {
    clock.hidden = !config.clock;
    clock.dataset.style = config.clockStyle;
    var shown = $('time').textContent;
    var time = clock.querySelector('b');
    time.textContent = shown;
    clock.querySelector('span').textContent = config.date ? $('date').textContent : '';
    var parts = shown.split(':');
    var hours = Number(parts[0]), minutes = Number(parts[1]);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return;
    clock.querySelector('.dial-hours').setAttribute('transform', 'rotate(' + ((hours % 12) * 30 + minutes / 2) + ' 60 60)');
    clock.querySelector('.dial-minutes').setAttribute('transform', 'rotate(' + (minutes * 6) + ' 60 60)');
  }
  function paintAmbient() {
    var config = ambientDisplay || ambientSettings, pane = $('ambient-mode');
    pane.dataset.mode = config.mode;
    pane.dataset.solid = config.solid ? 'true' : 'false';
    pane.dataset.clockPosition = config.position;
    pane.dataset.motion = config.motion && config.fit === 'cover' && config.mode !== 'information' && !config.solid ? 'drift' : 'off';
    pane.style.setProperty('--ambient-dim', config.dim / 100);
    paintAmbientClock(pane.querySelector('.am-clock'), config);
    pane.querySelector('.am-mark').hidden = !config.mark;
    var wx = $('amWeather');
    wx.hidden = !config.weather || $('weather').hidden || !$('wxTemp').textContent;
    wx.textContent = wx.hidden ? '' : $('wxTemp').textContent + ' · ' + $('wxCity').textContent;

  }
  function finishAmbientFade() {
    clearTimeout(ambientFadeTimer);
    if (ambientFadeCleanup) { var cleanup = ambientFadeCleanup; ambientFadeCleanup = null; cleanup(); }
  }
  function swapAmbientImage(url) {
    finishAmbientFade();
    var photos = [$('photoA'), $('photoB')], old = photos[ambientActivePhoto], previous = ambientObjectUrl;
    if (previous === url && old.getAttribute('src') === url) { old.style.objectFit = ambientDisplay.fit; return; }
    var reduced = uiSettings.reduceMotion || window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var duration = !reduced && previous && url && uiSettings.motion !== 'fast' ? (uiSettings.motion === 'visual' ? 450 : 200) : 0;
    var nextIndex = duration ? 1 - ambientActivePhoto : 0, next = photos[nextIndex];
    photos.forEach(function (photo) { photo.style.transitionDuration = duration + 'ms'; });
    if (!duration) photos.forEach(function (photo) { photo.classList.remove('on'); photo.removeAttribute('src'); });
    if (url) next.src = url;
    else next.removeAttribute('src');
    next.style.objectFit = ambientDisplay.fit;
    // The incoming image is already decoded by prepareAmbientImage. A separate layer
    // keeps the outgoing frame visible until the transition has actually completed.
    if (duration) { next.classList.remove('on'); void next.offsetWidth; }
    next.classList.toggle('on', !!url);
    if (duration) old.classList.remove('on');
    ambientActivePhoto = nextIndex;
    ambientObjectUrl = url;
    if (duration) {
      ambientFadeCleanup = function () { old.removeAttribute('src'); if (previous !== url) releaseAmbientImage(previous); };
      ambientFadeTimer = setTimeout(finishAmbientFade, duration + 40);
    } else if (previous && previous !== url) releaseAmbientImage(previous);
  }
  function startAmbient(preview, configuration, onReturn) {
    if (ambientOn || !canAmbient(preview) || (!preview && !ambientSettings.enabled && !(sceneSelection && sceneSelection.id === 'ambient'))) return;
    var generation = ambientGeneration, config = configuration || ambientSettings;
    function eligible() { return generation === ambientGeneration && canAmbient(preview); }
    function activate(url) {
      if (!eligible()) return;
      ambientDisplay = config;
      ambientOn = true;
      syncKvarteret();
      previewReturn = preview === true ? onReturn || openAmbientSettings : null;
      paintAmbient();
      swapAmbientImage(url);
      $('toast').classList.remove('show');
      $('ambient-mode').classList.add('show');
      if (ambientDisplay.mode === 'slideshow') ambientTimer = setInterval(function () {
        if (!ambientOn || !canAmbient(preview)) return stopAmbient(false);
        var running = ambientGeneration;
        loadAmbientImage(config, scene++).then(function (nextImage) {
          if (ambientOn && canAmbient(preview) && running === ambientGeneration) swapAmbientImage(nextImage);
          else releaseAmbientImage(nextImage);
        });
      }, ambientDisplay.interval * 1000);
    }
    scene = 1;
    loadAmbientImage(config, 0).then(function (url) {
      if (!eligible()) { releaseAmbientImage(url); return; }
      if (preview) { activate(url); return; }
      return actualHome().then(function (confirmed) {
        if (confirmed && eligible()) activate(url);
        else {
          releaseAmbientImage(url);
          if (eligible()) resetIdle();
        }
      });
    });
  }
  function stopAmbient(returnToPreview) {
    ambientOn = false;
    syncKvarteret();
    ambientDisplay = null;
    clearInterval(ambientTimer);
    var pane = $('ambient-mode');
    pane.classList.remove('show');
    finishAmbientFade();
    releaseAmbientImage(ambientObjectUrl);
    ambientObjectUrl = null;
    ambientActivePhoto = 0;
    [$('photoA'), $('photoB')].forEach(function (art) { art.classList.remove('on'); art.removeAttribute('src'); });
    var cb = previewReturn;
    previewReturn = null;
    if (returnToPreview !== false && cb) cb(); else resetIdle();
  }
  function saveAmbient(key, value, reopen) {
    ambientSettings[key] = value;
    store('gh.corevo.ambient', ambientSettings);
    if (hasTizen && !legacyRuntime) { pendingAmbient = true; writeAmbient(); }
    reopen();
  }
  function writeAmbient() {
    var config = ambientSettings;
    var fields = {enabled: config.enabled, minutes: config.minutes, mode: config.mode, interval: config.interval, date: config.date};
    pendingAmbient = 'sending';
    stateCommand('ambient', fields).then(function () {
      pendingAmbient = Object.keys(fields).some(function (key) { return fields[key] !== ambientSettings[key]; });
    }).catch(function () { pendingAmbient = true; });
  }
  function openAmbientSettings(anchor, onBack, advanced) {
    var back = onBack || function () { openSettings('appearance', 'appearance-ambient'); };
    function reopen(id) { return function () { openAmbientSettings(id, back, advanced); }; }
    function change(key, value) { return function () { saveAmbient(key, value, reopen(key)); }; }
    function yes(value) { return value ? 'På' : 'Av'; }
    var entries = [
      ['gallery', 'Motivgalleri', function () { openAmbientGallery(null, null, null, reopen('gallery')); }],
      ['minutes', 'Start efter ' + ambientSettings.minutes + ' min', change('minutes', nextOption(AMBIENT_MINUTES, ambientSettings.minutes))],
      ['enabled', 'Automatisk skärmsläckare · ' + yes(ambientSettings.enabled), change('enabled', !ambientSettings.enabled)],
      ['preview', 'Förhandsvisa', function () { closeModal(); startAmbient(true, Object.assign({}, ambientSettings), reopen('preview')); }],
      ['start', 'Starta Ambient nu', function () { closeModal(); startAmbient('manual'); }],
      ['more', advanced ? 'Dölj visningsval' : 'Fler visningsval', function () { openAmbientSettings('more', back, !advanced); }]
    ];
    if (advanced) entries.push(
      ['mode', 'Visning · ' + AMBIENT_NAMES[ambientSettings.mode], function () {
        ambientSettings.solid = false;
        saveAmbient('mode', nextOption(AMBIENT_MODES, ambientSettings.mode), reopen('mode'));
      }],
      ['album', 'Album · ' + ({all: 'Corevo original', selected: 'Vald Hem-bild', photos: 'Mina bilder', art: 'Valt motiv'}[ambientSettings.album]),
        change('album', nextOption(['all', 'selected', 'photos', 'art'], ambientSettings.album))],
      ['fit', 'Bildanpassning · ' + (ambientSettings.fit === 'cover' ? 'Fyll' : 'Visa hela'), change('fit', ambientSettings.fit === 'cover' ? 'contain' : 'cover')],
      ['interval', 'Bildbyte · ' + ambientSettings.interval + ' s', change('interval', nextOption(AMBIENT_INTERVALS, ambientSettings.interval))],
      ['position', 'Klockans placering · ' + (ambientSettings.position === 'center' ? 'Mitten' : 'Hörnet'), change('position', ambientSettings.position === 'center' ? 'corner' : 'center')],
      ['date', 'Datum · ' + yes(ambientSettings.date), change('date', !ambientSettings.date)],
      ['mark', 'Corevo-märke · ' + yes(ambientSettings.mark), change('mark', !ambientSettings.mark)],
      ['dim', 'Dimning · ' + ambientSettings.dim + ' %', change('dim', nextOption([0, 20, 40, 60], ambientSettings.dim))],
      ['motion', 'Lugn rörelse · ' + yes(ambientSettings.motion), change('motion', !ambientSettings.motion)],
      ['widgets', 'Widgetar och placering', function () { openAmbientWidgets(0, reopen('widgets')); }]
    );
    entries.push(['back', 'Tillbaka', back]);
    showMenu('Ambient', entries.map(function (entry) { return entry.slice(1); }), {
      cls: 'menu', index: Math.max(0, entries.findIndex(function (entry) { return entry[0] === anchor; })), onBack: back,
      detail: ambientContextStatus === 'unknown' ?
        'Automatisk start väntar på bekräftad förgrund. Dimning gäller Ambient-ytan.' :
        'Visas på inaktivt Hem. Dimning gäller Ambient-ytan.'});
  }
  function openAmbientGallery(previous, draft, focusIndex, onBack) {
    if (guestMode()) return;
    var back = onBack || function () { openAmbientSettings('gallery'); };
    var selected = AMBIENT_ART.findIndex(function (art) { return ambientSettings.artId === art.id; });
    var candidate = typeof previous === 'number' ? previous : Math.max(0, selected);
    var applied = ambientSettings.album === 'art' && ambientSettings.mode === 'still' && !ambientSettings.solid;
    var optionStart = AMBIENT_ART.length, previewIndex = optionStart + 3, backIndex = previewIndex + 2;
    draft = draft || {clock: ambientSettings.clock, clockStyle: ambientSettings.clockStyle, position: ambientSettings.position,
      dim: ambientSettings.dim, motion: ambientSettings.motion};
    var arts = AMBIENT_ART.map(function (art, position) {
      return '<button type="button" class="m-item motif-card" aria-pressed="' + String(applied && position === selected) + '">' +
        '<img src="' + ambientArtUrl(art.id) + '" alt=""><span><strong>' + art.name + '</strong><small>' +
        art.place + (applied && position === selected ? ' · Valt motiv' : '') + '</small></span></button>';
    }).join('');
    function option(name, id) {
      return '<button type="button" class="m-item motif-option"><span>' + name + '</span><strong id="' + id + '"></strong></button>';
    }
    openModal('<h3>Motivgalleri</h3><div class="motif-layout"><div id="motifStage" class="motif-stage">' +
      '<img id="motifArtwork" alt=""><div class="motif-light"></div>' +
      '<div class="motif-caption"><p id="motifStatus"></p><h4 id="motifName"></h4><p id="motifPlace"></p></div>' +
      '<div class="am-clock motif-clock">' + ambientClockDial() + '<b></b><span></span></div></div>' +
      '<div class="motif-controls">' + arts + '<div class="motif-options">' +
      option('Klocka', 'motifClock') + option('Dimning', 'motifDim') + option('Rörelse', 'motifMotion') +
      '</div><div class="motif-actions">' + menuItem('Förhandsvisa') + menuItem('Spara utseende') +
      menuItem('Tillbaka') + '</div></div></div>', {
        cls: 'ambient-gallery', index: typeof focusIndex === 'number' ? focusIndex : candidate, onBack: back
      });
    var sheet = modal;
    var stage = $('motifStage');
    var previewClock = stage.querySelector('.am-clock');
    sheet.updateClock = function () {
      paintAmbientClock(previewClock, Object.assign({date: ambientSettings.date}, draft));
    };
    function paint() {
      var art = AMBIENT_ART[candidate];
      var artwork = $('motifArtwork');
      var url = ambientArtUrl(art.id);
      if (artwork.getAttribute('src') !== url) artwork.src = url;
      $('motifName').textContent = art.name;
      $('motifPlace').textContent = art.place;
      $('motifStatus').textContent = applied && candidate === selected &&
        Object.keys(draft).every(function (key) { return draft[key] === ambientSettings[key]; }) ? 'Sparat utseende' : 'Förhandsvisning';
      stage.style.setProperty('--motif-accent', art.color);
      stage.style.setProperty('--ambient-dim', draft.dim / 100);
      stage.dataset.clockPosition = draft.position;
      stage.dataset.motion = draft.motion && ambientSettings.fit === 'cover' ? 'drift' : 'off';
      sheet.updateClock();
      $('motifClock').textContent = draft.clock ? (draft.clockStyle === 'analog' ? 'Analog' : 'Digital') +
        (draft.position === 'center' ? ' · Mitten' : ' · Hörn') : 'Av';
      $('motifDim').textContent = draft.dim + ' %';
      $('motifMotion').textContent = draft.motion ? 'På' : 'Av';
      sheet.el.querySelectorAll('.motif-card').forEach(function (node, index) {
        node.classList.toggle('viewing', index === candidate);
      });
    }
    function configuration() {
      return Object.assign({}, ambientSettings, draft,
        {album: 'art', artId: AMBIENT_ART[candidate].id, mode: 'still', solid: false});
    }
    function changeClock() {
      var clocks = ['digital-corner', 'digital-center', 'analog-corner', 'analog-center', 'off'];
      var next = nextOption(clocks, draft.clock ? draft.clockStyle + '-' + draft.position : 'off');
      draft.clock = next !== 'off';
      if (draft.clock) {
        var parts = next.split('-');
        draft.clockStyle = parts[0];
        draft.position = parts[1];
      }
      paint();
    }
    bindItems(AMBIENT_ART.map(function (_, index) {
      return function () { candidate = index; paint(); };
    }).concat([changeClock, function () {
      draft.dim = nextOption([0, 20, 40, 60], draft.dim);
      paint();
    }, function () {
      draft.motion = !draft.motion;
      paint();
    }, function () {
      var preview = configuration();
      closeModal();
      startAmbient(true, preview, function () { openAmbientGallery(candidate, draft, previewIndex, back); });
    }, function () {
      ambientSettings = configuration();
      store('gh.corevo.ambient', ambientSettings);
      if (hasTizen && !legacyRuntime) { pendingAmbient = true; writeAmbient(); }
      openAmbientGallery(candidate, null, previewIndex + 1, back);
      toast('Utseendet sparat');
    }, back]));
    sheet.navigate = function (code, from) {
      var index = from;
      if (from < optionStart) {
        if (code === 38) index = Math.max(0, from - 1);
        if (code === 40) index = from + 1;
      } else if (from < previewIndex) {
        if (code === 38) index = optionStart - 1;
        if (code === 40) index = from === optionStart ? previewIndex : previewIndex + 1;
        if (code === 37) index = Math.max(optionStart, from - 1);
        if (code === 39) index = Math.min(previewIndex - 1, from + 1);
      } else if (from === backIndex) {
        if (code === 38) index = previewIndex;
      } else {
        if (code === 38) index = from === previewIndex ? optionStart : previewIndex - 1;
        if (code === 40) index = backIndex;
        if (code === 37) index = previewIndex;
        if (code === 39) index = previewIndex + 1;
      }
      if (index < optionStart) { candidate = index; paint(); }
      return index;
    };
    paint();
  }
  function openAmbientWidgets(index, back) {
    function update(key, value, row) {
      ambientSettings[key] = value;
      store('gh.corevo.ambient', ambientSettings);
      openAmbientWidgets(row, back);
    }
    showMenu('Widgetar på skärmsläckaren', [
      ['Klocka · ' + (ambientSettings.clock ? 'På' : 'Av'), function () { update('clock', !ambientSettings.clock, 0); }],
      ['Väder · ' + (ambientSettings.weather ? 'På' : 'Av'), function () { update('weather', !ambientSettings.weather, 1); }],
      ['Förhandsvisa', function () {
        closeModal();
        startAmbient(true, Object.assign({}, ambientSettings), function () { openAmbientWidgets(2, back); });
      }],
      ['Tillbaka', back]
    ], {cls: 'menu', index: index, onBack: back});
  }
  var appearanceRevision, appearanceMessage = '', lastAppearanceRow = 0;
  function openAppearance(onBack) {
    if (guestMode()) return;
    var nav = {back: onBack || closeModal, advanced: [4, 5, 8, 9, 10, 11, 12].indexOf(lastAppearanceRow) !== -1};
    appearanceMessage = '';
    draftLight = lightTheme(uiSettings);
    wallpaperDraft = normalizeUi(uiSettings);
    appearanceRevision = sharedRevision === null ? 'local' : sharedRevision;
    showAppearance(lastAppearanceRow, nav);
    var draft = wallpaperDraft;
    readSharedConfig().then(function (result) {
      if (!result || wallpaperDraft !== draft || !modal || !modal.el.querySelector('.appearance-picker')) return;
      if (!result.layout && appearanceRevision === 'local' && result.revision === '0') {
        sharedRevision = appearanceRevision = '0';
        return;
      }
      if (JSON.stringify(configurable(draft)) !== JSON.stringify(configurable(uiSettings))) return;
      sharedRevision = result.revision;
      appearanceRevision = result.revision;
      if (result.layout) {
        uiSettings = normalizeUi(Object.assign({}, uiSettings, result.layout, {revision: result.revision}));
        store('gh.corevo.ui', uiSettings);
        wallpaperDraft = normalizeUi(uiSettings);
        draftLight = lightTheme(uiSettings);
        showAppearance((modalItems()[modal.index] || {}).appearanceRow, nav);
      }
    });
  }
  function showAppearance(index, nav) {
    var draft = wallpaperDraft;
    function related(row, open) {
      return function () {
        if (configBusy) return;
        wallpaperDraft = null;
        applyUiSettings();
        open(function () {
          wallpaperDraft = draft;
          showAppearance(row, nav);
        });
      };
    }
    function choose(key, value, row) {
      return function () {
        if (configBusy) return;
        draft[key] = value;
        appearanceMessage = '';
        lastAppearanceRow = row;
        showAppearance(row, nav);
      };
    }
    applyUiSettings();
    var entries = Object.keys(THEMES).map(function (mode, i) {
      return [(draft.theme === mode ? 'Valt · ' : '') + THEMES[mode], choose('theme', mode, i)];
    });
    entries.push(
      ['Färgtema · ' + PRESETS[draft.preset], choose('preset', nextOption(Object.keys(PRESETS), draft.preset), 3)],
      ['Layout · ' + LAYOUTS[draft.layoutId], choose('layoutId', nextOption(Object.keys(LAYOUTS), draft.layoutId), 4)],
      ['Täthet · ' + (draft.density === 'compact' ? 'Kompakt' : 'Normal'), choose('density', draft.density === 'compact' ? 'normal' : 'compact', 5)],
      ['Text · ' + (draft.textScale === 'large' ? 'Stor' : 'Normal'), choose('textScale', draft.textScale === 'large' ? 'normal' : 'large', 6)],
      ['Bakgrund · ' + wallpaperName(draft.background.id), choose('background',
        {id: nextOption(WALLPAPERS, draft.background.id), dim: draft.background.dim}, 7)],
      ['Dimning · ' + draft.background.dim + ' %', choose('background',
        {id: draft.background.id, dim: nextOption([0, 20, 40, 60], draft.background.dim)}, 8)],
      ['Rörelse · ' + MOTION[draft.motion], choose('motion', nextOption(Object.keys(MOTION), draft.motion), 9)],
      ['Reservtid utan plats · Ljust från ' + minutesLabel(draft.themeSchedule.start), choose('themeSchedule',
        {start: (draft.themeSchedule.start + 30) % 1440, end: draft.themeSchedule.end}, 10)],
      ['Reservtid utan plats · Mörkt från ' + minutesLabel(draft.themeSchedule.end), choose('themeSchedule',
        {start: draft.themeSchedule.start, end: (draft.themeSchedule.end + 30) % 1440}, 11)],
      ['Återställ utseende', function () {
        wallpaperDraft = normalizeUi(Object.assign({}, draft, configurable(DEFAULT_UI), {motion: 'balanced',
          pinnedAppIds: draft.pinnedAppIds, favoriteControlIds: draft.quick}));
        lastAppearanceRow = 12;
        showAppearance(12, nav);
      }],
      ['Spara', function () { saveAppearance(draft, nav); }], ['Avbryt', function () { cancelAppearance(nav); }],
      [nav.advanced ? 'Dölj fler val' : 'Fler val', function () {
        if (configBusy) return;
        nav.advanced = !nav.advanced;
        showAppearance(15, nav);
      }],
      ['Motivgalleri', related(16, function (back) { openAmbientGallery(null, null, null, back); })],
      ['Ambient-inställningar', related(17, function (back) { openAmbientSettings(null, back); })]
    );
    var detail = appearanceMessage || PRESETS[draft.preset] + ' · ' + THEMES[draft.theme] + ' · ' + LAYOUTS[draft.layoutId];
    var mainRows = [0, 1, 2, 3, 7, 6, 15].concat(nav.advanced ? [4, 5, 8, 9, 10, 11, 12] : []);
    var sideRows = [16, 17], actions = [13, 14];
    function rows(ids) { return ids.map(function (id) { return menuItem(entries[id][0]); }).join(''); }
    openModal('<h3>Utseende</h3><p class="m-text" role="status">' + esc(detail) + '</p>' +
      '<div class="appearance-columns"><div class="m-scroll">' + rows(mainRows) +
      '</div><div class="appearance-side"><h4>Ambient</h4>' + rows(sideRows) + '</div></div>' +
      '<div class="appearance-actions">' + rows(actions) + '</div>',
      {cls: 'appearance-picker preview-controls', onBack: function () { cancelAppearance(nav); }});
    var gallery = document.createElement('div');
    gallery.className = 'wallpaper-previews';
    BACKGROUNDS.forEach(function (bg) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'm-item';
      button.textContent = bg[1];
      button.style.backgroundColor = bg[2];
      button.dataset.scene = bg[0];
      button.setAttribute('aria-pressed', String(draft.background.id === bg[0]));
      gallery.appendChild(button);
    });
    modal.el.querySelector('.sheet').appendChild(gallery);
    var order = mainRows.concat(sideRows, actions);
    var saveIndex = order.indexOf(13), sideStart = mainRows.length;
    bindItems(order.map(function (id) { return entries[id][1]; }).concat(BACKGROUNDS.map(function (bg, i) {
      return choose('background', {id: bg[0], dim: draft.background.dim}, entries.length + i);
    })));
    modalItems().forEach(function (node, i) {
      node.appearanceRow = i < order.length ? order[i] : entries.length + i - order.length;
      if (node.appearanceRow === 15) node.setAttribute('aria-expanded', String(nav.advanced));
    });
    modal.navigate = function (code, focus, length) {
      var first = order.length;
      if (focus >= first) {
        if (code === 37 || code === 39) return Math.max(first, Math.min(length - 1, focus + (code === 37 ? -1 : 1)));
        return code === 38 ? order.indexOf(7) : focus;
      }
      if (code === 39 && order[focus] === 7) return first;
      if (code === 39 && focus < sideStart) return sideStart;
      if (code === 39 && focus < saveIndex) return saveIndex;
      if (code === 39 && focus === saveIndex) return saveIndex + 1;
      if (code === 37 && focus === saveIndex + 1) return saveIndex;
      if (code === 37 && focus >= sideStart) return Math.max(0, mainRows.indexOf(lastAppearanceRow));
      if (code === 40) return Math.min(first, focus + 1);
      if (code === 38) return Math.max(0, focus - 1);
      return focus;
    };
    modal.index = Math.max(0, modalItems().findIndex(function (node) { return node.appearanceRow === index; }));
    modalFocus();
  }
  function saveAppearance(draft, nav) {
    if (configBusy) return;
    var screen = modal;
    var draftAtSubmit = wallpaperDraft;
    wallpaperDraft = null;
    setAppearance(draft, appearanceRevision).then(function (saved) {
      if (saved) {
        applyUiSettings();
        render(allApps);
        if (modal === screen) { nav.back(); toast(configStatus); }
      } else if (modal === screen) {
        wallpaperDraft = draftAtSubmit;
        appearanceMessage = configStatus;
        showAppearance(13, nav);
      }
    });
  }
  function cancelAppearance(nav) {
    wallpaperDraft = null;
    applyUiSettings();
    nav.back();
    syncSharedConfig();
  }

  function openScenes() {
    var sceneIds = Object.keys(SCENES).filter(function (id) { return !guestMode() || id === 'guest'; });
    var selected = sceneSelection ? sceneIds.indexOf(sceneSelection.id) : -1;
    var entries = sceneIds.map(function (id) {
      return [SCENES[id] + (sceneSelection && sceneSelection.id === id ? ' · Vald' : ''), function () { selectScene(id); }];
    });
    if (guestMode()) entries.push(['Återgå till ägarläge', function () {
      askPin('Ägarens PIN', function () { selectScene(null, true); });
    }]);
    else entries.push(['Återgå till schema', function () { selectScene(null); }]);
    entries.push(['Tillbaka', closeModal]);
    showMenu('Scener', entries, {cls: 'menu', currentIndex: selected, index: Math.max(0, selected), detail: sceneSelection ?
      'Aktiv scen: ' + SCENES[sceneSelection.id] + ' · Manuellt val' :
      signageRecord && signageRecord.layout ? 'Scen väljs enligt inställt schema.' : 'Aktiv scen: TV'});
  }
  function selectScene(id, ownerVerified) {
    if (guestMode() && id !== 'guest' && !ownerVerified) return;
    if (id === 'guest' && !store('gh.pin')) {
      return choosePin(function () { selectScene('guest'); });
    }
    closeModal();
    if (ambientOn) stopAmbient(false);
    if (id === 'guest' && typeof setInputGuard === 'function') setInputGuard(true);
    if (!id && ownerVerified) setInputGuard(false);
    sceneSelection = id ? {id: id, mode: 'manual'} : null;
    store('gh.corevo.scene', sceneSelection);
    if (id === 'guest') {
      appFilter = 'all';
      appCardAnchor = null;
      quickLocation = {group: 0, rows: {}};
      settingsPosition = {category: 'common', id: null};
      lastAppearanceRow = 0;
      searchTerm = '';
      stopRadio();
      clearLocalWallpaper();
      photoAlbum = [];
      Object.keys(viewFocus).forEach(function (key) { delete viewFocus[key]; });
      setPage('home');
    }
    applyUiSettings();
    if (!guestMode()) readSignage();
    if (id === 'ambient') startAmbient(false);
    if (!id || id === 'tv') toast('TV-läge');
  }

  /* ---------- System settings and quick Home ---------- */
  var CATEGORIES = [
    ['common', 'Vanliga val'], ['picture', 'Bild'], ['sound', 'Ljud'], ['connections', 'Anslutningar'], ['sources', 'Källor och fjärr'],
    ['apps', 'Appar och resurser'], ['appearance', 'Utseende och Ambient'], ['scenes', 'Scener och signage'], ['system', 'System och åtkomst']
  ];
  var systemCache = Object.create(null);
  var quickOpen = false, quickTimer;
  function control(id, name, action, value, reason) {
    return {id: id, name: name, action: action, value: value, reason: reason};
  }
  function samsungSettings() {
    closeModal();
    openApp('org.tizen.menu', 'TV:ns systeminställningar');
  }
  function openBluetoothAudio() {
    // The actual Q75A menu catalog maps Bluetooth audio to this installed TV panel.
    openApp('org.tizen.btaudiolist', 'Bluetooth-ljud');
  }
  function readAudio() {
    try {
      if (!hasTizen || !tizen.tvaudiocontrol) return null;
      return {volume: tizen.tvaudiocontrol.getVolume(), mute: tizen.tvaudiocontrol.isMute()};
    } catch (e) { return null; }
  }
  function soundOperation(id, action, restore) {
    var before = readAudio();
    if (!before) return action().then(function () {
      if (!readAudio()) toast('Skickat · värdet kunde inte läsas tillbaka');
      restore();
    }).catch(function () { toast('Ljudreglaget är otillgängligt.'); });
    var target = id === 'mute' ? !before.mute : Math.max(0, Math.min(100, before.volume + (id === 'volume-up' ? 1 : -1)));
    try {
      if (id === 'mute') tizen.tvaudiocontrol.setMute(target);
      else if (id === 'volume-up') tizen.tvaudiocontrol.setVolumeUp();
      else tizen.tvaudiocontrol.setVolumeDown();
    } catch (e) {
      if (e && e.name === 'SecurityError') return action().then(restore).catch(function () { toast('Ljudreglaget är otillgängligt.'); });
      return toast('Ljudändringen kunde inte verifieras.');
    }
    var after = readAudio();
    if (!after || (id === 'mute' ? after.mute : after.volume) !== target) toast('Ljudändringen kunde inte verifieras.');
    restore();
  }
  // The same catalog and saved order power Home, Snabbval and Snabbinställningar.
  function quickControls(restore, back) {
    restore = restore || function () {};
    var audio = readAudio();
    function item(id, name, iconName, group, action, guest, value) {
      return Object.assign(control(id, name, action, value), {icon: iconName, group: group, guest: !!guest});
    }
    return [
      item('mute', 'Ljud av/på', 'mute', 'Ljud och bild', function () { return soundOperation('mute', function () { return pressKey('XF86AudioMute'); }, restore); }, true, audio ? (audio.mute ? 'Av' : 'På') : null),
      item('volume-down', 'Volym −', 'voldown', 'Ljud och bild', function () { return soundOperation('volume-down', function () { return pressKey('XF86AudioLowerVolume'); }, restore); }, true, audio ? String(audio.volume) : null),
      item('volume-up', 'Volym +', 'volup', 'Ljud och bild', function () { return soundOperation('volume-up', function () { return pressKey('XF86AudioRaiseVolume'); }, restore); }, true, audio ? String(audio.volume) : null),
      item('media', 'Mediakontroller', 'radio', 'Ljud och bild', function () { openMediaControls(back); }, true),
      item('bluetooth', 'Bluetooth-ljud', 'bluetooth', 'Ljud och bild', openBluetoothAudio, false),
      item('dim', 'Dimma Hem', 'gallery', 'Ljud och bild', function () { openDim(0, back); }, false, uiSettings && uiSettings.background ? uiSettings.background.dim + ' %' : null),
      item('sleep', sleepLabel(), 'sleep', 'TV och appar', function () { cycleSleep(); renderControls(); restore(); }, false),
      item('sources', 'Källor', 'source', 'TV och appar', function () { openSources(back); }, true),
      item('tasks', 'Öppna appar', 'tasks', 'TV och appar', openTasks, false),
      item('arrange', 'Ordna favoriter', 'move', 'TV och appar', startArrange, false),
      item('resources', 'Resurser', 'pulse', 'TV och appar', function () { openResources(false); }, false),
      item('appearance', 'Tema och bakgrund', 'gallery', 'Utseende', function () { openAppearance(back); }, false),
      item('ambient', 'Ambient', 'sleep', 'Utseende', function () { openAmbientSettings(null, back || closeModal); }, false),
      item('theme', 'Ljust / mörkt', 'sleep', 'Utseende', function () { toggleLight(); restore(); }, false, uiSettings && uiSettings.theme ? (lightTheme(uiSettings) ? 'Ljust' : 'Mörkt') : null),
      item('scenes', 'Scener', 'gallery', 'Utseende', openScenes, true),
      item('radio', 'Radio', 'radio', 'Information', openRadio, true),
      item('weather', 'Väder', 'web', 'Information', openWeather, true),
      item('news', 'Nyheter', 'pulse', 'Information', function () { openPublicBoard('news'); }, true),
      item('departures', 'Avgångar', 'source', 'Information', function () { openPublicBoard('bus'); }, true),
      item('phone', 'Telefonfjärr', 'phone', 'Anslutning och system', openPhone, false),
      item('settings', 'Inställningar', 'settings', 'Anslutning och system', function () { openSettings(null, null, back); }, false)
    ];
  }
  function selectedQuickControls(restore, back) {
    var catalog = quickControls(restore, back);
    return uiSettings.quick.map(function (id) {
      return catalog.find(function (entry) { return entry.id === id; });
    }).filter(function (entry) { return entry && (!guestMode() || entry.guest); });
  }
  function openAllControls(onBack, anchor) {
    var sheet, active = anchor;
    function reopen() { openAllControls(onBack, active); }
    var controls = quickControls(function () { if (modal === sheet) reopen(); }, reopen).filter(function (entry) { return !guestMode() || entry.guest; });
    var group = '', html = '<h3>Alla kontroller</h3><p class="m-text">Välj upp till sex favoriter för Hem och Snabbval.</p><div class="m-scroll">';
    controls.forEach(function (entry) {
      if (group !== entry.group) { group = entry.group; html += '<h4 class="control-group">' + esc(group) + '</h4>'; }
      html += menuItem(entry.name);
    });
    var actions = controls.map(function (entry) { return function () {
      active = entry.id;
      return entry.action();
    }; });
    if (!guestMode()) {
      html += menuItem('Anpassa snabbkontroller');
      actions.push(function () { active = 'pins'; openQuickPins(0, '', reopen); });
    }
    html += menuItem('Tillbaka') + '</div>'; actions.push(onBack || closeModal);
    var index = anchor === 'pins' ? controls.length : controls.findIndex(function (entry) { return entry.id === anchor; });
    openModal(html, {cls: 'menu', index: Math.max(0, index), onBack: onBack});
    sheet = modal;
    bindItems(actions);
  }
  function openQuickPins(index, message, onBack) {
    if (guestMode()) return;
    var sheet, all = quickControls(), entries = all.map(function (entry, row) {
      var selected = uiSettings.quick.indexOf(entry.id) !== -1;
      return [(selected ? 'Vald · ' : '') + entry.name, function () {
        if (configBusy) return;
        if (!selected && uiSettings.quick.length >= 6) return toast('Välj bort ett reglage först. Du kan ha sex favoriter.');
        var ids = selected ? uiSettings.quick.filter(function (id) { return id !== entry.id; }) : uiSettings.quick.concat(entry.id);
        var next = Object.assign({}, uiSettings, {quick: ids, favoriteControlIds: ids});
        setAppearance(next, sharedRevision === null ? 'local' : sharedRevision).then(function (ok) {
          if (modal === sheet) openQuickPins(row, ok ? configStatus : 'Kunde inte spara. ' + configStatus, onBack);
        });
      }];
    });
    entries.push(['Återställ standard', function () {
      var ids = DEFAULT_UI.quick.slice();
      setAppearance(Object.assign({}, uiSettings, {quick: ids, favoriteControlIds: ids}), sharedRevision === null ? 'local' : sharedRevision)
        .then(function (ok) {
          if (modal === sheet) openQuickPins(all.length, ok ? configStatus : 'Kunde inte spara. ' + configStatus, onBack);
        });
    }], ['Tillbaka', onBack || openAllControls]);
    showMenu('Anpassa snabbkontroller', entries, {cls: 'menu', index: Number(index) || 0, onBack: onBack || openAllControls,
      detail: (message ? message + ' · ' : '') + uiSettings.quick.length + ' av 6 valda. Samma urval och ordning på Hem och i Snabbval. Val läggs sist.'});
    sheet = modal;
  }
  function settingsEntries(category, restore) {
    var quick = quickControls(restore);
    var reduced = uiSettings.reduceMotion ? 'På' : 'Av';
    if (category === 'common') return [
      control('bluetooth', 'Bluetooth-ljud', openBluetoothAudio, null, 'Hörlurar och högtalare'),
      control('common-sound', 'Ljud och ljudutgång', function () { openSettings('sound', null, restore); }),
      control('common-picture', 'Bild', function () { openSettings('picture', null, restore); }),
      control('common-sources', 'HDMI och Live-TV', function () { openSources(restore); }),
      control('common-favorites', 'Ordna favoriter', startArrange),
      control('common-appearance', 'Tema och bakgrund', function () { openAppearance(restore); })
    ];
    if (category === 'picture') return [control('picture-native', 'Öppna Samsung-inställningar · välj Bild', samsungSettings)];
    if (category === 'sound') return quick.slice(0, 3).concat(
      control('bluetooth', 'Bluetooth-ljud', openBluetoothAudio, null, 'Hörlurar och högtalare'),
      control('sound-native', 'Öppna Samsung-inställningar · välj Ljud', samsungSettings),
      control('sound-radio', 'Spelande radio', openRadio, radioActive && radioStation ? radioStation[1] : 'Ingen radio')
    );
    if (category === 'connections') return [
      control('network-info', 'TV:ns IP-adress', function () { tvIp(function (ip) { toast(ip || 'Ingen nätverksadress'); }); }),
      control('network-native', 'Öppna Samsung-inställningar · välj Nätverk', samsungSettings),
      control('bluetooth-native', 'Bluetooth-ljud', openBluetoothAudio, null, 'Hörlurar och högtalare')
    ];
    if (category === 'sources') return [
      control('sources-select', 'Välj HDMI eller Live-TV', function () { openSources(restore); }),
      control('home-key', 'Snabbkontroller', function () { openQuickHome(null, restore); }, 'Ljud, bild och favoriter'),
      control('sources-help', 'Fjärrkontroll', function () { showMenu('Fjärrkontroll', [
        ['Tillbaka', restore]
      ], {cls: 'menu', onBack: restore, detail: 'Använd pilar, OK och Tillbaka. Håll OK på en app för dess meny.'}); })
    ];
    if (category === 'appearance') return [
      control('appearance-theme', 'Tema, accent och bakgrund', function () { openAppearance(restore); }, THEMES[uiSettings.theme]),
      control('appearance-ambient', 'Ambient och förhandsvisning', function () { openAmbientSettings(null, restore); }, ambientSettings.enabled ? 'På' : 'Av'),
      control('appearance-photos', 'Mina bilder', openPhotoAlbum),
      control('appearance-motion', 'Reducerad rörelse', function () { updateUi('reduceMotion', !uiSettings.reduceMotion); restore(); }, reduced),
      control('appearance-focus', 'Fokusmarkering', function () {
        store('gh.corevo.strongFocus', store('gh.corevo.strongFocus') !== true);
        applyUiSettings();
        restore();
      }, store('gh.corevo.strongFocus') === true ? 'Stark' : 'Standard')
    ];
    if (category === 'scenes') return [
      control('scenes-select', 'Välj scen', openScenes, sceneSelection ? SCENES[sceneSelection.id] : 'TV'),
      control('signage-status', 'Signage', openSignage)
    ];
    if (category === 'apps') return [
      control('apps-running', 'Öppna appar', openTasks),
      control('apps-storage', 'Resurser och lagring', function () { openResources(false); }),
      control('apps-order', 'Ordna favoriter', function () { closeModal(); startArrange(); }),
      control('apps-manage', 'Hantera installerade appar', openManageApps),
      control('apps-ads', 'Reklam och appstatus', function () { openAdStatus(restore); }, 'Ej uppmätt i tredjepartsappar'),
      control('apps-indicator', 'Resursstatus på Hem', function () { updateUi('indicator', !uiSettings.indicator); restore(); }, uiSettings.indicator ? 'På' : 'Av')
    ];
    return [
      control('system-phone', 'Telefonfjärr och parningar', openPhone),
      control('system-privacy', 'Integritetsläge', function () { updateUi('privacy', !uiSettings.privacy); restore(); }, uiSettings.privacy ? 'På' : 'Av'),
      control('system-pins', 'Anpassa snabbkontroller', function () { openQuickPins(0, '', restore); }, uiSettings.quick.length + ' av 6'),
      control('system-start', 'Startvy', function () {
        var enabled = store('gh.corevo.resumeView') !== true;
        store('gh.corevo.resumeView', enabled);
        if (enabled) saveStartView(); else store('gh.corevo.startView', null);
        restore();
      }, store('gh.corevo.resumeView') === true ? 'Senaste vy' : 'Hem'),
      quick.find(function (entry) { return entry.id === 'sleep'; }),
      control('system-about', 'Om och licenser', openAbout)
    ];
  }
  function openAdStatus(restore) {
    var youtube = userApps.find(function (app) { return /youtube|tizentube|tizenbrew/i.test(app.id + ' ' + app.name); });
    var spotify = userApps.find(function (app) { return /spotify/i.test(app.id + ' ' + app.name); });
    var rows = [
      ['Corevo TV', 'Inga annonser i Corevos egna menyer.'],
      ['YouTube', youtube ? 'Klient: ' + cleanName(youtube.name) + '. Reklamstatus är inte verifierad.' : 'Ingen YouTube-klient identifierad i appkatalogen.'],
      ['Spotify', spotify ? 'Appen finns. Reklamstatus för konto och innehåll är inte verifierad.' : 'Spotify är inte identifierad i appkatalogen.'],
      ['Nätfilter', 'Ingen filterstatus är ansluten till den här vyn.']
    ];
    var html = '<h3>Reklam och appstatus</h3><div class="m-scroll ad-status-scroll"><p class="m-text">' +
      (hasTizen ? 'Status från den lokala appkatalogen.' : 'Förhandsvisning · appkatalogen är ett exempel.') +
      '</p><dl class="ad-status-list">' + rows.map(function (row) {
        return '<div class="ad-status-item"><dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd></div>';
      }).join('') + '</dl><p class="m-text">En installerad klient eller ett nätfilter bevisar inte att en video- eller musikström är reklamfri.</p></div>' + menuItem('Tillbaka');
    openModal(html, {cls: 'menu', onBack: restore});
    modal.scrollTarget = modal.el.querySelector('.ad-status-scroll');
    bindItems([restore || closeModal]);
  }
  function openManageApps() {
    if (guestMode()) return;
    var currentApp = current(), selected = currentApp && currentApp.dataset.launch;
    var entries = userApps.map(function (app) {
      var pinned = pinnedApps().some(function (currentPin) { return currentPin.id === app.id; });
      return [cleanName(app.name) + (pinned ? ' · Fäst' : ''), function () { appMenu(app.id, app.name, true); }];
    });
    entries.unshift(['Hämta igen', openLibrary]);
    entries.push(['Tillbaka', function () { setPage('apps'); refocus(); closeModal(); }]);
    var index = userApps.findIndex(function (app) { return app.id === selected; });
    showMenu('Installerade appar', entries, {cls: 'menu', index: index < 0 ? 0 : index + 1,
      detail: 'Välj en app för att fästa, flytta eller låsa den.'});
  }
  function installedStoreId(catalog) {
    return typeof catalog.storeAppId === 'string' && (catalog.apps || []).some(function (app) {
      return app.appId === catalog.storeAppId && app.installed;
    }) ? catalog.storeAppId : null;
  }
  function launchSamsungApps(storeId) {
    pauseAmbientForLaunch();
    return vetro('/apps/launch', {appId: storeId});
  }
  function openSamsungApps() {
    if (guestMode()) return;
    var back = [['Tillbaka', closeModal]];
    showMenu('Samsung Appar', back, {cls: 'menu', detail: 'Försöker öppna Samsung Appar …'});
    var opened = modal;
    var storeId;
    vetro('/corevo/r4/apps').then(function (catalog) {
      if (opened !== modal) return;
      storeId = installedStoreId(catalog);
      if (!storeId) throw new Error('Samsung Appar saknas i inventeringen');
      return launchSamsungApps(storeId);
    }).catch(function (error) {
      if (opened !== modal) return;
      if (!hasTizen) throw error;
      return new Promise(function (resolve, reject) {
        tizen.application.getAppsInfo(function (apps) {
          if (opened !== modal) { resolve(); return; }
          var store = apps.find(function (app) { return app.id === (storeId || 'org.volt.apps'); });
          if (!store) { reject(error); return; }
          pauseAmbientForLaunch();
          try { tizen.application.launch(store.id, resolve, reject); } catch (launchError) { reject(launchError); }
        }, reject);
      });
    }).then(function () {
      if (opened === modal) closeModal();
    }).catch(function () {
      if (opened !== modal) return;
      showMenu('Samsung Appar', back, {cls: 'menu',
        detail: 'Genvägen fungerade inte. Öppna Appar i Samsung Smart Hub. För Host PC IP, öppna Inställningar i Appar och knappa in 12345.'});
    });
  }
  function openLibrary() {
    if (guestMode()) return;
    showMenu('Hämta igen', [['Tillbaka', openManageApps]], {cls: 'menu', detail: 'Läser TV:ns appkatalog …', onBack: openManageApps});
    var opened = modal;
    vetro('/corevo/r4/apps').then(function (catalog) {
      if (opened !== modal) return;
      var storeId = installedStoreId(catalog);
      var recovery = Array.isArray(catalog.recovery) ? catalog.recovery : [];
      var entries = recovery.filter(function (entry) { return !entry.installed; }).map(function (entry) {
        return [(entry.name || entry.id) + ' · ' + (entry.canRestore ? 'Se butik' : 'Ej verifierad'), function () {
          if (entry.canRestore && storeId) { closeModal(); openApp(storeId, 'Appbutik'); }
          else toast(entry.reason || 'Ingen verifierad återinstallationsväg för appen.');
        }];
      });
      if (storeId) entries.push(['Öppna TV:ns appbutik', function () {
        closeModal();
        launchSamsungApps(storeId).catch(function () { toast('TV:ns appbutik kunde inte öppnas.'); });
      }]);
      entries.push(['Tillbaka', openManageApps]);
      showMenu('Hämta igen', entries, {cls: 'menu', onBack: openManageApps,
        detail: 'Butiksutbud och återinstallation varierar med region.'});
    }).catch(function () {
      if (opened !== modal) return;
      showMenu('Hämta igen', [['Försök igen', openLibrary], ['Tillbaka', openManageApps]],
        {cls: 'menu', onBack: openManageApps, detail: 'TV:ns appkatalog kan inte läsas just nu.'});
    });
  }
  function settingValue(value) {
    return value === true ? 'På' : value === false ? 'Av' : value == null ? 'Okänt' :
      typeof value === 'object' ? [value.type, value.interface, value.state].filter(Boolean).join(' · ') || 'Okänt' : String(value);
  }
  var TV_SETTING_LABELS = {
    backlight: 'Panelbelysning', brightness: 'Ljusstyrka', contrast: 'Kontrast', sharpness: 'Skärpa', color: 'Färg',
    tint: 'Ton', pictureMode: 'Bildläge', localDimming: 'Lokal dimning', colorTone: 'Färgton', hdr: 'HDR-status',
    soundMode: 'Ljudläge', balance: 'Balans', earc: 'eARC', hdmiBlackLevel: 'HDMI-svartnivå'
  };
  var legacySettingsPending, legacySettingsAt = 0, legacySettingsData;
  function readLegacySettings(category) {
      var request;
      if (!hasTizen && !CONFIG.previewRuntime) return Promise.reject(new Error('offline'));
      if (!legacySettingsPending && (!legacySettingsData || Date.now() - legacySettingsAt > 10000)) {
        legacySettingsPending = vetro('/tv-settings').then(function (data) {
          legacySettingsData = data;
          legacySettingsAt = Date.now();
          return data;
        }).then(function (data) {
          legacySettingsPending = null; return data;
        }, function (err) { legacySettingsPending = null; throw err; });
      }
      request = (legacySettingsPending || Promise.resolve(legacySettingsData)).then(function (data) {
        if (category === 'connections') {
          var network = data.network || {}, active = network.active;
          var ipv4 = active && active.ipv4;
          var address = [ipv4 && ipv4.Address, ipv4 && ipv4.address, ipv4].find(function (candidate) {
            return typeof candidate === 'string' && candidate.trim();
          }) || null;
          return {status: 'read', context: {label: 'Anslutningsstatus · Vetro'}, items: [
            {id: 'network-interface', name: 'Aktivt nätverksgränssnitt', value: active && active.interface},
            {id: 'network-type', name: 'Anslutningstyp', value: active && active.type},
            {id: 'network-ip', name: 'IPv4', value: address},
            {id: 'network-signal', name: 'Signalstyrka', value: active && active.signal}
          ]};
        }
        var groups = category === 'picture' ? ['picture', 'advanced'] : category === 'sound' ? ['audio'] : [];
        return {status: 'read', context: {label: 'TV:ns återlästa värden · ändring via systeminställningar'},
          items: (data.items || []).filter(function (item) { return groups.indexOf(item.group) !== -1; }).map(function (item) {
            return {id: item.id, name: TV_SETTING_LABELS[item.id] || item.label, value: item.value, canRead: item.probe === 'confirmed',
              canWrite: false, reason: item.error ? 'Värdet är otillgängligt' : 'Avläst från TV:n'};
          })};
      });
    return request;
  }
  function settingsRequest(category) {
    if (!hasTizen && !CONFIG.previewRuntime) return Promise.reject(new Error('offline'));
    return vetro('/corevo/r3/settings?category=' + category).then(function (data) {
      data.adapter = 'r3';
      return data;
    }).catch(function (error) {
      if (error.httpStatus !== 404) throw error;
      return legacyRuntime ? readLegacySettings(category) : vetro('/corevo/api/settings?category=' + category);
    }).then(function (result) { systemCache[category] = result; return result; });
  }
  function validR3Revision(revision) {
    return typeof revision === 'string' && /^[a-f0-9]{32}$/i.test(revision);
  }
  function canEditR3(item, id, data) {
    return data.status === 'fresh' && item.canRead === true && item.canWrite === true &&
      ['backlight', 'contrast', 'color', 'sharpness'].indexOf(id) !== -1 &&
      data.context && validR3Revision(data.context.revision) && validR3Revision(item.revision) &&
      item.min === 0 && item.max === (id === 'sharpness' ? 20 : 50) && item.step === 1 &&
      Number.isInteger(item.value) && item.value >= item.min && item.value <= item.max;
  }
  function displaySetting(item, category, data, refresh) {
    var id = item.id || item.settingId;
    var reasons = {'read-only': 'Avläst från TV:n', 'context-safe-writer-unavailable': 'Ändras i TV:ns systeminställningar',
      'native-operation-unverified': 'Åtgärden är inte verifierad', 'device-read': 'Avläst från TV:n'};
    var reason = reasons[item.reason || item.verification] || item.reason || item.verification || '';
    var rawMode = ['pictureMode', 'soundMode', 'colorTone'].indexOf(id) !== -1 && typeof item.value === 'number';
    var entry = control(id, item.name || item.label || id, null, rawMode ? 'Läs i Samsung' : settingValue(item.value), reason);
    if (data.adapter === 'r3') {
      if (canEditR3(item, id, data)) entry.action = function () { editSetting(item, category, data, refresh); };
      return entry;
    }
    var hasEditor = typeof item.value === 'boolean' || (item.values || item.enum || []).length ||
      (typeof item.value === 'number' && Number.isFinite(item.min) && Number.isFinite(item.max) && item.min < item.max);
    if (data.status === 'fresh' && item.canWrite && !rawMode && hasEditor && item.value != null &&
      data.context && data.context.revision) {
      entry.action = function () { editSetting(item, category, data, refresh); };
    }
    return entry;
  }
  function settingEditor(item, data, paint) {
    var value = item.value, desired = value, pending = false;
    var id = item.id || item.settingId;
    var r3 = data.adapter === 'r3';
    var revision = item.revision, contextRevision = data.context.revision;
    var min = item.min, max = item.max;
    var choices = (r3 ? [] : (item.values || item.enum || [])).map(function (choice) {
      return typeof choice === 'object' ? choice.value : choice;
    });
    var discrete = typeof value === 'boolean' || choices.length > 0;
    function change(direction) {
      if (pending) return;
      if (typeof value === 'boolean') desired = !desired;
      else if (choices.length) desired = choices[(choices.indexOf(desired) + direction + choices.length) % choices.length];
      else if (r3) desired = Math.min(max, Math.max(min, desired + direction));
      else desired = Math.min(item.max, Math.max(item.min, desired + (Number(item.step) || 1) * direction));
      paint(desired, '', false);
    }
    function save() {
      if (pending) return Promise.resolve(null);
      if (desired === value) return Promise.resolve({value: value, changed: false});
      if (r3 && (!Number.isInteger(desired) || desired < min || desired > max)) {
        return Promise.reject(new Error('readback'));
      }
      pending = true;
      paint(desired, 'Sparar …', true);
      var operation = r3 ?
        vetro('/corevo/r3/settings', {id: id, value: desired, revision: revision}) :
        stateCommand('setting', {settingId: id, value: desired, expected: value,
          contextRevision: data.context.revision, settingRevision: item.revision});
      return operation.then(function (result) {
        if (!result || result.status !== 'verified' || result.value !== desired) {
          throw new Error(result && result.status !== 'verified' && result.status || 'readback');
        }
        if (r3) {
          if (result.previous !== value || !validR3Revision(result.revision)) throw new Error('readback');
          if (!result.context || result.context.revision !== contextRevision) throw new Error('context');
        } else if (result.context && result.context.revision !== data.context.revision) throw new Error('context');
        item.value = result.value;
        if (typeof result.revision === 'string') item.revision = result.revision;
        return Object.assign({}, result, {before: value});
      }).then(function (result) {
        pending = false;
        return result;
      }, function (error) {
        pending = false;
        throw error;
      });
    }
    return {change: change, save: save, discrete: discrete, pending: function () { return pending; }};
  }
  function settingProblem(error) {
    var result = error.result || {}, code = String(result.status || result.code || error.message);
    if (/conflict|stale|context|409/i.test(code)) return 'TV-läget har ändrats. Läs om värdet.';
    if (/unknown|timeout|abort|readback/i.test(code)) return 'Ändringen kunde inte bekräftas. Läs om värdet.';
    return 'Ändringen misslyckades. Läs om värdet.';
  }
  function changeComparison() {
    return '<dl class="setting-comparison"><div><dt>Senast avläst</dt><dd data-setting-before></dd></div>' +
      '<div><dt>Förslag</dt><dd data-setting-draft></dd></div></dl>';
  }
  function paintComparison(panel, before, value, message, state) {
    panel.dataset.state = state;
    panel.querySelector('[data-setting-before]').textContent = settingValue(before);
    panel.querySelector('[data-setting-draft]').textContent = settingValue(value);
    panel.querySelector('[role="status"]').textContent = message;
  }
  function savedSetting(name, result) {
    return result.changed === false ? name + ': ingen ändring.' :
      name + ': ' + settingValue(result.before) + ' → ' + settingValue(result.value) + ' · Sparat och återläst.';
  }
  function editSetting(item, category, data, refresh) {
    var name = item.name || item.label || item.id, before = item.value, draft = before, failed = false;
    openModal('<h3>' + esc(name) + '</h3><p class="m-text setting-context">Inställningar / ' +
      esc(CATEGORIES.find(function (cat) { return cat[0] === category; })[1]) + '</p>' +
      '<div class="setting-preview">' + changeComparison() + '<p id="settingValue" class="setting-status" role="status"></p></div>' +
      '<p class="m-text setting-context">' + esc(data.context.label || data.context.source || 'TV:ns aktuella profil') + '</p>' +
      '<div class="setting-actions">' + menuItem('Minska / Föregående') + menuItem('Öka / Nästa') +
      menuItem('Spara') + menuItem('Tillbaka') + '</div>', {cls: 'menu setting-editor', onBack: refresh, index: 2});
    var sheet = modal, panel = sheet.el.querySelector('.setting-preview');
    function paint(value, message) {
      if (modal !== sheet) return;
      draft = value;
      paintComparison(panel, before, draft, message || (draft === before ? 'Ingen ändring ännu' : 'Utkast · OK sparar'),
        message ? 'saving' : 'draft');
    }
    var editor = settingEditor(item, data, paint);
    var actions = [function () { editor.change(-1); }, function () { editor.change(1); }, save, refresh];
    function save() {
      if (failed || editor.pending()) return;
      editor.save().then(function (result) { if (modal === sheet) refresh(savedSetting(name, result)); })
        .catch(function (error) {
          if (modal !== sheet) return;
          failed = true;
          paintComparison(panel, before, draft, settingProblem(error), 'error');
          var items = modalItems();
          items[0].setAttribute('aria-disabled', 'true');
          items[1].setAttribute('aria-disabled', 'true');
          items[2].textContent = 'Läs om värdet';
          bindItems([null, null, refresh, refresh]);
          modal.index = 2;
          modalFocus();
        });
    }
    paint(before);
    bindItems(actions);
    sheet.onKey = function (code) {
      if (!failed && (code === 37 || code === 39)) {
        editor.change(code === 37 ? -1 : 1);
        return true;
      }
      return false;
    };
  }
  var signageRecord = null, signagePending = null, signageTimer, signageLastRead = 0;
  var signageStatus = '', signageKey = '';
  var signageWeekday = new Intl.DateTimeFormat('en-US', {timeZone: LOCAL_TIME_ZONE, weekday: 'short'});
  var SIGNAGE_LABELS = {clock: 'Klocka',
    weather: 'Väder', image: 'Bild', inventory: 'Lager', calendar: 'Kalender', alerts: 'Aviseringar'};
  function stopSignage() {
    clearTimeout(signageTimer);
    signageKey = '';
    $('signageZones').textContent = '';
    $('signageZones').hidden = true;
  }
  function signageWindow(time, start, end) {
    return start === undefined || (start < end ? time >= start && time < end : time >= start || time < end);
  }
  function scheduledScene(layout, local, minute, now) {
    var week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var today = week.indexOf(signageWeekday.format(now));
    var eligible = (layout.playlist || []).filter(function (item) {
      var day = today, date = local.date;
      if (item.startMinute > item.endMinute && minute < item.endMinute) {
        day = (today + 6) % 7;
        date = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
      }
      return Array.isArray(item.days) && item.days.indexOf(day) !== -1 && (!item.startDate || item.startDate <= date) &&
        (!item.endDate || item.endDate >= date) && signageWindow(minute, item.startMinute, item.endMinute);
    });
    if (!eligible.length) return null;
    var duration = eligible.reduce(function (sec, item) { return sec + item.durationSec; }, 0);
    if (!duration) return null;
    var position = Math.floor(now / 1000) % duration;
    for (var index = 0; index < eligible.length; index++) {
      if (position < eligible[index].durationSec) return Object.assign({position: position}, eligible[index]);
      position -= eligible[index].durationSec;
    }
    return null;
  }
  function signageHtml(zone) {
    if (zone.widget === 'clock') return '<b>' + esc($('time').textContent) + '</b><span>' + esc($('date').textContent) + '</span>';
    if (zone.widget === 'weather' && !$('weather').hidden && $('wxTemp').textContent !== '–') {
      return '<b>' + esc($('wxTemp').textContent) + '</b><span>' + esc($('wxCity').textContent + ' · ' + $('wxRange').textContent) + '</span>';
    }
    if (zone.widget === 'image' && BACKGROUNDS.some(function (bg) { return bg[0] === zone.sourceId; })) {
      return '<img alt="" src="' + esc(artUrl(zone.sourceId)) + '">';
    }
    return '<span>Ingen verifierad källa tillgänglig.</span>';
  }
  function paintSignage() {
    if (!signageRecord || !signageRecord.layout || document.hidden || privateView() ||
      state.page !== 'home' || ambientOn || radioActive || wallpaperDraft || launchPending) { if (signageKey) stopSignage(); return; }
    clearTimeout(signageTimer);
    var layout = signageRecord.layout, now = Date.now(), local = homeLocal(now);
    var minute = local.hour * 60 + local.minute;
    var automatic = !sceneSelection && scheduledScene(layout, local, minute, now);
    var active = sceneSelection ? sceneSelection.id : automatic && automatic.sceneId;
    if (!sceneSelection) document.documentElement.dataset.layout = active === 'corevo' ? 'business' : active === 'music' ? 'gallery' : uiSettings.layoutId;
    var pane = $('signageZones');
    var zones = active === 'corevo' ? layout.zones.filter(function (zone) {
      return signageWindow(minute, zone.visibleFrom, zone.visibleUntil);
    }).sort(function (a, b) { return b.priority - a.priority; }) : [];
    var html = zones.map(function (zone) {
      return '<article class="signage-zone"><h2>' + esc(SIGNAGE_LABELS[zone.widget] || 'Zon') + '</h2>' +
        signageHtml(zone) + '</article>';
    }).join('');
    if (html !== signageKey) { signageKey = html; pane.innerHTML = html; }
    pane.hidden = !zones.length;
    if (automatic && Array.isArray(layout.playlist) && layout.playlist.length > 1) {
      var duration = layout.playlist.reduce(function (total, item) { return total + item.durationSec; }, 0);
      if (duration) {
        var nextBoundary = automatic.durationSec - automatic.position;
        var delay = nextBoundary * 1000 - now % 1000 + 20;
        signageTimer = setTimeout(paintSignage, Math.max(50, Math.min(delay, 60000 - now % 60000 + 30)));
      }
    }
  }
  function readSignage(force) {
    if (privateView() || state.page !== 'home' || document.hidden || ambientOn || (!hasTizen && !CONFIG.previewRuntime)) return Promise.resolve(null);
    if (signagePending) return signagePending;
    if (!force && Date.now() - signageLastRead < 10 * 60000) return Promise.resolve(signageRecord);
    signageLastRead = Date.now();
    signagePending = vetro('/corevo/r4/signage').then(function (record) {
      if (record.layout && (!Array.isArray(record.layout.zones) || record.layout.zones.length > 3)) throw new Error('invalid signage');
      signageRecord = record;
      signageStatus = record.layout ? 'Publicerad layout' : 'Ingen publicerad signage-layout';
      paintSignage();
      return record;
    }).catch(function () {
      signageStatus = signageRecord ? 'Frånkopplad · sparad layout' : 'Signage-tjänsten kan inte nås.';
      return signageRecord;
    }).then(function (record) { signagePending = null; return record; });
    return signagePending;
  }
  function openSignage() {
    if (guestMode()) return;
    showMenu('Signage', [['Tillbaka', function () { openSettings('scenes'); }]], {cls: 'menu', detail: 'Läser publicerad layout …'});
    var sheet = modal;
    readSignage(true).then(function (record) {
      if (sheet !== modal) return;
      var count = record && record.layout ? record.layout.zones.length : 0;
      var entries = count ? [['Visa Corevo-scenen', function () { selectScene('corevo'); }]] : [];
      entries.push(['Tillbaka', function () { openSettings('scenes'); }]);
      showMenu('Signage', entries, {cls: 'menu', onBack: function () { openSettings('scenes'); }, detail: signageStatus +
        (count ? ' · ' + count + ' zoner' : '')});
    });
  }
  var settingsPosition = {category: 'common', id: null};
  function openSettings(selected, selectedId, onBack, feedback) {
    if (guestMode()) return openScenes();
    if (!selected) { selected = settingsPosition.category; selectedId = settingsPosition.id; }
    var active = CATEGORIES.findIndex(function (cat) { return cat[0] === selected; });
    if (active < 0) active = 0;
    openModal('<h3>Inställningar</h3><div class="system-top">' + menuItem('Snabbinställningar') +
      '</div><div class="system-shell"><div id="systemCategories"></div>' +
      '<div><p id="systemStatus" class="m-text"></p><p id="systemFeedback" class="setting-status" role="status"></p>' +
      '<div id="systemControls" class="m-scroll"></div></div></div>',
      {cls: 'system-settings', onBack: onBack});
    var sheet = modal, request = 0;
    var categories = $('systemCategories');
    sheet.el.querySelector('.system-top .m-item').dataset.anchor = 'quick-settings';
    categories.innerHTML = menuItem('Sök inställningar') + CATEGORIES.map(function (cat) { return menuItem(cat[1]); }).join('');
    categories.firstElementChild.dataset.anchor = 'settings-search';
    CATEGORIES.forEach(function (category, index) { categories.children[index + 1].dataset.anchor = 'category/' + category[0]; });
    $('systemFeedback').textContent = feedback || '';
    var categoryCount = CATEGORIES.length + 2;
    function paint(data, anchor) {
      if (modal !== sheet) return;
      var category = CATEGORIES[active][0];
      var details = $('systemControls');
      var selectedAnchor = anchor;
      var local = settingsEntries(category, function () {
        if (modal === sheet) showCategory(active, selectedAnchor);
        else openSettings(category, selectedAnchor, onBack);
      });
      var discovered = (data && Array.isArray(data.items) ? data.items : []).map(function (item) {
        return displaySetting(item, category, data, function (message) {
          openSettings(category, item.id || item.settingId, onBack, message);
        });
      });
      var entries = discovered.concat(local).filter(function (entry, index, all) {
        return all.findIndex(function (item) { return item.id === entry.id; }) === index;
      });
      $('systemStatus').textContent = data && data.context && data.context.label ? data.context.label :
        ['common', 'appearance', 'apps', 'system'].indexOf(category) === -1 ? 'Värden från TV:n visas när de är tillgängliga.' : '';
      details.innerHTML = entries.map(function (entry) {
        return '<div class="m-item m-row system-item" data-anchor="' + esc(entry.id) + '"><div><b>' + esc(entry.name) + '</b>' +
          (entry.reason ? '<small>' + esc(entry.reason) + '</small>' : '') + '</div>' +
          (entry.value ? '<span class="system-value">' + esc(entry.value) + '</span>' : '') + '</div>';
      }).join('');
      bindItems([function () { openQuickSettings(function () { openSettings(category, 'quick-settings', onBack); }); },
        function () { openSettingsSearch('', null, function () { openSettings(category, 'settings-search', onBack); }); }
      ].concat(CATEGORIES.map(function (_cat, i) { return function () {
        showCategory(i); modal.index = categoryCount; modalFocus();
      }; }), entries.map(function (entry) { return function () {
        selectedAnchor = entry.id;
        settingsPosition.id = entry.id;
        if (entry.action) return entry.action();
        toast(entry.reason || 'Värdet är skrivskyddat.');
      }; })));
      Array.prototype.forEach.call(categories.children, function (node, i) { node.classList.toggle('chosen', i === active + 1); });
      if (anchor) {
        var found = modalItems().findIndex(function (node) { return node.dataset.anchor === anchor; });
        if (found !== -1) modal.index = found;
      }
      modalFocus();
    }
    function showCategory(index, anchor) {
      if (active !== index) $('systemFeedback').textContent = '';
      active = index;
      var category = CATEGORIES[index][0], serial = ++request;
      settingsPosition = {category: category, id: anchor || null};
      var cached = systemCache[category];
      paint(cached && Object.assign({}, cached, {status: 'stale'}), anchor);
      if (['picture', 'sound', 'connections', 'sources', 'system'].indexOf(category) === -1) return;
      var initialItem = modalItems()[modal.index];
      settingsRequest(category).then(function (data) {
        if (modal !== sheet || serial !== request) return;
        var focused = modalItems()[modal.index];
        paint(data, (focused === initialItem && anchor) || (focused && focused.dataset.anchor));
      }).catch(function () {
        if (modal === sheet && serial === request) $('systemStatus').textContent = 'TV:ns inställningar är tillfälligt otillgängliga.';
      });
    }
    modal.index = active + 2;
    modal.navigate = function (code, index, length) {
      if (code === 39 && index < categoryCount) {
        if (index >= 2) showCategory(index - 2);
        return categoryCount;
      }
      if (code === 37 && index >= categoryCount) return active + 2;
      if (code === 38) return Math.max(index < categoryCount ? 0 : categoryCount, index - 1);
      if (code === 40) return Math.min(index < categoryCount ? categoryCount - 1 : length - 1, index + 1);
      return index;
    };
    showCategory(active, selectedId);
  }
  function openSettingsSearch(query, anchor, back) {
    openModal('<h3>Sök inställningar</h3><input id="settingsSearch" class="search-field" type="text" maxlength="64" ' +
      'placeholder="Sök till exempel ljud eller Bluetooth" aria-label="Sök inställningar"><p id="settingsMatchCount" class="search-count" role="status"></p><div id="settingsMatches" class="m-scroll"></div>',
      {cls: 'news', onBack: back});
    var input = $('settingsSearch'), sheet = modal;
    input.value = query || '';
    modal.input = input;
    var catalog = {picture: ['backlight', 'brightness', 'contrast', 'color', 'sharpness', 'pictureMode', 'hdr', 'localDimming'],
      sound: ['soundMode', 'balance', 'earc'], connections: ['networkStatus']};
    function paint() {
      var focused = modalItems()[modal.index];
      var selected = focused && focused.dataset.anchor || anchor;
      var typing = document.activeElement === input;
      var term = input.value.trim().toLocaleLowerCase('sv-SE');
      var entries = CATEGORIES.reduce(function (results, category) {
        var local = settingsEntries(category[0], function () { openSettings(category[0]); });
        var data = systemCache[category[0]];
        if (!data && catalog[category[0]]) local = local.concat(catalog[category[0]].map(function (id) {
          return control(id, TV_SETTING_LABELS[id] || id);
        }));
        if (data && Array.isArray(data.items)) local = local.concat(data.items.map(function (item) {
          return displaySetting(item, category[0], Object.assign({}, data, {status: 'stale'}), function () { openSettings(category[0]); });
        }));
        return results.concat(local.filter(function (entry) {
          return (category[1] + ' ' + entry.name + ' ' + (entry.reason || '')).toLocaleLowerCase('sv-SE').indexOf(term) !== -1;
        }).map(function (entry) {
          var id = category[0] + '/' + entry.id;
          return [category[1] + ' · ' + entry.name, function () {
            var term = input.value;
            openSettings(category[0], entry.id, function () { openSettingsSearch(term, id, back); });
          }, id];
        }));
      }, []);
      $('settingsMatchCount').textContent = entries.length + ' träffar · alla visas';
      $('settingsMatches').innerHTML = menuItem('Redigera sökning') +
        entries.map(function (entry) { return menuItem(entry[0]); }).join('') +
        (entries.length ? '' : '<p class="m-text">Inga träffar</p>') + menuItem('Tillbaka');
      bindItems([function () { input.focus(); }].concat(entries.map(function (entry) { return entry[1]; }), back));
      modalItems().slice(1, -1).forEach(function (item, index) { item.dataset.anchor = entries[index][2]; });
      modal.index = Math.max(0, modalItems().findIndex(function (item) { return item.dataset.anchor && item.dataset.anchor === selected; }));
      if (!typing) modalFocus();
    }
    input.addEventListener('input', paint);
    paint();
    if (!anchor) input.focus();
    settingsRequest('all').then(function (data) {
      if (modal !== sheet || !Array.isArray(data.items)) return;
      CATEGORIES.forEach(function (category) {
        var own = data.items.filter(function (item) { return item.category === category[0]; });
        if (own.length && !systemCache[category[0]]) systemCache[category[0]] = Object.assign({}, data, {items: own, status: 'stale'});
      });
      paint();
    }).catch(function () {});
  }
  function homePressed() {
    if (quickOpen) return openFullHome();
    if (modal && !radioActive) return;
    openQuickHome();
  }
  function openFullHome() {
    closeModal();
    setPage('home');
    refocus();
  }
  function openQuickHome(anchor, onBack) {
    var sheet, active = anchor;
    var back = onBack || (radioActive ? openRadio : null);
    function reopen() { openQuickHome(active, onBack); }
    var entries = [control('back', radioActive && !onBack ? 'Fortsätt lyssna' : 'Tillbaka', function () {
      closeModal();
      if (back) back();
    })];
    entries[0].icon = radioActive ? 'radio' : 'tv';
    entries = entries.concat(selectedQuickControls(function () { if (modal === sheet) reopen(); }, reopen));
    entries.push(Object.assign(control('all', 'Alla kontroller', function () { openAllControls(reopen); }), {icon: 'settings'}),
      Object.assign(control('home', 'Hem och appar', openFullHome), {icon: 'home'}));
    var tiles = entries.map(function (entry) {
      return '<button type="button" class="m-item quick-card" data-control="' + esc(entry.id) + '" aria-label="' + esc(entry.name + (entry.value ? ', ' + entry.value : '')) + '">' +
        '<span class="quick-art">' + icon(entry.icon) + '</span><span class="quick-name">' + esc(entry.name) + '</span>' +
        (entry.value ? '<span class="quick-card-value">' + esc(entry.value) + '</span>' : '') + '</button>';
    }).join('');
    openModal('<div class="quick-heading"><div><h3>Snabbkontroller</h3><p>Snabba val för ljud, bild och appar</p></div>' +
      '<span class="quick-help">← → Välj · OK Öppna · Tillbaka Stäng <b data-focus-position aria-hidden="true"></b></span></div>' +
      '<div class="m-scroll quick-strip">' + tiles + '</div>',
      {cls: 'quick-home', index: Math.max(0, entries.findIndex(function (entry) { return entry.id === anchor; })),
        onBack: back, dispose: function () { quickOpen = false; clearTimeout(quickTimer); }});
    sheet = modal;
    bindItems(entries.map(function (entry) { return function () {
      active = entry.id;
      return entry.action();
    }; }));
    quickOpen = true;
    armQuickTimer();
    modal.navigate = function (code, index, length) {
      armQuickTimer();
      return Math.max(0, Math.min(length - 1, index + (code === 39 ? 1 : code === 37 ? -1 : 0)));
    };
  }
  /* One native Home card and one owned stop dialog share the same API state. */
  if (window.CorevoTransit) window.CorevoTransit.configure(CONFIG.transit);
  if (window.CorevoBusGPS) window.CorevoBusGPS.configure(customArea() && CONFIG.transit ? CONFIG.transit.gps : null);
  var liveReady = false, transitDialog = false;
  var selectedStop = window.CorevoTransit && window.CorevoTransit.stop(store('gh.corevo.transit.stop')).id;
  var transit = window.CorevoTransit && window.CorevoTransit.create({
    fetch:function (url,options) { return fetch(url,options); },stopId:selectedStop,change:paintTransit
  });
  var busGPS = window.CorevoBusGPS && window.CorevoBusGPS.create({
    fetch:function (url,options) { return fetch(url,options); },change:function () { paintGPS(); syncKvarteret(); }
  });
  function liveVisible() { return homePageActive && !!state && !document.hidden && homeHasFocus && !ambientOn && !privateView(); }
  function syncLiveSources() {
    var visible = liveReady && liveVisible();
    if (transit) transit.setActive(!!(visible && (transitDialog || state.page === 'home' && !state.mapExpanded && !modal)));
    if (busGPS) busGPS.setActive(!!(visible && areaEnabled() && customArea() && state.page === 'home' && (!modal || transitDialog) && kvarteretVisible));
  }
  function sceneWeather() {
    var location = place(), cached = wxCache;
    if (!cached || !location || cached.city !== location.city || Date.now() - cached.at > 3600000 || !cached.current) return 'clear';
    var kind = wxKind(cached.current.weather_code, cached.current.is_day);
    return kind === 'snow' ? 'snow' : kind === 'rain' || kind === 'storm' ? 'rain' : 'clear';
  }
  function gpsText() {
    if (!busGPS) return 'GPS är inte tillgänglig';
    var info = busGPS.state();
    if (info.status === 'unconfigured') return customArea() ? 'GPS inte konfigurerad' : 'Exempelområde · ingen GPS-koppling';
    if (!info.active) return 'GPS pausad' + (info.fetchedAt ? ' · hämtad ' + timeFormat.format(info.fetchedAt) : '');
    if (info.status === 'loading') return 'Hämtar bussens GPS …';
    if (info.status === 'error' || info.status === 'stale') return 'GPS ej aktuell · position dold';
    return 'GPS hämtad ' + timeFormat.format(info.fetchedAt) + (info.vehicles.length ? ' · ' + info.vehicles.length + ' fordon' : ' · inget fordon i utsnittet');
  }
  function paintGPS() {
    var label = $('busGpsStatus');
    if (label) label.textContent = gpsText();
    var detail = $('transitGPS');
    if (detail) detail.textContent = gpsText() + '. GPS-källan anger ingen egen mättid. Positioner flyttas inte mellan svaren.';
  }
  function departureTime(row) {
    if (row.cancelled) return 'Inställd';
    if (row.timeOmitted) return 'Tid saknas';
    var minutes = Math.ceil((row.expectedAt - Date.now()) / 60000);
    return minutes <= 0 ? 'Nu' : minutes <= 60 ? minutes + ' min' : timeFormat.format(row.expectedAt);
  }
  function departureRows(info,limit) {
    var rows = info.departures.slice(), used = Object.create(null);
    if (limit === 2) rows = rows.filter(function (row) {
      if (used[row.platform]) return false; used[row.platform] = true; return true;
    });
    return rows.slice(0,limit).map(function (row) {
      return '<div class="transit-row' + (row.cancelled ? ' cancelled' : '') + '"><b class="transit-line">' + esc(row.line) +
        '</b><span class="transit-destination">' + esc(row.destination) + '<small>Läge ' + esc(row.platform) + ' · ' +
        (row.timeOmitted ? 'Tid ej angiven' : row.realtime ? 'Prognos' : 'Tidtabell') + '</small></span><strong>' + esc(departureTime(row)) + '</strong></div>';
    }).join('');
  }
  function transitStatus(info) {
    if (info.status === 'unconfigured') return 'Välj dina egna hållplatser i installationsguiden';
    if (info.status === 'loading') return 'Hämtar avgångar …';
    if (info.status === 'error') return 'Avgångskällan kunde inte nås';
    if (info.status === 'stale') return 'Senast hämtat · tiderna kunde inte uppdateras';
    if (info.status === 'empty' || !info.departures.length) return 'Inga kommande avgångar i källan';
    return 'Östgötatrafiken · hämtat ' + timeFormat.format(info.fetchedAt);
  }
  function paintTransit() {
    if (!transit || !state) return;
    var info = transit.state(), board = $('homeDeparturesBoard');
    if (!privateView() && state.page === 'home' && !document.hidden && !ambientOn) {
      var html = '<div class="transit-heading">' + esc(info.status === 'unconfigured' ? 'Trafik är ett valfritt tillägg' : info.stop.name) + '</div>' + departureRows(info,2) +
        '<p class="transit-status" role="status">' + esc(transitStatus(info)) + '</p>';
      if (board.innerHTML !== html) board.innerHTML = html;
    }
    var rows = $('transitRows'), status = $('transitStatus');
    if (rows) rows.innerHTML = departureRows(info,6);
    if (status) status.textContent = transitStatus(info);
    paintGPS();
  }
  function openTransit(id) {
    if (guestMode() || privateView() || !transit) return;
    if (transit.state().status === 'unconfigured') return openSetupStep('Avgångar och GPS', 'Trafik är valfri. Välj operatör och egna hållplats-ID:n i installationsguiden. GPS visas bara med en egen karta och korrekt koordinatregistrering. Inga trafikdata hämtas innan du har gjort dessa val.');
    if (id) { selectedStop = window.CorevoTransit.stop(id).id; store('gh.corevo.transit.stop',selectedStop); }
    var chosen = window.CorevoTransit.stop(selectedStop), choices = window.CorevoTransit.stops;
    openModal('<h3>' + esc(chosen.name) + '</h3><div class="live-tabs">' + choices.map(function (entry) {
      return menuItem((entry.id === chosen.id ? 'Vald · ' : '') + entry.name);
    }).join('') + '</div><p class="m-text" id="transitStatus" role="status"></p><div id="transitRows"></div>' +
      '<p class="m-text" id="transitGPS"></p>' + menuItem('Uppdatera') + menuItem('Tillbaka'),
      {cls:'live-sheet',dispose:function () { transitDialog = false; }});
    transitDialog = true; liveReady = true;
    // The new owning dialog must exist before a stop selection starts its request.
    transit.select(selectedStop);
    bindItems(choices.map(function (entry) { return function () { openTransit(entry.id); }; }).concat([
      function () { transit.read(true); if (busGPS) busGPS.read(); }, closeModal
    ]));
    syncLiveSources(); paintTransit();
  }
  function openAreaSources() {
    showMenu('Kartkälla och GPS', [['Tillbaka', openKvarteret]], {cls:'menu',detail:
      customArea() ? 'Din lokala kartkälla och dess attribution finns i map-source. GPS kräver en separat vald källa och matchande registrering; positioner flyttas inte mellan svaren.' : 'Det här är ett fiktivt exempel, ritat för Corevo Home. Ingen verklig plats, adress eller satellitbild ingår. Du kan välja bort området helt eller ersätta det med en egen lokalt konfigurerad karta.'});
  }
  var boardLoad = Object.create(null);
  function openPublicBoard(kind) {
    if (kind === 'bus') return openTransit();
    var names = {east:'SVT Öst', national:'SVT Inrikes'};
    var feed = store('gh.corevo.news') || 'east';
    if (!Object.prototype.hasOwnProperty.call(names, feed)) feed = 'east';
    var entries = ['east', 'national'].map(function (id) { return [names[id], function () {
        feed = id; store('gh.corevo.news', id); draw();
      }]; });
    openModal('<h3>Nyheter</h3>' +
      '<div class="live-tabs">' + entries.map(function (e) { return menuItem(e[0]); }).join('') + menuItem('Tillbaka') +
      '</div><div id="publicBoard" class="live-detail"></div>', {cls:'live-sheet'});
    var sheet = modal;
    var generation = 0, refreshTimer = null, rotateTimer = null, controller = null;
    function clearWork() {
      clearTimeout(refreshTimer);
      clearTimeout(rotateTimer);
      if (controller) { controller.abort(); controller = null; }
    }
    sheet.dispose = function () { generation++; clearWork(); };
    function display(data) {
      var board = $('publicBoard');
      board.innerHTML = '<p class="m-text">' + esc(data.source || names[feed]) + '</p>';
      var rows = data.items || [];
      if (!rows.length) {
        board.appendChild(document.createTextNode('Inga rubriker just nu.'));
        return;
      }
      var heading = document.createElement('div');
      heading.className = 'public-row public-spotlight';
      board.appendChild(heading);
      var pos = 0;
      function rotate() {
        if (modal !== sheet) return;
        if (!document.hidden) heading.textContent = rows[pos++ % rows.length].title;
        rotateTimer = setTimeout(rotate, 10000);
      }
      rotate();
      board.insertAdjacentHTML('beforeend', rows.map(function (r) {
        return '<div class="public-row"><strong>' + esc(r.title) +
          '</strong><span>' + esc(r.time || '') + '</span></div>';
      }).join(''));
    }
    function draw() {
      if (modal !== sheet) return;
      clearWork();
      var version = ++generation, id = feed;
      var base = virtualRoom ? '/public-board/' : CONFIG.publicBoardUrl;
      $('publicBoard').textContent = base ? 'Hämtar …' : 'Datakällan är ännu inte ansluten på TV:n.';
      if (!base) return;
      refreshTimer = setTimeout(draw, 130000);
      var cache = boardLoad[id];
      if (cache && Date.now() - cache.at < 120000) return display(cache.data);
      controller = new AbortController();
      fetch(base + id, {signal: controller.signal}).then(function (r) { if (!r.ok) throw Error('board'); return r.json(); }).then(function (data) {
        if (modal !== sheet || version !== generation) return;
        boardLoad[id] = {at: Date.now(), data: data};
        display(data);
      }).catch(function () {
        if (modal === sheet && version === generation) $('publicBoard').textContent = 'Källan kan inte nås just nu.';
      });
    }
    sheet.navigate = function (code, index, length) {
      if (code === 38 || code === 40) { $('publicBoard').scrollTop += code === 38 ? -160 : 160; return index; }
      return Math.max(0, Math.min(length - 1, index + (code === 39 ? 1 : -1)));
    };
    bindItems(entries.map(function (e) { return e[1]; }).concat([closeModal]));
    draw();
  }
  function armQuickTimer() {
    clearTimeout(quickTimer);
    quickTimer = setTimeout(function () { if (quickOpen) closeModal(); }, 10000);
  }
  function openMediaControls(onBack) {
    var back = onBack || openQuickHome;
    var entries = [['Spela', 'XF86AudioPlay'], ['Pausa', 'XF86AudioPause'],
      ['Föregående', 'XF86AudioPrev'], ['Nästa', 'XF86AudioNext']];
    showMenu('Media', entries.map(function (entry) {
      return [entry[0], function () {
        if (radioActive && entry[1] === 'XF86AudioPause') return stopRadio();
        if (!hasTizen && !CONFIG.previewRuntime) return toast('Ingen spelare ansluten.');
        pressKey(entry[1]).catch(function () { toast('Mediaknappen kunde inte skickas.'); });
      }];
    }).concat([['Tillbaka', back]]),
    {cls: 'menu', onBack: back, detail: 'Knapparna skickas till TV:ns aktiva spelare.'});
  }
  var QUICK_GROUPS = [['pins', 'Snabbval'], ['picture', 'Bild'], ['sound', 'Ljud'], ['appearance', 'Utseende'], ['more', 'Mer']];
  var QUICK_PICTURE = ['backlight', 'contrast', 'sharpness', 'color', 'pictureMode', 'hdr'];
  var quickSettingResult, quickLocation = {group: 0, rows: {}};
  function openQuickSettings(onBack) {
    if (guestMode()) return openScenes();
    openModal('<h3>Snabbinställningar</h3><div class="quick-settings-grid">' +
      '<div id="quickGroups" aria-label="Grupper"></div><div>' +
      '<p id="quickPosition" class="m-text"></p><div id="quickRows" class="m-scroll"></div>' +
      '<div id="quickPreview" class="setting-preview" data-state="idle" hidden>' +
      '<p id="quickEditName" class="setting-edit-name" hidden></p>' + changeComparison() +
      '<p id="quickStatus" class="setting-status" role="status"></p></div></div></div>' +
      '<p id="quickHelp" class="m-text"></p>', {cls: 'quick-settings', onBack: typeof onBack === 'function' ? onBack : undefined});
    var sheet = modal, group = quickLocation.group, positions = quickLocation.rows, serial = 0, editing, entries = [], data;
    var groupCount = QUICK_GROUPS.length;
    var groups = $('quickGroups'), rows = $('quickRows'), status = $('quickStatus'), help = $('quickHelp');
    groups.innerHTML = QUICK_GROUPS.map(function (entry) {
      return '<button class="m-item m-row" type="button">' + esc(entry[1]) + '</button>';
    }).join('');
    function restore() { if (modal === sheet) select(group, true); }
    function reopen() {
      var entry = entries[sheet.index - groupCount];
      if (entry) positions[group] = entry.id;
      openQuickSettings(onBack);
    }
    function groupEntries(kind) {
      var controls = quickControls(restore, reopen);
      if (kind === 'pins') return selectedQuickControls(restore, reopen);
      if (kind === 'appearance') return [control('ambient-gallery', 'Motivgalleri', function () {
        openAmbientGallery(null, null, null, reopen);
      })].concat(
        controls.filter(function (entry) { return entry.group === 'Utseende'; }));
      if (kind === 'more') return [
        control('controls', 'Alla kontroller', function () { openAllControls(reopen); }),
        control('picture', 'Fler bildinställningar', function () { openSettings('picture', null, reopen); }),
        control('settings', 'Alla inställningar', function () { openSettings(null, null, reopen); })
      ];
      var discovered = data && Array.isArray(data.items) ? data.items : [];
      var ids = kind === 'picture' ? QUICK_PICTURE : ['soundMode', 'balance', 'earc'];
      var available = ids.map(function (id) {
        var item = discovered.find(function (row) { return (row.id || row.settingId) === id; });
        if (!item) return control(id, TV_SETTING_LABELS[id], null, '–', 'Värde saknas');
        var entry = displaySetting(item, kind, data, restore);
        if (entry.action && !(quickSettingResult && quickSettingResult.pending)) {
          entry.action = function () { begin(item, entry); };
          entry.editable = true;
        } else {
          entry.action = null;
          entry.reason = data.status !== 'fresh' ? 'Väntar på aktuellt värde' :
            quickSettingResult && quickSettingResult.pending ? 'En ändring pågår' : 'Endast läsning';
        }
        return entry;
      });
      return kind === 'picture' ? available :
        controls.filter(function (entry) { return ['mute', 'volume-down', 'volume-up'].indexOf(entry.id) !== -1; }).concat(available);
    }
    function guidance() {
      var index = sheet.index - groupCount;
      if (entries[index]) positions[group] = entries[index].id;
      $('quickPosition').textContent = QUICK_GROUPS[group][1] +
        (index >= 0 && entries.length ? ' · ' + (index + 1) + ' av ' + entries.length : '');
      help.textContent = editing ? (editing.pending() ? 'Back Tillbaka · ändringen fortsätter' :
        (editing.discrete ? 'Upp/Ned Välj' : 'Vänster/Höger Justera') + ' · OK Spara · Back Avbryt') :
        index < 0 ? 'Höger eller OK Öppna grupp · Back Stäng' :
          (entries[index] && entries[index].editable ? 'OK Ändra · ' : entries[index] && entries[index].action ? 'OK Öppna · ' : '') +
          'Vänster Grupper · Back Stäng';
    }
    function paint() {
      var anchor = entries[sheet.index - groupCount];
      entries = groupEntries(QUICK_GROUPS[group][0]);
      rows.innerHTML = entries.map(function (entry) {
        return '<button class="m-item m-row quick-setting" type="button" data-anchor="' + esc(entry.id) +
          '"><span>' + esc(entry.name) + (entry.editable ? '<small>TV-värde · Kan ändras</small>' :
            !entry.action && entry.reason ? '<small>' + esc(entry.reason) + '</small>' : '') +
          '</span>' + (entry.value ? '<b class="quick-value">' + esc(entry.value) + '</b>' : '') + '</button>';
      }).join('');
      if (anchor) {
        var restored = entries.findIndex(function (entry) { return entry.id === anchor.id; });
        if (restored !== -1) sheet.index = groupCount + restored;
      }
      if (!entries.length) rows.textContent = 'Inga snabbval. Lägg till under Alla inställningar.';
      Array.prototype.forEach.call(groups.children, function (node, index) {
        node.setAttribute('aria-pressed', String(group === index));
      });
      bindItems(QUICK_GROUPS.map(function (_, index) {
        return function () { select(index, true); };
      }).concat(entries.map(function (entry) { return entry.action; })));
      modalFocus();
      guidance();
    }
    function select(index, enter) {
      var previous = sheet.index - groupCount;
      if (previous >= 0 && entries[previous]) positions[group] = entries[previous].id;
      group = index;
      quickLocation.group = index;
      editing = null;
      sheet.lockFocus = false;
      sheet.el.querySelector('.quick-settings').dataset.editing = 'false';
      $('quickPreview').dataset.state = 'idle';
      $('quickEditName').hidden = true;
      var kind = QUICK_GROUPS[group][0], request = ++serial;
      var needsValues = kind === 'picture' || kind === 'sound';
      data = needsValues && systemCache[kind] ? Object.assign({}, systemCache[kind], {status: 'stale'}) : null;
      var lastResult = quickSettingResult;
      var message = lastResult && lastResult.group === kind && lastResult.message;
      status.textContent = message || (needsValues ? 'Läser TV-värden …' : '');
      if (message) $('quickPreview').dataset.state = lastResult.state;
      $('quickPreview').hidden = !status.textContent;
      sheet.index = group;
      paint();
      if (enter && entries.length) {
        var remembered = entries.findIndex(function (entry) { return entry.id === positions[group]; });
        sheet.index = groupCount + Math.max(0, remembered);
        modalFocus();
        guidance();
      }
      if (!needsValues) return;
      var waitForWrite = lastResult && lastResult.pending ? lastResult.promise.catch(function () {}) : Promise.resolve();
      waitForWrite.then(function () { return settingsRequest(kind); }).then(function (result) {
        if (modal !== sheet || serial !== request) return;
        data = result;
        var feedback = lastResult && lastResult.group === kind && lastResult.message;
        status.textContent = feedback || (data.status === 'fresh' ? '' : 'Visar senast avlästa värden.');
        if (feedback) $('quickPreview').dataset.state = lastResult.state;
        $('quickPreview').hidden = !status.textContent;
        paint();
      }).catch(function () {
        if (modal !== sheet || serial !== request) return;
        var feedback = lastResult && lastResult.group === kind && lastResult.message;
        if (feedback) $('quickPreview').dataset.state = lastResult.state;
        status.textContent = feedback || (data ? 'Visar senast avlästa värden.' : 'TV-värden kan inte läsas just nu.');
      });
    }
    function begin(item, entry) {
      var node = rows.querySelector('[data-anchor="' + entry.id + '"]');
      node.classList.add('editing');
      var before = item.value;
      sheet.lockFocus = true;
      sheet.el.querySelector('.quick-settings').dataset.editing = 'true';
      $('quickPreview').hidden = false;
      function paintDraft(value, message) {
        node.querySelector('b').textContent = settingValue(value);
        node.dataset.valueState = message ? 'saving' : 'draft';
        paintComparison($('quickPreview'), before, value, message || (value === before ? 'Ingen ändring ännu' : 'Utkast · OK sparar'),
          message ? 'saving' : 'draft');
        guidance();
      }
      $('quickEditName').hidden = false;
      $('quickEditName').textContent = entry.name;
      editing = settingEditor(item, data, paintDraft);
      paintDraft(before);
      modalFocus();
    }
    function save() {
      if (editing.pending()) return;
      var entry = entries[sheet.index - groupCount];
      var write = {group: QUICK_GROUPS[group][0], pending: true, message: ''};
      quickSettingResult = write;
      write.promise = editing.save().then(function (result) {
        write.message = savedSetting(entry.name, result);
        write.state = result.changed === false ? 'idle' : 'saved';
      }).catch(function (error) {
        write.message = entry.name + ': ' + settingProblem(error);
        write.state = 'error';
      }).then(function () {
        write.pending = false;
        if (modal !== sheet || !editing) return;
        editing = null;
        restore();
      });
    }
    sheet.onKey = function (code, index) {
      var back = code === 8 || code === 27 || code === 10009;
      if (editing) {
        if (back) {
          var pending = editing.pending();
          editing = null;
          if (pending) {
            closeModal();
            if (typeof onBack === 'function') onBack();
          } else {
            quickSettingResult = {
              group: QUICK_GROUPS[group][0],
              message: entries[index - groupCount].name + ': Utkastet avbröts.',
              state: 'idle'
            };
            restore();
          }
        } else if (code === 13) save();
        else if (editing.discrete && (code === 38 || code === 40)) editing.change(code === 38 ? -1 : 1);
        else if (!editing.discrete && (code === 37 || code === 39)) editing.change(code === 37 ? -1 : 1);
        return true;
      }
      if (index < groupCount && (code === 38 || code === 40 || code === 39 || code === 13)) {
        if (code === 39 || code === 13) select(group, true);
        else select(Math.max(0, Math.min(groupCount - 1, group + (code === 38 ? -1 : 1))), false);
        return true;
      }
      if (index >= groupCount && entries.length) {
        if (code === 37) select(group, false);
        else if (code === 38 || code === 40) {
          sheet.index = groupCount + (index - groupCount + entries.length + (code === 38 ? -1 : 1)) % entries.length;
          modalFocus();
          guidance();
        } else if (code === 39 && entries[index - groupCount].editable) entries[index - groupCount].action();
        else return false;
        return true;
      }
      return false;
    };
    select(group, true);
  }

  /* ---------- Radio in the Home context ---------- */
  var RADIO_CHANNELS = [
    ['132', 'P1'], ['163', 'P2'], ['164', 'P3'], ['222', 'P4 Östergötland']
  ];
  var radioStation, radioActive = false, radioStatus = 'Av', radioSheet;
  function stopRadio() {
    var audio = $('radioAudio');
    if (!audio || !audio.getAttribute('src')) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    radioActive = false;
    radioStatus = 'Pausad';
    resetIdle();
  }
  function startRadio(channel) {
    stopRadio();
    var audio = $('radioAudio');
    radioStation = channel;
    radioActive = true;
    radioStatus = 'Ansluter …';
    resetIdle();
    audio.src = 'https://www.sverigesradio.se/topsy/direkt/srapi/' + channel[0] + '.mp3';
    var play = audio.play();
    if (play && play.catch) play.catch(function () {
      if (radioStation !== channel || !radioActive) return;
      stopRadio();
      radioStatus = 'Kanalen kunde inte spelas.';
      paintRadio();
    });
    paintRadio();
  }
  function paintRadio() {
    if (modal === radioSheet && $('radioStatus')) $('radioStatus').textContent = (radioStation ? radioStation[1] + ' · ' : '') + radioStatus;
  }
  function openRadio() {
    var favorites = store('gh.corevo.radio') || [];
    var channels = RADIO_CHANNELS.slice().sort(function (a, b) {
      return Number(favorites.indexOf(b[0]) !== -1) - Number(favorites.indexOf(a[0]) !== -1);
    });
    var entries = channels.map(function (channel) {
      return [(favorites.indexOf(channel[0]) !== -1 ? '★ ' : '') + channel[1], function () { startRadio(channel); }];
    });
    entries.push(['Pausa', function () { stopRadio(); paintRadio(); }], ['Volym −', key('XF86AudioLowerVolume', 'Volym')],
      ['Volym +', key('XF86AudioRaiseVolume', 'Volym')], ['Kanalval och favoriter', openRadioFavorites],
      ['Snabbval', openQuickHome], ['Tillbaka', closeModal]);
    openModal('<h3>Sveriges Radio</h3><p id="radioStatus" class="m-text" role="status"></p><div class="m-scroll">' +
      entries.map(function (entry) { return menuItem(entry[0]); }).join('') + '</div>', {cls: 'menu'});
    radioSheet = modal;
    bindItems(entries.map(function (entry) { return entry[1]; }));
    paintRadio();
  }
  function openRadioFavorites() {
    var list = store('gh.corevo.radio') || [];
    var entries = RADIO_CHANNELS.map(function (channel) {
      var exists = list.indexOf(channel[0]) !== -1;
      return [(exists ? '☑ ' : '☐ ') + channel[1], function () {
        store('gh.corevo.radio', exists ? list.filter(function (id) { return id !== channel[0]; }) : list.concat(channel[0]));
        openRadioFavorites();
      }];
    });
    entries.push(['Tillbaka', openRadio]);
    showMenu('Radiofavoriter', entries, {cls: 'menu', onBack: openRadio});
  }
  $('radioAudio').addEventListener('playing', function () { if (radioActive) { radioStatus = 'Spelar'; paintRadio(); } });
  $('radioAudio').addEventListener('error', function () {
    if (!radioActive) return;
    stopRadio(); radioStatus = 'Kanalen är otillgänglig.'; paintRadio();
  });

  function packageVersion() {
    try { if (hasTizen) return tizen.application.getCurrentApplication().appInfo.version || '1.14.0'; }
    catch (e) {}
    return '1.14.0';
  }
  function openAbout() {
    showMenu('Om Corevo Home', [
      ['Visa Garage Home-licens', function () { openLicense('Garage Home', 'LICENSE'); }],
      ['Visa Outfit-licens', function () { openLicense('Outfit', 'Outfit-OFL.txt'); }],
      ['Tillbaka', openSettings]
    ], {cls: 'news', detail: 'Version ' + packageVersion() + ' · Baserad på Garage Home. Required Notice: Copyright (c) 2026 The Garage Devs (https://thegaragedevs.com). Outfit: SIL Open Font License 1.1.', onBack: openSettings});
  }
  function openLicense(name, file) {
    openModal('<h3>' + esc(name) + '</h3><div class="m-scroll license" id="licenseBody">Hämtar licens …</div>' +
      menuItem('Tillbaka'), {cls: 'news', onBack: openAbout});
    bindItems([openAbout]);
    var sheet = modal;
    function readLicense(path) {
      return fetch(path).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); });
    }
    var loaded = readLicense(file);
    if (file === 'LICENSE') loaded = loaded.catch(function () { return readLicense('../LICENSE'); });
    loaded.then(function (license) { if (modal === sheet) $('licenseBody').textContent = license; })
      .catch(function () { if (modal === sheet) $('licenseBody').textContent = 'Licensfilen kunde inte läsas.'; });
    modal.scrollTarget = $('licenseBody');
  }

  function openSetupStep(title, detail) {
    showMenu(title, [['Till guiden', openSetupGuide]], {cls:'menu',detail:detail,onBack:openSetupGuide});
  }
  function openSetupGuide() {
    if (guestMode()) return;
    var location = place();
    showMenu('Kom igång · din egen installation', [
      ['1. TV och installation', function () { openSetupStep('Din TV', 'Börja med din egen TV-modell, Tizen-version och befintliga appar. Installera den signerade launchern via Apps2Samsung eller Tizen Studio. Hem-knapp, root och Vetro är separata steg som måste provas på din TV. Se docs/AI-INSTALLER.md och docs/INSTALL.md i repot.'); }],
      ['2. Appar och favoriter', function () { closeModal(); setPage('apps'); refocus(); }],
      ['3. Område · ' + (areaEnabled() ? customArea() ? 'egen karta' : 'fiktivt exempel' : 'av'), function () {
        store('gh.corevo.area.enabled', !areaEnabled()); paintHomeOverview(); openSetupGuide();
      }],
      ['4. Väder och sol · ' + (location ? location.city : 'inte valt'), function () { openSetupStep('Valfri plats', 'Ingen plats väljs automatiskt. Välj själv en stad och koordinater med tools/setup_home.py --wizard på datorn och bygg paketet med dina inställningar. Solstyrt ljus och väder använder den platsen. Launcher och appar fungerar även utan plats.'); }],
      ['5. Liveinformation · ' + (transit && transit.state().status !== 'unconfigured' ? 'vald källa' : 'inte valt'), function () { openSetupStep('Valbara tillägg', 'Avgångar, GPS, eget informationsflöde, spelare och hemhubb är valfria. Börja med launchern. docs/FEATURES.md beskriver varje modul och dess krav. Konfigurera endast de tjänster du vill använda.'); }],
      ['6. Utseende och kontroller', function () { openSettings('common'); }],
      ['Tillbaka till Hem', closeModal]
    ], {cls:'menu',detail:'Fristående launcher. Inga konton, privata adresser, TV-profiler eller datakällor följer med. Den numrerade guiden kan öppnas igen när du vill.'});
  }

  /* ---------- back, toast, clock ---------- */
  function back() {
    if (state.mapExpanded) return setMapExpanded(false);
    if (state.page !== 'home') { setPage('home'); return refocus(); }
    if (rowName() !== 'apps') { state.row = 2; return refocus(); }
    showMenu('Tillbaka till föregående källa eller app?', [
      ['Återgå', function () { closeModal(); stopRadio(); if (hasTizen) tizen.application.getCurrentApplication().hide(); }],
      ['Stanna på Hem', closeModal]
    ], {cls: 'menu', index: 1});
  }

  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function tick() {
    if (!homePageActive || document.hidden) return;
    var d = new Date();
    function setText(id, value) { if ($(id).textContent !== value) $(id).textContent = value; }
    setText('time', timeFormat.format(d));
    setText('date', dateFormat.format(d));
    if (ambientOn) paintAmbient();
    var appearance = wallpaperDraft || uiSettings;
    if (appearance && appearance.theme === 'auto') {
      document.documentElement.classList.toggle('theme-light', lightTheme(appearance));
      applySolarTheme(appearance);
    }
    syncKvarteret();
    paintTransit();
    if (modal && modal.updateClock) modal.updateClock();
    var sleepTile = document.querySelector('#ctrlRow [data-control="sleep"] .name');
    if (sleepTile && sleepTile.textContent !== sleepLabel()) sleepTile.textContent = sleepLabel();
  }
  var minuteTimer;
  function scheduleMinute() {
    clearTimeout(minuteTimer);
    if (!homePageActive || document.hidden) return;
    minuteTimer = setTimeout(function () {
      tick();
      paintSignage();
      if (state.page === 'home' && !state.mapExpanded && !ambientOn && !modal) { weather(false); readSignage(); }
      scheduleMinute();
    }, 60000 - Date.now() % 60000 + 20);
  }
  var timeFormat = new Intl.DateTimeFormat('sv-SE', {hour: '2-digit', minute: '2-digit', timeZone: LOCAL_TIME_ZONE});
  var dateFormat = new Intl.DateTimeFormat('sv-SE', {weekday: 'long', day: 'numeric', month: 'long', timeZone: LOCAL_TIME_ZONE});

  /* ---------- weather for the existing configured location ---------- */
  var FIXED_PLACE = CONFIG.place || null;
  var WX = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    partly: '<path d="M8 3.5v1.5M3.5 8H5M4.8 4.8l1 1M11.2 4.8l-1 1"/><path d="M5.6 10.5a3 3 0 0 1 5.3-2.9"/><path d="M8.5 19.5h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1A3 3 0 0 0 8.5 19.5z"/>',
    cloud: '<path d="M7 19h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.3 12.4 3.3 3.3 0 0 0 7 19z"/>',
    fog: '<path d="M7 13.5h10.5a3.5 3.5 0 0 0 .3-7A5.5 5.5 0 0 0 7 8a2.8 2.8 0 0 0 0 5.5zM4 17h16M6 20.5h12"/>',
    rain: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7A5.5 5.5 0 0 0 7 9a2.8 2.8 0 0 0 0 5.5zM8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/>',
    snow: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7A5.5 5.5 0 0 0 7 9a2.8 2.8 0 0 0 0 5.5z"/><path d="M8 18.5h.01M12 18.5h.01M16 18.5h.01M10 21h.01M14 21h.01" stroke-width="2.5"/>',
    storm: '<path d="M7 14.5h10.5a3.5 3.5 0 0 0 .3-7A5.5 5.5 0 0 0 7 9a2.8 2.8 0 0 0 0 5.5z"/><path d="M12.5 14.5l-2 3.5h3l-2 3.5"/>'
  };
  function wxKind(code, day) {
    if (code === 0 || code === 1) return day ? 'sun' : 'moon';
    if (code === 2) return day ? 'partly' : 'cloud';
    if (code === 3) return 'cloud';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 71 && code <= 77 || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'storm';
    return 'rain';
  }
  function wxIcon(kind) { return '<svg class="ico" viewBox="0 0 24 24">' + WX[kind] + '</svg>'; }
  function place() {
    return store('gh.corevo.weather.place') || FIXED_PLACE || store('gh.place');
  }
  var wxCache = store('gh.corevo.weather'), weatherPending = null, wxOffline = false, wxLastAttempt = 0;
  function weather(force, detailed) {
    if (document.hidden || ambientOn || !place()) return Promise.resolve();
    if (weatherPending) return weatherPending;
    var now = Date.now(), p = place();
    if (!force && wxCache && wxCache.city === p.city && now - wxCache.at < (detailed ? 60 : 30) * 60000) return Promise.resolve(wxCache);
    if (now - wxLastAttempt < 60000) return Promise.resolve(wxCache);
    wxLastAttempt = now;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeout = controller && setTimeout(function () { controller.abort(); }, 8000);
    var base = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(p.lat) + '&longitude=' + encodeURIComponent(p.lon);
    weatherPending = fetch(base + '&timezone=auto&wind_speed_unit=ms&forecast_days=5' +
      '&current=temperature_2m,weather_code,is_day,apparent_temperature,wind_speed_10m,precipitation' +
      '&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min',
      controller ? {signal: controller.signal} : undefined).then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.json();
    }).then(function (data) {
      if (!data.current || !data.daily || !data.hourly || place().city !== p.city || document.hidden) return;
      wxOffline = false;
      wxCache = {city: p.city, at: Date.now(), current: data.current, daily: data.daily, hourly: data.hourly};
      store('gh.corevo.weather', wxCache);
      paintWeather(); syncKvarteret();
    }).catch(function () { wxOffline = true; paintWeather(); }).then(function () {
      clearTimeout(timeout);
      weatherPending = null;
      return wxCache;
    });
    return weatherPending;
  }
  function paintWeather() {
    var p = place(), data = wxCache && p && wxCache.city === p.city ? wxCache : null;
    if (!p) { $('weather').hidden = true; return; }
    $('weather').hidden = false;
    $('wxCity').textContent = p.city;
    $('wxTemp').textContent = data && Number.isFinite(data.current.temperature_2m) ? Math.round(data.current.temperature_2m) + '°' : '–';
    $('wxIco').innerHTML = data ? wxIcon(wxKind(data.current.weather_code, data.current.is_day)) : '';
    $('wxRange').textContent = wxOffline ? 'Frånkopplad' : data && Date.now() - data.at > 30 * 60000 ? 'Senast hämtat' :
      data && data.daily.temperature_2m_max.length ? Math.round(data.daily.temperature_2m_max[0]) + '° / ' +
      Math.round(data.daily.temperature_2m_min[0]) + '°' : '';
  }
  function openWeather() {
    var p = place();
    openModal('<h3>Väder' + (p ? ' · ' + esc(p.city) : '') + '</h3><div id="weatherDetails"></div>' +
      menuItem('Uppdatera') + menuItem('Tillbaka'), {cls: 'news'});
    var sheet = modal;
    function update(force) { weather(force, true).then(function () { if (modal === sheet) paintWeatherDetails(); }); }
    bindItems([function () { update(true); }, closeModal]);
    paintWeatherDetails();
    update(false);
  }
  function paintWeatherDetails() {
    var p = place(), data = wxCache && p && wxCache.city === p.city ? wxCache : null;
    var panel = $('weatherDetails');
    if (!data) { panel.innerHTML = '<p class="m-text">Väderuppgifter är otillgängliga.</p>'; return; }
    var c = data.current, d = data.daily, hourly = data.hourly;
    var celsius = function (v) { return Number.isFinite(v) ? Math.round(v) + '°' : '–'; };
    var days = d.time.slice(0, 5).map(function (day, i) {
      return '<div class="wx-day"><b>' + esc(new Date(day + 'T12:00:00Z').toLocaleDateString('sv-SE', {weekday: 'short', timeZone: LOCAL_TIME_ZONE})) +
        '</b>' + wxIcon(wxKind(d.weather_code[i], 1)) + '<span>' + celsius(d.temperature_2m_max[i]) + ' / ' +
        celsius(d.temperature_2m_min[i]) + '</span></div>';
    }).join('');
    var hours = hourly.time.map(function (value, i) { return [value, i]; }).filter(function (row) {
      return row[0] >= c.time;
    }).slice(0, 6).map(function (row) {
      var i = row[1], probability = hourly.precipitation_probability[i];
      return '<div class="wx-day"><b>' + esc(row[0].slice(11)) + '</b>' + wxIcon(wxKind(hourly.weather_code[i], 1)) +
        '<span>' + celsius(hourly.temperature_2m[i]) + (Number.isFinite(probability) ? ' · ' + probability + ' %' : '') + '</span></div>';
    }).join('');
    var facts = ['Nu ' + celsius(c.temperature_2m)];
    if (Number.isFinite(c.apparent_temperature)) facts.push('Känns som ' + celsius(c.apparent_temperature));
    if (Number.isFinite(c.wind_speed_10m)) facts.push('Vind ' + c.wind_speed_10m + ' m/s');
    if (Number.isFinite(c.precipitation)) facts.push('Nederbörd ' + c.precipitation + ' mm');
    panel.innerHTML = '<p class="m-text">' + esc(facts.join(' · ')) + '</p><h4>Femdygnsprognos</h4><div class="weather-days">' +
      days + '</div><h4>Kommande timmar · risk för nederbörd</h4><div class="weather-days">' + hours +
      '</div><p class="m-text">Open-Meteo · Källtid ' + esc(String(c.time || 'okänd').replace('T', ' ')) +
      ' · Hämtat ' + esc(timeFormat.format(data.at)) + (wxOffline ? ' · Frånkopplad' : '') + '</p>';
  }

  /* ---------- input ---------- */
  document.querySelectorAll('.chip').forEach(function (c) { c.insertAdjacentHTML('afterbegin', icon(c.dataset.icon)); });
  document.querySelectorAll('[data-zone-icon]').forEach(function (zone) { zone.innerHTML = icon(zone.dataset.zoneIcon); });
  $('weather')._action = openWeather;
  $('searchButton')._action = openSearch;
  $('appSort')._action = openAppSort;
  document.querySelectorAll('[data-app-filter]').forEach(function (button) {
    button._action = function () {
      appFilter = button.dataset.appFilter;
      buildGrid();
      refocus();
    };
  });
  $('appFeatureOptions')._action = function () {
    if (featuredTile) appMenu(featuredTile.dataset.launch, featuredTile.dataset.name, true, featuredTile);
  };
  $('appUpdates')._action = function () { openCommunity(true); };
  $('appOptions')._action = openAppTools;
  $('switcherButton')._action = function () { openTasks(); };
  document.addEventListener('corevo:virtual-tasks', function () { if (virtualView) openTasks(); });
  $('settingsButton')._action = function () { openSettings(); };
  $('setupButton')._action = openSetupGuide;
  $('homeDepartureDetails')._action = function () { openPublicBoard('bus'); };
  $('kvarteretSettings')._action = openKvarteret;
  $('kvarteretView2d')._action = function () { chooseKvarteretCamera('map'); };
  $('kvarteretView3d')._action = function () { chooseKvarteretCamera(kvarteretPrefs.camera === 'map' ? kvarteretPrefs.camera3d || 'south' : kvarteretPrefs.camera); };
  $('kvarteretExpand')._action = function () { setMapExpanded(!state.mapExpanded); };
  applyUiSettings();
  paintHomeOverview();
  document.addEventListener('click', function (event) {
    resetIdle();
    if (ambientOn) { stopAmbient(); event.preventDefault(); return; }
    var target = event.target.closest('.focusable');
    if (!target || modal || ambientOn) return;
    var rows = pageRows();
    for (var i = 0; i < rows.length; i++) {
      var index = items(rows[i]).indexOf(target);
      if (index === -1) continue;
      state.row = i;
      state.cols[rows[i]] = index;
      refocus();
      activate();
      break;
    }
  });

  var okDown = 0, okLong = false, okTimer = null, okTarget, ambientWakeKey;
  document.addEventListener('keydown', function (e) {
    resetIdle();
    if (e.repeat && e.keyCode === ambientWakeKey) { e.preventDefault(); return; }
    if (ambientOn) {
      if (e.repeat) return;
      ambientWakeKey = e.keyCode;
      stopAmbient();
      if ([8, 13, 27, 37, 38, 39, 40, 10009].indexOf(e.keyCode) !== -1) e.preventDefault();
      return;
    }
    var now = Date.now();
    if (e.keyCode === 9) {
      e.preventDefault();
      if (modal) {
        if (modal.lockFocus) return;
        var choices = modalItems();
        if (modal.input === document.activeElement) { modal.input.blur(); modal.index = 0; }
        else modal.index = (modal.index + (e.shiftKey ? -1 : 1) + choices.length) % Math.max(1, choices.length);
        modalFocus();
      } else {
        var flattened = [];
        pageRows().forEach(function (row, rowIndex) { items(row).forEach(function (node, column) {
          flattened.push({node: node, row: rowIndex, column: column});
        }); });
        var position = flattened.findIndex(function (item) { return item.node === current(); });
        var next = flattened[(position + (e.shiftKey ? -1 : 1) + flattened.length) % Math.max(1, flattened.length)];
        if (next) { state.row = next.row; state.cols[rowName()] = next.column; refocus(); }
      }
      return;
    }
    if (e.keyCode === 32 && !e.repeat && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '')) {
      e.preventDefault();
      if (modal) modalKey(13); else activate();
      return;
    }
    if (e.keyCode === 10133) {
      // The permanent native owner handles the physical TV Home key once.
      // Keep the web shortcut for desktop previews, without opening a second TV menu.
      e.preventDefault(); e.stopImmediatePropagation();
      if (!hasTizen && !e.repeat) homePressed();
      return;
    }
    if (arranging && !moving) {
      var ak = e.keyCode;
      if (ak === 37) move(-1, 0);
      else if (ak === 39) move(1, 0);
      else if (ak === 13 && !e.repeat) { var pick = current(); if (pick && pick.dataset.launch) startMove(pick.dataset.launch); }
      else if (ak === 10009 || ak === 27 || ak === 8) stopArrange();
      else return;
      e.preventDefault();
      return;
    }
    if (moving) {
      var code = e.keyCode, cols = columns(items(rowName()));
      if (code === 37) moveBy(-1);
      else if (code === 39) moveBy(1);
      else if (code === 38 && cols) moveBy(-cols);
      else if (code === 40 && cols) moveBy(cols);
      else if (code === 13 && !e.repeat) endMove(false);
      else if (code === 10009 || code === 27 || code === 8) endMove(true);
      else if ([37, 38, 39, 40, 13].indexOf(code) === -1) return;
      e.preventDefault();
      return;
    }
    if (modal) {
      if (modal.input === document.activeElement) {
        if (e.keyCode === 13 || e.keyCode === 10009 || e.keyCode === 27) {
          modal.input.blur();
          modalFocus();
          e.preventDefault();
        }
        return;
      }
      if ([8, 13, 27, 37, 38, 39, 40, 10009].indexOf(e.keyCode) === -1 && !(modal.digit && e.keyCode >= 48 && e.keyCode <= 57)) return;
      if (e.keyCode !== 13 || !e.repeat) modalKey(e.keyCode);
      e.preventDefault();
      return;
    }
    if (e.keyCode === 13) {
      // OK: a short press activates, holding it opens the app menu.
      e.preventDefault();
      if (!e.repeat && !okDown) {
        okDown = now; okLong = false;
        okTarget = current();
        if (okTarget) okTarget.classList.add('pressed');
        clearTimeout(okTimer);
        // Still held after 1.5 s without repeats or release: that is a hold too.
        okTimer = setTimeout(function () {
          if (okDown && !okLong && okTarget === current()) { okLong = true; longPress(); }
        }, 1500);
      } else if (okDown && !okLong && now - okDown > 550) {
        okLong = true; clearTimeout(okTimer);
        if (okTarget === current()) longPress();
      }
      return;
    }
    switch (e.keyCode) {
      case 37: move(-1, 0); break;
      case 39: move(1, 0); break;
      case 38: move(0, -1); break;
      case 40: move(0, 1); break;
      case 10009: case 27: case 8: back(); break;
      default: return;
    }
    e.preventDefault();
  });
  document.addEventListener('keyup', function (e) {
    if (e.keyCode === ambientWakeKey) ambientWakeKey = null;
    if (e.keyCode !== 13 || !okDown || moving || arranging) return;
    document.querySelectorAll('.focusable.pressed').forEach(function (node) { node.classList.remove('pressed'); });
    clearTimeout(okTimer);
    // Remotes that don't repeat a held key: judge the hold by how long OK stayed down.
    if (!okLong && !modal && okTarget === current()) {
      if (Date.now() - okDown >= 550) longPress(); else activate();
    }
    okDown = 0;
    okTarget = null;
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      homePageActive = true; homeHasFocus = true; startHomeTasks();
      launchPending = false;
      if (state.page === 'apps') setPage('apps');
      tick(); applyUiSettings(); refreshApps(); checkSleepRequest(); resetIdle(); ensureVetro();
      checkPairing();
      syncState(); syncSharedConfig(); updateIndicator();
      scheduleMinute(); weather(false); readSignage();
    }
    else {
      stopHomeTasks();
      syncKvarteret();
      clearTimeout(homeBoardTimer); homeBoardTimer = null; liveReady = false; $('homeDeparturesBoard').textContent = '';
      saveStartView();
      // In the background (another app in front): free what is quick to rebuild when we come back.
      if (ambientOn) stopAmbient(false);
      if (wallpaperDraft) { wallpaperDraft = null; applyUiSettings(); }
      clearLocalWallpaper();
      if (moving) endMove(true);
      if (modal && !modal.el.querySelector('#sleepText')) closeModal();
      clearTimeout(idleTimer);
      clearTimeout(minuteTimer);
      stopRadio();
      $('appsGrid').innerHTML = '';
      stopSignage();
    }
  });
  window.addEventListener('blur', function () {
    homeHasFocus = false; stopHomeTasks(); syncKvarteret();
    clearTimeout(okTimer);
    okDown = 0;
    okTarget = null;
    document.querySelectorAll('.focusable.pressed').forEach(function (node) { node.classList.remove('pressed'); });
    if (ambientOn) stopAmbient(false);
    clearTimeout(idleTimer);
    ambientGeneration++;
  });
  window.addEventListener('focus', function () { homeHasFocus = true; startHomeTasks(); syncKvarteret(); resetIdle(); });
  window.addEventListener('pagehide', function () {
    // Source callbacks may synchronously reenter Home; make inactivity authoritative first.
    homePageActive = false; homeHasFocus = false; liveReady = false;
    stopHomeTasks(); clearTimeout(minuteTimer); clearTimeout(idleTimer);
    clearTimeout(homeBoardTimer); homeBoardTimer = null;
    if (transit) transit.setActive(false);
    if (busGPS) busGPS.setActive(false);
    if (kvarteret) { kvarteret.destroy(); kvarteret = null; }
  });
  window.addEventListener('pageshow', function () {
    homePageActive = true; homeHasFocus = true; startHomeTasks();
    if (kvarteretObserver) kvarteretObserver.observe($('kvarteretStage'));
    paintHomeOverview(); tick(); scheduleMinute();
  });
  window.addEventListener('appcontrol', checkSleepRequest);

  // Preserve the permanent native Home selector while restoring the pre-R7 UI.
  var quickHome = window.CorevoQuickHome.create({
    tizen: hasTizen ? tizen : null, storage: localStorage, document: document,
    window: window,
    apps: function () { return hasInventory || inventoryCacheShown ? userApps : null; },
    verified: function () { return hasInventory; },
    catalog: function () { return pinnedApps().map(function (a) { return {id:a.id,name:cleanName(a.name),locked:isLocked(a.id)}; }); },
    post: function (body) { return vetro('/plugins/corevo-home/api/catalog', body); },
    route: function (target, app) {
      if (modal) closeModal();
      if (ambientOn) stopAmbient(false);
      launchPending = false; clearTimeout(launchTimer);
      if (target === 'home') { setPage('home'); refocus(); }
      else if (target === 'panel:inputs') { if (!guestMode()) openSources(); }
      else if (target === 'panel:settings') openSettings('common');
      else if (target === 'panel:audio') { if (!guestMode()) openSettings('sound'); }
      else openApp(app.id, app.name);
    }
  });

  document.querySelector('#ambient-mode .am-clock').insertAdjacentHTML('afterbegin', ambientClockDial());
  var start = !guestMode() && store('gh.corevo.resumeView') === true && store('gh.corevo.startView');
  if (start && (start.page === 'home' || start.page === 'apps') && ROWS[start.page][start.row]) {
    viewFocus[start.page] = {row: start.row, id: start.id, scroll: Number(start.scroll) || 0};
    setPage(start.page);
  }
  tick();
  setNetworkStatus(false);
  scheduleMinute();
  paintWeather();
  weather(false);
  refreshApps();
  renderControls();
  checkSleepRequest();
  quickHome.receive();
  resetIdle();
  syncState();
  syncSharedConfig();
  readSignage();
  // No periodic launcher work remains scheduled behind another app.
  var homeTasks = [], homeTaskGeneration = 0;
  function stopHomeTasks() { homeTaskGeneration++; (homeTasks || []).forEach(clearTimeout); homeTasks = []; }
  function startHomeTasks() {
    stopHomeTasks();
    if (!homePageActive || document.hidden || !homeHasFocus) return;
    var generation = homeTaskGeneration;
    [[checkPairing, legacyRuntime ? 12000 : 5000], [syncState, legacyRuntime ? 60000 : 5000],
      [syncSharedConfig, 30000], [updateIndicator, 10000]].forEach(function (task, index) {
      function schedule() {
        if (!homePageActive || document.hidden || !homeHasFocus || generation !== homeTaskGeneration) return;
        homeTasks[index] = setTimeout(function () {
          homeTasks[index] = null;
          if (!homePageActive || document.hidden || !homeHasFocus || generation !== homeTaskGeneration) return;
          Promise.resolve().then(task[0]).catch(function () {}).then(schedule);
        }, task[1]);
      }
      schedule();
    });
  }
  startHomeTasks();
  if (typeof IntersectionObserver === 'function') {
    var kvarteretObserver = new IntersectionObserver(function (entries) {
      kvarteretVisible = entries.some(function (entry) { return entry.isIntersecting; }); syncKvarteret();
    }, {root: $('home'), threshold: 0.02});
    kvarteretObserver.observe($('kvarteretStage'));
    window.addEventListener('pagehide', function () { kvarteretObserver.disconnect(); });
  }
  ensureVetro();
})();
