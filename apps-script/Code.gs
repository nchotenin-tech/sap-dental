/**
 * แบบประเมินตนเอง SAP ทันตกรรม เขตสุขภาพที่ 9
 * Google Apps Script (ผูกกับ Google Sheet ฐานข้อมูล) ทำหน้าที่ API ให้เว็บบน Cloudflare Workers
 *
 * ชีตที่สคริปต์ใช้ (ห้ามเปลี่ยนชื่อชีตหรือลำดับคอลัมน์):
 *   รพ, เกณฑ์, รายการงาน      = ข้อมูลตั้งต้น (แก้ไขได้)
 *   ผลประเมิน, งานที่ทำไม่ได้, ประวัติบันทึก = สคริปต์เขียนให้อัตโนมัติ (ห้ามแก้ด้วยมือ)
 *   ทันตแพทย์เฉพาะทาง (ไม่บังคับ) = นำเข้า CSV จาก DentPS ทั้งไฟล์ (ไฟล์ > นำเข้า > แทนที่ชีตปัจจุบัน)
 *     ต้องมีคอลัมน์ hcode, specname, amountvalue · ใช้ edu_level, psstatus, is_board ถ้ามี
 *     ใส่วันที่ของข้อมูลได้ในคอลัมน์ชื่อ asof (แถวใดก็ได้)
 *
 * สิทธิ์ผู้ใช้มาจาก Cloudflare Worker (ตรวจ login กับ Auth API แล้ว) ในฟิลด์ auth = {username, type, hcode, province}
 *   รพ.     = เห็นและบันทึกได้เฉพาะ รพ. ของตัวเอง
 *   จังหวัด = ดูทุก รพ. ในจังหวัด (บันทึกไม่ได้)
 *   เขต     = ดูทุก รพ. (บันทึกไม่ได้)
 */

var SHEET = {
  HOSP: 'รพ',
  CRIT: 'เกณฑ์',
  ITEMS: 'รายการงาน',
  ASSESS: 'ผลประเมิน',
  GAPS: 'งานที่ทำไม่ได้',
  LOG: 'ประวัติบันทึก',
  SPEC: 'ทันตแพทย์เฉพาะทาง'   // ไม่บังคับ: นำเข้า hospital-specialist-summary.csv (DentPS) ทั้งไฟล์
};
var APP_TITLE = 'แบบประเมินตนเอง SAP ทันตกรรม เขตสุขภาพที่ 9';
var STATUS_DRAFT = 'ร่าง';
var STATUS_DONE = 'ยืนยันแล้ว';
var LEVELS = ['S', 'S+', 'A', 'A+', 'P', 'P+'];

/**
 * ช่วงทดลอง: บัญชี รพ. เห็นข้อมูลทั้งเขต เพื่อดู Dashboard และการส่งข้อมูล (บันทึกได้เฉพาะ รพ. ของตัวเองเหมือนเดิม)
 * เปลี่ยนเป็น false แล้ว Deploy เวอร์ชันใหม่ เมื่อต้องการให้ รพ. เห็นเฉพาะของตัวเอง
 */
var HOSPITAL_SEES_REGION = true;

/* --------------------------------------------------------------------- API */
/*
 * หน้าเว็บอยู่บน Cloudflare Workers ส่วนสคริปต์นี้ทำหน้าที่เป็น API อ่าน/เขียน Google Sheet
 * Worker เรียกด้วย POST {action, key, auth, payload}
 *   action = "init"  -> ข้อมูลตั้งต้นและผลที่บันทึกไว้
 *   action = "save"  -> บันทึกผลประเมินของ 1 รพ.
 * key ต้องตรงกับ Script property ชื่อ API_KEY (สร้างด้วยฟังก์ชัน createApiKey)
 */

function doPost(e) {
  return json_(function () {
    var body;
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
    catch (err) { throw new Error('รูปแบบคำขอไม่ถูกต้อง'); }
    checkKey_(body.key);
    if (body.action === 'init') return getInitData(body.auth);
    if (body.action === 'save') return saveAssessment(body.payload || {}, body.auth);
    throw new Error('ไม่รู้จักคำสั่ง ' + body.action);
  });
}

/** เปิด URL ของสคริปต์ในเบราว์เซอร์จะเห็นข้อความนี้ (หน้าเว็บจริงอยู่บน Cloudflare) */
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    ok: true, service: APP_TITLE, note: 'API สำหรับ Cloudflare Worker ใช้งานผ่าน POST เท่านั้น'
  })).setMimeType(ContentService.MimeType.JSON);
}

function json_(fn) {
  var out;
  try { out = { ok: true, data: fn() }; }
  catch (err) { out = { ok: false, error: String(err && err.message ? err.message : err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function checkKey_(key) {
  var expected = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!expected) throw new Error('ยังไม่ได้ตั้งค่า API_KEY ใน Apps Script (รันฟังก์ชัน createApiKey ก่อน)');
  if (String(key || '') !== expected) throw new Error('API key ไม่ถูกต้อง');
}

/** รันครั้งเดียวจากหน้า Apps Script: สร้าง API_KEY แล้วดูค่าใน "บันทึกการดำเนินการ" เพื่อนำไปใส่ใน Cloudflare */
function createApiKey() {
  var key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('API_KEY', key);
  Logger.log('API_KEY = ' + key);
  return key;
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SAP ทันตกรรม')
    .addItem('นำเข้าข้อมูลทันตแพทย์เฉพาะทาง (DentPS CSV)', 'showImportDentps')
    .addItem('ตรวจสอบโครงสร้างชีต', 'checkStructure')
    .addToUi();
}

/* ------------------------------------------------- นำเข้า DentPS (เมนู) */

var IMPORT_HTML_ = '<!DOCTYPE html><html><head><base target="_top"><style>' +
  'body{font-family:Sarabun,Arial,sans-serif;font-size:14px;margin:4px 2px;color:#15282e}' +
  'p{margin:0 0 10px}.s{color:#5b7079;font-size:12px}button{background:#0e7490;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer}' +
  'button[disabled]{opacity:.5}#msg{margin-top:12px;white-space:pre-line}.ok{color:#157a3d}.err{color:#b4212a}</style></head><body>' +
  '<p>เลือกไฟล์ <b>hospital-specialist-summary.csv</b> ที่ส่งออกจาก DentPS<br><span class="s">ข้อมูลในชีต "' + SHEET.SPEC + '" จะถูกแทนที่ทั้งหมด · วันที่ของข้อมูลใช้วันที่แก้ไขล่าสุดของไฟล์</span></p>' +
  '<input type="file" id="f" accept=".csv,text/csv"><p style="margin-top:14px"><button id="b" disabled>นำเข้า</button></p><div id="msg"></div>' +
  '<script>var f=document.getElementById("f"),b=document.getElementById("b"),m=document.getElementById("msg");' +
  'f.onchange=function(){b.disabled=!f.files.length;m.textContent="";};' +
  'b.onclick=function(){var file=f.files[0];if(!file)return;b.disabled=true;m.className="";m.textContent="กำลังนำเข้า…";' +
  'var r=new FileReader();r.onload=function(){google.script.run.withSuccessHandler(function(t){m.className="ok";m.textContent=t;})' +
  '.withFailureHandler(function(e){m.className="err";m.textContent="นำเข้าไม่สำเร็จ: "+(e&&e.message?e.message:e);b.disabled=false;})' +
  '.importDentps(r.result,file.lastModified||0);};r.readAsText(file,"UTF-8");};</script></body></html>';

function showImportDentps() {
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(IMPORT_HTML_).setWidth(460).setHeight(280), 'นำเข้าข้อมูลทันตแพทย์เฉพาะทาง (DentPS)');
}

/**
 * แทนที่ชีต "ทันตแพทย์เฉพาะทาง" ด้วยเนื้อหา CSV (เรียกจากหน้าต่างนำเข้า)
 * fileTime = วันที่แก้ไขล่าสุดของไฟล์ (ms) ใช้เป็นวันที่ของข้อมูลในคอลัมน์ asof
 */
function importDentps(csvText, fileTime) {
  var rows = Utilities.parseCsv(String(csvText || '').replace(/^\uFEFF/, ''))
    .filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
  if (rows.length < 2) throw new Error('ไฟล์ไม่มีข้อมูล');
  var head = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
  ['hcode', 'specname', 'amountvalue'].forEach(function (c) {
    if (head.indexOf(c) < 0) throw new Error('ไม่พบคอลัมน์ ' + c + ' (ต้องเป็นไฟล์ hospital-specialist-summary.csv)');
  });
  var width = head.length, a = head.indexOf('asof');
  if (a < 0) { rows[0].push('asof'); a = width; width++; }
  var asof = Utilities.formatDate(fileTime ? new Date(Number(fileTime)) : new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
  rows = rows.map(function (r, i) {
    var out = r.slice(0, width); while (out.length < width) out.push('');
    if (i > 0) out[a] = i === 1 ? asof : '';
    return out;
  });
  var ss = ss_(), sh = ss.getSheetByName(SHEET.SPEC) || ss.insertSheet(SHEET.SPEC);
  sh.clearContents();
  sh.getRange(1, head.indexOf('hcode') + 1, rows.length, 1).setNumberFormat('@');
  sh.getRange(1, 1, rows.length, width).setValues(rows);

  var all = {}; loadMaster_().hospitals.forEach(function (h) { all[h.code] = true; });
  var sp = loadSpecialists_(all), n = 0;
  Object.keys(sp.rows || {}).forEach(function (k) { sp.rows[k].forEach(function (r) { n += r.n; }); });
  return 'นำเข้าแล้ว ' + (rows.length - 1) + ' แถว · ข้อมูล ณ ' + asof +
    '\nตรงกับ รพ. ในระบบ ' + Object.keys(sp.rows || {}).length + ' แห่ง รวม ' + n + ' คน' +
    '\nเปิดหน้าเว็บแล้วกด "โหลดข้อมูลล่าสุด" เพื่อดูผล';
}

/* ------------------------------------------------------------- sheet helpers */

/** Google Sheet ฐานข้อมูล: เปิดด้วย ID เสมอ สคริปต์จึงใช้ได้ทั้งแบบผูกกับชีตและแบบแยกไฟล์ */
var SHEET_ID = '1k6HGwazjvJhVaMAVEMw3WVKT600DXNfEOtiseUzfLnw';

function ss_() {
  return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต "' + name + '" กรุณาอย่าเปลี่ยนชื่อชีต');
  return sh;
}

/** อ่านข้อมูลใต้แถวหัวตาราง (แถว 1) คืนเป็น array ของแถว */
function rows_(name) {
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues()
    .filter(function (r) { return String(r[0]).trim() !== ''; });
}

function str_(v) { return v === null || v === undefined ? '' : String(v).trim(); }

function num_(v) {
  if (v === '' || v === null || v === undefined) return null;
  var n = Number(v);
  return isNaN(n) ? null : Math.max(0, Math.floor(n));
}

function iso_(v) {
  if (v instanceof Date) return v.toISOString();
  return str_(v);
}

/* --------------------------------------------------------------- master data */

function loadMaster_() {
  // อ่านเฉพาะแถวที่มีทั้ง ระดับ และ rank เป็นตัวเลข (แถวหมายเหตุใต้ตารางจะถูกข้าม)
  var criteria = rows_(SHEET.CRIT).filter(function (r) {
    return str_(r[0]) !== '' && str_(r[1]) !== '' && isFinite(Number(r[1]));
  }).map(function (r) {
    return {
      level: str_(r[0]),
      rank: Number(r[1]),
      otherMin: Number(r[2]) || 0,
      total: Number(r[3]) || 0,
      post: Number(r[4]) || 0,
      board: Number(r[5]) || 0
    };
  }).sort(function (a, b) { return a.rank - b.rank; });
  criteria.forEach(function (c, i) {
    if (c.rank !== i) throw new Error('ชีตเกณฑ์: rank ต้องเรียง 0, 1, 2, … ไม่ซ้ำกัน (พบ ' + c.level + ' = ' + c.rank + ')');
  });

  var rankOf = {};
  criteria.forEach(function (c) { rankOf[c.level] = c.rank; });

  var items = rows_(SHEET.ITEMS)
    .filter(function (r) { return r[7] === true || str_(r[7]).toUpperCase() === 'TRUE'; })
    .map(function (r) {
      var lv = str_(r[4]);
      if (!(lv in rankOf)) throw new Error('รายการงาน ' + r[0] + ': ระดับ "' + lv + '" ไม่อยู่ในชีตเกณฑ์');
      return {
        id: str_(r[0]),
        cat: Number(r[1]),
        catName: str_(r[2]),
        group: str_(r[3]),
        lv: rankOf[lv],
        text: str_(r[6])
      };
    });

  var hospitals = rows_(SHEET.HOSP).map(function (r) {
    var lv = str_(r[2]);
    if (!(lv in rankOf)) throw new Error('รพ. ' + r[0] + ': ระดับเป้าหมาย "' + lv + '" ไม่อยู่ในชีตเกณฑ์');
    return {
      code: str_(r[0]),
      name: str_(r[1]),
      tgt: rankOf[lv],
      province: str_(r[4]),
      hosLevel: str_(r[5])
    };
  });

  return { criteria: criteria, items: items, hospitals: hospitals };
}

/** รพ. ที่ผู้ใช้คนนี้มีสิทธิ์เห็น */
function scope_(auth, hospitals) {
  if (!auth || !auth.type) throw new Error('ต้องเข้าสู่ระบบก่อน');
  if (auth.type === 'เขต') return hospitals;
  if (auth.type === 'จังหวัด') return hospitals.filter(function (h) { return h.province === str_(auth.province); });
  if (auth.type === 'รพ.') {
    var mine = hospitals.filter(function (h) { return h.code === str_(auth.hcode); });
    return HOSPITAL_SEES_REGION && mine.length ? hospitals : mine;
  }
  throw new Error('ประเภทผู้ใช้ไม่ถูกต้อง');
}

/** ข้อมูลสำหรับหน้าเว็บ เฉพาะ รพ. ที่ผู้ใช้มีสิทธิ์เห็น */
function getInitData(auth) {
  var m = loadMaster_();
  var visible = scope_(auth, m.hospitals);
  var allowed = {};
  visible.forEach(function (h) { allowed[h.code] = true; });
  var records = {};

  rows_(SHEET.ASSESS).forEach(function (r) {
    if (!allowed[str_(r[0])]) return;
    records[str_(r[0])] = {
      status: str_(r[4]),
      total: num_(r[14]), post: num_(r[15]), board: num_(r[16]),
      assessor: str_(r[18]), position: str_(r[19]),
      updatedAt: iso_(r[21]),
      confirmedAt: iso_(r[22]),
      saveCount: num_(r[23]) || 0,
      extra: str_(r[25]) ? str_(r[25]).split(/\s*,\s*/).filter(String) : [],
      ticks: []
    };
  });
  rows_(SHEET.GAPS).forEach(function (r) {
    var rec = records[str_(r[0])];
    if (rec) rec.ticks.push(str_(r[3]));
  });

  var spec = loadSpecialists_(allowed);
  return {
    title: APP_TITLE,
    specialists: spec.rows,
    specialistsAsOf: spec.asOf,
    criteria: m.criteria,
    items: m.items,
    hospitals: visible.map(function (h) {
      return { code: h.code, name: h.name, tgt: h.tgt, province: h.province, hosLevel: h.hosLevel };
    }),
    canEdit: auth.type === 'รพ.',
    myCode: auth.type === 'รพ.' ? str_(auth.hcode) : '',
    records: records,
    loadedAt: new Date().toISOString()
  };
}

/**
 * ทันตแพทย์เฉพาะทางจาก DentPS (ชีตไม่บังคับ) คืน {rows: {hcode: [{s, e, st, n, b}]} หรือ null, asOf}
 * s = specname, e = edu_level, st = psstatus, n = จำนวนคน, b = 1 ถ้ามีวุฒิบัตร (is_board ว่าง = 0)
 * ข้ามแถวที่ไม่มีสาขา และ รพ. ที่ผู้ใช้ไม่มีสิทธิ์เห็น · รพ. ที่ไม่มีในชีต = ไม่มีทันตแพทย์เฉพาะทาง
 */
function loadSpecialists_(allowed) {
  var sh = ss_().getSheetByName(SHEET.SPEC);
  if (!sh || sh.getLastRow() < 2) return { rows: null, asOf: '' };
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var head = v[0].map(function (x) { return str_(x).replace(/^\uFEFF/, '').toLowerCase(); });
  var c = { h: head.indexOf('hcode'), s: head.indexOf('specname'), e: head.indexOf('edu_level'), st: head.indexOf('psstatus'),
    n: head.indexOf('amountvalue'), b: head.indexOf('is_board'), a: head.indexOf('asof') };
  if (c.h < 0 || c.s < 0 || c.n < 0) throw new Error('ชีต "' + SHEET.SPEC + '" ต้องมีคอลัมน์ hcode, specname และ amountvalue');
  var out = {}, asOf = '';
  for (var i = 1; i < v.length; i++) {
    var r = v[i];
    if (c.a >= 0 && !asOf && str_(r[c.a])) asOf = iso_(r[c.a]);
    var h = str_(r[c.h]);
    if (/^\d{1,4}$/.test(h)) h = ('00000' + h).slice(-5);   // Sheets ตัดเลข 0 หน้ารหัส
    var sp = str_(r[c.s]), n = Number(r[c.n]) || 0;
    if (!h || !allowed[h] || !sp || n <= 0) continue;
    (out[h] = out[h] || []).push({
      s: sp, e: c.e >= 0 ? str_(r[c.e]) : '', st: c.st >= 0 ? str_(r[c.st]) : '', n: n,
      b: c.b >= 0 && Number(r[c.b]) === 1 ? 1 : 0
    });
  }
  return { rows: out, asOf: asOf };
}

/* ------------------------------------------------------------------- saving */

/**
 * บันทึกผลประเมินของ 1 รพ.
 * p    = {code, status:'ร่าง'|'ยืนยันแล้ว', ticks:[item_id], extra:[item_id], total, post, board, assessor, position}
 *        ticks = งานถึงระดับเป้าหมายที่ทำไม่ได้ · extra = งานระดับถัดไป (เป้าหมาย + 1) ที่ รพ. ทำได้ (ไม่บังคับ)
 * auth = ผู้ใช้ที่ login (ต้องเป็นประเภท รพ. และรหัสตรงกับ p.code)
 */
function saveAssessment(p, auth) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var m = loadMaster_();
    var code = str_(p && p.code);
    var h = m.hospitals.filter(function (x) { return x.code === code; })[0];
    if (!h) throw new Error('ไม่พบรหัสโรงพยาบาล ' + code);
    if (!auth || !auth.type) throw new Error('ต้องเข้าสู่ระบบก่อน');
    if (auth.type !== 'รพ.') throw new Error('บัญชีผู้ดูแลดูผลได้อย่างเดียว บันทึกแทน รพ. ไม่ได้');
    if (str_(auth.hcode) !== code) throw new Error('บันทึกได้เฉพาะผลประเมินของ รพ. ตัวเอง');

    var status = p.status === STATUS_DONE ? STATUS_DONE : STATUS_DRAFT;
    var dent = { total: num_(p.total), post: num_(p.post), board: num_(p.board) };
    if (status === STATUS_DONE) {
      if (dent.total === null || dent.post === null || dent.board === null)
        throw new Error('กรุณากรอกจำนวนทันตแพทย์ให้ครบทั้ง 3 ช่องก่อนยืนยัน (ไม่มีให้ใส่ 0)');
      if (!str_(p.assessor)) throw new Error('กรุณากรอกชื่อผู้ประเมินก่อนยืนยัน');
      if (dent.post > dent.total) throw new Error('จำนวนทันตแพทย์หลังปริญญามากกว่าทันตแพทย์ทั้งหมด กรุณาตรวจตัวเลข');
    }

    // รับเฉพาะ item ที่มีอยู่จริงและอยู่ในขอบเขตระดับเป้าหมาย
    var byId = {};
    m.items.forEach(function (it) { byId[it.id] = it; });
    var ticks = {};
    (p.ticks || []).forEach(function (id) {
      var it = byId[str_(id)];
      if (it && it.lv <= h.tgt) ticks[it.id] = true;
    });

    // งานระดับถัดไปที่ทำได้ (ไม่บังคับ): รับเฉพาะงานที่อยู่สูงกว่าเป้าหมาย 1 ระดับพอดี
    var extra = [];
    (p.extra || []).forEach(function (id) {
      var it = byId[str_(id)];
      if (it && it.lv === h.tgt + 1 && extra.indexOf(it) < 0) extra.push(it);
    });

    var res = sapEvaluate(h.tgt, ticks, dent, m.items, m.criteria);
    var now = new Date();
    var levelName = LEVELS[h.tgt] || m.criteria[h.tgt].level;
    var achieved = res.achieved < 0 ? 'ต่ำกว่าเกณฑ์ S' : m.criteria[res.achieved].level;
    var resultText = res.pass ? 'ผ่าน' : 'ไม่ผ่าน';

    var mustList = res.blocking.map(function (id) {
      var it = byId[id];
      return '[' + it.catName + ' ' + m.criteria[it.lv].level + '] ' + it.text;
    });
    if (!res.dentPass) mustList.push('[ทันตแพทย์] ' + res.dentGap.join(', '));
    if (!res.otherPass) mustList.push('[งานเฉพาะทางอื่น] ต้องทำได้ครบเพิ่มอีก ' + res.shortfall + ' สาขา');

    // ---- ผลประเมิน: 1 แถวต่อ รพ. (upsert)
    var shA = sheet_(SHEET.ASSESS);
    var aRows = shA.getLastRow() > 1 ? shA.getRange(2, 1, shA.getLastRow() - 1, 25).getValues() : [];
    var idx = -1;
    for (var i = 0; i < aRows.length; i++) if (str_(aRows[i][0]) === code) { idx = i; break; }
    var prev = idx >= 0 ? aRows[idx] : null;
    var firstConfirmed = prev && prev[22] ? prev[22] : '';
    if (status === STATUS_DONE && !firstConfirmed) firstConfirmed = now;
    var count = prev ? (Number(prev[23]) || 0) + 1 : 1;

    var aRow = [
      code, h.name, levelName, h.tgt, status, resultText, achieved,
      res.blocking.length + res.optional.length,
      res.blocking.length,
      res.basePass ? 'ผ่าน' : 'ไม่ผ่าน',
      res.mainCapable, res.otherSat, res.otherMin,
      res.dentPass ? 'ผ่าน' : 'ไม่ผ่าน',
      dent.total === null ? '' : dent.total,
      dent.post === null ? '' : dent.post,
      dent.board === null ? '' : dent.board,
      mustList.join('\n'),
      str_(p.assessor), str_(p.position), h.province,
      now, firstConfirmed, count, str_(auth.username),
      extra.map(function (it) { return it.id; }).join(', '),
      extra.map(function (it) { return '[' + it.catName + ' ' + m.criteria[it.lv].level + '] ' + it.text; }).join('\n')
    ];
    if (!str_(shA.getRange(1, 26).getValue())) shA.getRange(1, 26, 1, 2).setValues([['งานระดับถัดไปที่ทำได้ (รหัส)', 'งานระดับถัดไปที่ทำได้']]);
    var aAt = idx >= 0 ? idx + 2 : Math.max(shA.getLastRow(), 1) + 1;
    shA.getRange(aAt, 1).setNumberFormat('@');           // hcode เป็นข้อความเสมอ
    shA.getRange(aAt, 25).setNumberFormat('@');
    shA.getRange(aAt, 22, 1, 2).setNumberFormat('dd/mm/yyyy hh:mm');
    shA.getRange(aAt, 1, 1, aRow.length).setValues([aRow]);

    // ---- งานที่ทำไม่ได้: ลบของ รพ. นี้ทั้งหมด แล้วเขียนชุดใหม่
    var shG = sheet_(SHEET.GAPS);
    var GW = 13;
    var gLast = shG.getLastRow();
    var keep = gLast > 1 ? shG.getRange(2, 1, gLast - 1, GW).getValues()
      .filter(function (r) { return str_(r[0]) !== '' && str_(r[0]) !== code; }) : [];
    var blockSet = {};
    res.blocking.forEach(function (id) { blockSet[id] = true; });
    var add = m.items.filter(function (it) { return ticks[it.id]; }).map(function (it) {
      return [code, h.name, levelName, it.id, it.cat, it.catName, it.group,
        m.criteria[it.lv].level, it.text,
        blockSet[it.id] ? 'ต้องพัฒนา' : 'ไม่กระทบเกณฑ์', status, now, h.province];
    });
    var all = keep.concat(add);
    if (gLast > 1) shG.getRange(2, 1, gLast - 1, GW).clearContent();
    if (all.length) {
      shG.getRange(2, 1, all.length, 1).setNumberFormat('@');
      shG.getRange(2, 12, all.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
      shG.getRange(2, 1, all.length, GW).setValues(all);
    }

    // ---- ประวัติบันทึก (ต่อท้ายเสมอ)
    var shL = sheet_(SHEET.LOG);
    var lAt = Math.max(shL.getLastRow(), 1) + 1;
    shL.getRange(lAt, 1).setNumberFormat('dd/mm/yyyy hh:mm');
    shL.getRange(lAt, 2).setNumberFormat('@');
    shL.getRange(lAt, 10).setNumberFormat('@');
    shL.getRange(lAt, 1, 1, 10).setValues([[
      now, code, h.name, status === STATUS_DONE ? 'ยืนยัน' : 'บันทึกร่าง',
      str_(p.assessor), resultText, achieved,
      Object.keys(ticks).join(', '),
      [dent.total, dent.post, dent.board].map(function (v) { return v === null ? '-' : v; }).join(' / '),
      str_(auth.username)
    ]]);

    return { ok: true, status: status, savedAt: now.toISOString(), result: resultText, achieved: achieved };
  } finally {
    lock.releaseLock();
  }
}

/* -------------------------------------------------------------- evaluation */

/**
 * ประเมินผลตามเกณฑ์ SAP ต้องเหมือนกับ public/js/sap-evaluate.js ทุกตัวอักษร (npm test ตรวจให้) และห้ามเรียกฟังก์ชันภายนอก
 * ti       : rank ระดับเป้าหมาย (0=S … 5=P+)
 * ticks    : {item_id: true} งานที่ทำไม่ได้
 * dent     : {total, post, board}
 * items    : [{id, cat, catName, group, lv, text}]
 * criteria : [{level, rank, otherMin, total, post, board}] เรียงตาม rank
 */
function sapEvaluate(ti, ticks, dent, items, criteria) {
  var kind = function (g) {
    if (g === 'ปฐมภูมิ') return 'base';
    if (g === 'สาขาหลัก') return 'main';
    return 'other';
  };
  var cats = {}, order = [];
  items.forEach(function (it) {
    if (!cats[it.cat]) { cats[it.cat] = { cat: it.cat, name: it.catName, kind: kind(it.group), items: [] }; order.push(it.cat); }
    cats[it.cat].items.push(it);
  });
  order.sort(function (a, b) { return a - b; });
  var list = order.map(function (c) { return cats[c]; });
  var tickedUpTo = function (c, li) {
    return c.items.filter(function (it) { return it.lv <= li && ticks[it.id]; }).map(function (it) { return it.id; });
  };
  var d = { total: Number(dent.total) || 0, post: Number(dent.post) || 0, board: Number(dent.board) || 0 };
  var dentOk = function (li) {
    var c = criteria[li];
    return d.total >= c.total && d.post >= c.post && d.board >= c.board;
  };
  var check = function (li) {
    var base = true, mainCap = 0, mainN = 0, otherSat = 0;
    list.forEach(function (c) {
      var cap = tickedUpTo(c, li).length === 0;
      if (c.kind === 'base') { if (!cap) base = false; }
      else if (c.kind === 'main') { mainN++; if (cap) mainCap++; }
      else if (cap) otherSat++;
    });
    var otherN = list.filter(function (c) { return c.kind === 'other'; }).length;
    var otherMin = Math.min(criteria[li].otherMin, otherN);
    return { base: base, mainCap: mainCap, mainN: mainN, otherSat: otherSat, otherMin: otherMin,
      pass: base && mainCap === mainN && otherSat >= otherMin && dentOk(li) };
  };

  var t = check(ti);
  var otherPass = t.otherSat >= t.otherMin;
  var perCat = {}, blocking = [], optional = [], candidates = [];
  list.forEach(function (c) {
    var tk = tickedUpTo(c, ti);
    var shown = c.items.filter(function (it) { return it.lv <= ti; }).length;
    perCat[c.cat] = { name: c.name, kind: c.kind, shown: shown, ticked: tk, capable: tk.length === 0 };
    if (c.kind === 'other' && otherPass) optional = optional.concat(tk);
    else blocking = blocking.concat(tk);
    if (c.kind === 'other' && !otherPass && tk.length) candidates.push({ cat: c.cat, name: c.name, ticked: tk });
  });
  candidates.sort(function (a, b) { return a.ticked.length - b.ticked.length; });

  var cr = criteria[ti], dentGap = [];
  if (d.total < cr.total) dentGap.push('ทันตแพทย์รวม ' + d.total + '/' + cr.total + ' คน');
  if (d.post < cr.post) dentGap.push('หลังปริญญา ' + d.post + '/' + cr.post + ' คน');
  if (d.board < cr.board) dentGap.push('board ' + d.board + '/' + cr.board + ' สาขา');

  var achieved = -1;
  for (var li = 0; li <= ti; li++) if (check(li).pass) achieved = li;

  return {
    pass: t.pass, achieved: achieved,
    basePass: t.base, mainCapable: t.mainCap, mainTotal: t.mainN,
    otherSat: t.otherSat, otherMin: t.otherMin, otherPass: otherPass,
    shortfall: Math.max(0, t.otherMin - t.otherSat),
    dentPass: dentOk(ti), dentGap: dentGap,
    blocking: blocking, optional: optional, candidates: candidates, perCat: perCat
  };
}

/* ------------------------------------------------------------- maintenance */

/** เมนู: ตรวจว่าชีตและข้อมูลตั้งต้นครบ */
function checkStructure() {
  var msgs = [];
  [SHEET.HOSP, SHEET.CRIT, SHEET.ITEMS, SHEET.ASSESS, SHEET.GAPS, SHEET.LOG].forEach(function (n) {
    if (!ss_().getSheetByName(n)) msgs.push('ไม่พบชีต: ' + n);
  });
  if (!msgs.length) {
    try {
      var m = loadMaster_();
      msgs.push('โครงสร้างถูกต้อง');
      msgs.push('โรงพยาบาล ' + m.hospitals.length + ' แห่ง');
      msgs.push('รายการงานที่ใช้งาน ' + m.items.length + ' งาน');
      msgs.push('ระดับในชีตเกณฑ์ ' + m.criteria.length + ' ระดับ');
      var all = {}; m.hospitals.forEach(function (h) { all[h.code] = true; });
      var sp = loadSpecialists_(all);
      msgs.push(sp.rows ? 'ทันตแพทย์เฉพาะทาง (DentPS): ' + Object.keys(sp.rows).length + ' รพ.' + (sp.asOf ? ' ข้อมูล ณ ' + sp.asOf : '')
        : 'ยังไม่มีชีต "' + SHEET.SPEC + '" (ไม่บังคับ)');
    } catch (e) { msgs.push('ข้อผิดพลาด: ' + e.message); }
  }
  Logger.log(msgs.join('\n'));
  try { SpreadsheetApp.getUi().alert(msgs.join('\n')); }
  catch (e) { /* เรียกจากหน้าแก้ไขสคริปต์: ไม่มีหน้าต่างให้แสดง ดูผลใน "บันทึกการดำเนินการ" แทน */ }
}
