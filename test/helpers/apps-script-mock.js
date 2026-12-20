// จำลอง Google Apps Script + Google Sheet ในหน่วยความจำ เพื่อทดสอบ apps-script/Code.gs
import fs from 'node:fs';
import vm from 'node:vm';
import nodeCrypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const master = JSON.parse(fs.readFileSync(root + 'data/master.json', 'utf8'));
const LV = ['S', 'S+', 'A', 'A+', 'P', 'P+'];

class Sheet {
  constructor(rows) { this.d = rows.map(r => r.slice()); this.fmt = {}; }
  getLastRow() { for (let i = this.d.length - 1; i >= 0; i--) if (this.d[i].some(v => v !== '' && v != null)) return i + 1; return 0; }
  getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); }
  getMaxRows() { return 1000; }
  clearContents() { this.d = []; return this; }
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
  setValue(v) { return this.setValues([[v]]); }
  getValue() { return this.getValues()[0][0]; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) { const row = this.s.d[this.r - 1 + i]; if (row) row[this.c - 1 + j] = ''; } return this; }
  setNumberFormat(f) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.s.fmt[(this.r + i) + ':' + (this.c + j)] = f; return this; }
}

const CRIT = [['S', 0, 7, 2, 0, 0], ['S+', 1, 7, 0, 2, 0], ['A', 2, 2, 0, 4, 0], ['A+', 3, 4, 0, 6, 2], ['P', 4, 4, 0, 8, 4], ['P+', 5, 4, 0, 10, 6]];

function gasGlobals(sheets, props, extra = {}) {
  return vm.createContext({
    SpreadsheetApp: (() => { const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet([])) };
      return { openById: () => ss, getActiveSpreadsheet: () => ss, getUi: () => ({}) }; })(),
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {}, tryLock() { return true; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType() { return this; }, getContent: () => s }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      // เหมือน Apps Script: คืน byte แบบมีเครื่องหมาย (-128..127)
      computeDigest: (alg, v) => Array.from(nodeCrypto.createHash(alg).update(String(v), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      formatDate: (d, tz, fmt) => fmt === 'yyyy-MM-dd' ? new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10) : d.toISOString(),
      parseCsv: text => text.split(/\r?\n/).map(l => { const out = []; let cur = '', q = false;
        for (let i = 0; i < l.length; i++) { const c = l[i];
          if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
          else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
        out.push(cur); return out; })
    },
    Logger: { log() {} },
    Date, JSON, Math, Object, Array, String, Number, Error, isFinite,
    ...extra
  });
}
const postFn = ctx => body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());

/** Apps Script ของชีต SAP */
export function createAppsScript({ apiKey = 'test-key', specialists = null } = {}) {
  const sheets = {
    'รพ': new Sheet([['hcode'], ...master.hospitals.map(h => [h.code, h.name, h.tgt, LV.indexOf(h.tgt), h.province, h.hosLevel, ''])]),
    'เกณฑ์': new Sheet([['ระดับ'], ...CRIT, [], ['ที่มา: FINAL_SAP dent'], ['ทันตแพทย์: นับรวม part-time'], ['ระดับ S และ S+ ใส่ 7']]), // แถวหมายเหตุเหมือนชีตจริง
    'รายการงาน': new Sheet([['item_id'], ...master.items.map(i => [i.id, i.cat, i.catName, i.group, i.lv, LV.indexOf(i.lv), i.text, true])]),
    'ผลประเมิน': new Sheet([new Array(25).fill('h')]),
    'งานที่ทำไม่ได้': new Sheet([new Array(13).fill('h')]),
    'ประวัติบันทึก': new Sheet([new Array(10).fill('h')])
  };
  if (specialists) sheets['ทันตแพทย์เฉพาะทาง'] = new Sheet(specialists);
  const props = apiKey ? { API_KEY: apiKey } : {};
  const ctx = gasGlobals(sheets, props);
  vm.runInContext(fs.readFileSync(root + 'apps-script/Code.gs', 'utf8'), ctx);
  return { ctx, sheets, props, post: postFn(ctx) };
}

/** Auth API ของไฟล์ทะเบียนผู้ใช้ */
export function createAuth({ apiKey = 'auth-key', extraUsers = [] } = {}) {
  const users = master.hospitals.map(h => [h.code, h.name, 'รพ.', h.code, h.province, '', '*', 'ใช้งาน', '', '', '', '', '', '']);
  const sheets = {
    'ผู้ใช้': new Sheet([new Array(14).fill('h'), ...users, ...extraUsers]),
    'หน่วยบริการ': new Sheet([['รหัส']]),
    'บันทึกการเข้าใช้': new Sheet([new Array(5).fill('h')])
  };
  const props = apiKey ? { API_KEY: apiKey } : {};
  const store = {};
  const CacheService = { getScriptCache: () => ({ get: k => (k in store ? store[k] : null), put: (k, v) => { store[k] = v; }, remove: k => { delete store[k]; } }) };
  const ctx = gasGlobals(sheets, props, { CacheService });
  vm.runInContext(fs.readFileSync(root + 'auth/Code.gs', 'utf8'), ctx);
  /** จำลองการพิมพ์ค่าในชีต ผู้ใช้ แล้วให้ onEdit ทำงาน */
  const edit = (row, col, value) => {
    sheets['ผู้ใช้'].getRange(row, col).setValues([[value]]);
    const sh = sheets['ผู้ใช้'];
    ctx.onEdit({ range: { getSheet: () => ({ getName: () => 'ผู้ใช้', getRange: (r, c, nr, nc) => sh.getRange(r, c, nr, nc) }), getColumn: () => col, getNumColumns: () => 1, getRow: () => row, getNumRows: () => 1 } });
  };
  return { ctx, sheets, props, post: postFn(ctx), edit, cache: store };
}
