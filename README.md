# sap-dental

แบบประเมินตนเองศักยภาพบริการทันตกรรม (SAP) ของโรงพยาบาล 90 แห่งในเขตสุขภาพที่ 9 (ชัยภูมิ นครราชสีมา บุรีรัมย์ สุรินทร์) ตามมติ OHSP 23 พ.ค. 68

แต่ละโรงพยาบาล login แล้วเห็นรายการงานตั้งแต่ระดับ S ถึงระดับเป้าหมายของตนเอง ติ๊กเฉพาะงานที่ยังทำไม่ได้ ระบบสรุปว่าผ่านเกณฑ์หรือไม่และต้องพัฒนางานใด ผู้ดูแลจังหวัดและเขตดูภาพรวมได้ ข้อมูลทั้งหมดเก็บใน Google Sheet

## โครงสร้างระบบ

```
เบราว์เซอร์
   │  https://sap-dental.nchotenin.workers.dev
   ▼
Cloudflare Worker (src/worker.js)
   ├─ /                 หน้าเว็บจาก public/
   ├─ /api/login        ตรวจรหัสผ่านกับ Auth API ─────────► ทะเบียนผู้ใช้ เขตสุขภาพที่ 9 (Google Sheet + auth/Code.gs)
   └─ /api/init, save   ส่งต่อพร้อมข้อมูลผู้ใช้ที่ login ─► ฐานข้อมูล SAP (Google Sheet + apps-script/Code.gs)
```

- หน้าเว็บไม่รู้ API key, URL ของ Apps Script และรหัสผ่านที่เก็บไว้
- Worker ออก session cookie (HttpOnly, Secure, SameSite=Strict อายุ 12 ชม.) ลงลายเซ็นด้วย `SESSION_SECRET`
- Apps Script ของ SAP กรองข้อมูลตามสิทธิ์อีกชั้น ไม่เชื่อหน้าเว็บ

### สิทธิ์ตามประเภทผู้ใช้

| ประเภท | เห็นข้อมูล | บันทึกผล |
|---|---|---|
| รพ. | เฉพาะโรงพยาบาลตัวเอง | ได้ เฉพาะของตัวเอง |
| จังหวัด | ทุก รพ. ในจังหวัด | ไม่ได้ (ดูอย่างเดียว) |
| เขต | ทุก รพ. ในเขต | ไม่ได้ (ดูอย่างเดียว) |

### ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `src/worker.js` | Cloudflare Worker: หน้าเว็บ, login/logout, ส่งต่อคำขอไป Apps Script |
| `src/lib.js` | session token และการตรวจข้อมูล (แยกไฟล์เพราะ Cloudflare ห้าม named export ที่ไม่ใช่ handler ใน worker.js) |
| `public/` | หน้าเว็บ (`index.html`, `css/app.css`, `js/app.js`, `icons/`) |
| `public/js/sap-evaluate.js` | ตรรกะประเมินเกณฑ์ SAP ต้องเหมือนกับใน `apps-script/Code.gs` ทุกตัวอักษร |
| `auth/Code.gs` | Auth API วางใน Apps Script ของไฟล์ **ทะเบียนผู้ใช้ เขตสุขภาพที่ 9** ใช้ร่วมกับแอปอื่นได้ |
| `apps-script/Code.gs` | API ของฐานข้อมูล SAP (กรองสิทธิ์ บันทึกผล คำนวณผลซ้ำฝั่งเซิร์ฟเวอร์) |
| `data/master.json` | รพ. 90 แห่ง ระดับเป้าหมาย และรายการงาน 110 ข้อ |
| `data/r9-hospitals.csv` | รายชื่อ รพ. เขตสุขภาพที่ 9 ต้นฉบับ |
| `tools/build_sheet.py` | สร้างไฟล์ฐานข้อมูล SAP ใหม่จาก `data/master.json` |
| `tools/build_registry.py` | สร้างไฟล์ทะเบียนผู้ใช้ใหม่ |
| `public/data/hospitals.json` | รายชื่อ รพ. สำหรับ dropdown หน้า login (สร้างจาก `data/master.json` ด้วย `tools/build_login_list.py`) |
| `test/` | ชุดทดสอบ `npm test` (จำลอง Google Sheet, Auth API และ Worker) |

### Google Sheet

| ไฟล์ | ID |
|---|---|
| ทะเบียนผู้ใช้ เขตสุขภาพที่ 9 | `1dcCu3mGhNL0P30c__iqqrkgMYrlx-N39ZVquPYpmSd4` |
| SAP ทันตกรรม เขตสุขภาพที่ 9 - ฐานข้อมูล | `1k6HGwazjvJhVaMAVEMw3WVKT600DXNfEOtiseUzfLnw` |

ไฟล์เดิม 16 รพ. ของจังหวัดชัยภูมิ (`1CFwmAI1dmDTI7G3vL6EZQWBEqCAovBC4RamJf2DWKBA`) เลิกใช้แล้ว เก็บไว้อ้างอิงได้

## ติดตั้ง

### 1. Auth API (ไฟล์ทะเบียนผู้ใช้)

1. เปิดไฟล์ทะเบียนผู้ใช้ > ส่วนขยาย > Apps Script
2. วางโค้ดจาก `auth/Code.gs` แทนโค้ดเดิมทั้งหมด แล้วบันทึก
3. เรียกใช้ฟังก์ชัน `createApiKey` อนุญาตสิทธิ์ แล้วคัดลอกค่า `API_KEY = ...` จากบันทึกการดำเนินการ (ใช้เป็น `AUTH_API_KEY`)
4. ทำให้ใช้งานได้ > รายการใหม่ > เว็บแอป · เรียกใช้ในฐานะ **ฉัน** · ผู้มีสิทธิ์เข้าถึง **ทุกคน** แล้วคัดลอก URL (ใช้เป็น `AUTH_URL`)

### 2. SAP API (ไฟล์ฐานข้อมูล SAP)

ใช้โปรเจกต์ Apps Script เดิมได้ (สคริปต์เปิดชีตด้วย `SHEET_ID`)

1. วางโค้ดจาก `apps-script/Code.gs` แทนโค้ดเดิม แล้วบันทึก
2. จัดการการทำให้ใช้งานได้ > แก้ไข > เวอร์ชันใหม่ > ทำให้ใช้งานได้ (URL และ API_KEY เดิมใช้ต่อได้)

### 3. Cloudflare

Worker > Settings > Variables and Secrets ต้องมี Secret 5 ตัว

| Secret | ค่า |
|---|---|
| `APPS_SCRIPT_URL` | URL เว็บแอป SAP API (มีอยู่แล้ว) |
| `API_KEY` | API key ของ SAP API (มีอยู่แล้ว) |
| `AUTH_URL` | URL เว็บแอป Auth API จากข้อ 1.4 |
| `AUTH_API_KEY` | API key จากข้อ 1.3 |
| `SESSION_SECRET` | ข้อความสุ่มยาว 32 ตัวขึ้นไป ตั้งเองครั้งเดียว (เปลี่ยนเมื่อไรทุกคนต้อง login ใหม่) |

ถ้าขาดตัวใด `/api/*` จะตอบ 500 พร้อมชื่อ secret ที่ขาด

## ใช้งานประจำวัน

### บัญชีผู้ใช้ (ไฟล์ทะเบียนผู้ใช้ ชีต `ผู้ใช้`)

- **รพ.** หน้า login เลือกจังหวัด > โรงพยาบาล แล้วใส่รหัสผ่าน (username เบื้องหลังคือรหัสหน่วยบริการ) · รหัสผ่านเริ่มต้น = `hos` + รหัส (เช่น `hos10702`) ใช้ได้จนกว่าจะตั้งรหัสใหม่
- **ผู้ดูแล** หน้า login เลือก "ผู้ดูแลระบบ" ในช่องจังหวัด แล้วพิมพ์ชื่อผู้ใช้
- **เพิ่ม/แก้รายชื่อ รพ.** ต้องแก้ 3 ที่ให้ตรงกัน: ชีต `รพ` ของฐานข้อมูล SAP, ชีต `ผู้ใช้` ของทะเบียน และ `public/data/hospitals.json` (แก้ `data/master.json` แล้วรัน `python tools/build_login_list.py`)
- **ตั้ง/รีเซ็ตรหัสผ่าน** พิมพ์ในช่อง "ตั้งรหัสผ่านใหม่" (8 ตัวขึ้นไป) ระบบแปลงเป็น hash แล้วลบข้อความที่พิมพ์ทันที ลบค่าในช่อง `password_hash` เพื่อกลับไปใช้รหัสเริ่มต้น
- **ผู้ดูแล** `admin-r9` (เขต) และ `admin-<จังหวัด>` เริ่มต้นสถานะ "ปิด" และไม่มีรหัสเริ่มต้น ต้องตั้งรหัสผ่านและเปลี่ยนสถานะเป็น "ใช้งาน" ก่อน
- **ปิดบัญชี** เปลี่ยนสถานะเป็น "ปิด"
- **แอปที่ใช้ได้** `*` = ทุกแอป หรือระบุ เช่น `sap-dental`
- ใส่รหัสผ่านผิด 5 ครั้งติดกัน ล็อก 15 นาที · ดูประวัติในชีต `บันทึกการเข้าใช้`

### ฐานข้อมูล SAP

- **แก้ระดับเป้าหมาย** ชีต `รพ` คอลัมน์ C ได้ทันที ไม่ต้อง deploy
- **แก้ถ้อยคำงาน / ซ่อนงาน** ชีต `รายการงาน` (`ใช้งาน` = FALSE เพื่อซ่อน) ห้ามแก้ `item_id` ของงานที่มีผลบันทึกแล้ว
- **แก้เกณฑ์จำนวนสาขา / ทันตแพทย์** ชีต `เกณฑ์`
- **ดูผล** หน้าเว็บแท็บ "ภาพรวม" (กรองรายจังหวัดได้) หรือชีต `สรุปรายรพ`, `สรุปรายงาน`, `ตาราง_รพ_x_งาน`

## พัฒนาและทดสอบ

```bash
npm install
npm test          # ตรรกะประเมิน, Apps Script, Auth API, Worker (จำลองทั้งหมด)
cp .dev.vars.example .dev.vars   # ใส่ secret 5 ตัว
npm run dev       # http://localhost:8787 (ใช้ localhost ไม่ใช่ 127.0.0.1 เพราะ cookie เป็น Secure)
```

ถ้าแก้ `sapEvaluate` ต้องแก้ทั้ง `apps-script/Code.gs` และ `public/js/sap-evaluate.js` ให้ตรงกัน แล้ววาง Code.gs ใหม่และ Deploy เวอร์ชันใหม่

## API

| เส้นทาง | คำอธิบาย |
|---|---|
| `POST /api/login` | body `{username, password}` → `{user: {username, name, type, hcode, province, defaultPassword}}` + cookie |
| `POST /api/logout` | ลบ cookie |
| `GET /api/me` | ผู้ใช้ที่ login อยู่ |
| `GET /api/init` | `{criteria, items, hospitals, records, canEdit, loadedAt}` เฉพาะ รพ. ที่มีสิทธิ์เห็น |
| `POST /api/save` | body `{code, status: "ร่าง"\|"ยืนยันแล้ว", ticks: [item_id], total, post, board, assessor, position}` |

ข้อผิดพลาดตอบ `{ok: false, error}` พร้อม HTTP 400 (ข้อมูลผิดรูปแบบ), 401 (ยังไม่ login / รหัสผิด), 403 (ไม่มีสิทธิ์), 422 (Apps Script ปฏิเสธ), 502 (ติดต่อ Apps Script ไม่ได้)

Auth API (`auth/Code.gs`) รับ `POST {key, action: "login", app, username, password}` แอปอื่นในเขตเรียกใช้ทะเบียนเดียวกันได้โดยส่ง `app` เป็นชื่อแอปของตัวเอง

## ที่มาของเกณฑ์

`FINAL_SAP dent มติ OHSP 23พค68 (V.ส่ง สบ.).xlsx` และรายชื่อ รพ. เขตสุขภาพที่ 9 (`r9-hospital.csv`)
