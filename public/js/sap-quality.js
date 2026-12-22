/* ตรวจคุณภาพข้อมูลผลประเมิน SAP ทันตกรรม
 * ใช้ 2 ที่: (1) รพ. เห็นข้อควรตรวจก่อนกดยืนยัน (2) ผู้ดูแลจังหวัด/เขตดูหน้า "คุณภาพข้อมูล"
 * ตรวจจากข้อมูลที่ รพ. กรอกอยู่แล้ว ไม่ต้องเก็บข้อมูลเพิ่ม
 * error = ผิดแน่ ต้องแก้ · warn = น่าสงสัย ควรตรวจทาน · info = ข้อสังเกต
 */
var QUALITY_SEV = { error: 'ผิดพลาด', warn: 'ควรตรวจทาน', info: 'ข้อสังเกต' };
var QUALITY_RULES = {
  postOverTotal:  { sev: 'error', label: 'หลังปริญญามากกว่าทันตแพทย์ทั้งหมด' },
  noDentist:      { sev: 'warn',  label: 'ทันตแพทย์ทั้งหมด 0 คน' },
  boardOverTotal: { sev: 'warn',  label: 'board มากกว่าจำนวนทันตแพทย์' },
  dentistOutlier: { sev: 'warn',  label: 'จำนวนทันตแพทย์สูงผิดปกติ' },
  levelOrder:     { sev: 'warn',  label: 'งานระดับสูงทำได้ แต่งานระดับต่ำกว่าทำไม่ได้' },
  primaryGap:     { sev: 'warn',  label: 'ทันตกรรมปฐมภูมิระดับ S ทำไม่ได้' },
  tickedMost:     { sev: 'warn',  label: 'ระบุว่าทำไม่ได้เกือบทุกงาน' },
  noTicks:        { sev: 'info',  label: 'ไม่ติ๊กงานใดเลย (เป้าหมาย A ขึ้นไป)' },
  farBelow:       { sev: 'info',  label: 'ผ่านจริงต่ำกว่าเป้าหมาย 3 ระดับขึ้นไป' },
  dentpsDiff:     { sev: 'info',  label: 'ตัวเลขทันตแพทย์ไม่ตรงกับ DentPS' },
  assessorInfo:   { sev: 'info',  label: 'ข้อมูลผู้ประเมินไม่ครบ' }
};
var DENTIST_OUTLIER = 40;   // ทันตแพทย์ต่อ รพ. มากกว่านี้ถือว่าน่าสงสัย
var TICKED_MOST = 0.7;
var DENTPS_POST_TOL = 2;    // หลังปริญญาต่างจาก DentPS ตั้งแต่ 2 คนขึ้นไปจึงแจ้ง (DentPS นับคนที่มีหลายหลักสูตรซ้ำได้)      // ติ๊กว่าทำไม่ได้ ≥ 70% ของงานที่ต้องประเมิน มักเกิดจากติ๊กกลับด้าน (ติ๊กงานที่ทำได้)

/**
 * h        : {code, name, tgt}
 * rec      : {ticks:[id], extra:[id], total, post, board, assessor, position}  (extra = งานระดับถัดไปที่ทำได้)
 * items    : รายการงานทั้งหมด [{id, cat, catName, group, lv, text}]
 * criteria : เกณฑ์ เรียงตาม rank
 * res      : ผลจาก sapEvaluate (ใช้ achieved)
 * wf       : (ไม่บังคับ) สรุป DentPS ของ รพ. จาก wfSummary ใช้เทียบหลังปริญญาและ board
 * คืน [{code, sev, msg}] เรียง ผิดพลาด > ควรตรวจทาน > ข้อสังเกต
 */
function sapQuality(h, rec, items, criteria, res, wf) {
  var out = [];
  var add = function (code, msg) { out.push({ code: code, sev: QUALITY_RULES[code].sev, msg: msg }); };
  var LV = criteria.map(function (c) { return c.level; });
  var num = function (v) { return v === null || v === undefined || v === '' ? null : Number(v); };
  var total = num(rec.total), post = num(rec.post), board = num(rec.board);
  var ticks = {}; (rec.ticks || []).forEach(function (id) { ticks[id] = true; });

  // ---- จำนวนทันตแพทย์
  if (total !== null && post !== null && post > total)
    add('postOverTotal', 'หลังปริญญา ' + post + ' คน แต่ทันตแพทย์ทั้งหมด ' + total + ' คน (ทั้งหมดต้องนับรวมหลังปริญญาด้วย)');
  if (total === 0)
    add('noDentist', 'กรอกทันตแพทย์ทั้งหมด 0 คน ถ้ามีทันตแพทย์ part-time หรือลาศึกษาต่อให้นับรวมด้วย');
  if (total !== null && board !== null && board > 0 && board > total)
    add('boardOverTotal', 'board ' + board + ' สาขา แต่มีทันตแพทย์ ' + total + ' คน ตรวจว่านับเป็นจำนวนสาขา ไม่ใช่นับวุฒิบัตรซ้ำ');
  if (total !== null && total > DENTIST_OUTLIER)
    add('dentistOutlier', 'ทันตแพทย์ ' + total + ' คน สูงกว่าปกติ ตรวจว่าพิมพ์เกินหรือไม่');

  // ---- รายการงาน (เฉพาะงานถึงระดับเป้าหมาย)
  var shown = items.filter(function (it) { return it.lv <= h.tgt; });
  var tickedN = shown.filter(function (it) { return ticks[it.id]; }).length;
  var cats = {}, order = [];
  shown.forEach(function (it) { if (!cats[it.cat]) { cats[it.cat] = []; order.push(it.cat); } cats[it.cat].push(it); });
  order.sort(function (a, b) { return a - b; });
  var extraCat = {};
  (rec.extra || []).forEach(function (id) {
    items.forEach(function (it) { if (it.id === id && it.lv === h.tgt + 1) extraCat[it.cat] = it.lv; });
  });
  order.forEach(function (c) {
    var list = cats[c], low = null, high = null;
    list.forEach(function (it) { if (ticks[it.id] && (low === null || it.lv < low)) low = it.lv; });
    if (low === null) return;
    list.forEach(function (it) { if (!ticks[it.id] && it.lv > low && (high === null || it.lv > high)) high = it.lv; });
    if (extraCat[c] !== undefined) high = extraCat[c];     // ทำงานระดับถัดไปได้ ทั้งที่ระดับต่ำกว่าทำไม่ได้
    if (high !== null)
      add('levelOrder', list[0].catName + ': ทำงานระดับ ' + LV[low] + ' ไม่ได้ แต่ทำงานระดับ ' + LV[high] + ' ได้ (ระดับสูงต้องทำงานระดับต่ำได้ด้วย)');
  });
  var prim = shown.filter(function (it) { return it.group === 'ปฐมภูมิ' && it.lv === 0 && ticks[it.id]; });
  if (prim.length)
    add('primaryGap', 'ระบุว่าทำงานทันตกรรมปฐมภูมิระดับ S ไม่ได้ ' + prim.length + ' งาน ซึ่งเป็นบริการพื้นฐานของทุก รพ.');
  if (shown.length >= 10 && tickedN / shown.length >= TICKED_MOST)
    add('tickedMost', 'ระบุว่าทำไม่ได้ ' + tickedN + ' จาก ' + shown.length + ' งาน ตรวจว่าเอาติ๊กออกเฉพาะงานที่ทำไม่ได้จริง');
  if (tickedN === 0 && h.tgt >= 2)
    add('noTicks', 'ไม่ได้ติ๊กงานใดเลย คือทำได้ทุกงานถึงระดับ ' + LV[h.tgt] + ' ควรยืนยันว่าประเมินครบทุกสาขาแล้ว');

  // ---- ผลประเมิน
  if (res && h.tgt - res.achieved >= 3)
    add('farBelow', 'เป้าหมาย ' + LV[h.tgt] + ' แต่ผ่านจริง ' + (res.achieved < 0 ? 'ต่ำกว่า S' : LV[res.achieved]) + ' ควรตรวจว่าติ๊กและกรอกตัวเลขถูกต้อง');

  // ---- เทียบกับ DentPS (ข้อสังเกต: DentPS อาจยังไม่อัปเดต)
  if (wf) {
    var d = [];
    if (post !== null && Math.abs(post - wf.post) >= DENTPS_POST_TOL) d.push('หลังปริญญา กรอก ' + post + ' คน · DentPS ประมาณ ' + wf.post + ' คน');
    if (board !== null && board !== wf.boardN) d.push('board กรอก ' + board + ' สาขา · DentPS ' + wf.boardN + ' สาขา');
    if (d.length) add('dentpsDiff', d.join(' · ') + ' (ตรวจว่าข้อมูลฝั่งใดเป็นปัจจุบัน)');
  }

  // ---- ผู้ประเมิน
  var who = String(rec.assessor || '').trim(), pos = String(rec.position || '').trim();
  var miss = [];
  if (who && (who.replace(/\s/g, '').length < 5 || /\d/.test(who))) miss.push('ชื่อผู้ประเมินดูไม่สมบูรณ์');
  if (who && !pos) miss.push('ไม่ได้กรอกตำแหน่ง');
  if (miss.length) add('assessorInfo', miss.join(' · '));

  var rank = { error: 0, warn: 1, info: 2 };
  return out.sort(function (a, b) { return rank[a.sev] - rank[b.sev]; });
}
