"""Current in-place Home packaging contract; no signing or TV access."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from tools import build_widgets as widgets
from tools import setup_home

LAUNCHER = Path("Corevo-Home-R2/source/home/launcher")
VETRO_APP = Path("Vetro-kallkod/app")


class InstallationTests(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory(prefix="corevo-widget-test-")
        self.addCleanup(fixture.cleanup)
        self.base = Path(fixture.name)
        self.root = self.base / "source"
        self.launcher = self.root / LAUNCHER
        self.local_config = self.launcher / "garage-config.js"
        self.source = widgets.ROOT
        shutil.copytree(self.source / LAUNCHER, self.launcher,
                        ignore=shutil.ignore_patterns("garage-config.js"))
        shutil.copyfile(self.source / LAUNCHER.parent / "LICENSE", self.launcher.parent / "LICENSE")
        shutil.copyfile(self.source / "NOTICE.md", self.root / "NOTICE.md")
        shutil.copytree(self.source / "licenses", self.root / "licenses")
        setup_home.write(self.local_config, setup_home.NEUTRAL)
        self.builder = self.root / "tools/build_widgets.py"
        self.builder.parent.mkdir()
        shutil.copyfile(self.source / "tools/build_widgets.py", self.builder)
        self.enterContext(patch.object(widgets, "ROOT", self.root))

    def cli(self, destination, *flags):
        return subprocess.run([sys.executable, "-X", "utf8", str(self.builder),
                               "--destination", str(destination), *flags], cwd=self.root,
                              capture_output=True, text=True, encoding="utf-8")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True).strip()

    def donor(self, path, app_id="GarageHome.launcher",
              config=b"window.GARAGE_CONFIG={place:{city:'Fixture',lat:58.4,lon:15.6},runtime:'vetro-monitor'};"):
        xml = ('<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" version="1.9.16">'
               '<tizen:application id="' + app_id + '" package="GarageHome"/></widget>')
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("config.xml", xml)
            archive.writestr("garage-config.js", config)
            # Markers exercise the builder boundary; this fixture is not a cryptographic signature proof.
            archive.writestr("author-signature.xml", "fixture-marker")
            archive.writestr("signature1.xml", "fixture-marker")
        return config

    def add_legacy_build_inputs(self):
        app = self.root / VETRO_APP
        app.mkdir(parents=True)
        for name in ["build.cjs", "config.xml", "index.html", "icon.png"]:
            shutil.copyfile(self.source / VETRO_APP / name, app / name)
        shutil.copytree(self.source / VETRO_APP / "service", app / "service")
        shutil.copytree(self.source / "Vetro-kallkod/dock/res", self.root / "Vetro-kallkod/dock/res")
        for component in ["native/TvState", "native/dock/tvlauncher-dotnet"]:
            runtime = app / component
            runtime.parent.mkdir(parents=True, exist_ok=True)
            runtime.with_suffix(".dll").write_bytes(b"MZ-fixture")
            runtime.with_suffix(".runtimeconfig.json").write_text("{}")
        return app

    def test_current_home_modules_and_license_are_packaged_without_test_fixtures(self):
        self.local_config.unlink()
        donor = self.base / "existing.wgt"
        config = self.donor(donor)
        result = widgets.build(self.base / "out", home_config_from=donor, home_only=True)
        self.assertEqual(len(result["packages"]), 1)
        package = result["packages"][0]
        self.assertEqual(package["appId"], "GarageHome.launcher")
        self.assertEqual(package["packageId"], "GarageHome")
        with zipfile.ZipFile(self.base / "out" / package["path"]) as archive:
            names = set(archive.namelist())
            self.assertEqual(archive.read("garage-config.js"), config)
            for name in ["quick-home.js", "kvarteret.js", "naromrade-data.js", "naromrade-engine.js",
                         "transit.js", "bus-gps.js", "daylight.js", "qrcode.js", "outfit.woff2",
                         "ambient-archipelago.svg", "ambient-aurora.svg", "ambient-desert.svg",
                         "asset-provenance.json", "MAP-SOURCE.txt"]:
                self.assertIn(name, names)
            for name, source in {
                "LICENSE": self.launcher.parent / "LICENSE",
                "NOTICE.md": self.root / "NOTICE.md",
                **{name: self.launcher / name for name in ["OSM-LICENSE.txt", "Outfit-OFL.txt", "SunCalc-LICENSE.txt"]},
                **{"licenses/" + name: self.root / "licenses" / name for name in [
                    "qrcode-generator-MIT.txt", "SunCalc-BSD-2-Clause.txt", "Outfit-OFL-1.1.txt",
                    "ODbL-1.0.txt", "OSM-NOTICE.md"]},
            }.items():
                self.assertEqual(archive.read(name), source.read_bytes())
            self.assertNotIn("dashboard.js", names)
            self.assertNotIn("preview-apps.js", names)
            self.assertNotIn("kvarteret-world.js", names)
            self.assertNotIn(b"preview-apps.js", archive.read("index.html"))
            self.assertFalse(any(name.endswith((".cjs", ".test.js")) for name in names))
            self.assertNotIn("author-signature.xml", names)
            self.assertNotIn("signature1.xml", names)

    def test_another_app_cannot_donate_runtime_configuration(self):
        donor = self.base / "wrong.wgt"
        self.donor(donor, "UnrelatedApp.launcher")
        with self.assertRaisesRegex(ValueError, "donor"):
            widgets.build(self.base / "out", home_config_from=donor, home_only=True)
        self.assertFalse((self.base / "out").exists())

    def test_donor_validation_checks_selected_javascript_bytes(self):
        donor = self.base / "existing.wgt"
        self.donor(donor, config=b"window.GARAGE_CONFIG = {")
        with self.assertRaises(subprocess.CalledProcessError):
            widgets.build(self.base / "invalid-donor", home_config_from=donor, home_only=True)
        self.assertFalse((self.base / "invalid-donor").exists())

        self.local_config.write_bytes(b"window.GARAGE_CONFIG = {")
        config = self.donor(donor)
        result = widgets.build(self.base / "valid-donor", home_config_from=donor, home_only=True)
        with zipfile.ZipFile(self.base / "valid-donor" / result["packages"][0]["path"]) as archive:
            self.assertEqual(archive.read("garage-config.js"), config)

    def test_missing_launcher_input_stops_packaging(self):
        for missing in ["daylight.js", "SunCalc-LICENSE.txt", "naromrade-engine.js", "OSM-LICENSE.txt",
                        "bus-gps.js", "ambient-desert.svg", "outfit.woff2", "Outfit-OFL.txt", "garage-config.js"]:
            with self.subTest(missing=missing):
                path = self.launcher / missing
                destination = self.base / ("without-" + missing)
                path.rename(path.with_suffix(".removed"))
                try:
                    with self.assertRaisesRegex(ValueError, missing):
                        widgets.build(destination, home_only=True)
                    self.assertFalse(destination.exists())
                finally:
                    path.with_suffix(".removed").rename(path)

    def test_linked_launcher_input_stops_packaging(self):
        path = self.launcher / "config.xml"
        target = self.base / "linked-config.xml"
        path.rename(target)
        try:
            path.symlink_to(target)
        except OSError as error:
            if getattr(error, "winerror", None) != 1314:
                raise
            self.skipTest("Windows test runner lacks the file-symlink privilege")
        destination = self.base / "out"
        with self.assertRaisesRegex(ValueError, "config.xml"):
            widgets.build(destination)
        self.assertFalse(destination.exists())

    def test_unlisted_launcher_files_do_not_change_the_archive(self):
        first = self.base / "first"
        second = self.base / "second"
        package = widgets.build(first, home_only=True)["packages"][0]["path"]
        (self.launcher / "extra.js").write_text("window.fixture = true;")
        (self.launcher / "extra.txt").write_text("Synthetic extra packager input")
        widgets.build(second, home_only=True)
        self.assertEqual((first / package).read_bytes(), (second / package).read_bytes())

    def test_default_and_home_only_build_exactly_the_same_home_package(self):
        packages = []
        self.assertFalse((self.root / VETRO_APP / "native").exists())
        for name, flags in [("default", ()), ("explicit", ("--home-only",))]:
            destination = self.base / name
            result = self.cli(destination, *flags)
            self.assertEqual(result.returncode, 0, result.stderr)
            files = list(destination.iterdir())
            self.assertEqual(len(files), 1)
            self.assertRegex(files[0].name, r"^corevo-home-.+\.unsigned\.wgt$")
            with zipfile.ZipFile(files[0]) as archive:
                self.assertEqual(archive.read("garage-config.js"), self.local_config.read_bytes())
                self.assertNotIn("corevo-build.json", archive.namelist())
            packages.append(files[0].read_bytes())
        self.assertEqual(packages[0], packages[1])
        self.assertEqual(set(widgets.build(self.base / "api")), {"packages"})
        self.assertEqual(list((self.base / "api").iterdir())[0].read_bytes(), packages[0])

    def test_legacy_mode_requires_native_inputs_and_packages_both_widgets(self):
        destination = self.base / "out"
        app = self.add_legacy_build_inputs()
        for native in ["native/TvState.dll", "native/dock/tvlauncher-dotnet.dll"]:
            with self.subTest(native=native):
                path = app / native
                payload = path.read_bytes()
                path.unlink()
                result = self.cli(destination, "--legacy-vetro")
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(native, result.stderr)
                self.assertFalse((destination / "vetro-app-only-0.3.5.unsigned.wgt").exists())
                path.write_bytes(payload)
        result = self.cli(self.base / "legacy", "--legacy-vetro")
        self.assertEqual(result.returncode, 0, result.stderr)
        manifest = json.loads((self.base / "legacy/tv-packages.json").read_bytes())
        home, vetro = manifest["packages"]
        self.assertEqual(home["appId"], "GarageHome.launcher")
        self.assertEqual((vetro["appId"], vetro["version"]), ("vetrotvapp.app", "0.3.5"))
        self.assertEqual(manifest["releaseStatus"], "test-candidate")
        self.assertFalse(manifest["physicalInstallationPerformed"])
        self.assertFalse(home["signed"] or vetro["signed"])
        self.assertNotIn("revision", manifest)
        self.assertNotIn("sourceRevision", manifest)
        self.assertNotIn("corevo-build.json", home["payload"])

    def test_conflicting_build_modes_are_rejected_without_output(self):
        destination = self.base / "out"
        result = self.cli(destination, "--home-only", "--legacy-vetro")
        self.assertEqual(result.returncode, 2)
        self.assertIn("not allowed with argument", result.stderr)
        self.assertFalse(destination.exists())

    def test_verified_source_revision_is_required_for_git_metadata(self):
        self.add_legacy_build_inputs()
        self.git("init", "--quiet")
        self.git("config", "core.autocrlf", "false")
        self.git("config", "core.hooksPath", (self.base / "no-hooks").as_posix())
        self.git("add", "--all")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                 "-c", "commit.gpgsign=false", "commit", "--no-verify", "--quiet", "-m", "Synthetic fixture")
        revision = self.git("rev-parse", "HEAD")
        destination = self.base / "verified"
        manifest = widgets.build(destination, home_only=False, source_revision=revision)
        self.assertEqual(manifest["sourceRevision"], revision)
        self.assertNotIn("revision", manifest)
        with zipfile.ZipFile(destination / manifest["packages"][0]["path"]) as archive:
            self.assertEqual(json.loads(archive.read("corevo-build.json")), {"revision": revision})
        for name, claimed in [("mismatch", "0" * 40), ("dirty", revision)]:
            if name == "dirty":
                (self.root / "NOTICE.md").write_text("Fixture dirty checkout")
            with self.subTest(name=name):
                destination = self.base / name
                with self.assertRaisesRegex(ValueError, "clean checkout"):
                    widgets.build(destination, source_revision=claimed)
                self.assertFalse(destination.exists())


if __name__ == "__main__":
    unittest.main()
