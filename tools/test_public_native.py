"""Archive-boundary tests with isolated files: no SDK, TV, signing keys or network."""
from contextlib import redirect_stderr, redirect_stdout
from functools import partial
import hashlib
from io import StringIO
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from tools import build_native as native_builder
from tools.build_native import NATIVE_NAMES, copy_component
from tools.package_native import package_native

ROOT = Path(__file__).resolve().parents[1]
LAUNCHER_PROJECT = "Vetro-kallkod/dock/Launcher.csproj"
TV_STATE_PROJECT = "Vetro-kallkod/app/native/TvState.csproj"


class NativeBuildModes(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(prefix="corevo-native-build-test-")
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.projects = []
        self.enterContext(patch.object(native_builder.subprocess, "run", side_effect=self.build_stub))
        launcher_resources = self.root / "Vetro-kallkod/dock/res"
        launcher_resources.mkdir(parents=True)
        (launcher_resources / "inputs.tsv").write_text("Synthetic fixture")

    def build_stub(self, args, *, check):
        self.assertTrue(check)
        self.assertEqual(args[:2], ["fixture-dotnet", "build"])
        source = Path(args[2])
        project = source.relative_to(self.root).as_posix()
        self.projects.append(project)
        output = source.parent / "bin/Release/netcoreapp3.1"
        output.mkdir(parents=True, exist_ok=True)
        if project == LAUNCHER_PROJECT:
            names = NATIVE_NAMES
            (output / "res").mkdir(exist_ok=True)
            (output / "res/inputs.tsv").write_bytes((source.parent / "res/inputs.tsv").read_bytes())
        else:
            self.assertEqual(project, TV_STATE_PROJECT)
            names = ("TvState.dll", "TvState.deps.json", "TvState.runtimeconfig.json")
        for name in names:
            (output / name).write_bytes(b"fixture")

    def cli(self, *args):
        build = partial(native_builder.build_native, root=self.root)
        with (patch.object(native_builder, "build_native", build),
              patch.object(sys, "argv", ["build_native.py", "--dotnet", "fixture-dotnet", *args]),
              redirect_stdout(StringIO())):
            native_builder.main()

    def test_default_and_compatibility_flag_build_only_native_home(self):
        for flags in [(), ("--home-only",)]:
            with self.subTest(flags=flags):
                self.projects.clear()
                self.cli(*flags)
                self.assertEqual(self.projects, [LAUNCHER_PROJECT])
                self.assertFalse((self.root / "Vetro-kallkod/app/native/TvState.dll").exists())
        self.projects.clear()
        result = native_builder.build_native("fixture-dotnet", root=self.root)
        self.assertEqual(self.projects, [LAUNCHER_PROJECT])
        self.assertEqual(set(result), {"Vetro-kallkod/app/native/dock"})

    def test_explicit_legacy_mode_also_builds_tv_state(self):
        self.cli("--legacy-vetro")
        self.assertEqual(self.projects, [TV_STATE_PROJECT, LAUNCHER_PROJECT])
        self.assertTrue((self.root / "Vetro-kallkod/app/native/TvState.dll").is_file())
        self.assertTrue((self.root / "Vetro-kallkod/app/native/dock/res/inputs.tsv").is_file())

    def test_conflicting_modes_fail_before_building(self):
        stderr = StringIO()
        with self.assertRaises(SystemExit) as error, redirect_stderr(stderr):
            self.cli("--home-only", "--legacy-vetro")
        self.assertEqual(error.exception.code, 2)
        self.assertIn("not allowed with argument", stderr.getvalue())
        self.assertEqual(self.projects, [])
        self.assertFalse((self.root / "Vetro-kallkod/app/native").exists())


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
