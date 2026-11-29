"""Only fixed, documented Vetro routes. No exec, client URLs or token exposure."""
import asyncio
import hashlib
import json
import re
import time
from urllib.parse import urlsplit

import aiohttp
from corevo_mcp import VETRO_KEYS as KEYS, VETRO_SETTINGS


APP_ID = re.compile(r"[A-Za-z0-9_.-]{1,120}\Z")
R3_REVISION = re.compile(r"[a-f0-9]{32}\Z")
R3_SETTINGS = "/corevo/r3/settings"


def valid_r3_revision(value):
    return isinstance(value, str) and R3_REVISION.fullmatch(value) is not None


def writable_picture_row(snapshot, row):
    bounds = VETRO_SETTINGS.get(row["id"])
    context = snapshot.get("context")
    return (bounds is not None and snapshot["status"] == "fresh" and isinstance(context, dict)
            and valid_r3_revision(context.get("revision")) and not context.get("partialAppId")
            and row.get("canRead") is True and row.get("canWrite") is True
            and valid_r3_revision(row.get("revision"))
            and all(type(row.get(key)) is int for key in ("value", "min", "max", "step"))
            and (row["min"], row["max"]) == bounds and row["step"] == 1
            and bounds[0] <= row["value"] <= bounds[1])


class AdapterError(Exception):
    def __init__(self, code="tv-unavailable", ambiguous=False):
        self.code, self.ambiguous = code, ambiguous
        super().__init__(code)


class DisconnectedAdapter:
    async def state(self):
        return {"connected": False, "model": None, "foreground": None, "source": None,
                "revision": "disconnected", "apps": [], "reason": "not-configured",
                "capabilities": {"keys": [], "launch": False, "pointer": False, "text": False, "stream": False}}

    async def command(self, command, *, context_revision=None):
        raise AdapterError("tv-not-configured")

    async def close(self):
        pass


class VetroAdapter:
    def __init__(self, config):
        self.config = config
        self.session = None
        self.lock = asyncio.Lock()
        self.cached = None
        self.cached_at = 0

    async def close(self):
        if self.session:
            await self.session.close()

    async def request(self, path, body=None, native=False, *, port=None):
        if self.session is None:
            self.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=6), trust_env=False)
        base = self.config.vetro_url
        headers = {"Accept": "application/json"}
        if native:
            base = f"http://{urlsplit(base).hostname}:{port or self.config.native_port}"
        else:
            headers["Authorization"] = "Bearer " + self.config.vetro_token
        setting_write = path == R3_SETTINGS and body is not None
        try:
            async with self.session.request("GET" if body is None else "POST", base + path, json=body,
                                            headers=headers, allow_redirects=False) as response:
                if response.status in {401, 403}:
                    raise AdapterError("tv-authorization-denied")
                if response.status >= 300 and response.status not in {409, 422, 503}:
                    raise AdapterError("tv-response-invalid", ambiguous=body is not None)
                if response.content_type != "application/json":
                    raise AdapterError("tv-response-invalid", ambiguous=body is not None)
                limit = 2 * 1024 * 1024
                if response.content_length is not None and response.content_length > limit:
                    raise AdapterError("tv-response-too-large", ambiguous=body is not None)
                data = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    data.extend(chunk)
                    if len(data) > limit:
                        raise AdapterError("tv-response-too-large", ambiguous=body is not None)
                result = json.loads(data)
                if not isinstance(result, dict):
                    raise ValueError("Expected object")
                if response.status in {409, 422}:
                    if not setting_write or (response.status, result.get("status"), result.get("code")) in (
                            (409, "blocked", "DEVICE_PROFILE_REQUIRED"), (409, "conflict", "SETTING_BUSY"),
                            (409, "conflict", "SETTING_REFRESH_REQUIRED"), (409, "conflict", "SETTING_CONTEXT_CHANGED"),
                            (422, "failed", "NATIVE_SETTER_REJECTED")):
                        raise AdapterError("tv-command-rejected")
                    raise AdapterError("tv-response-invalid", ambiguous=True)
                if response.status == 503:
                    rejected = (setting_write and result.get("status") == "unknown"
                                and result.get("code") == "SETTING_CONTEXT_UNAVAILABLE")
                    raise AdapterError("tv-unavailable", ambiguous=body is not None and not rejected)
                return result
        except AdapterError:
            raise
        except (aiohttp.ClientError, TimeoutError, ValueError):
            raise AdapterError("tv-unavailable", ambiguous=body is not None) from None

    def native_identity(self, native):
        device = native.get("device") or {}
        serial = device.get("duid") or native.get("id")
        model = device.get("modelName")
        if (not isinstance(model, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", model)
                or (self.config.tv_model and model != self.config.tv_model) or not isinstance(serial, str)
                or hashlib.sha256(serial.encode()).hexdigest() != self.config.tv_fingerprint):
            raise AdapterError("tv-identity-mismatch")
        return device

    async def diagnostics(self):
        native = await self.request("/api/v2/", native=True)
        device = self.native_identity(native)
        fields = ("modelName", "OS", "firmwareVersion", "PowerState", "networkType", "developerMode",
                  "developerIP", "resolution", "TokenAuthSupport")
        result = {"identity": {"source": "Samsung /api/v2/", "freshness": "live",
                               "observedAt": int(time.time() * 1000),
                               "fingerprint": self.config.tv_fingerprint,
                               **{key: device.get(key) for key in fields}}}
        try:
            response = await self.request("/relay", native=True, port=8077)
            relay = response.get("relay")
            if response.get("ok") is not True or not isinstance(relay, dict):
                raise AdapterError("tv-relay-response-invalid")
            fields = ("enabled", "listening", "port", "sessions", "served", "failures")
            result["relay"] = {"source": "TV-Store /relay", "freshness": "live",
                               "observedAt": int(time.time() * 1000),
                               **{key: relay.get(key) for key in fields}}
        except AdapterError as error:
            result["relay"] = {"source": "TV-Store /relay", "freshness": "unavailable", "reason": error.code}
        return result

    async def picture_settings(self):
        snapshot = await self.request(R3_SETTINGS + "?category=picture")
        context = snapshot.get("context")
        if (snapshot.get("status") not in ("fresh", "unknown") or not isinstance(snapshot.get("items"), list)
                or context is not None and (not isinstance(context, dict) or not valid_r3_revision(context.get("revision")))
                or any(not isinstance(row, dict) or not isinstance(row.get("id"), str) for row in snapshot["items"])):
            raise AdapterError("tv-settings-response-invalid")
        return snapshot

    async def settings(self):
        self.native_identity(await self.request("/api/v2/", native=True))
        data = await self.request("/tv-settings")
        fields = ("id", "label", "group", "value", "min", "max", "error", "readOnlyReason")
        rows = [{key: row[key] for key in fields if key in row} for row in data.get("items", [])
                if isinstance(row, dict)]
        picture = None
        try:
            picture = await self.picture_settings()
            capability_reason = "tv-r3-setting-read-only"
        except AdapterError as error:
            capability_reason = error.code
        for row in rows:
            row["writable"] = False
            row["readOnlyReason"] = row.get("readOnlyReason") or "tv-setting-read-only"
            setting = row.get("id")
            if row.get("group") == "audio" or not isinstance(setting, str):
                continue
            matches = [item for item in picture["items"] if item["id"] == setting] if picture else []
            if len(matches) == 1:
                item = matches[0]
                row.update(value=item.get("value") if item.get("canRead") is True and type(item.get("value")) is int else None,
                           min=item.get("min"), max=item.get("max"), step=item.get("step"), error=None,
                           writable=writable_picture_row(picture, item),
                           readOnlyReason=item.get("reason") or capability_reason)
            elif picture and (matches or setting in VETRO_SETTINGS):
                row.update(value=None, error=None, readOnlyReason="tv-r3-setting-unavailable")
            elif setting in VETRO_SETTINGS:
                row["readOnlyReason"] = capability_reason
            if row["writable"]:
                row["readOnlyReason"] = None
        network = data.get("network") or {}
        source = "paired Vetro /tv-settings"
        return {"source": source + " and " + R3_SETTINGS if picture else source,
                "freshness": "current R3 picture read; legacy data live or cached up to 2s" if picture else "live-or-cached-up-to-2s",
                "reportedAt": data.get("ts"), "scope": data.get("scope"), "settings": rows, "error": data.get("error"),
                "network": {key: network[key] for key in ("source", "interfaces", "defaultRoutes",
                             "defaultRoutes6", "writable", "writeReason", "configurationError") if key in network}}

    async def resources(self):
        self.native_identity(await self.request("/api/v2/", native=True))
        data = await self.request("/monitor?scope=summary")
        fields = ("ts", "storageTs", "cpu", "memory", "storage", "io", "network", "uptimeSeconds", "zram")
        return {"source": "paired Vetro /monitor?scope=summary", "freshness": "live-or-cached-up-to-2s",
                "storageFreshness": "up-to-30s", **{key: data[key] for key in fields if key in data}}

    async def state(self, force=False):
        async with self.lock:
            if not force and self.cached and time.monotonic() - self.cached_at < 1.5:
                return {**self.cached, "freshness": "cached"}
            self.cached = None
            native, context, inventory, controls = await asyncio.gather(
                self.request("/api/v2/", native=True), self.request("/corevo/r3/context"),
                self.request("/apps"), self.request("/control"))
            model = self.native_identity(native)["modelName"]
            if (context.get("status") != "fresh" or context.get("model") != model
                    or not valid_r3_revision(context.get("revision"))
                    or context.get("powerState") != "on" or not APP_ID.fullmatch(str(context.get("foreground", "")))
                    or not re.fullmatch(r"[a-f0-9-]{36}", str(context.get("bootId", "")))
                    or type(context.get("sampleAt")) not in {int, float}
                    or not -2000 <= time.time() * 1000 - context["sampleAt"] <= 10000):
                raise AdapterError("tv-state-unavailable")
            if inventory.get("registryError") or not isinstance(inventory.get("apps"), list) or not isinstance(controls.get("keys"), list):
                raise AdapterError("tv-inventory-unavailable")
            apps = []
            seen = set()
            for row in inventory["apps"]:
                app_id = row.get("appId") if isinstance(row, dict) else None
                if (not isinstance(app_id, str) or not APP_ID.fullmatch(app_id) or row.get("show") is not True
                        or row.get("disabled") is not False or row.get("component") in {"service", "svcapp"}):
                    continue
                if app_id in seen:
                    raise AdapterError("tv-inventory-ambiguous")
                seen.add(app_id)
                app = {"id": app_id, "name": str(row.get("name") or app_id)[:120]}
                version = row.get("version")
                if isinstance(version, str) and re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,3}", version):
                    app["version"] = version
                apps.append(app)
            keys = [name for name, value in KEYS.items() if value in controls["keys"]]
            if "GarageHome.launcher" in seen:
                keys.append("home")
            revision = hashlib.sha256(json.dumps([
                self.config.tv_fingerprint, context["bootId"], context.get("foreground"),
                context.get("partialAppId"), context.get("sourceType"), context.get("revision"),
                sorted(seen)], sort_keys=True).encode()).hexdigest()
            self.cached = {"connected": True, "model": model, "foreground": context["foreground"],
                           "source": context.get("sourceType"), "revision": revision, "apps": sorted(apps, key=lambda app: app["name"].casefold()),
                           "contextRevision": context["revision"],
                           "observationSource": "Samsung /api/v2/ and paired Vetro context/app/control APIs",
                           "observedAt": context["sampleAt"], "freshness": "live",
                           "overlay": context.get("partialAppId") or None,
                           "capabilities": {"keys": keys, "launch": True, "pointer": False, "text": False, "stream": False}}
            self.cached_at = time.monotonic()
            return self.cached

    async def command(self, command, *, context_revision=None):
        # Server has just refreshed identity/state and allowed app membership.
        self.cached = None
        action = command["action"]
        if action == "setting":
            return await self.set_picture(command, context_revision)
        if action == "launch" or (action == "key" and command["key"] == "home"):
            app_id = command.get("appId", "GarageHome.launcher")
            result = await self.request("/apps/launch", {"appId": app_id})
            if result.get("ok") is not True or result.get("sent") not in (1, True):
                raise AdapterError("tv-launch-not-acknowledged", ambiguous=True)
            try:
                state = await self.state(force=True)
                if state["foreground"] == app_id:
                    return {"status": "verified"}
            except AdapterError:
                pass
            return {"status": "submitted"}
        if action == "key" and command["key"] in KEYS:
            result = await self.request("/control", {"key": KEYS[command["key"]]})
            if result.get("ok") is not True:
                raise AdapterError("tv-key-not-acknowledged", ambiguous=True)
            return {"status": "submitted"}
        raise AdapterError("tv-action-unsupported")

    async def set_picture(self, command, context_revision):
        setting, expected, value = command["setting"], command["expected"], command["value"]
        bounds = VETRO_SETTINGS.get(setting) if isinstance(setting, str) else None
        if not bounds or any(type(number) is not int or not bounds[0] <= number <= bounds[1]
                             for number in (expected, value)):
            raise AdapterError("tv-setting-unsupported")
        if not valid_r3_revision(context_revision):
            raise AdapterError("tv-setting-context-unavailable")
        snapshot = await self.picture_settings()
        context = snapshot.get("context")
        if not context or context.get("revision") != context_revision or context.get("partialAppId"):
            raise AdapterError("tv-setting-context-changed")
        matches = [row for row in snapshot["items"] if row["id"] == setting]
        if len(matches) != 1 or not writable_picture_row(snapshot, matches[0]):
            raise AdapterError("tv-setting-unavailable")
        row = matches[0]
        if row["value"] != expected:
            raise AdapterError("tv-setting-value-changed")
        data = await self.request(R3_SETTINGS, {"id": setting, "value": value, "revision": row["revision"]})
        context = data.get("context")
        if (data.get("status") != "verified" or type(data.get("previous")) is not int or type(data.get("value")) is not int
                or data["previous"] != expected or data["value"] != value or not valid_r3_revision(data.get("revision"))
                or not isinstance(context, dict) or context.get("revision") != context_revision):
            raise AdapterError("tv-setting-readback-mismatch", ambiguous=True)
        return {"status": "verified", "readback": {"setting": setting, "previous": expected, "value": value,
                                                   "source": "paired Vetro " + R3_SETTINGS}}
