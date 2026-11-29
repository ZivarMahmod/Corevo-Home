"""Exercise the real Vetro HTTP transport against loopback fixture services only."""
import asyncio
import hashlib
from pathlib import Path
import unittest

import aiohttp
from aiohttp import web
from aiohttp.test_utils import TestServer

from server.adapter import AdapterError, VetroAdapter
from server.config import Config
from server.store import now_ms


class VetroFixture:
    path = "/corevo/r3/settings"
    removed_settings = ("localDimming", "filmmakerAuto", "blurReduction", "judderReduction", "ledClearMotion", "hdmiBlackLevel")

    async def start(self):
        self.requests = []
        self.serial = "fixture-native-id"
        self.model = "FixtureModel"
        self.foreground = "GarageHome.launcher"
        self.control_error = None
        self.native_auth = None
        self.redirect = False
        self.invalid_json = False
        self.boot = "00000000-0000-4000-8000-000000000001"
        self.context_revision = "c" * 32
        self.state_context = None
        self.setting_context = None
        self.allow_write = False
        self.setting_value = 12
        self.setting_revision = "a" * 32
        self.get_override = None
        self.post_override = None
        self.before_read = None
        self.before_post = None
        self.picture_requests = []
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
                                          "sampleAt": now_ms(), "revision": self.context_revision, **(self.state_context or {})})
            if request.path == "/tv-settings" and request.method == "GET":
                rows = [{"id": "contrast", "group": "picture", "label": "Contrast", "value": 45, "writable": True}]
                rows.extend({"id": setting, "group": "advanced", "value": 2, "writable": True} for setting in self.removed_settings)
                return web.json_response({"ts": now_ms(), "items": rows, "network": {"interfaces": []}})
            if request.path == self.path:
                return await self.picture(request)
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

    async def picture(self, request):
        if request.method == "GET":
            self.picture_requests.append(("GET", request.path_qs, None))
            if self.before_read:
                await self.before_read()
            if self.get_override is not None:
                return web.json_response(self.get_override[1], status=self.get_override[0])
            return web.json_response(self.snapshot())
        data = await request.json()
        self.picture_requests.append(("POST", request.path_qs, data))
        if self.before_post:
            await self.before_post()
        if self.post_override is not None:
            return web.json_response(self.post_override[1], status=self.post_override[0])
        self.assert_payload(data)
        previous = self.setting_value
        self.setting_value = data["value"]
        self.setting_revision = "b" * 32
        return web.json_response({"status": "verified", "changed": previous != self.setting_value,
                                  "previous": previous, "value": self.setting_value, "revision": self.setting_revision,
                                  "context": {"revision": self.context_revision}})

    def assert_payload(self, data):
        assert data == {"id": "contrast", "value": data["value"], "revision": self.setting_revision}

    def snapshot(self):
        return {"status": "fresh", "context": {"revision": self.context_revision, **(self.setting_context or {})},
                "items": [{"id": "contrast", "value": self.setting_value, "min": 0, "max": 50, "step": 1,
                           "canRead": True, "canWrite": self.allow_write, "revision": self.setting_revision}]}

    async def close(self):
        await self.adapter.close()
        await self.server.close()


class AdapterTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tv = VetroFixture()
        await self.tv.start()
        self.addAsyncCleanup(self.tv.close)
        self.adapter = self.tv.adapter

    async def test_verified_identity_real_inventory_and_capability_restriction(self):
        state = await self.adapter.state()
        self.assertTrue(state["connected"])
        self.assertEqual(state["model"], "FixtureModel")
        self.assertEqual({row["id"] for row in state["apps"]}, {"GarageHome.launcher", "Test.App"})
        self.assertEqual(set(state["capabilities"]["keys"]), {"up", "down", "ok", "back", "home"})
        self.assertFalse(state["capabilities"]["pointer"])
        self.assertIsNone(self.tv.native_auth, "Vetro secret must not go to the native discovery endpoint")
        self.assertEqual(state["contextRevision"], "c" * 32)

    async def test_same_ip_wrong_identity_rejected(self):
        self.tv.serial = "different-device"
        with self.assertRaises(AdapterError) as raised:
            await self.adapter.state()
        self.assertEqual(raised.exception.code, "tv-identity-mismatch")

    async def test_optional_model_pin_is_enforced(self):
        self.tv.config.tv_model = "OtherModel"
        with self.assertRaises(AdapterError) as raised:
            await self.adapter.state()
        self.assertEqual(raised.exception.code, "tv-identity-mismatch")

    async def test_app_launch_readback_and_key_submission(self):
        await self.adapter.state()
        self.assertEqual((await self.adapter.command({"action": "launch", "appId": "Test.App"}))["status"], "verified")
        self.assertEqual((await self.adapter.command({"action": "key", "key": "ok"}))["status"], "submitted")
        self.assertFalse(any(path == "/exec" for _method, path in self.tv.requests))

    async def test_no_redirect_and_no_success_on_invalid_json(self):
        self.tv.redirect = True
        with self.assertRaises(AdapterError):
            await self.adapter.request("/apps")
        self.tv.redirect = False
        self.tv.invalid_json = True
        with self.assertRaises(AdapterError):
            await self.adapter.request("/apps")

    async def test_uncertain_write_is_never_retried_by_adapter(self):
        self.tv.control_error = 503
        with self.assertRaises(AdapterError) as raised:
            await self.adapter.command({"action": "key", "key": "ok"})
        self.assertTrue(raised.exception.ambiguous)
        self.assertEqual(self.tv.requests.count(("POST", "/control")), 1)

    async def change_picture(self, **fields):
        command = {"action": "setting", "setting": "contrast", "expected": 12, "value": 13, **fields}
        return await self.adapter.command(command, context_revision="c" * 32)

    async def test_picture_uses_observed_value_and_only_the_route_revision(self):
        rows = {row["id"]: row for row in (await self.adapter.settings())["settings"]}
        self.assertEqual(rows["contrast"]["value"], 12)
        self.assertFalse(rows["contrast"]["writable"])
        self.assertEqual({key for key in self.tv.removed_settings if rows[key]["value"] == 2 and not rows[key]["writable"]},
                         set(self.tv.removed_settings))
        self.tv.get_override = (404, {})
        settings = await self.adapter.settings()
        self.assertEqual(settings["settings"][0]["value"], 45)
        self.assertFalse(settings["settings"][0]["writable"])
        self.assertTrue(settings["settings"][0]["readOnlyReason"])
        self.tv.get_override = None
        self.tv.allow_write = True
        settings = await self.adapter.settings()
        self.assertTrue(settings["settings"][0]["writable"])
        self.assertIn(self.tv.path, settings["source"])
        self.tv.picture_requests.clear()
        receipt = await self.change_picture()
        self.assertEqual(receipt, {"status": "verified", "readback": {"setting": "contrast", "previous": 12, "value": 13,
                                                                     "source": "paired Vetro /corevo/r3/settings"}})
        self.assertEqual(self.tv.picture_requests, [("GET", self.tv.path + "?category=picture", None),
                        ("POST", self.tv.path, {"id": "contrast", "value": 13, "revision": "a" * 32})])
        self.assertNotIn(("POST", "/tv-settings"), self.tv.requests)
        self.assertFalse(any(path == "/exec" for _method, path in self.tv.requests))

    async def test_picture_rejects_invalid_capability_context_values_and_removed_settings(self):
        with self.assertRaises(AdapterError) as raised:
            await self.change_picture()
        self.assertFalse(raised.exception.ambiguous)
        self.tv.allow_write = True
        snapshot = self.tv.snapshot()
        row = snapshot["items"][0]
        for change in ({"status": "unknown"}, {"context": {"revision": "d" * 32}}, {"context": {"revision": "invalid"}},
                       {"context": {"revision": "c" * 32, "partialAppId": "Overlay"}}, {"items": []}, {"items": [row, row]},
                       *({"items": [{**row, **override}]} for override in ({"value": 11}, {"value": True},
                           {"max": 51}, {"step": True}, {"revision": "invalid"}, {"canRead": False}))):
            with self.subTest(change=change):
                self.tv.get_override = (200, {**snapshot, **change})
                with self.assertRaises(AdapterError) as raised:
                    await self.change_picture()
                self.assertFalse(raised.exception.ambiguous)
        self.tv.get_override = None
        for fields in ({"setting": "sharpness", "value": 21}, {"value": True}, {"expected": True}, {"value": 51},
                       *({"setting": name} for name in self.tv.removed_settings)):
            with self.subTest(command=fields), self.assertRaises(AdapterError) as raised:
                await self.change_picture(**fields)
            self.assertFalse(raised.exception.ambiguous)
        self.assertFalse(any(method == "POST" for method, _path in self.tv.requests))

    async def test_failed_forced_state_read_clears_cache_and_retains_identity_checks(self):
        await self.adapter.state()
        for change in ({"revision": "invalid"}, {"model": None}, {"model": "AnotherTV"}):
            self.tv.state_context = change
            with self.assertRaises(AdapterError):
                await self.adapter.state(force=True)
            with self.assertRaises(AdapterError):
                await self.adapter.state()
            self.tv.state_context = None
            await self.adapter.state()

    async def test_picture_classifies_route_rejection_and_uncertainty_without_retry(self):
        self.tv.allow_write = True
        valid = {"status": "verified", "previous": 12, "value": 13, "revision": "b" * 32, "context": {"revision": "c" * 32}}
        for status, data, ambiguous in ((409, {"status": "conflict", "code": "SETTING_CONTEXT_CHANGED"}, False),
                                        (422, {"status": "failed", "code": "NATIVE_SETTER_REJECTED"}, False),
                                        (503, {"status": "unknown", "code": "SETTING_CONTEXT_UNAVAILABLE"}, False),
                                        (503, {"status": "outcome_unknown", "code": "TV_RESULT_NOT_OBSERVED"}, True),
                                        (409, {"status": "outcome_unknown"}, True), (503, {}, True),
                                        (200, {**valid, "revision": None}, True), (200, {**valid, "previous": 11}, True),
                                        (200, {**valid, "value": 14}, True), (200, {**valid, "status": "submitted"}, True),
                                        (200, {**valid, "context": {"revision": "d" * 32}}, True)):
            with self.subTest(status=status, data=data):
                self.tv.post_override = (status, data)
                self.tv.picture_requests.clear()
                with self.assertRaises(AdapterError) as raised:
                    await self.change_picture()
                self.assertEqual(raised.exception.ambiguous, ambiguous)
                self.assertEqual([method for method, *_ in self.tv.picture_requests], ["GET", "POST"])
        self.tv.setting_value = 1
        for data in ({**valid, "previous": True}, {**valid, "previous": 1, "value": True}):
            self.tv.post_override = (200, data)
            with self.assertRaises(AdapterError) as raised:
                await self.change_picture(expected=1, value=1 if data["value"] is True else 13)
            self.assertTrue(raised.exception.ambiguous)

    async def test_picture_post_timeout_is_ambiguous_and_sends_only_once(self):
        self.tv.allow_write = True
        blocked = asyncio.Event()
        self.tv.before_post = blocked.wait
        self.adapter.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=0.15))
        try:
            with self.assertRaises(AdapterError) as raised:
                await self.change_picture()
            self.assertTrue(raised.exception.ambiguous)
            self.assertEqual([method for method, *_ in self.tv.picture_requests], ["GET", "POST"])
        finally:
            blocked.set()


if __name__ == "__main__":
    unittest.main()
