"""Current in-place Home packaging contract; no signing or TV access."""
import shutil
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import zipfile
from tools import build_widgets as widgets

class InstallationTests(unittest.TestCase):
    def donor(self, path, app_id="GarageHome.launcher"):
        config = b"window.GARAGE_CONFIG={place:{city:'Fixture',lat:58.4,lon:15.6},runtime:'vetro-monitor'};"
        xml = ('<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" version="1.9.16">'
               '<tizen:application id="' + app_id + '" package="GarageHome"/></widget>')
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("config.xml", xml)
            archive.writestr("garage-config.js", config)
            # Markers exercise the builder boundary; this fixture is not a cryptographic signature proof.
            archive.writestr("author-signature.xml", "fixture-marker")
            archive.writestr("signature1.xml", "fixture-marker")
        return config

    def test_current_home_modules_and_license_are_packaged_without_test_fixtures(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            donor = base / "existing.wgt"
            config = self.donor(donor)
            result = widgets.build(base / "out", home_config_from=donor, home_only=True)
            self.assertEqual(len(result["packages"]), 1)
            package = result["packages"][0]
            self.assertEqual(package["appId"], "GarageHome.launcher")
            self.assertEqual(package["packageId"], "GarageHome")
            with zipfile.ZipFile(base / "out" / package["path"]) as archive:
                names = set(archive.namelist())
                self.assertEqual(archive.read("garage-config.js"), config)
                for name in ["quick-home.js", "kvarteret.js", "naromrade-data.js", "naromrade-engine.js", "transit.js", "bus-gps.js", "OSM-LICENSE.txt", "daylight.js", "SunCalc-LICENSE.txt"]:
                    self.assertIn(name, names)
                self.assertNotIn("dashboard.js", names)
                self.assertIn("licenses/qrcode-generator-MIT.txt", names)
                self.assertIn("licenses/ODbL-1.0.txt", names)
                self.assertNotIn("preview-apps.js", names)
                self.assertNotIn("kvarteret-world.js", names)
                self.assertNotIn(b"preview-apps.js", archive.read("index.html"))
                self.assertFalse(any(name.endswith((".cjs", ".test.js")) for name in names))
                self.assertNotIn("author-signature.xml", names)
                self.assertNotIn("signature1.xml", names)

    def test_another_app_cannot_donate_runtime_configuration(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            donor = base / "wrong.wgt"
            self.donor(donor, "UnrelatedApp.launcher")
            with self.assertRaisesRegex(ValueError, "donor"):
                widgets.build(base / "out", home_config_from=donor, home_only=True)
            self.assertFalse((base / "out").exists())

    def test_missing_solar_module_or_license_stops_packaging(self):
        source = widgets.ROOT / "Corevo-Home-R2/source/home/launcher"
        for missing in ["daylight.js", "SunCalc-LICENSE.txt", "naromrade-engine.js", "OSM-LICENSE.txt", "bus-gps.js"]:
            with self.subTest(missing=missing), tempfile.TemporaryDirectory() as directory:
                base = Path(directory)
                launcher = base / "Corevo-Home-R2/source/home/launcher"
                shutil.copytree(source, launcher)
                (launcher / missing).unlink()
                with patch.object(widgets, "ROOT", base):
                    with self.assertRaisesRegex(ValueError, missing):
                        widgets.build(base / "out", home_only=True)
                self.assertFalse((base / "out").exists())

if __name__ == "__main__":
    unittest.main()
