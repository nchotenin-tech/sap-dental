import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('รายชื่อ รพ. หน้า login ตรงกับ data/master.json', () => {
  const master = JSON.parse(readFileSync(new URL('../data/master.json', import.meta.url), 'utf8')).hospitals;
  const list = JSON.parse(readFileSync(new URL('../public/data/hospitals.json', import.meta.url), 'utf8'));
  assert.deepEqual(list, master.map(h => ({ c: h.code, n: h.name, p: h.province })),
    'แก้รายชื่อ รพ. แล้วต้องสร้าง public/data/hospitals.json ใหม่ด้วย tools/build_login_list.py');
});
