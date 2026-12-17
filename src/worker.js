/**
 * Cloudflare Worker: แบบประเมินตนเอง SAP ทันตกรรม จ.ชัยภูมิ
 *
 *   /              หน้าเว็บ (ไฟล์ใน public/ เสิร์ฟผ่าน Workers Static Assets)
 *   GET  /api/init  ข้อมูลตั้งต้น + ผลที่บันทึกไว้
 *   POST /api/save  บันทึกผลประเมินของ 1 รพ.
 *
 * Worker ส่งต่อคำขอไปยัง Google Apps Script (ผูกกับ Google Sheet ฐานข้อมูล)
 * พร้อม API key ที่เก็บเป็น secret ฝั่ง Cloudflare หน้าเว็บจึงไม่เห็น key และไม่ต้องรู้ URL ของ Apps Script
 *
 * ต้องตั้งค่า secret 2 ตัวใน Cloudflare:
 *   APPS_SCRIPT_URL  URL เว็บแอปของ Apps Script (ลงท้าย /exec)
 *   API_KEY          ค่าเดียวกับ Script property API_KEY ใน Apps Script
 */

const MAX_BODY_BYTES = 64 * 1024;
const STATUSES = ['ร่าง', 'ยืนยันแล้ว'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, url);
    return env.ASSETS.fetch(request);
  }
};

async function handleApi(request, env, url) {
  if (!env.APPS_SCRIPT_URL || !env.API_KEY) {
    return json({ ok: false, error: 'ระบบยังไม่ได้ตั้งค่า APPS_SCRIPT_URL และ API_KEY ใน Cloudflare' }, 500);
  }

  let action, payload;
  if (url.pathname === '/api/init' && request.method === 'GET') {
    action = 'init';
  } else if (url.pathname === '/api/save' && request.method === 'POST') {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ ok: false, error: 'ข้อมูลที่ส่งมามีขนาดใหญ่เกินไป' }, 413);
    try { payload = JSON.parse(text); } catch { return json({ ok: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' }, 400); }
    const problem = validatePayload(payload);
    if (problem) return json({ ok: false, error: problem }, 400);
    action = 'save';
  } else {
    return json({ ok: false, error: 'ไม่พบ API นี้' }, 404);
  }

  let upstream;
  try {
    // Apps Script ตอบ POST ด้วย redirect 302 ไปยัง googleusercontent.com แล้วจึงได้ JSON
    upstream = await fetch(env.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, key: env.API_KEY, payload }),
      redirect: 'follow'
    });
  } catch {
    return json({ ok: false, error: 'ติดต่อ Google Apps Script ไม่ได้ ลองใหม่อีกครั้ง' }, 502);
  }

  const body = await upstream.text();
  let data;
  try { data = JSON.parse(body); } catch {
    return json({ ok: false, error: 'Apps Script ตอบกลับไม่ใช่ JSON: ตรวจสอบว่า APPS_SCRIPT_URL ลงท้าย /exec และ Deploy แบบ "ทุกคน"' }, 502);
  }
  return json(data, data.ok ? 200 : 422);
}

/** ตรวจรูปแบบข้อมูลก่อนส่งต่อ (Apps Script ตรวจเกณฑ์ PIN และความถูกต้องของงานซ้ำอีกชั้น) */
export function validatePayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'ไม่มีข้อมูลผลประเมิน';
  if (typeof p.code !== 'string' || !/^\w{1,12}$/.test(p.code)) return 'รหัสโรงพยาบาลไม่ถูกต้อง';
  if (!STATUSES.includes(p.status)) return 'สถานะต้องเป็น ร่าง หรือ ยืนยันแล้ว';
  if (!Array.isArray(p.ticks) || p.ticks.length > 300) return 'รายการงานไม่ถูกต้อง';
  if (p.ticks.some(t => typeof t !== 'string' || t.length > 40)) return 'รหัสงานไม่ถูกต้อง';
  for (const f of ['total', 'post', 'board']) {
    const v = p[f];
    if (v !== null && v !== undefined && !(Number.isInteger(v) && v >= 0 && v <= 999)) return 'จำนวนทันตแพทย์ต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป';
  }
  for (const f of ['assessor', 'position', 'phone', 'pin']) {
    const v = p[f];
    if (v !== null && v !== undefined && (typeof v !== 'string' || v.length > 200)) return 'ข้อมูลผู้ประเมินยาวเกินไป';
  }
  return '';
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}
