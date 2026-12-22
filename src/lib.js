/**
 * ค่าคงที่และฟังก์ชันที่ worker.js ใช้ แยกไฟล์ไว้เพราะ Cloudflare ถือว่า
 * ทุก named export ในไฟล์หลักเป็น entrypoint (export ค่าคงที่ในไฟล์หลักจะทำให้ Worker เริ่มไม่ได้)
 */

export const APP_ID = 'sap-dental';
export const COOKIE = 'sapd_session';
export const SESSION_SECONDS = 12 * 60 * 60;
export const MAX_BODY_BYTES = 64 * 1024;
export const STATUSES = ['ร่าง', 'ยืนยันแล้ว'];
export const TYPES = ['รพ.', 'จังหวัด', 'เขต'];

/* ------------------------------------------------------------ session token */

export const enc = new TextEncoder();
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const hmacKey = secret => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export async function sign(obj, secret) {
  const body = b64url(enc.encode(JSON.stringify(obj)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return body + '.' + b64url(sig);
}

export async function verify(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  let ok = false;
  try { ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64url(parts[1]), enc.encode(parts[0])); }
  catch { return null; }
  if (!ok) return null;
  let obj;
  try { obj = JSON.parse(new TextDecoder().decode(fromB64url(parts[0]))); } catch { return null; }
  if (!obj || typeof obj.exp !== 'number' || obj.exp < Date.now() / 1000 || !TYPES.includes(obj.t)) return null;
  return obj;
}

/** ตรวจรูปแบบข้อมูลก่อนส่งต่อ (Apps Script ตรวจสิทธิ์และงานที่ติ๊กซ้ำอีกชั้น) */
export function validatePayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'ไม่มีข้อมูลผลประเมิน';
  if (typeof p.code !== 'string' || !/^\w{1,12}$/.test(p.code)) return 'รหัสโรงพยาบาลไม่ถูกต้อง';
  if (!STATUSES.includes(p.status)) return 'สถานะต้องเป็น ร่าง หรือ ยืนยันแล้ว';
  if (!Array.isArray(p.ticks) || p.ticks.length > 300) return 'รายการงานไม่ถูกต้อง';
  if (p.ticks.some(t => typeof t !== 'string' || t.length > 40)) return 'รหัสงานไม่ถูกต้อง';
  if (p.extra !== undefined && (!Array.isArray(p.extra) || p.extra.length > 300 || p.extra.some(t => typeof t !== 'string' || t.length > 40)))
    return 'รายการงานระดับถัดไปไม่ถูกต้อง';
  for (const f of ['total', 'post', 'board']) {
    const v = p[f];
    if (v !== null && v !== undefined && !(Number.isInteger(v) && v >= 0 && v <= 999)) return 'จำนวนทันตแพทย์ต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป';
  }
  for (const f of ['assessor', 'position']) {
    const v = p[f];
    if (v !== null && v !== undefined && (typeof v !== 'string' || v.length > 200)) return 'ข้อมูลผู้ประเมินยาวเกินไป';
  }
  return '';
}
