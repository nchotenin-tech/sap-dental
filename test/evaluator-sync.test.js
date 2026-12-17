import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const extract = src => { const i = src.indexOf('function sapEvaluate('); return src.slice(i, src.indexOf('\n}\n', i) + 2); };

test('ตรรกะประเมินในหน้าเว็บตรงกับ Apps Script ทุกตัวอักษร', () => {
  const gs = extract(fs.readFileSync('apps-script/Code.gs', 'utf8'));
  const web = extract(fs.readFileSync('public/js/sap-evaluate.js', 'utf8'));
  assert.ok(gs.length > 1000);
  assert.equal(web, gs, 'แก้ sapEvaluate ที่ใดที่หนึ่งแล้ว ต้องคัดลอกไปอีกไฟล์ให้ตรงกัน');
});
