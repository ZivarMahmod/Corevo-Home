"""Audit the publishable source set and unsigned release archives without exposing values.

This is a bounded release check, not proof that arbitrary binaries or images are
free of private content. Review generated screenshots and release notes separately.
"""
from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass, field
import io
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import zipfile
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
WALK_EXCLUDED = {".git", "node_modules", ".venv", "venv", ".artifacts", "dist", "__pycache__", ".pytest_cache"}
FORBIDDEN_DIRS = {".git", ".ssh", ".aws", ".azure", ".kube", ".corevo", ".secrets", "secrets", "credentials", "node_modules", ".venv", "__pycache__"}
CERT_EXTENSIONS = {".pem", ".key", ".p12", ".pfx", ".crt", ".cer", ".der", ".p7b", ".p7c", ".jks", ".keystore"}
DATABASE_EXTENSIONS = {".db", ".db3", ".sqlite", ".sqlite3", ".rdb", ".db-wal", ".db-shm", ".sqlite-wal", ".sqlite-shm"}
PRIVATE_NAMES = {"id_rsa", "id_ed25519", "garage.env", "config.local.json", "dirigera.json", "home-tv-read-key", "bootstrap-stable", "bootstrap-development", "vetro-token", "media-source", "corevo-home-connect.json", "owner-audit-policy.json", ".ds_store"}
SIGNATURE_NAMES = {"author-signature.xml", "signature1.xml"}
MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_ARCHIVE_BYTES = 200 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 5000
MAX_NESTING = 3

# Public checks contain no owner-specific account, subnet, business or residence
# fingerprints. Publishers may supply an additional private policy outside Git.
IPV4_CANDIDATE = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])")
WORD_CANDIDATE = re.compile(r"[\w.+-]+", re.UNICODE)
POLYGON_CANDIDATE = re.compile(r"\[\s*(?:\[\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\]\s*,?\s*){4,12}\]")
PUBLIC_MAP_HOME = {"buildingId": None, "x": 800, "y": 550, "label": "Exempelparken", "source": "fictional-example"}
PRIVATE_KEY = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED |DSA )?PRIVATE KEY-----")
KNOWN_TOKEN = re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk_live_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b")
JWT = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}\b")
SECRET_ASSIGNMENT = re.compile(r"(?<![?&])\b(?:api[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|read[_-]?key|vetro[_-]?token|password|token|secret)\b\s*[:=]\s*['\"]([^'\"\r\n]{24,})['\"]", re.IGNORECASE)
URL_CREDENTIALS = re.compile(r"https?://[^\s/'\"<>]+:[^\s/'\"<>]+@", re.IGNORECASE)
URL_QUERY_SECRET = re.compile(r"https?://[^\s\"'<>]*[?&](?:api[_-]?key|access[_-]?token|token|password)=([A-Za-z0-9._~%/-]{24,})", re.IGNORECASE)
NEUTRAL_CONFIG = {"runtime": "vetro-monitor", "tvIp": "", "place": None, "areaMode": "off", "transit": None}
CONFIG_ASSIGNMENT = re.compile(r"window\.GARAGE_CONFIG\s*=\s*(\{.*\})\s*;?\s*", re.DOTALL)


@dataclass(frozen=True, order=True)
class Finding:
    path: str
    rule: str
    line: int = 0


@dataclass
class Audit:
    findings: list[Finding] = field(default_factory=list)
    source_files: int = 0
    artifact_files: int = 0
    archive_members: int = 0
    archive_bytes: int = 0
    private_policy: dict | None = field(default=None, repr=False)

    @property
    def ok(self):
        return not self.findings

    def add(self, path, rule, line=0):
        label = KNOWN_TOKEN.sub("[redacted-token]", str(path))
        label = JWT.sub("[redacted-jwt]", label)
        label = PRIVATE_KEY.sub("[redacted-key]", label)
        label = URL_CREDENTIALS.sub("[redacted-url]@", label)
        label = "".join(char if char.isprintable() else "?" for char in label)
        item = Finding(label, rule, line)
        if item not in self.findings:
            self.findings.append(item)


def _placeholder(value):
    lower = value.lower()
    if re.match(r"(?:test|fixture|example|dummy|placeholder|synthetic|invalid|redacted|your[-_])", lower):
        return True
    payload = re.sub(r"^(?:gh[pousr]_|github_pat_|sk_live_|AKIA)", "", value)
    if len(set(payload)) <= 2:
        return True
    return any(len(payload) >= period * 2 and all(char == payload[index % period] for index, char in enumerate(payload)) for period in range(1, min(16, len(payload) // 2) + 1))


def prepare_private_policy(value):
    allowed = {"schemaVersion", "publicRepository", "patterns", "accountHashes", "businessHashes", "subnetHash", "polygonHash"}
    if not isinstance(value, dict) or set(value) - allowed or value.get("schemaVersion") != 1:
        raise ValueError("Invalid private policy schema")
    result = dict(value)
    repository = result.get("publicRepository", "")
    if repository and not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("Invalid public repository identity")
    patterns = result.get("patterns", {})
    if not isinstance(patterns, dict) or len(patterns) > 16:
        raise ValueError("Invalid private policy patterns")
    result["compiledRules"] = {}
    for name, pattern in patterns.items():
        if not isinstance(name, str) or not re.fullmatch(r"[a-z0-9-]{1,64}", name) or not isinstance(pattern, str) or len(pattern) > 2048:
            raise ValueError("Invalid private policy pattern")
        result["compiledRules"][name] = re.compile(pattern, re.IGNORECASE)
    for key in ["accountHashes", "businessHashes"]:
        hashes = result.get(key, [])
        if not isinstance(hashes, list) or len(hashes) > 64 or any(not isinstance(item, str) or not re.fullmatch(r"[a-f0-9]{64}", item) for item in hashes):
            raise ValueError("Invalid private policy hash list")
        result[key] = set(hashes)
    for key in ["subnetHash", "polygonHash"]:
        if key in result and (not isinstance(result[key], str) or not re.fullmatch(r"[a-f0-9]{64}", result[key])):
            raise ValueError("Invalid private policy hash")
    return result


def load_private_policy(path, root):
    path = Path(path)
    if path.is_symlink() or path.resolve().is_relative_to(root) or path.stat().st_mode & 0o077 or path.stat().st_size > 65536:
        raise ValueError("Private policy must be a private regular file outside the repository")
    if not path.is_file():
        raise ValueError("Private policy must be a file")
    return prepare_private_policy(json.loads(path.read_text()))


def scan_private_content(text, path, audit):
    policy = audit.private_policy
    if not policy:
        return
    repository = policy.get("publicRepository")
    public_text = text
    if repository:
        public_repo = re.compile(r"(?:https://(?:github\.com|raw\.githubusercontent\.com)/)?" + re.escape(repository) + r"(?:\.git)?(?=$|[/\s?#)\]`\"'>])[^\s\"'<>]*")
        public_text = public_repo.sub(lambda match: " " * len(match.group()), text)
    for rule, pattern in policy["compiledRules"].items():
        for match in pattern.finditer(public_text):
            audit.add(path, rule, text.count("\n", 0, match.start()) + 1)
    def hashed(value):
        return hashlib.sha256(value.casefold().encode()).hexdigest()
    for match in IPV4_CANDIDATE.finditer(public_text):
        if all(int(part) <= 255 for part in match.group().split(".")) and hashed(match.group().rsplit(".", 1)[0] + ".") == policy.get("subnetHash"):
            audit.add(path, "private-subnet", text.count("\n", 0, match.start()) + 1)
    words = list(WORD_CANDIDATE.finditer(public_text))
    for index, match in enumerate(words):
        if hashed(match.group()) in policy["accountHashes"]:
            audit.add(path, "personal-account", text.count("\n", 0, match.start()) + 1)
        candidate = match.group()
        if index + 1 < len(words) and public_text[match.end():words[index+1].start()].strip() == "":
            candidate += " " + words[index+1].group()
        if hashed(match.group()) in policy["businessHashes"] or hashed(candidate) in policy["businessHashes"]:
            audit.add(path, "personal-kiosk-name", text.count("\n", 0, match.start()) + 1)
    for match in POLYGON_CANDIDATE.finditer(public_text):
        try:
            points = json.loads(match.group())
            points = [[int(value) if float(value).is_integer() else value for value in point] for point in points]
            if hashlib.sha256(json.dumps(points, separators=(",", ":")).encode()).hexdigest() == policy.get("polygonHash"):
                audit.add(path, "private-home-polygon", text.count("\n", 0, match.start()) + 1)
        except (ValueError, TypeError):
            pass


def validate_public_map(data, path, audit):
    try:
        text = data.decode("utf-8")
        if PurePosixPath(path.split("!")[-1]).suffix == ".json":
            model = json.loads(text)
        else:
            match = re.search(r"\breturn\s+(?=\{)", text)
            if not match:
                raise ValueError("Missing model")
            model, _ = json.JSONDecoder().raw_decode(text[match.end():])
        if (not isinstance(model, dict) or model.get("mode") != "mock" or model.get("id") != "example-village"
                or model.get("home") != PUBLIC_MAP_HOME or not isinstance(model.get("buildings"), list)):
            audit.add(path, "non-public-map-reference")
            return
        if any(not isinstance(building, dict) or "home" in building or building.get("source", {}).get("kind") != "fictional" for building in model["buildings"]):
            audit.add(path, "non-public-map-building")
        forbidden = {"user-" + "reference", "user-" + "white-" + "arrow", "user-" + "map"}
        def references(value):
            if isinstance(value, dict):
                if set(value) & {"latitude", "longitude", "lat", "lon", "bbox", "georeference", "osmSnapshot"}:
                    return True
                return any(references(item) for item in value.values())
            if isinstance(value, list):
                return any(references(item) for item in value)
            return isinstance(value, str) and value in forbidden
        if references(model):
            audit.add(path, "private-map-reference")
    except (UnicodeError, ValueError, TypeError, AttributeError):
        audit.add(path, "invalid-map-model")


def scan_content(data, path, audit, *, semantic=True):
    text = data.decode("utf-8", errors="ignore")
    scan_private_content(text, path, audit)
    for rule, pattern in [("private-key-material", PRIVATE_KEY), ("credential-in-url", URL_CREDENTIALS)]:
        for match in pattern.finditer(text):
            audit.add(path, rule, text.count("\n", 0, match.start()) + 1)
    for rule, pattern in [("credential-token", KNOWN_TOKEN), ("credential-jwt", JWT), ("hardcoded-credential", SECRET_ASSIGNMENT), ("credential-in-url-query", URL_QUERY_SECRET)]:
        for match in pattern.finditer(text):
            value = match.group(1) if rule in {"hardcoded-credential", "credential-in-url-query"} else match.group()
            if not _placeholder(value):
                audit.add(path, rule, text.count("\n", 0, match.start()) + 1)
    name = PurePosixPath(path.split("!")[-1]).name
    if semantic and name in {"naromrade-data.js", "model-base.json"}:
        validate_public_map(data, path, audit)
    if name.endswith(".json"):
        try:
            value = json.loads(text)
            if isinstance(value, dict) and value.get("schemaVersion") == 1 and set(value) & {"accountHashes", "businessHashes", "subnetHash", "polygonHash"}:
                audit.add(path, "private-audit-policy-in-public-content")
        except (ValueError, TypeError):
            pass


def _safe_name(name):
    return bool(name) and "\\" not in name and "\x00" not in name and not name.startswith("/") and not re.match(r"^[A-Za-z]:", name) and ".." not in PurePosixPath(name).parts


def _path_rules(name, audit, label, source):
    parts = PurePosixPath(name).parts
    lowered = [part.lower() for part in parts]
    base = lowered[-1] if lowered else ""
    if any(part in FORBIDDEN_DIRS for part in lowered):
        audit.add(label, "private-or-generated-directory")
    if any(part.startswith(".env") and not part.endswith((".example", ".sample")) for part in lowered):
        audit.add(label, "environment-file")
    if base in PRIVATE_NAMES:
        audit.add(label, "private-runtime-file")
    suffix = Path(base).suffix
    if suffix in CERT_EXTENSIONS:
        audit.add(label, "certificate-or-key-file")
    if suffix in DATABASE_EXTENSIONS or base.endswith((".db-wal", ".db-shm", ".sqlite-wal", ".sqlite-shm")):
        audit.add(label, "database-file")
    if suffix == ".log":
        audit.add(label, "runtime-log")
    if base in SIGNATURE_NAMES:
        audit.add(label, "signed-package-material")
    if source and (suffix in {".wgt", ".tpk", ".zip"} or base == "garage-config.js"):
        audit.add(label, "generated-package-or-local-config-in-source")


def validate_config(data, path, audit, kind="home"):
    try:
        text = data.decode("utf-8")
        # Build tools may include a generated-file comment. Only JSON is parsed;
        # arbitrary JS, multiple assignments and executable expressions are refused.
        text = re.sub(r"\A\s*(?:(?://[^\n]*(?:\n|$))|(?:/\*.*?\*/\s*))*", "", text, flags=re.DOTALL)
        match = CONFIG_ASSIGNMENT.fullmatch(text)
        def unique_object(pairs):
            value = {}
            for key, item in pairs:
                if key in value:
                    raise ValueError("Duplicate configuration key")
                value[key] = item
            return value
        expected = NEUTRAL_CONFIG if kind == "home" else {"standalone": True} if kind == "player" else None
        value = None
        if match:
            raw = match.group(1)
            if kind == "player" and re.fullmatch(r"\{\s*standalone\s*:\s*true\s*\}", raw):
                value = {"standalone": True}
            else:
                value = json.loads(raw, object_pairs_hook=unique_object)
        if expected is None or value != expected:
            audit.add(path, "non-neutral-release-config")
    except (UnicodeError, ValueError, TypeError):
        audit.add(path, "invalid-release-config")


def widget_kind(data):
    document = ET.fromstring(data)
    if document.tag != "{http://www.w3.org/ns/widgets}widget":
        raise ValueError("Unexpected widget document")
    applications = document.findall("{http://tizen.org/ns/widgets}application")
    if len(applications) != 1:
        raise ValueError("Widget must have exactly one application identity")
    identity = (applications[0].get("id"), applications[0].get("package"))
    return {("GarageHome.launcher", "GarageHome"): "home", ("GaragePlay.player", "GaragePlay"): "player"}.get(identity)


def scan_archive(data, label, audit, depth=0):
    if depth >= MAX_NESTING:
        audit.add(label, "archive-nesting-limit")
        return
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            if len(infos) > MAX_ARCHIVE_ENTRIES:
                audit.add(label, "archive-entry-limit")
                return
            names = [info.filename for info in infos]
            if len(names) != len(set(names)):
                audit.add(label, "archive-duplicate-entry")
            is_widget = label.lower().endswith(".wgt")
            kind = None
            if is_widget and "config.xml" in names:
                try:
                    if archive.getinfo("config.xml").file_size > 256 * 1024:
                        raise ValueError("Manifest too large")
                    kind = widget_kind(archive.read("config.xml"))
                except (ValueError, ET.ParseError):
                    audit.add(label, "invalid-widget-manifest")
            has_config = False
            for info in infos:
                member = info.filename
                item_label = label + "!" + member
                if not _safe_name(member) or not _safe_name(info.orig_filename):
                    audit.add(label, "unsafe-archive-path")
                    continue
                if stat.S_ISLNK(info.external_attr >> 16):
                    audit.add(item_label, "archive-symlink")
                    continue
                if info.is_dir():
                    _path_rules(member, audit, item_label, source=False)
                    continue
                audit.archive_members += 1
                audit.archive_bytes += info.file_size
                if info.file_size > MAX_FILE_BYTES or audit.archive_bytes > MAX_ARCHIVE_BYTES:
                    audit.add(label, "archive-size-limit")
                    return
                _path_rules(member, audit, item_label, source=False)
                payload = archive.read(info)
                scan_content(payload, item_label, audit)
                base = PurePosixPath(member).name
                if base == "garage-config.js":
                    has_config = has_config or member == "garage-config.js"
                    if is_widget and kind is None:
                        audit.add(item_label, "unrecognized-release-config-owner")
                    else:
                        validate_config(payload, item_label, audit, kind or "home")
                    if is_widget and member != "garage-config.js":
                        audit.add(item_label, "unexpected-release-config-path")
                if Path(base).suffix.lower() in {".wgt", ".tpk", ".zip"}:
                    scan_archive(payload, item_label, audit, depth + 1)
            if is_widget and kind in {"home", "player"} and not has_config:
                audit.add(label, "missing-neutral-release-config")
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, NotImplementedError):
        audit.add(label, "unreadable-archive")


def _git_files(root, all_source):
    command = ["git", "ls-files", "-z"]
    if all_source:
        command += ["--cached", "--others", "--exclude-standard"]
    result = subprocess.run(command, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    if result.returncode:
        return None
    return sorted(set(path.decode("utf-8", errors="surrogateescape") for path in result.stdout.split(b"\0") if path))


def source_files(root, all_source=False):
    files = _git_files(root, all_source)
    if files is not None:
        if all_source:
            files = [name for name in files if not any(part in WALK_EXCLUDED for part in PurePosixPath(name).parts)]
        return files
    if not all_source:
        raise ValueError("tracked-source-unavailable")
    files = []
    for directory, names, filenames in __import__("os").walk(root, followlinks=False):
        names[:] = [name for name in names if name not in WALK_EXCLUDED]
        for name in names[:]:
            path = Path(directory) / name
            if path.is_symlink():
                files.append(path.relative_to(root).as_posix())
                names.remove(name)
        files.extend((Path(directory) / name).relative_to(root).as_posix() for name in filenames)
    return sorted(files)


def audit_release(root=ROOT, *, all_source=False, artifacts=None, private_policy=None):
    root = Path(root).resolve()
    audit = Audit()
    if private_policy is not None:
        try:
            audit.private_policy = load_private_policy(private_policy, root)
        except (OSError, ValueError, TypeError, re.error):
            audit.add("private-policy", "invalid-private-policy")
            return audit
    try:
        files = source_files(root, all_source)
    except (OSError, ValueError):
        audit.add(".", "tracked-source-unavailable-use-all-source")
        return audit
    if not files:
        audit.add(".", "empty-source-set-use-all-source")
    for name in files:
        if not _safe_name(name):
            audit.add(".", "unsafe-source-path")
            continue
        label = name
        path = root / name
        if path.is_symlink():
            audit.add(label, "source-symlink")
            continue
        if not path.is_file():
            audit.add(label, "missing-source-file")
            continue
        audit.source_files += 1
        _path_rules(name, audit, label, source=True)
        scan_content(name.encode("utf-8", errors="replace"), label, audit, semantic=False)
        try:
            if path.stat().st_size > MAX_FILE_BYTES:
                audit.add(label, "source-size-limit")
                continue
            scan_content(path.read_bytes(), label, audit)
        except OSError:
            audit.add(label, "unreadable-source-file")
    if artifacts is not None:
        destination = Path(artifacts)
        destination = destination if destination.is_absolute() else root / destination
        destination_is_link = destination.is_symlink()
        destination = destination.resolve()
        if destination_is_link or not destination.is_relative_to(root):
            audit.add("artifacts", "unsafe-artifact-directory")
        elif not destination.is_dir():
            audit.add("artifacts", "missing-artifact-directory")
        else:
            found = False
            for path in sorted(destination.rglob("*")):
                if path.is_symlink():
                    audit.add(path.relative_to(root).as_posix(), "artifact-symlink")
                    continue
                if not path.is_file():
                    continue
                found = True
                label = path.relative_to(root).as_posix()
                audit.artifact_files += 1
                _path_rules(path.name, audit, label, source=False)
                try:
                    if path.stat().st_size > MAX_FILE_BYTES:
                        audit.add(label, "artifact-size-limit")
                        continue
                    data = path.read_bytes()
                    if path.suffix.lower() in {".zip", ".wgt", ".tpk"}:
                        scan_archive(data, label, audit)
                    else:
                        scan_content(data, label, audit)
                except OSError:
                    audit.add(label, "unreadable-artifact-file")
            if not found:
                audit.add("artifacts", "empty-artifact-directory")
    audit.findings.sort()
    return audit


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--all-source", action="store_true", help="Before staging, scan tracked and untracked publishable files; Git ignores and generated directories are excluded")
    parser.add_argument("--artifacts", type=Path, help="Also inspect every unsigned release artifact in this directory under --root")
    parser.add_argument("--private-policy", type=Path, help="Optional publisher-only owner policy: a mode-0600 JSON file outside this repository")
    parser.add_argument("--json", action="store_true", help="Print counts and path/rule findings, never matched values")
    args = parser.parse_args(argv)
    result = audit_release(args.root, all_source=args.all_source, artifacts=args.artifacts, private_policy=args.private_policy)
    if args.json:
        print(json.dumps({"ok": result.ok, "sourceFiles": result.source_files, "artifactFiles": result.artifact_files, "archiveMembers": result.archive_members, "findings": [asdict(item) for item in result.findings]}, ensure_ascii=True, indent=2))
    else:
        for item in result.findings:
            print(item.path + (":" + str(item.line) if item.line else "") + " [" + item.rule + "]")
        print(("PASS" if result.ok else "FAIL") + f": {result.source_files} source files, {result.artifact_files} artifacts, {result.archive_members} archive members")
        print("Binary/image visual content and deployment behavior require separate review.")
    return 0 if result.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
