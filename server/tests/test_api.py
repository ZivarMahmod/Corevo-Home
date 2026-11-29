import asyncio
import json
import os
from pathlib import Path
import tempfile
import unittest

import aiohttp
from aiohttp.test_utils import TestServer

from server.adapter import AdapterError, DisconnectedAdapter
from server.app import create_app
from server.config import Config
from server.store import digest, now_ms


ORIGIN = "http://127.0.0.1:18888"
BOOTSTRAP = "test_bootstrap_secret_with_more_than_32_characters"
PASSWORD = "synthetic-correct horse battery for tests"


class FakeTV:
    def __init__(self):
        self.commands = []
        self.revision = 0
        self.foreground = "GarageHome.launcher"
        self.connected = True
        self.ambiguous = False
        self.slow = None
        self.context_revision = "c" * 32
        self.setting_contexts = []

    async def state(self):
        return {"connected": self.connected, "model": "fixture-tv", "foreground": self.foreground, "source": -1,
                "revision": str(self.revision), "contextRevision": self.context_revision,
                "apps": [{"id": "GarageHome.launcher", "name": "Home"}, {"id": "Test.App", "name": "Test app"}],
                "capabilities": {"keys": ["up", "down", "left", "right", "ok", "back", "home", "vol-up", "vol-down", "play", "pause", "mute"],
                                 "launch": True, "pointer": False, "text": False, "stream": False}}

    async def command(self, command, *, context_revision=None):
        self.commands.append(command)
        if command["action"] == "setting":
            self.setting_contexts.append(context_revision)
        if self.slow:
            await self.slow.wait()
        self.revision += 1
        if self.ambiguous:
            raise AdapterError("fixture-timeout-after-dispatch", ambiguous=True)
        if command["action"] == "launch":
            self.foreground = command["appId"]
            return {"status": "verified"}
        return {"status": "submitted"}

    async def close(self):
        pass


class APITests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="corevo-r5-test-")
        self.directory = Path(self.temp.name)
        self.web_dir = self.directory / "web"
        self.web_dir.mkdir()
        (self.web_dir / "index.html").write_text("<!doctype html><title>Local test only</title>")
        self.hls_dir = self.directory / "hls"
        self.hls_dir.mkdir()
        self.config = Config(data_dir=self.directory / "data", origin=ORIGIN, environment="stable",
                             bootstrap_token=BOOTSTRAP, web_dir=self.web_dir, hls_dir=self.hls_dir)
        self.tv = FakeTV()
        self.app = create_app(self.config, self.tv)
        self.server = TestServer(self.app)
        await self.server.start_server()
        self.clients = []
        self.owner = self.client()
        code, self.owner_session = await self.call(self.owner, "POST", "/auth/setup", {
            "bootstrapToken": BOOTSTRAP, "username": "owner", "password": PASSWORD, "displayName": "Ägare"})
        self.assertEqual(code, 200)

    async def asyncTearDown(self):
        for client in self.clients:
            await client.close()
        await self.server.close()
        self.temp.cleanup()

    def client(self):
        client = aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True))
        self.clients.append(client)
        return client

    async def call(self, client, method, path, payload=None, auth=None, headers=None, raw=None):
        outgoing = {"Host": "127.0.0.1:18888", "Origin": ORIGIN}
        if auth:
            outgoing["X-CSRF-Token"] = auth["csrfToken"]
        if headers:
            outgoing.update(headers)
        outgoing = {key: value for key, value in outgoing.items() if value is not None}
        url = self.server.make_url(path if path.startswith("/api/") or path in {"/", "/healthz"} else "/api/v1" + path)
        kwargs = {"json": payload} if raw is None else {"data": raw}
        async with client.request(method, url, headers=outgoing, **kwargs) as response:
            if response.content_type == "application/json":
                return response.status, await response.json()
            return response.status, await response.read()

    async def member(self, username, role):
        code, invite = await self.call(self.owner, "POST", "/invites", {"role": role, "displayName": username}, self.owner_session)
        self.assertEqual(code, 201)
        client = self.client()
        code, account = await self.call(client, "POST", "/auth/redeem", {
            "token": invite["token"], "username": username, "password": PASSWORD})
        self.assertEqual(code, 200)
        return client, account, invite

    async def lease(self, client=None, session=None):
        client, session = client or self.owner, session or self.owner_session
        code, lease = await self.call(client, "POST", "/tv/lease", {"action": "acquire"}, session)
        self.assertEqual(code, 200)
        self.assertTrue(lease["mine"])
        code, state = await self.call(client, "GET", "/tv/state")
        self.assertEqual(code, 200)
        return state

    async def test_bootstrap_once_and_unauthenticated_boundaries(self):
        stranger = self.client()
        code, session = await self.call(stranger, "GET", "/session")
        self.assertEqual(code, 200)
        self.assertFalse(session["authenticated"])
        self.assertFalse(session["setupRequired"])
        for path in ("/users", "/profile", "/tv/state", "/media/config"):
            self.assertEqual((await self.call(stranger, "GET", path))[0], 401)
        self.assertEqual((await self.call(stranger, "POST", "/auth/setup", {
            "bootstrapToken": "wrong", "username": "other", "password": PASSWORD}))[0], 403)
        self.assertEqual((await self.call(stranger, "POST", "/auth/setup", {
            "bootstrapToken": BOOTSTRAP, "username": "other", "password": PASSWORD}))[0], 409)

    async def test_csrf_origin_host_and_no_token_leak_in_session(self):
        self.assertEqual((await self.call(self.owner, "POST", "/invites", {"role": "viewer"}))[0], 403)
        self.assertEqual((await self.call(self.owner, "POST", "/invites", {"role": "viewer"}, self.owner_session,
                                          {"Origin": "https://evil.invalid"}))[0], 403)
        self.assertEqual((await self.call(self.owner, "POST", "/invites", {"role": "viewer"}, self.owner_session,
                                          {"Origin": None}))[0], 403)
        self.assertEqual((await self.call(self.owner, "GET", "/session", headers={"Host": "evil.invalid"}))[0], 421)
        code, data = await self.call(self.owner, "GET", "/session")
        self.assertEqual(code, 200)
        self.assertNotIn("password", data["user"])
        self.assertNotIn(BOOTSTRAP, json.dumps(data))

    async def test_configured_default_port_matches_canonical_browser_origin(self):
        # Browsers omit :443 from Origin and Host, even when the operator
        # supplied it explicitly in a reverse-proxy configuration.
        self.config.origin = "https://Remote.Example:443"
        self.config.validate()
        code, _invite = await self.call(self.owner, "POST", "/invites", {"role": "viewer"}, self.owner_session,
                                        {"Host": "remote.example", "Origin": "https://remote.example"})
        self.assertEqual(code, 201)

    async def test_invite_single_use_role_and_revocation(self):
        viewer, account, invite = await self.member("viewer", "viewer")
        self.assertEqual(account["user"]["role"], "viewer")
        stranger = self.client()
        self.assertEqual((await self.call(stranger, "POST", "/auth/redeem", {
            "token": invite["token"], "username": "another", "password": PASSWORD}))[0], 403)
        self.assertEqual((await self.call(viewer, "GET", "/users"))[0], 403)
        self.assertEqual((await self.call(viewer, "POST", "/tv/lease", {"action": "acquire"}, account))[0], 403)
        code, invitation = await self.call(self.owner, "POST", "/invites", {"role": "controller"}, self.owner_session)
        self.assertEqual(code, 201)
        self.assertEqual((await self.call(self.owner, "DELETE", "/invites/" + invitation["id"], auth=self.owner_session))[0], 200)
        self.assertEqual((await self.call(stranger, "POST", "/auth/redeem", {
            "token": invitation["token"], "username": "another", "password": PASSWORD}))[0], 403)

    async def test_personal_profiles_conflicts_and_no_tv_mutation(self):
        viewer, account, _invite = await self.member("viewer", "viewer")
        update = {"baseRevision": "0", "preferences": {"favorites": ["Test.App"], "sort": "name", "theme": "light", "layout": "compact"}}
        code, profile = await self.call(viewer, "PUT", "/profile", update, account)
        self.assertEqual(code, 200)
        self.assertEqual(profile["revision"], "1")
        self.assertEqual((await self.call(viewer, "PUT", "/profile", update, account))[0], 409)
        _code, owner_profile = await self.call(self.owner, "GET", "/profile")
        self.assertEqual(owner_profile["preferences"]["favorites"], [])
        self.assertEqual(self.tv.commands, [])

    async def test_scope_exactness_tokens_cannot_admin_or_mint(self):
        code, minted = await self.call(self.owner, "POST", "/tokens", {"name": "read-only MCP", "scopes": ["read"], "expiresInDays": 1}, self.owner_session)
        self.assertEqual(code, 201)
        bearer = {"Authorization": "Bearer " + minted["token"], "Origin": None}
        machine = self.client()
        self.assertEqual((await self.call(machine, "GET", "/tv/state", headers=bearer))[0], 200)
        self.assertEqual((await self.call(machine, "POST", "/tv/lease", {"action": "acquire"}, headers=bearer))[0], 403)
        self.assertEqual((await self.call(machine, "GET", "/users", headers=bearer))[0], 403)
        self.assertEqual((await self.call(machine, "POST", "/tokens", {"name": "escalation", "scopes": ["control"]}, headers=bearer))[0], 403)
        _code, listing = await self.call(self.owner, "GET", "/tokens")
        self.assertNotIn(minted["token"], json.dumps(listing))
        self.assertEqual((await self.call(self.owner, "DELETE", "/tokens/" + minted["id"], auth=self.owner_session))[0], 200)
        self.assertEqual((await self.call(machine, "GET", "/tv/state", headers=bearer))[0], 401)

    async def test_viewer_cannot_issue_control_token(self):
        viewer, account, _invite = await self.member("viewer", "viewer")
        self.assertEqual((await self.call(viewer, "POST", "/tokens", {"name": "forbidden", "scopes": ["read", "control"]}, account))[0], 403)

    async def test_control_only_token_does_not_leak_read_state_and_receipts_are_actor_scoped(self):
        state = await self.lease()
        _code, minted = await self.call(self.owner, "POST", "/tokens", {"name": "control only", "scopes": ["control"]}, self.owner_session)
        machine = self.client()
        bearer = {"Authorization": "Bearer " + minted["token"], "Origin": None}
        self.assertEqual((await self.call(machine, "GET", "/tv/state", headers=bearer))[0], 403)
        command = {"action": "key", "key": "ok", "expectedRevision": state["revision"], "idempotencyKey": "exact-scope-00001"}
        code, receipt = await self.call(machine, "POST", "/tv/command", command, headers=bearer)
        self.assertEqual(code, 202)
        self.assertNotIn("state", receipt)
        self.assertEqual((await self.call(machine, "GET", "/tv/operations/by-key/" + command["idempotencyKey"], headers=bearer))[0], 403)
        code, recovered = await self.call(self.owner, "GET", "/tv/operations/by-key/" + command["idempotencyKey"])
        self.assertEqual(code, 200)
        self.assertEqual(recovered["operationId"], receipt["operationId"])
        other, _account, _invite = await self.member("other", "viewer")
        self.assertEqual((await self.call(other, "GET", "/tv/operations/" + receipt["operationId"]))[0], 404)

    async def test_explicit_owner_takeover_and_lease_expiry(self):
        control, account, _invite = await self.member("control", "controller")
        await self.lease(control, account)
        self.assertEqual((await self.call(self.owner, "POST", "/tv/lease", {"action": "acquire"}, self.owner_session))[0], 409)
        self.assertEqual((await self.call(self.owner, "POST", "/tv/lease", {"action": "acquire", "takeover": True}, self.owner_session))[0], 200)
        self.assertEqual((await self.call(control, "POST", "/tv/lease", {"action": "acquire", "takeover": True}, account))[0], 409)
        self.app["api"].lease["expiresAt"] = now_ms() - 1
        await self.lease(control, account)

    async def test_simultaneous_lease_acquires_cannot_silently_replace_the_winner(self):
        first, first_account, _ = await self.member("first", "controller")
        second, second_account, _ = await self.member("second", "controller")
        api = self.app["api"]
        original_state = api.physical_state
        both_reading, release_reads = asyncio.Event(), asyncio.Event()
        reads = 0

        async def gated_state(*args, **kwargs):
            nonlocal reads
            reads += 1
            if reads == 2:
                both_reading.set()
            await release_reads.wait()
            return await original_state(*args, **kwargs)

        api.physical_state = gated_state
        tasks = [asyncio.create_task(self.call(client, "POST", "/tv/lease", {"action": "acquire"}, account))
                 for client, account in ((first, first_account), (second, second_account))]
        try:
            # Both requests have observed the initially empty lease before the
            # asynchronous device read completes. Exactly one may commit it.
            await asyncio.wait_for(both_reading.wait(), 2)
            release_reads.set()
            responses = await asyncio.gather(*tasks)
            self.assertEqual(sorted(code for code, _ in responses), [200, 409])
            winner = next(data for code, data in responses if code == 200)
            loser = next(data for code, data in responses if code == 409)
            self.assertEqual(loser["error"]["code"], "lease-owned")
            self.assertEqual(api.lease["ownerId"], winner["ownerId"])
            self.assertEqual(self.tv.commands, [])
        finally:
            release_reads.set()
            await asyncio.gather(*tasks, return_exceptions=True)
            api.physical_state = original_state

    async def test_command_revision_idempotency_inventory_and_no_pointer_fake(self):
        state = await self.lease()
        body = {"action": "launch", "appId": "Test.App", "expectedRevision": state["revision"], "idempotencyKey": "launch-test-000001"}
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", {**body, "appId": "Injected.App"}, self.owner_session))[0], 422)
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", {**body, "expectedRevision": "f" * 64}, self.owner_session))[0], 409)
        code, receipt = await self.call(self.owner, "POST", "/tv/command", body, self.owner_session)
        self.assertEqual(code, 200)
        self.assertEqual(receipt["status"], "verified")
        self.assertEqual(len(self.tv.commands), 1)
        _code, repeated = await self.call(self.owner, "POST", "/tv/command", body, self.owner_session)
        self.assertTrue(repeated["deduplicated"])
        self.assertEqual(repeated["operationId"], receipt["operationId"])
        self.assertEqual(len(self.tv.commands), 1)
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", {**body, "appId": "GarageHome.launcher"}, self.owner_session))[0], 409)
        pointer = {"action": "pointer", "x": 0.5, "y": 0.5, "kind": "click", "expectedRevision": receipt["state"]["revision"], "idempotencyKey": "pointer-test-0001"}
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", pointer, self.owner_session))[0], 422)
        self.assertEqual(len(self.tv.commands), 1)

    async def test_ambiguous_dispatch_is_persisted_and_never_replayed(self):
        state = await self.lease()
        self.tv.ambiguous = True
        body = {"action": "key", "key": "ok", "expectedRevision": state["revision"], "idempotencyKey": "uncertain-test-0001"}
        code, receipt = await self.call(self.owner, "POST", "/tv/command", body, self.owner_session)
        self.assertEqual(code, 202)
        self.assertEqual(receipt["status"], "outcome_unknown")
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", body, self.owner_session))[1]["status"], "outcome_unknown")
        self.assertEqual(len(self.tv.commands), 1)
        row = self.app["api"].store.one("SELECT status FROM operations WHERE id=?", (receipt["operationId"],))
        self.assertEqual(row["status"], "outcome_unknown")

    async def test_setting_binds_internal_context_without_changing_public_epoch_or_body(self):
        store = self.app["api"].store
        state = (await self.call(self.owner, "GET", "/tv/state"))[1]
        self.assertEqual(state["revision"], digest("0:" + store.epoch()))
        self.assertEqual(state["contextRevision"], "c" * 32)
        body = {"action": "setting", "setting": "contrast", "expected": 12, "value": 13,
                "expectedRevision": state["revision"], "idempotencyKey": "picture-context-0001"}
        for extra in ("contextRevision", "context_revision"):
            code, _ = await self.call(self.owner, "POST", "/tv/command", {**body, extra: "d" * 32}, self.owner_session)
            self.assertEqual(code, 400)
        code, _ = await self.call(self.owner, "POST", "/tv/command", {**body, "expectedRevision": "c" * 32}, self.owner_session)
        self.assertEqual(code, 400)
        self.tv.context_revision = None
        code, _ = await self.call(self.owner, "POST", "/tv/command", body, self.owner_session)
        self.assertEqual(code, 503)
        self.assertEqual(self.tv.commands, [])
        self.assertEqual(store.one("SELECT count(*) AS n FROM operations")["n"], 0)
        self.tv.context_revision = "c" * 32
        before = store.epoch()
        code, receipt = await self.call(self.owner, "POST", "/tv/command", body, self.owner_session)
        self.assertEqual(code, 202)
        self.assertEqual(self.tv.commands, [body])
        self.assertEqual(self.tv.setting_contexts, ["c" * 32])
        self.assertNotEqual(store.epoch(), before)
        self.assertEqual(receipt["state"]["revision"], digest("1:" + store.epoch()))

    async def test_simultaneous_commands_do_not_queue_after_context_changes(self):
        state = await self.lease()
        self.tv.slow = asyncio.Event()
        first = {"action": "key", "key": "ok", "expectedRevision": state["revision"], "idempotencyKey": "parallel-one-0001"}
        task = asyncio.create_task(self.call(self.owner, "POST", "/tv/command", first, self.owner_session))
        for _ in range(100):
            if self.tv.commands:
                break
            await asyncio.sleep(0.005)
        second = {**first, "key": "down", "idempotencyKey": "parallel-two-0001"}
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", second, self.owner_session))[0], 409)
        self.tv.slow.set()
        await task
        self.assertEqual(len(self.tv.commands), 1)

    async def test_revoke_all_user_sessions_tokens_and_control(self):
        control, account, _invite = await self.member("control", "controller")
        await self.lease(control, account)
        _code, minted = await self.call(control, "POST", "/tokens", {"name": "phone", "scopes": ["read", "control"]}, account)
        self.assertEqual((await self.call(self.owner, "POST", "/users/" + account["user"]["id"] + "/revoke", auth=self.owner_session))[0], 200)
        self.assertFalse((await self.call(control, "GET", "/session"))[1]["authenticated"])
        self.assertEqual((await self.call(self.client(), "GET", "/tv/state", headers={"Authorization": "Bearer " + minted["token"]}))[0], 401)
        self.assertIsNone(self.app["api"].lease)

    async def test_delete_last_owner_denied_and_remove_member(self):
        self.assertEqual((await self.call(self.owner, "DELETE", "/users/" + self.owner_session["user"]["id"], auth=self.owner_session))[0], 409)
        viewer, account, _invite = await self.member("viewer", "viewer")
        self.assertEqual((await self.call(self.owner, "DELETE", "/users/" + account["user"]["id"], auth=self.owner_session))[0], 200)
        self.assertEqual((await self.call(viewer, "GET", "/profile"))[0], 401)

    async def test_logout_and_session_expiry(self):
        self.assertEqual((await self.call(self.owner, "POST", "/auth/logout", auth=self.owner_session))[0], 200)
        self.assertFalse((await self.call(self.owner, "GET", "/session"))[1]["authenticated"])
        code, _session = await self.call(self.owner, "POST", "/auth/login", {"username": "owner", "password": PASSWORD})
        self.assertEqual(code, 200)
        self.app["api"].store.db.execute("UPDATE sessions SET expires_at=0")
        self.assertEqual((await self.call(self.owner, "GET", "/profile"))[0], 401)

    async def test_login_throttling_and_bounded_untrusted_json(self):
        stranger = self.client()
        statuses = []
        for _ in range(14):
            statuses.append((await self.call(stranger, "POST", "/auth/login", {"username": "nosuchuser", "password": "bad"}))[0])
        self.assertIn(429, statuses)
        self.assertEqual((await self.call(self.owner, "POST", "/invites", {"role": []}, self.owner_session))[0], 400)
        self.assertEqual((await self.call(self.owner, "POST", "/tokens", {"name": "x", "scopes": [{}]}, self.owner_session))[0], 400)
        self.assertEqual((await self.call(self.owner, "POST", "/invites", auth=self.owner_session,
                                          headers={"Content-Type": "application/json"}, raw='{"role":"viewer","role":"owner"}'))[0], 400)
        self.assertEqual((await self.call(self.owner, "POST", "/invites", {"role": "viewer", "displayName": "x" * 40000}, self.owner_session))[0], 413)

    def make_media(self):
        (self.hls_dir / "seg00001.ts").write_bytes(b"real-source-fixture-segment")
        (self.hls_dir / "index.m3u8").write_text("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\nseg00001.ts\n")

    async def test_real_file_media_authentication_ranges_and_freshness(self):
        self.assertFalse((await self.call(self.owner, "GET", "/media/config"))[1]["available"])
        self.make_media()
        config = (await self.call(self.owner, "GET", "/media/config"))[1]
        self.assertTrue(config["available"])
        self.assertEqual((await self.call(self.client(), "GET", "/media/seg00001.ts"))[0], 401)
        code, segment = await self.call(self.owner, "GET", "/media/seg00001.ts", headers={"Range": "bytes=0-3"})
        self.assertEqual((code, segment), (206, b"real"))
        old = (now_ms() / 1000) - 120
        os.utime(self.hls_dir / "index.m3u8", (old, old))
        self.assertEqual((await self.call(self.owner, "GET", "/media/config"))[1]["reason"], "source-stale")
        self.assertEqual((await self.call(self.owner, "GET", "/media/index.m3u8"))[0], 503)

    async def test_media_denies_symlinks_external_playlists_and_missing_segments(self):
        secret = self.directory / "private.ts"
        secret.write_bytes(b"do not expose")
        (self.hls_dir / "secret.ts").symlink_to(secret)
        self.assertEqual((await self.call(self.owner, "GET", "/media/secret.ts"))[0], 404)
        (self.hls_dir / "index.m3u8").write_text("#EXTM3U\n#EXTINF:2,\nhttps://other.invalid/secret.ts\n")
        self.assertFalse((await self.call(self.owner, "GET", "/media/config"))[1]["available"])
        self.assertEqual((await self.call(self.owner, "GET", "/media/index.m3u8"))[0], 503)
        (self.hls_dir / "index.m3u8").write_text("#EXTM3U\n#EXTINF:2,\nmissing.ts\n")
        self.assertFalse((await self.call(self.owner, "GET", "/media/config"))[1]["available"])
        self.assertEqual((await self.call(self.owner, "GET", "/media/media-status.json"))[0], 404)

    async def test_disconnected_state_has_no_demo_capabilities_or_commands(self):
        self.app["api"].adapter = DisconnectedAdapter()
        code, state = await self.call(self.owner, "GET", "/tv/state")
        self.assertEqual(code, 200)
        self.assertFalse(state["connected"])
        self.assertEqual(state["apps"], [])
        self.assertEqual(state["capabilities"]["keys"], [])
        self.assertEqual((await self.call(self.owner, "POST", "/tv/lease", {"action": "acquire"}, self.owner_session))[0], 503)

    async def test_development_boundary_does_not_trust_adapter_capabilities(self):
        self.config.environment = "development"
        code, state = await self.call(self.owner, "GET", "/tv/state")
        self.assertEqual(code, 200)
        self.assertEqual(state["capabilities"]["keys"], [])
        self.assertFalse(state["capabilities"]["launch"])
        self.assertEqual((await self.call(self.owner, "POST", "/tv/lease", {"action": "acquire"}, self.owner_session))[0], 403)
        command = {"action": "key", "key": "ok", "expectedRevision": state["revision"], "idempotencyKey": "dev-denied-000001"}
        self.assertEqual((await self.call(self.owner, "POST", "/tv/command", command, self.owner_session))[0], 403)
        self.assertEqual(self.tv.commands, [])

    async def test_database_restart_preserves_profile_and_unresolved_journal(self):
        await self.call(self.owner, "PUT", "/profile", {"baseRevision": "0", "preferences": {"favorites": ["Test.App"]}}, self.owner_session)
        self.app["api"].store.db.execute("INSERT INTO operations VALUES(?,?,?,?,?,?,?)", (
            "interrupted", self.owner_session["user"]["id"], "restart-key-0001", "digest", "pending", "{}", now_ms()))
        await self.server.close()
        restarted = create_app(self.config, FakeTV())
        self.server = TestServer(restarted)
        await self.server.start_server()
        self.app = restarted
        code, account = await self.call(self.owner, "POST", "/auth/login", {"username": "owner", "password": PASSWORD})
        self.assertEqual(code, 200)
        self.assertEqual((await self.call(self.owner, "GET", "/profile"))[1]["preferences"]["favorites"], ["Test.App"])
        receipt = (await self.call(self.owner, "GET", "/tv/operations/interrupted"))[1]
        self.assertEqual(receipt["status"], "outcome_unknown")

    async def test_static_does_not_expose_sources_or_same_origin_preview(self):
        self.assertEqual((await self.call(self.client(), "GET", "/"))[0], 200)
        for path in ("/api/v1/preview/index.html", "/api/v1/server/app.py", "/api/v1/private.sqlite3"):
            self.assertEqual((await self.call(self.owner, "GET", path))[0], 404)


class ConfigTests(unittest.TestCase):
    def test_development_credentials_rejected_and_preview_is_separate(self):
        with self.assertRaisesRegex(ValueError, "Development"):
            Config(Path("/tmp/unused"), vetro_url="http://192.168.1.10:8099").validate()
        with self.assertRaisesRegex(ValueError, "separate"):
            Config(Path("/tmp/unused"), preview_url=ORIGIN).validate()
        with self.assertRaises(ValueError):
            Config(Path("/tmp/unused"), origin="https://example.invalid/path").validate()

    def test_mixed_environment_or_second_writer_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            config = Config(Path(directory) / "state", environment="stable")
            first = create_app(config, FakeTV())
            with self.assertRaisesRegex(RuntimeError, "One server"):
                create_app(config, FakeTV())
            first["api"].store.close()
            with self.assertRaisesRegex(ValueError, "separate data"):
                create_app(Config(Path(directory) / "state", environment="development"), FakeTV())


if __name__ == "__main__":
    unittest.main()
