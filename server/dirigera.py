"""Pinned DIRIGERA observations and explicit on/off; credentials remain server-private."""
import ipaddress
import json
import os
from pathlib import Path
import re
import stat
from datetime import datetime, timezone

import aiohttp


class DirigeraError(Exception):
    def __init__(self, code, *, ambiguous=False):
        super().__init__(code)
        self.code, self.ambiguous = code, ambiguous


def write_private(path, value):
    path = Path(path)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=False)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())


def load_private(path):
    try:
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        raise ValueError("Privat anslutningsfil kan inte öppnas.") from None
    with os.fdopen(descriptor, "r", encoding="utf-8") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077
                or info.st_uid != os.getuid() or info.st_size > 16384):
            raise ValueError("Anslutningsfilen måste vara privat (0600) och ägas av serveranvändaren.")
        value = json.loads(stream.read(16385))
    if not isinstance(value, dict):
        raise ValueError("Ogiltig privat anslutningsfil.")
    return value


def normalize_light(row, observed_at):
    if not isinstance(row, dict):
        raise DirigeraError("hub-response-invalid")
    if row.get("type") != "light":
        return None
    identifier = row.get("id")
    attributes = row.get("attributes")
    if (not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,160}", identifier)
            or not isinstance(attributes, dict)):
        raise DirigeraError("hub-response-invalid")
    name = attributes.get("customName")
    if not isinstance(name, str) or not 1 <= len(name) <= 160 or any(ord(char) < 32 for char in name):
        name = "IKEA-lampa"
    reachable = row.get("isReachable")
    on = attributes.get("isOn")
    status = "online" if reachable is True and type(on) is bool else "offline" if reachable is False else "unknown"
    brightness = attributes.get("lightLevel")
    brightness = brightness if status == "online" and type(brightness) is int and 0 <= brightness <= 100 else None
    capabilities = row.get("capabilities")
    receive = capabilities.get("canReceive") if isinstance(capabilities, dict) else None
    return {"id": identifier, "name": name, "status": status, "on": on if status == "online" else None,
            "brightness": brightness, "capabilities": ["on"] if isinstance(receive, list) and "isOn" in receive else [], "observedAt": observed_at, "source": "IKEA DIRIGERA"}


class Dirigera:
    def __init__(self, host, sha256, token=None):
        if not isinstance(host, str):
            raise ValueError("DIRIGERA måste använda en fast privat IPv4-adress.")
        address = ipaddress.IPv4Address(host)
        if not address.is_private or address.is_loopback or address.is_link_local or address.is_unspecified or address.is_multicast:
            raise ValueError("DIRIGERA måste använda en fast privat IPv4-adress.")
        if not isinstance(sha256, str) or not re.fullmatch(r"[a-f0-9]{64}", sha256):
            raise ValueError("DIRIGERAs verifierade certifikatavtryck saknas.")
        if token is not None and (not isinstance(token, str) or not 1 <= len(token) <= 8192 or any(ord(char) < 33 or ord(char) > 126 for char in token)):
            raise ValueError("Ogiltig privat DIRIGERA-nyckel.")
        self.host, self.sha256, self._token = str(address), sha256, token
        self.session = None

    @classmethod
    def from_file(cls, path):
        value = load_private(path)
        if set(value) != {"host", "sha256", "token"} or not value["token"]:
            raise ValueError("DIRIGERA-anslutningen är inte färdigkonfigurerad.")
        return cls(value["host"], value["sha256"], value["token"])

    async def close(self):
        if self.session is not None:
            await self.session.close()
            self.session = None

    async def request(self, method, path, *, params=None, form=None, json_data=None):
        if not ((method, path) in {("GET", "/v1/devices"), ("GET", "/v1/oauth/authorize"), ("POST", "/v1/oauth/token")}
                or method == "PATCH" and re.fullmatch(r"/v1/devices/[A-Za-z0-9_.:-]{1,160}", path) and path.rsplit("/", 1)[-1] not in {".", ".."}):
            raise ValueError("DIRIGERA-vägen stöds inte.")
        if method == "PATCH" and (not isinstance(json_data, list) or len(json_data) != 1
                or not isinstance(json_data[0], dict) or set(json_data[0]) != {"attributes"}
                or not isinstance(json_data[0]["attributes"], dict) or set(json_data[0]["attributes"]) != {"isOn"}
                or type(json_data[0]["attributes"]["isOn"]) is not bool):
            raise ValueError("DIRIGERA-vägen stöds inte.")
        headers = {"Accept": "application/json"}
        if path == "/v1/devices" or method == "PATCH":
            if not self._token:
                raise DirigeraError("hub-not-paired")
            headers["Authorization"] = "Bearer " + self._token
        if self.session is None:
            self.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8), trust_env=False,
                connector=aiohttp.TCPConnector(ssl=aiohttp.Fingerprint(bytes.fromhex(self.sha256))))
        try:
            async with self.session.request(method, "https://" + self.host + ":8443" + path,
                    headers=headers, params=params, data=form, json=json_data, allow_redirects=False) as response:
                if response.status in {401, 403}:
                    raise DirigeraError("hub-authorization-denied")
                if method == "PATCH":
                    if response.status not in {200, 202, 204}:
                        raise DirigeraError("hub-response-invalid")
                    return None
                if response.status != 200 or response.content_type != "application/json":
                    raise DirigeraError("hub-response-invalid")
                data = bytearray()
                async for chunk in response.content.iter_chunked(16384):
                    data.extend(chunk)
                    if len(data) > 1048576:
                        raise DirigeraError("hub-response-too-large")
                return json.loads(data)
        except DirigeraError:
            raise
        except (aiohttp.ClientError, TimeoutError, ValueError):
            raise DirigeraError("hub-unavailable") from None

    async def get_devices(self):
        rows = await self.request("GET", "/v1/devices")
        if not isinstance(rows, list) or len(rows) > 1000:
            raise DirigeraError("hub-response-invalid")
        observed_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        devices = [value for row in rows if (value := normalize_light(row, observed_at)) is not None]
        if len({device["id"] for device in devices}) != len(devices):
            raise DirigeraError("hub-response-invalid")
        return {"source": "IKEA DIRIGERA", "status": "online", "observedAt": observed_at, "devices": devices}

    async def set_light(self, identifier, on):
        if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,160}", identifier) or identifier in {".", ".."} or type(on) is not bool:
            raise DirigeraError("invalid-light-command")
        inventory = await self.get_devices()
        light = next((item for item in inventory["devices"] if item["id"] == identifier), None)
        if light is None or light["status"] != "online" or "on" not in light["capabilities"]:
            raise DirigeraError("light-unavailable")
        try:
            await self.request("PATCH", "/v1/devices/" + identifier, json_data=[{"attributes": {"isOn": on}}])
            return await self.get_devices()
        except (DirigeraError, TimeoutError, OSError):
            raise DirigeraError("light-result-not-observed", ambiguous=True) from None
