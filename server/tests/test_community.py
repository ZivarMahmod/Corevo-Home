import asyncio
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import aiohttp
from aiohttp.test_utils import TestServer

from server.app import create_app
from server.community import CATALOG_URL, RELEASE_URL, Catalog, CommunityError, classify, rows_for
from server.community_tizen import CLI_VERSION, WindowsTools, unpack
from server.config import Config
from server.tests.test_api import FakeTV
from server.windows_install_worker import serve

ORIGIN = "http://127.0.0.1:18888"
NOW = datetime(2026, 11, 15, tzinfo=timezone.utc)
FILE = "Demo.wgt"
PAYLOAD = b"demo bytes"
SHA = hashlib.sha256(PAYLOAD).hexdigest()
DEVICE = {"model": "fixture-tv", "firmware": "fixture-firmware", "tizen": "6.0", "verified": True}
ROW = {"file": FILE, "name": "Demo", "repo": "test/demo", "host": "github", "variant": "Web",
       "app_id": "ExampleAbc.demo", "package_id": "ExampleAbc", "required_version": "5.0", "version": "1.2"}
ASSETS = [{"name": FILE, "browser_download_url": RELEASE_URL + "community-1/" + FILE,
           "size": len(PAYLOAD), "digest": "sha256:" + SHA, "app_id": ROW["app_id"],
           "package_id": ROW["package_id"], "required_version": "5.0", "package_version": "1.2"}]
RELEASE = {"assets": ASSETS, "tag_name": "community-1", "catalog_url": RELEASE_URL + "community-1/catalog.json"}
EMBEDDED = {"schemaVersion": 1, "apps": [ROW]}
INDEX = rows_for(RELEASE, EMBEDDED, EMBEDDED)


class CatalogTests(unittest.IsolatedAsyncioTestCase):
    async def test_offline_cache_and_rollback(self):
        with tempfile.TemporaryDirectory() as tmp:
            now = NOW
            previous = False
            offline = False

            def verify(raw, _now):
                key = raw.decode()
                date = NOW - timedelta(hours=1) if key == "older" else NOW
                return key, date, RELEASE, EMBEDDED

            async def fetch(url, limit):
                if offline:
                    raise aiohttp.ClientConnectionError("test")
                if url == CATALOG_URL:
                    return b"older" if previous else b"current"
                return json.dumps(EMBEDDED).encode()

            path = Path(tmp)
            cache = Catalog(path, fetch, verify, lambda: now)
            self.assertEqual((await cache.get())["status"], "fresh")
            previous, now = True, NOW + timedelta(minutes=31)
            denied = await cache.get()
            self.assertEqual((denied["status"], denied["snapshot"]), ("error", "current"))
            previous, offline, now = False, True, NOW + timedelta(days=2)
            restart = await Catalog(path, fetch, verify, lambda: now).get()
            self.assertEqual((restart["status"], restart["stale"], restart["snapshot"]), ("offline", True, "current"))
            self.assertIn(FILE, restart["apps"])

    async def test_removed_mismatch_flags_compatibility_and_variants(self):
        data = {**EMBEDDED, "removed": [{"files": [FILE]}]}
        self.assertEqual(rows_for(RELEASE, data, EMBEDDED), {})
        data = {**EMBEDDED, "apps": [{**ROW, "version": "9.0"}]}
        self.assertEqual(rows_for(RELEASE, data, EMBEDDED), {})
        row = INDEX[FILE]
        self.assertEqual(classify(row, DEVICE, {}, 1, {})[0], "unknown")
        self.assertEqual(classify(row, {**DEVICE, "tizen": "4.0"}, {}, 1, {SHA: DEVICE})[0], "incompatible")
        self.assertEqual(classify({**row, "flags": ["root"]}, DEVICE, {}, 1, {SHA: DEVICE})[0], "unknown")
        self.assertEqual(classify({**row, "appId": "IF0phQzw47.ZinaTV", "packageId": "IF0phQzw47"},
                                  DEVICE, {}, 1, {SHA: DEVICE})[0], "unknown")
        older = {ROW["app_id"]: {"version": "1.1", "variant": None}}
        self.assertEqual(classify(row, DEVICE, older, 2, {SHA: DEVICE}), ("verified", "unknown"))
        self.assertEqual(classify(row, DEVICE, older, 1, {SHA: DEVICE}), ("verified", "available"))
        self.assertEqual(classify(row, DEVICE, {ROW["app_id"]: {"version": None}}, 1, {SHA: DEVICE})[1], "unknown")

    async def test_package_extraction_refuses_outside_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / FILE
            with ZipFile(path, "w") as archive:
                archive.writestr("../outside.txt", "no")
            with self.assertRaisesRegex(CommunityError, "unsafe-package-entry"):
                unpack(path, Path(tmp) / "target")
            self.assertFalse((Path(tmp) / "outside.txt").exists())


class Source:
    def __init__(self):
        self.online = True
        self.corrupt = False

    async def get(self):
        return {"status": "fresh" if self.online else "offline", "snapshot": "test", "apps": INDEX}

    async def fetch(self, url, count, sink, digest):
        if self.corrupt:
            raise CommunityError("package-hash")
        if count != len(PAYLOAD) or digest != SHA:
            raise AssertionError("wrong package")
        sink.write(PAYLOAD)


class Installer:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.reviewed = {SHA: DEVICE}
        self.apps = {}
        self.calls = 0
        self.confirm = True
        self.gate = asyncio.Event()
        self.gate.set()

    async def identify(self):
        return DEVICE

    async def inventory(self):
        return self.apps.copy()

    async def install(self, path, row, dispatch):
        await dispatch()
        self.calls += 1
        await self.gate.wait()
        if self.confirm:
            self.apps[row["appId"]] = {"version": row["version"]}


class JobTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.source, self.tools = Source(), Installer()
        with patch.dict("os.environ", {"COREVO_COMMUNITY_TV_ACCESS": "1"}):
            self.app = create_app(Config(Path(self.tmp.name), origin=ORIGIN, environment="stable",
                                         bootstrap_token="fixture_key_more_than_32_characters",
                                         community_tv_origin="https://tv.example.test"), FakeTV(),
                                  community_tools=self.tools, community_source=self.source)
        self.owner = await self.client()
        session, code = await self.call(self.owner, "POST", "/auth/setup", {
            "bootstrapToken": "fixture_key_more_than_32_characters", "username": "test-owner", "password": "fixture-test-only!",
        })
        self.assertEqual(code, 200)
        self.csrf = session["csrfToken"]

    async def client(self):
        # The first client owns the TestServer; a second client uses the same server.
        if not hasattr(self, "server"):
            self.server = TestServer(self.app)
            await self.server.start_server()
        client = aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True))
        self.addAsyncCleanup(client.close)
        return client

    async def asyncTearDown(self):
        await self.server.close()
        self.tmp.cleanup()

    async def call(self, client, method, path, data=None, csrf=None):
        headers = {"Host": "127.0.0.1:18888", "Origin": ORIGIN}
        if csrf:
            headers["X-CSRF-Token"] = csrf
        async with client.request(method, self.server.make_url("/api/v1" + path), headers=headers, json=data) as response:
            return await response.json(), response.status

    async def wait_result(self, status):
        for _ in range(30):
            index, _ = await self.call(self.owner, "GET", "/community")
            if index["jobs"] and index["jobs"][0]["status"] == status:
                return index["jobs"][0]
            await asyncio.sleep(0.02)
        self.fail(f"Job did not reach {status}")

    async def request_job(self):
        job, status = await self.call(self.owner, "POST", "/community/jobs", {
            "file": FILE, "snapshot": "test", "requestKey": "0" * 32,
        }, self.csrf)
        self.assertEqual(status, 202)
        return job

    async def approve(self, job):
        return await self.call(self.owner, "POST", f"/community/jobs/{job['id']}/approve", {}, self.csrf)

    async def test_separate_tv_origin_allows_only_token_authenticated_community_routes(self):
        token, status = await self.call(self.owner, "POST", "/tokens", {
            "name": "TV fixture", "scopes": ["read", "control"],
        }, self.csrf)
        self.assertEqual(status, 201)
        headers = {"Host": "tv.example.test", "Origin": "null"}
        index = self.server.make_url("/api/v1/community")
        async with self.owner.options(index, headers={**headers, "Access-Control-Request-Method": "GET"}) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], "null")
        async with self.owner.get(index, headers=headers) as response:
            self.assertEqual(response.status, 401)
        headers["Authorization"] = "Bearer " + token["token"]
        async with self.owner.get(index, headers=headers) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], "null")
        async with self.owner.get(index, headers={**headers, "Origin": ORIGIN}) as response:
            self.assertEqual(response.status, 421)
        async with self.owner.get(self.server.make_url("/api/v1/tokens"), headers=headers) as response:
            self.assertEqual(response.status, 421)
        async with self.owner.post(index / "jobs", headers=headers, json={
            "file": FILE, "snapshot": "test", "requestKey": "1" * 32,
        }) as response:
            self.assertEqual(response.status, 202)
            job = await response.json()
            self.assertEqual(job["status"], "waiting_approval")
        async with self.owner.post(index / "jobs" / job["id"] / "approve", headers=headers) as response:
            self.assertEqual(response.status, 421)
        self.assertEqual((await self.call(self.owner, "GET", "/community"))[1], 200)

    async def test_session_role_csrf_queue_and_readback(self):
        anonymous = await self.client()
        self.assertEqual((await self.call(anonymous, "GET", "/community"))[1], 401)
        self.assertEqual((await self.call(self.owner, "POST", "/community/jobs", {}))[1], 403)
        job = await self.request_job()
        self.assertEqual(job["status"], "waiting_approval")
        self.assertEqual((await self.request_job())["id"], job["id"])
        self.tools.gate.clear()
        accepted, code = await self.approve(job)
        self.assertEqual((code, accepted["status"]), (202, "installing"))
        await self.wait_result("installing")
        self.assertEqual((await self.approve(job))[0]["status"], "installing")
        self.tools.gate.set()
        await self.wait_result("installed")
        self.assertEqual(self.tools.calls, 1)
        invite, status = await self.call(self.owner, "POST", "/invites", {"role": "controller", "displayName": "Guest"}, self.csrf)
        self.assertEqual(status, 201)
        user, status = await self.call(anonymous, "POST", "/auth/redeem", {"token": invite["token"], "username":"guest-user",
                                                                           "password": "long-fixture-password"})
        self.assertEqual(status, 200)
        self.assertEqual((await self.call(anonymous, "POST", "/community/jobs", {}, user["csrfToken"]))[1], 403)

    async def test_mcp_queues_and_reads_job_but_cannot_approve(self):
        token, status = await self.call(self.owner, "POST", "/tokens", {"name": "MCP fixture", "scopes": ["read", "control"]},
                                        self.csrf)
        self.assertEqual(status, 201)
        headers = {"Host": "127.0.0.1:18888", "Authorization": "Bearer " + token["token"],
                   "Accept": "application/json, text/event-stream"}
        key = "c" * 32
        async def rpc(tool, args):
            async with self.owner.post(self.server.make_url("/api/v1/mcp"), headers=headers, json={
                "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args},
            }) as response:
                return (await response.json())["result"]["structuredContent"]
        job = await rpc("corevo_tv_install_job", {"file": FILE, "snapshot": "test", "request_key": key})
        self.assertEqual(job["status"], "waiting_approval")
        self.assertEqual((await rpc("corevo_operation", {"idempotency_key": key}))["id"], job["id"])
        self.assertEqual((await rpc("corevo_tv_install_status", {"job_id": job["id"]}))["status"], "waiting_approval")
        async with self.owner.post(self.server.make_url(f"/api/v1/community/jobs/{job['id']}/approve"),
                                   headers=headers, json={}) as response:
            self.assertEqual(response.status, 403)
        self.assertEqual(self.tools.calls, 0)

    async def test_hash_failure_and_missing_inventory_confirmation(self):
        for corrupt in (True, False):
            self.source.corrupt = corrupt
            self.tools.confirm = False
            current, code = await self.call(self.owner, "POST", "/community/jobs", {
                "file": FILE, "snapshot": "test", "requestKey": ("a" if corrupt else "b") * 32,
            }, self.csrf)
            self.assertEqual(code, 202)
            await self.call(self.owner, "POST", "/tv/lease", {"action": "acquire"}, self.csrf)
            await self.approve(current)
            failed = await self.wait_result("failed")
            self.assertEqual(failed["reason"], "preflight-failed" if corrupt else "check-inventory")
            self.assertEqual(self.tools.calls, 0 if corrupt else 1)

    async def test_unverified_inventory_never_offers_update(self):
        async def unavailable():
            raise CommunityError("inventory-unavailable")
        self.tools.identify = unavailable
        async def stale_vetro():
            state = await FakeTV().state()
            state["apps"] = [{"id": ROW["app_id"], "name": "Demo", "version": "1.0"}]
            return state
        self.app["api"].adapter.state = stale_vetro
        index, status = await self.call(self.owner, "GET", "/community")
        self.assertEqual(status, 200)
        self.assertEqual(index["inventoryStatus"], "unknown")
        self.assertEqual(index["apps"][0]["update"], "unknown")
        self.assertIs(index["apps"][0]["installed"], True)

    async def test_removed_snapshot_and_restart_do_not_dispatch(self):
        job = await self.request_job()
        self.source.online = False
        self.assertEqual((await self.approve(job))[1], 409)
        self.app["api"].store.finish_operation(job["id"], {**job, "status": "installing"})
        from server.community_routes import Community
        from server.app import fail, body
        Community(self.app["api"], fail, body, self.tools, self.source)
        after = await self.wait_result("failed")
        self.assertEqual(after["reason"], "server-restarted-check-inventory")
        self.assertEqual(self.tools.calls, 0)


class WindowsTransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_worker_authenticates_stages_and_checks_package_before_dispatch(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            ip, key = "192.168.1.20", "d" * 64
            token = root / "token"
            token.write_text(key, encoding="ascii")
            package = root / "fixture.wgt"
            row = dict(INDEX[FILE])
            manifest = ('<widget xmlns="http://www.w3.org/ns/widgets" xmlns:t="http://tizen.org/ns/widgets" version="1.2">'
                        '<t:application id="ExampleAbc.demo" package="ExampleAbc" required_version="5.0"/>'
                        '</widget>')
            with ZipFile(package, "w") as archive:
                archive.writestr("config.xml", manifest)
            row["sha256"] = hashlib.sha256(package.read_bytes()).hexdigest()
            tools = WindowsTools({"tvIp": ip, "model": DEVICE["model"], "tizen": "6.0", "firmware": DEVICE["firmware"],
                                  "verifiedAt": datetime.now(timezone.utc).isoformat(), "windowsTokenFile": str(token),
                                  "duidSha256": hashlib.sha256(b"fixture-duid").hexdigest(),
                                  "localPackage": {"file": package.name, "sha256": row["sha256"]}}, f"http://{ip}:8099")
            self.assertEqual(tools.local_package["appId"], row["appId"])
            app = aiohttp.web.Application()
            app.router.add_get("/worker", tools.connect)
            actions = []
            async def dispatch():
                actions.append("approved")
            async def cli(_path, action, *args, **kwargs):
                if action == "--version":
                    return CLI_VERSION.encode()
                if action == "tv":
                    reply = {"ok": True, "duid": "fixture-duid", "tizenVersion": "6.0"}
                elif action == "install":
                    actions.append("install")
                    self.assertIn("--own-id", args)
                    reply = {"ok": True, "appId": row["appId"], "packageId": row["packageId"]}
                else:
                    reply = {"ok": True, "tv": ip, "apps": [{"appId": row["appId"], "version": "1.2"}]}
                return json.dumps(reply).encode()
            async with TestServer(app) as server, aiohttp.ClientSession() as client:
                with self.assertRaises(aiohttp.WSServerHandshakeError) as rejected:
                    await client.ws_connect(server.make_url("/worker"))
                self.assertEqual(rejected.exception.status, 401)
                with patch("server.windows_install_worker.run", side_effect=cli):
                    async with client.ws_connect(server.make_url("/worker"), headers={"Authorization": "Bearer " + key}) as socket:
                        worker = asyncio.create_task(serve(socket, "fixture-cli", ip))
                        try:
                            self.assertEqual(await tools.identify(), DEVICE)
                            with self.assertRaises(CommunityError):
                                await tools.install(package, {**row, "sha256": "0" * 64}, dispatch)
                            self.assertEqual(actions, [])
                            await tools.install(package, row, dispatch)
                            self.assertEqual(actions, ["approved", "install"])
                            self.assertEqual((await tools.inventory())[row["appId"]]["version"], "1.2")
                        finally:
                            await socket.close()
                            await worker
