"""Archive-boundary tests with isolated files: no SDK, TV, signing keys or network."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
import zipfile

from tools.build_native import NATIVE_NAMES, copy_component
from tools.package_native import package_native

ROOT = Path(__file__).resolve().parents[1]


class NativePackaging(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="corevo-public-native-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.native = self.root / "Vetro-kallkod/app/native/dock"
        self.source = self.root / "Vetro-kallkod/dock/res"
        for path in [self.native / "res/icons", self.source / "icons", self.root / "licenses"]:
            path.mkdir(parents=True)
        for name in NATIVE_NAMES:
            data = b'MZ-test-runtime' if name.endswith('.dll') else b'{}\n'
            (self.native / name).write_bytes(data)
        for name in ['glass_tile.png', 'icons/settings.png', 'inputs.tsv']:
            for directory in [self.native / "res", self.source]:
                (directory / name).write_bytes(('test-asset:' + name).encode())
        for name in ["LICENSE", "NOTICE.md", "LICENSE-R5-MIT.txt", "Vetro-kallkod/LICENSE", "licenses/Phosphor-MIT.txt"]:
            (self.root / name).write_text("Fixture notice: " + name)

    def archive(self, name="native.zip"):
        target = self.root / "dist" / name
        return package_native(target, self.root), target

    def test_archive_has_complete_runtime_assets_and_independently_verifiable_notices(self):
        result, target = self.archive()
        with zipfile.ZipFile(target) as archive:
            self.assertIsNone(archive.testzip())
            names = archive.namelist()
            self.assertEqual(len(names), len(set(names)))
            for name in NATIVE_NAMES:
                self.assertEqual(archive.read('native/' + name), (self.native / name).read_bytes())
            self.assertEqual(archive.read('native/res/icons/settings.png'), b'test-asset:icons/settings.png')
            for name in ['LICENSE', 'NOTICE.md', 'licenses/Vetro-MIT.txt', 'licenses/Phosphor-MIT.txt', 'licenses/Corevo-R5-MIT.txt']:
                self.assertTrue(archive.read(name).startswith(b'Fixture notice:'))
            manifest = json.loads(archive.read('native-manifest.json'))
            self.assertFalse(manifest['installationPerformed'])
            for name, expected in manifest['files'].items():
                self.assertEqual(hashlib.sha256(archive.read(name)).hexdigest(), expected)
            checks = dict(line.split('  ', 1)[::-1] for line in archive.read('SHA256SUMS').decode().splitlines())
            self.assertEqual(set(checks), set(names) - {'SHA256SUMS'})
            for name, expected in checks.items():
                self.assertEqual(hashlib.sha256(archive.read(name)).hexdigest(), expected)
        self.assertEqual(result['sha256'], hashlib.sha256(target.read_bytes()).hexdigest())
        self.assertFalse(result['installationPerformed'])

    def test_package_does_not_collect_host_build_files_keys_or_stale_assets(self):
        for name in ['tvlauncher-dotnet', 'tool.exe', 'debug.pdb', 'tvlauncher-dotnet.runtimeconfig.dev.json', 'private.key', 'token.txt']:
            (self.native / name).write_text('PRIVATE-TEST-MATERIAL')
        (self.native / 'res/old-extra.txt').write_text('PRIVATE-TEST-MATERIAL')
        _, target = self.archive()
        with zipfile.ZipFile(target) as archive:
            for name in archive.namelist():
                self.assertNotIn(b'PRIVATE-TEST-MATERIAL', archive.read(name))
                self.assertFalse(name.startswith('/') or '..' in Path(name).parts)

    def test_missing_dependencies_or_resources_fail_before_creating_an_archive(self):
        for relative in ['tvlauncher-dotnet.deps.json', 'res/icons/settings.png']:
            path = self.native / relative
            saved = path.read_bytes()
            path.unlink()
            with self.assertRaises(ValueError):
                self.archive()
            self.assertFalse((self.root / 'dist/native.zip').exists())
            path.write_bytes(saved)

    def test_resource_mismatch_and_linked_inputs_fail_closed(self):
        path = self.native / 'res/glass_tile.png'
        saved = path.read_bytes()
        path.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'differs'):
            self.archive()
        path.unlink()
        path.symlink_to(self.source / 'glass_tile.png')
        with self.assertRaises(ValueError):
            self.archive()
        path.unlink()
        path.write_bytes(saved)
        (self.source / 'certificate.pem').write_text('PRIVATE-TEST-MATERIAL')
        with self.assertRaisesRegex(ValueError, 'non-distributable'):
            self.archive()

    def test_linked_archive_or_checksum_cannot_overwrite_another_file(self):
        dist = self.root / 'dist'
        dist.mkdir()
        protected = self.root / 'protected.txt'
        protected.write_text('keep')
        for name in ['native.zip', 'native.zip.sha256']:
            link = dist / name
            link.symlink_to(protected)
            with self.assertRaisesRegex(ValueError, 'Linked'):
                self.archive()
            self.assertEqual(protected.read_text(), 'keep')
            link.unlink()

    def test_repeat_archives_are_reproducible(self):
        _, first = self.archive('first.zip')
        _, second = self.archive('second.zip')
        self.assertEqual(first.read_bytes(), second.read_bytes())

    def test_build_copy_includes_deps_and_all_current_assets_without_host_extras(self):
        target = self.root / 'stage'
        (self.native / 'debug.pdb').write_text('excluded')
        copied = copy_component(self.native, target, NATIVE_NAMES, self.source)
        self.assertIn('tvlauncher-dotnet.deps.json', copied)
        self.assertIn('res/icons/settings.png', copied)
        self.assertEqual(sorted(copied), sorted(p.relative_to(target).as_posix() for p in target.rglob('*') if p.is_file()))
        self.assertFalse((target / 'debug.pdb').exists())

    def test_standalone_plugin_includes_actual_full_mit_license_in_redistributed_js(self):
        target = self.root / 'corevo-home-plugin.json'
        subprocess.run(['node', str(ROOT / 'tools/tv-home-router/build.cjs'), str(target)],
                       check=True, capture_output=True)
        plugin = json.loads(target.read_text())
        vetro_license = (ROOT / 'Vetro-kallkod/LICENSE').read_text().strip()
        own_license = (ROOT / 'LICENSE-R5-MIT.txt').read_text().strip()
        for name in ['service/dock.js', 'service/dock-catalog.js', 'service/atomic-file.js']:
            self.assertTrue(vetro_license in plugin['files'][name].replace('\r\n', '\n'), 'Full Vetro MIT license missing from ' + name)
            self.assertIn('Permission is hereby granted, free of charge', plugin['files'][name])
        self.assertTrue(own_license in plugin['files']['index.js'].replace('\r\n', '\n'), 'Corevo MIT license missing from index.js')
        self.assertEqual(plugin['format'], 'vetro-plugin')
        self.assertEqual(plugin['manifest']['id'], 'corevo-home')


if __name__ == '__main__':
    unittest.main()
