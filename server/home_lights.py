"""TV-only authenticated, encrypted lamp observations and explicit on/off commands."""
import asyncio
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from urllib.parse import urlsplit

from aiohttp import web
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .dirigera import Dirigera, DirigeraError
from .store import identity, now_ms


def unique_object(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError('Duplicate field')
    return value


class HomeLights:
    def __init__(self, api, source=None):
        self.api = api
        self.source = source
        self.nonces = {}
        self.write_lock = asyncio.Lock()
        key = api.config.home_tv_read_key.encode('ascii')
        self.request_key, self.response_key, self.command_key = [HKDF(algorithm=hashes.SHA256(), length=32, salt=b'',
            info=('Corevo Home lamp '+kind+' v1').encode('ascii')).derive(key) for kind in ('request', 'response', 'command')]
        self.principal = 'home-tv:' + hashlib.sha256(self.request_key).hexdigest()

    def bound_tv(self, request):
        config = self.api.config
        return bool(config.home_tv_read_key and request.headers.get('Origin') in {None, 'null'}
                    and request.remote == urlsplit(config.vetro_url).hostname)

    def browser_request(self, request):
        return (self.bound_tv(request) and request.host == urlsplit(self.api.config.origin).netloc
                and request.path == '/api/v1/home/lights' and request.method in {'GET', 'POST', 'OPTIONS'}
                and request.headers.get('Origin') == 'null')

    def authorize(self, request, raw=None):
        headers = request.headers.getall('X-Corevo-Home-Request', [])
        method = 'GET' if raw is None else 'POST'
        if (not self.bound_tv(request) or request.method != method or request.path != '/api/v1/home/lights'
                or request.query_string or len(headers) != 1):
            return None
        proof = headers[0]
        match = re.fullmatch(r'([1-9][0-9]{9})\.([a-f0-9]{32})\.([a-f0-9]{64})', proof)
        if match is None:
            return None
        stamp, nonce, signature = match.groups()
        at = int(time.time())
        if abs(at-int(stamp)) > 90:
            return None
        canonical = f'{method}\n/api/v1/home/lights\n{stamp}\n{nonce}'.encode('ascii')
        if raw is not None:
            canonical += b'\n' + hashlib.sha256(raw).hexdigest().encode('ascii')
        expected = hmac.new(self.request_key, canonical, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        # Future-dated proofs remain replay-protected until their entire clock window closes.
        self.nonces = {value: expiry for value, expiry in self.nonces.items() if expiry >= at}
        if nonce in self.nonces or len(self.nonces) >= 512:
            return None
        self.nonces[nonce] = int(stamp)+90
        return proof

    def source_ready(self):
        if self.source is None:
            try:
                if self.api.config.dirigera_file:
                    self.source = Dirigera.from_file(self.api.config.dirigera_file)
            except (OSError, ValueError):
                pass
        return self.source is not None

    def encrypted(self, value, proof):
        nonce = secrets.token_bytes(12)
        ciphertext = AESGCM(self.response_key).encrypt(nonce, json.dumps(value, ensure_ascii=False).encode('utf-8'), proof.encode('ascii'))
        encode = lambda data: base64.urlsafe_b64encode(data).decode('ascii').rstrip('=')
        return web.json_response({'v': 1, 'nonce': encode(nonce), 'ciphertext': encode(ciphertext)})

    @staticmethod
    def observation(value):
        return {'schemaVersion': 1, **value, 'hub': {'connected': True, 'model': 'DIRIGERA'}}

    async def read(self, request):
        proof = self.authorize(request)
        if proof is None:
            return web.json_response({'error': {'code': 'tv-read-denied', 'message': 'TV:ns lampanslutning kunde inte verifieras.'}}, status=401)
        self.api.throttle('home-lights:'+str(request.remote), 120, 60)
        if not self.source_ready():
            return web.json_response({'error': {'code': 'hub-not-configured', 'message': 'IKEA-hubben är inte ansluten.'}}, status=503)
        try:
            return self.encrypted(self.observation(await self.source.get_devices()), proof)
        except DirigeraError:
            return web.json_response({'error': {'code': 'hub-unavailable', 'message': 'IKEA-hubben svarar inte med en aktuell lampinventering.'}}, status=503)

    def command(self, raw, proof):
        def decode(text):
            if not isinstance(text, str) or not re.fullmatch(r'[A-Za-z0-9_-]+', text):
                raise ValueError('Invalid envelope')
            value = base64.b64decode(text + '=' * (-len(text) % 4), altchars=b'-_', validate=True)
            if base64.urlsafe_b64encode(value).decode('ascii').rstrip('=') != text:
                raise ValueError('Invalid envelope')
            return value
        envelope = json.loads(raw.decode('utf-8'), object_pairs_hook=unique_object)
        if not isinstance(envelope, dict) or set(envelope) != {'v', 'nonce', 'ciphertext'} or type(envelope['v']) is not int or envelope['v'] != 1:
            raise ValueError('Invalid envelope')
        nonce, ciphertext = decode(envelope['nonce']), decode(envelope['ciphertext'])
        if len(nonce) != 12 or len(ciphertext) < 16:
            raise ValueError('Invalid envelope')
        stamp, request_nonce, _ = proof.split('.')
        aad = f'POST\n/api/v1/home/lights\n{stamp}\n{request_nonce}'.encode('ascii')
        plaintext = AESGCM(self.command_key).decrypt(nonce, ciphertext, aad)
        value = json.loads(plaintext.decode('utf-8'), object_pairs_hook=unique_object)
        if (not isinstance(value, dict) or set(value) != {'id', 'on', 'requestId'}
                or not isinstance(value['id'], str) or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,160}', value['id'])
                or value['id'] in {'.', '..'} or type(value['on']) is not bool or not isinstance(value['requestId'], str)
                or not re.fullmatch(r'[A-Za-z0-9_-]{8,96}', value['requestId'])):
            raise ValueError('Invalid command')
        return value

    async def write(self, request):
        proof = receipt = operation_id = None
        try:
            async with asyncio.timeout(7):
                if request.content_type != 'application/json':
                    return web.json_response({'error': {'code': 'invalid-command'}}, status=415)
                raw = bytearray()
                async for chunk in request.content.iter_chunked(1024):
                    raw.extend(chunk)
                    if len(raw) > 4096:
                        return web.json_response({'error': {'code': 'command-too-large'}}, status=413)
                proof = self.authorize(request, raw)
                if proof is None:
                    return web.json_response({'error': {'code': 'tv-command-denied'}}, status=401)
                try:
                    payload = self.command(raw, proof)
                except (ValueError, InvalidTag, RecursionError):
                    return web.json_response({'error': {'code': 'invalid-command'}}, status=400)
                receipt = {**payload, 'status': 'rejected'}
                store = self.api.store
                body_hash = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
                existing = store.one('SELECT body_hash FROM operations WHERE user_id=? AND request_key=?', (self.principal, payload['requestId']))
                if existing:
                    receipt['reason'] = 'duplicate-command' if existing['body_hash'] == body_hash else 'command-conflict'
                    return self.encrypted({'command': receipt}, proof)
                if self.write_lock.locked():
                    receipt['reason'] = 'lamp-busy'
                    return self.encrypted({'command': receipt}, proof)
                self.api.throttle('home-lamp-command:'+str(request.remote), 30, 60)
                async with self.write_lock:
                    store.db.execute("DELETE FROM operations WHERE user_id=? AND created_at<? AND status NOT IN ('pending','outcome_unknown')", (self.principal, now_ms()-7*86400000))
                    if store.one('SELECT count(*) AS n FROM operations')['n'] >= 20000:
                        receipt['reason'] = 'operation-history-full'
                        return self.encrypted({'command': receipt}, proof)
                    operation_id = identity()
                    store.db.execute('INSERT INTO operations VALUES(?,?,?,?,?,?,?)', (operation_id, self.principal, payload['requestId'], body_hash, 'pending', json.dumps({**receipt, 'status': 'pending'}), now_ms()))
                    value = None
                    if not self.source_ready():
                        receipt['reason'] = 'hub-not-configured'
                    else:
                        try:
                            value = await self.source.set_light(payload['id'], payload['on'])
                            target = next((item for item in value['devices'] if item['id'] == payload['id']), None)
                            receipt['status'] = 'confirmed' if target and target['status'] == 'online' and target['on'] is payload['on'] else 'outcome_unknown'
                            if receipt['status'] != 'confirmed':
                                receipt['reason'] = 'light-result-not-confirmed'
                        except DirigeraError as error:
                            receipt.update(status='outcome_unknown' if error.ambiguous else 'rejected', reason=error.code)
                        except Exception:
                            receipt.update(status='outcome_unknown', reason='light-result-not-observed')
                    store.finish_operation(operation_id, receipt)
                    return self.encrypted({**(self.observation(value) if value is not None else {}), 'command': receipt}, proof)
        except TimeoutError:
            if receipt is not None:
                receipt.update(status='outcome_unknown' if operation_id else 'rejected', reason='lamp-timeout')
                if operation_id:
                    self.api.store.finish_operation(operation_id, receipt)
                return self.encrypted({'command': receipt}, proof)
            return web.json_response({'error': {'code': 'lamp-timeout'}}, status=503)
        except asyncio.CancelledError:
            if operation_id:
                self.api.store.finish_operation(operation_id, {**receipt, 'status': 'outcome_unknown', 'reason': 'request-cancelled'})
            raise

    async def close(self):
        if self.source is not None:
            await self.source.close()
