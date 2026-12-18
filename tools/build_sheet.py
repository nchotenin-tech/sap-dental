# -*- coding: utf-8 -*-
"""Build the SAP dental Google Sheet database as .xlsx (Drive converts it to Google Sheets).
usage: python tools/build_sheet.py out.xlsx [testdata.json]
(สร้างไฟล์ Google Sheet ฐานข้อมูลใหม่จาก data/master.json แล้วอัปโหลดขึ้น Google Drive ให้แปลงเป็น Google Sheet)
"""
import json, os, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.utils import get_column_letter as L

OUT = sys.argv[1]
TEST = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else None
D = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "master.json"), encoding="utf-8"))
ITEMS, HOSP = D["items"], D["hospitals"]
NI, NH = len(ITEMS), len(HOSP)

FONT = "Sarabun"
def f(sz=10, b=False, c="1F2D33"): return Font(name=FONT, size=sz, bold=b, color=c)
thin = Side(style="thin", color="D0DADE")
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
H_EDIT = PatternFill("solid", fgColor="0E7490")   # master tables (editable)
H_AUTO = PatternFill("solid", fgColor="5B6B73")   # written by script
H_SUM  = PatternFill("solid", fgColor="1F4E78")   # summaries (formulas)
INPUT  = PatternFill("solid", fgColor="FFF6D5")
TITLE  = PatternFill("solid", fgColor="E6F3F6")
RED_F, RED_T = PatternFill("solid", fgColor="FBE3E5"), "B4212A"
GRN_F, GRN_T = PatternFill("solid", fgColor="DCF2E4"), "157A3D"
YEL_F, YEL_T = PatternFill("solid", fgColor="FBEECB"), "8F5F00"
WRAP = Alignment(wrap_text=True, vertical="top")
CEN = Alignment(horizontal="center", vertical="center", wrap_text=True)

wb = Workbook()
wb.remove(wb.active)

def header(ws, row, cols, fill, height=36):
    for i, t in enumerate(cols, 1):
        c = ws.cell(row, i, t)
        c.font = f(10, True, "FFFFFF"); c.fill = fill; c.alignment = CEN; c.border = BOX
    ws.row_dimensions[row].height = height

def widths(ws, ws_w):
    for col, w in ws_w.items(): ws.column_dimensions[col].width = w

def title(ws, text, sub=None, span=8):
    ws["A1"] = text; ws["A1"].font = f(14, True, "0A5566")
    for i in range(1, span + 1): ws.cell(1, i).fill = TITLE
    ws.row_dimensions[1].height = 28
    if sub:
        ws["A2"] = sub; ws["A2"].font = f(9, False, "5B7079")

Q = lambda name: "'" + name + "'"
S_H, S_C, S_I, S_A, S_G, S_LOG = "รพ", "เกณฑ์", "รายการงาน", "ผลประเมิน", "งานที่ทำไม่ได้", "ประวัติบันทึก"

# ------------------------------------------------------------------ README
ws = wb.create_sheet("คำอธิบาย")
title(ws, "ฐานข้อมูลแบบประเมินตนเอง SAP ทันตกรรม จังหวัดชัยภูมิ", span=4)
rows = [
    ("หลักการ", "โรงพยาบาลในเขตสุขภาพที่ 9 (90 แห่ง) login แล้วกรอกผ่านเว็บบน Cloudflare Workers โดยติ๊กเฉพาะงานที่ยังทำไม่ได้ ตั้งแต่ระดับ S ถึงระดับเป้าหมายของตนเอง ระบบคำนวณผลแล้วบันทึกลงชีตในไฟล์นี้ผ่าน Apps Script ของไฟล์นี้"),
    ("", ""),
    ("ชีตสรุป (สูตรคำนวณ ห้ามพิมพ์ทับ)", ""),
    ("สรุปรายรพ", "สถานะ ผลประเมิน ระดับที่ผ่านจริง และรายการที่ต้องพัฒนาของแต่ละ รพ. พร้อมตัวเลขภาพรวมจังหวัด"),
    ("สรุปรายงาน", "ทุกงาน 110 รายการ: จำนวน รพ. ที่เกณฑ์กำหนดให้ต้องทำได้ จำนวนที่ทำไม่ได้ ร้อยละ และรายชื่อ รพ. ใช้ตัวกรองเรียงลำดับเพื่อวางแผนพัฒนา"),
    ("ตาราง_รพ_x_งาน", "ตารางไขว้ งาน × รพ.  ✗ = ทำไม่ได้  ✓ = ทำได้  ช่องว่าง = ไม่ใช่งานในระดับเป้าหมาย  … = ยังไม่ยืนยันผล"),
    ("", ""),
    ("ชีตที่สคริปต์เขียนให้ (ห้ามแก้ด้วยมือ)", ""),
    ("ผลประเมิน", "1 แถวต่อ 1 รพ. บันทึกซ้ำจะเขียนทับแถวเดิม"),
    ("งานที่ทำไม่ได้", "1 แถวต่อ 1 งานที่ รพ. ติ๊กว่าทำไม่ได้ (long format) ใช้ทำ pivot table ได้ทันที คอลัมน์ ผลต่อเกณฑ์ = ต้องพัฒนา (กระทบการผ่านเกณฑ์) หรือ ไม่กระทบเกณฑ์"),
    ("ประวัติบันทึก", "บันทึกทุกครั้งที่กดบันทึกร่างหรือยืนยัน ต่อท้ายเสมอ ใช้ตรวจสอบย้อนหลัง"),
    ("", ""),
    ("ชีตข้อมูลตั้งต้น (แก้ไขได้ เฉพาะช่องสีเหลือง)", ""),
    ("รพ", "รายชื่อ รพ. 90 แห่ง จังหวัด และระดับเป้าหมาย (เลือก S ถึง P+) · บัญชี login และรหัสผ่านอยู่ในไฟล์ ทะเบียนผู้ใช้ เขตสุขภาพที่ 9 ไม่ได้อยู่ในไฟล์นี้"),
    ("รายการงาน", "งานแต่ละข้อที่ถอดจากเอกสารเกณฑ์ แก้ถ้อยคำได้ · ใช้งาน = FALSE เพื่อซ่อนงานจากแบบประเมิน · ห้ามแก้ item_id ของงานที่มีผลบันทึกแล้ว · เพิ่มงานใหม่ให้ตั้ง item_id ไม่ซ้ำ"),
    ("เกณฑ์", "จำนวนสาขางานเฉพาะทางอื่นขั้นต่ำ และจำนวนทันตแพทย์ขั้นต่ำของแต่ละระดับ · ระดับ S และ S+ ใส่ 7 = ต้องผ่านงานเฉพาะทางอื่นทุกสาขา · ห้ามแก้คอลัมน์ ระดับ และ rank · ห้ามพิมพ์ข้อความอื่นใต้ตาราง"),
    ("นับทันตแพทย์", "นับรวม part-time และผู้ลาศึกษาต่อ · หลังปริญญา = หลักสูตรตั้งแต่ 4 เดือนถึงทันตแพทย์ประจำบ้านที่ยังไม่ได้ board · board = วุฒิบัตรหรืออนุมัติบัตร"),
    ("", ""),
    ("สี", "หัวตารางสีเขียวน้ำทะเล = ข้อมูลตั้งต้น · สีเทา = สคริปต์เขียน · สีน้ำเงิน = สรุปด้วยสูตร · ช่องพื้นเหลือง = ช่องที่แก้ไขได้"),
    ("ที่มาของเกณฑ์", "FINAL_SAP dent มติ OHSP 23พค68 (V.ส่ง สบ.).xlsx และรายชื่อ รพ./ระดับเป้าหมายจากผู้ใช้"),
    ("", ""),
    ("ระบบ", "หน้าเว็บอยู่บน Cloudflare Workers (repo sap-dental) ส่งข้อมูลผ่าน Apps Script ของไฟล์นี้ ซึ่งทำหน้าที่ API อ่าน/เขียนชีต ดูวิธีติดตั้งใน README.md ของ repo"),
]
for i, (a, b) in enumerate(rows, 3):
    ws.cell(i, 1, a).font = f(10, True, "0A5566") if b == "" else f(10, True)
    ws.cell(i, 2, b).font = f(10)
    ws.cell(i, 2).alignment = WRAP
widths(ws, {"A": 34, "B": 110})

# ------------------------------------------------------------------ สรุปรายรพ
ws = wb.create_sheet("สรุปรายรพ")
title(ws, "สรุปผลประเมินรายโรงพยาบาล เขตสุขภาพที่ 9", "นับเฉพาะ รพ. ที่ยืนยันผลแล้ว ยกเว้นแถวบันทึกร่าง · ทุกช่องเป็นสูตรจากชีตผลประเมิน", span=12)
A = Q(S_A)
kpi = [
    ("โรงพยาบาลทั้งหมด", f"=COUNTA({Q(S_H)}!$A:$A)-1"),
    ("ยืนยันผลประเมินแล้ว", f'=COUNTIF({A}!$E:$E,"ยืนยันแล้ว")'),
    ("ผ่านเกณฑ์ระดับเป้าหมาย", f'=COUNTIFS({A}!$E:$E,"ยืนยันแล้ว",{A}!$F:$F,"ผ่าน")'),
    ("ไม่ผ่าน ต้องพัฒนา", "=B5-B6"),
    ("บันทึกร่าง ยังไม่ยืนยัน", f'=COUNTIF({A}!$E:$E,"ร่าง")'),
    ("ยังไม่เริ่มประเมิน", "=B4-B5-B8"),
]
for i, (lab, fm) in enumerate(kpi, 4):
    ws.cell(i, 1, lab).font = f(10, True); ws.cell(i, 1).border = BOX
    c = ws.cell(i, 2, fm); c.font = f(12, True, "0A5566"); c.alignment = CEN; c.border = BOX
PROVS = list(dict.fromkeys(h["province"] for h in HOSP))
for i, t in enumerate(["จังหวัด", "รพ. ทั้งหมด", "ยืนยันผลแล้ว", "ผ่าน", "ไม่ผ่าน"], 4):
    c = ws.cell(3, i, t); c.font = f(10, True, "FFFFFF"); c.fill = H_SUM; c.alignment = CEN; c.border = BOX
for k, pv in enumerate(PROVS):
    r = 4 + k
    vals = [pv, f'=COUNTIF({Q(S_H)}!$E:$E,D{r})', f'=COUNTIFS({A}!$U:$U,D{r},{A}!$E:$E,"ยืนยันแล้ว")',
            f'=COUNTIFS({A}!$U:$U,D{r},{A}!$E:$E,"ยืนยันแล้ว",{A}!$F:$F,"ผ่าน")', f"=F{r}-G{r}"]
    for i, v in enumerate(vals, 4):
        c = ws.cell(r, i, v); c.font = f(10, i == 4); c.border = BOX; c.alignment = Alignment(horizontal="left" if i == 4 else "center")
HR = 11
header(ws, HR, ["hcode", "โรงพยาบาล", "ระดับเป้าหมาย", "สถานะ", "ผลประเมิน", "ระดับที่ผ่านจริง",
                "งานที่ต้องพัฒนา (งาน)", "ทำไม่ได้ทั้งหมด (งาน)", "ทันตแพทย์", "รายการที่ต้องพัฒนา",
                "บันทึกล่าสุด", "แถวในชีตผลประเมิน", "จังหวัด"], H_SUM, 40)
for k in range(NH):
    r, hr = HR + 1 + k, 2 + k
    ws.cell(r, 1, f"={Q(S_H)}!A{hr}")
    ws.cell(r, 2, f"={Q(S_H)}!B{hr}")
    ws.cell(r, 3, f"={Q(S_H)}!C{hr}")
    ws.cell(r, 12, f'=IFERROR(MATCH($A{r},{A}!$A:$A,0),"")')
    ws.cell(r, 13, f"={Q(S_H)}!E{hr}")
    ws.cell(r, 4, f'=IF($L{r}="","ยังไม่ประเมิน",INDEX({A}!$E:$E,$L{r}))')
    for col, src in [(5, "F"), (6, "G"), (7, "I"), (8, "H"), (9, "N"), (10, "R"), (11, "V")]:
        ws.cell(r, col, f'=IF($L{r}="","",INDEX({A}!${src}:${src},$L{r}))')
    ws.cell(r, 11).number_format = "dd/mm/yyyy hh:mm"
    for col in range(1, 14):
        c = ws.cell(r, col); c.font = f(10); c.border = BOX
        c.alignment = WRAP if col == 10 else Alignment(vertical="top", horizontal="center" if col in (1, 3, 4, 5, 6, 7, 8, 9, 12) else "left")
last = HR + NH
ws.conditional_formatting.add(f"E{HR+1}:E{last}", CellIsRule(operator="equal", formula=['"ผ่าน"'], fill=GRN_F, font=Font(color=GRN_T, bold=True)))
ws.conditional_formatting.add(f"E{HR+1}:E{last}", CellIsRule(operator="equal", formula=['"ไม่ผ่าน"'], fill=RED_F, font=Font(color=RED_T, bold=True)))
ws.conditional_formatting.add(f"D{HR+1}:D{last}", CellIsRule(operator="equal", formula=['"ร่าง"'], fill=YEL_F, font=Font(color=YEL_T)))
ws.conditional_formatting.add(f"I{HR+1}:I{last}", CellIsRule(operator="equal", formula=['"ไม่ผ่าน"'], font=Font(color=RED_T, bold=True)))
widths(ws, {"A": 22, "B": 26, "C": 11, "D": 13, "E": 11, "F": 13, "G": 12, "H": 12, "I": 11, "J": 70, "K": 16, "L": 11, "M": 13})
ws.freeze_panes = f"C{HR+1}"

# ------------------------------------------------------------------ สรุปรายงาน
ws = wb.create_sheet("สรุปรายงาน")
title(ws, "งานที่โรงพยาบาลทำไม่ได้ รายงาน", "นับเฉพาะ รพ. ที่ยืนยันผลแล้ว · รพ. ที่ต้องทำได้ = รพ. ที่ระดับเป้าหมายครอบคลุมงานนี้ · ใช้ตัวกรองที่หัวตารางเรียงตาม ร้อยละ หรือ จำนวน", span=10)
G = Q(S_G)
HR = 4
header(ws, HR, ["item_id", "สาขา", "กลุ่ม", "ระดับงาน", "รายการงาน", "รพ. ที่ต้องทำได้",
                "รพ. ที่ทำไม่ได้", "ในจำนวนนี้กระทบการผ่านเกณฑ์", "ร้อยละที่ทำไม่ได้", "รายชื่อ รพ. ที่ทำไม่ได้", "rank ระดับงาน"], H_SUM, 40)
for k in range(NI):
    r, ir = HR + 1 + k, 2 + k
    ws.cell(r, 1, f"={Q(S_I)}!A{ir}")
    ws.cell(r, 2, f"={Q(S_I)}!C{ir}")
    ws.cell(r, 3, f"={Q(S_I)}!D{ir}")
    ws.cell(r, 4, f"={Q(S_I)}!E{ir}")
    ws.cell(r, 5, f"={Q(S_I)}!G{ir}")
    ws.cell(r, 11, f"={Q(S_I)}!F{ir}")
    ws.cell(r, 6, f'=COUNTIFS({A}!$E:$E,"ยืนยันแล้ว",{A}!$D:$D,">="&$K{r})')
    ws.cell(r, 7, f'=COUNTIFS({G}!$D:$D,$A{r},{G}!$K:$K,"ยืนยันแล้ว")')
    ws.cell(r, 8, f'=COUNTIFS({G}!$D:$D,$A{r},{G}!$K:$K,"ยืนยันแล้ว",{G}!$J:$J,"ต้องพัฒนา")')
    ws.cell(r, 9, f"=IF(F{r}=0,0,G{r}/F{r})")
    ws.cell(r, 9).number_format = "0%"
    ws.cell(r, 10, f"='ตาราง_รพ_x_งาน'!${L(6 + NH + 1)}{10 + k}")
    for col in range(1, 12):
        c = ws.cell(r, col); c.font = f(10); c.border = BOX
        c.alignment = WRAP if col in (2, 5, 10) else Alignment(vertical="top", horizontal="center")
lastI = HR + NI
ws.auto_filter.ref = f"A{HR}:K{lastI}"
ws.conditional_formatting.add(f"G{HR+1}:G{lastI}", CellIsRule(operator="greaterThan", formula=["0"], fill=RED_F, font=Font(color=RED_T, bold=True)))
widths(ws, {"A": 10, "B": 24, "C": 14, "D": 9, "E": 52, "F": 11, "G": 11, "H": 13, "I": 10, "J": 40, "K": 9})
ws.freeze_panes = f"F{HR+1}"
# category block
ws.cell(HR, 13, "สาขา (ลำดับ)"); ws.cell(HR, 14, "ชื่อสาขา"); ws.cell(HR, 15, "รายการที่กระทบเกณฑ์ (รพ.×งาน)"); ws.cell(HR, 16, "ทำไม่ได้ทั้งหมด (รพ.×งาน)")
for col in range(13, 17):
    c = ws.cell(HR, col); c.font = f(10, True, "FFFFFF"); c.fill = H_SUM; c.alignment = CEN; c.border = BOX
for k in range(12):
    r = HR + 1 + k
    ws.cell(r, 13, k + 1)
    ws.cell(r, 14, f"=INDEX({Q(S_I)}!$C:$C,MATCH(M{r},{Q(S_I)}!$B:$B,0))")
    ws.cell(r, 15, f'=COUNTIFS({G}!$E:$E,M{r},{G}!$J:$J,"ต้องพัฒนา",{G}!$K:$K,"ยืนยันแล้ว")')
    ws.cell(r, 16, f'=COUNTIFS({G}!$E:$E,M{r},{G}!$K:$K,"ยืนยันแล้ว")')
    for col in range(13, 17):
        c = ws.cell(r, col); c.font = f(10); c.border = BOX
        c.alignment = Alignment(horizontal="left" if col == 14 else "center", vertical="top")
widths(ws, {"L": 3, "M": 9, "N": 30, "O": 16, "P": 16})

# ------------------------------------------------------------------ matrix
ws = wb.create_sheet("ตาราง_รพ_x_งาน")
title(ws, "ตารางไขว้ งาน × โรงพยาบาล", "✗ = ทำไม่ได้   ✓ = ทำได้   ช่องว่าง = ไม่ใช่งานในระดับเป้าหมายของ รพ.   … = ยังไม่ยืนยันผล", span=8)
FC = 6  # first hospital column (F)
labels = {3: "hcode", 4: "โรงพยาบาล", 5: "จังหวัด", 6: "ระดับเป้าหมาย", 7: "rank เป้าหมาย", 8: "สถานะ"}
for r, t in labels.items():
    c = ws.cell(r, 5, t); c.font = f(9, True, "5B7079"); c.alignment = Alignment(horizontal="right")
for j in range(NH):
    col = FC + j
    ws.cell(3, col, f"=INDEX({Q(S_H)}!$A:$A,COLUMN()-4)")
    ws.cell(4, col, f"=INDEX({Q(S_H)}!$B:$B,COLUMN()-4)")
    ws.cell(5, col, f"=INDEX({Q(S_H)}!$E:$E,COLUMN()-4)")
    ws.cell(6, col, f"=INDEX({Q(S_H)}!$C:$C,COLUMN()-4)")
    ws.cell(7, col, f"=INDEX({Q(S_H)}!$D:$D,COLUMN()-4)")
    ws.cell(8, col, f'=IFERROR(INDEX({A}!$E:$E,MATCH({L(col)}$3,{A}!$A:$A,0)),"ยังไม่ประเมิน")')
    for r in range(3, 9):
        c = ws.cell(r, col); c.font = f(8); c.alignment = CEN; c.border = BOX
    ws.cell(4, col).alignment = Alignment(text_rotation=90, horizontal="center", vertical="bottom")
    ws.cell(4, col).font = f(9, True)
    ws.column_dimensions[L(col)].width = 5.5
ws.row_dimensions[4].height = 150
ws.row_dimensions[8].height = 30
HR = 9
TC = FC + NH  # total column
header(ws, HR, ["item_id", "สาขา", "ระดับงาน", "rank", "รายการงาน"] + ["" for _ in range(NH)] + ["รพ. ที่ทำไม่ได้", "รายชื่อ รพ. ที่ทำไม่ได้"], H_SUM, 24)
for k in range(NI):
    r, ir = HR + 1 + k, 2 + k
    ws.cell(r, 1, f"={Q(S_I)}!A{ir}")
    ws.cell(r, 2, f"={Q(S_I)}!C{ir}")
    ws.cell(r, 3, f"={Q(S_I)}!E{ir}")
    ws.cell(r, 4, f"={Q(S_I)}!F{ir}")
    ws.cell(r, 5, f"={Q(S_I)}!G{ir}")
    for j in range(NH):
        col = FC + j; cl = L(col)
        ws.cell(r, col, f'=IF($D{r}>{cl}$7,"",IF({cl}$8<>"ยืนยันแล้ว","…",IF(COUNTIFS({G}!$A:$A,{cl}$3,{G}!$D:$D,$A{r},{G}!$K:$K,"ยืนยันแล้ว")>0,"✗","✓")))')
        ws.cell(r, col).alignment = CEN; ws.cell(r, col).font = f(10, True); ws.cell(r, col).border = BOX
    ws.cell(r, TC, f'=COUNTIF({L(FC)}{r}:{L(TC-1)}{r},"✗")')
    parts = ",".join(f'IF({L(FC+j)}{r}="✗",{L(FC+j)}$4,"")' for j in range(NH))
    ws.cell(r, TC + 1, f'=_xlfn.TEXTJOIN(", ",TRUE,{parts})')
    ws.cell(r, TC + 1).font = f(9); ws.cell(r, TC + 1).alignment = WRAP; ws.cell(r, TC + 1).border = BOX
    ws.cell(r, TC).alignment = CEN; ws.cell(r, TC).font = f(10, True); ws.cell(r, TC).border = BOX
    for col in range(1, 6):
        c = ws.cell(r, col); c.font = f(9); c.border = BOX
        c.alignment = WRAP if col in (2, 5) else Alignment(horizontal="center", vertical="top")
lastM = HR + NI
tr = lastM + 1
ws.cell(tr, 5, "จำนวนงานที่ทำไม่ได้ของ รพ.").font = f(10, True)
ws.cell(tr, 5).alignment = Alignment(horizontal="right")
for j in range(NH + 1):
    col = FC + j
    c = ws.cell(tr, col, f'=COUNTIF({L(col)}{HR+1}:{L(col)}{lastM},"✗")' if j < NH else f"=SUM({L(TC)}{HR+1}:{L(TC)}{lastM})")
    c.font = f(10, True); c.alignment = CEN; c.border = BOX
grid = f"{L(FC)}{HR+1}:{L(TC-1)}{lastM}"
ws.conditional_formatting.add(grid, CellIsRule(operator="equal", formula=['"✗"'], fill=RED_F, font=Font(color=RED_T, bold=True)))
ws.conditional_formatting.add(grid, CellIsRule(operator="equal", formula=['"✓"'], font=Font(color=GRN_T)))
ws.conditional_formatting.add(grid, CellIsRule(operator="equal", formula=['"…"'], fill=PatternFill("solid", fgColor="F1F4F5"), font=Font(color="9AA8AE")))
ws.conditional_formatting.add(f"{L(TC)}{HR+1}:{L(TC)}{lastM}", CellIsRule(operator="greaterThan", formula=["0"], fill=RED_F, font=Font(color=RED_T, bold=True)))
widths(ws, {"A": 9, "B": 18, "C": 8, "D": 6, "E": 46, L(TC): 10, L(TC + 1): 36})
ws.freeze_panes = f"F{HR+1}"

# ------------------------------------------------------------------ data tables written by script
ws = wb.create_sheet(S_A)
colsA = ["hcode", "ชื่อโรงพยาบาล", "ระดับเป้าหมาย", "rank เป้าหมาย", "สถานะ", "ผลประเมิน", "ระดับที่ผ่านจริง",
         "จำนวนงานที่ทำไม่ได้", "จำนวนงานที่ต้องพัฒนา", "ปฐมภูมิ", "สาขาหลักที่ผ่าน (จาก 4)",
         "งานเฉพาะทางอื่นที่ผ่าน (สาขา)", "งานเฉพาะทางอื่นที่ต้องผ่าน (สาขา)", "ทันตแพทย์",
         "ทันตแพทย์รวม (คน)", "หลังปริญญา (คน)", "board (สาขา)", "รายการที่ต้องพัฒนา",
         "ผู้ประเมิน", "ตำแหน่ง", "จังหวัด", "บันทึกล่าสุด", "ยืนยันครั้งแรก", "จำนวนครั้งที่บันทึก", "username ผู้บันทึก"]
header(ws, 1, colsA, H_AUTO, 42)
widths(ws, {L(i): w for i, w in enumerate([10, 24, 9, 8, 11, 10, 11, 10, 10, 9, 10, 11, 11, 9, 9, 9, 9, 60, 20, 18, 13, 16, 16, 9, 14], 1)})
ws.freeze_panes = "C2"
for r in range(2, 40):
    ws.cell(r, 1).number_format = "@"
    ws.cell(r, 22).number_format = ws.cell(r, 23).number_format = "dd/mm/yyyy hh:mm"

ws = wb.create_sheet(S_G)
colsG = ["hcode", "ชื่อโรงพยาบาล", "ระดับเป้าหมาย", "item_id", "ลำดับสาขา", "สาขา", "กลุ่ม", "ระดับงาน",
         "รายการงาน", "ผลต่อเกณฑ์", "สถานะ", "บันทึกล่าสุด", "จังหวัด"]
header(ws, 1, colsG, H_AUTO, 36)
widths(ws, {L(i): w for i, w in enumerate([10, 24, 9, 10, 8, 26, 14, 8, 50, 13, 11, 16, 13], 1)})
ws.freeze_panes = "A2"
for r in range(2, 40):
    ws.cell(r, 1).number_format = "@"
    ws.cell(r, 12).number_format = "dd/mm/yyyy hh:mm"

ws = wb.create_sheet(S_LOG)
header(ws, 1, ["เวลา", "hcode", "ชื่อโรงพยาบาล", "การบันทึก", "ผู้ประเมิน", "ผลประเมิน", "ระดับที่ผ่านจริง",
               "item_id ที่ทำไม่ได้", "ทันตแพทย์ รวม/หลังปริญญา/board", "username"], H_AUTO, 36)
widths(ws, {"A": 16, "B": 10, "C": 24, "D": 11, "E": 20, "F": 10, "G": 11, "H": 60, "I": 16, "J": 14})
ws.freeze_panes = "A2"
for r in range(2, 40):
    ws.cell(r, 1).number_format = "dd/mm/yyyy hh:mm"
    ws.cell(r, 2).number_format = "@"

# ------------------------------------------------------------------ master tables
ws = wb.create_sheet(S_H)
header(ws, 1, ["hcode", "ชื่อโรงพยาบาล", "ระดับเป้าหมาย", "rank เป้าหมาย", "จังหวัด", "ระดับ รพ.", "หมายเหตุ"], H_EDIT)
for k, h in enumerate(HOSP):
    r = 2 + k
    ws.cell(r, 1, h["code"]).number_format = "@"
    ws.cell(r, 2, h["name"]); ws.cell(r, 3, h["tgt"])
    ws.cell(r, 4, f"=MATCH(C{r},{Q(S_C)}!$A$2:$A$7,0)-1")
    ws.cell(r, 5, h["province"]); ws.cell(r, 6, h["hosLevel"])
    for col in range(1, 8):
        c = ws.cell(r, col); c.font = f(10); c.border = BOX
        if col in (3, 7): c.fill = INPUT
        if col in (1, 3, 4, 6): c.alignment = Alignment(horizontal="center")
dv = DataValidation(type="list", formula1=f"={Q(S_C)}!$A$2:$A$7", allow_blank=False)
ws.add_data_validation(dv); dv.add(f"C2:C{1+NH}")
widths(ws, {"A": 10, "B": 28, "C": 13, "D": 11, "E": 13, "F": 10, "G": 30})
ws.auto_filter.ref = f"A1:G{1+NH}"
ws.freeze_panes = "A2"

ws = wb.create_sheet(S_I)
header(ws, 1, ["item_id", "ลำดับสาขา", "สาขา", "กลุ่ม", "ระดับงาน", "rank ระดับงาน", "รายการงาน", "ใช้งาน"], H_EDIT)
for k, it in enumerate(ITEMS):
    r = 2 + k
    vals = [it["id"], it["cat"], it["catName"], it["group"], it["lv"], f"=MATCH(E{r},{Q(S_C)}!$A$2:$A$7,0)-1", it["text"], True]
    for col, v in enumerate(vals, 1):
        c = ws.cell(r, col, v); c.font = f(10); c.border = BOX
        if col in (7, 8): c.fill = INPUT
        c.alignment = WRAP if col == 7 else Alignment(horizontal="center" if col in (1, 2, 5, 6, 8) else "left", vertical="top")
dv2 = DataValidation(type="list", formula1='"TRUE,FALSE"'); ws.add_data_validation(dv2); dv2.add(f"H2:H{1+NI}")
dv3 = DataValidation(type="list", formula1=f"={Q(S_C)}!$A$2:$A$7"); ws.add_data_validation(dv3); dv3.add(f"E2:E{1+NI}")
widths(ws, {"A": 10, "B": 9, "C": 30, "D": 15, "E": 9, "F": 9, "G": 70, "H": 9})
ws.freeze_panes = "A2"
ws.auto_filter.ref = f"A1:H{1+NI}"

ws = wb.create_sheet(S_C)
header(ws, 1, ["ระดับ", "rank", "งานเฉพาะทางอื่นขั้นต่ำ (สาขา)", "ทันตแพทย์รวมขั้นต่ำ (คน)",
               "หลังปริญญาขั้นต่ำ (คน)", "board ขั้นต่ำ (สาขา)", "หลักเกณฑ์ตามเอกสาร"], H_EDIT)
crit = [("S", 0, 7, 2, 0, 0, "ต้องทำได้ตามเกณฑ์ทุกสาขา · ทันตแพทย์ 2 คนขึ้นไป"),
        ("S+", 1, 7, 0, 2, 0, "สาขาหลักครบ 4 สาขา · สาขาอื่นทุกสาขา · หลังปริญญา 2 คน"),
        ("A", 2, 2, 0, 4, 0, "สาขาหลักครบ 4 สาขา · สาขาอื่นอย่างน้อย 2 สาขา · หลังปริญญา 4 คน"),
        ("A+", 3, 4, 0, 6, 2, "สาขาหลักครบ 4 สาขา · สาขาอื่นอย่างน้อย 4 สาขา · หลังปริญญา 6 คน, board 2 สาขา"),
        ("P", 4, 4, 0, 8, 4, "สาขาหลักครบ 4 สาขา · สาขาอื่นอย่างน้อย 4 สาขา · หลังปริญญา 8 คน, board 4 สาขา"),
        ("P+", 5, 4, 0, 10, 6, "สาขาหลักครบ 4 สาขา · สาขาอื่นอย่างน้อย 4 สาขา · หลังปริญญา 10 คน, board 6 สาขา")]
for k, row in enumerate(crit):
    for col, v in enumerate(row, 1):
        c = ws.cell(2 + k, col, v); c.font = f(10); c.border = BOX
        c.alignment = Alignment(horizontal="left" if col == 7 else "center")
        if col in (3, 4, 5, 6): c.fill = INPUT
widths(ws, {"A": 8, "B": 7, "C": 16, "D": 15, "E": 15, "F": 14, "G": 70})
ws.freeze_panes = "A2"

# ------------------------------------------------------------------ optional test data
if TEST:
    for r, row in enumerate(TEST["assess"], 2):
        for c, v in enumerate(row, 1): wb[S_A].cell(r, c, v)
    for r, row in enumerate(TEST["gaps"], 2):
        for c, v in enumerate(row, 1): wb[S_G].cell(r, c, v)

for w in wb.worksheets:
    w.sheet_properties.tabColor = {"คำอธิบาย": "0A5566", "สรุปรายรพ": "1F4E78", "สรุปรายงาน": "1F4E78", "ตาราง_รพ_x_งาน": "1F4E78",
                                   S_A: "5B6B73", S_G: "5B6B73", S_LOG: "5B6B73", S_H: "0E7490", S_I: "0E7490", S_C: "0E7490"}[w.title]
wb.save(OUT)
print("saved", OUT)
