// จำลอง Google Apps Script + Google Sheet ในหน่วยความจำ เพื่อทดสอบ apps-script/Code.gs
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const master = JSON.parse(fs.readFileSync(root + 'data/master.json', 'utf8'));
const LV = ['S', 'S+', 'A', 'A+', 'P', 'P+'];

class Sheet {
  constructor(rows) { this.d = rows.map(r => r.slice()); this.fmt = {}; }
  getLastRow() { for (let i = this.d.length - 1; i >= 0; i--) if (this.d[i].some(v => v !== '' && v != null)) return i + 1; return 0; }
  getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); }
  getMaxRows() { return 1000; }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
}
class Range {
  constructor(s, r, c, nr, nc) { Object.assign(this, { s, r, c, nr, nc }); }
  getValues() {
    const o = [];
    for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.s.d[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? '' : v); } o.push(row); }
    return o;
  }
  setValues(v) {
    if (v.length !== this.nr || v[0].length !== this.nc) throw new Error('setValues size mismatch');
    for (let i = 0; i < this.nr; i++) {
      const ri = this.r - 1 + i; while (this.s.d.length <= ri) this.s.d.push([]);
      for (let j = 0; j < this.nc; j++) {
        let val = v[i][j];
        const text = this.s.fmt[(ri + 1) + ':' + (this.c + j)] === '@';
        if (!text && typeof val === 'string' && /^\d+$/.test(val)) val = Number(val); // Sheets แปลงตัวเลขอัตโนมัติ
        this.s.d[ri][this.c - 1 + j] = val;
      }
    }
    return this;
  }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) { const row = this.s.d[this.r - 1 + i]; if (row) row[this.c - 1 + j] = ''; } return this; }
  setNumberFormat(f) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.s.fmt[(this.r + i) + ':' + (this.c + j)] = f; return this; }
}

export function createAppsScript({ apiKey = 'test-key', pins = {} } = {}) {
  const crit = [['S', 0, 7, 2, 0, 0], ['S+', 1, 7, 0, 2, 0], ['A', 2, 2, 0, 4, 0], ['A+', 3, 4, 0, 6, 2], ['P', 4, 4, 0, 8, 4], ['P+', 5, 4, 0, 10, 6]];
  const sheets = {
    'รพ': new Sheet([['hcode'], ...master.hospitals.map(h => [h.code, h.name, h.tgt, LV.indexOf(h.tgt), pins[h.code] || '', '', ''])]),
    'เกณฑ์': new Sheet([['ระดับ'], ...crit, [], ['ที่มา: FINAL_SAP dent'], ['ทันตแพทย์: นับรวม part-time'], ['ระดับ S และ S+ ใส่ 7']]), // แถวหมายเหตุเหมือนชีตจริง
    'รายการงาน': new Sheet([['item_id'], ...master.items.map(i => [i.id, i.cat, i.catName, i.group, i.lv, LV.indexOf(i.lv), i.text, true])]),
    'ผลประเมิน': new Sheet([new Array(24).fill('h')]),
    'งานที่ทำไม่ได้': new Sheet([new Array(12).fill('h')]),
    'ประวัติบันทึก': new Sheet([new Array(9).fill('h')])
  };
  const props = apiKey ? { API_KEY: apiKey } : {};
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: id => { if (id !== '1CFwmAI1dmDTI7G3vL6EZQWBEqCAovBC4RamJf2DWKBA') throw new Error('wrong sheet id ' + id); return { getSheetByName: n => sheets[n] || null }; }, getActiveSpreadsheet: () => { throw new Error('should open by id'); }, getUi: () => ({}) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType() { return this; }, getContent: () => s }) },
    Utilities: { getUuid: () => crypto.randomUUID() },
    Logger: { log() {} },
    Date, JSON, Math, Object, Array, String, Number, Error
  });
  vm.runInContext(fs.readFileSync(root + 'apps-script/Code.gs', 'utf8'), ctx);
  /** เรียก doPost เหมือน Worker ส่งมา แล้วคืน JSON ที่ Apps Script ตอบ */
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  return { ctx, sheets, props, post };
}
