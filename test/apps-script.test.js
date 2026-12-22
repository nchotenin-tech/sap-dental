import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppsScript, master } from './helpers/apps-script-mock.js';

const who = { assessor: 'ทพ.ทดสอบ', position: 'หัวหน้ากลุ่มงาน' };
const demo = master.demo;
const hosp = code => ({ username: code, type: 'รพ.', hcode: code, province: master.hospitals.find(h => h.code === code).province });
const region = { username: 'admin-r9', type: 'เขต', hcode: '', province: '' };
const prov = p => ({ username: 'admin-' + p, type: 'จังหวัด', hcode: '', province: p });

test('init ต้องใช้ API key และผู้ใช้ที่ login', () => {
  const as = createAppsScript();
  assert.equal(as.post({ action: 'init', key: 'wrong', auth: region }).ok, false);
  assert.match(as.post({ action: 'init', key: 'test-key' }).error, /เข้าสู่ระบบ/);
  const r = as.post({ action: 'init', key: 'test-key', auth: region });
  assert.equal(r.ok, true);
  assert.equal(r.data.hospitals.length, 90);
  assert.equal(r.data.items.length, 110);
  assert.deepEqual(r.data.criteria.map(c => c.level), ['S', 'S+', 'A', 'A+', 'P', 'P+']);
  assert.equal(r.data.canEdit, false);
});

test('ยังไม่ได้สร้าง API_KEY ใน Apps Script ต้องแจ้งชัดเจน', () => {
  const r = createAppsScript({ apiKey: null }).post({ action: 'init', key: '' });
  assert.equal(r.ok, false);
  assert.match(r.error, /createApiKey/);
});

test('ขอบเขตข้อมูลตามประเภทผู้ใช้', () => {
  const as = createAppsScript();
  const save = code => as.post({ action: 'save', key: 'test-key', auth: hosp(code), payload: { code, ticks: [], total: 3, post: 1, board: 0, status: 'ยืนยันแล้ว', ...who } });
  save('10970'); save('10884');                                     // ชัยภูมิ และ นครราชสีมา
  as.ctx.HOSPITAL_SEES_REGION = false;
  const mine = as.post({ action: 'init', key: 'test-key', auth: hosp('10970') }).data;
  assert.deepEqual(mine.hospitals.map(h => h.code), ['10970']);
  assert.deepEqual(Object.keys(mine.records), ['10970']);
  assert.equal(mine.canEdit, true);
  assert.equal(mine.myCode, '10970');
  as.ctx.HOSPITAL_SEES_REGION = true;                               // ช่วงทดลอง: รพ. เห็นทั้งเขต แต่บันทึกได้เฉพาะของตัวเอง
  const trial = as.post({ action: 'init', key: 'test-key', auth: hosp('10970') }).data;
  assert.equal(trial.hospitals.length, 90);
  assert.deepEqual(Object.keys(trial.records).sort(), ['10884', '10970']);
  assert.equal(trial.myCode, '10970');
  assert.equal(trial.canEdit, true);
  const cpm = as.post({ action: 'init', key: 'test-key', auth: prov('ชัยภูมิ') }).data;
  assert.equal(cpm.hospitals.length, 16);
  assert.ok(cpm.hospitals.every(h => h.province === 'ชัยภูมิ'));
  assert.deepEqual(Object.keys(cpm.records), ['10970']);
  const all = as.post({ action: 'init', key: 'test-key', auth: region }).data;
  assert.deepEqual(Object.keys(all.records).sort(), ['10884', '10970']);
});

test('ผลประเมินตรงตามเกณฑ์ SAP', () => {
  const as = createAppsScript();
  const save = (code, ticks, total, post, board) => as.post({ action: 'save', key: 'test-key', auth: hosp(code), payload: { code, ticks, total, post, board, status: 'ยืนยันแล้ว', ...who } }).data;
  const s1 = save('10970', [], 3, 1, 0);
  assert.deepEqual([s1.result, s1.achieved], ['ผ่าน', 'S']);
  const p = save('10702', demo['10702'].t, 12, 10, 6);
  assert.deepEqual([p.result, p.achieved], ['ไม่ผ่าน', 'P']);
  assert.equal(save('10978', demo['10978'].t, 9, 6, 1).achieved, 'A');
  assert.equal(save('10971', demo['10971'].t, 2, 0, 0).achieved, 'ต่ำกว่าเกณฑ์ S');
});

test('บันทึกได้เฉพาะ รพ. ของตัวเอง ผู้ดูแลบันทึกไม่ได้', () => {
  const as = createAppsScript();
  const payload = { code: '10970', ticks: [], total: 3, post: 1, board: 0, status: 'ยืนยันแล้ว', ...who };
  assert.match(as.post({ action: 'save', key: 'test-key', auth: hosp('10971'), payload }).error, /ตัวเอง/);
  assert.match(as.post({ action: 'save', key: 'test-key', auth: region, payload }).error, /ดูผลได้อย่างเดียว/);
  assert.match(as.post({ action: 'save', key: 'test-key', payload }).error, /เข้าสู่ระบบ/);
  assert.equal(as.post({ action: 'save', key: 'test-key', auth: hosp('10970'), payload }).ok, true);
});

test('บันทึกซ้ำเขียนทับเฉพาะ รพ. นั้น พร้อมจังหวัดและผู้บันทึก', () => {
  const as = createAppsScript();
  const save = (code, ticks) => as.post({ action: 'save', key: 'test-key', auth: hosp(code), payload: { code, ticks, total: 4, post: 2, board: 0, status: 'ยืนยันแล้ว', ...who } });
  save('10973', ['c9-1-0', 'c11-1-0', 'c2-1-2']);
  save('10974', ['c9-1-0']);
  save('10973', ['c9-1-0', 'c2-5-0']); // c2-5-0 เกินระดับเป้าหมาย S+ ต้องถูกตัดทิ้ง
  const gaps = as.sheets['งานที่ทำไม่ได้'].d.slice(1).filter(r => r[0]);
  assert.deepEqual(gaps.filter(r => r[0] === '10973').map(r => r[3]), ['c9-1-0']);
  assert.deepEqual(gaps.filter(r => r[0] === '10974').map(r => r[3]), ['c9-1-0']);
  assert.ok(gaps.every(r => r[12] === 'ชัยภูมิ'));
  const rows = as.sheets['ผลประเมิน'].d.slice(1).filter(r => r[0]);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => typeof r[0] === 'string'));
  const r73 = rows.find(r => r[0] === '10973');
  assert.equal(r73[23], 2);              // จำนวนครั้ง
  assert.equal(r73[20], 'ชัยภูมิ');       // จังหวัด
  assert.equal(r73[24], '10973');        // username ผู้บันทึก
  assert.equal(as.sheets['ประวัติบันทึก'].getLastRow() - 1, 3);
});

test('ต้องกรอกจำนวนทันตแพทย์และผู้ประเมินก่อนยืนยัน', () => {
  const as = createAppsScript();
  const base = { code: '10971', ticks: [], total: 2, post: 0, board: 0, status: 'ยืนยันแล้ว', ...who };
  const send = payload => as.post({ action: 'save', key: 'test-key', auth: hosp('10971'), payload });
  assert.match(send({ ...base, post: null }).error, /ทันตแพทย์/);
  assert.match(send({ ...base, assessor: '' }).error, /ผู้ประเมิน/);
  assert.equal(send({ ...base, status: 'ร่าง', post: null, assessor: '' }).ok, true);
});

test('init ส่งเวลายืนยันครั้งแรกและจำนวนครั้งที่บันทึก', () => {
  const as = createAppsScript();
  const send = status => as.post({ action: 'save', key: 'test-key', auth: hosp('10971'), payload: { code: '10971', ticks: [], total: 2, post: 0, board: 0, status, ...who } });
  send('ร่าง');
  let rec = as.post({ action: 'init', key: 'test-key', auth: region }).data.records['10971'];
  assert.equal(rec.confirmedAt, '');
  assert.equal(rec.saveCount, 1);
  send('ยืนยันแล้ว'); send('ยืนยันแล้ว');
  rec = as.post({ action: 'init', key: 'test-key', auth: region }).data.records['10971'];
  assert.ok(rec.confirmedAt);
  assert.equal(rec.saveCount, 3);
});

test('ยืนยันไม่ได้ถ้าทันตแพทย์หลังปริญญามากกว่าทั้งหมด', () => {
  const as = createAppsScript();
  const r = as.post({ action: 'save', key: 'test-key', auth: hosp('10971'), payload: { code: '10971', ticks: [], total: 2, post: 3, board: 0, status: 'ยืนยันแล้ว', ...who } });
  assert.match(r.error, /หลังปริญญา/);
});

test('ทันตแพทย์เฉพาะทางจาก DentPS: ไม่บังคับ กรองตามสิทธิ์ ข้ามแถวไม่มีสาขา', () => {
  assert.equal(createAppsScript().post({ action: 'init', key: 'test-key', auth: region }).data.specialists, null);
  const H = ['\uFEFFhcode', 'hname', 'region', 'pvcode', 'pvname', 'splevel', 'edu_level', 'psstatus', 'specname', 'amountvalue', 'is_board', 'asof'];
  const as = createAppsScript({ specialists: [H,
    [10702, 'รพ.ชัยภูมิ', 9, 36, '36-ชัยภูมิ', 'A', 'Resident', 'ปฏิบัติงานอยู่', 'ทันตกรรมจัดฟัน', 2, 1, '2026-12-20'],
    ['10702', 'รพ.ชัยภูมิ', 9, 36, '36-ชัยภูมิ', 'A', 'ป.บัณฑิต', 'ลาศึกษาต่อ', 'วิทยาเอ็นโดดอนต์', 1, '', ''],
    ['10702', 'รพ.ชัยภูมิ', 9, 36, '36-ชัยภูมิ', 'A', '', 'ปฏิบัติงานอยู่', '', 6, '', ''],
    ['10884', 'x', 9, 30, '30-นครราชสีมา', 'F2', 'ปริญญาโท', 'ปฏิบัติงานอยู่', 'ทันตกรรมเด็ก', 1, 0, ''],
    ['99999', 'นอกเขต', 1, 50, '50-เชียงใหม่', 'A', 'Resident', 'ปฏิบัติงานอยู่', 'ทันตกรรมเด็ก', 1, 1, '']] });
  const all = as.post({ action: 'init', key: 'test-key', auth: region }).data;
  assert.deepEqual(Object.keys(all.specialists).sort(), ['10702', '10884']);
  assert.deepEqual(all.specialists['10702'], [
    { s: 'ทันตกรรมจัดฟัน', e: 'Resident', st: 'ปฏิบัติงานอยู่', n: 2, b: 1 },
    { s: 'วิทยาเอ็นโดดอนต์', e: 'ป.บัณฑิต', st: 'ลาศึกษาต่อ', n: 1, b: 0 }]);
  assert.equal(all.specialistsAsOf, '2026-12-20');
  as.ctx.HOSPITAL_SEES_REGION = false;
  const mine = as.post({ action: 'init', key: 'test-key', auth: hosp('10884') }).data;
  assert.deepEqual(Object.keys(mine.specialists), ['10884']);
});

test('นำเข้า DentPS CSV จากเมนู: แทนที่ชีต ใส่วันที่ของข้อมูล และตรวจคอลัมน์', () => {
  const as = createAppsScript();
  const csv = '\uFEFFhcode,hname,region,pvcode,pvname,splevel,edu_level,psstatus,specname,amountvalue,is_board\r\n' +
    '10702,รพ.ชัยภูมิ,9,36,36-ชัยภูมิ,A,Resident,ปฏิบัติงานอยู่,ทันตกรรมจัดฟัน,2,1\r\n' +
    '10884,"รพ.x, y",9,30,30-นครราชสีมา,F2,ปริญญาโท,ปฏิบัติงานอยู่,ทันตกรรมเด็ก,1,\r\n';
  const msg = as.ctx.importDentps(csv, Date.UTC(2026, 11, 20, 8, 0));
  assert.match(msg, /นำเข้าแล้ว 2 แถว · ข้อมูล ณ 2026-12-20/);
  assert.match(msg, /2 แห่ง รวม 3 คน/);
  const d = as.post({ action: 'init', key: 'test-key', auth: region }).data;
  assert.equal(d.specialistsAsOf, '2026-12-20');
  assert.equal(d.specialists['10884'][0].b, 0);
  as.ctx.importDentps(csv.split('\r\n').slice(0, 2).join('\n'), 0);       // นำเข้าซ้ำต้องแทนที่ ไม่ต่อท้าย
  assert.deepEqual(Object.keys(as.post({ action: 'init', key: 'test-key', auth: region }).data.specialists), ['10702']);
  assert.throws(() => as.ctx.importDentps('a,b\n1,2', 0), /hcode/);
});

test('งานระดับถัดไปที่ทำได้: รับเฉพาะเป้าหมาย + 1 และส่งกลับใน init', () => {
  const as = createAppsScript();
  const lv = id => master.items.find(it => it.id === id).lv;
  const tgt = master.hospitals.find(h => h.code === '10970').tgt;            // S
  const next = master.items.filter(it => it.lv === 'S+').map(it => it.id);
  const deeper = master.items.find(it => it.lv === 'A').id;
  const same = master.items.find(it => it.lv === 'S').id;
  assert.equal(tgt, 'S');
  const r = as.post({ action: 'save', key: 'test-key', auth: hosp('10970'),
    payload: { code: '10970', ticks: [], extra: [next[0], next[1], deeper, same, 'xx', next[0]], total: 3, post: 1, board: 0, status: 'ยืนยันแล้ว', ...who } });
  assert.equal(r.ok, true);
  const rec = as.post({ action: 'init', key: 'test-key', auth: region }).data.records['10970'];
  assert.deepEqual(rec.extra, [next[0], next[1]]);
  const row = as.sheets['ผลประเมิน'].d.find(x => x[0] === '10970');
  assert.match(row[26], /\[.+ S\+\]/);
  assert.equal(as.sheets['ผลประเมิน'].d[0][25], 'งานระดับถัดไปที่ทำได้ (รหัส)');
  assert.equal(lv(next[0]), 'S+');
  as.post({ action: 'save', key: 'test-key', auth: hosp('10970'), payload: { code: '10970', ticks: [], total: 3, post: 1, board: 0, status: 'ยืนยันแล้ว', ...who } });
  assert.deepEqual(as.post({ action: 'init', key: 'test-key', auth: region }).data.records['10970'].extra, []);
});
