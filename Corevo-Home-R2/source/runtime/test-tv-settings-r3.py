import unittest

from tv_settings_r3 import TvSettings, Write, create_avoc_value_reader, create_avoc_writer, create_context_reader


BOOT = '0a714cbc-4a7f-44bd-af89-40353ed0d7e9'
HOME = 'GarageHome.launcher'
NOW = 1794650845380
DEVICE = {'device_profile': 'q75a-2310', 'device_info': {
    'model': 'QE55Q75AATXXC', 'firmware': 'T-NKM2DEUC-2310.0', 'verified': True}}


class SettingsTests(unittest.TestCase):
    def context(self):
        return {'bootId': BOOT, 'sourceType': -1, 'fullAppId': HOME, 'partialAppId': HOME,
                'pictureMode': 589824, 'hdr': 0, 'observedAt': NOW}

    def provider(self, category):
        return {'ts': NOW, 'items': [{'id': 'backlight', 'value': 40, 'writable': True, 'probe': 'confirmed'}],
                'network': {'active': {'interface': 'wlan0', 'type': 'wifi', 'state': 'online',
                                       'security': ['sensitive'], 'ipv4': {'Address': '192.0.2.1', 'Gateway': '192.0.2.254'}}}}

    def test_read_only_requires_supported_writer(self):
        settings = TvSettings(self.provider, read_context=self.context, wall_ms=lambda: NOW, writable_ids=('backlight',))
        row = settings.read('picture')['items'][0]
        self.assertEqual(row['value'], 40)
        self.assertTrue(row['canRead'])
        self.assertFalse(row['canWrite'])
        self.assertEqual(settings.set('backlight', 39, row['revision'])['status'], 'blocked')
        network = settings.read('connections')['items'][0]
        self.assertNotIn('security', network['value'])
        self.assertIsNone(network['value']['internet'])

    def test_changed_source_or_stale_value_does_not_write(self):
        context = self.context()
        received = []
        settings = TvSettings(self.provider, read_context=lambda: context, write_provider=received.append,
                              read_value=lambda _: 40, wall_ms=lambda: NOW, writable_ids=('backlight',), **DEVICE)
        old = settings.read('picture')['items'][0]
        context['sourceType'] = 13
        self.assertEqual(settings.set('backlight', 39, old['revision'])['status'], 'conflict')
        self.assertFalse(received)
        context['observedAt'] -= 2000
        self.assertFalse(settings.read('picture')['items'][0]['canWrite'])

    def test_context_reader_parses_signed_source_and_empty_overlay(self):
        output = '\n'.join((BOOT, 'memory/system/source_type, value = -1 (Int32)',
                            f'memory/appfw/current_fullscreen_appid, value = {HOME} (String)',
                            'memory/appfw/current_partial_appid, value =  (String)', 'ii 589824 0', 'ii 0 0'))
        read = create_context_reader(lambda _: output, wall_ms=lambda: NOW)
        self.assertEqual(read()['sourceType'], -1)
        self.assertEqual(read()['partialAppId'], '')

    def test_writer_only_runs_allowlisted_fixed_setter_and_context(self):
        received = []

        def execute(command):
            received.append(command)
            return 'verified\n'

        writer = create_avoc_writer(execute, allowed_ids=('contrast',), clock=lambda: 1, **DEVICE)
        context = (BOOT, -1, HOME, HOME, 589824, 0)
        self.assertEqual(writer(Write('backlight', 40, 39, 'rev', context, 2))['status'], 'conflict')
        self.assertEqual(writer(Write('contrast', 50, 49, 'rev', context, 2))['status'], 'verified')
        self.assertEqual(len(received), 1)
        self.assertEqual(received[0].count('SetContrast yi 49 0'), 1)
        self.assertEqual(received[0].count('GetHdrStatus'), 2)
        self.assertIn('yi 50 0', received[0])
        self.assertIn('yi 49 0', received[0])
        self.assertNotIn('SetContrast yi 50 0', received[0])
        self.assertEqual(writer(Write('contrast', 50, 49, 'rev', (BOOT, -1, 'bad app', '', 1, 0), 2))['status'], 'failed')

    def test_timeout_is_unknown_without_retry(self):
        calls = []

        def execute(command):
            calls.append(command)
            raise RuntimeError('timeout')

        settings = TvSettings(self.provider, read_context=self.context, write_provider=create_avoc_writer(execute, **DEVICE),
                              read_value=lambda _: 40, wall_ms=lambda: NOW, writable_ids=('backlight',), **DEVICE)
        row = settings.read('picture')['items'][0]
        self.assertEqual(settings.set('backlight', 39, row['revision'])['status'], 'outcome_unknown')
        self.assertEqual(len(calls), 1)

    def test_exact_value_reader(self):
        reader = create_avoc_value_reader(lambda cmd: 'yi 50 0' if 'GetContrast' in cmd else 'ii 40 0')
        self.assertEqual(reader('contrast'), 50)
        self.assertEqual(reader('backlight'), 40)
        self.assertIsNone(reader('audioOutput'))

    def test_writable_reads_use_fresh_native_value_instead_of_legacy_cache(self):
        actual = 39
        settings = TvSettings(self.provider, read_context=self.context, write_provider=lambda _: {},
                              read_value=lambda _: actual, wall_ms=lambda: NOW, writable_ids=('backlight',), **DEVICE)
        row = settings.read('picture')['items'][0]
        self.assertTrue(row['canWrite'])
        self.assertEqual(row['value'], 39)
        self.assertEqual(row['sampleAt'], NOW)
        actual = None
        unavailable = settings.read('picture')['items'][0]
        self.assertIsNone(unavailable['value'])
        self.assertFalse(unavailable['canWrite'])

    def test_unknown_or_other_device_keeps_reads_but_cannot_unlock_writes(self):
        calls = []
        for info in [None, {'model': 'Another-TV', 'firmware': 'Other', 'verified': True},
                     dict(DEVICE['device_info'], verified=False)]:
            settings = TvSettings(self.provider, read_context=self.context, write_provider=calls.append,
                                  read_value=lambda _: 40, wall_ms=lambda: NOW, writable_ids=('backlight',),
                                  device_profile='q75a-2310', device_info=info)
            read = settings.read('picture')
            self.assertEqual(read['model'], info['model'] if info else None)
            self.assertEqual(read['items'][0]['value'], 40)
            self.assertFalse(read['items'][0]['canWrite'])
            self.assertEqual(settings.set('backlight', 39, read['items'][0]['revision'])['code'], 'DEVICE_PROFILE_REQUIRED')
        self.assertEqual(calls, [])

    def test_direct_writer_and_profile_drift_are_checked_before_commands(self):
        calls = []
        job = Write('backlight', 40, 39, 'rev', (BOOT, -1, HOME, HOME, 589824, 0), 2)
        self.assertEqual(create_avoc_writer(calls.append, clock=lambda: 1)(job)['code'], 'DEVICE_PROFILE_REQUIRED')
        info = dict(DEVICE['device_info'])
        writer = create_avoc_writer(calls.append, clock=lambda: 1,
                                    device_profile='q75a-2310', device_info=lambda: info)
        info['firmware'] = 'Changed-firmware'
        self.assertEqual(writer(job)['code'], 'DEVICE_PROFILE_REQUIRED')
        self.assertEqual(calls, [])


if __name__ == '__main__':
    unittest.main()
