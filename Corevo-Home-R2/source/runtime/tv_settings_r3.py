"""Typed settings facade. Model-specific writes require a verified server profile."""

from dataclasses import dataclass
from hashlib import sha256
from json import dumps
from math import isfinite
from re import fullmatch
from shlex import quote
from time import monotonic, time


# Reference capability profile, never the identity of an unprobed TV.
PROFILE = {'id': 'q75a-2310', 'model': 'QE55Q75AATXXC', 'firmware': 'T-NKM2DEUC-2310.0'}
MAX_AGE_MS = 5000
CONTEXT_MAX_AGE_MS = 1000
TUNABLE = {
    'backlight': ('GetBacklight', 'ii', 'SetBacklight', 'ii', 50),
    'contrast': ('GetContrast', 'yi', 'SetContrast', 'yi', 50),
    'sharpness': ('GetSharpness', 'yi', 'SetSharpness', 'yi', 20),
    'color': ('GetColorStrength', 'yi', 'SetColorStrength', 'yi', 50),
}

# Bounds are for the exact current AVOC adapter. An introspected setter is
# distinct from permission to use it through a context-bound R3 writer.
PICTURE = {
    'backlight': ('Panelbelysning', 0, 50, 'SetBacklight:ii', True),
    'contrast': ('Kontrast', 0, 50, 'SetContrast:yi', False),
    'sharpness': ('Skärpa', 0, 20, 'SetSharpness:yi', False),
    'color': ('Färg', 0, 50, 'SetColorStrength:yi', False),
    'pictureMode': ('Bildläge', None, None, 'SetPictureMode:ii', False),
    'colorTone': ('Färgton', None, None, 'SetColorToneMode:ii', False),
    'brightness': ('Intern ljusstyrka', None, None, None, False),
    'colorSpace': ('Färgrymd', None, None, None, False),
    'localDimming': ('Lokal dimning', 1, 2, 'SetSmartLed:ii', False),
    'gameMode': ('Spelläge', None, None, None, False),
    'hdr': ('HDR-status', None, None, None, False),
    'motionLighting': ('Rörelsebelysning', None, None, None, False),
    'ecoSensor': ('Ljussensor', None, None, None, False),
    'ecoSensorState': ('Ljussensorstatus', None, None, None, False),
    'minimumBacklight': ('Minsta panelbelysning', None, None, None, False),
    'filmmakerAuto': ('Automatiskt Filmmaker-läge', 0, 1, 'SetFilmmakerAutoMode:i', False),
    'motionPlus': ('Motion Plus', None, None, None, False),
    'blurReduction': ('Reducera oskärpa', 0, 10, 'SetBlurReduction:iy', False),
    'judderReduction': ('Reducera ryckighet', 0, 10, 'SetJuddlerReduction:iy', False),
    'ledClearMotion': ('LED Clear Motion', 0, 2, 'SetLedClearMotion:ii', False),
    'hdmiBlackLevel': ('HDMI-svartnivå', 0, 2, 'SetHdmiBlackLevel:ii', False),
    'cleanView': ('Digital Clean View', None, None, None, False),
    'dynamicContrast': ('Kontrastförbättring', None, None, None, False),
    'filmMode': ('Filmläge', None, None, None, False),
}
AUDIO = {
    'soundMode': ('Ljudläge', None, None, 'SetSoundMode:uu', False),
    'autoVolume': ('Automatisk volym', None, None, None, False),
    'balance': ('Balans', None, None, 'SetBalance:uu', False),
    'digitalAudioFormat': ('Digitalt ljudformat', None, None, None, False),
    'earc': ('eARC', None, None, 'SetEarcEnable:i', False),
}
OTHER = {
    'volume': ('Volym', 'sound', 'tv.audio', 0, 100),
    'mute': ('Ljud av', 'sound', 'tv.audio', None, None),
    'audioOutput': ('Ljudutgång', 'sound', None, None, None),
    'networkStatus': ('Nätverksstatus', 'connections', 'ConnMan', None, None),
    'wifiScan': ('Sök Wi-Fi', 'connections', None, None, None),
    'wifiConnect': ('Anslut Wi-Fi', 'connections', None, None, None),
    'networkIP': ('IP och DNS', 'connections', None, None, None),
    'bluetoothDevices': ('Bluetooth-enheter', 'connections', None, None, None),
    'bluetoothScan': ('Sök Bluetooth', 'connections', None, None, None),
    'bluetoothPair': ('Para Bluetooth', 'connections', None, None, None),
    'bluetoothConnect': ('Anslut Bluetooth', 'connections', None, None, None),
    'source': ('Aktiv källa', 'sources', 'tv.source', None, None),
    'cec': ('HDMI-CEC', 'sources', None, None, None),
    'autorunSmartHub': ('Starta Smart Hub', 'system', 'tv.autorun', None, None),
    'autorunLastApp': ('Starta senaste appen', 'system', None, None, None),
}


def numeric(value):
    return type(value) in (int, float) and isfinite(value)


def epoch_ms():
    return time() * 1000


def device_identity(provider):
    try:
        value = provider() if callable(provider) else provider
    except Exception:
        value = None
    value = value if isinstance(value, dict) else {}
    def field(name):
        text = value.get(name)
        return text if isinstance(text, str) and 0 < len(text) <= 80 and all(ord(c) >= 32 for c in text) else None
    return {name: field(name) for name in ('model', 'firmware', 'serviceVersion')} | {'verified': value.get('verified') is True}


def profile_allowed(profile, provider):
    info = device_identity(provider)
    return (profile == PROFILE['id'] and info['verified'] and info['model'] == PROFILE['model']
            and info['firmware'] == PROFILE['firmware'])


def _bounded_text(value, limit=64):
    return value[:limit] if isinstance(value, str) else None


def _network(result):
    if not isinstance(result, dict) or result.get('configurationError'):
        return None
    active = result.get('active') or {}
    if not isinstance(active, dict):
        return None
    ipv4 = active.get('ipv4') or {}
    return {'interface': _bounded_text(active.get('interface'), 20), 'connection': _bounded_text(active.get('type'), 20),
            'state': _bounded_text(active.get('state'), 20),
            'ipAddress': _bounded_text(ipv4.get('Address'), 45) if isinstance(ipv4, dict) else None,
            'gatewayPresent': bool(isinstance(ipv4, dict) and ipv4.get('Gateway')),
            'signal': active.get('signal') if numeric(active.get('signal')) else None,
            'internet': None}


@dataclass(frozen=True)
class Write:
    setting_id: str
    previous: int | bool
    value: int | bool
    revision: str
    context: tuple
    expires_at: float


class TvSettings:
    def __init__(self, read_provider, *, read_context=None, write_provider=None, writable_ids=(), read_value=None,
                 clock=monotonic, wall_ms=epoch_ms, device_profile=None, device_info=None):
        self.read_provider = read_provider
        self.read_context = read_context
        self.write_provider = write_provider
        self.read_value = read_value
        self.clock = clock
        self.wall_ms = wall_ms
        self.writable_ids = frozenset(writable_ids) if read_context and write_provider else frozenset()
        self.device_profile = device_profile
        self.device_info = device_info

    def _context(self):
        if not self.read_context:
            return None
        try:
            context = self.read_context()
        except (OSError, RuntimeError, ValueError):
            return None
        if not isinstance(context, dict) or not numeric(context.get('observedAt')):
            return None
        if not 0 <= self.wall_ms() - context['observedAt'] <= CONTEXT_MAX_AGE_MS:
            return None
        fields = tuple(context.get(key) for key in ('bootId', 'sourceType', 'fullAppId', 'partialAppId', 'pictureMode', 'hdr'))
        boot, source, full, partial, picture, hdr = fields
        if not (isinstance(boot, str) and boot and type(source) is int and isinstance(full, str) and full and
                isinstance(partial, str) and partial in ('', full) and type(picture) is int and type(hdr) is int):
            return None
        return fields

    @staticmethod
    def _revision(context, setting_id, value):
        if context is None or value is None:
            return None
        return sha256(dumps([context, setting_id, value], separators=(',', ':')).encode()).hexdigest()[:32]

    def read(self, category=None):
        try:
            source = self.read_provider(category)
        except (OSError, RuntimeError, ValueError):
            source = {}
        if not isinstance(source, dict):
            source = {}
        stamp = source.get('ts')
        now = self.wall_ms()
        if not numeric(stamp) or not 0 <= now - stamp <= MAX_AGE_MS:
            stamp = None
        raw = {row['id']: row for row in (source.get('items') or ())
               if isinstance(row, dict) and isinstance(row.get('id'), str)}
        ctx = self._context()
        values = []
        for group, items in (('picture', PICTURE), ('sound', AUDIO)):
            if category and category != group:
                continue
            for setting_id, (name, low, high, method, verified) in items.items():
                row = raw.get(setting_id, {})
                observed = numeric(row.get('value')) and not row.get('error')
                value = row['value'] if observed else None
                value_stamp = stamp
                configured = bool(row.get('probe') == 'confirmed' and row.get('writable') and ctx and
                                  stamp is not None and setting_id in self.writable_ids and profile_allowed(self.device_profile, self.device_info))
                if configured and self.read_value:
                    value_stamp = self.wall_ms()
                    try:
                        value = self.read_value(setting_id)
                    except (OSError, RuntimeError, ValueError):
                        value = None
                    observed = type(value) is int and low <= value <= high
                    if not observed:
                        value = None
                        value_stamp = None
                direct = configured and observed
                values.append(self._item(setting_id, group, name, value, value_stamp, ctx, low, high, direct,
                                         'Vetro AVOC', method, 'written-read-back' if observed and (verified or setting_id in self.writable_ids) else
                                         'device-read' if observed else 'unknown',
                                         None if direct else 'context-safe-writer-unavailable' if method else 'read-only'))
        native = source.get('native') if isinstance(source.get('native'), dict) else {}
        for setting_id, (name, group, backend, low, high) in OTHER.items():
            if category and category != group:
                continue
            value = native.get(setting_id)
            if setting_id == 'networkStatus':
                value = _network(source.get('network'))
            if not (isinstance(value, bool) or numeric(value) or isinstance(value, dict)):
                value = None
            values.append(self._item(setting_id, group, name, value, stamp, ctx, low, high, False, backend,
                                     None, 'device-read' if value is not None else 'unknown',
                                     'read-only' if backend else 'native-operation-unverified'))
        context = {'label': ('HDMI ' + str(ctx[1] - 12) if 13 <= ctx[1] <= 16 else
                             'Vanlig TV' if ctx[1] == 0 else 'Appkälla'),
                   'revision': self._revision(ctx, 'context', 0)} if ctx else None
        identity = device_identity(self.device_info)
        return {'model': identity['model'], 'firmware': identity['firmware'], 'serviceVersion': identity['serviceVersion'], 'context': context,
                'sampleAt': stamp, 'status': 'fresh' if stamp is not None else 'unknown', 'items': values}

    def _item(self, setting_id, category, name, value, stamp, ctx, low, high, write, backend, method, evidence, reason):
        return {'id': setting_id, 'category': category, 'name': name, 'value': value,
                'canRead': value is not None, 'canWrite': write, 'scan': False, 'pair': False, 'connect': False,
                'type': 'boolean' if type(value) is bool else 'integer' if numeric(value) else 'status',
                'min': low, 'max': high, 'step': 1 if low is not None else None, 'values': None,
                'backend': backend, 'nativeSetter': method, 'verification': evidence,
                'permission': 'tv.settings.write' if write else 'tv.settings.read', 'reason': reason,
                'sampleAt': stamp, 'stale': stamp is None,
                'context': {'sourceType': ctx[1], 'appId': ctx[2], 'pictureMode': ctx[4], 'hdr': ctx[5]} if ctx else None,
                'revision': self._revision(ctx, setting_id, value) if stamp is not None else None}

    def set(self, setting_id, value, expected_revision):
        if not profile_allowed(self.device_profile, self.device_info):
            return {'status': 'blocked', 'code': 'DEVICE_PROFILE_REQUIRED'}
        spec = PICTURE.get(setting_id) or AUDIO.get(setting_id)
        if not spec or setting_id not in self.writable_ids:
            return {'status': 'blocked', 'code': 'CONTEXT_SAFE_WRITER_UNAVAILABLE'}
        if type(value) is not int or spec[1] is None or not spec[1] <= value <= spec[2]:
            return {'status': 'failed', 'code': 'INVALID_VALUE'}
        ctx = self._context()
        if ctx is None:
            return {'status': 'conflict', 'code': 'SETTING_CONTEXT_CHANGED'}
        group = 'picture' if setting_id in PICTURE else 'sound'
        if self.read_value:
            try:
                before = self.read_value(setting_id)
            except (OSError, RuntimeError, ValueError):
                before = None
            revision = self._revision(ctx, setting_id, before)
        else:
            row = next(row for row in self.read(group)['items'] if row['id'] == setting_id)
            before = row['value'] if row['canWrite'] else None
            revision = row['revision']
        if type(before) is not int or revision != expected_revision:
            return {'status': 'conflict', 'code': 'SETTING_CONTEXT_CHANGED'}
        if value == before:
            return {'status': 'verified', 'changed': False, 'value': before}
        if not profile_allowed(self.device_profile, self.device_info):
            return {'status': 'blocked', 'code': 'DEVICE_PROFILE_REQUIRED'}
        write = Write(setting_id, before, value, revision, ctx, self.clock() + 2)
        try:
            return self.write_provider(write)
        except (OSError, RuntimeError, ValueError):
            return {'status': 'outcome_unknown', 'code': 'TV_RESULT_NOT_OBSERVED'}


AVOC = 'busctl --system call org.tizen.tv.avoc /org/tizen/tv/avoc org.tizen.tv.avoc.AvOutputControl '
_CONTEXT_KEYS = ('memory/system/source_type', 'memory/appfw/current_fullscreen_appid', 'memory/appfw/current_partial_appid')
_CONTEXT_FIELDS = ('sourceType', 'fullAppId', 'partialAppId')


def _output(result):
    if isinstance(result, str):
        return result
    if isinstance(result, dict) and result.get('ok') and not result.get('timed_out'):
        return str(result.get('output', ''))
    raise RuntimeError('TV command result unavailable')


def create_context_reader(execute, wall_ms=epoch_ms):
    command = ('cat /proc/sys/kernel/random/boot_id; ' + '; '.join('vconftool get ' + key for key in _CONTEXT_KEYS) +
               '; ' + AVOC + 'GetPictureMode i 0; ' + AVOC + 'GetHdrStatus')

    def read():
        at = wall_ms()
        lines = _output(execute(command)).splitlines()
        if len(lines) != 6 or not fullmatch(r'[a-f0-9-]{36}', lines[0]):
            return None
        result = {'bootId': lines[0], 'observedAt': at}
        for key, field, line in zip(_CONTEXT_KEYS, _CONTEXT_FIELDS, lines[1:4]):
            prefix = key + ', value = '
            if not line.startswith(prefix):
                return None
            rest = line[len(prefix):]
            if field == 'sourceType' and fullmatch(r'-?\d+ \(Int32\)', rest):
                result[field] = int(rest.split()[0])
            elif field != 'sourceType' and fullmatch(r'[A-Za-z0-9_.-]* \(String\)', rest):
                result[field] = rest[:-9]
            else:
                return None
        for field, line in zip(('pictureMode', 'hdr'), lines[4:]):
            match = fullmatch(r'[iyu]{2} (-?\d+) 0', line.strip())
            if not match:
                return None
            result[field] = int(match.group(1))
        return result

    return read


def create_avoc_value_reader(execute):
    def read(setting_id):
        if setting_id not in TUNABLE:
            return None
        get, output, _, _, _ = TUNABLE[setting_id]
        result = _output(execute(AVOC + get + ' i 0')).strip()
        match = fullmatch(output + r' (\d+) 0', result)
        return int(match.group(1)) if match else None

    return read


def create_avoc_writer(execute, allowed_ids=('backlight',), clock=monotonic, *, device_profile=None, device_info=None):
    """Backend callback for fixed, bounded Q75A picture operations."""
    allowed = frozenset(allowed_ids) & TUNABLE.keys()

    def write(job):
        if not profile_allowed(device_profile, device_info):
            return {'status': 'blocked', 'code': 'DEVICE_PROFILE_REQUIRED'}
        if not isinstance(job, Write) or job.setting_id not in allowed or clock() >= job.expires_at:
            return {'status': 'conflict', 'code': 'SETTING_OPERATION_EXPIRED'}
        boot, source, full, partial, picture, hdr = job.context
        getter, get_signature, setter, set_signature, maximum = TUNABLE[job.setting_id]
        if (not fullmatch(r'[a-f0-9-]{36}', boot) or not fullmatch(r'[A-Za-z0-9_.-]{1,120}', full) or
                partial not in ('', full) or any(type(value) is not int for value in (source, picture, hdr, job.previous, job.value)) or
                not 0 <= job.previous <= maximum or not 0 <= job.value <= maximum):
            return {'status': 'failed', 'code': 'INVALID_SETTING_CONTEXT'}
        get = AVOC + getter + ' i 0'
        checked_values = (
            ('cat /proc/sys/kernel/random/boot_id', boot),
            ('vconftool get ' + _CONTEXT_KEYS[0], _CONTEXT_KEYS[0] + ', value = ' + str(source) + ' (Int32)'),
            ('vconftool get ' + _CONTEXT_KEYS[1], _CONTEXT_KEYS[1] + ', value = ' + full + ' (String)'),
            ('vconftool get ' + _CONTEXT_KEYS[2], _CONTEXT_KEYS[2] + ', value = ' + partial + ' (String)'),
            (AVOC + 'GetPictureMode i 0', 'ii ' + str(picture) + ' 0'),
            (AVOC + 'GetHdrStatus', 'ii ' + str(hdr) + ' 0'),
        )

        def check(command, expected):
            return '[ "$(' + command + ')" = ' + quote(expected) + ' ]'

        checks = ' && '.join(check(command, expected) for command, expected in checked_values)
        command = '\n'.join((
            'if ! ( ' + checks + ' && ' + check(get, get_signature + ' ' + str(job.previous) + ' 0') + ' ); then echo conflict; exit 0; fi',
            'result=$(' + AVOC + setter + ' ' + set_signature + ' ' + str(job.value) + ' 0 2>&1); rc=$?',
            'if [ "$rc" != 0 ] || [ "$result" != "i 0" ]; then echo rejected; exit 0; fi',
            'if ( ' + checks + ' && ' + check(get, get_signature + ' ' + str(job.value) + ' 0') + ' ); then echo verified; else echo outcome_unknown; fi',
        ))
        status = _output(execute(command)).strip()
        if status == 'verified':
            return {'status': status, 'changed': True, 'previous': job.previous, 'value': job.value}
        if status == 'conflict':
            return {'status': status, 'code': 'SETTING_CONTEXT_CHANGED'}
        if status == 'rejected':
            return {'status': 'failed', 'code': 'NATIVE_SETTER_REJECTED'}
        return {'status': 'outcome_unknown', 'code': 'TV_RESULT_NOT_OBSERVED'}

    return write


def create_backlight_writer(execute, clock=monotonic, *, device_profile=None, device_info=None):
    return create_avoc_writer(execute, ('backlight',), clock, device_profile=device_profile, device_info=device_info)
