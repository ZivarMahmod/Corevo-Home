"""Use reviewed Apps2Samsung 3.3.0 inventory and an existing Tizen profile."""
import asyncio
from contextlib import suppress
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import ipaddress
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tempfile
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

from aiohttp import WSMsgType, web

from .community import APP_ID, MAX_PACKAGE, CommunityError, decode, version

CLI_VERSION = "3.3.0+cc92eec46a756479c74adcbd9e297d7a8d82e6cd"
SIGNATURES = {"author-signature.xml", "signature1.xml"}
MAX_OUTPUT = 4 * 1024 * 1024


def file_sha256(path):
    with open(path, "rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def identity(path):
    with ZipFile(path) as archive:
        info = archive.getinfo("config.xml")
        if info.file_size > 128 * 1024:
            raise CommunityError("manifest-size")
        data = archive.read(info)
        if b"\x00" in data or b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
            raise CommunityError("manifest-xml")
        root = ElementTree.fromstring(data)
        apps = root.findall("{http://tizen.org/ns/widgets}application")
        if root.tag != "{http://www.w3.org/ns/widgets}widget" or len(apps) != 1:
            raise CommunityError("manifest-identity")
        app = apps[0]
        return app.get("id"), app.get("package"), root.get("version"), app.get("required_version")


def unpack(path, directory):
    with ZipFile(path) as archive:
        files = archive.infolist()
        if len(files) > 9000 or sum(item.file_size for item in files) > MAX_PACKAGE:
            raise CommunityError("expanded-package-size")
        seen = set()
        for item in files:
            name = PurePosixPath(item.filename)
            mode = item.external_attr >> 16
            if (name.is_absolute() or ".." in name.parts or "\\" in item.filename or ":" in item.filename
                    or stat.S_ISLNK(mode) or name in seen or not name.parts):
                raise CommunityError("unsafe-package-entry")
            seen.add(name)
            if item.is_dir() or name.name in SIGNATURES and len(name.parts) == 1:
                continue
            target = directory.joinpath(*name.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as source, target.open("xb") as out:
                while data := source.read(65536):
                    out.write(data)


async def run(*argv, timeout=35):
    process = await asyncio.create_subprocess_exec(
        *map(str, argv), stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )

    async def read():
        buffer = bytearray()
        while chunk := await process.stdout.read(65536):
            buffer.extend(chunk)
            if len(buffer) > MAX_OUTPUT:
                raise CommunityError("cli-output-too-large")
        if await process.wait():
            raise CommunityError("cli-failed")
        return bytes(buffer)

    try:
        return await asyncio.wait_for(read(), timeout)
    finally:
        if process.returncode is None:
            with suppress(ProcessLookupError):
                process.kill()
            await process.wait()


class DeviceInventory:
    def __init__(self, settings, vetro_url):
        self.settings = settings
        from urllib.parse import urlsplit
        self.ip = str(ipaddress.IPv4Address(settings["tvIp"]))
        if not vetro_url or self.ip != urlsplit(vetro_url).hostname:
            raise CommunityError("target-mismatch")
        self.device = {"model": settings["model"], "tizen": settings["tizen"], "firmware": settings["firmware"], "verified": True}
        self.observed_at = datetime.fromisoformat(settings["verifiedAt"])
        if self.observed_at.tzinfo is None or not version(self.device["tizen"]) or not all(
            isinstance(self.device[key], str) and self.device[key].strip() and self.device[key].lower() != "unknown"
            for key in ("model", "firmware")
        ):
            raise CommunityError("device-attestation")
        self.reviewed = settings.get("reviewed", {})
        self.lock = asyncio.Lock()
    def _identify(self, result, cli_version):
        now = datetime.now(timezone.utc)
        if not timedelta(0) <= now - self.observed_at <= timedelta(days=1):
            raise CommunityError("device-attestation-expired")
        if cli_version.decode().strip() != CLI_VERSION:
            raise CommunityError("cli-version")
        if not result.get("ok") or version(result.get("tizenVersion")) != version(self.device["tizen"]):
            raise CommunityError("tizen-version")
        duid = result.get("duid")
        if not duid or hashlib.sha256(duid.encode()).hexdigest() != self.settings["duidSha256"]:
            raise CommunityError("tv-identity")
        return self.device

    def _inventory(self, result):
        if result.get("ok") is not True or result.get("tv") != self.ip or type(result.get("apps")) is not list:
            raise CommunityError("inventory-unavailable")
        apps = {}
        for row in result["apps"]:
            key = row.get("appId")
            if isinstance(key, str) and APP_ID.fullmatch(key):
                if key in apps:
                    raise CommunityError("duplicate-installed-app")
                apps[key] = {"name": row.get("title"), "version": row.get("version"),
                             "variant": row.get("catalogFile") if row.get("variantRemembered") is True else None}
        return apps


class TizenTools(DeviceInventory):
    def __init__(self, settings, vetro_url):
        super().__init__(settings, vetro_url)
        self.cli = self._executable("apps2samsung", "apps2samsungSha256")
        self.tizen = self._executable("tizenCli", "tizenCliSha256")
        self.serial = settings["sdbSerial"]
        if not re.fullmatch(re.escape(self.ip) + r":26101", self.serial):
            raise CommunityError("unverified-sdb-target")
        self.profile = settings["profile"]
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", self.profile):
            raise CommunityError("signing-profile")

    def _executable(self, key, hash_key):
        path = Path(self.settings[key])
        if not path.is_absolute() or not path.is_file() or path.is_symlink() or file_sha256(path) != self.settings[hash_key]:
            raise CommunityError("tool-pin")
        return path

    async def identify(self):
        cli_version = await run(self.cli, "--version", timeout=10)
        return self._identify(decode(await run(self.cli, "tv", self.ip, "--json")), cli_version)

    async def inventory(self):
        return self._inventory(decode(await run(self.cli, "installed", "--tv", self.ip, "--json")))

    async def install(self, path, row, dispatch):
        expected = tuple(row[k] for k in ("appId", "packageId", "version", "minTizen"))
        try:
            if identity(path) != expected:
                raise CommunityError("manifest-mismatch")
            with tempfile.TemporaryDirectory() as tmp:
                project = Path(tmp) / "project"
                output = Path(tmp) / "out"
                project.mkdir()
                output.mkdir()
                await asyncio.to_thread(unpack, path, project)
                await run(self.tizen, "package", "-t", "wgt", "-s", self.profile, "-o", output, "--", project, timeout=80)
                packages = list(output.glob("*.wgt"))
                if len(packages) != 1 or identity(packages[0]) != expected:
                    raise CommunityError("signed-identity-mismatch")
                with ZipFile(packages[0]) as signed:
                    if not SIGNATURES <= set(signed.namelist()):
                        raise CommunityError("missing-package-signatures")
                await dispatch()
                await run(self.tizen, "install", "-n", packages[0].name, "-s", self.serial, "--", output, timeout=120)
        except (BadZipFile, ElementTree.ParseError, KeyError) as error:
            raise CommunityError("bad-package") from error


class WindowsTools(DeviceInventory):
    def __init__(self, settings, vetro_url):
        super().__init__(settings, vetro_url)
        key_file = Path(settings["windowsTokenFile"])
        if not key_file.is_absolute() or key_file.is_symlink() or key_file.stat().st_size > 256:
            raise CommunityError("worker-key-path")
        self.key = key_file.read_text(encoding="ascii").strip()
        if not re.fullmatch(r"[a-f0-9]{64}", self.key):
            raise CommunityError("worker-key")
        self.socket = None
        self.reply = None
        self.local_package = None
        if "localPackage" in settings:
            item = settings["localPackage"]
            path = Path(key_file.parent, item["file"])
            if (path.name != item["file"] or path.suffix.casefold() != ".wgt" or path.is_symlink()
                    or not re.fullmatch(r"[a-f0-9]{64}", item["sha256"])
                    or not 0 < path.stat().st_size <= 1024 * 1024 or file_sha256(path) != item["sha256"]):
                raise CommunityError("invalid-local-package")
            app_id, package_id, version_name, minimum = identity(path)
            if (not isinstance(app_id, str) or not isinstance(package_id, str) or not APP_ID.fullmatch(app_id)
                    or not APP_ID.fullmatch(package_id) or not version(version_name) or not version(minimum)):
                raise CommunityError("invalid-local-package-identity")
            self.local_package = {"file": path.name, "name": app_id, "appId": app_id, "packageId": package_id,
                                  "version": version_name, "minTizen": minimum, "size": path.stat().st_size,
                                  "sha256": item["sha256"], "localPath": path, "certificate": "public",
                                  "flags": [], "settings": False}

    async def connect(self, request):
        supplied = request.headers.get("Authorization", "")
        if not hmac.compare_digest(supplied.encode(), ("Bearer " + self.key).encode()):
            raise web.HTTPUnauthorized()
        if self.socket is not None:
            raise web.HTTPConflict()
        socket = web.WebSocketResponse(max_msg_size=MAX_OUTPUT)
        self.socket = socket
        try:
            await socket.prepare(request)
            async for message in socket:
                if message.type != WSMsgType.TEXT or self.reply is None or self.reply.done():
                    await socket.close(code=1008)
                    break
                try:
                    self.reply.set_result(json.loads(message.data))
                except ValueError:
                    await socket.close(code=1008)
                    break
        finally:
            self.socket = None
            if self.reply is not None and not self.reply.done():
                self.reply.set_exception(CommunityError("worker-disconnected"))
        return socket

    async def _call(self, action, path=None, row=None):
        socket = self.socket
        if socket is None or socket.closed:
            raise CommunityError("worker-offline")
        self.reply = asyncio.get_running_loop().create_future()
        try:
            async with asyncio.timeout(150):
                body = {"action": action}
                if path is not None:
                    body.update(size=path.stat().st_size, package={key: row[key] for key in
                                ("appId", "packageId", "version", "minTizen", "sha256")})
                await socket.send_json(body)
                if path is not None:
                    with path.open("rb") as source:
                        while chunk := source.read(262144):
                            await socket.send_bytes(chunk)
                result = await self.reply
            if not isinstance(result, dict) or result.get("ok") is not True:
                raise CommunityError("worker-operation-failed")
            return result["result"]
        except (asyncio.TimeoutError, asyncio.CancelledError):
            await socket.close(code=1011)
            raise
        finally:
            self.reply = None

    async def identify(self):
        result = await self._call("identify")
        return self._identify(result["tv"], result["cliVersion"].encode())

    async def inventory(self):
        return self._inventory(await self._call("inventory"))

    async def install(self, path, row, dispatch):
        socket = self.socket
        try:
            await self._call("stage", path, row)
            await dispatch()
            if self.socket is not socket:
                raise CommunityError("worker-disconnected")
            result = await self._call("install")
            if (result.get("appId"), result.get("packageId")) != (row["appId"], row["packageId"]):
                raise CommunityError("worker-installed-identity")
        finally:
            if socket is not None and self.socket is socket and not socket.closed:
                try:
                    await self._call("discard")
                except (OSError, asyncio.TimeoutError, CommunityError):
                    await socket.close(code=1011)


def load_tools(vetro_url):
    source = os.getenv("COREVO_COMMUNITY_CONFIG")
    if not source:
        return None
    path = Path(source)
    if not path.is_absolute() or path.is_symlink() or path.stat().st_size > 262144:
        raise CommunityError("config-path")
    settings = decode(path.read_bytes())
    return (WindowsTools if "windowsTokenFile" in settings else TizenTools)(settings, vetro_url)
