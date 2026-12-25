import test from 'node:test';
import assert from 'node:assert/strict';
import worker, * as workerModule from '../src/worker.js';
import { validatePayload, sign, verify, COOKIE } from '../src/lib.js';
import { createAppsScript, createAuth } from './helpers/apps-script-mock.js';

const SAP_URL = 'https://script.google.com/macros/s/SAP/exec';
const AUTH_URL = 'https://script.google.com/macros/s/AUTH/exec';
const env = (over = {}) => ({
  APPS_SCRIPT_URL: SAP_URL, API_KEY: 'test-key',
  AUTH_URL, AUTH_API_KEY: 'auth-key', SESSION_SECRET: 'unit-test-secret-0123456789',
  ASSETS: { fetch: req => new Response('asset:' + new URL(req.url).pathname) },
  ...over
});
function wire(sap = createAppsScript(), auth = createAuth()) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'POST');
    calls.push(String(url));
    const target = url === AUTH_URL ? auth : sap;
    return new Response(target.ctx.doPost({ postData: { contents: init.body } }).getContent());
  };
  return { sap, auth, calls };
}
const req = (path, init = {}, e = env()) => worker.fetch(new Request('https://dent.example' + path, init), e);
const post = (path, body, headers = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
async function loginCookie(username, password) {
  const r = await req('/api/login', post('/api/login', { username, password }));
  const set = r.headers.get('set-cookie') || '';
  return { r, cookie: set.split(';')[0], set };
}
const good = { code: '10970', status: 'ยืนยันแล้ว', ticks: [], total: 3, post: 1, board: 0, assessor: 'ทพ.ทดสอบ', position: '' };

test('หน้าเว็บส่งต่อให้ static assets', async () => {
  assert.equal(await (await req('/')).text(), 'asset:/');
});

test('ยังไม่ตั้ง secret ครบ แจ้งชื่อที่ขาด', async () => {
  const r = await req('/api/me', {}, env({ AUTH_URL: '', SESSION_SECRET: '' }));
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /AUTH_URL, SESSION_SECRET/);
});

test('login สำเร็จได้ cookie แบบ HttpOnly และ /api/me อ่านผู้ใช้ได้', async () => {
  wire();
  const { r, cookie, set } = await loginCookie('10702', 'hos10702');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.data.user.type, 'รพ.');
  assert.equal(j.data.user.defaultPassword, true);
  assert.match(set, /HttpOnly/); assert.match(set, /Secure/); assert.match(set, /SameSite=Strict/);
  const me = await req('/api/me', { headers: { cookie } });
  assert.equal((await me.json()).data.user.hcode, '10702');
});

test('login ผิดได้ 401 และไม่มี cookie', async () => {
  wire();
  const { r, set } = await loginCookie('10702', 'nope');
  assert.equal(r.status, 401);
  assert.equal(set, '');
  assert.match((await r.json()).error, /ไม่ถูกต้อง/);
  assert.equal((await req('/api/login', post('/api/login', { username: '', password: '' }))).status, 400);
});

test('ไม่มี session หรือ session ปลอม/หมดอายุ เรียกข้อมูลไม่ได้', async () => {
  wire();
  assert.equal((await req('/api/init')).status, 401);
  assert.equal((await req('/api/me')).status, 401);
  const forged = await sign({ u: 'admin-r9', n: 'x', t: 'เขต', h: '', p: '', exp: Date.now() / 1000 + 3600 }, 'wrong-secret');
  assert.equal((await req('/api/init', { headers: { cookie: COOKIE + '=' + forged } })).status, 401);
  const expired = await sign({ u: '10702', n: 'x', t: 'รพ.', h: '10702', p: 'ชัยภูมิ', exp: Date.now() / 1000 - 1 }, env().SESSION_SECRET);
  assert.equal((await req('/api/init', { headers: { cookie: COOKIE + '=' + expired } })).status, 401);
  const { cookie } = await loginCookie('10702', 'hos10702');
  const tampered = cookie.replace(/\.(.)/, (m, c) => '.' + (c === 'A' ? 'B' : 'A'));
  assert.equal((await req('/api/init', { headers: { cookie: tampered } })).status, 401);
  assert.equal(await verify('garbage', 's'), null);
});

test('รพ. บันทึกได้เฉพาะของตัวเอง (ช่วงทดลองเห็นข้อมูลทั้งเขต)', async () => {
  const { sap } = wire();
  const { cookie } = await loginCookie('10970', 'hos10970');
  const init = await (await req('/api/init', { headers: { cookie } })).json();
  assert.equal(init.data.hospitals.length, 90);
  assert.equal(init.data.myCode, '10970');
  assert.equal(init.data.canEdit, true);
  const ok = await req('/api/save', post('/api/save', good, { cookie }));
  assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()));
  assert.equal((await ok.json()).data.result, 'ผ่าน');
  assert.equal(sap.sheets['ผลประเมิน'].d[1][24], '10970');
  const other = await req('/api/save', post('/api/save', { ...good, code: '10971' }, { cookie }));
  assert.equal(other.status, 403);
});

test('ผู้ดูแลจังหวัดเห็นเฉพาะจังหวัดตัวเอง และบันทึกไม่ได้', async () => {
  const extra = [['admin-buriram', 'ผู้ดูแลจังหวัดบุรีรัมย์', 'จังหวัด', '', 'บุรีรัมย์', '', '*', 'ใช้งาน', '', '', '', '', '', '']];
  const auth = createAuth({ extraUsers: extra });
  auth.edit(auth.sheets['ผู้ใช้'].d.length, 9, 'Buriram-2026');
  wire(createAppsScript(), auth);
  const { cookie } = await loginCookie('admin-buriram', 'Buriram-2026');
  const init = await (await req('/api/init', { headers: { cookie } })).json();
  assert.equal(init.data.hospitals.length, 23);
  assert.ok(init.data.hospitals.every(h => h.province === 'บุรีรัมย์'));
  assert.equal(init.data.canEdit, false);
  assert.equal((await req('/api/save', post('/api/save', good, { cookie }))).status, 403);
});

test('logout ลบ cookie', async () => {
  const r = await req('/api/logout', post('/api/logout', {}));
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
});

test('POST จากเว็บอื่นถูกปฏิเสธ', async () => {
  wire();
  const r = await req('/api/login', post('/api/login', { username: '10702', password: 'hos10702' }, { origin: 'https://evil.example' }));
  assert.equal(r.status, 403);
});

test('ตรวจข้อมูลก่อนส่งต่อ', async () => {
  wire();
  const { cookie } = await loginCookie('10970', 'hos10970');
  assert.equal((await req('/api/save', { method: 'POST', body: 'not json', headers: { cookie } })).status, 400);
  assert.equal((await req('/api/save', post('/api/save', { ...good, status: 'x' }, { cookie }))).status, 400);
  assert.equal((await req('/api/save', { method: 'POST', body: 'x'.repeat(70000), headers: { cookie } })).status, 413);
  assert.equal((await req('/api/nope', { headers: { cookie } })).status, 404);
  assert.equal(validatePayload(good), '');
  assert.notEqual(validatePayload({ ...good, total: -1 }), '');
  assert.notEqual(validatePayload({ ...good, code: '../x' }), '');
  assert.equal(validatePayload({ ...good, extra: ['c2-1-0'] }), '');
  assert.notEqual(validatePayload({ ...good, extra: 'c2-1-0' }), '');
  assert.notEqual(validatePayload({ ...good, extra: [1] }), '');
});

test('Apps Script ตอบไม่ใช่ JSON หรือติดต่อไม่ได้', async () => {
  wire();
  const { cookie } = await loginCookie('10970', 'hos10970');
  globalThis.fetch = async () => new Response('<html>Sign in</html>');
  const r = await req('/api/init', { headers: { cookie } });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /exec/);
  globalThis.fetch = async () => { throw new Error('network'); };
  assert.equal((await req('/api/init', { headers: { cookie } })).status, 502);
  assert.equal((await req('/api/login', post('/api/login', { username: '10702', password: 'hos10702' }))).status, 502);
});

test('worker.js export แค่ default (Cloudflare ถือว่า named export เป็น entrypoint)', () => {
  assert.deepEqual(Object.keys(workerModule), ['default']);
});

test('เปลี่ยนรหัสผ่าน: ใช้ชื่อผู้ใช้จาก session ได้ cookie ใหม่ และ login ด้วยรหัสใหม่ได้', async () => {
  const { auth } = wire();
  const { cookie } = await loginCookie('10702', 'hos10702');
  assert.equal((await req('/api/password', post('/api/password', { oldPassword: 'hos10702', newPassword: 'Molar-2026!' }))).status, 401);   // ไม่มี session
  const bad = await req('/api/password', post('/api/password', { oldPassword: 'wrong', newPassword: 'Molar-2026!' }, { cookie }));
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).error, /รหัสผ่านเดิม/);
  // ส่ง username ของคนอื่นมาด้วยก็ไม่มีผล
  const r = await req('/api/password', post('/api/password', { username: '10970', oldPassword: 'hos10702', newPassword: 'Molar-2026!' }, { cookie }));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.data.user.defaultPassword, false);
  const newCookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.equal((await (await req('/api/me', { headers: { cookie: newCookie } })).json()).data.user.defaultPassword, false);
  assert.equal((await loginCookie('10702', 'Molar-2026!')).r.status, 200);
  assert.equal((await loginCookie('10970', 'hos10970')).r.status, 200);        // บัญชีอื่นไม่ถูกเปลี่ยน
  assert.ok(auth.sheets['บันทึกการเข้าใช้'].d.some(x => x[1] === '10702' && x[3] === 'เปลี่ยนรหัสผ่าน'));
});
