import contextlib
import io
import json
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
from pathlib import Path
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from tools import setup_home, preview

TRANSIT = {'provider': 'ostgotatrafiken', 'stops': [{'id': 'stop-example', 'name': 'Example stop', 'areaId': 101}], 'gps': None}
GPS = {'bounds': [0.99, 1.99, 1.03, 2.03], 'groupLineId': 12345, 'line': 'X7', 'width': 1000, 'height': 800,
       'anchors': [{'latitude': 1, 'longitude': 2, 'x': 0, 'y': 0},
                   {'latitude': 1.01, 'longitude': 2, 'x': 0, 'y': 800},
                   {'latitude': 1, 'longitude': 2.01, 'x': 1000, 'y': 0}]}


def config_payload(path):
    text = Path(path).read_text(encoding='utf-8')
    return json.loads(text.split('=', 1)[1].strip().removesuffix(';'))


def local_tree(root):
    (root / 'config').mkdir()
    (root / 'Corevo-Home-R2/source/home/launcher').mkdir(parents=True)
    return root / 'Corevo-Home-R2/source/home/launcher/garage-config.js'


class Setup(unittest.TestCase):
    def test_neutral_config_has_no_place_transport_or_device(self):
        self.assertEqual(setup_home.validate({}), {
            'runtime': 'vetro-monitor', 'tvIp': '', 'place': None, 'areaMode': 'off', 'transit': None
        })

    def test_neutral_config_and_refuse_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'garage-config.js'
            setup_home.write(target, {})
            original = target.read_bytes()
            self.assertTrue(original.endswith(b';\n'))
            self.assertEqual(config_payload(target), setup_home.NEUTRAL)
            with self.assertRaises(FileExistsError):
                setup_home.write(target, {})
            with self.assertRaises(ValueError):
                setup_home.write(target, {'token': 'test-placeholder'}, True)
            self.assertEqual(target.read_bytes(), original)

    def test_invalid_addresses_and_untrusted_fields(self):
        cases = [{'tvIp': value} for value in ['8.8.8.8', '127.0.0.1', 'localhost', '192.0.2.1', '::1', False]]
        cases += [{'token': 'test-placeholder'}, {'place': {'city': 'City', 'lat': True, 'lon': 0}},
                  {'place': {'city': 'City', 'lat': float('nan'), 'lon': 0}},
                  {'communityOrigin': 'https://' + 'name' + ':' + 'password' + '@example.invalid'},
                  {'communityOrigin': 'https://example.invalid/path'}, {'publicBoardUrl': 'https://example.invalid/?token=test-placeholder'},
                  {'publicBoardUrl': 'https://example.invalid/?api%4bey=test-placeholder'},
                  {'publicBoardUrl': 'https://example.invalid/#secret'}, {'publicBoardUrl': 'https://example.invalid:invalid'},
                  {'areaMode': 'automatic-owner-location'}, {'areaMode': []}, {'runtime': []}, {'timeZone': '../private'}, {'timeZone': True}]
        for raw in cases:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                setup_home.validate(raw)
        self.assertEqual(setup_home.validate({'communityOrigin': 'https://server.example/'})['communityOrigin'], 'https://server.example')
        self.assertEqual(setup_home.validate({'tvIp': '192.168.1.20'})['tvIp'], '192.168.1.20')
        self.assertEqual(setup_home.validate({'timeZone': 'UTC'})['timeZone'], 'UTC')

    def test_invalid_config_does_not_create_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'garage-config.js'
            with self.assertRaises(ValueError):
                setup_home.write(target, {'unknown': 'test'})
            self.assertFalse(target.exists())

    def test_explicit_transport_schema_and_custom_gps(self):
        self.assertEqual(setup_home.validate({'areaMode': 'mock'})['areaMode'], 'mock')
        self.assertEqual(setup_home.validate({'transit': TRANSIT})['transit'], TRANSIT)
        good = {'areaMode': 'custom', 'transit': {**TRANSIT, 'gps': GPS}}
        self.assertEqual(setup_home.validate(good)['transit']['gps'], GPS)
        bad = [
            {'transit': {**TRANSIT, 'provider': 'unsupported'}},
            {'transit': {**TRANSIT, 'stops': []}},
            {'transit': {**TRANSIT, 'stops': TRANSIT['stops'] * 2}},
            {'transit': {**TRANSIT, 'stops': [{'id': 'stop-test', 'name': 'Example', 'areaId': True}]}},
            {'transit': {**TRANSIT, 'gps': GPS}},
            {'areaMode': 'mock', 'transit': {**TRANSIT, 'gps': GPS}},
            {'areaMode': 'off', 'transit': {**TRANSIT, 'gps': GPS}},
            {'areaMode': 'custom', 'transit': {**TRANSIT, 'gps': {**GPS, 'groupLineId': False}}},
            {'areaMode': 'custom', 'transit': {**TRANSIT, 'gps': {**GPS, 'bounds': [1, 2, 0, 3]}}},
            {'areaMode': 'custom', 'transit': {**TRANSIT, 'gps': {**GPS, 'anchors': [GPS['anchors'][0]] * 3}}},
            {'areaMode': 'custom', 'transit': {**TRANSIT, 'gps': {**GPS, 'width': float('nan')}}},
        ]
        for raw in bad:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                setup_home.validate(raw)

    def test_default_wizard_saves_only_neutral_private_settings(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            root = Path(tmp)
            generated = local_tree(root)
            with patch.object(setup_home, 'ROOT', root), patch('builtins.input', side_effect=[''] * 7):
                setup_home.main(['--wizard'])
            self.assertEqual(json.loads((root / 'config/home.local.json').read_text()), setup_home.NEUTRAL)
            self.assertEqual(config_payload(generated), setup_home.NEUTRAL)

    def test_wizard_own_place_tv_transport_and_disabled_map(self):
        answers = ['2', '192.168.1.20', 'Example town', '1', '2', 'UTC', '2', '2', '1', '', 'Example stop', '101',
                   'https://companion.example', 'https://board.example/view']
        responses = iter(answers)
        with contextlib.redirect_stdout(io.StringIO()):
            config, path = setup_home.wizard(lambda _prompt: next(responses))
        self.assertIsNone(path)
        self.assertEqual(config['areaMode'], 'off')
        self.assertEqual(config['tvIp'], '192.168.1.20')
        self.assertEqual(config['place'], {'city': 'Example town', 'lat': 1.0, 'lon': 2.0})
        self.assertEqual(config['transit']['stops'], [{'id': 'stop-1', 'name': 'Example stop', 'areaId': 101}])
        self.assertEqual(config['transit']['gps'], None)
        self.assertEqual(config['timeZone'], 'UTC')

    def test_wizard_mock_requires_an_explicit_choice(self):
        responses = iter(['', '', '', '1', '', '', ''])
        with contextlib.redirect_stdout(io.StringIO()):
            config, path = setup_home.wizard(lambda _prompt: next(responses))
        self.assertEqual(config, {**setup_home.NEUTRAL, 'areaMode': 'mock'})
        self.assertIsNone(path)

    def test_wizard_refuses_existing_settings_without_force(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            generated = local_tree(root)
            generated.write_text('private-existing-settings')
            local = root / 'config/home.local.json'
            local.write_text('private-existing-json')
            with patch.object(setup_home, 'ROOT', root), self.assertRaises(ValueError):
                setup_home.save_wizard(setup_home.NEUTRAL)
            self.assertEqual(generated.read_text(), 'private-existing-settings')
            self.assertEqual(local.read_text(), 'private-existing-json')
            with patch.object(setup_home, 'ROOT', root):
                setup_home.save_wizard(setup_home.NEUTRAL, force=True)
            self.assertEqual(config_payload(generated), setup_home.NEUTRAL)

    def test_custom_map_is_generated_only_after_checks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            local_tree(root)
            source = root / 'own-map.local.json'
            source.write_text('{}')
            with patch.object(setup_home, 'ROOT', root), patch.object(setup_home.subprocess, 'run') as run:
                setup_home.save_wizard({'areaMode': 'custom'}, source)
                self.assertEqual(run.call_args.args[0][1:], [str(root / 'tools/regenerate_map.py'), '--config', str(source)])
                self.assertTrue(run.call_args.kwargs['check'])


class Preview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), BaseHTTPRequestHandler)
        cls.origin = 'http://127.0.0.1:' + str(cls.server.server_port)
        cls.server.RequestHandlerClass = preview.handler(preview.ROOT / 'Corevo-Home-R2/source/home/launcher', cls.origin[7:])
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(3)

    def test_real_page_badge_and_public_provider_csp(self):
        with urllib.request.urlopen(self.origin + '/') as response:
            html, csp = response.read(), response.headers['Content-Security-Policy']
            self.assertIn(b'EXEMPELAPPAR', html)
            self.assertNotIn(b'businessOverview', html)
            self.assertIn('https://posroiapi.ostgotatrafiken.se', csp)
            self.assertIn("frame-ancestors 'none'", csp)

    def test_missing_script_and_private_paths_are_real_404(self):
        for name in ['/missing.js', '/.env', '/../../LICENSE', '/build.cjs']:
            with self.subTest(name=name), self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(self.origin + name)
            self.assertEqual(caught.exception.code, 404)
            caught.exception.close()

    def test_preview_config_has_no_tv_authority_or_address(self):
        body = urllib.request.urlopen(self.origin + '/garage-config.js').read().decode()
        config = json.loads(body.split('=', 1)[1].removesuffix(';'))
        self.assertFalse(config['previewRuntime'])
        self.assertEqual(config['tvIp'], '')
        self.assertTrue(config['standalone'])

    def test_preview_neutral_without_local_settings(self):
        with tempfile.TemporaryDirectory() as tmp:
            config = preview.preview_config(tmp)
        self.assertIsNone(config['place'])
        self.assertIsNone(config['transit'])
        self.assertEqual(config['areaMode'], 'off')

    def test_preview_preserves_own_selected_data_but_strips_tv_and_server_authority(self):
        with tempfile.TemporaryDirectory() as tmp:
            own = {'tvIp': '192.168.1.20', 'place': {'city': 'Example town', 'lat': 1, 'lon': 2},
                   'transit': TRANSIT, 'areaMode': 'off', 'timeZone': 'UTC',
                   'communityOrigin': 'https://companion.example', 'publicBoardUrl': 'https://board.example/view'}
            setup_home.write(Path(tmp) / 'garage-config.js', own)
            config = preview.preview_config(tmp)
        self.assertEqual(config['tvIp'], '')
        self.assertNotIn('communityOrigin', config)
        self.assertNotIn('publicBoardUrl', config)
        self.assertEqual(config['place'], own['place'])
        self.assertEqual(config['transit'], TRANSIT)
        self.assertEqual(config['timeZone'], 'UTC')
        self.assertEqual(config['areaMode'], 'off')

    def test_invalid_local_settings_are_not_executed(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / 'garage-config.js').write_text('window.GARAGE_CONFIG={};unexpectedCode();')
            with self.assertRaises(ValueError):
                preview.preview_config(tmp)

    def test_writes_are_rejected(self):
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(urllib.request.Request(self.origin + '/control', data=b'{}', method='POST'))
        self.assertEqual(caught.exception.code, 405)
        caught.exception.close()


if __name__ == '__main__':
    unittest.main()
