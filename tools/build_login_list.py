"""สร้าง public/data/hospitals.json (รายชื่อ รพ. สำหรับ dropdown หน้า login) จาก data/master.json

ใช้: python tools/build_login_list.py
"""
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
h = json.loads((root / 'data/master.json').read_text(encoding='utf-8'))['hospitals']
out = [{'c': x['code'], 'n': x['name'], 'p': x['province']} for x in h]
(root / 'public/data/hospitals.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(len(out), 'hospitals')
