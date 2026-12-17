# sap-dental

แบบประเมินตนเองศักยภาพบริการทันตกรรม (SAP) ของโรงพยาบาลในจังหวัดชัยภูมิ ตามมติ OHSP 23 พ.ค. 68

แต่ละโรงพยาบาลเห็นรายการงานตั้งแต่ระดับ S ถึงระดับเป้าหมายของตนเอง และติ๊กเฉพาะงานที่ยังทำไม่ได้ ระบบจะสรุปว่าผ่านเกณฑ์หรือไม่ ต้องพัฒนางานใด และรวมเป็นภาพรวมจังหวัด ข้อมูลทั้งหมดเก็บใน Google Sheet

## โครงสร้างระบบ

```
เบราว์เซอร์ของ รพ.
   │  https://sap-dental.<subdomain>.workers.dev
   ▼
Cloudflare Worker (src/worker.js)
   ├─ /            หน้าเว็บจาก public/
   └─ /api/*       ตรวจข้อมูล แล้วส่งต่อพร้อม API key (เก็บเป็น secret)
   ▼
Google Apps Script (apps-script/Code.gs)  ทำหน้าที่ API
   ▼
Google Sheet ฐานข้อมูล
```

หน้าเว็บไม่รู้ API key และไม่รู้ URL ของ Apps Script ส่วน Apps Script จะรับเฉพาะคำขอที่มี API key ตรงกับที่ตั้งไว้

| ไฟล์ | หน้าที่ |
|---|---|
| `src/worker.js` | Cloudflare Worker เสิร์ฟหน้าเว็บ และ `GET /api/init`, `POST /api/save` |
| `public/` | หน้าเว็บ (`index.html`, `css/app.css`, `js/app.js`) |
| `public/js/sap-evaluate.js` | ตรรกะประเมินเกณฑ์ SAP ต้องเหมือนกับใน `apps-script/Code.gs` ทุกตัวอักษร |
| `apps-script/Code.gs` | วางใน Apps Script อ่าน/เขียน Google Sheet ID `1CFwmAI1dmDTI7G3vL6EZQWBEqCAovBC4RamJf2DWKBA` (ตัวแปร `SHEET_ID`) และคำนวณผลซ้ำฝั่งเซิร์ฟเวอร์ |
| `apps-script/appsscript.json` | manifest (เขตเวลา Asia/Bangkok, เว็บแอปแบบทุกคน) |
| `data/master.json` | รายชื่อ รพ. ระดับเป้าหมาย และรายการงาน 110 ข้อ (ข้อมูลตั้งต้น) |
| `tools/build_sheet.py` | สร้างไฟล์ Google Sheet ฐานข้อมูลใหม่จาก `data/master.json` |
| `test/` | ชุดทดสอบ `npm test` (จำลอง Google Sheet และ Worker) |

## ติดตั้งครั้งแรก

### 1. Google Sheet และ Apps Script

1. เปิด [Google Sheet ฐานข้อมูล](https://docs.google.com/spreadsheets/d/1CFwmAI1dmDTI7G3vL6EZQWBEqCAovBC4RamJf2DWKBA/edit)
2. ส่วนขยาย > Apps Script (หรือสร้างโปรเจกต์แยกที่ script.google.com ก็ได้ เพราะสคริปต์เปิดชีตด้วย `SHEET_ID`)
3. ใน `Code.gs` ลบโค้ดเดิมทั้งหมด แล้ววางโค้ดจาก `apps-script/Code.gs` ถ้าเคยสร้างไฟล์ HTML ชื่อ `Index` ไว้ ให้ลบทิ้ง (ไม่ใช้แล้ว)
4. เลือกฟังก์ชัน `createApiKey` แล้วกด "เรียกใช้" อนุญาตสิทธิ์ จากนั้นคัดลอกค่า `API_KEY = ...` จาก "บันทึกการดำเนินการ"
5. ทำให้ใช้งานได้ > การทำให้ใช้งานได้รายการใหม่ > ประเภท **เว็บแอป**
   - เรียกใช้ในฐานะ: **ฉัน**
   - ผู้ที่มีสิทธิ์เข้าถึง: **ทุกคน**
6. คัดลอก URL ของเว็บแอป (ลงท้ายด้วย `/exec`)

ถ้าเคย Deploy ไว้แล้ว ให้ไปที่ จัดการการทำให้ใช้งานได้ > แก้ไข (ไอคอนดินสอ) > เวอร์ชัน: เวอร์ชันใหม่ > ทำให้ใช้งานได้ URL จะเหมือนเดิม

### 2. GitHub

```bash
git init
git add .
git commit -m "SAP dental self-assessment on Cloudflare Workers"
git branch -M main
git remote add origin https://github.com/nchotenin-tech/sap-dental.git
git push -u origin main
```

### 3. Cloudflare Workers

ใช้ Workers Builds เพื่อให้ deploy อัตโนมัติทุกครั้งที่ push

1. Cloudflare dashboard > Workers & Pages > Create > Import a repository
2. เชื่อม GitHub แล้วเลือก `nchotenin-tech/sap-dental`
3. Project name: `sap-dental` · Build command: เว้นว่าง · Deploy command: `npx wrangler deploy` แล้วกด Deploy
4. เมื่อ deploy ครั้งแรกเสร็จ ไปที่ Worker > Settings > Variables and Secrets > Add แล้วเลือกชนิด **Secret** ทั้ง 2 ตัว
   - `APPS_SCRIPT_URL` = URL จากข้อ 1.6
   - `API_KEY` = ค่าจากข้อ 1.4
5. เปิด `https://sap-dental.<subdomain>.workers.dev` แล้วส่งลิงก์ให้ทุก รพ.

ทางเลือกแบบใช้คำสั่งในเครื่อง:

```bash
npm install
npx wrangler login
npx wrangler secret put APPS_SCRIPT_URL
npx wrangler secret put API_KEY
npm run deploy
```

## ใช้งานประจำวัน

- **แก้ระดับเป้าหมาย / ตั้ง PIN ของ รพ.** แก้ในชีต `รพ` ได้ทันที ไม่ต้อง deploy ใหม่ (PIN ไม่บังคับ ถ้าใส่ รพ. ต้องกรอก PIN ก่อนบันทึก)
- **แก้ถ้อยคำงาน / ซ่อนงาน** แก้ในชีต `รายการงาน` (ตั้ง `ใช้งาน` = FALSE เพื่อซ่อน) ห้ามแก้ `item_id` ของงานที่มีผลบันทึกแล้ว
- **แก้เกณฑ์จำนวนสาขา / ทันตแพทย์** แก้ในชีต `เกณฑ์`
- **ดูผล** ในหน้าเว็บแท็บ "ภาพรวมจังหวัด" หรือในชีต `สรุปรายรพ`, `สรุปรายงาน`, `ตาราง_รพ_x_งาน`

## พัฒนาและทดสอบ

```bash
npm install
npm test                      # ทดสอบตรรกะ, Apps Script (จำลอง), Worker
cp .dev.vars.example .dev.vars   # ใส่ APPS_SCRIPT_URL และ API_KEY
npm run dev                   # http://localhost:8787
```

ถ้าแก้ฟังก์ชัน `sapEvaluate` ต้องแก้ทั้ง `apps-script/Code.gs` และ `public/js/sap-evaluate.js` ให้ตรงกัน `npm test` จะแจ้งถ้าไม่ตรง และต้องวาง `Code.gs` ใหม่ใน Apps Script แล้ว Deploy เวอร์ชันใหม่ด้วย

## API

| เส้นทาง | คำอธิบาย |
|---|---|
| `GET /api/init` | `{ok, data: {criteria, items, hospitals, records, loadedAt}}` ไม่ส่ง PIN ออกมา |
| `POST /api/save` | body `{code, status: "ร่าง"\|"ยืนยันแล้ว", ticks: [item_id], total, post, board, assessor, position, phone, pin}` |

ข้อผิดพลาดตอบเป็น `{ok: false, error}` พร้อม HTTP 400 (ข้อมูลผิดรูปแบบ), 422 (Apps Script ปฏิเสธ เช่น PIN ผิด), 502 (ติดต่อ Apps Script ไม่ได้)

## ที่มาของเกณฑ์

`FINAL_SAP dent มติ OHSP 23พค68 (V.ส่ง สบ.).xlsx` และรายชื่อ รพ. พร้อมระดับเป้าหมายจากสำนักงานสาธารณสุขจังหวัดชัยภูมิ
