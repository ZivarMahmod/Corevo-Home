"""Small persisted single-writer household store; secrets are never stored raw."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import secrets
import sqlite3
import time
import uuid


def now_ms():
    return time.time_ns() // 1_000_000


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def identity():
    return uuid.uuid4().hex


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt), n=16384, r=8, p=1, dklen=32)
    return salt + ":" + derived.hex()


def password_matches(password, stored):
    import hmac
    try:
        return hmac.compare_digest(password_hash(password, stored.split(":")[0]), stored)
    except (ValueError, TypeError):
        return False


def public_user(row):
    return {"id": row["id"], "username": row["username"], "displayName": row["display_name"],
            "role": row["role"], "createdAt": row["created_at"]}


DEFAULT_PREFERENCES = {"favorites": [], "sort": "manual", "theme": "dark", "layout": "dashboard"}


class Store:
    def __init__(self, directory: Path, environment: str):
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        if directory.is_symlink() or directory != directory.resolve():
            raise ValueError("Data directory must not contain symlinks")
        os.chmod(directory, 0o700)
        lock_path = directory / "instance.lock"
        self.lock_fd = os.open(lock_path, os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o600)
        try:
            if os.name == "nt":
                import msvcrt
                os.write(self.lock_fd, b"0")
                os.lseek(self.lock_fd, 0, os.SEEK_SET)
                msvcrt.locking(self.lock_fd, msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(self.lock_fd)
            raise RuntimeError("One server process is allowed per data directory") from None
        path = directory / "corevo.sqlite3"
        if path.is_symlink():
            os.close(self.lock_fd)
            raise ValueError("Database must not be a symlink")
        self.db = sqlite3.connect(path, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        os.chmod(path, 0o600)
        self.db.executescript("""
            PRAGMA journal_mode=WAL;
            PRAGMA foreign_keys=ON;
            PRAGMA busy_timeout=3000;
            CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS users(
                id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
                password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','controller','viewer')),
                created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions(
                hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                csrf TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS profiles(
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                revision INTEGER NOT NULL, preferences TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS invites(
                id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL,
                display_name TEXT NOT NULL, created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
                expires_at INTEGER NOT NULL, used_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS tokens(
                id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
                scopes TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_used_at INTEGER);
            CREATE TABLE IF NOT EXISTS operations(
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, request_key TEXT NOT NULL, body_hash TEXT NOT NULL,
                status TEXT NOT NULL, result TEXT NOT NULL, created_at INTEGER NOT NULL,
                UNIQUE(user_id,request_key));
            CREATE TABLE IF NOT EXISTS auth_limits(key TEXT PRIMARY KEY, start INTEGER NOT NULL, count INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS session_user ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS token_user ON tokens(user_id);
        """)
        prior = self.one("SELECT value FROM meta WHERE key='environment'")
        if prior and prior["value"] != environment:
            self.close()
            raise ValueError("Stable and development must use separate data directories")
        self.db.execute("INSERT OR IGNORE INTO meta VALUES('environment',?)", (environment,))
        self.db.execute("INSERT OR IGNORE INTO meta VALUES('tv_epoch','0')")
        # A restarted server never repeats an operation whose dispatch was interrupted.
        for row in self.all("SELECT id FROM operations WHERE status='pending'"):
            result = {"operationId": row["id"], "status": "outcome_unknown", "reason": "server-restarted"}
            self.finish_operation(row["id"], result)

    def close(self):
        self.db.close()
        os.close(self.lock_fd)

    def one(self, sql, args=()):
        return self.db.execute(sql, args).fetchone()

    def all(self, sql, args=()):
        return self.db.execute(sql, args).fetchall()

    @contextmanager
    def transaction(self):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            self.db.execute("ROLLBACK")
            raise
        else:
            self.db.execute("COMMIT")

    def create_user(self, username, display_name, hashed_password, role):
        user_id = identity()
        self.db.execute("INSERT INTO users VALUES(?,?,?,?,?,?)", (user_id, username, display_name, hashed_password, role, now_ms()))
        self.db.execute("INSERT INTO profiles VALUES(?,0,?)", (user_id, json.dumps(DEFAULT_PREFERENCES)))
        return self.one("SELECT * FROM users WHERE id=?", (user_id,))

    def session(self, user_id, seconds):
        at = now_ms()
        self.db.execute("DELETE FROM sessions WHERE expires_at<=?", (at,))
        rows = self.all("SELECT hash FROM sessions WHERE user_id=? ORDER BY created_at DESC", (user_id,))
        for row in rows[19:]:
            self.db.execute("DELETE FROM sessions WHERE hash=?", (row["hash"],))
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        self.db.execute("INSERT INTO sessions VALUES(?,?,?,?,?)", (digest(token), user_id, csrf, at + seconds * 1000, at))
        return token, csrf

    def revoke_user(self, user_id):
        self.db.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
        self.db.execute("DELETE FROM tokens WHERE user_id=?", (user_id,))

    def hit_limit(self, key, maximum, window_ms):
        at = now_ms()
        self.db.execute("DELETE FROM auth_limits WHERE start<?", (at - 3_600_000,))
        key = digest(key)
        row = self.one("SELECT start,count FROM auth_limits WHERE key=?", (key,))
        if row and at - row["start"] < window_ms:
            if row["count"] >= maximum:
                return max(1, (window_ms - (at - row["start"]) + 999) // 1000)
            self.db.execute("UPDATE auth_limits SET count=count+1 WHERE key=?", (key,))
        else:
            if self.one("SELECT count(*) AS n FROM auth_limits")["n"] >= 20000:
                return 60
            self.db.execute("INSERT OR REPLACE INTO auth_limits VALUES(?,?,1)", (key, at))
        return 0

    def epoch(self, increment=False):
        if increment:
            self.db.execute("UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='tv_epoch'")
        return self.one("SELECT value FROM meta WHERE key='tv_epoch'")["value"]

    def finish_operation(self, operation_id, result):
        self.db.execute("UPDATE operations SET status=?,result=? WHERE id=?", (result["status"], json.dumps(result), operation_id))
