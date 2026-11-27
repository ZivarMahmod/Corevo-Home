import asyncio
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import aiohttp
from aiohttp.test_utils import TestClient, TestServer

from server.app import create_app
from server.adapter import VetroAdapter
from server.config import Config
from server.tests.test_api import FakeTV


class MCPReadTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="corevo-mcp-http-")
        self.tv = FakeTV()
        self.config = Config(data_dir=Path(self.temp.name), environment="stable", bootstrap_token="b" * 48)
        self.http = TestClient(TestServer(create_app(self.config, adapter=self.tv)), cookie_jar=aiohttp.CookieJar(unsafe=True))
        await self.http.start_server()
        self.config.origin = str(self.http.make_url("/")).rstrip("/")
        self.session_headers = {"Origin": self.config.origin}
        response = await self.http.post("/api/v1/auth/setup", headers=self.session_headers,
            json={"bootstrapToken": "b" * 48, "username": "owner", "password": "fixture-owner-password"})
        self.assertEqual(response.status, 200)
        self.session_headers["X-CSRF-Token"] = (await response.json())["csrfToken"]
        response = await self.http.post("/api/v1/tokens", headers=self.session_headers,
            json={"name": "Corevo MCP reader", "scopes": ["read"], "expiresInDays": 1})
        self.assertEqual(response.status, 201)
        token = await response.json()
        self.token_id = token["id"]
        self.headers = {"Authorization": "Bearer " + token["token"], "Accept": "application/json, text/event-stream",
                        "MCP-Protocol-Version": "2025-06-18"}

    async def asyncTearDown(self):
        await self.http.close()
        self.temp.cleanup()

    async def rpc(self, method, params=None, headers=None, request_id=1):
        response = await self.http.post("/api/v1/mcp", json={"jsonrpc": "2.0", "id": request_id,
            "method": method, "params": params or {}}, headers=self.headers if headers is None else headers)
        value = await response.json() if response.content_type == "application/json" else await response.read()
        return response.status, value

    async def call_tool(self, name, arguments=None, headers=None):
        return await self.rpc("tools/call", {"name": name, "arguments": arguments or {}}, headers)

    async def test_http_handshake_notifications_and_read_tools(self):
        code, value = await self.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                                   "clientInfo": {"name": "test-client", "version": "1"}})
        self.assertEqual(code, 200)
        self.assertEqual(value["result"]["protocolVersion"], "2025-06-18")
        response = await self.http.post("/api/v1/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"}, headers=self.headers)
        self.assertEqual(response.status, 202)
        self.assertEqual(await response.read(), b"")
        code, value = await self.rpc("tools/list")
        self.assertEqual(code, 200)
        self.assertEqual(len(value["result"]["tools"]), 9)
        self.assertTrue(all(t["annotations"]["readOnlyHint"] for t in value["result"]["tools"]))
        response = await self.http.get("/api/v1/mcp", headers=self.headers)
        self.assertEqual(response.status, 405)
        self.assertEqual(response.headers["Allow"], "POST")

    async def test_reads_use_real_api_state_without_acquiring_or_commanding(self):
        with patch.dict("os.environ", {"COREVO_BUILD_REVISION": "a" * 40}):
            code, value = await self.call_tool("corevo_service_status")
            self.assertEqual(code, 200)
            self.assertEqual(value["result"]["structuredContent"]["declaredBuildRevision"], "a" * 40)
            self.assertFalse(value["result"]["structuredContent"]["buildIdentityVerifiedOnHost"])
        for name in ("corevo_tv_status", "corevo_apps", "corevo_media_status", "corevo_profile"):
            code, value = await self.call_tool(name)
            self.assertEqual(code, 200)
            self.assertFalse(value["result"]["isError"])
        _, value = await self.call_tool("corevo_apps")
        self.assertEqual(value["result"]["structuredContent"]["apps"][1]["id"], "Test.App")
        self.assertEqual(self.tv.commands, [])
        self.assertIsNone(self.http.app["api"].lease)

    async def test_write_names_and_unbounded_parameters_cannot_dispatch(self):
        for name, arguments in (("corevo_key", {"key": "home"}), ("corevo_control_acquire", {}),
                                ("corevo_launch", {"app_id": "Test.App"}), ("corevo_tv_status", {"url": "http://other"}),
                                ([], {}), ("corevo_operation", {"idempotency_key": "../other"})):
            code, value = await self.rpc("tools/call", {"name": name, "arguments": arguments})
            self.assertEqual(code, 200)
            self.assertEqual(value["error"]["code"], -32602)
        self.assertEqual(self.tv.commands, [])
        self.assertIsNone(self.http.app["api"].lease)

    async def test_owner_controls_directly_with_revision_and_journal(self):
        reply = await self.http.post("/api/v1/tokens", headers=self.session_headers,
            json={"name": "owner control", "scopes": ["read", "control"]})
        token = (await reply.json())["token"]
        headers = {**self.headers, "Authorization": "Bearer " + token}
        _, listing = await self.rpc("tools/list", headers=headers)
        self.assertIn("corevo_key", {tool["name"] for tool in listing["result"]["tools"]})
        _, state = await self.call_tool("corevo_tv_status", headers=headers)
        args = {"key": "up", "expected_revision": state["result"]["structuredContent"]["revision"],
                "idempotency_key": "owner-key-test-123"}
        self.assertIsNone(self.http.app["api"].lease)
        for _ in range(2):
            _, write = await self.call_tool("corevo_key", args, headers)
            self.assertEqual(write["result"]["structuredContent"]["status"], "submitted")
        self.assertEqual(len(self.tv.commands), 1)
        self.http.app["api"].store.db.execute("UPDATE users SET role='controller'")
        _, denied = await self.call_tool("corevo_key", args, headers)
        self.assertEqual(denied["error"]["code"], -32602)

    async def test_diagnostics_limits_native_fields_and_reads_relay(self):
        from unittest.mock import AsyncMock

        api = self.http.app["api"]
        self.config.tv_fingerprint = hashlib.sha256(b"fixture-device").hexdigest()
        api.adapter = VetroAdapter(self.config)
        api.adapter.request = AsyncMock(side_effect=[
            {"device": {"duid": "fixture-device", "modelName": "fixture-tv",
                        "developerIP": "127.0.0.1", "wifiMac": "private"}},
            {"ok": True, "relay": {"listening": True, "allow": ["private"]}},
        ])
        _, reply = await self.call_tool("corevo_tv_diagnostics")
        data = reply["result"]["structuredContent"]
        self.assertEqual(data["identity"]["developerIP"], "127.0.0.1")
        self.assertEqual(data["identity"]["freshness"], "live")
        self.assertNotIn("duid", data["identity"])
        self.assertNotIn("wifiMac", data["identity"])
        self.assertTrue(data["relay"]["listening"])
        self.assertNotIn("allow", data["relay"])
        api.adapter.request.assert_awaited_with("/relay", native=True, port=8077)

    async def test_setting_readback_is_journaled_and_range_checked(self):
        from unittest.mock import AsyncMock

        reply = await self.http.post("/api/v1/tokens", headers=self.session_headers,
            json={"name": "owner settings", "scopes": ["read", "control"]})
        headers = {**self.headers, "Authorization": "Bearer " + (await reply.json())["token"]}
        _, lease = await self.call_tool("corevo_control_acquire", headers=headers)
        self.assertTrue(lease["result"]["structuredContent"]["mine"])
        _, state = await self.call_tool("corevo_tv_status", headers=headers)
        args = {"setting": "contrast", "expected": 12, "value": 13,
                "expected_revision": state["result"]["structuredContent"]["revision"],
                "idempotency_key": "owner-setting-test-123"}
        readback = {"setting": "contrast", "previous": 12, "value": 13}
        self.tv.command = AsyncMock(return_value={"status": "verified", "readback": readback})
        _, invalid = await self.call_tool("corevo_tv_setting_set", {**args, "setting": "sharpness", "value": 21}, headers)
        self.assertEqual(invalid["result"]["structuredContent"]["error"]["code"], "unsupported-setting")
        self.tv.command.assert_not_awaited()
        _, write = await self.call_tool("corevo_tv_setting_set", args, headers)
        self.assertEqual(write["result"]["structuredContent"]["readback"], readback)
        _, receipt = await self.call_tool("corevo_operation", {"idempotency_key": args["idempotency_key"]}, headers)
        self.assertEqual(receipt["result"]["structuredContent"]["readback"], readback)

    async def test_origin_host_session_and_revoked_token_are_denied(self):
        for headers, expected in (({**self.headers, "Origin": "http://unrelated.invalid"}, 403),
                                  ({**self.headers, "Host": "unrelated.invalid"}, 421),
                                  ({**self.session_headers, "Accept": "application/json, text/event-stream"}, 403)):
            code, _ = await self.rpc("tools/list", headers=headers)
            self.assertEqual(code, expected)
        response = await self.http.delete("/api/v1/tokens/" + self.token_id, headers=self.session_headers)
        self.assertEqual(response.status, 200)
        # Include Origin so the anonymous request reaches the authentication gate.
        code, _ = await self.rpc("tools/list", headers={**self.headers, "Origin": self.config.origin})
        self.assertEqual(code, 401)  # old cookie cannot replace a rejected bearer token
        self.assertEqual(self.tv.commands, [])

    async def test_profiles_and_existing_receipts_are_scoped_to_owner(self):
        response = await self.http.put("/api/v1/profile", headers=self.session_headers,
            json={"baseRevision": "0", "preferences": {"favorites": ["Test.App"]}})
        self.assertEqual(response.status, 200)
        _, value = await self.call_tool("corevo_profile")
        self.assertEqual(value["result"]["structuredContent"]["preferences"]["favorites"], ["Test.App"])
        response = await self.http.post("/api/v1/tv/lease", headers=self.session_headers, json={"action": "acquire"})
        self.assertEqual(response.status, 200)
        state = await (await self.http.get("/api/v1/tv/state")).json()
        key = "mcp-existing-operation-001"
        response = await self.http.post("/api/v1/tv/command", headers=self.session_headers,
            json={"action": "key", "key": "up", "expectedRevision": state["revision"], "idempotencyKey": key})
        self.assertEqual(response.status, 202)
        code, value = await self.call_tool("corevo_operation", {"idempotency_key": key})
        self.assertEqual(code, 200)
        self.assertEqual(value["result"]["structuredContent"]["status"], "submitted")
        self.assertEqual(len(self.tv.commands), 1)
        # Same receipt key belonging to another actor is not disclosed.
        self.http.app["api"].store.db.execute("UPDATE operations SET user_id=? WHERE request_key=?", ("other-test-user", key))
        _, value = await self.call_tool("corevo_operation", {"idempotency_key": key})
        self.assertTrue(value["result"]["isError"])
        self.assertEqual(value["result"]["structuredContent"]["error"]["code"], "operation-not-found")
        self.assertEqual(len(self.tv.commands), 1)

    async def test_revocation_during_slow_read_does_not_release_late_data(self):
        entered, release = asyncio.Event(), asyncio.Event()
        original = self.tv.state
        async def slow_state():
            entered.set()
            await release.wait()
            return await original()
        self.tv.state = slow_state
        task = asyncio.create_task(self.call_tool("corevo_tv_status"))
        await asyncio.wait_for(entered.wait(), 2)
        response = await self.http.delete("/api/v1/tokens/" + self.token_id, headers=self.session_headers)
        self.assertEqual(response.status, 200)
        release.set()
        code, value = await asyncio.wait_for(task, 2)
        self.assertEqual(code, 401)
        self.assertNotIn("result", value)

    async def test_malformed_http_rpc_is_bounded(self):
        for payload in ([{"jsonrpc": "2.0", "id": 1, "method": "ping"}],
                        {"jsonrpc": "2.0", "id": True, "method": "ping"},
                        {"jsonrpc": "2.0", "id": 1, "method": "ping", "params": []}):
            response = await self.http.post("/api/v1/mcp", json=payload, headers=self.headers)
            self.assertEqual(response.status, 400)
        code, _ = await self.rpc("ping", headers={**self.headers, "Accept": "application/json"})
        self.assertEqual(code, 406)
        code, _ = await self.rpc("ping", headers={**self.headers, "MCP-Protocol-Version": "not-a-version"})
        self.assertEqual(code, 400)
        response = await self.http.post("/api/v1/mcp", data='{"jsonrpc":"2.0","id":1,"id":2,"method":"ping"}',
                                       headers={**self.headers, "Content-Type": "application/json"})
        self.assertEqual(response.status, 400)

    async def test_request_metadata_is_accepted_without_widening_tool_arguments(self):
        for method, params in (("ping", {}), ("tools/list", {}),
                               ("tools/call", {"name": "corevo_service_status", "arguments": {}})):
            code, value = await self.rpc(method, {**params, "_meta": {"progressToken": "review-2"}})
            self.assertEqual(code, 200)
            self.assertIn("result", value)
        code, value = await self.rpc("tools/list", {"_meta": ["invalid"]})
        self.assertEqual(code, 400)
        self.assertEqual(value["error"]["code"], -32602)
        _, value = await self.call_tool("corevo_service_status", {"_meta": {"url": "http://other"}})
        self.assertEqual(value["error"]["code"], -32602)
        self.assertEqual(self.tv.commands, [])
        self.assertIsNone(self.http.app["api"].lease)
