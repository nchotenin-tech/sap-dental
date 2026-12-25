import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from './helpers/apps-script-mock.js';

const login = (a, username, password, app = 'sap-dental') => a.post({ action: 'login', key: 'auth-key', app, username, password });
const admin = (status = 'ใช้งาน', apps = '*') => ['admin-r9', 'ผู้ดูแลเขต', 'เขต', '', '', 'r9@example.go.th', apps, status, '', '', '', '', '', ''];

test('ต้องใช้ API key ของ Auth API', () => {
  const a = createAuth();
  assert.match(a.post({ action: 'login', key: 'x', app: 'sap-dental', username: '10702', password: 'hos10702' }).error, /API key/);
});

test('รพ. เข้าด้วยรหัสผ่านเริ่มต้น hos + รหัส รพ.', () => {
  const a = createAuth();
  const r = login(a, '10702', 'hos10702');
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.user, { username: '10702', name: 'รพ.ชัยภูมิ', type: 'รพ.', hcode: '10702', province: 'ชัยภูมิ', email: '', defaultPassword: true });
  assert.match(login(a, '10702', 'hos10703').error, /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง/);
  assert.match(login(a, '99999', 'hos99999').error, /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง/);
  assert.equal(login(a, '4007', 'hos4007').ok, true);            // รหัส 4 หลัก
  const log = a.sheets['บันทึกการเข้าใช้'].d.slice(1).filter(r => r[1]);
  assert.deepEqual(log.map(r => r[3]), ['สำเร็จ', 'ไม่สำเร็จ', 'ไม่สำเร็จ', 'สำเร็จ']);
  assert.ok(a.sheets['ผู้ใช้'].d[1][12] instanceof Date);         // เข้าใช้ล่าสุด
});

test('ตั้งรหัสผ่านใหม่ในชีต เก็บเป็น hash และลบข้อความที่พิมพ์', () => {
  const a = createAuth();
  a.edit(2, 9, 'Tooth-2026!');                                     // แถว 2 = รพ.ชัยภูมิ คอลัมน์ ตั้งรหัสผ่านใหม่
  const row = a.sheets['ผู้ใช้'].d[1];
  assert.equal(row[8], '');                                          // ข้อความที่พิมพ์ถูกลบ
  assert.match(String(row[9]), /^[0-9a-f]{64}$/);                   // hash
  assert.ok(String(row[10]).length >= 16);                          // salt
  assert.match(login(a, '10702', 'hos10702').error, /ไม่ถูกต้อง/);  // รหัสเริ่มต้นใช้ไม่ได้แล้ว
  const ok = login(a, '10702', 'Tooth-2026!');
  assert.equal(ok.ok, true);
  assert.equal(ok.data.user.defaultPassword, false);
  a.edit(3, 9, 'short');                                             // สั้นเกินไป
  assert.equal(a.sheets['ผู้ใช้'].d[2][9], '');
  assert.match(String(a.sheets['ผู้ใช้'].d[2][13]), /อย่างน้อย 8/);
});

test('ผู้ดูแลต้องตั้งรหัสก่อน และบัญชีที่ปิดเข้าไม่ได้', () => {
  const a = createAuth({ extraUsers: [admin('ปิด')] });
  const at = a.sheets['ผู้ใช้'].d.length;                            // แถวของ admin
  a.edit(at, 9, 'Region9-Admin');
  assert.match(login(a, 'admin-r9', 'Region9-Admin').error, /บัญชีถูกปิด/);
  a.sheets['ผู้ใช้'].d[at - 1][7] = 'ใช้งาน';
  const r = login(a, 'ADMIN-R9', 'Region9-Admin');                  // ไม่สนตัวพิมพ์เล็ก/ใหญ่ของชื่อผู้ใช้
  assert.equal(r.ok, true);
  assert.equal(r.data.user.type, 'เขต');
  assert.equal(r.data.user.email, 'r9@example.go.th');
});

test('จำกัดแอปที่ใช้ได้', () => {
  const a = createAuth({ extraUsers: [admin('ใช้งาน', 'other-app')] });
  const at = a.sheets['ผู้ใช้'].d.length;
  a.edit(at, 9, 'Region9-Admin');
  assert.match(login(a, 'admin-r9', 'Region9-Admin').error, /ไม่มีสิทธิ์ใช้แอปนี้/);
  assert.equal(login(a, 'admin-r9', 'Region9-Admin', 'other-app').ok, true);
});

test('ผิด 5 ครั้งล็อก 15 นาที', () => {
  const a = createAuth();
  for (let i = 0; i < 5; i++) login(a, '10702', 'wrong');
  assert.match(login(a, '10702', 'hos10702').error, /รอ 15 นาที/);
  delete a.cache['fail:10702'];                                      // หมดเวลาล็อก
  assert.equal(login(a, '10702', 'hos10702').ok, true);
});

const change = (a, username, oldPassword, newPassword, app = 'sap-dental') => a.post({ action: 'changePassword', key: 'auth-key', app, username, oldPassword, newPassword });

test('ผู้ใช้เปลี่ยนรหัสผ่านเองได้ เมื่อรู้รหัสเดิม', () => {
  const a = createAuth();
  const r = change(a, '10702', 'hos10702', 'Molar-2026!');
  assert.equal(r.ok, true);
  const row = a.sheets['ผู้ใช้'].d[1];
  assert.match(String(row[9]), /^[0-9a-f]{64}$/);
  assert.notEqual(String(row[9]), 'Molar-2026!');
  assert.match(String(row[13]), /เปลี่ยนรหัสผ่านเอง/);
  assert.match(login(a, '10702', 'hos10702').error, /ไม่ถูกต้อง/);
  const ok = login(a, '10702', 'Molar-2026!');
  assert.equal(ok.ok, true);
  assert.equal(ok.data.user.defaultPassword, false);
  assert.ok(a.sheets['บันทึกการเข้าใช้'].d.some(x => x[3] === 'เปลี่ยนรหัสผ่าน'));
});

test('เปลี่ยนรหัสผ่าน: ตรวจรหัสเดิมและความปลอดภัยของรหัสใหม่', () => {
  const a = createAuth();
  assert.match(change(a, '10702', 'wrong-old', 'Molar-2026!').error, /รหัสผ่านเดิมไม่ถูกต้อง/);
  assert.match(change(a, '10702', 'hos10702', 'short').error, /อย่างน้อย 8/);
  assert.match(change(a, '10702', 'hos10702', 'hos10702').error, /ไม่ซ้ำกับรหัสเดิม|รหัสเริ่มต้น/);
  assert.match(change(a, '10702', 'hos10702', 'HOS10702').error, /รหัสเริ่มต้น/);
  assert.equal(a.sheets['ผู้ใช้'].d[1][9], '');                      // ยังไม่ถูกเปลี่ยน
  for (let i = 0; i < 5; i++) change(a, '10703', 'nope', 'Molar-2026!');
  assert.match(login(a, '10703', 'hos10703').error, /รอ 15 นาที/);    // ผิดรหัสเดิมนับรวมกับการล็อก login
});
