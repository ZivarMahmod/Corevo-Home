"""Same-origin Remote API. Run with ``python -m server``; no production defaults."""
import asyncio
import hashlib
import hmac
import json
import logging
import mimetypes
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import sqlite3
import stat
from urllib.parse import urlsplit

from aiohttp import web

from . import VERSION
from .community_routes import Community
from .adapter import APP_ID, AdapterError, DisconnectedAdapter, VetroAdapter, valid_r3_revision
from .config import Config
from .home_lights import HomeLights
from .store import Store, digest, identity, now_ms, password_hash, password_matches, public_user
from .mcp_read import handler as mcp_read_handler
from corevo_mcp import VETRO_SETTINGS


LOGGER = logging.getLogger("corevo.server")
COOKIE = "corevo_session"
ROLES = {"owner", "controller", "viewer"}
MUTATING = {"POST", "PUT", "PATCH", "DELETE"}
PUBLIC_AUTH = {"/api/v1/auth/setup", "/api/v1/auth/login", "/api/v1/auth/redeem"}
SAFE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,150}\Z")
SAFE_KEY = re.compile(r"[A-Za-z0-9_.:-]{12,96}\Z")


class APIError(Exception):
    def __init__(self, code, message, status=400, headers=None):
        self.code, self.message, self.status, self.headers = code, message, status, headers


def fail(code, message, status=400):
    raise APIError(code, message, status)


def result(value, status=200):
    return web.json_response(value, status=status)


def unique_json(text):
    def pairs(items):
        value = {}
        for key, item in items:
            if key in value:
                raise ValueError("Duplicate key")
            value[key] = item
        return value
    def constant(_value):
        raise ValueError("Nonfinite JSON")
    return json.loads(text, object_pairs_hook=pairs, parse_constant=constant)


async def body(request, required=(), optional=(), limit=16384):
    if request.content_type != "application/json":
        fail("json-required", "Begäran måste innehålla JSON.", 415)
    raw = await request.read()
    if len(raw) > limit:
        fail("body-too-large", "Begäran är för stor.", 413)
    try:
        value = unique_json(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError, RecursionError):
        fail("invalid-json", "Ogiltig JSON.")
    if not isinstance(value, dict) or set(value) - set(required) - set(optional) or set(required) - set(value):
        fail("invalid-fields", "Begäran innehåller fel fält.")
    return value


def text(value, minimum, maximum, label="text"):
    if (not isinstance(value, str) or not minimum <= len(value) <= maximum
            or any(ord(c) < 32 or ord(c) == 127 for c in value)):
        fail("invalid-field", "Ogiltigt fält: " + label)
    return value


def account_fields(data):
    username = text(data["username"], 3, 40, "användarnamn").lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{2,39}", username):
        fail("invalid-username", "Användarnamnet får innehålla bokstäver a–z, siffror, punkt, bindestreck och understreck.")
    password = text(data["password"], 12, 128, "lösenord (minst 12 tecken)")
    display_name = text(data.get("displayName") or username, 1, 80, "visningsnamn").strip()
    if not display_name:
        fail("invalid-name", "Ange ett visningsnamn.")
    return username, password, display_name


def safe_open(root: Path, relative: str):
    """Open each path component relative to a descriptor; never follow symlinks."""
    parts = relative.split("/")
    if not parts or any(part in {"", ".", ".."} or not SAFE_NAME.fullmatch(part) for part in parts):
        raise FileNotFoundError("Unsafe path")
    if not root.is_absolute():
        raise FileNotFoundError("Absolute root required")
    nofollow = getattr(os, "O_NOFOLLOW", 0)
    directory = getattr(os, "O_DIRECTORY", 0)
    fd = os.open(root.anchor, os.O_RDONLY | directory | nofollow)
    try:
        for component in list(root.parts[1:]) + parts[:-1]:
            next_fd = os.open(component, os.O_RDONLY | directory | nofollow, dir_fd=fd)
            os.close(fd)
            fd = next_fd
        file_fd = os.open(parts[-1], os.O_RDONLY | nofollow, dir_fd=fd)
        info = os.fstat(file_fd)
        if not stat.S_ISREG(info.st_mode):
            os.close(file_fd)
            raise FileNotFoundError("Regular files required")
        return file_fd, info
    finally:
        os.close(fd)


def validate_playlist(data: bytes):
    if len(data) > 131072:
        raise ValueError("Playlist too large")
    content = data.decode("utf-8-sig")
    if not content.startswith("#EXTM3U\n") and not content.startswith("#EXTM3U\r\n"):
        raise ValueError("Invalid HLS playlist")
    references = []
    for line in content.splitlines():
        line = line.strip()
        if not line:
            continue
        uris = re.findall(r'URI="([^"]+)"', line) if line.startswith("#") else [line]
        if "URI=" in line and not uris:
            raise ValueError("Unsupported playlist URI")
        for uri in uris:
            if (any(part in {"", ".", ".."} or not SAFE_NAME.fullmatch(part) for part in uri.split("/"))
                    or Path(uri).suffix.lower() not in {".m3u8", ".ts", ".m4s", ".mp4", ".aac", ".key"}):
                raise ValueError("HLS resources must be local authenticated paths")
            references.append(uri)
    if not references:
        raise ValueError("HLS source has no segments")
    return content, references


class API:
    def __init__(self, config, adapter):
        self.config = config
        self.store = Store(config.data_dir, config.environment)
        self.adapter = adapter
        self.lease = None
        self.command_lock = asyncio.Lock()
        self.state_lock = asyncio.Lock()
        # Hash work for nonexistent users has comparable cost; no account enumeration.
        self.dummy_password = password_hash(secrets.token_urlsafe(24))

    def authenticate(self, request):
        authorization = request.headers.get("Authorization")
        at = now_ms()
        if authorization:
            if not authorization.startswith("Bearer ") or len(authorization) > 160:
                fail("invalid-token", "Ogiltig åtkomstnyckel.", 401)
            token = authorization[7:]
            row = self.store.one("SELECT t.*,u.username,u.display_name,u.role,u.created_at AS user_created_at "
                                 "FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.hash=? AND t.expires_at>?", (digest(token), at))
            if row is None:
                fail("invalid-token", "Åtkomstnyckeln saknas, har gått ut eller har återkallats.", 401)
            if not row["last_used_at"] or at - row["last_used_at"] > 60000:
                self.store.db.execute("UPDATE tokens SET last_used_at=? WHERE id=?", (at, row["id"]))
            user = {"id": row["user_id"], "username": row["username"], "displayName": row["display_name"],
                    "role": row["role"], "createdAt": row["user_created_at"]}
            return {"kind": "token", "user": user, "scopes": json.loads(row["scopes"]), "tokenId": row["id"], "csrf": None}
        token = request.cookies.get(COOKIE, "")
        if not token or len(token) > 100:
            return None
        row = self.store.one("SELECT s.hash,s.csrf,u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires_at>?", (digest(token), at))
        return {"kind": "session", "user": public_user(row), "csrf": row["csrf"], "sessionHash": row["hash"], "scopes": ["read", "control"]} if row else None

    def require(self, request, *, scope="read", roles=None, session=False):
        auth = request.get("auth")
        if not auth:
            fail("authentication-required", "Logga in för att fortsätta.", 401)
        if session and auth["kind"] != "session":
            fail("session-required", "Den här åtgärden kräver en inloggad användarsession.", 403)
        if scope not in auth["scopes"]:
            fail("scope-denied", "Åtkomstnyckeln saknar rättighet för åtgärden.", 403)
        if roles and auth["user"]["role"] not in roles:
            fail("role-denied", "Din roll får inte utföra åtgärden.", 403)
        return auth

    def throttle(self, key, count, seconds):
        retry = self.store.hit_limit(key, count, seconds * 1000)
        if retry:
            raise APIError("rate-limited", "För många försök. Vänta en stund och försök igen.", 429, {"Retry-After": str(retry)})

    def session_payload(self, auth=None):
        return {"authenticated": bool(auth), "user": auth["user"] if auth else None,
                "csrfToken": auth["csrf"] if auth else None, "environment": self.config.environment,
                "version": VERSION, "setupRequired": not bool(self.store.one("SELECT 1 FROM users LIMIT 1")),
                "previewUrl": self.config.preview_url or None}

    def signed_in(self, user):
        cookie, csrf = self.store.session(user["id"], self.config.session_seconds)
        response = result(self.session_payload({"user": public_user(user), "csrf": csrf}))
        response.set_cookie(COOKIE, cookie, httponly=True, samesite="Strict", secure=self.config.origin.startswith("https:"),
                            path="/", max_age=self.config.session_seconds)
        return response

    async def session_get(self, request):
        return result(self.session_payload(request.get("auth")))

    async def setup(self, request):
        self.throttle("setup:" + (request.remote or "unknown"), 10, 900)
        data = await body(request, ("bootstrapToken", "username", "password"), ("displayName",), 4096)
        token = text(data["bootstrapToken"], 1, 256, "bootstrapToken")
        if not self.config.bootstrap_token or not hmac.compare_digest(token, self.config.bootstrap_token):
            fail("setup-denied", "Ogiltig engångsnyckel för första installationen.", 403)
        if self.store.one("SELECT 1 FROM users LIMIT 1"):
            fail("setup-completed", "Hushållets ägare har redan skapats.", 409)
        username, password, name = account_fields(data)
        hashed = await asyncio.to_thread(password_hash, password)
        with self.store.transaction():
            if self.store.one("SELECT 1 FROM users LIMIT 1"):
                fail("setup-completed", "Hushållets ägare har redan skapats.", 409)
            user = self.store.create_user(username, name, hashed, "owner")
        return self.signed_in(user)

    async def login(self, request):
        self.throttle("login-ip:" + (request.remote or "unknown"), 30, 900)
        data = await body(request, ("username", "password"), limit=4096)
        username = text(data["username"], 1, 40, "användarnamn").lower()
        password = text(data["password"], 1, 128, "lösenord")
        self.throttle("login-user:" + username, 12, 900)
        user = self.store.one("SELECT * FROM users WHERE username=?", (username,))
        matched = await asyncio.to_thread(password_matches, password, user["password"] if user else self.dummy_password)
        if not matched or user is None:
            fail("login-failed", "Fel användarnamn eller lösenord.", 401)
        return self.signed_in(user)

    async def logout(self, request):
        auth = self.require(request, session=True)
        self.store.db.execute("DELETE FROM sessions WHERE hash=?", (auth["sessionHash"],))
        if self.lease and self.lease["ownerId"] == auth["user"]["id"]:
            self.lease = None
        response = result({"ok": True})
        response.del_cookie(COOKIE, path="/", httponly=True, samesite="Strict", secure=self.config.origin.startswith("https:"))
        return response

    async def users(self, request):
        self.require(request, roles={"owner"}, session=True)
        return result({"users": [public_user(row) for row in self.store.all("SELECT * FROM users ORDER BY created_at,id")]})

    async def invites(self, request):
        auth = self.require(request, roles={"owner"}, session=True)
        if request.method == "GET":
            rows = self.store.all("SELECT * FROM invites WHERE revoked=0 AND expires_at>? ORDER BY expires_at DESC", (now_ms(),))
            return result({"invites": [{"id": row["id"], "role": row["role"], "displayName": row["display_name"],
                                         "expiresAt": row["expires_at"], "usedAt": row["used_at"]} for row in rows]})
        data = await body(request, ("role",), ("displayName",))
        if not isinstance(data["role"], str) or data["role"] not in ROLES:
            fail("invalid-role", "Välj ägare, användare eller tittare.")
        name = text(data.get("displayName") or "Ny medlem", 1, 80, "visningsnamn")
        self.throttle("invites:" + auth["user"]["id"], 20, 3600)
        if self.store.one("SELECT count(*) AS n FROM invites WHERE used_at IS NULL AND revoked=0 AND expires_at>?", (now_ms(),))["n"] >= 50:
            fail("invite-limit", "Hushållet har för många väntande inbjudningar.", 409)
        token, invite_id, expiry = "cv_inv_" + secrets.token_urlsafe(32), identity(), now_ms() + 86400000
        self.store.db.execute("INSERT INTO invites VALUES(?,?,?,?,?,?,NULL,0)", (invite_id, digest(token), data["role"], name, auth["user"]["id"], expiry))
        return result({"id": invite_id, "token": token, "role": data["role"], "displayName": name, "expiresAt": expiry}, 201)

    async def invite_delete(self, request):
        self.require(request, roles={"owner"}, session=True)
        self.store.db.execute("UPDATE invites SET revoked=1 WHERE id=?", (request.match_info["id"],))
        return result({"ok": True})

    async def redeem(self, request):
        self.throttle("redeem:" + (request.remote or "unknown"), 20, 900)
        data = await body(request, ("token", "username", "password"), ("displayName",), 4096)
        token = text(data["token"], 1, 100, "inbjudan")
        invite = self.store.one("SELECT * FROM invites WHERE hash=? AND used_at IS NULL AND revoked=0 AND expires_at>?", (digest(token), now_ms()))
        if not invite:
            fail("invite-invalid", "Inbjudan har använts, gått ut eller återkallats.", 403)
        username, password, name = account_fields({**data, "displayName": data.get("displayName") or invite["display_name"]})
        hashed = await asyncio.to_thread(password_hash, password)
        with self.store.transaction():
            invite = self.store.one("SELECT * FROM invites WHERE hash=? AND used_at IS NULL AND revoked=0 AND expires_at>?", (digest(token), now_ms()))
            if not invite:
                fail("invite-invalid", "Inbjudan är inte längre giltig.", 403)
            if self.store.one("SELECT count(*) AS n FROM users")["n"] >= 100:
                fail("household-limit", "Hushållet har nått gränsen för användare.", 409)
            if self.store.one("SELECT 1 FROM users WHERE username=?", (username,)):
                fail("username-unavailable", "Användarnamnet är upptaget.", 409)
            user = self.store.create_user(username, name, hashed, invite["role"])
            self.store.db.execute("UPDATE invites SET used_at=? WHERE id=?", (now_ms(), invite["id"]))
        return self.signed_in(user)

    async def user_change(self, request):
        self.require(request, roles={"owner"}, session=True)
        user_id = request.match_info["id"]
        with self.store.transaction():
            target = self.store.one("SELECT * FROM users WHERE id=?", (user_id,))
            if not target:
                fail("user-not-found", "Användaren finns inte.", 404)
            if request.method == "DELETE":
                if target["role"] == "owner" and self.store.one("SELECT count(*) AS n FROM users WHERE role='owner'")["n"] <= 1:
                    fail("last-owner", "Den sista ägaren kan inte tas bort.", 409)
                self.store.db.execute("DELETE FROM users WHERE id=?", (user_id,))
            else:
                self.store.revoke_user(user_id)
        if self.lease and self.lease["ownerId"] == user_id:
            self.lease = None
        return result({"ok": True})

    async def profile(self, request):
        auth = self.require(request, session=request.method != "GET")
        user_id = auth["user"]["id"]
        if request.method == "PUT":
            data = await body(request, ("baseRevision", "preferences"))
            preferences = data["preferences"]
            if not isinstance(preferences, dict) or set(preferences) - {"favorites", "sort", "theme", "layout"}:
                fail("invalid-preferences", "Ogiltiga profilinställningar.")
            favorites = preferences.get("favorites", [])
            if (not isinstance(favorites, list) or len(favorites) > 150 or any(not isinstance(item, str) or not APP_ID.fullmatch(item) for item in favorites)
                    or len(set(favorites)) != len(favorites)):
                fail("invalid-favorites", "Favoritlistan innehåller ogiltiga eller dubbla appar.")
            if (any(not isinstance(preferences.get(key, ""), str) for key in ("sort", "theme", "layout") if key in preferences)
                    or preferences.get("sort", "manual") not in {"manual", "name", "recent"}
                    or preferences.get("theme", "dark") not in {"dark", "light", "system"}
                    or preferences.get("layout", "dashboard") not in {"dashboard", "compact", "cinema", "signage"}):
                fail("invalid-preferences", "Ogiltigt sorterings-, tema- eller layoutval.")
            base = data["baseRevision"]
            if not isinstance(base, str) or not re.fullmatch(r"\d{1,12}", base):
                fail("invalid-revision", "Ogiltig profilrevision.")
            clean = {"favorites": favorites, "sort": preferences.get("sort", "manual"),
                     "theme": preferences.get("theme", "dark"), "layout": preferences.get("layout", "dashboard")}
            changed = self.store.db.execute("UPDATE profiles SET revision=revision+1,preferences=? WHERE user_id=? AND revision=?", (json.dumps(clean), user_id, int(base))).rowcount
            if not changed:
                fail("revision-conflict", "Profilen har ändrats på en annan enhet. Läs in den igen.", 409)
        row = self.store.one("SELECT * FROM profiles WHERE user_id=?", (user_id,))
        return result({"revision": str(row["revision"]), "preferences": json.loads(row["preferences"])})

    async def tokens(self, request):
        auth = self.require(request, session=True)
        user_id = auth["user"]["id"]
        if request.method == "GET":
            rows = self.store.all("SELECT * FROM tokens WHERE user_id=? AND expires_at>? ORDER BY created_at DESC", (user_id, now_ms()))
            return result({"tokens": [{"id": row["id"], "name": row["name"], "scopes": json.loads(row["scopes"]), "createdAt": row["created_at"],
                                       "expiresAt": row["expires_at"], "lastUsedAt": row["last_used_at"]} for row in rows]})
        data = await body(request, ("name", "scopes"), ("expiresInDays",))
        name = text(data["name"], 1, 80, "nyckelnamn")
        scopes = data["scopes"]
        days = data.get("expiresInDays", 30)
        if (not isinstance(scopes, list) or not scopes or any(not isinstance(scope, str) or scope not in {"read", "control"} for scope in scopes)
                or len(scopes) != len(set(scopes)) or type(days) is not int or not 1 <= days <= 90):
            fail("invalid-scopes", "Välj läsning/styrning och en giltighetstid på 1–90 dagar.")
        if "control" in scopes and auth["user"]["role"] == "viewer":
            fail("role-denied", "Tittare kan bara skapa läsnycklar.", 403)
        self.store.db.execute("DELETE FROM tokens WHERE expires_at<=?", (now_ms(),))
        if self.store.one("SELECT count(*) AS n FROM tokens WHERE user_id=?", (user_id,))["n"] >= 20:
            fail("token-limit", "Återkalla en befintlig nyckel innan du skapar fler.", 409)
        token_id, token, at = identity(), "cv_pat_" + secrets.token_urlsafe(32), now_ms()
        expiry = at + days * 86400000
        self.store.db.execute("INSERT INTO tokens VALUES(?,?,?,?,?,?,?,NULL)", (token_id, digest(token), user_id, name, json.dumps(scopes), at, expiry))
        return result({"id": token_id, "token": token, "name": name, "scopes": scopes, "expiresAt": expiry}, 201)

    async def token_delete(self, request):
        auth = self.require(request, session=True)
        self.store.db.execute("DELETE FROM tokens WHERE id=? AND user_id=?", (request.match_info["id"], auth["user"]["id"]))
        return result({"ok": True})

    def lease_view(self, user_id):
        if self.lease and (self.lease["expiresAt"] <= now_ms() or not self.store.one("SELECT 1 FROM users WHERE id=?", (self.lease["ownerId"],))):
            self.lease = None
        if not self.lease:
            return {"ownerId": None, "ownerName": None, "expiresAt": None, "mine": False}
        return {**self.lease, "mine": self.lease["ownerId"] == user_id}

    async def physical_state(self, user_id, force=False):
        async with self.state_lock:
            try:
                state = await self.adapter.state(force=True) if force and isinstance(self.adapter, VetroAdapter) else await self.adapter.state()
            except AdapterError as error:
                state = await DisconnectedAdapter().state()
                state["reason"] = error.code
        # Keep session/user-specific output out of adapter caches.
        state = json.loads(json.dumps(state))
        state["revision"] = digest(str(state.get("revision", "unknown")) + ":" + self.store.epoch())
        state["lease"] = self.lease_view(user_id)
        state["environment"] = self.config.environment
        state["capabilities"]["stream"] = self.media_info()["available"]
        if self.config.environment == "development":
            state["capabilities"].update(keys=[], launch=False, pointer=False, text=False)
        return state

    async def tv_state(self, request):
        auth = self.require(request)
        self.throttle("state:" + auth["user"]["id"], 180, 60)
        return result(await self.physical_state(auth["user"]["id"]))

    def control_auth(self, request, *, owner_only=False):
        roles = {"owner"} if owner_only else {"owner", "controller"}
        auth = self.require(request, scope="control", roles=roles)
        if self.config.environment != "stable":
            fail("development-read-only", "Utvecklingsmiljön kan inte styra den fysiska TV:n.", 403)
        return auth

    async def tv_lease(self, request, data=None, *, owner_only=False):
        auth = self.control_auth(request, owner_only=owner_only)
        if data is None:
            data = await body(request, ("action",), ("takeover",))
        if not isinstance(data["action"], str) or data["action"] not in {"acquire", "release"} or type(data.get("takeover", False)) is not bool:
            fail("invalid-lease", "Ogiltig styrningsbegäran.")
        user_id = auth["user"]["id"]
        current = self.lease_view(user_id)
        if data["action"] == "release":
            if current["ownerId"] and not current["mine"]:
                fail("lease-owned", "En annan användare styr TV:n.", 409)
            self.lease = None
        else:
            if current["ownerId"] and not current["mine"]:
                if auth["user"]["role"] != "owner" or data.get("takeover") is not True:
                    fail("lease-owned", "En annan användare styr TV:n. Ägaren kan uttryckligen ta över.", 409)
            state = await self.physical_state(user_id, force=True)
            # Credentials may have been revoked while the device read was pending.
            request["auth"] = self.authenticate(request)
            auth = self.control_auth(request, owner_only=owner_only)
            # Another acquisition can commit while this request awaits the TV.
            # Recheck at commit, with no await between this check and assignment.
            current = self.lease_view(user_id)
            if current["ownerId"] and not current["mine"]:
                if auth["user"]["role"] != "owner" or data.get("takeover") is not True:
                    fail("lease-owned", "En annan användare styr TV:n. Ägaren kan uttryckligen ta över.", 409)
            if not state.get("connected"):
                fail("tv-disconnected", "TV:n är inte ansluten.", 503)
            self.lease = {"ownerId": user_id, "ownerName": auth["user"]["displayName"], "expiresAt": now_ms() + self.config.lease_seconds * 1000}
        return result(self.lease_view(user_id))

    async def tv_command(self, request, data=None, *, owner_only=False):
        if data is None:
            self.control_auth(request, owner_only=owner_only)
            data = await body(request, ("action", "expectedRevision", "idempotencyKey"),
                              ("key", "appId", "x", "y", "kind", "text", "fieldId", "setting", "expected", "value"), 4096)
        action = data["action"]
        owner_only = owner_only or action == "setting"
        auth = self.control_auth(request, owner_only=owner_only)
        fields = {"key": {"key"}, "launch": {"appId"}, "pointer": {"x", "y", "kind"}, "text": {"text", "fieldId"},
                  "setting": {"setting", "expected", "value"}}
        if not isinstance(action, str) or action not in fields or set(data) != fields[action] | {"action", "expectedRevision", "idempotencyKey"}:
            fail("invalid-command", "Ogiltigt TV-kommando.")
        if not isinstance(data["idempotencyKey"], str) or not SAFE_KEY.fullmatch(data["idempotencyKey"]):
            fail("invalid-operation-key", "Åtgärden behöver en unik idempotensnyckel.")
        if not isinstance(data["expectedRevision"], str) or not re.fullmatch(r"[a-f0-9]{64}", data["expectedRevision"]):
            fail("invalid-revision", "Läs TV:ns aktuella status före styrning.")
        user_id = auth["user"]["id"]
        body_hash = digest(json.dumps(data, sort_keys=True, separators=(",", ":")))
        existing = self.store.one("SELECT * FROM operations WHERE user_id=? AND request_key=?", (user_id, data["idempotencyKey"]))
        if existing:
            if existing["body_hash"] != body_hash:
                fail("idempotency-conflict", "Samma åtgärdsnyckel har använts med annat innehåll.", 409)
            return result({**json.loads(existing["result"]), "deduplicated": True})
        self.throttle("control:" + user_id, 12, 1)
        if self.command_lock.locked():
            fail("tv-busy", "En TV-åtgärd pågår. Läs status igen innan nästa åtgärd.", 409)
        async with self.command_lock:
            state = await self.physical_state(user_id, force=True)
            request["auth"] = self.authenticate(request)
            self.control_auth(request, owner_only=owner_only)
            if not state.get("connected"):
                fail("tv-disconnected", "TV:n svarar inte.", 503)
            if state["revision"] != data["expectedRevision"]:
                fail("revision-conflict", "TV:ns läge har ändrats. Läs in aktuell status.", 409)
            if state.get("overlay"):
                fail("tv-overlay", "TV:n visar en annan dialog. Stäng den med den fysiska fjärrkontrollen.", 409)
            capabilities = state["capabilities"]
            if action == "key" and (not isinstance(data["key"], str) or data["key"] not in capabilities.get("keys", [])):
                fail("unsupported-key", "TV:n stöder inte den här knappen.", 422)
            if action == "launch" and (not isinstance(data["appId"], str) or not capabilities.get("launch") or data["appId"] not in {app["id"] for app in state["apps"]}):
                fail("app-unavailable", "Appen finns inte i TV:ns aktuella startbara applista.", 422)
            if action == "pointer":
                if not capabilities.get("pointer"):
                    fail("pointer-unavailable", "Den här TV-adaptern stöder inte en fri pekare.", 422)
                if any(type(data[axis]) not in {int, float} or not 0 <= data[axis] <= 1 for axis in ("x", "y")) or not isinstance(data["kind"], str) or data["kind"] not in {"move", "click"}:
                    fail("invalid-pointer", "Pekarkoordinater måste ligga mellan 0 och 1.")
            if action == "text":
                if not capabilities.get("text"):
                    fail("text-unavailable", "TV-adaptern stöder inte textinmatning.", 422)
                text(data["text"], 1, 1000, "text")
                text(data["fieldId"], 1, 120, "fält")
            if action == "setting":
                setting = data["setting"]
                bounds = VETRO_SETTINGS.get(setting) if isinstance(setting, str) else None
                if not bounds or any(type(data[key]) is not int or not bounds[0] <= data[key] <= bounds[1]
                                     for key in ("expected", "value")):
                    fail("unsupported-setting", "TV-inställningen eller värdet stöds inte.", 422)
                context_revision = state.get("contextRevision")
                if not valid_r3_revision(context_revision):
                    fail("tv-setting-context-unavailable", "TV:ns aktuella bildkontext är otillgänglig.", 503)
            self.store.db.execute("DELETE FROM operations WHERE created_at<? AND status NOT IN ('pending','outcome_unknown')", (now_ms() - 7 * 86400000,))
            if self.store.one("SELECT count(*) AS n FROM operations")["n"] >= 20000:
                fail("operation-history-full", "Åtgärdsjournalen behöver underhåll innan fler TV-kommandon kan skickas.", 503)
            operation_id = identity()
            receipt = {"operationId": operation_id, "status": "pending"}
            self.store.db.execute("INSERT INTO operations VALUES(?,?,?,?,?,?,?)", (operation_id, user_id, data["idempotencyKey"], body_hash, "pending", json.dumps(receipt), now_ms()))
            self.store.epoch(increment=True)
            try:
                if action == "setting":
                    acknowledgement = await self.adapter.command(data, context_revision=context_revision)
                else:
                    acknowledgement = await self.adapter.command(data)
                phase = acknowledgement.get("status")
                if phase not in {"submitted", "verified", "outcome_unknown", "rejected"}:
                    phase = "outcome_unknown"
                receipt["status"] = phase
                if action == "setting" and phase == "verified":
                    receipt["readback"] = acknowledgement["readback"]
            except AdapterError as error:
                receipt.update(status="outcome_unknown" if error.ambiguous else "rejected", reason=error.code)
            except (TimeoutError, OSError):
                receipt.update(status="outcome_unknown", reason="tv-result-not-observed")
            except asyncio.CancelledError:
                receipt.update(status="outcome_unknown", reason="request-cancelled")
                self.store.finish_operation(operation_id, receipt)
                raise
            except Exception as error:
                LOGGER.error("TV adapter failed (%s)", type(error).__name__)
                receipt.update(status="outcome_unknown", reason="tv-result-not-observed")
            self.store.finish_operation(operation_id, receipt)
            if self.lease and self.lease["ownerId"] == user_id:
                self.lease["expiresAt"] = now_ms() + self.config.lease_seconds * 1000
            if "read" in auth["scopes"]:
                receipt["state"] = await self.physical_state(user_id)
            return result(receipt, 202 if receipt["status"] in {"submitted", "outcome_unknown"} else 200)

    async def operation_get(self, request):
        auth = self.require(request)
        if "key" in request.match_info:
            row = self.store.one("SELECT result FROM operations WHERE request_key=? AND user_id=?", (request.match_info["key"], auth["user"]["id"]))
        else:
            row = self.store.one("SELECT result FROM operations WHERE id=? AND user_id=?", (request.match_info["id"], auth["user"]["id"]))
        if not row:
            fail("operation-not-found", "Åtgärden finns inte.", 404)
        return result(json.loads(row["result"]))

    def media_info(self):
        base = {"available": False, "kind": "hls", "url": None, "reason": "not-configured", "label": self.config.media_label}
        if self.config.hls_dir is None:
            return base
        try:
            fd, info = safe_open(self.config.hls_dir, "index.m3u8")
            with os.fdopen(fd, "rb") as handle:
                playlist, references = validate_playlist(handle.read(131073))
            if "#EXT-X-ENDLIST" not in playlist and now_ms() - info.st_mtime_ns // 1_000_000 > self.config.hls_max_age_seconds * 1000:
                return {**base, "reason": "source-stale"}
            for reference in references:
                fd, _info = safe_open(self.config.hls_dir, reference)
                os.close(fd)
            return {**base, "available": True, "url": "/api/v1/media/index.m3u8", "reason": None}
        except (OSError, ValueError, UnicodeDecodeError):
            return {**base, "reason": "source-unavailable"}

    async def media_config(self, request):
        self.require(request)
        return result(self.media_info())

    async def media_file(self, request):
        self.require(request)
        if self.config.hls_dir is None:
            fail("media-unavailable", "Ingen fysisk videokälla är konfigurerad.", 404)
        relative = request.match_info["path"]
        ext = Path(relative).suffix.lower()
        if ext not in {".m3u8", ".ts", ".m4s", ".mp4", ".aac", ".key"}:
            fail("media-not-found", "Mediefilen finns inte.", 404)
        try:
            fd, info = safe_open(self.config.hls_dir, relative)
        except OSError:
            fail("media-not-found", "Mediefilen finns inte.", 404)
        if info.st_size > 64 * 1024 * 1024:
            os.close(fd)
            fail("media-too-large", "Mediesegmentet är för stort.", 413)
        if ext == ".m3u8":
            with os.fdopen(fd, "rb") as handle:
                data = handle.read(131073)
            try:
                playlist, references = validate_playlist(data)
                parent = str(PurePosixPath(relative).parent)
                for item in references:
                    child = item if parent == "." else parent + "/" + item
                    child_fd, _info = safe_open(self.config.hls_dir, child)
                    os.close(child_fd)
            except (OSError, ValueError, UnicodeDecodeError):
                fail("media-source-invalid", "Videokällans spellista kan inte användas.", 503)
            if "#EXT-X-ENDLIST" not in playlist and now_ms() - info.st_mtime_ns // 1_000_000 > self.config.hls_max_age_seconds * 1000:
                fail("media-source-stale", "Videokällan har slutat uppdateras.", 503)
            return web.Response(body=data, content_type="application/vnd.apple.mpegurl")
        media_type = {".ts": "video/mp2t", ".m4s": "video/iso.segment", ".mp4": "video/mp4", ".aac": "audio/aac", ".key": "application/octet-stream"}[ext]
        start, end, status_code = 0, info.st_size - 1, 200
        headers = {"Content-Type": media_type, "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
        try:
            requested = request.headers.get("Range")
            if requested:
                match = re.fullmatch(r"bytes=(\d{0,20})-(\d{0,20})", requested)
                if not match or not any(match.groups()):
                    fail("invalid-range", "Ogiltigt byteintervall.", 416)
                if match[1]:
                    start = int(match[1])
                    end = min(end, int(match[2])) if match[2] else end
                else:
                    start = max(0, info.st_size - int(match[2]))
                if not 0 <= start <= end < info.st_size:
                    fail("invalid-range", "Byteintervallet ligger utanför filen.", 416)
                status_code = 206
                headers["Content-Range"] = f"bytes {start}-{end}/{info.st_size}"
            headers["Content-Length"] = str(max(0, end - start + 1))
            response = web.StreamResponse(status=status_code, headers=headers)
            await response.prepare(request)
            os.lseek(fd, start, os.SEEK_SET)
            remaining = end - start + 1
            while remaining > 0:
                chunk = await asyncio.to_thread(os.read, fd, min(65536, remaining))
                if not chunk:
                    break
                await response.write(chunk)
                remaining -= len(chunk)
            await response.write_eof()
            return response
        finally:
            os.close(fd)

    async def static(self, request):
        relative = request.match_info.get("path") or "index.html"
        if Path(relative).suffix.lower() not in {".html", ".js", ".css", ".svg", ".png", ".ico", ".webmanifest", ".woff2"}:
            fail("not-found", "Sidan finns inte.", 404)
        try:
            fd, info = safe_open(self.config.web_dir, relative)
            with os.fdopen(fd, "rb") as handle:
                if info.st_size > 4 * 1024 * 1024:
                    fail("not-found", "Filen är för stor.", 404)
                data = handle.read()
        except OSError:
            fail("not-found", "Sidan finns inte.", 404)
        content_type = {".js": "text/javascript", ".webmanifest": "application/manifest+json"}.get(Path(relative).suffix.lower()) or mimetypes.guess_type(relative)[0] or "application/octet-stream"
        return web.Response(body=data, content_type=content_type)


def create_app(config: Config, adapter=None, *, community_tools=None, community_source=None, home_source=None):
    config.validate()
    api = API(config, adapter if adapter is not None else VetroAdapter(config) if config.vetro_url else DisconnectedAdapter())

    home = HomeLights(api, home_source)
    community = Community(api, fail, body, community_tools, community_source)
    tv_endpoint = config.community_tv_origin or config.origin
    community_tv = os.getenv("COREVO_COMMUNITY_TV_ACCESS") == "1" and tv_endpoint.startswith("https://")
    tv_host = urlsplit(tv_endpoint).netloc
    tv_paths = {"/api/v1/community": "GET", "/api/v1/community/jobs": "POST"}

    @web.middleware
    async def security(request, handler):
        main_host = urlsplit(config.origin).netloc
        tv_origin = (community_tv and request.host == tv_host and request.headers.get("Origin") == "null"
                     and request.path in tv_paths and request.method in {"OPTIONS", tv_paths[request.path]})
        home_origin = home.browser_request(request)
        try:
            if home_origin and request.method == 'OPTIONS':
                method = request.headers.get('Access-Control-Request-Method')
                headers = {name.strip().lower() for name in request.headers.get('Access-Control-Request-Headers','').split(',') if name.strip()}
                expected = {'x-corevo-home-request'} | ({'content-type'} if method == 'POST' else set())
                if method not in {'GET', 'POST'} or headers != expected:
                    fail('method-denied','TV-anslutningen tillåter bara signerade lampanrop.',403)
                return web.Response(status=204,headers={'Access-Control-Allow-Origin':'null','Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'X-Corevo-Home-Request, Content-Type','Vary':'Origin','Cache-Control':'no-store'})
            if not tv_origin and request.path not in {"/healthz", "/readyz"} and request.host != main_host:
                fail("host-denied", "Begäran använder fel serveradress.", 421)
            if tv_origin and request.method == "OPTIONS":
                if request.headers.get("Access-Control-Request-Method") != tv_paths[request.path]:
                    fail("method-denied", "Begäran kan inte användas på TV:n.", 403)
                return web.Response(status=204, headers={"Access-Control-Allow-Origin": "null",
                    "Access-Control-Allow-Methods": tv_paths[request.path], "Access-Control-Allow-Headers": "Authorization, Content-Type", "Vary": "Origin"})
            if request.path.startswith("/api/"):
                request["auth"] = api.authenticate(request)
                if tv_origin and (not request["auth"] or request["auth"]["kind"] != "token"):
                    fail("authentication-required", "TV:n behöver en åtkomstnyckel.", 401)
                # This one TV route verifies its own signed, encrypted command before dispatch.
                home_command = (request.method == 'POST' and request.host == main_host
                                and request.path == '/api/v1/home/lights' and not request.query_string
                                and home.bound_tv(request))
                if request.method in MUTATING and not home_command:
                    auth = request.get("auth")
                    supplied_origin = request.headers.get("Origin")
                    token_origin = auth and auth["kind"] == "token" and (
                        supplied_origin is None or tv_origin and request.method == "POST")
                    if not token_origin and supplied_origin != config.origin:
                        fail("origin-denied", "Begäran kommer från fel ursprung.", 403)
                    if request.path not in PUBLIC_AUTH and not (auth and auth["kind"] == "token"):
                        if not auth:
                            fail("authentication-required", "Logga in för att fortsätta.", 401)
                        csrf = request.headers.get("X-CSRF-Token", "")
                        if len(csrf) > 100 or not hmac.compare_digest(csrf, auth["csrf"]):
                            fail("csrf-denied", "Sessionens formulärskydd saknas. Läs in sidan igen.", 403)
            response = await handler(request)
        except APIError as error:
            response = result({"error": {"code": error.code, "message": error.message}}, error.status)
            if error.headers:
                response.headers.update(error.headers)
        except web.HTTPException as error:
            response = result({"error": {"code": "http-error", "message": "Begäran kunde inte hanteras."}}, error.status)
        except (sqlite3.Error, OSError, ValueError, KeyError, TypeError) as error:
            # No credentials, request bodies, target URLs or raw exception messages in logs.
            LOGGER.error("Request failed (%s)", type(error).__name__)
            response = result({"error": {"code": "service-unavailable", "message": "Tjänsten kan inte slutföra åtgärden just nu."}}, 503)
        if not response.prepared:
            if home_origin and request.method in {'GET', 'POST'}:
                response.headers.update({'Access-Control-Allow-Origin':'null','Vary':'Origin'})
            if tv_origin and request.method == tv_paths[request.path] and request.headers.get("Authorization"):
                response.headers.update({"Access-Control-Allow-Origin": "null", "Vary": "Origin"})
            response.headers.update({
                "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin",
                "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
            })
            if config.origin.startswith("https:"):
                response.headers["Strict-Transport-Security"] = "max-age=31536000"
        return response

    app = web.Application(middlewares=[security], client_max_size=32768)
    app["api"] = api
    app["config"] = config
    prefix = "/api/v1"
    mcp = mcp_read_handler(api, VERSION, unique_json, APIError, community)
    routes = [web.get("/healthz", lambda r: result({"status": "ok", "version": VERSION, "environment": config.environment})),
              web.get("/readyz", lambda r: result({"status": "ready", "environment": config.environment})),
              web.get(prefix + "/home/lights", home.read, allow_head=False),
              web.post(prefix + "/home/lights", home.write),
              web.get(prefix + "/session", api.session_get),
              web.post(prefix + "/auth/setup", api.setup), web.post(prefix + "/auth/login", api.login),
              web.post(prefix + "/auth/logout", api.logout), web.post(prefix + "/auth/redeem", api.redeem),
              web.get(prefix + "/users", api.users), web.delete(prefix + "/users/{id}", api.user_change),
              web.post(prefix + "/users/{id}/revoke", api.user_change),
              web.get(prefix + "/invites", api.invites), web.post(prefix + "/invites", api.invites),
              web.delete(prefix + "/invites/{id}", api.invite_delete),
              web.get(prefix + "/profile", api.profile), web.put(prefix + "/profile", api.profile),
              web.get(prefix + "/tokens", api.tokens), web.post(prefix + "/tokens", api.tokens),
              web.delete(prefix + "/tokens/{id}", api.token_delete),
              web.get(prefix + "/tv/state", api.tv_state), web.post(prefix + "/tv/lease", api.tv_lease),
              web.post(prefix + "/tv/command", api.tv_command),
              web.get(prefix + "/tv/operations/by-key/{key}", api.operation_get),
              web.get(prefix + "/tv/operations/{id}", api.operation_get),
              web.get(prefix + "/media/config", api.media_config), web.get(prefix + "/media/{path:.*}", api.media_file),
              web.get(prefix + "/community", community.browse),
              web.post(prefix + "/community/jobs", community.request_job),
              web.post(prefix + "/community/jobs/{job}/approve", community.approve_job),
              web.get("/internal/community/worker", community.worker),
              web.route("*", prefix + "/mcp", mcp),
              web.get("/", api.static), web.get("/{path:.*}", api.static)]
    app.add_routes(routes)

    async def shutdown(_app):
        await community.close()
    app.on_shutdown.append(shutdown)

    async def cleanup(_app):
        await home.close()
        await api.adapter.close()
        api.store.close()
    app.on_cleanup.append(cleanup)
    return app
