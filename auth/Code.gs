/**
 * Auth API: ทะเบียนผู้ใช้ เขตสุขภาพที่ 9
 * Google Apps Script ผูกกับ Google Sheet "ทะเบียนผู้ใช้ เขตสุขภาพที่ 9"
 *
 * แอปต่าง ๆ (เช่น Cloudflare Worker ของ sap-dental) เรียกด้วย POST JSON
 *   {action: "login", key, app, username, password}
 *   -> {ok: true, data: {user: {username, name, type, hcode, province, email, defaultPassword}}}
 *   -> {ok: false, error}
 *   {action: "changePassword", key, app, username, oldPassword, newPassword}
 *   -> {ok: true, data: {changedAt}} · ผู้ใช้เปลี่ยนรหัสผ่านของตัวเอง (ต้องรู้รหัสเดิม) ผิดรหัสเดิมนับรวมกับการล็อกของ login
 * key ต้องตรงกับ Script property API_KEY (สร้างด้วยฟังก์ชัน createApiKey)
 *
 * รหัสผ่าน
 *   - ช่อง password_hash ว่าง และมีรหัส รพ. = ใช้รหัสผ่านเริ่มต้น "hos" + รหัส รพ.
 *   - ตั้งรหัสใหม่: พิมพ์ในคอลัมน์ "ตั้งรหัสผ่านใหม่" ระบบแปลงเป็น hash แล้วลบข้อความที่พิมพ์ทันที
 *   - รีเซ็ตกลับเป็นค่าเริ่มต้น: ลบค่าในคอลัมน์ password_hash และ salt
 */

var SHEET_ID = '1dcCu3mGhNL0P30c__iqqrkgMYrlx-N39ZVquPYpmSd4';
var SHEET = { USERS: 'ผู้ใช้', UNITS: 'หน่วยบริการ', LOG: 'บันทึกการเข้าใช้' };
var TYPES = ['รพ.', 'จังหวัด', 'เขต'];
var HASH_ROUNDS = 1000;
var MAX_FAILS = 5;            // ผิดเกินนี้ล็อก
var LOCK_SECONDS = 15 * 60;   // 15 นาที

// คอลัมน์ในชีต ผู้ใช้ (เริ่มที่ 1)
var C = {
  USERNAME: 1, NAME: 2, TYPE: 3, HCODE: 4, PROVINCE: 5, EMAIL: 6, APPS: 7, STATUS: 8,
  NEW_PASSWORD: 9, HASH: 10, SALT: 11, PW_CHANGED: 12, LAST_LOGIN: 13, NOTE: 14
};
var NCOL = 14;

/* --------------------------------------------------------------------- API */

function doPost(e) {
  return json_(function () {
    var body;
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
    catch (err) { throw new Error('รูปแบบคำขอไม่ถูกต้อง'); }
    checkKey_(body.key);
    if (body.action === 'login') return login_(body);
    if (body.action === 'changePassword') return changePassword_(body);
    if (body.action === 'ping') return { service: 'auth-r9', time: new Date().toISOString() };
    throw new Error('ไม่รู้จักคำสั่ง ' + body.action);
  });
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    ok: true, service: 'Auth API เขตสุขภาพที่ 9', note: 'ใช้งานผ่าน POST เท่านั้น'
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
  if (!expected) throw new Error('ยังไม่ได้ตั้งค่า API_KEY ใน Auth API (รันฟังก์ชัน createApiKey ก่อน)');
  if (String(key || '') !== expected) throw new Error('API key ของ Auth API ไม่ถูกต้อง');
}

/** รันครั้งเดียว: สร้าง API_KEY แล้วดูค่าใน "บันทึกการดำเนินการ" เพื่อนำไปใส่ใน Cloudflare (AUTH_API_KEY) */
function createApiKey() {
  var key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('API_KEY', key);
  Logger.log('API_KEY = ' + key);
  return key;
}

/* ------------------------------------------------------------------- login */

/**
 * ตรวจชื่อผู้ใช้ + รหัสผ่าน + สิทธิ์ใช้แอป (ใช้ร่วมกันระหว่าง login และเปลี่ยนรหัสผ่าน)
 * สำเร็จคืน {sh, row, r} · ไม่สำเร็จ throw และนับครั้งที่ผิด (ผิดเกิน MAX_FAILS ล็อก 15 นาที)
 */
function verifyUser_(username, password, app, action) {
  var cache = CacheService.getScriptCache();
  var failKey = 'fail:' + username;
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_FAILS) {
    log_(username, app, 'ถูกล็อก', action);
    throw new Error('ใส่รหัสผ่านผิดเกิน ' + MAX_FAILS + ' ครั้ง กรุณารอ 15 นาทีแล้วลองใหม่');
  }

  var sh = sheet_(SHEET.USERS);
  var last = sh.getLastRow();
  var rows = last > 1 ? sh.getRange(2, 1, last - 1, NCOL).getValues() : [];
  var idx = -1;
  for (var i = 0; i < rows.length; i++) if (str_(rows[i][C.USERNAME - 1]).toLowerCase() === username) { idx = i; break; }
  var r = idx >= 0 ? rows[idx] : null;

  var reason = '';
  if (!r) reason = 'ไม่พบผู้ใช้';
  else if (str_(r[C.STATUS - 1]) !== 'ใช้งาน') reason = 'บัญชีถูกปิด';
  else if (!appAllowed_(r[C.APPS - 1], app)) reason = 'ไม่มีสิทธิ์ใช้แอปนี้';
  else if (TYPES.indexOf(str_(r[C.TYPE - 1])) < 0) reason = 'ประเภทผู้ใช้ไม่ถูกต้อง';
  else if (!passwordOk_(r, password)) reason = 'รหัสผ่านผิด';

  if (reason) {
    cache.put(failKey, String(fails + 1), LOCK_SECONDS);
    log_(username, app, 'ไม่สำเร็จ', action ? action + ': ' + reason : reason);
    // ไม่บอกว่าผิดที่ชื่อผู้ใช้หรือรหัสผ่าน ยกเว้นบัญชีที่ถูกปิดหรือไม่มีสิทธิ์ ซึ่งต้องติดต่อผู้ดูแล
    if (reason === 'บัญชีถูกปิด' || reason === 'ไม่มีสิทธิ์ใช้แอปนี้' || reason === 'ประเภทผู้ใช้ไม่ถูกต้อง')
      throw new Error(reason + ' กรุณาติดต่อผู้ดูแลระบบ');
    throw new Error(action ? 'รหัสผ่านเดิมไม่ถูกต้อง' : 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  cache.remove(failKey);
  return { sh: sh, row: idx + 2, r: r };
}

function login_(b) {
  var username = str_(b.username).toLowerCase();
  var password = String(b.password == null ? '' : b.password);
  var app = str_(b.app);
  if (!username || !password) throw new Error('กรอกชื่อผู้ใช้และรหัสผ่าน');
  if (!app) throw new Error('ไม่ระบุชื่อแอป');

  var u = verifyUser_(username, password, app, '');
  var r = u.r;
  u.sh.getRange(u.row, C.LAST_LOGIN).setValue(new Date());
  log_(username, app, 'สำเร็จ', '');
  return {
    user: {
      username: str_(r[C.USERNAME - 1]),
      name: str_(r[C.NAME - 1]),
      type: str_(r[C.TYPE - 1]),
      hcode: str_(r[C.HCODE - 1]),
      province: str_(r[C.PROVINCE - 1]),
      email: str_(r[C.EMAIL - 1]),
      defaultPassword: str_(r[C.HASH - 1]) === ''
    }
  };
}

/** ผู้ใช้เปลี่ยนรหัสผ่านของตัวเอง: ต้องรู้รหัสเดิม รหัสใหม่ 8–128 ตัวอักษร ไม่ใช่รหัสเริ่มต้นหรือชื่อผู้ใช้ */
function changePassword_(b) {
  var username = str_(b.username).toLowerCase();
  var oldPw = String(b.oldPassword == null ? '' : b.oldPassword);
  var newPw = String(b.newPassword == null ? '' : b.newPassword);
  var app = str_(b.app);
  if (!username || !oldPw || !newPw) throw new Error('กรอกรหัสผ่านเดิมและรหัสผ่านใหม่');
  if (!app) throw new Error('ไม่ระบุชื่อแอป');
  if (newPw.length < 8) throw new Error('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร');
  if (newPw.length > 128) throw new Error('รหัสผ่านใหม่ยาวเกินไป');

  var u = verifyUser_(username, oldPw, app, 'เปลี่ยนรหัสผ่าน');
  var hcode = str_(u.r[C.HCODE - 1]);
  if (newPw === oldPw) throw new Error('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
  if ((hcode && newPw.toLowerCase() === 'hos' + hcode.toLowerCase()) || newPw.toLowerCase() === username)
    throw new Error('รหัสผ่านใหม่ต้องไม่ใช่รหัสเริ่มต้นหรือชื่อผู้ใช้ ซึ่งคนอื่นเดาได้');

  var now = new Date();
  var salt = Utilities.getUuid().replace(/-/g, '');
  u.sh.getRange(u.row, C.HASH, 1, 3).setValues([[hashPassword_(salt, newPw), salt, now]]);
  u.sh.getRange(u.row, C.NOTE).setValue('ผู้ใช้เปลี่ยนรหัสผ่านเอง (' + Utilities.formatDate(now, 'Asia/Bangkok', 'dd/MM/yyyy HH:mm') + ')');
  log_(username, app, 'เปลี่ยนรหัสผ่าน', '');
  return { changedAt: now.toISOString() };
}

function passwordOk_(r, password) {
  var hash = str_(r[C.HASH - 1]);
  if (hash) return hashPassword_(str_(r[C.SALT - 1]), password) === hash;
  var hcode = str_(r[C.HCODE - 1]);
  return hcode !== '' && password === 'hos' + hcode;
}

function appAllowed_(apps, app) {
  var list = str_(apps).split(/[,\s]+/).filter(function (x) { return x; });
  return list.indexOf('*') >= 0 || list.indexOf(app) >= 0;
}

/** SHA-256 ซ้ำหลายรอบพร้อม salt (เก็บเป็น hex) */
function hashPassword_(salt, password) {
  var v = salt + ':' + password;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, v, Utilities.Charset.UTF_8);
    v = bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  }
  return v;
}

/* --------------------------------------------- ตั้งรหัสผ่านใหม่จากในชีต */

/**
 * simple trigger: พิมพ์รหัสผ่านในคอลัมน์ "ตั้งรหัสผ่านใหม่" (วางทีละหลายแถวได้)
 * ระบบบันทึกเป็น hash + salt แล้วลบข้อความที่พิมพ์ออก
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var sh = e.range.getSheet();
  if (sh.getName() !== SHEET.USERS) return;
  var c0 = e.range.getColumn(), c1 = c0 + e.range.getNumColumns() - 1;
  if (C.NEW_PASSWORD < c0 || C.NEW_PASSWORD > c1) return;
  var r0 = Math.max(2, e.range.getRow()), r1 = e.range.getRow() + e.range.getNumRows() - 1;
  if (r1 < r0) return;
  var vals = sh.getRange(r0, C.NEW_PASSWORD, r1 - r0 + 1, 1).getValues();
  var now = new Date();
  for (var i = 0; i < vals.length; i++) {
    var pw = String(vals[i][0] == null ? '' : vals[i][0]);
    if (pw === '') continue;
    var row = r0 + i;
    if (pw.length < 8) {
      sh.getRange(row, C.NEW_PASSWORD).setValue('');
      sh.getRange(row, C.NOTE).setValue('ตั้งรหัสผ่านไม่สำเร็จ: ต้องยาวอย่างน้อย 8 ตัวอักษร (' + Utilities.formatDate(now, 'Asia/Bangkok', 'dd/MM/yyyy HH:mm') + ')');
      continue;
    }
    var salt = Utilities.getUuid().replace(/-/g, '');
    sh.getRange(row, C.HASH, 1, 3).setValues([[hashPassword_(salt, pw), salt, now]]);
    sh.getRange(row, C.NEW_PASSWORD).setValue('');
  }
}

/* ----------------------------------------------------------------- helpers */

function ss_() {
  return SHEET_ID && SHEET_ID.indexOf('__') !== 0 ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต "' + name + '"');
  return sh;
}

function str_(v) { return v === null || v === undefined ? '' : String(v).trim(); }

function log_(username, app, result, note) {
  try {
    var sh = sheet_(SHEET.LOG);
    var at = Math.max(sh.getLastRow(), 1) + 1;
    sh.getRange(at, 2).setNumberFormat('@');
    sh.getRange(at, 1, 1, 5).setValues([[new Date(), username, app, result, note]]);
  } catch (e) { /* การบันทึก log ล้มเหลวไม่ควรทำให้ login ล้มเหลว */ }
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ทะเบียนผู้ใช้')
    .addItem('ตรวจสอบโครงสร้างชีต', 'checkStructure')
    .addToUi();
}

function checkStructure() {
  var msgs = [];
  [SHEET.USERS, SHEET.UNITS, SHEET.LOG].forEach(function (n) { if (!ss_().getSheetByName(n)) msgs.push('ไม่พบชีต: ' + n); });
  if (!msgs.length) {
    var sh = sheet_(SHEET.USERS), n = Math.max(0, sh.getLastRow() - 1);
    var rows = n ? sh.getRange(2, 1, n, NCOL).getValues() : [];
    var active = rows.filter(function (r) { return str_(r[C.STATUS - 1]) === 'ใช้งาน'; }).length;
    var custom = rows.filter(function (r) { return str_(r[C.HASH - 1]) !== ''; }).length;
    msgs.push('โครงสร้างถูกต้อง', 'ผู้ใช้ทั้งหมด ' + rows.length + ' บัญชี (ใช้งาน ' + active + ')', 'ตั้งรหัสผ่านเองแล้ว ' + custom + ' บัญชี');
    msgs.push(PropertiesService.getScriptProperties().getProperty('API_KEY') ? 'มี API_KEY แล้ว' : 'ยังไม่มี API_KEY: รันฟังก์ชัน createApiKey');
  }
  SpreadsheetApp.getUi().alert(msgs.join('\n'));
}
