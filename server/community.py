"""Verified Apps2Samsung catalog v1 and Corevo install job state."""
import asyncio
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import unquote, urlsplit

import aiohttp
from yarl import URL

CATALOG_URL = "https://apps2samsung.com/catalog/resolved.json.signed"
RELEASE_URL = "https://github.com/Apps2Samsung/tizen-community-packages/releases/download/"
PUBLIC_KEY = Path(__file__).with_name("community-catalog-public.txt")
MAX_METADATA = 8 * 1024 * 1024
MAX_PACKAGE = 512 * 1024 * 1024
FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,160}\.(?:wgt|tpk)\Z", re.I)
HASH = re.compile(r"sha256:[0-9a-f]{64}\Z")
APP_ID = re.compile(r"[A-Za-z0-9_.-]{1,155}\Z")
PROTECTED_IDS = {"garagehome", "vetrotvapp", "if0phqzw47", "org.volt", "org.volt.apps", "com.samsung.tv.store"}


class CommunityError(Exception):
    pass


def object_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise CommunityError("duplicate-key")
        result[key] = value
    return result


def decode(data):
    return json.loads(data, object_pairs_hook=object_pairs)


def version(text):
    if isinstance(text, str) and re.fullmatch(r"\d{1,8}(?:\.\d{1,8}){0,3}", text, re.ASCII):
        components = [int(part) for part in text.split(".")]
        return tuple(components + [0] * (4 - len(components)))
    return None


def verify_envelope(raw, now):
    if len(raw) > MAX_METADATA:
        raise CommunityError("snapshot-too-large")
    line, payload = raw.split(b"\n", 1)
    signature = base64.b64decode(line, validate=True)
    if len(signature) != 384:
        raise CommunityError("signature")
    with tempfile.TemporaryDirectory() as path:
        sig = Path(path) / "sig"
        sig.write_bytes(signature)
        checked = subprocess.run(
            ["openssl", "dgst", "-sha256", "-verify", str(PUBLIC_KEY), "-signature", str(sig)],
            input=payload, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=False,
        )
    if checked.returncode:
        raise CommunityError("signature")
    snapshot = decode(payload)
    generated = datetime.fromisoformat(snapshot["generatedAt"])
    if snapshot["schemaVersion"] != 1 or generated.tzinfo is None or generated > now + timedelta(hours=1):
        raise CommunityError("snapshot-format-or-time")
    providers = [p for p in snapshot["providers"] if p["id"] == "tizen-community"]
    if len(providers) != 1 or not providers[0].get("ok"):
        raise CommunityError("provider")
    provider = providers[0]
    release = provider["releases"][0]
    tag = release["tag_name"]
    if not re.fullmatch(r"community-\d{1,12}", tag) or release["catalog_url"] != RELEASE_URL + tag + "/catalog.json":
        raise CommunityError("release")
    return hashlib.sha256(payload).hexdigest(), generated, release, provider["catalog"]


def rows_for(release, catalog, signed_catalog):
    if catalog.get("schemaVersion") != 1 or signed_catalog.get("schemaVersion") != 1:
        raise CommunityError("catalog-schema")
    by_file = {}
    for entry in release["assets"]:
        if entry["name"] in by_file:
            raise CommunityError("duplicate-asset")
        by_file[entry["name"]] = entry
    signed_apps = {entry["file"]: entry for entry in signed_catalog["apps"]}
    removed = catalog.get("removed", []) + signed_catalog.get("removed", [])
    removed_files = {name for item in removed for name in item.get("files", [])}
    removed_ids = {name for item in removed for key in ("app_ids", "package_ids") for name in item.get(key, [])}
    removed_sources = {(item.get("host"), item.get("repo")) for item in removed}
    rows = {}
    for row in catalog["apps"]:
        name = row["file"]
        if name in rows:
            raise CommunityError("duplicate-file")
        if not FILE.fullmatch(name) or name in removed_files:
            continue
        asset, signed = by_file.get(name), signed_apps.get(name)
        if not asset or not signed:
            continue
        if any(row.get(key) != signed.get(key) for key in ("name", "repo", "host", "app_id", "package_id", "variant", "version", "required_version")):
            continue
        if any(row.get(key) != asset.get(asset_key) for key, asset_key in
               (("app_id", "app_id"), ("package_id", "package_id"), ("version", "package_version"), ("required_version", "required_version"))):
            continue
        ids = (row.get("app_id"), row.get("package_id"))
        if any(value in removed_ids for value in ids) or (row.get("host"), row.get("repo")) in removed_sources:
            continue
        if row.get("adult") is True or signed.get("adult") is True:
            continue
        url = asset.get("browser_download_url", "")
        target = RELEASE_URL + release["tag_name"] + "/"
        if urlsplit(url).query or urlsplit(url).fragment or not url.startswith(target) or unquote(url[len(target):]) != name:
            continue
        size, checksum = asset.get("size"), asset.get("digest")
        if type(size) is not int or not 0 < size <= MAX_PACKAGE or not isinstance(checksum, str) or not HASH.fullmatch(checksum):
            continue
        flagged = sorted(set(row.get("flags") or []) | set(signed.get("flags") or []))
        settings = row.get("user_settings") or signed.get("user_settings") or []
        host = {"github": "github.com", "gitlab": "gitlab.com"}.get(row.get("host"))
        repo = row.get("repo", "")
        source = "https://" + host + "/" + repo if host and re.fullmatch(r"[\w.-]+(?:/[\w.-]+)+", repo, re.ASCII) else None
        rows[name] = {
            "file": name, "name": str(row["name"])[:120], "description": str(row.get("description", ""))[:500],
            "category": row.get("category"), "variant": row.get("variant"), "source": source,
            "appId": ids[0], "packageId": ids[1], "version": row.get("version"), "minTizen": row.get("required_version"),
            "flags": flagged, "certificate": "partner" if "partner" in (row.get("cert_level"), signed.get("cert_level")) else "public",
            "settings": bool(settings),
            "settingNames": [str(entry.get("label") or entry.get("key") or entry.get("id"))[:80]
                             for entry in settings if isinstance(entry, dict) and (entry.get("label") or entry.get("key") or entry.get("id"))]
                            if isinstance(settings, list) else [],
            "size": size, "sha256": checksum[7:], "url": url,
        }
    return rows


async def download(url, maximum, sink=None, content_digest=None):
    allowed = {"apps2samsung.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=90), auto_decompress=False) as client:
        for _ in range(4):
            parsed = urlsplit(url)
            if parsed.scheme != "https" or parsed.netloc not in allowed:
                raise CommunityError("download-origin")
            async with client.get(url, allow_redirects=False, headers={"Accept-Encoding": "identity"}) as response:
                if response.status in {301, 302, 303, 307, 308}:
                    url = str(response.url.join(URL(response.headers["Location"])))
                    continue
                response.raise_for_status()
                if response.headers.get("Content-Encoding") not in {None, "identity"}:
                    raise CommunityError("download-encoding")
                digest = hashlib.sha256()
                length = 0
                payload = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    length += len(chunk)
                    if length > maximum:
                        raise CommunityError("download-size")
                    digest.update(chunk)
                    if sink is None:
                        payload.extend(chunk)
                    else:
                        sink.write(chunk)
                if content_digest is not None and (length != maximum or digest.hexdigest() != content_digest):
                    raise CommunityError("package-hash")
                return bytes(payload)
    raise CommunityError("redirect-limit")


class Catalog:
    def __init__(self, directory, fetch=download, verify=verify_envelope, clock=lambda: datetime.now(timezone.utc)):
        self.path = directory / "community-snapshot.json"
        self.fetch, self.verify, self.clock = fetch, verify, clock
        self.snapshot = None
        self.last_attempt = None
        self.problem = None
        self.lock = asyncio.Lock()

    async def _read(self, raw, metadata=None):
        key, generated, release, embedded = await asyncio.to_thread(self.verify, raw, self.clock())
        if metadata is None:
            metadata = await self.fetch(release["catalog_url"], MAX_METADATA)
        entries = rows_for(release, decode(metadata), embedded)
        return key, generated, release["tag_name"], entries, metadata

    async def get(self):
        async with self.lock:
            now = self.clock()
            if self.last_attempt and now - self.last_attempt < timedelta(minutes=30):
                return self.status(now)
            self.last_attempt = now
            errors = (OSError, ValueError, TypeError, KeyError, IndexError, aiohttp.ClientError,
                      asyncio.TimeoutError, subprocess.SubprocessError, CommunityError)
            if self.snapshot is None and self.path.is_file():
                try:
                    if self.path.stat().st_size > 3 * MAX_METADATA:
                        raise CommunityError("cache-size")
                    cached = decode(self.path.read_bytes())
                    raw = base64.b64decode(cached["envelope"], validate=True)
                    # Trust the embedded, signed catalog across restarts. A fresh HTTPS read
                    # must confirm settings before installations are available again.
                    key, generated, release, embedded = await asyncio.to_thread(self.verify, raw, now)
                    self.snapshot = key, generated, release["tag_name"], rows_for(release, embedded, embedded), None
                except errors:
                    self.problem = "error"
            try:
                raw = await self.fetch(CATALOG_URL, MAX_METADATA)
                latest = await self._read(raw)
                if (self.snapshot and latest[1] <= self.snapshot[1] and
                        (latest[1] < self.snapshot[1] or latest[0] != self.snapshot[0])):
                    raise CommunityError("snapshot-rollback")
                if now - latest[1] > timedelta(days=7):
                    raise CommunityError("snapshot-expired")
                with tempfile.NamedTemporaryFile(dir=self.path.parent, delete=False) as output:
                    temp = Path(output.name)
                    output.write(json.dumps({"envelope": base64.b64encode(raw).decode()}).encode())
                try:
                    os.replace(temp, self.path)
                finally:
                    temp.unlink(missing_ok=True)
                self.snapshot, self.problem = latest, None
            except errors as exc:
                self.problem = "offline" if isinstance(exc, (aiohttp.ClientError, asyncio.TimeoutError)) else "error"
            return self.status(now)

    def status(self, now):
        if self.snapshot is None:
            return {"status": self.problem or "offline", "apps": {}}
        key, generated, tag, apps, metadata = self.snapshot
        stale = now - generated > timedelta(days=1) or metadata is None
        return {"status": self.problem or ("stale" if stale else "fresh"), "stale": stale,
                "snapshot": key, "generatedAt": generated.isoformat(), "release": tag, "apps": apps}


def classify(row, device, installed, variants, reviewed):
    minimum = version(row.get("minTizen"))
    actual = version(device.get("tizen"))
    identity = all(isinstance(row.get(key), str) and APP_ID.fullmatch(row[key]) for key in ("appId", "packageId"))
    supported = (
        identity and row["file"].lower().endswith(".wgt") and row["appId"].startswith(row["packageId"] + ".")
        and row["packageId"].casefold() not in PROTECTED_IDS
        and row["certificate"] == "public" and not row["settings"] and not row["flags"]
    )
    if actual and minimum and actual < minimum:
        compatibility = "incompatible"
    elif actual and minimum and supported and reviewed.get(row["sha256"]) == device and device.get("verified") is True:
        compatibility = "verified"
    else:
        compatibility = "unknown"
    found = installed.get(row["appId"])
    before, after = version(found.get("version")) if found else None, version(row["version"])
    update = "unknown"
    if found and before and after and (variants == 1 or found.get("variant") == row["file"]):
        update = "available" if before < after else "current" if before == after else "installed-newer"
    return compatibility, update
