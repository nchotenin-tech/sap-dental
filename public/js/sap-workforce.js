/* ทันตแพทย์เฉพาะทางจาก DentPS (ชีต "ทันตแพทย์เฉพาะทาง") เทียบกับหมวดงานของ SAP
 * รายการต่อ รพ. = [{s: specname, e: edu_level, st: psstatus, n: คน, b: 1 ถ้ามีวุฒิบัตร}]
 */
var DENTPS_CAT = {            // สาขาใน DentPS -> หมวดงาน SAP (ไม่มีในนี้ = ไม่ตรงหมวดใด เช่น ทันตกรรมทั่วไป ครอบครัว ทันตสาธารณสุข)
  'ศัลยศาสตร์ช่องปาก': 2, 'ทันตกรรมประดิษฐ์': 3, 'วิทยาเอ็นโดดอนต์': 4, 'ปริทันตวิทยา': 5,
  'ทันตกรรมผู้สูงอายุ': 6, 'เวชศาสตร์ช่องปาก': 7, 'ทันตกรรมบดเคี้ยว': 8, 'ทันตกรรมเด็ก': 9,
  'ทันตกรรมจัดฟัน': 10, 'ทันตกรรมหัตถการ': 11, 'รากฟันเทียม': 12
};
var DENTPS_EDU = { 'หลักสูตร4เดือน': '4 เดือน', 'ป.บัณฑิต': 'ป.บัณฑิต', 'ปริญญาโท': 'ป.โท', 'Resident': 'ประจำบ้าน' };
var DENTPS_LEAVE = 'ลาศึกษาต่อ';

/**
 * สรุปของ 1 รพ.
 * active  = คนที่ปฏิบัติงานอยู่ · leave = ลาศึกษาต่อ
 * post    = หลังปริญญาตามนิยาม SAP (4 เดือน ถึง ประจำบ้าน ที่ยังไม่มีวุฒิบัตร) เฉพาะที่ปฏิบัติงานอยู่ (ประมาณ: คนที่มีหลายหลักสูตรถูกนับซ้ำ)
 * boardN  = จำนวนสาขาที่มีวุฒิบัตร (รวมผู้ลาศึกษาต่อ ตามเกณฑ์ SAP)
 * byCat / leaveByCat = คนต่อหมวด SAP · specs = [{s, n, board, leave}] เรียงตามจำนวน
 */
function wfSummary(list) {
  var o = { active: 0, leave: 0, post: 0, board: 0, boardN: 0, byCat: {}, leaveByCat: {}, specs: [] };
  var boardSpecs = {}, sp = {};
  (list || []).forEach(function (r) {
    var cat = DENTPS_CAT[r.s] || 0, leave = r.st === DENTPS_LEAVE;
    var x = sp[r.s] || (sp[r.s] = { s: r.s, cat: cat, n: 0, board: 0, leave: 0 });
    if (leave) { o.leave += r.n; x.leave += r.n; if (cat) o.leaveByCat[cat] = (o.leaveByCat[cat] || 0) + r.n; }
    else {
      o.active += r.n; x.n += r.n;
      if (cat) o.byCat[cat] = (o.byCat[cat] || 0) + r.n;
      if (!r.b && DENTPS_EDU[r.e]) o.post += r.n;
    }
    if (r.b) { o.board += r.n; x.board += r.n; boardSpecs[r.s] = true; }
  });
  o.boardN = Object.keys(boardSpecs).length;
  o.specs = Object.keys(sp).map(function (k) { return sp[k]; })
    .sort(function (a, b) { return (b.n + b.leave) - (a.n + a.leave) || (a.cat || 99) - (b.cat || 99); });
  return o;
}
