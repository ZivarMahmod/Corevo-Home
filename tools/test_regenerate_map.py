import copy
import tempfile
import unittest
from pathlib import Path

from tools import regenerate_map as maps


class MapImport(unittest.TestCase):
    def setUp(self):
        self.mock = maps.load(maps.ROOT / 'map-source/model-base.json', 'mock')

    def custom(self):
        data = copy.deepcopy(self.mock)
        data['mode'] = 'custom'
        data['home']['source'] = 'local-custom'
        return data

    def test_mock_has_only_fictional_geometry_and_no_registration(self):
        self.assertEqual(self.mock['id'], 'example-village')
        self.assertEqual(self.mock['bounds']['unit'], 'model-units')
        self.assertTrue(all(b['source'] == {'kind': 'fictional'} for b in self.mock['buildings']))
        for stop in self.mock['stops']:
            self.assertNotIn('latitude', stop)
            self.assertNotIn('longitude', stop)

    def test_rebuild_matches_the_tracked_generated_model(self):
        output = maps.ROOT / 'Corevo-Home-R2/source/home/launcher/naromrade-data.js'
        self.assertEqual(maps.render(self.mock).encode('utf-8'), output.read_bytes())

    def test_custom_focus_does_not_require_a_residence(self):
        data = self.custom()
        data['home']['label'] = 'Town square'
        self.assertEqual(maps.validate(data, 'custom')['home']['buildingId'], None)

    def test_nonfinite_boolean_and_outside_geometry_are_rejected(self):
        for value in [float('nan'), float('inf'), True, -1, 10001]:
            data = self.custom()
            data['buildings'][0]['polygon'][0][0] = value
            with self.subTest(value=value), self.assertRaises(ValueError):
                maps.validate(data, 'custom')

    def test_wrong_mode_and_unknown_fields_are_rejected(self):
        with self.assertRaises(ValueError):
            maps.validate(self.mock, 'custom')
        data = self.custom()
        data['execute'] = 'example'
        with self.assertRaises(ValueError):
            maps.validate(data, 'custom')

    def test_missing_polygons_and_duplicate_ids_are_rejected(self):
        for mutate in [lambda d: d['buildings'][0].pop('polygon'),
                       lambda d: d['stops'][0].pop('id'),
                       lambda d: d['buildings'].append(copy.deepcopy(d['buildings'][0]))]:
            data = self.custom()
            mutate(data)
            with self.assertRaises(ValueError):
                maps.validate(data, 'custom')

    def test_collection_and_point_limits_are_enforced(self):
        data = self.custom()
        data['buildings'] *= 40
        with self.assertRaises(ValueError):
            maps.validate(data, 'custom')
        data = self.custom()
        data['route']['path'] = [[0, 0]] * 129
        with self.assertRaises(ValueError):
            maps.validate(data, 'custom')

    def test_duplicate_json_keys_and_large_input_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'input.json'
            file.write_text('{"version":1,"version":1}', encoding='utf-8')
            with self.assertRaises(ValueError):
                maps.load(file, 'custom')
            file.write_bytes(b' ' * (maps.MAX_BYTES + 1))
            with self.assertRaises(ValueError):
                maps.load(file, 'custom')

    def test_executable_keys_and_credential_links_are_rejected(self):
        data = self.custom()
        data['provenance'] = {'__proto__': {'example': 'value'}}
        with self.assertRaises(ValueError):
            maps.validate(data, 'custom')
        data = self.custom()
        data['attribution']['href'] = 'https://' + 'example' + ':' + 'placeholder' + '@example.invalid/map'
        with self.assertRaises(ValueError):
            maps.validate(data, 'custom')


if __name__ == '__main__':
    unittest.main()
