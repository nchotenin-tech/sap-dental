# -*- coding: utf-8 -*-
"""สร้างไฟล์ "ทะเบียนผู้ใช้ เขตสุขภาพที่ 9" (.xlsx) แล้วอัปโหลดขึ้น Google Drive ให้แปลงเป็น Google Sheet
usage: python tools/build_registry.py out.xlsx
"""
import json, os, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule

OUT = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
HOSP = json.load(open(os.path.join(ROOT, "data", "master.json"), encoding="utf-8"))["hospitals"]
PROVINCES = ["ชัยภูมิ", "นครราชสีมา", "บุรีรัมย์", "สุรินทร์"]

FONT = "Sarabun"
def f(sz=10, b=False, c="1F2D33"): return Font(name=FONT, size=sz, bold=b, color=c)
thin = Side(style="thin", color="D0DADE"); BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
H_EDIT = PatternFill("solid", fgColor="0E7490"); H_AUTO = PatternFill("solid", fgColor="5B6B73")
INPUT = PatternFill("solid", fgColor="FFF6D5"); LOCKED = PatternFill("solid", fgColor="EEF1F2")
CEN = Alignment(horizontal="center", vertical="center", wrap_text=True)

def header(ws, cols, fills):
    for i, (t, fill) in enumerate(zip(cols, fills), 1):
        c = ws.cell(1, i, t); c.font = f(10, True, "FFFFFF"); c.fill = fill; c.alignment = CEN; c.border = BOX
    ws.row_dimensions[1].height = 36
    ws.freeze_panes = "B2"

wb = Workbook(); wb.remove(wb.active)

# ---------------------------------------------------------------- คำอธิบาย
ws = wb.create_sheet("คำอธิบาย")
ws["A1"] = "ทะเบียนผู้ใช้ เขตสุขภาพที่ 9"; ws["A1"].font = f(14, True, "0A5566")
notes = [
    ("ใช้ทำอะไร", "บัญชีผู้ใช้กลางของแอปในเขตสุขภาพที่ 9 แอปตรวจรหัสผ่านผ่าน Auth API (Apps Script ของไฟล์นี้) ไม่อ่านชีตนี้โดยตรง แชร์ไฟล์นี้เฉพาะผู้ดูแลระบบ"),
    ("ผู้ใช้ รพ.", "username = รหัส รพ. · รหัสผ่านเริ่มต้น = hos + รหัส รพ. (เช่น hos10702) ใช้ได้เมื่อช่อง password_hash ว่าง"),
    ("ตั้งรหัสผ่านใหม่", "พิมพ์รหัสผ่าน (อย่างน้อย 8 ตัวอักษร) ในคอลัมน์ ตั้งรหัสผ่านใหม่ ระบบแปลงเป็น hash แล้วลบข้อความที่พิมพ์ทันที ประวัติการแก้ไขของ Google Sheet ยังเห็นข้อความที่พิมพ์ จึงต้องจำกัดคนที่แก้ไฟล์นี้ได้"),
    ("รีเซ็ตรหัสผ่าน", "ลบค่าในคอลัมน์ password_hash และ salt ของแถวนั้น ผู้ใช้ รพ. จะกลับไปใช้รหัสผ่านเริ่มต้น"),
    ("ประเภทผู้ใช้", "รพ. = ประเมินและแก้ได้เฉพาะ รพ. ของตัวเอง · จังหวัด = ดูภาพรวมทุก รพ. ในจังหวัด (ใส่ชื่อจังหวัด) · เขต = ดูภาพรวมทั้งเขต"),
    ("บัญชีผู้ดูแล", "แถว admin-... สร้างไว้ให้แต่ยังปิดอยู่ ตั้งรหัสผ่านใหม่ก่อน แล้วเปลี่ยนสถานะเป็น ใช้งาน เพิ่มบัญชีใหม่ได้โดยต่อท้ายตาราง"),
    ("แอปที่ใช้ได้", "* = ทุกแอป หรือระบุชื่อแอปคั่นด้วยจุลภาค เช่น sap-dental"),
    ("สถานะ", "ใช้งาน หรือ ปิด (ปิด = login ไม่ได้)"),
    ("ล็อกบัญชี", "ใส่รหัสผ่านผิด 5 ครั้งติดกัน ระบบล็อกบัญชีนั้น 15 นาที"),
    ("ห้ามแก้", "ชื่อชีต ลำดับคอลัมน์ และคอลัมน์สีเทา (password_hash, salt, เปลี่ยนรหัสล่าสุด, เข้าใช้ล่าสุด)"),
    ("ที่มาข้อมูล", "หน่วยบริการ 90 แห่งจาก r9-hospital.csv (ผู้ใช้จัดให้)"),
]
for i, (a, b) in enumerate(notes, 3):
    ws.cell(i, 1, a).font = f(10, True); ws.cell(i, 2, b).font = f(10); ws.cell(i, 2).alignment = Alignment(wrap_text=True, vertical="top")
ws.column_dimensions["A"].width = 18; ws.column_dimensions["B"].width = 110

# ---------------------------------------------------------------- ผู้ใช้
ws = wb.create_sheet("ผู้ใช้")
cols = ["username", "ชื่อที่แสดง", "ประเภท", "รหัส รพ.", "จังหวัด", "อีเมล", "แอปที่ใช้ได้", "สถานะ",
        "ตั้งรหัสผ่านใหม่", "password_hash", "salt", "เปลี่ยนรหัสล่าสุด", "เข้าใช้ล่าสุด", "หมายเหตุ"]
fills = [H_EDIT] * 9 + [H_AUTO] * 4 + [H_EDIT]
header(ws, cols, fills)
admins = [("admin-r9", "ผู้ดูแลเขตสุขภาพที่ 9", "เขต", "")] + \
         [("admin-" + slug, "ผู้ดูแลจังหวัด" + p, "จังหวัด", p) for slug, p in
          [("chaiyaphum", "ชัยภูมิ"), ("nakhonratchasima", "นครราชสีมา"), ("buriram", "บุรีรัมย์"), ("surin", "สุรินทร์")]]
rows = [[h["code"], h["name"], "รพ.", h["code"], h["province"], "", "*", "ใช้งาน", "", "", "", "", "", ""] for h in HOSP]
rows += [[u, n, t, "", p, "", "*", "ปิด", "", "", "", "", "", "ตั้งรหัสผ่านใหม่ แล้วเปลี่ยนสถานะเป็น ใช้งาน"] for u, n, t, p in admins]
for r, row in enumerate(rows, 2):
    for c, v in enumerate(row, 1):
        cell = ws.cell(r, c, v); cell.font = f(10); cell.border = BOX
        if c in (1, 4): cell.number_format = "@"
        if c in (5, 6, 7, 8, 9): cell.fill = INPUT
        if c in (10, 11, 12, 13): cell.fill = LOCKED; cell.font = f(9, False, "8A989E")
        if c in (12, 13): cell.number_format = "dd/mm/yyyy hh:mm"
last = len(rows) + 1
for c in (1, 4):
    for r in range(last + 1, last + 60): ws.cell(r, c).number_format = "@"
dv_t = DataValidation(type="list", formula1='"รพ.,จังหวัด,เขต"'); ws.add_data_validation(dv_t); dv_t.add(f"C2:C{last + 60}")
dv_s = DataValidation(type="list", formula1='"ใช้งาน,ปิด"'); ws.add_data_validation(dv_s); dv_s.add(f"H2:H{last + 60}")
dv_p = DataValidation(type="list", formula1='"' + ",".join(PROVINCES) + '"', allow_blank=True); ws.add_data_validation(dv_p); dv_p.add(f"E2:E{last + 60}")
ws.conditional_formatting.add(f"H2:H{last + 60}", CellIsRule(operator="equal", formula=['"ปิด"'], font=Font(color="B4212A", bold=True)))
for col, w in zip("ABCDEFGHIJKLMN", [20, 30, 9, 10, 13, 28, 12, 9, 18, 18, 14, 16, 16, 40]):
    ws.column_dimensions[col].width = w
ws.auto_filter.ref = f"A1:N{last}"

# ---------------------------------------------------------------- หน่วยบริการ
ws = wb.create_sheet("หน่วยบริการ")
header(ws, ["รหัส รพ.", "ชื่อหน่วยบริการ", "จังหวัด", "ระดับ รพ."], [H_EDIT] * 4)
for r, h in enumerate(HOSP, 2):
    for c, v in enumerate([h["code"], h["name"], h["province"], h["hosLevel"]], 1):
        cell = ws.cell(r, c, v); cell.font = f(10); cell.border = BOX
        if c == 1: cell.number_format = "@"
for col, w in zip("ABCD", [10, 30, 13, 10]): ws.column_dimensions[col].width = w
ws.auto_filter.ref = f"A1:D{len(HOSP) + 1}"

# ---------------------------------------------------------------- บันทึกการเข้าใช้
ws = wb.create_sheet("บันทึกการเข้าใช้")
header(ws, ["เวลา", "username", "แอป", "ผล", "หมายเหตุ"], [H_AUTO] * 5)
for col, w in zip("ABCDE", [17, 20, 14, 12, 30]): ws.column_dimensions[col].width = w
for r in range(2, 40):
    ws.cell(r, 1).number_format = "dd/mm/yyyy hh:mm"; ws.cell(r, 2).number_format = "@"

wb.save(OUT)
print("saved", OUT, "users", len(rows))
