'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const {spawn} = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const {createRouter} = require('./router.js');
const HOME = 'GarageHome.launcher';
const YT = 'xvvl3S1TT1.TizenTubeStandalone';
const IPTV = 'IF0phQzw47.ZinaTV';

(async function () {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'corevo-router-test-'));
    const tvKey = Buffer.alloc(32, 77);
    const storage = path.join(folder, 'data.json');
    let now = Date.now();
    let active = HOME, overlay = '', launches = 0, keySent = null;
    let router, deviceInfo = null;
    let host, origin;
    const server = http.createServer(function (req, res) {
        if (!router.route(req, res, req.url.split('?')[0])) {
            res.writeHead(401, {'Content-Type': 'application/json'});
            res.end('{"error":"legacy admin authorization required"}');
        }
    });
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.2', resolve));
        const port = server.address().port;
        const loopback = '127.0.0.1:' + port;
        host = '127.0.0.2:' + port;
        origin = 'http://' + host;
        if (process.argv.includes('--browser')) {
            const staticDir = path.join(folder, 'remote');
            fs.cpSync(path.join(__dirname, '../remote'), staticDir, {recursive: true});
            const art = path.join(__dirname, '../home/launcher');
            for (const file of ['corevo-symbol.svg','outfit.woff2']) fs.copyFileSync(path.join(art, file), path.join(staticDir, file));
        }
        router = createRouter({
            deviceInfo: () => deviceInfo,
            now: () => now, storage: storage, homeKey: tvKey, host: host, port: port, loopbackHost: loopback,
            staticDir: process.argv.includes('--browser') ? path.join(folder, 'remote') : path.join(__dirname, '../remote'),
            lifecycle: {
                running: async () => ({status: 'fresh', apps: [{id: HOME}, {id: YT, name: 'YouTube', state: 'foreground'}]}),
                close: async () => ({results: [{status: 'stopped'}]})
            },
            resources: {read: async () => ({sampleAt: now, status: 'fresh'})},
            readJSON: (req, res, callback) => {
                let body = '';
                req.on('data', chunk => { body += chunk; });
                req.on('end', () => callback(JSON.parse(body)));
            },
            readForeground: async () => ({powerState: 'on', bootId: 'boot-fixture', fullAppId: active,
                partialAppId: overlay, sourceType: 13, observedAt: now}),
            inventory: async () => ({apps: [YT, IPTV, HOME].map(appId => ({appId, show: true, disabled: false}))}),
            launch: async id => { active = id; launches++; },
            key: async key => { keySent = key; },
            icon: (req, res) => res.end('test icon'),
            onError: () => {}
        });

        function call(route, body, headers) {
            return new Promise((resolve, reject) => {
                const request = http.request({hostname: '127.0.0.2', port, path: route,
                    method: body ? 'POST' : 'GET', headers: Object.assign({'Content-Type': 'application/json'}, headers)}, res => {
                    let data = '';
                    res.on('data', chunk => { data += chunk; });
                    res.on('end', () => {
                        try { data = JSON.parse(data); } catch {}
                        resolve({code: res.statusCode, headers: res.headers, data});
                    });
                });
                request.on('error', reject);
                request.end(body ? JSON.stringify(body) : undefined);
            });
        }

        const tv = {Host: loopback, Origin: 'null', 'X-Corevo-Home': tvKey.toString('hex')};
        const phone = {Host: host, Origin: origin};
        const state = '/corevo/api/state';
        const cmd = '/corevo/api/command';
        const pair = '/corevo/api/pair';
        let seq = 0;
        function command(revision, action, values) {
            return Object.assign({id: 'test-' + (++seq), revision, action, issuedAt: now}, values);
        }
        const showPair = async () => {
            const revision = (await call(state, null, tv)).data.revision;
            const result = await call(cmd, command(revision, 'pair'), tv);
            assert.equal(result.code, 200);
            return result.data;
        };
        assert.equal((await call(state, null, {Host: loopback, Origin: 'null'})).code, 401);
        assert.equal((await call(state, null, phone)).code, 401);
        assert.equal((await call(pair, {code: '000000'}, {...phone, Origin: 'https://another.example'})).code, 403);
        assert.equal((await call(state, null, {...phone, Host: 'invalid.example'})).code, 403);
        assert.equal((await call(pair, {code: '000000'}, {Host: host})).code, 403);
        const old = await showPair();
        const wrong = old.code === '111111' ? '222222' : '111111';
        for (let i = 0; i < 5; i++) assert.equal((await call(pair, {code: wrong}, phone)).code, 401);
        assert.equal((await call(pair, {code: old.code}, phone)).code, 401);
        now += 121000;
        assert.equal((await call(pair, {code: old.code}, phone)).code, 401);
        const valid = await showPair();
        const joined = await call(pair, {code: valid.code, label: 'Svensk telefon'}, phone);
        assert.equal(joined.code, 200);
        assert.match(joined.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
        phone.Cookie = joined.headers['set-cookie'][0].split(';')[0];
        assert.equal((await call(pair, {code: valid.code}, phone)).code, 401);
        let s = (await call(state, null, tv)).data;
        assert.equal(s.model, null, 'unknown hardware must not be labelled as a reference TV');
        deviceInfo = {model: 'Another-Test-TV'};
        assert.equal((await call(state, null, tv)).data.model, 'Another-Test-TV');
        assert.equal(s.layoutReady, false);
        const lay = command(s.revision, 'layout', {order: [YT, IPTV], locked: [IPTV],
            visible: [{id: YT, name: 'YouTube reklamfri'}, {id: IPTV, name: 'ZinaTV'}]});
        assert.equal((await call(cmd, lay, phone)).code, 403);
        assert.equal((await call(cmd, lay, tv)).code, 200);
        s = (await call(state, null, phone)).data;
        assert.equal(s.apps.length, 2);
        assert.equal(s.apps.find(row => row.id === IPTV).locked, true);
        assert.equal((await call(cmd, command(s.revision, 'launch', {appId: IPTV}), phone)).code, 403);
        const launch = command(s.revision, 'launch', {appId: YT});
        assert.equal((await call(cmd, launch, phone)).data.status, 'verified');
        assert.equal((await call(cmd, launch, phone)).data.status, 'verified');
        assert.equal(launches, 1);
        assert.equal((await call(cmd, {...launch, action: 'home'}, phone)).code, 409);
        s = (await call(state, null, phone)).data;
        assert.equal((await call(cmd, command(s.revision, 'key', {key: 'up'}), phone)).code, 403);
        assert.equal((await call(cmd, command(s.revision, 'key', {key: 'mute'}), phone)).code, 200);
        assert.equal(keySent, 'XF86AudioMute');
        assert.equal((await call(cmd, command(s.revision, 'close', {apps: [YT]}), phone)).code, 403);
        assert.equal((await call(cmd, command(s.revision, 'inputGuard', {active: false}), phone)).code, 403);
        assert.equal((await call('/corevo/api/resources?scope=full&view=x', null, phone)).code, 403);
        assert.equal((await call('/exec', {cmd: 'true'}, phone)).code, 401);
        overlay = 'test.overlay';
        assert.equal((await call(cmd, command(s.revision, 'home'), phone)).code, 409);
        s = (await call(state, null, tv)).data;
        assert.equal((await call(cmd, command(s.revision, 'home'), phone)).code, 403);
        overlay = '';
        now += 1001;
        const revision = (await call(state, null, tv)).data.revision;
        assert.equal((await call(cmd, command(revision, 'revokeAll'), tv)).code, 200);
        assert.equal((await call(state, null, phone)).code, 401);
        assert(!fs.readFileSync(storage, 'utf8').includes(phone.Cookie.split('=')[1]));
        console.log('PASS scoped pairing, replay, revisions, locks, overlay, private commands and revocation');
        if (process.argv.includes('--browser')) {
            now += 2000;
            active = HOME;
            const browserCode = (await showPair()).code;
            await browserSmoke(origin + '/corevo/', folder, browserCode, () => active === YT);
        }
    } finally {
        server.close();
        fs.rmSync(folder, {recursive: true, force: true});
    }
}()).catch(error => { console.error(error); process.exitCode = 1; });

async function browserSmoke(url, folder, code, launched) {
    const chrome = process.env.COREVO_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const profile = path.join(folder, 'chrome');
    const proc = spawn(chrome, ['--headless=new', '--disable-extensions', '--no-first-run', '--remote-debugging-port=0',
        '--user-data-dir=' + profile, 'about:blank'], {windowsHide: true, stdio: 'ignore'});
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const activePort = path.join(profile, 'DevToolsActivePort');
    let ws;
    try {
        for (let i = 0; !fs.existsSync(activePort) && i < 40; i++) await pause(100);
        const debugPort = fs.readFileSync(activePort, 'utf8').split('\n')[0];
        const tabs = await fetch('http://127.0.0.1:' + debugPort + '/json/list').then(res => res.json());
        ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
        let callId = 0;
        function cdp(method, params) {
            const id = ++callId;
            return new Promise((resolve, reject) => {
                function onMessage(event) {
                    const response = JSON.parse(event.data);
                    if (response.id !== id) return;
                    ws.removeEventListener('message', onMessage);
                    if (response.error) reject(Error(response.error.message)); else resolve(response.result);
                }
                ws.addEventListener('message', onMessage);
                ws.send(JSON.stringify({id, method, params}));
            });
        }
        const evalJs = async expression => (await cdp('Runtime.evaluate', {expression, returnByValue: true})).result.value;
        async function until(expression) {
            for (let i = 0; i < 50; i++) {
                if (await evalJs(expression)) return;
                await pause(100);
            }
            throw new Error('Mobile UI did not reach expected state: ' + expression);
        }
        await cdp('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
        await cdp('Page.navigate', {url});
        await until("document.querySelector('#pair') && !document.querySelector('#pair').hidden");
        await evalJs("document.querySelector('#code').value='" + code + "'; document.querySelector('#pair-form').requestSubmit()");
        await until("document.querySelector('#remote') && !document.querySelector('#remote').hidden");
        await until("Array.from(document.querySelectorAll('#apps button')).some(node => node.textContent.includes('YouTube'))");
        await evalJs("Array.from(document.querySelectorAll('#apps button')).find(node => node.textContent.includes('YouTube')).click()");
        await until("document.querySelector('#message').textContent === 'Bekräftat på TV:n'");
        assert(launched());
        assert.equal(await evalJs("document.documentElement.scrollWidth <= innerWidth"), true);
        const target = process.env.COREVO_REMOTE_SCREENSHOT;
        if (target) fs.writeFileSync(target, Buffer.from((await cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
        console.log('PASS 390px Chrome mobile layout, same-origin pairing and app action with a fixture TV');
    } finally {
        if (ws) ws.close();
        proc.kill();
        await Promise.race([new Promise(resolve => proc.once('close', resolve)), pause(3000)]);
    }
}
