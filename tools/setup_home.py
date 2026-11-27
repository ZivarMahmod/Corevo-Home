"""Create private per-installation Home settings. Never asks for credentials."""
import argparse
import ipaddress
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import parse_qsl, urlsplit

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {'runtime', 'tvIp', 'place', 'areaMode', 'transit', 'timeZone', 'communityOrigin', 'publicBoardUrl'}
NEUTRAL = {'runtime': 'vetro-monitor', 'tvIp': '', 'place': None, 'areaMode': 'off', 'transit': None}


def finite(value, lower, upper):
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value) and lower <= value <= upper


def label(value, size):
    return isinstance(value, str) and 1 <= len(value) <= size and not any(ord(char) < 32 for char in value)


def integer(value, lower, upper):
    return not isinstance(value, bool) and isinstance(value, int) and lower <= value <= upper


def gps_config(value):
    fields = {'bounds', 'groupLineId', 'line', 'anchors', 'width', 'height'}
    if not isinstance(value, dict) or set(value) != fields:
        raise ValueError('GPS needs bounds, groupLineId, line, anchors, width and height')
    bounds = value['bounds']
    if not isinstance(bounds, list) or len(bounds) != 4 or not all(finite(n, -180, 180) for n in bounds):
        raise ValueError('Invalid GPS bounds')
    south, west, north, east = bounds
    if not -90 <= south < north <= 90 or not -180 <= west < east <= 180:
        raise ValueError('GPS bounds must be south, west, north, east without crossing the date line')
    if not integer(value['groupLineId'], 1, 2147483647):
        raise ValueError('Invalid GPS operator group ID')
    if not isinstance(value['line'], str) or not re.fullmatch(r'[A-Za-z0-9 -]{1,16}', value['line']):
        raise ValueError('Invalid GPS presentation line')
    width, height = value['width'], value['height']
    if not finite(width, 32, 8192) or not finite(height, 32, 8192):
        raise ValueError('Invalid GPS map dimensions')
    anchors = value['anchors']
    if not isinstance(anchors, list) or len(anchors) != 3:
        raise ValueError('GPS needs exactly three map anchors')
    for point in anchors:
        if not isinstance(point, dict) or set(point) != {'latitude', 'longitude', 'x', 'y'} or not (
            finite(point['latitude'], south, north) and finite(point['longitude'], west, east)
            and finite(point['x'], 0, width) and finite(point['y'], 0, height)
        ):
            raise ValueError('Invalid GPS map anchor')
    a, b, c = anchors
    geo_det = (b['latitude']-a['latitude'])*(c['longitude']-a['longitude']) - (b['longitude']-a['longitude'])*(c['latitude']-a['latitude'])
    map_det = (b['x']-a['x'])*(c['y']-a['y']) - (b['y']-a['y'])*(c['x']-a['x'])
    if abs(geo_det) < 1e-12 or abs(map_det) < 1e-6:
        raise ValueError('GPS map anchors must not be collinear')
    return json.loads(json.dumps(value, allow_nan=False))


def transit_config(value, area_mode):
    if value is None:
        return None
    if not isinstance(value, dict) or set(value) - {'provider', 'stops', 'gps'} or value.get('provider') != 'ostgotatrafiken':
        raise ValueError('Select a supported transport provider explicitly')
    stops = value.get('stops')
    if not isinstance(stops, list) or not 1 <= len(stops) <= 12:
        raise ValueError('Select between 1 and 12 own transport stops')
    ids, result = set(), []
    for stop in stops:
        if not isinstance(stop, dict) or set(stop) != {'id', 'name', 'areaId'}:
            raise ValueError('Stop needs id, name and areaId')
        identifier, area = stop['id'], stop['areaId']
        if not isinstance(identifier, str) or not re.fullmatch(r'stop-[a-z0-9-]{1,48}', identifier) or identifier in ids:
            raise ValueError('Stop IDs must be unique stop- identifiers')
        if not label(stop['name'], 80) or not integer(area, 1, 2147483647):
            raise ValueError('Invalid stop name or provider area ID')
        ids.add(identifier)
        result.append(dict(stop))
    gps = value.get('gps')
    if gps is not None and area_mode != 'custom':
        raise ValueError('Live GPS requires your own custom map; it cannot be drawn on a fictional mock')
    return {'provider': 'ostgotatrafiken', 'stops': result, 'gps': gps_config(gps) if gps is not None else None}


def validate(raw):
    if not isinstance(raw, dict) or set(raw) - ALLOWED:
        raise ValueError('Unknown configuration field; credentials are not supported')
    result = {key: raw.get(key, default) for key, default in NEUTRAL.items()}
    if not isinstance(result['runtime'], str) or result['runtime'] not in {'vetro-monitor', 'corevo-r4'}:
        raise ValueError('Unsupported Vetro runtime')
    if not isinstance(result['tvIp'], str):
        raise ValueError('TV address must be a private LAN IPv4 address or empty')
    if result['tvIp']:
        ip = ipaddress.ip_address(result['tvIp'])
        if ip.version != 4 or not any(ip in ipaddress.ip_network(network) for network in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
            raise ValueError('TV address must be a private LAN IPv4 address')
        result['tvIp'] = str(ip)
    if not isinstance(result['areaMode'], str) or result['areaMode'] not in {'mock', 'off', 'custom'}:
        raise ValueError('Area mode must be mock, off or custom')
    place = result['place']
    if place is not None:
        if not isinstance(place, dict) or set(place) != {'city', 'lat', 'lon'} or not label(place['city'], 80):
            raise ValueError('Place requires a city label, lat and lon')
        if not finite(place['lat'], -90, 90) or not finite(place['lon'], -180, 180):
            raise ValueError('Invalid location')
        result['place'] = dict(place)
    result['transit'] = transit_config(result['transit'], result['areaMode'])
    if 'timeZone' in raw:
        zone = raw['timeZone']
        if not isinstance(zone, str) or len(zone) > 80 or not re.fullmatch(r'(?:UTC|[A-Za-z_+-]+(?:/[A-Za-z0-9_+.-]+){1,3})', zone) or '..' in zone:
            raise ValueError('Invalid IANA time zone name')
        result['timeZone'] = zone
    for key in ['communityOrigin', 'publicBoardUrl']:
        if key not in raw:
            continue
        value = raw[key]
        if not isinstance(value, str) or any(ord(char) <= 32 for char in value):
            raise ValueError('Invalid server URL')
        parsed = urlsplit(value)
        try:
            parsed.port
        except ValueError:
            raise ValueError('Invalid server URL port') from None
        if parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
            raise ValueError('Invalid server URL; credentials are not supported')
        if any(re.search(r'token|key|pass|secret|auth|credential|session', name, re.I) for name, _ in parse_qsl(parsed.query)):
            raise ValueError('Credentials cannot be included in a server URL')
        if key == 'communityOrigin' and (parsed.path not in {'', '/'} or parsed.query):
            raise ValueError('Community origin must not include a path or query')
        result[key] = value.rstrip('/') if key == 'communityOrigin' else value
    return result


def private_write(destination, text, force=False):
    destination = Path(destination)
    if destination.is_symlink():
        raise ValueError('Configuration must not be a symlink')
    flags = os.O_WRONLY | os.O_CREAT | (os.O_TRUNC if force else os.O_EXCL)
    fd = os.open(destination, flags, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as stream:
        stream.write(text)


def write(destination, config, force=False):
    payload = validate(config)
    private_write(destination, 'window.GARAGE_CONFIG = ' + json.dumps(payload, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + ';\n', force)


def wizard(input_fn=None):
    ask = input_fn or input
    config = dict(NEUTRAL)
    print('Corevo Home - din egen installation / your own installation')
    print('Inga konton, lösenord eller nycklar efterfrågas. Tomt svar väljer standard.')

    def choice(prompt, allowed, default):
        while True:
            answer = ask(prompt).strip() or default
            if answer in allowed:
                return answer
            print('Välj ett av alternativen / choose a listed option.')

    def field(prompt, check):
        while True:
            answer = ask(prompt).strip()
            try:
                return check(answer)
            except (ValueError, TypeError):
                print('Ogiltigt värde. Försök igen / invalid value, try again.')

    def number(answer, lower, upper, whole=False):
        value = float(answer)
        if not finite(value, lower, upper) or whole and not value.is_integer():
            raise ValueError('Out of range')
        return int(value) if whole else value

    def tv_address(answer):
        if not answer:
            raise ValueError('A TV address is required')
        return validate({'tvIp': answer})['tvIp']

    print('\n1/5 Start: förhandsvisning eller din TV')
    target = choice('1=lokal preview, 2=TV [1]: ', {'1', '2'}, '1')
    if target == '2':
        config['tvIp'] = field('TV:ns egen lokala IPv4-adress: ', tv_address)

    print('\n2/5 Valfri plats för väder och solfärger')
    city = ask('Ortsnamn (tomt=ingen plats): ').strip()
    if city:
        if not label(city, 80):
            raise ValueError('Invalid city label')
        config['place'] = {'city': city, 'lat': field('Din latitud [-90..90]: ', lambda text: number(text, -90, 90)),
                           'lon': field('Din longitud [-180..180]: ', lambda text: number(text, -180, 180))}
    zone = ask('Valfri IANA-tidszon, t.ex. Europe/Stockholm (tomt=systemets): ').strip()
    if zone:
        config['timeZone'] = validate({'timeZone': zone})['timeZone']

    print('\n3/5 Kvarteret: fiktivt exempel, av eller din egen karta')
    mode = choice('1=fiktiv mock, 2=av, 3=egen kartfil [2]: ', {'1', '2', '3'}, '2')
    config['areaMode'] = {'1': 'mock', '2': 'off', '3': 'custom'}[mode]
    map_path = None
    if mode == '3':
        path_text = ask('Sökväg till din lokala kart-JSON (se map-source/README.md): ').strip()
        if not path_text:
            raise ValueError('Select your own map JSON')
        map_path = Path(path_text).expanduser()
        if not map_path.is_absolute():
            map_path = ROOT / map_path
        if not map_path.is_file() or map_path.is_symlink():
            raise ValueError('Own map JSON must be an existing regular file')

    print('\n4/5 Valfri kollektivtrafik - ingen källa kontaktas utan ditt val')
    if choice('1=av, 2=egna hållplatser hos Östgötatrafiken [1]: ', {'1', '2'}, '1') == '2':
        count = field('Antal hållplatser [1..12]: ', lambda text: number(text, 1, 12, whole=True))
        stops = []
        for index in range(count):
            identifier = ask('Kart-ID för hållplats %d [stop-%d]: ' % (index+1, index+1)).strip() or 'stop-%d' % (index+1)
            name = ask('Hållplatsens visningsnamn: ').strip()
            area = field('Operatörens stopAreaId (positivt heltal): ', lambda text: number(text, 1, 2147483647, whole=True))
            stops.append({'id': identifier, 'name': name, 'areaId': area})
        config['transit'] = {'provider': 'ostgotatrafiken', 'stops': stops, 'gps': None}
        if mode == '3':
            gps_path = ask('Valfri lokal GPS-konfigurations-JSON för egen karta (tomt=av): ').strip()
            if gps_path:
                source = Path(gps_path).expanduser()
                if not source.is_absolute():
                    source = ROOT / source
                if source.is_symlink() or not source.is_file() or source.stat().st_size > 65536:
                    raise ValueError('GPS configuration must be a small local JSON file')
                config['transit']['gps'] = json.loads(source.read_text(encoding='utf-8'))

    print('\n5/5 Valfria egna tjänster - tomt hoppar över')
    origin = ask('Din egen companion/community-adress (tomt=ingen): ').strip()
    board = ask('Din egen offentliga anslagstavlas URL (tomt=ingen): ').strip()
    if origin:
        config['communityOrigin'] = origin
    if board:
        config['publicBoardUrl'] = board
    return validate(config), map_path


def save_wizard(config, map_path=None, force=False):
    payload = validate(config)
    local = ROOT / 'config/home.local.json'
    generated = ROOT / 'Corevo-Home-R2/source/home/launcher/garage-config.js'
    for target in (local, generated):
        if target.is_symlink() or target.exists() and not force:
            raise ValueError('Local configuration already exists; use --force only to replace your own settings')
    if map_path is not None:
        subprocess.run([sys.executable, str(ROOT / 'tools/regenerate_map.py'), '--config', str(map_path)], check=True)
    private_write(local, json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + '\n', force)
    write(generated, payload, force)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, default=ROOT / 'config/home.example.json')
    parser.add_argument('--wizard', action='store_true', help='Guided setup; saves ignored own settings and generated Home config')
    parser.add_argument('--force', action='store_true', help='Replace your existing ignored per-device configuration')
    args = parser.parse_args(argv)
    try:
        if args.wizard:
            config, map_path = wizard()
            save_wizard(config, map_path, args.force)
        else:
            if args.config.is_symlink() or args.config.stat().st_size > 65536:
                raise ValueError('Configuration must be a small local JSON file')
            write(ROOT / 'Corevo-Home-R2/source/home/launcher/garage-config.js', json.loads(args.config.read_text(encoding='utf-8')), args.force)
    except (ValueError, OSError, subprocess.CalledProcessError, EOFError) as error:
        parser.exit(2, ('Setup was interrupted' if isinstance(error, EOFError) else str(error)) + '\n')
    print('Created private local Home configuration. It is ignored by Git; no credentials are included.')
    print('Preview: python tools/preview.py | TV build: npm run build | Optional parts: docs/INSTALL.md')


if __name__ == '__main__':
    main()
