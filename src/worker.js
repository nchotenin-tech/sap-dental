/**
 * Cloudflare Worker: แบบประเมินตนเอง SAP ทันตกรรม เขตสุขภาพที่ 9
 *
 *   /                 หน้าเว็บ (ไฟล์ใน public/ เสิร์ฟผ่าน Workers Static Assets)
 *   POST /api/login   ตรวจชื่อผู้ใช้/รหัสผ่านกับ Auth API แล้วออก session cookie
 *   POST /api/logout  ลบ session cookie
 *   GET  /api/me      ผู้ใช้ที่ login อยู่
 *   POST /api/password เปลี่ยนรหัสผ่านของผู้ใช้ที่ login อยู่ (ต้องใส่รหัสเดิม)
 *   GET  /api/init    ข้อมูลตั้งต้น + ผลที่บันทึกไว้ (เฉพาะ รพ. ที่ผู้ใช้มีสิทธิ์เห็น)
 *   POST /api/save    บันทึกผลประเมิน (เฉพาะผู้ใช้ประเภท รพ. และเฉพาะ รพ. ของตัวเอง)
 *
 * Secret ที่ต้องตั้งใน Cloudflare
 *   APPS_SCRIPT_URL  URL เว็บแอป Apps Script ของชีต SAP (ลงท้าย /exec)
 *   API_KEY          Script property API_KEY ของ Apps Script ชีต SAP
 *   AUTH_URL         URL เว็บแอป Auth API ของไฟล์ทะเบียนผู้ใช้ (ลงท้าย /exec)
 *   AUTH_API_KEY     Script property API_KEY ของ Auth API
 *   SESSION_SECRET   ข้อความสุ่มยาว ๆ สำหรับลงลายเซ็น session (ตั้งเองครั้งเดียว)
 */

import { APP_ID, COOKIE, SESSION_SECONDS, MAX_BODY_BYTES, TYPES, enc, sign, verify, validatePayload } from './lib.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await handleApi(request, env, url); }
      catch (e) { return json({ ok: false, error: 'เกิดข้อผิดพลาดในระบบ ลองใหม่อีกครั้ง' }, 500); }
    }
    return env.ASSETS.fetch(request);
  }
};

async function handleApi(request, env, url) {
  const missing = ['APPS_SCRIPT_URL', 'API_KEY', 'AUTH_URL', 'AUTH_API_KEY', 'SESSION_SECRET'].filter(k => !env[k]);
  if (missing.length) return json({ ok: false, error: 'ระบบยังไม่ได้ตั้งค่า ' + missing.join(', ') + ' ใน Cloudflare' }, 500);

  // กันการส่งฟอร์มข้ามเว็บ: POST ต้องมาจากโดเมนเดียวกัน
  if (request.method === 'POST') {
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return json({ ok: false, error: 'คำขอไม่ได้มาจากหน้าเว็บของระบบ' }, 403);
  }

  const path = url.pathname;
  if (path === '/api/login' && request.method === 'POST') return login(request, env);
  if (path === '/api/logout' && request.method === 'POST') return json({ ok: true, data: {} }, 200, clearCookie());

  const user = await readSession(request, env);
  if (path === '/api/me' && request.method === 'GET') {
    return user ? json({ ok: true, data: { user: publicUser(user) } }) : json({ ok: false, error: 'กรุณาเข้าสู่ระบบ' }, 401);
  }
  if (path !== '/api/init' && path !== '/api/save' && path !== '/api/password') return json({ ok: false, error: 'ไม่พบ API นี้' }, 404);
  if (!user) return json({ ok: false, error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' }, 401, clearCookie());
  if (path === '/api/password' && request.method === 'POST') return changePassword(request, env, user);

  const auth = { username: user.u, type: user.t, hcode: user.h, province: user.p };
  if (path === '/api/init' && request.method === 'GET') {
    return relay(await callScript(env.APPS_SCRIPT_URL, { action: 'init', key: env.API_KEY, auth }));
  }
  if (path === '/api/save' && request.method === 'POST') {
    const parsed = await readJson(request);
    if (parsed.error) return parsed.error;
    const payload = parsed.value;
    const problem = validatePayload(payload);
    if (problem) return json({ ok: false, error: problem }, 400);
    if (user.t !== 'รพ.') return json({ ok: false, error: 'บัญชีผู้ดูแลดูผลได้อย่างเดียว บันทึกแทน รพ. ไม่ได้' }, 403);
    if (payload.code !== user.h) return json({ ok: false, error: 'บันทึกได้เฉพาะผลประเมินของ รพ. ตัวเอง' }, 403);
    return relay(await callScript(env.APPS_SCRIPT_URL, { action: 'save', key: env.API_KEY, auth, payload }));
  }
  return json({ ok: false, error: 'ไม่พบ API นี้' }, 404);
}

async function login(request, env) {
  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  const { username, password } = parsed.value || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password)
    return json({ ok: false, error: 'กรอกชื่อผู้ใช้และรหัสผ่าน' }, 400);
  if (username.length > 64 || password.length > 128) return json({ ok: false, error: 'ชื่อผู้ใช้หรือรหัสผ่านยาวเกินไป' }, 400);

  const r = await callScript(env.AUTH_URL, { action: 'login', key: env.AUTH_API_KEY, app: APP_ID, username: username.trim(), password });
  if (r.status) return relay(r);                       // ติดต่อ Auth API ไม่ได้
  if (!r.data.ok) return json({ ok: false, error: r.data.error || 'เข้าสู่ระบบไม่สำเร็จ' }, 401);
  const u = r.data.data && r.data.data.user;
  if (!u || !TYPES.includes(u.type) || (u.type === 'รพ.' && !u.hcode) || (u.type === 'จังหวัด' && !u.province))
    return json({ ok: false, error: 'ข้อมูลบัญชีไม่ครบ (ประเภท รหัส รพ. หรือจังหวัด) กรุณาติดต่อผู้ดูแลระบบ' }, 403);

  const session = {
    u: String(u.username), n: String(u.name || u.username), t: u.type, h: String(u.hcode || ''), p: String(u.province || ''),
    d: !!u.defaultPassword, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  };
  const token = await sign(session, env.SESSION_SECRET);
  return json({ ok: true, data: { user: publicUser(session) } }, 200,
    `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`);
}

async function changePassword(request, env, user) {
  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  const { oldPassword, newPassword } = parsed.value || {};
  if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || !oldPassword || !newPassword)
    return json({ ok: false, error: 'กรอกรหัสผ่านเดิมและรหัสผ่านใหม่' }, 400);
  if (oldPassword.length > 128 || newPassword.length > 128) return json({ ok: false, error: 'รหัสผ่านยาวเกินไป' }, 400);
  // ชื่อผู้ใช้มาจาก session เสมอ ไม่รับจากหน้าเว็บ จึงเปลี่ยนรหัสของคนอื่นไม่ได้
  const r = await callScript(env.AUTH_URL, { action: 'changePassword', key: env.AUTH_API_KEY, app: APP_ID, username: user.u, oldPassword, newPassword });
  if (r.status) return relay(r);
  if (!r.data.ok) return json({ ok: false, error: r.data.error || 'เปลี่ยนรหัสผ่านไม่สำเร็จ' }, 422);
  const session = { ...user, d: false, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS };
  const token = await sign(session, env.SESSION_SECRET);
  return json({ ok: true, data: { user: publicUser(session) } }, 200,
    `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`);
}

function publicUser(s) {
  return { username: s.u, name: s.n, type: s.t, hcode: s.h, province: s.p, defaultPassword: !!s.d };
}


async function readSession(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const m = cookie.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  return m ? verify(m[1], env.SESSION_SECRET) : null;
}

function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

/* ------------------------------------------------------------- Apps Script */

/** เรียก Apps Script: คืน {data} เมื่อได้ JSON หรือ {status, data:{ok:false,error}} เมื่อติดต่อไม่ได้ */
async function callScript(scriptUrl, body) {
  let res;
  try {
    // Apps Script ตอบ POST ด้วย redirect 302 ไปยัง googleusercontent.com แล้วจึงได้ JSON
    res = await fetch(scriptUrl, {
      method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body), redirect: 'follow'
    });
  } catch {
    return { status: 502, data: { ok: false, error: 'ติดต่อ Google Apps Script ไม่ได้ ลองใหม่อีกครั้ง' } };
  }
  const text = await res.text();
  try { return { data: JSON.parse(text) }; } catch {
    return { status: 502, data: { ok: false, error: 'Apps Script ตอบกลับไม่ใช่ JSON: ตรวจสอบว่า URL ลงท้าย /exec และ Deploy แบบ "ทุกคน" เป็นเวอร์ชันล่าสุด' } };
  }
}

function relay(r) {
  if (r.status) return json(r.data, r.status);
  return json(r.data, r.data.ok ? 200 : 422);
}

async function readJson(request) {
  const text = await request.text();
  if (enc.encode(text).length > MAX_BODY_BYTES) return { error: json({ ok: false, error: 'ข้อมูลที่ส่งมามีขนาดใหญ่เกินไป' }, 413) };
  try { return { value: JSON.parse(text) }; } catch { return { error: json({ ok: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' }, 400) }; }
}


function json(obj, status = 200, setCookie) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (setCookie) headers['set-cookie'] = setCookie;
  return new Response(JSON.stringify(obj), { status, headers });
}
