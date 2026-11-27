import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock, patch
from types import SimpleNamespace

from server.dirigera import Dirigera, DirigeraError, load_private, normalize_light, write_private
from tools.pair_dirigera import code_challenge, start, finish


PIN = "ab" * 32
TOKEN = "private-hub-token"


class DirigeraTests(unittest.IsolatedAsyncioTestCase):
    def test_light_readback_never_coerces_unknown_or_offline_to_a_light_state(self):
        row = {"id": "lamp-1", "type": "light", "isReachable": True,
               "attributes": {"customName": "Soffa", "isOn": False, "lightLevel": 34}}
        value = normalize_light(row, "2026-11-19T20:00:00Z")
        self.assertEqual((value["id"], value["name"], value["on"], value["brightness"]), ("lamp-1", "Soffa", False, 34))
        self.assertEqual(value["capabilities"], [])
        self.assertEqual(value["source"], "IKEA DIRIGERA")
        row["isReachable"] = False
        self.assertEqual(normalize_light(row, "now")["status"], "offline")
        self.assertIsNone(normalize_light(row, "now")["on"])
        row["isReachable"] = True
        row["attributes"]["isOn"] = 1
        self.assertIsNone(normalize_light(row, "now")["on"])
        self.assertIsNone(normalize_light({"id": "remote", "type": "controller"}, "now"))

    def test_configuration_requires_private_fixed_target_pin_and_secret(self):
        for host in ["example.com", "127.0.0.1", "8.8.8.8", "192.168.1.142:8443"]:
            with self.assertRaises(ValueError):
                Dirigera(host, PIN, TOKEN)
        with self.assertRaises(ValueError):
            Dirigera("192.168.1.142", "bad", TOKEN)
        with self.assertRaises(ValueError):
            Dirigera("192.168.1.142", PIN, "")
        self.assertNotIn(TOKEN, repr(Dirigera("192.168.1.142", PIN, TOKEN)))

    def test_secret_files_are_exclusive_private_and_symlink_safe(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "secret.json"
            write_private(path, {"token": TOKEN})
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(load_private(path), {"token": TOKEN})
            with self.assertRaises(FileExistsError):
                write_private(path, {"token": "replacement"})
            os.chmod(path, 0o644)
            with self.assertRaises(ValueError):
                load_private(path)
            os.chmod(path, 0o600)
            alias = Path(temporary) / "alias.json"
            alias.symlink_to(path)
            with self.assertRaises(ValueError):
                load_private(alias)

    async def test_inventory_selects_exact_configured_light_without_exposing_secret(self):
        hub = Dirigera("192.168.1.142", PIN, TOKEN)
        hub.request = AsyncMock(return_value=[
            {"id": "lamp-1", "type": "light", "isReachable": True, "attributes": {"customName": "Hall", "isOn": True}},
            {"id": "lamp-2", "type": "light", "isReachable": True, "attributes": {"customName": "Soffa", "isOn": False}},
            {"id": "button", "type": "controller"}])
        inventory = await hub.get_devices()
        self.assertEqual([device["id"] for device in inventory["devices"]], ["lamp-1", "lamp-2"])
        self.assertFalse(inventory["devices"][1]["on"])
        self.assertNotIn(TOKEN, json.dumps(inventory))
        self.assertEqual(hub.request.await_args.args, ("GET", "/v1/devices"))

    def test_on_capability_comes_only_from_hub_can_receive(self):
        row = {"id":"lamp", "type":"light", "isReachable":True, "attributes":{"isOn":False}, "capabilities":{"canReceive":["isOn","lightLevel"]}}
        self.assertEqual(normalize_light(row,"now")["capabilities"],["on"])
        for caps in ({}, {"canReceive":"isOn"}, {"canReceive":["lightLevel"]}, None):
            row["capabilities"]=caps
            self.assertEqual(normalize_light(row,"now")["capabilities"],[])

    async def test_set_light_checks_actual_inventory_then_patches_once_and_returns_readback(self):
        hub=Dirigera("192.168.1.142",PIN,TOKEN)
        row={"id":"lamp-1","type":"light","isReachable":True,"attributes":{"isOn":False},"capabilities":{"canReceive":["isOn"]}}
        after={**row,"attributes":{"isOn":True}}
        hub.request=AsyncMock(side_effect=[[row],None,[after]])
        result=await hub.set_light("lamp-1",True)
        self.assertTrue(result["devices"][0]["on"])
        self.assertEqual([call.args for call in hub.request.await_args_list],[("GET","/v1/devices"),("PATCH","/v1/devices/lamp-1"),("GET","/v1/devices")])
        self.assertEqual(hub.request.await_args_list[1].kwargs,{"json_data":[{"attributes":{"isOn":True}}]})

    async def test_set_light_rejects_unknown_unreachable_unsupported_and_invalid_targets_before_patch(self):
        for row in (None,{"id":"lamp-1","type":"controller"},{"id":"lamp-1","type":"light","isReachable":False,"attributes":{"isOn":False},"capabilities":{"canReceive":["isOn"]}},{"id":"lamp-1","type":"light","isReachable":True,"attributes":{"isOn":False}}):
            hub=Dirigera("192.168.1.142",PIN,TOKEN);hub.request=AsyncMock(return_value=[] if row is None else [row])
            with self.assertRaises(DirigeraError):await hub.set_light("lamp-1",True)
            self.assertTrue(all(call.args[0]=="GET" for call in hub.request.await_args_list))
        for identifier,on in (("../lamp",True),("..",True),(".",False),("lamp-1",1),("lamp-1","false")):
            hub=Dirigera("192.168.1.142",PIN,TOKEN);hub.request=AsyncMock()
            with self.assertRaises(DirigeraError):await hub.set_light(identifier,on)
            hub.request.assert_not_awaited()

    async def test_patch_transport_sends_only_explicit_on_off_and_accepts_empty_success(self):
        class Response:
            def __init__(self,status):self.status=status
            async def __aenter__(self):return self
            async def __aexit__(self,*_):pass
        for status in (200,202,204):
            hub=Dirigera("192.168.1.142",PIN,TOKEN);request=Mock(return_value=Response(status));hub.session=SimpleNamespace(request=request)
            self.assertIsNone(await hub.request("PATCH","/v1/devices/lamp-1",json_data=[{"attributes":{"isOn":False}}]))
            args=request.call_args;self.assertEqual(args.args,("PATCH","https://192.168.1.142:8443/v1/devices/lamp-1"));self.assertEqual(args.kwargs['json'],[{"attributes":{"isOn":False}}]);self.assertEqual(args.kwargs['headers']['Authorization'],'Bearer '+TOKEN);self.assertFalse(args.kwargs['allow_redirects']);request.assert_called_once()
        for path,payload in (("/v1/devices/..",[{"attributes":{"isOn":True}}]),("/v1/devices/lamp-1",[{"attributes":{"isOn":1}}]),("/v1/devices/lamp-1",[{"attributes":{"lightLevel":20}}])):
            hub=Dirigera("192.168.1.142",PIN,TOKEN);request=Mock();hub.session=SimpleNamespace(request=request)
            with self.assertRaises(ValueError):await hub.request("PATCH",path,json_data=payload)
            request.assert_not_called()

    async def test_lost_patch_or_readback_response_never_retries_write(self):
        row={"id":"lamp-1","type":"light","isReachable":True,"attributes":{"isOn":False},"capabilities":{"canReceive":["isOn"]}}
        for replies in ([ [row],DirigeraError("hub-unavailable") ],[ [row],None,DirigeraError("hub-unavailable") ]):
            hub=Dirigera("192.168.1.142",PIN,TOKEN);hub.request=AsyncMock(side_effect=replies)
            with self.assertRaises(DirigeraError) as raised:await hub.set_light("lamp-1",True)
            self.assertTrue(raised.exception.ambiguous)
            self.assertEqual(sum(call.args[0]=="PATCH" for call in hub.request.await_args_list),1)

    async def test_pairing_uses_pkce_private_pending_and_one_exchange(self):
        self.assertEqual(code_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
                         "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
        with tempfile.TemporaryDirectory() as temporary:
            pending, destination = Path(temporary) / "pending.json", Path(temporary) / "hub.json"
            request = AsyncMock(side_effect=[{"code": "authorization-code"}, {"access_token": TOKEN}])
            with patch.object(Dirigera, "request", request):
                await start("192.168.1.142", PIN, pending)
                saved = load_private(pending)
                self.assertNotIn("token", saved)
                self.assertEqual(len(saved["verifier"]), 128)
                self.assertEqual(request.await_args.args[:2], ("GET", "/v1/oauth/authorize"))
                await finish(pending, destination)
            self.assertEqual(request.await_count, 2)
            self.assertFalse(pending.exists())
            saved = load_private(destination)
            self.assertEqual(saved["token"], TOKEN)
            self.assertEqual(saved["sha256"], PIN)
            self.assertEqual(set(saved), {"host", "sha256", "token"})
            self.assertEqual(request.await_args.args[:2], ("POST", "/v1/oauth/token"))
            self.assertEqual(request.await_args.kwargs["form"]["code"], "authorization-code")

    async def test_expired_pairing_stops_before_contacting_hub(self):
        with tempfile.TemporaryDirectory() as temporary:
            pending, destination = Path(temporary) / "pending.json", Path(temporary) / "hub.json"
            write_private(pending, {"host": "192.168.1.142", "sha256": PIN, "code": "code",
                                    "verifier": "a" * 128, "createdAt": 1})
            with patch.object(Dirigera, "request", AsyncMock()) as request:
                with self.assertRaises(ValueError):
                    await finish(pending, destination)
                request.assert_not_awaited()
            self.assertFalse(destination.exists())


if __name__ == "__main__":
    unittest.main()
