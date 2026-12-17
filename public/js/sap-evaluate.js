/* ตรรกะประเมินเกณฑ์ SAP: สำเนาเดียวกับ apps-script/Code.gs (npm test ตรวจว่าตรงกัน) */
function sapEvaluate(ti, ticks, dent, items, criteria) {
  var kind = function (g) {
    if (g === 'ปฐมภูมิ') return 'base';
    if (g === 'สาขาหลัก') return 'main';
    return 'other';
  };
  var cats = {}, order = [];
  items.forEach(function (it) {
    if (!cats[it.cat]) { cats[it.cat] = { cat: it.cat, name: it.catName, kind: kind(it.group), items: [] }; order.push(it.cat); }
    cats[it.cat].items.push(it);
  });
  order.sort(function (a, b) { return a - b; });
  var list = order.map(function (c) { return cats[c]; });
  var tickedUpTo = function (c, li) {
    return c.items.filter(function (it) { return it.lv <= li && ticks[it.id]; }).map(function (it) { return it.id; });
  };
  var d = { total: Number(dent.total) || 0, post: Number(dent.post) || 0, board: Number(dent.board) || 0 };
  var dentOk = function (li) {
    var c = criteria[li];
    return d.total >= c.total && d.post >= c.post && d.board >= c.board;
  };
  var check = function (li) {
    var base = true, mainCap = 0, mainN = 0, otherSat = 0;
    list.forEach(function (c) {
      var cap = tickedUpTo(c, li).length === 0;
      if (c.kind === 'base') { if (!cap) base = false; }
      else if (c.kind === 'main') { mainN++; if (cap) mainCap++; }
      else if (cap) otherSat++;
    });
    var otherN = list.filter(function (c) { return c.kind === 'other'; }).length;
    var otherMin = Math.min(criteria[li].otherMin, otherN);
    return { base: base, mainCap: mainCap, mainN: mainN, otherSat: otherSat, otherMin: otherMin,
      pass: base && mainCap === mainN && otherSat >= otherMin && dentOk(li) };
  };

  var t = check(ti);
  var otherPass = t.otherSat >= t.otherMin;
  var perCat = {}, blocking = [], optional = [], candidates = [];
  list.forEach(function (c) {
    var tk = tickedUpTo(c, ti);
    var shown = c.items.filter(function (it) { return it.lv <= ti; }).length;
    perCat[c.cat] = { name: c.name, kind: c.kind, shown: shown, ticked: tk, capable: tk.length === 0 };
    if (c.kind === 'other' && otherPass) optional = optional.concat(tk);
    else blocking = blocking.concat(tk);
    if (c.kind === 'other' && !otherPass && tk.length) candidates.push({ cat: c.cat, name: c.name, ticked: tk });
  });
  candidates.sort(function (a, b) { return a.ticked.length - b.ticked.length; });

  var cr = criteria[ti], dentGap = [];
  if (d.total < cr.total) dentGap.push('ทันตแพทย์รวม ' + d.total + '/' + cr.total + ' คน');
  if (d.post < cr.post) dentGap.push('หลังปริญญา ' + d.post + '/' + cr.post + ' คน');
  if (d.board < cr.board) dentGap.push('board ' + d.board + '/' + cr.board + ' สาขา');

  var achieved = -1;
  for (var li = 0; li <= ti; li++) if (check(li).pass) achieved = li;

  return {
    pass: t.pass, achieved: achieved,
    basePass: t.base, mainCapable: t.mainCap, mainTotal: t.mainN,
    otherSat: t.otherSat, otherMin: t.otherMin, otherPass: otherPass,
    shortfall: Math.max(0, t.otherMin - t.otherSat),
    dentPass: dentOk(ti), dentGap: dentGap,
    blocking: blocking, optional: optional, candidates: candidates, perCat: perCat
  };
}
