"""Exercise the real Vetro HTTP transport against loopback fixture services only."""
import hashlib
from pathlib import Path
import unittest

from aiohttp import web
from aiohttp.test_utils import TestServer

from server.adapter import AdapterError, VetroAdapter
from server.config import Config
from server.store import now_ms


class AdapterTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.requests = []
        self.serial = "fixture-native-id"
        self.model = "FixtureModel"
        self.foreground = "GarageHome.launcher"
        self.control_error = None
        self.native_auth = None
        self.redirect = False
        self.invalid_json = False
        self.boot = "00000000-0000-4000-8000-000000000001"
        app = web.Application()

        async def endpoint(request):
            self.requests.append((request.method, request.path))
            if request.path == "/api/v2/":
                self.native_auth = request.headers.get("Authorization")
                return web.json_response({"device": {"modelName": self.model, "duid": self.serial}})
            if request.headers.get("Authorization") != "Bearer " + "a" * 64:
                return web.json_response({"error": "unauthorized"}, status=401)
            if self.redirect:
                return web.Response(status=302, headers={"Location": "http://192.0.2.99/must-not-be-contacted"})
            if self.invalid_json:
                return web.Response(body=b"not JSON", content_type="application/json")
            if request.path == "/corevo/r3/context":
                return web.json_response({"status": "fresh", "model": self.model, "powerState": "on", "bootId": self.boot,
                                          "foreground": self.foreground, "partialAppId": "", "sourceType": -1,
                                          "sampleAt": now_ms(), "revision": "fixture-context"})
            if request.path == "/apps":
                return web.json_response({"apps": [
                    {"appId": "GarageHome.launcher", "show": True, "disabled": False, "component": "uiapp", "name": "Home"},
                    {"appId": "Test.App", "show": True, "disabled": False, "component": "uiapp", "name": "Test"},
                    {"appId": "Hidden.Service", "show": False, "disabled": False, "component": "svcapp"},
                    {"appId": "Disabled.App", "show": True, "disabled": True, "component": "uiapp"}]})
            if request.path == "/control":
                if request.method == "GET":
                    return web.json_response({"keys": ["Up", "Down", "Return", "XF86Back"]})
                if self.control_error:
                    return web.json_response({"status": "outcome_unknown"}, status=self.control_error)
                data = await request.json()
                if data.get("key") not in {"Up", "Down", "Return", "XF86Back"}:
                    return web.json_response({"error": "unsupported"}, status=422)
                return web.json_response({"ok": True})
            if request.path == "/apps/launch":
                data = await request.json()
                self.foreground = data["appId"]
                return web.json_response({"ok": True, "sent": 1})
            return web.json_response({"error": "not found"}, status=404)

        app.router.add_route("*", "/{path:.*}", endpoint)
        self.server = TestServer(app)
        await self.server.start_server()
        # Direct adapter construction intentionally uses loopback for the fixture. The
        # deployment Config.validate() rejects loopback TV targets before create_app.
        self.config = Config(Path("/tmp/not-used"), environment="stable", vetro_url=str(self.server.make_url("")).rstrip("/"),
                             vetro_token="a" * 64, native_port=self.server.port,
                             tv_fingerprint=hashlib.sha256(self.serial.encode()).hexdigest())
        self.adapter = VetroAdapter(self.config)

    async def asyncTearDown(self):
        await self.adapter.close()
        await self.server.close()

    async def test_verified_identity_real_inventory_and_capability_restriction(self):
        state = await self.adapter.state()
        self.assertTrue(state["connected"])
        self.assertEqual(state["model"], "FixtureModel")
        self.assertEqual({row["id"] for row in state["apps"]}, {"GarageHome.launcher", "Test.App"})
        self.assertEqual(set(state["capabilities"]["keys"]), {"up", "down", "ok", "back", "home"})
        self.assertFalse(state["capabilities"]["pointer"])
        self.assertIsNone(self.native_auth, "Vetro secret must not go to the native discovery endpoint")

    async def test_same_ip_wrong_identity_rejected(self):
        self.serial = "different-device"
        with self.assertRaises(AdapterError) as raised:
            await self.adapter.state()
        self.assertEqual(raised.exception.code, "tv-identity-mismatch")

    async def test_optional_model_pin_is_enforced(self):
        self.config.tv_model = "OtherModel"
        with self.assertRaises(AdapterError) as raised:
            await self.adapter.state()
        self.assertEqual(raised.exception.code, "tv-identity-mismatch")

    async def test_app_launch_readback_and_key_submission(self):
        await self.adapter.state()
        self.assertEqual((await self.adapter.command({"action": "launch", "appId": "Test.App"}))["status"], "verified")
        self.assertEqual((await self.adapter.command({"action": "key", "key": "ok"}))["status"], "submitted")
        self.assertFalse(any(path == "/exec" for _method, path in self.requests))

    async def test_no_redirect_and_no_success_on_invalid_json(self):
        self.redirect = True
        with self.assertRaises(AdapterError):
            await self.adapter.request("/apps")
        self.redirect = False
        self.invalid_json = True
        with self.assertRaises(AdapterError):
            await self.adapter.request("/apps")

    async def test_uncertain_write_is_never_retried_by_adapter(self):
        self.control_error = 503
        with self.assertRaises(AdapterError) as raised:
            await self.adapter.command({"action": "key", "key": "ok"})
        self.assertTrue(raised.exception.ambiguous)
        self.assertEqual(self.requests.count(("POST", "/control")), 1)


if __name__ == "__main__":
    unittest.main()
