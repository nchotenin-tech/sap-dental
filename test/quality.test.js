import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(['sap-evaluate', 'sap-quality', 'sap-workforce'].map(f => fs.readFileSync(`public/js/${f}.js`, 'utf8')).join('\n'), ctx);
const master = JSON.parse(fs.readFileSync('data/master.json', 'utf8'));
const LV = ['S', 'S+', 'A', 'A+', 'P', 'P+'];
const items = master.items.map(it => ({ ...it, lv: LV.indexOf(it.lv) }));
// ตรงกับชีตเกณฑ์จริง (ระดับ, rank, งานเฉพาะทางอื่นขั้นต่ำ, ทันตแพทย์รวม, หลังปริญญา, board)
const criteria = [['S', 0, 7, 2, 0, 0], ['S+', 1, 7, 0, 2, 0], ['A', 2, 2, 0, 4, 0], ['A+', 3, 4, 0, 6, 2], ['P', 4, 4, 0, 8, 4], ['P+', 5, 4, 0, 10, 6]]
  .map(([level, rank, otherMin, total, post, board]) => ({ level, rank, otherMin, total, post, board }));
const q = (tgt, rec, wf) => {
  const h = { code: 'x', name: 'x', tgt };
  const t = {}; (rec.ticks || []).forEach(id => t[id] = true);
  const res = ctx.sapEvaluate(tgt, t, rec, items, criteria);
  return Array.from(ctx.sapQuality(h, rec, items, criteria, res, wf), f => f.code);
};
const ok = { total: 5, post: 2, board: 0, assessor: 'ทพ.สมชาย ใจดี', position: 'ทันตแพทย์ชำนาญการ' };

test('ข้อมูลปกติไม่มีข้อควรตรวจ', () => {
  assert.deepEqual(q(1, { ...ok, ticks: [] }), []);
});

test('ตัวเลขทันตแพทย์ผิดหรือน่าสงสัย', () => {
  assert.deepEqual(q(1, { ...ok, post: 6 }), ['postOverTotal']);
  assert.ok(q(1, { ...ok, total: 0, post: 0 }).includes('noDentist'));
  assert.ok(q(1, { ...ok, total: 2, post: 0, board: 3 }).includes('boardOverTotal'));
  assert.ok(q(1, { ...ok, total: 55 }).includes('dentistOutlier'));
});

test('ติ๊กงานระดับต่ำทำไม่ได้แต่ระดับสูงทำได้ในสาขาเดียวกัน', () => {
  const cat = items.filter(it => it.cat === 2);
  const lo = cat.find(it => it.lv === 0), hi = cat.find(it => it.lv >= 2);
  assert.ok(lo && hi, 'สาขา 2 ต้องมีงานหลายระดับ');
  assert.ok(q(5, { ...ok, ticks: [lo.id] }).includes('levelOrder'));
  assert.ok(!q(5, { ...ok, ticks: cat.map(it => it.id) }).includes('levelOrder'));
});

test('ติ๊กเกือบทุกงาน ปฐมภูมิทำไม่ได้ และไม่ติ๊กเลยที่ระดับสูง', () => {
  const all = items.filter(it => it.lv <= 5).map(it => it.id);
  const f = q(5, { ...ok, ticks: all });
  assert.ok(f.includes('tickedMost') && f.includes('primaryGap') && f.includes('farBelow'));
  assert.ok(q(5, { ...ok, total: 12, post: 6, board: 4, ticks: [] }).includes('noTicks'));
});

test('ข้อมูลผู้ประเมิน', () => {
  assert.deepEqual(q(1, { ...ok, position: '' }), ['assessorInfo']);
  assert.deepEqual(q(1, { ...ok, assessor: 'abc' }), ['assessorInfo']);
});

test('เรียงข้อผิดพลาดก่อนข้อสังเกต', () => {
  assert.deepEqual(q(1, { ...ok, post: 9, position: '' }), ['postOverTotal', 'assessorInfo']);
});

const dentps = [
  { s: 'ทันตกรรมจัดฟัน', e: 'Resident', st: 'ปฏิบัติงานอยู่', n: 1, b: 1 },
  { s: 'ศัลยศาสตร์ช่องปาก', e: 'Resident', st: 'ปฏิบัติงานอยู่', n: 1, b: 1 },
  { s: 'ศัลยศาสตร์ช่องปาก', e: 'ป.บัณฑิต', st: 'ปฏิบัติงานอยู่', n: 2, b: 0 },
  { s: 'วิทยาเอ็นโดดอนต์', e: 'ปริญญาโท', st: 'ลาศึกษาต่อ', n: 1, b: 0 },
  { s: 'ทันตกรรมทั่วไป', e: 'หลักสูตร4เดือน', st: 'ปฏิบัติงานอยู่', n: 1, b: 0 }
];

test('สรุป DentPS ตามนิยาม SAP', () => {
  const w = ctx.wfSummary(dentps);
  assert.equal(w.active, 5);
  assert.equal(w.leave, 1);
  assert.equal(w.post, 3);                  // ป.บัณฑิต 2 + 4 เดือน 1 (ไม่นับวุฒิบัตร และผู้ลาศึกษาต่อ)
  assert.equal(w.boardN, 2);
  assert.equal(w.byCat[2], 3);
  assert.equal(w.byCat[10], 1);
  assert.equal(w.leaveByCat[4], 1);
  assert.equal(w.byCat[4], undefined);
  assert.equal(ctx.wfSummary(undefined).active, 0);
});

test('เทียบตัวเลขทันตแพทย์กับ DentPS', () => {
  const w = ctx.wfSummary(dentps);
  assert.deepEqual(q(1, { ...ok, post: 3, board: 2 }, w), []);
  assert.deepEqual(q(1, { ...ok, post: 4, board: 2 }, w), []);   // ต่าง 1 คน อยู่ในเกณฑ์ยอม
  assert.deepEqual(q(1, { ...ok, post: 1, board: 2 }, w), ['dentpsDiff']);
  assert.deepEqual(q(1, { ...ok, post: 3, board: 0 }, w), ['dentpsDiff']);
  assert.deepEqual(q(1, { ...ok, post: 0, board: 0 }), []);       // ไม่มีข้อมูล DentPS ไม่ตรวจ
});

test('ทำงานระดับถัดไปได้ แต่งานระดับต่ำกว่าในสาขาเดียวกันทำไม่ได้', () => {
  const cat = items.filter(it => it.cat === 2);
  const s0 = cat.find(it => it.lv === 0), s1 = cat.find(it => it.lv === 1);
  assert.ok(s0 && s1);
  assert.deepEqual(q(0, { ...ok, ticks: [s0.id], extra: [s1.id] }), ['levelOrder']);
  assert.deepEqual(q(0, { ...ok, ticks: [], extra: [s1.id] }), []);
});
