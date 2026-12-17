import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppsScript, master } from './helpers/apps-script-mock.js';

const who = { assessor: 'ทพ.ทดสอบ', position: 'หัวหน้ากลุ่มงาน', phone: '' };
const demo = master.demo;

test('init ต้องใช้ API key ที่ถูกต้อง', () => {
  const as = createAppsScript();
  assert.equal(as.post({ action: 'init', key: 'wrong' }).ok, false);
  const r = as.post({ action: 'init', key: 'test-key' });
  assert.equal(r.ok, true);
  assert.equal(r.data.hospitals.length, 16);
  assert.equal(r.data.items.length, 110);
  assert.equal(r.data.criteria.length, 6);
  assert.deepEqual(r.data.criteria.map(c => c.level), ['S', 'S+', 'A', 'A+', 'P', 'P+']);
});

test('ยังไม่ได้สร้าง API_KEY ใน Apps Script ต้องแจ้งชัดเจน', () => {
  const as = createAppsScript({ apiKey: null });
  const r = as.post({ action: 'init', key: '' });
  assert.equal(r.ok, false);
  assert.match(r.error, /createApiKey/);
});

test('ผลประเมินตรงตามเกณฑ์ SAP', () => {
  const as = createAppsScript();
  const save = (code, ticks, total, post, board) => as.post({ action: 'save', key: 'test-key', payload: { code, ticks, total, post, board, status: 'ยืนยันแล้ว', ...who } }).data;
  assert.deepEqual([save('10970', [], 3, 1, 0).result, save('10970', [], 3, 1, 0).achieved], ['ผ่าน', 'S']);
  // P+ ขาดงานสาขาหลักระดับ P+ -> ไม่ผ่าน แต่ผ่านระดับ P
  const p = save('10702', demo['10702'].t, 12, 10, 6);
  assert.deepEqual([p.result, p.achieved], ['ไม่ผ่าน', 'P']);
  // A+ board ไม่ถึง และขาดงานปริทันต์ A+ -> ผ่านจริงระดับ A
  assert.equal(save('10978', demo['10978'].t, 9, 6, 1).achieved, 'A');
  // S ขาดงานสาขาอื่น 2 สาขา -> ต่ำกว่า S
  assert.equal(save('10971', demo['10971'].t, 2, 0, 0).achieved, 'ต่ำกว่าเกณฑ์ S');
});

test('บันทึกซ้ำเขียนทับเฉพาะ รพ. นั้น และ hcode เป็นข้อความ', () => {
  const as = createAppsScript();
  const save = (code, ticks) => as.post({ action: 'save', key: 'test-key', payload: { code, ticks, total: 4, post: 2, board: 0, status: 'ยืนยันแล้ว', ...who } });
  save('10973', ['c9-1-0', 'c11-1-0', 'c2-1-2']);
  save('10974', ['c9-1-0']);
  save('10973', ['c9-1-0', 'c2-5-0']); // c2-5-0 เกินระดับเป้าหมาย S+ ต้องถูกตัดทิ้ง
  const gaps = as.sheets['งานที่ทำไม่ได้'].d.slice(1).filter(r => r[0]);
  assert.deepEqual(gaps.filter(r => r[0] === '10973').map(r => r[3]), ['c9-1-0']);
  assert.deepEqual(gaps.filter(r => r[0] === '10974').map(r => r[3]), ['c9-1-0']);
  const rows = as.sheets['ผลประเมิน'].d.slice(1).filter(r => r[0]);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => typeof r[0] === 'string'));
  assert.equal(rows.find(r => r[0] === '10973')[23], 2);
  assert.equal(as.sheets['ประวัติบันทึก'].getLastRow() - 1, 3);
});

test('ตรวจ PIN ผู้ประเมิน และจำนวนทันตแพทย์ก่อนยืนยัน', () => {
  const as = createAppsScript({ pins: { '10971': '1234' } });
  const base = { code: '10971', ticks: [], total: 2, post: 0, board: 0, status: 'ยืนยันแล้ว', ...who };
  assert.match(as.post({ action: 'save', key: 'test-key', payload: { ...base, pin: '0000' } }).error, /PIN/);
  assert.equal(as.post({ action: 'save', key: 'test-key', payload: { ...base, pin: '1234' } }).ok, true);
  assert.match(as.post({ action: 'save', key: 'test-key', payload: { ...base, pin: '1234', post: null } }).error, /ทันตแพทย์/);
  assert.match(as.post({ action: 'save', key: 'test-key', payload: { ...base, pin: '1234', assessor: '' } }).error, /ผู้ประเมิน/);
  // ร่าง ไม่ต้องกรอกครบ
  assert.equal(as.post({ action: 'save', key: 'test-key', payload: { ...base, pin: '1234', status: 'ร่าง', post: null, assessor: '' } }).ok, true);
  // init ไม่ส่ง PIN ออกไป
  const h = as.post({ action: 'init', key: 'test-key' }).data.hospitals.find(x => x.code === '10971');
  assert.equal(h.hasPin, true);
  assert.equal(h.pin, undefined);
});
