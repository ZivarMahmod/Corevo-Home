import asyncio
import base64
import hashlib
import hmac
import json
import secrets
import subprocess
import tempfile
import time
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, patch
from types import SimpleNamespace
from multidict import CIMultiDict
from server.home_lights import HomeLights
from aiohttp.test_utils import TestClient, TestServer
from server.app import create_app
from server.config import Config

KEY = "a" * 48
PATH = "/api/v1/home/lights"
ORACLE = """import {hkdfSync,createDecipheriv} from 'node:crypto';
let input='';for await(const part of process.stdin)input+=part;
const data=JSON.parse(input);
const key=Buffer.from(hkdfSync('sha256',Buffer.from(data.key),Buffer.alloc(0),Buffer.from('Corevo Home lamp '+data.kind+' v1'),32));
if(!data.envelope){console.log(key.toString('hex'));}else{
 const packed=Buffer.from(data.envelope.ciphertext,'base64url');
 const cipher=createDecipheriv('aes-256-gcm',key,Buffer.from(data.envelope.nonce,'base64url'));
 cipher.setAAD(Buffer.from(data.proof));cipher.setAuthTag(packed.subarray(-16));
 console.log(Buffer.concat([cipher.update(packed.subarray(0,-16)),cipher.final()]).toString());
}"""
def oracle(**data):
    return subprocess.run(['node','--input-type=module','-e',ORACLE],input=json.dumps({'key':KEY,**data}),text=True,capture_output=True,check=True).stdout.strip()
REQUEST_KEY = bytes.fromhex(oracle(kind='request'))
def proof(at=None, nonce=None, key=REQUEST_KEY, path=PATH, method="GET", raw=None):
    at = int(time.time()) if at is None else at
    nonce = secrets.token_hex(16) if nonce is None else nonce
    canonical = f"{method}\n{path}\n{at}\n{nonce}".encode()
    if raw is not None:canonical += b"\n"+hashlib.sha256(raw).hexdigest().encode()
    return f"{at}.{nonce}.{hmac.new(key,canonical,hashlib.sha256).hexdigest()}"


def command_request(payload, *, at=None, nonce=None):
    at=int(time.time()) if at is None else at;nonce=nonce or secrets.token_hex(16)
    aad=f"POST\n{PATH}\n{at}\n{nonce}"
    script="""import {createCipheriv,hkdfSync,randomBytes} from 'node:crypto';let input='';for await(const part of process.stdin)input+=part;const value=JSON.parse(input);const key=Buffer.from(hkdfSync('sha256',Buffer.from(value.key),Buffer.alloc(0),Buffer.from('Corevo Home lamp command v1'),32)),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(value.aad));console.log(JSON.stringify({v:1,nonce:iv.toString('base64url'),ciphertext:Buffer.concat([cipher.update(JSON.stringify(value.payload)),cipher.final(),cipher.getAuthTag()]).toString('base64url')}));"""
    raw=subprocess.run(['node','--input-type=module','-e',script],input=json.dumps({'key':KEY,'aad':aad,'payload':payload}),text=True,capture_output=True,check=True).stdout.strip().encode()
    return raw,proof(at=at,nonce=nonce,method='POST',raw=raw)

class Content:
    def __init__(self,raw):self.raw=raw
    async def iter_chunked(self,size):
        for start in range(0,len(self.raw),size):yield self.raw[start:start+size]

class Lights:
    def __init__(self): self.calls=0
    async def get_devices(self):
        self.calls+=1
        return {'status':'online','source':'IKEA DIRIGERA','observedAt':'2026-11-19T21:00:00Z','devices':[{'id':'lamp-1','name':'Kök','status':'online','on':True,'brightness':42,'capabilities':[]}]}
    async def close(self): pass

class HomeLightsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.config=Config(data_dir=Path(self.temp.name),environment='stable',origin='http://127.0.0.1:18888',home_tv_read_key=KEY,bootstrap_token='b'*48)
        self.source=Lights()
        self.app=create_app(self.config,home_source=self.source)
        self.config.vetro_url='http://127.0.0.1:8099'
        self.client=TestClient(TestServer(self.app));await self.client.start_server()
    async def asyncTearDown(self):
        await self.client.close();self.temp.cleanup()
    def headers(self, value=None, **extra):
        return {'Host':'127.0.0.1:18888','X-Corevo-Home-Request':value or proof(),'Origin':'null',**extra}
    async def test_signed_tv_read_is_encrypted_and_cross_language_compatible(self):
        signed=proof();response=await self.client.get(PATH,headers=self.headers(signed))
        self.assertEqual(response.status,200)
        text=await response.text();data=json.loads(text)
        self.assertEqual(set(data),{'v','nonce','ciphertext'});self.assertEqual(data['v'],1)
        self.assertEqual(len(base64.urlsafe_b64decode(data['nonce']+'==')),12)
        for private in (KEY,'Kök','devices','lamp-1','observedAt','DIRIGERA'):
            self.assertNotIn(private,text)
        observed=json.loads(oracle(kind='response',envelope=data,proof=signed))
        self.assertEqual(observed['devices'][0]['name'],'Kök')
        self.assertEqual(response.headers.get('Access-Control-Allow-Origin'),'null')
        for changed in ({**data,'nonce':base64.urlsafe_b64encode(b'x'*12).decode().rstrip('=')},{**data,'ciphertext':data['ciphertext'][:-1]+'!'}):
            with self.assertRaises(subprocess.CalledProcessError):oracle(kind='response',envelope=changed,proof=signed)
        with self.assertRaises(subprocess.CalledProcessError):oracle(kind='response',envelope=data,proof=proof())
    async def test_raw_key_owner_and_invalid_proofs_never_return_observations(self):
        setup=await self.client.post('/api/v1/auth/setup',headers={'Host':'127.0.0.1:18888','Origin':self.config.origin},json={'bootstrapToken':'b'*48,'username':'owner','password':'fixture-pass-12345'})
        self.assertEqual(setup.status,200)
        self.assertTrue((await (await self.client.get('/api/v1/session',headers={'Host':'127.0.0.1:18888'})).json())['authenticated'])
        for signed in (KEY,'',proof(key=b'x'*32),proof(at=int(time.time())-91),proof(at=int(time.time())+91),proof(path='/api/v1/tv/state'),'0.00.ff',proof().upper(),proof()+'.extra'):
            response=await self.client.get(PATH,headers=self.headers(signed) if signed else {'Host':'127.0.0.1:18888','X-Corevo-Home-Read':KEY})
            self.assertEqual(response.status,401,signed)
            self.assertNotIn('devices',await response.text())
        self.assertEqual(self.source.calls,0)
    async def test_source_origin_and_route_boundaries(self):
        for origin in ('https://example.com',self.config.origin):
            self.assertEqual((await self.client.get(PATH,headers=self.headers(Origin=origin))).status,401)
        self.config.vetro_url='http://192.168.1.199:8099'
        self.assertEqual((await self.client.get(PATH,headers=self.headers())).status,401)
        self.config.vetro_url='http://127.0.0.1:8099'
        self.assertEqual((await self.client.get('/api/v1/tv/state',headers=self.headers())).status,401)
        self.assertEqual((await self.client.post(PATH,headers=self.headers(),json={})).status,401)
        headers=self.headers();headers.pop('Origin')
        self.assertEqual((await self.client.get(PATH,headers=headers)).status,200)
    async def test_replay_is_rejected_and_future_proof_cannot_be_reused_after_ninety_seconds(self):
        at=int(time.time());signed=proof(at=at+90)
        with patch('time.time',return_value=at):
            self.assertEqual((await self.client.get(PATH,headers=self.headers(signed))).status,200)
            self.assertEqual((await self.client.get(PATH,headers=self.headers(signed))).status,401)
        with patch('time.time',return_value=at+91):
            self.assertEqual((await self.client.get(PATH,headers=self.headers(signed))).status,401)
        self.assertEqual(self.source.calls,1)
    async def test_duplicate_proofs_are_rejected(self):
        headers=list(self.headers().items());headers.append(('X-Corevo-Home-Request',proof()))
        self.assertEqual((await self.client.get(PATH,headers=headers)).status,401)
    async def test_clock_boundaries_and_replay_cache_stay_bounded(self):
        home=HomeLights(self.app['api'],self.source);at=int(time.time())
        def request(signed):
            return SimpleNamespace(headers=CIMultiDict(self.headers(signed)),method='GET',path=PATH,query_string='',remote='127.0.0.1')
        with patch('time.time',return_value=at):
            for delta in (-90,90):self.assertIsNotNone(home.authorize(request(proof(at=at+delta))))
            for delta in (-91,91):self.assertIsNone(home.authorize(request(proof(at=at+delta))))
            for index in range(510):self.assertIsNotNone(home.authorize(request(proof(at=at,nonce=f'{index:032x}'))))
            self.assertEqual(len(home.nonces),512);self.assertIsNone(home.authorize(request(proof(at=at))))
        with patch('time.time',return_value=at+181):
            self.assertIsNotNone(home.authorize(request(proof(at=at+181))));self.assertEqual(len(home.nonces),1)
    async def test_preflight_is_limited_to_signed_tv_lamp_methods(self):
        headers={'Host':'127.0.0.1:18888','Origin':'null','Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'X-Corevo-Home-Request'}
        self.assertEqual((await self.client.options(PATH,headers=headers)).status,204)
        post={**headers,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'Content-Type, X-Corevo-Home-Request'}
        response=await self.client.options(PATH,headers=post);self.assertEqual(response.status,204)
        for rejected in ({**headers,'Access-Control-Request-Headers':'X-Corevo-Home-Read'},{**post,'Access-Control-Request-Method':'DELETE'},{**post,'Access-Control-Request-Headers':'X-Corevo-Home-Request, Authorization'}):
            self.assertEqual((await self.client.options(PATH,headers=rejected)).status,403)

class HomeLightWriteTests(HomeLightsTests):
    async def asyncSetUp(self):
        await super().asyncSetUp();self.home=HomeLights(self.app['api'],self.source)
        self.payload={'id':'lamp-1','on':False,'requestId':'11111111-2222-4333-8444-555555555555'}
        self.observation={'status':'online','source':'IKEA DIRIGERA','observedAt':'2026-11-20T00:00:00Z','devices':[{'id':'lamp-1','name':'Kök','status':'online','on':False,'brightness':42,'capabilities':['on']}]}
        self.source.set_light=AsyncMock(return_value=self.observation)
    async def post(self,payload=None,*,raw=None,signed=None,**overrides):
        if raw is None:raw,signed=command_request(self.payload if payload is None else payload)
        request=SimpleNamespace(**{'headers':CIMultiDict(self.headers(signed)),'method':'POST','path':PATH,'query_string':'','remote':'127.0.0.1','host':'127.0.0.1:18888','content_type':'application/json','content':Content(raw),**overrides})
        response=await self.home.write(request)
        data=json.loads(response.text)
        return response,json.loads(oracle(kind='response',envelope=data,proof=signed)) if response.status==200 else data
    async def test_encrypted_command_and_receipt_interoperate_without_plaintext_or_optimism(self):
        raw,signed=command_request(self.payload)
        for private in (KEY,'lamp-1','requestId','false'):self.assertNotIn(private,raw.decode())
        response,data=await self.post(raw=raw,signed=signed)
        self.assertEqual(data['command']['status'],'confirmed');self.assertFalse(data['devices'][0]['on'])
        self.source.set_light.assert_awaited_once_with('lamp-1',False)
        for private in (KEY,'lamp-1','Kök','devices'):self.assertNotIn(private,response.text)
    async def test_http_post_uses_encrypted_tv_auth_without_exempting_other_mutations(self):
        raw,signed=command_request(self.payload)
        response=await self.client.post(PATH,headers=self.headers(signed,**{'Content-Type':'application/json'}),data=raw)
        self.assertEqual(response.status,200);self.assertEqual(response.headers.get('Access-Control-Allow-Origin'),'null')
        data=json.loads(oracle(kind='response',envelope=await response.json(),proof=signed));self.assertEqual(data['command']['status'],'confirmed');self.source.set_light.assert_awaited_once()
        response=await self.client.post('/api/v1/tv/command',headers=self.headers(signed,**{'Content-Type':'application/json'}),json={});self.assertEqual(response.status,403)
    async def test_malformed_tampered_clock_and_method_proofs_do_not_reach_hub(self):
        raw,signed=command_request(self.payload)
        for body,signature in ((raw+b' ',signed),(raw,proof()),(raw,KEY),(raw,'bad')):
            response,_=await self.post(raw=body,signed=signature);self.assertEqual(response.status,401)
        for at in (int(time.time())-91,int(time.time())+91):
            body,signature=command_request(self.payload,at=at);response,_=await self.post(raw=body,signed=signature);self.assertEqual(response.status,401)
        self.source.set_light.assert_not_awaited()
    async def test_post_source_origin_query_and_duplicate_header_boundaries(self):
        for overrides in ({'remote':'192.168.1.199'},{'query_string':'on=true'},{'path':'/api/v1/tv/state'},{'method':'GET'}):
            response,_=await self.post(**overrides);self.assertEqual(response.status,401)
        for origin in ('https://example.com',self.config.origin):
            raw,signed=command_request(self.payload);response,_=await self.post(raw=raw,signed=signed,headers=CIMultiDict(self.headers(signed,Origin=origin)));self.assertEqual(response.status,401)
        raw,signed=command_request(self.payload);headers=CIMultiDict(self.headers(signed));headers.add('X-Corevo-Home-Request',signed)
        response,_=await self.post(raw=raw,signed=signed,headers=headers);self.assertEqual(response.status,401);self.source.set_light.assert_not_awaited()
    async def test_extra_fields_and_invalid_values_are_rejected_before_hub(self):
        for payload in ({**self.payload,'on':1},{**self.payload,'id':'../lamp'},{**self.payload,'brightness':50},{**self.payload,'requestId':''}):
            response,_=await self.post(payload);self.assertEqual(response.status,400)
        self.source.set_light.assert_not_awaited()
    async def test_body_limit_checks_actual_bytes(self):
        response,_=await self.post(raw=b'x'*4097,signed=proof());self.assertEqual(response.status,413);self.source.set_light.assert_not_awaited()
    async def test_duplicate_new_proof_and_restart_never_repeat_write(self):
        _,first=await self.post();self.assertEqual(first['command']['status'],'confirmed')
        self.home=HomeLights(self.app['api'],self.source)
        _,second=await self.post();self.assertEqual(second['command']['status'],'rejected');self.source.set_light.assert_awaited_once()
        _,conflict=await self.post({**self.payload,'on':True});self.assertEqual(conflict['command']['status'],'rejected');self.source.set_light.assert_awaited_once()
    async def test_readback_mismatch_is_not_confirmed(self):
        self.source.set_light.return_value={**self.observation,'devices':[{**self.observation['devices'][0],'on':True}]}
        _,data=await self.post();self.assertEqual(data['command']['status'],'outcome_unknown');self.assertTrue(data['devices'][0]['on'])
    async def test_dispatch_failure_and_cancel_are_persisted_without_replay(self):
        from server.dirigera import DirigeraError
        self.source.set_light.side_effect=DirigeraError('hub-unavailable',ambiguous=True)
        _,data=await self.post();self.assertEqual(data['command']['status'],'outcome_unknown')
        self.home=HomeLights(self.app['api'],self.source);_,data=await self.post();self.assertEqual(data['command']['status'],'rejected');self.source.set_light.assert_awaited_once()
    async def test_cancelled_dispatch_and_reopened_store_never_repeat_write(self):
        entered=asyncio.Event()
        async def pending(*_):entered.set();await asyncio.Event().wait()
        self.source.set_light.side_effect=pending;task=asyncio.create_task(self.post());await entered.wait();task.cancel()
        with self.assertRaises(asyncio.CancelledError):await task
        store=self.app['api'].store;row=store.one('SELECT status FROM operations WHERE user_id=?',(self.home.principal,));self.assertEqual(row['status'],'outcome_unknown')
        from server.store import Store
        store.close();self.app['api'].store=Store(self.config.data_dir,self.config.environment);self.home=HomeLights(self.app['api'],self.source)
        _,data=await self.post();self.assertEqual(data['command']['status'],'rejected');self.source.set_light.assert_awaited_once()
    async def test_shared_seven_second_deadline_persists_unknown_outcome(self):
        async def pending(*_):await asyncio.Event().wait()
        self.source.set_light.side_effect=pending;started=time.monotonic();_,data=await self.post()
        self.assertLess(time.monotonic()-started,7.8);self.assertEqual(data['command']['status'],'outcome_unknown');self.assertEqual(data['command']['reason'],'lamp-timeout')
        _,duplicate=await self.post();self.assertEqual(duplicate['command']['status'],'rejected');self.source.set_light.assert_awaited_once()
    async def test_concurrent_command_is_rejected_instead_of_queued(self):
        entered=asyncio.Event();release=asyncio.Event()
        async def pending(*_):entered.set();await release.wait();return self.observation
        self.source.set_light.side_effect=pending
        first=asyncio.create_task(self.post());await entered.wait()
        _,second=await self.post({**self.payload,'requestId':'different-request-id'})
        self.assertEqual(second['command']['status'],'rejected');self.source.set_light.assert_awaited_once();release.set();await first

class OptionalHubTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_invalid_and_insecure_private_files_do_not_prevent_health(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            invalid=root/'invalid.json';invalid.write_text('{invalid');invalid.chmod(0o600)
            insecure=root/'insecure.json';insecure.write_text('{}');insecure.chmod(0o644)
            incomplete=root/'incomplete.json';incomplete.write_text('{}');incomplete.chmod(0o600)
            for filename in (root/'missing.json',invalid,insecure,incomplete):
                with self.subTest(filename=filename.name):
                    config=Config(data_dir=root/filename.stem,environment='stable',origin='http://127.0.0.1:18888',home_tv_read_key=KEY,dirigera_file=filename)
                    app=create_app(config);config.vetro_url='http://127.0.0.1:8099'
                    async with TestClient(TestServer(app)) as client:
                        self.assertEqual((await client.get('/healthz')).status,200)
                        response=await client.get(PATH,headers={'Host':'127.0.0.1:18888','X-Corevo-Home-Request':proof()})
                        self.assertEqual(response.status,503)
                        self.assertEqual((await response.json())['error']['code'],'hub-not-configured')
                        self.assertEqual((await client.get('/healthz')).status,200)
