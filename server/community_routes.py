"""Community routes use the existing owner and operation journal."""
import asyncio
from collections import Counter
import hashlib
import json
import logging
from pathlib import Path
import re
import tempfile
import time

import aiohttp
from aiohttp import web

from . import community as catalog
from .community_tizen import WindowsTools, file_sha256, load_tools
from .store import identity, now_ms

LOG = logging.getLogger(__name__)
ERRORS = (OSError, ValueError, TypeError, KeyError, asyncio.TimeoutError, aiohttp.ClientError, catalog.CommunityError)
JOB_KIND = "community"


class Community:
    def __init__(self, api, fail, body, tools=None, source=None):
        self.api, self.fail, self.body = api, fail, body
        self.catalog = source if source is not None else catalog.Catalog(api.config.data_dir)
        self.inventory = {}, {}, None
        self.task = None
        self.tools = tools
        if self.tools is None and api.config.environment == "stable":
            try:
                self.tools = load_tools(api.config.vetro_url)
            except ERRORS:
                LOG.warning("Community installer configuration rejected")
        for row in self._jobs(status="installing"):
            self._finish(row, "failed", "server-restarted-check-inventory")

    async def _index(self, snapshot=None):
        package = self.tools.local_package if isinstance(self.tools, WindowsTools) else None
        if package and snapshot == "local:" + package["sha256"]:
            return {"status": "fresh", "snapshot": snapshot, "apps": {package["file"]: package}}
        return await self.catalog.get()

    def _jobs(self, user=None, status=None, job_id=None):
        query = "SELECT result FROM operations WHERE json_extract(result,'$.kind')=?"
        args = [JOB_KIND]
        for column, value in (("user_id", user), ("status", status), ("id", job_id)):
            if value is not None:
                query += f" AND {column}=?"
                args.append(value)
        return [json.loads(row["result"]) for row in self.api.store.all(query + " ORDER BY created_at DESC LIMIT 100", args)]

    def _finish(self, job, status, reason=None):
        self.api.store.finish_operation(job["id"], {**job, "status": status, "reason": reason, "updatedAt": now_ms()})

    async def _inventory(self):
        if not self.tools or self.tools.lock.locked():
            return self.inventory
        if self.inventory[2] and time.monotonic() - self.inventory[2] < 45:
            return self.inventory
        async with self.tools.lock:
            try:
                device = await self.tools.identify()
                installed = await self.tools.inventory()
                self.inventory = device, installed, time.monotonic()
            except ERRORS:
                self.inventory = {}, {}, None
        return self.inventory

    def _classify(self, row, device, installed, apps):
        alternatives = sum(candidate["appId"] == row["appId"] for candidate in apps.values())
        reviewed = self.tools.reviewed if self.tools else {}
        return catalog.classify(row, device, installed, alternatives, reviewed)

    async def browse(self, request):
        auth = self.api.require(request)
        self.api.throttle("community-read:" + auth["user"]["id"], 45, 60)
        index = await self.catalog.get()
        device, installed, checked = await self._inventory()
        inventory_status = "verified" if checked and time.monotonic() - checked < 45 else "unknown"
        if inventory_status != "verified":
            state = await self.api.physical_state(auth["user"]["id"])
            installed = {row["id"]: row for row in state["apps"]} if state.get("connected") else {}
        if inventory_status != "verified":
            device = {}
        apps = index["apps"]
        variants = Counter(row["appId"] for row in apps.values())
        reviewed = self.tools.reviewed if self.tools else {}
        rows = []
        for row in apps.values():
            compatibility, update = catalog.classify(row, device, installed, variants[row["appId"]], reviewed)
            rows.append({key: value for key, value in row.items() if key not in {"url", "sha256", "size"}} |
                        {"compatibility": compatibility, "update": update if inventory_status == "verified" else "unknown",
                         "installed": True if row["appId"] in installed else False if inventory_status == "verified" else None})
        return web.json_response({**index, "apps": rows, "device": device, "inventoryStatus": inventory_status,
                                  "installerConfigured": bool(self.tools),
                                  "localPackage": ({"file": self.tools.local_package["file"],
                                                     "snapshot": "local:" + self.tools.local_package["sha256"]}
                                                   if isinstance(self.tools, WindowsTools) and self.tools.local_package else None),
                                  "jobs": self._jobs(auth["user"]["id"]) if auth["user"]["role"] == "owner" else []})

    def _owner(self, request, *, approve=False):
        if self.api.config.environment != "stable":
            self.fail("community-read-only", "Installationsjobb är avstängda i den här miljön.", 403)
        return self.api.require(request, scope="control", roles={"owner"}, session=approve)

    def _candidate(self, index, file, snapshot):
        if index["status"] != "fresh" or index.get("snapshot") != snapshot or file not in index["apps"]:
            self.fail("catalog-changed", "Katalogen måste uppdateras innan appen kan väljas.", 409)
        return index["apps"][file]

    async def request_job(self, request, data=None):
        auth = self._owner(request)
        user = auth["user"]["id"]
        self.api.throttle("community-request:" + user, 10, 60)
        if data is None:
            data = await self.body(request, ("file", "snapshot", "requestKey"), limit=1024)
        if any(not isinstance(data[key], str) for key in data) or not re.fullmatch(r"[a-f0-9]{32}", data["requestKey"]):
            self.fail("invalid-install-request", "Ogiltig paketbegäran.")
        body_hash = hashlib.sha256(("community:" + data["snapshot"] + ":" + data["file"]).encode()).hexdigest()
        index = await self._index(data["snapshot"])
        row = self._candidate(index, data["file"], data["snapshot"])
        device, installed, checked = await self._inventory()
        compatibility, update = self._classify(row, device, installed, index["apps"])
        if not checked or compatibility != "verified" or (row["appId"] in installed and update != "available"):
            self.fail("package-unverified", "Paketets kompatibilitet eller uppdatering saknar verifiering.", 409)
        # Inventory and catalog checks above can yield to a concurrent retry.
        prior = self.api.store.one("SELECT body_hash,result FROM operations WHERE user_id=? AND request_key=?", (user, data["requestKey"]))
        if prior:
            if prior["body_hash"] != body_hash:
                self.fail("operation-conflict", "Begäran används redan för en annan åtgärd.", 409)
            return web.json_response(json.loads(prior["result"]), status=202)
        for existing in self._jobs(user, status="waiting_approval") + self._jobs(user, status="installing"):
            if existing["file"] == row["file"] and existing["snapshot"] == data["snapshot"]:
                return web.json_response(existing, status=202)
        if self.api.store.one("SELECT count(*) AS n FROM operations")["n"] >= 20000:
            self.fail("journal-full", "Installationsjournalen är full.", 503)
        job = {"id": identity(), "kind": JOB_KIND, "snapshot": data["snapshot"], "file": row["file"],
               "appId": row["appId"], "name": row["name"], "version": row["version"],
               "status": "waiting_approval", "createdAt": now_ms()}
        self.api.store.db.execute("INSERT INTO operations VALUES(?,?,?,?,?,?,?)",
                                  (job["id"], user, data["requestKey"], body_hash, job["status"], json.dumps(job), job["createdAt"]))
        return web.json_response(job, status=202)

    async def worker(self, request):
        if not isinstance(self.tools, WindowsTools):
            raise web.HTTPNotFound()
        return await self.tools.connect(request)

    def job_status(self, request, job_id):
        auth = self._owner(request)
        jobs = self._jobs(auth["user"]["id"], job_id=job_id)
        if not jobs:
            self.fail("job-not-found", "Installationsjobbet finns inte.", 404)
        return jobs[0]

    async def approve_job(self, request):
        auth = self._owner(request, approve=True)
        user = auth["user"]["id"]
        self.api.throttle("community-approve:" + user, 8, 60)
        jobs = self._jobs(user, job_id=request.match_info["job"])
        if not jobs:
            self.fail("job-not-found", "Installationsjobbet finns inte.", 404)
        job = jobs[0]
        if job["status"] != "waiting_approval":
            return web.json_response(job, status=202)
        index = await self._index(job["snapshot"])
        if index["status"] == "fresh" and (index.get("snapshot") != job["snapshot"] or job["file"] not in index["apps"]):
            if self._jobs(user, status="waiting_approval", job_id=job["id"]):
                self._finish(job, "failed", "catalog-changed")
        row = self._candidate(index, job["file"], job["snapshot"])
        request["auth"] = self.api.authenticate(request)
        if self._owner(request, approve=True)["user"]["id"] != user:
            self.fail("approval-owner-changed", "Ägarsessionen ändrades innan installationen kunde godkännas.", 403)
        if self.tools is None or self.task is not None and not self.task.done():
            self.fail("installer-busy", "Installationsverktyget saknas eller arbetar redan.", 409)
        active = self._jobs(user, job_id=job["id"])[0]
        if active["status"] != "waiting_approval":
            return web.json_response(active, status=202)
        self._finish(job, "installing")
        self.task = asyncio.create_task(self._install(request, user, job, row))
        return web.json_response({**job, "status": "installing"}, status=202)

    async def _install(self, request, user, job, row):
        started = False
        try:
            async with self.tools.lock:
                device = await self.tools.identify()
                before = await self.tools.inventory()
                index = await self._index(job["snapshot"])
                current = index["apps"].get(job["file"])
                if (index["status"] != "fresh" or job["snapshot"] != index.get("snapshot")
                        or current != row):
                    raise catalog.CommunityError("catalog-changed")
                compatible, update = self._classify(row, device, before, index["apps"])
                if compatible != "verified" or row["appId"] in before and update != "available":
                    raise catalog.CommunityError("inventory-changed")
                prefix = row["packageId"] + "."
                if any(key.startswith(prefix) and key != row["appId"] for key in before):
                    raise catalog.CommunityError("package-id-in-use")
                with tempfile.TemporaryDirectory() as temporary:
                    path = Path(temporary) / row["file"]
                    with path.open("xb") as target:
                        if "localPath" in row:
                            with row["localPath"].open("rb") as source:
                                target.write(source.read(row["size"] + 1))
                        else:
                            await self.catalog.fetch(row["url"], row["size"], target, row["sha256"])
                    if "localPath" in row and (path.stat().st_size != row["size"] or file_sha256(path) != row["sha256"]):
                        raise catalog.CommunityError("local-package-hash")

                    async def dispatch():
                        nonlocal started
                        state = await self.api.physical_state(user, force=True)
                        latest = await self._index(job["snapshot"])
                        request["auth"] = self.api.authenticate(request)
                        owner = self._owner(request, approve=True)
                        if (owner["user"]["id"] != user
                                or not state["connected"] or state.get("model") != device["model"]
                                or latest["status"] != "fresh" or latest.get("snapshot") != job["snapshot"]):
                            raise catalog.CommunityError("approval-or-tv-changed")
                        started = True

                    try:
                        async with self.api.command_lock:
                            await self.tools.install(path, row, dispatch)
                    finally:
                        self.inventory = {}, {}, None
                    after = await self.tools.inventory()
                    found = after.get(row["appId"], {})
                    if not started or found.get("version") != row["version"]:
                        raise catalog.CommunityError("inventory-did-not-confirm")
                    self.inventory = device, after, time.monotonic()
                    self.api.store.epoch(increment=True)
                    self._finish(job, "installed")
        except asyncio.CancelledError:
            self._finish(job, "failed", "interrupted-check-inventory" if started else "interrupted")
            raise
        except Exception as error:
            # Third-party stderr and device/user identities stay out of the activity log.
            LOG.warning("Community job %s: %s", job["id"], type(error).__name__)
            self._finish(job, "failed", "check-inventory" if started else "preflight-failed")

    async def close(self):
        if self.task is not None and not self.task.done():
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        if isinstance(self.tools, WindowsTools) and self.tools.socket is not None:
            await self.tools.socket.close(code=1001)
