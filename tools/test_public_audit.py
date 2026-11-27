"""Publication policy tests use only isolated synthetic source and archive fixtures."""
import io
import hashlib
import json
import os
from pathlib import Path
import stat
import string
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile

from tools import check_public as policy
from tools.check_public import Audit, NEUTRAL_CONFIG, PUBLIC_MAP_HOME, audit_release, prepare_private_policy, scan_archive, scan_content, validate_config


class PublicAuditTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="corevo-public-audit-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        (self.root / "app.js").write_text("const app = 'public source';\n")

    def write(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(data, bytes):
            path.write_bytes(data)
        else:
            path.write_text(data)
        return path

    def findings(self, text, private_policy=None):
        result = Audit(private_policy=prepare_private_policy(private_policy) if private_policy else None)
        scan_content(text.encode(), "fixture.js", result)
        return result.findings

    @staticmethod
    def archive(entries):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            for name, data in entries:
                info = name if isinstance(name, zipfile.ZipInfo) else zipfile.ZipInfo()
                if not isinstance(name, zipfile.ZipInfo):
                    info.filename = info.orig_filename = name
                archive.writestr(info, data)
        return buffer.getvalue()

    @staticmethod
    def manifest(app_id="GarageHome.launcher", package="GarageHome"):
        return ('<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets">'
                '<tizen:application id="' + app_id + '" package="' + package + '"/></widget>')

    @staticmethod
    def config(value=None):
        return "window.GARAGE_CONFIG = " + json.dumps(NEUTRAL_CONFIG if value is None else value) + ";\n"

    def test_clean_public_files_and_real_api_endpoints_are_allowed(self):
        self.write("api.js", "fetch('https://posroiapi.ostgotatrafiken.se/api/v1/PosRoi/get');\nfetch('https://api.open-meteo.com/v1/forecast');")
        self.write("map.json", json.dumps({"attribution": "Optional data source", "stop": "Example stop"}))
        result = audit_release(self.root, all_source=True)
        self.assertTrue(result.ok, result.findings)
        self.assertEqual(result.source_files, 3)

    def test_public_repository_identity_is_allowed_but_local_account_is_not(self):
        owner = "ExampleOwner"
        hashed = lambda value: hashlib.sha256(value.casefold().encode()).hexdigest()
        private = {"schemaVersion": 1, "publicRepository": owner + "/PublicRepo", "accountHashes": [hashed(owner), hashed("SyntheticAccount")]}
        self.assertFalse(self.findings("git clone https://github.com/" + owner + "/PublicRepo.git\n", private))
        self.assertFalse(self.findings("gh repo clone " + owner + "/PublicRepo\n", private))
        self.assertTrue(self.findings("C:/Users/SyntheticAccount/private.txt", private))
        self.assertTrue(self.findings(owner + "@example.invalid", private))
        self.assertTrue(self.findings("https://github.com/" + owner + "/Another-Project", private))

    def test_private_markers_are_rejected_without_matching_generic_business_words(self):
        private = {"schemaVersion": 1, "patterns": {"fixture-owner-marker": "owner-only-marker"}}
        self.assertTrue(self.findings("OWNER-only-marker", private))
        self.assertFalse(self.findings("business = {'kiosk': 'fixture-a', 'sales': 0};", private))
        self.assertFalse(self.findings("https://example.com; http://127.0.0.1; 192.0.2.1; 198.51.100.9", private))

    def test_private_polygon_is_detected_across_json_whitespace(self):
        polygon = [[10, 20], [30, 40], [50, 60], [70, 80]]
        digest = hashlib.sha256(json.dumps(polygon, separators=(",", ":")).encode()).hexdigest()
        private = {"schemaVersion": 1, "polygonHash": digest}
        matches = self.findings(json.dumps({"polygon": polygon}, indent=2), private)
        self.assertTrue(any(item.rule == "private-home-polygon" for item in matches))

    def test_hashed_private_identifiers_use_synthetic_test_policy(self):
        hashed = lambda value: hashlib.sha256(value.casefold().encode()).hexdigest()
        cases = [({"subnetHash": hashed("198.51.100.")}, "198.51.100.9", "private-subnet"),
                 ({"businessHashes": [hashed("Synthetic Company")]}, "Synthetic Company", "personal-kiosk-name"),
                 ({"accountHashes": [hashed("SyntheticAccount")]}, "C:/Users/SyntheticAccount/file", "personal-account")]
        for fields, text, rule in cases:
            private = dict(schemaVersion=1, **fields)
            self.assertTrue(any(item.rule == rule for item in self.findings(text, private)))

    def test_private_keys_and_nonplaceholder_tokens_are_rejected(self):
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        jwt = "eyJ" + "aBcDeFgH12" + "." + "aBcDeFgH12" + "." + "AbCdEfGhIjKlMnOpQrStUv12"
        key = "-----BEGIN " + "PRIVATE KEY-----"
        for value in [token, jwt, key, "https://name:" + "secret@example.invalid/", 'access_token = "' + string.ascii_letters + '"']:
            with self.subTest(length=len(value)):
                self.assertTrue(self.findings(value))
        self.assertFalse(self.findings('token = "synthetic-test-token-for-public-fixture"'))
        self.assertFalse(self.findings("ghp_" + "A" * 36))

    def test_url_construction_is_code_but_embedded_url_credentials_are_not(self):
        self.assertFalse(self.findings("'&password=' + encodeURIComponent(value) + '&type=playlist'"))
        self.assertFalse(self.findings("'&token=' + encodeURIComponent(value) + ''"))
        token = string.ascii_letters[:32]
        self.assertTrue(any(item.rule == "credential-in-url-query" for item in self.findings("https://service.invalid/?token=" + token)))

    def test_private_runtime_file_names_are_denied(self):
        for name in [".env", ".env.dev", "signing/author.p12", "secrets/config.json", "state.sqlite", "state.sqlite-wal", "run.log", "garage-config.js", "unsigned.wgt"]:
            with self.subTest(name=name):
                path = self.write(name, "fixture")
                result = audit_release(self.root, all_source=True)
                self.assertTrue(any(item.path == name for item in result.findings))
                path.unlink()
        self.write(".env.example", "PORT=9080\n")
        self.assertTrue(audit_release(self.root, all_source=True).ok)

    def test_git_default_scans_only_tracked_files_and_all_source_includes_untracked(self):
        subprocess.run(["git", "init", "-q", str(self.root)], check=True)
        subprocess.run(["git", "add", "app.js"], cwd=self.root, check=True)
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        self.write("untracked.txt", token)
        self.write(".gitignore", ".env\nnode_modules/\ndist/\n")
        self.write(".env", "PRIVATE=not-published")
        self.write("node_modules/private.txt", token)
        self.assertTrue(audit_release(self.root).ok)
        all_files = audit_release(self.root, all_source=True)
        self.assertTrue(any(item.path == "untracked.txt" for item in all_files.findings))
        self.assertFalse(any(item.path == ".env" or item.path.startswith("node_modules/") for item in all_files.findings))
        subprocess.run(["git", "add", "-f", ".env"], cwd=self.root, check=True)
        self.assertTrue(any(item.path == ".env" for item in audit_release(self.root).findings))

    def test_non_git_fallback_excludes_generated_trees_but_not_private_source(self):
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        for folder in [".git", "node_modules", ".venv", ".artifacts", "dist", "__pycache__"]:
            self.write(folder + "/private.txt", token)
        self.assertTrue(audit_release(self.root, all_source=True).ok)
        self.write("src/private.txt", token)
        self.assertFalse(audit_release(self.root, all_source=True).ok)

    def test_no_blanket_exemption_for_audit_tool_or_tests(self):
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        self.write("tools/check_public.py", token)
        self.write("tools/test_public_audit.py", token)
        result = audit_release(self.root, all_source=True)
        self.assertEqual({item.path for item in result.findings}, {"tools/check_public.py", "tools/test_public_audit.py"})

    def test_symlinks_never_read_outside_the_source_root(self):
        outside = Path(self.temporary.name).parent / (self.root.name + "-outside")
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        outside.write_text(token)
        self.addCleanup(lambda: outside.unlink(missing_ok=True))
        try:
            (self.root / "link.txt").symlink_to(outside)
        except OSError:
            self.skipTest("Host does not allow test symlinks")
        result = audit_release(self.root, all_source=True)
        self.assertTrue(any(item.rule == "source-symlink" for item in result.findings))
        self.assertFalse(any(item.rule == "credential-token" for item in result.findings))

    def test_neutral_home_widget_and_native_zip_are_accepted(self):
        entries = [("config.xml", self.manifest()), ("garage-config.js", self.config()), ("LICENSE", "Public license notice")]
        self.write("dist/home.unsigned.wgt", self.archive(entries))
        self.write("dist/native.zip", self.archive([("native/component.dll", b"synthetic-native-binary"), ("LICENSE", "MIT License")]))
        result = audit_release(self.root, all_source=True, artifacts="dist")
        self.assertTrue(result.ok, result.findings)
        self.assertEqual(result.artifact_files, 2)
        self.assertEqual(result.archive_members, 5)

    def test_optional_player_requires_exact_manifest_and_standalone_only_config(self):
        entries = [("config.xml", self.manifest("GaragePlay.player", "GaragePlay")),
                   ("garage-config.js", "window.GARAGE_CONFIG={standalone:true};\n")]
        result = Audit()
        scan_archive(self.archive(entries), "player.wgt", result)
        self.assertTrue(result.ok, result.findings)
        self.assertEqual(result.archive_members, 2)

    def test_player_config_is_never_a_generic_home_config(self):
        player = "window.GARAGE_CONFIG={standalone:true};\n"
        for app_id, package in [("GarageHome.launcher", "GarageHome"), ("GaragePlay.player", "OtherPackage"), ("OtherApp.player", "GaragePlay")]:
            with self.subTest(app_id=app_id, package=package):
                result = Audit()
                entries = [("config.xml", self.manifest(app_id, package)), ("garage-config.js", player)]
                scan_archive(self.archive(entries), "widget.wgt", result)
                self.assertFalse(result.ok)
        result = Audit()
        scan_archive(self.archive([("garage-config.js", player)]), "source.zip", result)
        self.assertFalse(result.ok, "Standalone config outside the exact Player widget is refused")

    def test_player_config_refuses_sources_extra_fields_and_false_standalone(self):
        for value in [dict(standalone=True, playlist="https://example.invalid/list.m3u"), dict(standalone=False), dict(NEUTRAL_CONFIG)]:
            with self.subTest(keys=list(value)):
                result = Audit()
                entries = [("config.xml", self.manifest("GaragePlay.player", "GaragePlay")), ("garage-config.js", self.config(value))]
                scan_archive(self.archive(entries), "player.wgt", result)
                self.assertFalse(result.ok)

    def test_release_config_rejects_extra_fields_private_targets_and_executable_js(self):
        for value in [dict(NEUTRAL_CONFIG, tvIp="192.168.1.50"), dict(NEUTRAL_CONFIG, token="fixture"), dict(NEUTRAL_CONFIG, communityOrigin="http://example.invalid"), dict(NEUTRAL_CONFIG, place={"city": "Other", "lat": 0, "lon": 0})]:
            result = Audit()
            validate_config(self.config(value).encode(), "home.wgt!garage-config.js", result)
            self.assertFalse(result.ok)
        for text in ["window.GARAGE_CONFIG = getConfiguration();", self.config() + "alert('extra');", "window.GARAGE_CONFIG = {runtime: 'vetro-monitor'};"]:
            result = Audit()
            validate_config(text.encode(), "home.wgt!garage-config.js", result)
            self.assertFalse(result.ok)
        duplicate = self.config().replace('"tvIp": ""', '"tvIp": "192.168.1.50", "tvIp": ""')
        result = Audit()
        validate_config(duplicate.encode(), "home.wgt!garage-config.js", result)
        self.assertFalse(result.ok, "Duplicate keys cannot conceal an earlier private setting")
        result = Audit()
        validate_config(("// Generated public settings\n" + self.config()).encode(), "home.wgt!garage-config.js", result)
        self.assertTrue(result.ok, result.findings)

    def test_signed_widgets_and_missing_home_config_are_refused(self):
        for entries, rule in [([("author-signature.xml", "public-certificate")], "signed-package-material"), ([("config.xml", self.manifest())], "missing-neutral-release-config")]:
            result = Audit()
            scan_archive(self.archive(entries), "home.wgt", result)
            self.assertTrue(any(item.rule == rule for item in result.findings))

    def test_nested_archives_are_scanned_for_credentials_and_config(self):
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        nested = self.archive([("file.txt", token)])
        result = Audit()
        scan_archive(self.archive([("inner.zip", nested)]), "release.zip", result)
        self.assertTrue(any(item.rule == "credential-token" and item.path.endswith("inner.zip!file.txt") for item in result.findings))

    def test_archive_paths_duplicates_symlinks_and_invalid_archives_fail_closed(self):
        for name in ["../outside.txt", "/root.txt", "C:/root.txt", "folder\\outside.txt"]:
            result = Audit()
            scan_archive(self.archive([(name, "fixture")]), "release.zip", result)
            self.assertTrue(any(item.rule == "unsafe-archive-path" for item in result.findings))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            duplicate = self.archive([("same.txt", "one"), ("same.txt", "two")])
        result = Audit()
        scan_archive(duplicate, "release.zip", result)
        self.assertTrue(any(item.rule == "archive-duplicate-entry" for item in result.findings))
        info = zipfile.ZipInfo("link.txt")
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        result = Audit()
        scan_archive(self.archive([(info, "outside")]), "release.zip", result)
        self.assertTrue(any(item.rule == "archive-symlink" for item in result.findings))
        result = Audit()
        scan_archive(b"not a zip", "release.zip", result)
        self.assertTrue(any(item.rule == "unreadable-archive" for item in result.findings))

    def test_artifact_directory_must_stay_inside_the_root(self):
        result = audit_release(self.root, all_source=True, artifacts="../outside")
        self.assertTrue(any(item.rule == "unsafe-artifact-directory" for item in result.findings))

    def test_credentials_in_filenames_are_detected_and_redacted(self):
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        self.write(token + ".txt", "fixture")
        result = audit_release(self.root, all_source=True)
        self.assertFalse(result.ok)
        self.assertNotIn(token, json.dumps([item.__dict__ for item in result.findings]))
        self.assertTrue(any("redacted-token" in item.path for item in result.findings))

    def test_public_defaults_contain_no_owner_fingerprints(self):
        import re
        source = Path(policy.__file__).read_text()
        self.assertFalse(re.search(r"(?<![a-f0-9])[a-f0-9]{64}(?![a-f0-9])", source))
        self.assertFalse(hasattr(policy, "PRIVATE_ACCOUNT_HASHES"))
        self.assertFalse(hasattr(policy, "PRIVATE_POLYGON_HASH"))

    def test_public_map_requires_fictional_geometry_without_geographic_registration(self):
        model = {"mode":"mock", "id":"example-village", "home": dict(PUBLIC_MAP_HOME), "buildings": [{"id": "example-building", "source": {"kind": "fictional"}}]}
        self.write("map-source/model-base.json", json.dumps(model))
        self.write("naromrade-data.js", "(function(){return " + json.dumps(model) + ";})();")
        self.assertTrue(audit_release(self.root, all_source=True).ok)
        for bad in [dict(model, home=dict(PUBLIC_MAP_HOME, x=801)),
                    dict(model, buildings=[dict(model["buildings"][0], home=False)]),
                    dict(model, mode="custom"),
                    dict(model, registration={"latitude":12,"longitude":34}),
                    dict(model, buildings=[{"source":{"kind":"osm-way"}}]),
                    dict(model, greens=[{"source": {"kind": "user-" + "reference"}}])]:
            self.write("map-source/model-base.json", json.dumps(bad))
            self.assertFalse(audit_release(self.root, all_source=True).ok)

    @unittest.skipUnless(os.name == "posix", "Private publisher policy requires POSIX file permissions")
    def test_private_policy_is_opt_in_private_and_outside_repository(self):
        private = {"schemaVersion": 1, "patterns": {"fixture-owner-marker": "owner-only-marker"}, "accountHashes": []}
        self.write("owner.txt", "owner-only-marker")
        self.assertTrue(audit_release(self.root, all_source=True).ok)
        with tempfile.TemporaryDirectory(prefix="corevo-publisher-policy-") as folder:
            policy_file = Path(folder) / "policy.json"
            policy_file.write_text(json.dumps(private))
            policy_file.chmod(0o600)
            result = audit_release(self.root, all_source=True, private_policy=policy_file)
            self.assertTrue(any(item.rule == "fixture-owner-marker" for item in result.findings))
            policy_file.chmod(0o644)
            self.assertTrue(any(item.rule == "invalid-private-policy" for item in audit_release(self.root, all_source=True, private_policy=policy_file).findings))
        inside = self.write("policy.json", json.dumps(private))
        inside.chmod(0o600)
        self.assertTrue(any(item.rule == "invalid-private-policy" for item in audit_release(self.root, all_source=True, private_policy=inside).findings))
        self.assertTrue(any(item.rule == "private-audit-policy-in-public-content" for item in audit_release(self.root, all_source=True).findings))

    def test_private_policy_content_cannot_be_shipped_inside_archives(self):
        data = {"schemaVersion": 1, "accountHashes": [], "patterns": {}}
        result = Audit()
        scan_archive(self.archive([("renamed-policy.json", json.dumps(data))]), "release.zip", result)
        self.assertTrue(any(item.rule == "private-audit-policy-in-public-content" for item in result.findings))

    def test_cli_failure_does_not_disclose_matched_credentials(self):
        token = "ghp_" + (string.ascii_letters + string.digits)[:36]
        self.write("private.txt", token)
        tool = Path(__file__).with_name("check_public.py")
        result = subprocess.run([sys.executable, str(tool), "--root", str(self.root), "--all-source", "--json"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(token, result.stdout + result.stderr)
        output = json.loads(result.stdout)
        self.assertFalse(output["ok"])
        self.assertTrue(any(item["path"] == "private.txt" and item["rule"] == "credential-token" for item in output["findings"]))


if __name__ == "__main__":
    unittest.main()
