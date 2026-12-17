import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { validatePayload } from '../src/worker.js';
import { createAppsScript } from './helpers/apps-script-mock.js';

const env = (over = {}) => ({
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/TEST/exec',
  API_KEY: 'test-key',
  ASSETS: { fetch: req => new Response('asset:' + new URL(req.url).pathname) },
  ...over
});
function useAppsScript(as) {
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'POST');
    return new Response(as.ctx.doPost({ postData: { contents: init.body } }).getContent());
  };
}
const call = (path, init, e = env()) => worker.fetch(new Request('https://dent.example' + path, init), e);
const good = { code: '10970', status: 'ยืนยันแล้ว', ticks: [], total: 3, post: 1, board: 0, assessor: 'ทพ.ทดสอบ', position: '', phone: '' };

test('หน้าเว็บส่งต่อให้ static assets', async () => {
  assert.equal(await (await call('/')).text(), 'asset:/');
});

test('GET /api/init ผ่าน Worker ไปถึง Apps Script', async () => {
  useAppsScript(createAppsScript());
  const r = await call('/api/init');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.data.items.length, 110);
});

test('POST /api/save บันทึกได้ และ Worker ใส่ API key ให้เอง', async () => {
  const as = createAppsScript();
  useAppsScript(as);
  const r = await call('/api/save', { method: 'POST', body: JSON.stringify(good) });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.data.result, 'ผ่าน');
  assert.equal(as.sheets['ผลประเมิน'].getLastRow(), 2);
});

test('API key ผิดฝั่ง Cloudflare ได้ 422 พร้อมข้อความ', async () => {
  useAppsScript(createAppsScript({ apiKey: 'other' }));
  const r = await call('/api/init');
  assert.equal(r.status, 422);
  assert.match((await r.json()).error, /API key/);
});

test('ตรวจข้อมูลก่อนส่งต่อ', async () => {
  useAppsScript(createAppsScript());
  assert.equal((await call('/api/save', { method: 'POST', body: 'not json' })).status, 400);
  assert.equal((await call('/api/save', { method: 'POST', body: JSON.stringify({ ...good, status: 'x' }) })).status, 400);
  assert.equal((await call('/api/save', { method: 'POST', body: 'x'.repeat(70000) })).status, 413);
  assert.equal((await call('/api/nope')).status, 404);
  assert.equal((await call('/api/save')).status, 404);
  assert.equal(validatePayload(good), '');
  assert.notEqual(validatePayload({ ...good, total: -1 }), '');
  assert.notEqual(validatePayload({ ...good, code: '../x' }), '');
  assert.notEqual(validatePayload({ ...good, ticks: 'c1' }), '');
});

test('ยังไม่ตั้งค่า secret หรือ Apps Script ตอบไม่ใช่ JSON', async () => {
  assert.equal((await call('/api/init', undefined, env({ API_KEY: '' }))).status, 500);
  globalThis.fetch = async () => new Response('<html>Sign in</html>');
  const r = await call('/api/init');
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /exec/);
  globalThis.fetch = async () => { throw new Error('network'); };
  assert.equal((await call('/api/init')).status, 502);
});
