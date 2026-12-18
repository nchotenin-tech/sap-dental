/* หน้าเว็บแบบประเมิน SAP ทันตกรรม: เรียกข้อมูลผ่าน /api ของ Cloudflare Worker */
"use strict";
var DATA=null, LV=[], CATS=[], ITEM_BY_ID={}, H_BY={};
var USER=null, CAN_EDIT=false, logoutArmed=false;
var work={};       // code -> working copy {ticks:{}, total, post, board, assessor, position, status, updatedAt, dirty}
var cur=null, saving=false;
var openState={};
var $=function(id){return document.getElementById(id);};
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
function fmtTime(iso){ if(!iso) return ""; try{ return new Date(iso).toLocaleString("th-TH",{dateStyle:"medium",timeStyle:"short"}); }catch(e){ return iso; } }
var toastT; function toast(msg,isErr){ var t=$("toast"); t.textContent=msg; t.className="toast"+(isErr?" err":""); t.hidden=false; clearTimeout(toastT); toastT=setTimeout(function(){t.hidden=true;},isErr?6000:2800); }
var CHEV='<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';

/* ---------------- load ---------------- */
function api(path,body){
  var opt=body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{headers:{"accept":"application/json"}};
  return fetch(path,opt).then(function(r){
    return r.json().catch(function(){ throw new Error("เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (HTTP "+r.status+")"); }).then(function(j){
      if(r.status===401 && path!=="/api/login" && path!=="/api/me"){ showLogin(j.error||"กรุณาเข้าสู่ระบบ"); }
      if(!j.ok){ var e=new Error(j.error||"เกิดข้อผิดพลาด"); e.status=r.status; throw e; }
      return j.data;
    });
  });
}

/* ---------------- login ---------------- */
var TYPE_LABEL={"รพ.":"โรงพยาบาล","จังหวัด":"ผู้ดูแลจังหวัด","เขต":"ผู้ดูแลเขต"};
function showLogin(msg){
  USER=null; DATA=null; work={}; cur=null; openState={};
  ["assess","dash","ref"].forEach(function(v){ $("view-"+v).hidden=true; });
  $("tabs").hidden=true; $("userBox").hidden=true; $("pwBanner").hidden=true; $("roBanner").hidden=true;
  $("loading").hidden=true; $("loadError").hidden=true;
  $("view-login").hidden=false;
  var err=$("loginErr"); err.className="lerr"; err.hidden=!msg; err.textContent=msg||"";
  $("loginPass").value="";
  loadLoginList();
  setTimeout(function(){ (loginUsername()?$("loginPass"):(LOGIN_ADMIN()?$("loginUser"):$("loginProv"))).focus(); },0);
}
/* login ด้วย dropdown จังหวัด > โรงพยาบาล รายชื่อจาก /data/hospitals.json (ไฟล์ในเว็บ โหลดได้ก่อน login) */
var LOGIN_HOSP=null, ADMIN_OPT="__admin";
var LOGIN_ADMIN=function(){ return $("loginProv").value===ADMIN_OPT; };
function lsGet(k){ try{ return localStorage.getItem(k)||""; }catch(e){ return ""; } }
function lsSet(k,v){ try{ localStorage.setItem(k,v); }catch(e){} }
function loadLoginList(){
  if(LOGIN_HOSP) return;
  fetch("/data/hospitals.json").then(function(r){ if(!r.ok) throw new Error(); return r.json(); }).then(function(list){
    LOGIN_HOSP=list.slice().sort(function(a,b){ return a.n.localeCompare(b.n,"th"); });
    var provs=[]; LOGIN_HOSP.forEach(function(h){ if(provs.indexOf(h.p)<0) provs.push(h.p); });
    provs.sort(function(a,b){ return a.localeCompare(b,"th"); });
    $("loginProv").innerHTML='<option value="">เลือกจังหวัด</option>'+provs.map(function(p){
      var n=LOGIN_HOSP.filter(function(h){return h.p===p;}).length;
      return '<option value="'+esc(p)+'">'+esc(p)+' ('+n+' รพ.)</option>';
    }).join("")+'<option value="'+ADMIN_OPT+'">ผู้ดูแลระบบ (พิมพ์ชื่อผู้ใช้)</option>';
    var lp=lsGet("sapd_prov"), lh=lsGet("sapd_hosp");
    if(lp && (provs.indexOf(lp)>=0 || lp===ADMIN_OPT)){ $("loginProv").value=lp; loginProvChanged(); if(lh && lp!==ADMIN_OPT){ $("loginHosp").value=lh; loginHospChanged(); } }
  }).catch(function(){
    LOGIN_HOSP=[]; $("loginProv").innerHTML='<option value="'+ADMIN_OPT+'">โหลดรายชื่อไม่สำเร็จ (พิมพ์ชื่อผู้ใช้)</option>'; loginProvChanged();
  });
}
function loginProvChanged(){
  var p=$("loginProv").value, admin=LOGIN_ADMIN(), sel=$("loginHosp");
  $("loginHospWrap").hidden=admin; $("loginUserWrap").hidden=!admin;
  if(admin){ sel.innerHTML=""; $("loginHint").innerHTML="บัญชีผู้ดูแลจังหวัด/เขต เช่น admin-r9 · ลืมรหัสผ่านติดต่อผู้ดูแลระบบของเขต"; return; }
  $("loginUser").value="";
  var hs=(LOGIN_HOSP||[]).filter(function(h){return h.p===p;});
  sel.disabled=!p;
  sel.innerHTML=p?'<option value="">เลือกโรงพยาบาล</option>'+hs.map(function(h){return '<option value="'+esc(h.c)+'">'+esc(h.n)+'</option>';}).join(""):'<option value="">เลือกจังหวัดก่อน</option>';
  loginHospChanged();
}
function loginHospChanged(){
  var c=$("loginHosp").value;
  $("loginHint").innerHTML=c?'รหัสหน่วยบริการ <b>'+esc(c)+'</b> · รหัสผ่านเริ่มต้นคือ <b>hos'+esc(c)+'</b> (ถ้ายังไม่ได้เปลี่ยน) · ลืมรหัสผ่านติดต่อผู้ดูแลระบบของเขต'
    :"รหัสผ่านเริ่มต้นของโรงพยาบาลคือ hos ตามด้วยรหัสหน่วยบริการ · ลืมรหัสผ่านติดต่อผู้ดูแลระบบของเขต";
}
function loginUsername(){ return LOGIN_ADMIN()?$("loginUser").value.trim():$("loginHosp").value; }
$("loginProv").addEventListener("change",function(){ $("loginErr").hidden=true; loginProvChanged(); (LOGIN_ADMIN()?$("loginUser"):$("loginHosp")).focus(); });
$("loginHosp").addEventListener("change",function(){ $("loginErr").hidden=true; loginHospChanged(); if($("loginHosp").value) $("loginPass").focus(); });
function startApp(){
  $("view-login").hidden=true; $("loadError").hidden=true; $("loading").hidden=false;
  $("userName").textContent=USER.name; $("userRole").textContent=TYPE_LABEL[USER.type]+(USER.type==="จังหวัด"?" "+USER.province:"");
  $("userBox").hidden=false;
  $("pwBanner").hidden=!USER.defaultPassword;
  load(false);
}
$("loginForm").addEventListener("submit",function(e){
  e.preventDefault();
  var u=loginUsername(), p=$("loginPass").value, err=$("loginErr");
  if(!u){ err.hidden=false; err.className="lerr"; err.textContent=LOGIN_ADMIN()?"กรอกชื่อผู้ใช้":($("loginProv").value?"เลือกโรงพยาบาล":"เลือกจังหวัดและโรงพยาบาล"); return; }
  if(!p){ err.hidden=false; err.className="lerr"; err.textContent="กรอกรหัสผ่าน"; $("loginPass").focus(); return; }
  $("loginBtn").disabled=true; $("loginBtn").textContent="กำลังตรวจสอบ…"; err.hidden=true;
  api("/api/login",{username:u,password:p}).then(function(d){
    $("loginBtn").disabled=false; $("loginBtn").textContent="เข้าสู่ระบบ";
    lsSet("sapd_prov",$("loginProv").value); lsSet("sapd_hosp",LOGIN_ADMIN()?"":$("loginHosp").value);
    USER=d.user; startApp();
  }).catch(function(ex){
    $("loginBtn").disabled=false; $("loginBtn").textContent="เข้าสู่ระบบ";
    err.hidden=false; err.textContent=ex.message; $("loginPass").value=""; $("loginPass").focus();
  });
});
$("logoutBtn").addEventListener("click",function(){
  var dirty=Object.keys(work).some(function(k){return work[k].dirty;});
  if(dirty && !logoutArmed){ logoutArmed=true; toast("มีการแก้ไขที่ยังไม่บันทึก กดออกจากระบบอีกครั้งภายใน 5 วินาทีเพื่อยืนยัน",true); setTimeout(function(){logoutArmed=false;},5000); return; }
  logoutArmed=false;
  api("/api/logout",{}).catch(function(){}).then(function(){ showLogin("ออกจากระบบแล้ว"); $("loginErr").className="lerr ok"; });
});
function load(keepWork){
  api("/api/init").then(function(d){ boot(d,keepWork); }).catch(function(e){
    if(e.status===401) return;
    $("loading").hidden=true; $("loadError").hidden=false;
    $("loadError").textContent="โหลดข้อมูลไม่สำเร็จ: "+(e&&e.message?e.message:e);
  });
}
function boot(d,keepWork){
  if(!d.hospitals.length){ $("loading").hidden=true; $("loadError").hidden=false; $("loadError").textContent="ไม่พบโรงพยาบาลของบัญชีนี้ในชีต รพ ของระบบ SAP กรุณาติดต่อผู้ดูแลระบบ"; return; }
  DATA=d; LV=d.criteria.map(function(c){return c.level;}); CAN_EDIT=!!d.canEdit;
  ITEM_BY_ID={}; d.items.forEach(function(it){ ITEM_BY_ID[it.id]=it; });
  var map={}; CATS=[];
  d.items.forEach(function(it){
    if(!map[it.cat]){ map[it.cat]={cat:it.cat,n:it.catName,g:it.group==="ปฐมภูมิ"?"base":(it.group==="สาขาหลัก"?"main":"other"),items:[]}; CATS.push(map[it.cat]); }
    map[it.cat].items.push(it);
  });
  CATS.sort(function(a,b){return a.cat-b.cat;});
  H_BY={}; d.hospitals.forEach(function(h){ H_BY[h.code]=h; });
  d.hospitals.forEach(function(h){
    if(keepWork && work[h.code] && work[h.code].dirty) return;
    var r=d.records[h.code]||{};
    var ticks={}; (r.ticks||[]).forEach(function(id){ ticks[id]=true; });
    work[h.code]={ticks:ticks,total:r.total==null?null:r.total,post:r.post==null?null:r.post,board:r.board==null?null:r.board,
      assessor:r.assessor||"",position:r.position||"",status:r.status||"",updatedAt:r.updatedAt||"",dirty:false};
  });
  var first=!cur;
  if(!cur || !H_BY[cur]){ var saved=null; try{ saved=localStorage.getItem("sap-last-hosp"); }catch(e){} cur=(saved&&H_BY[saved])?saved:d.hospitals[0].code; }
  $("loading").hidden=true; $("tabs").hidden=false;
  $("tab-dash").hidden=CAN_EDIT;                       // โรงพยาบาลเห็นเฉพาะของตัวเอง ไม่มีหน้าภาพรวม
  $("roBanner").hidden=CAN_EDIT;
  $("hospSel").disabled=d.hospitals.length<2;
  renderSel(); fillFilters(); renderRule();
  $("loadedAt").textContent="ข้อมูล ณ "+fmtTime(d.loadedAt);
  go(first?(CAN_EDIT?"assess":"dash"):(currentView()||"assess"));
}

/* ---------------- evaluation wrapper ---------------- */
function evalHosp(h){
  var w=work[h.code];
  var res=sapEvaluate(h.tgt,w.ticks,{total:w.total,post:w.post,board:w.board},DATA.items,DATA.criteria);
  var started=Object.keys(w.ticks).length>0||w.total!=null||w.post!=null||w.board!=null;
  res.status=w.status==="ยืนยันแล้ว"?"done":((w.status==="ร่าง"||started)?"draft":"none");
  res.actualText=res.status==="none"?"ยังไม่ประเมิน":(res.achieved<0?"ต่ำกว่าเกณฑ์ S":LV[res.achieved]);
  res.blockingSet={}; res.blocking.forEach(function(id){res.blockingSet[id]=true;});
  return res;
}
function savedEval(h){ // ผลตามที่บันทึกในชีต (ใช้ในภาพรวม)
  var r=DATA.records[h.code]; if(!r) return null;
  var t={}; r.ticks.forEach(function(id){t[id]=true;});
  var res=sapEvaluate(h.tgt,t,{total:r.total,post:r.post,board:r.board},DATA.items,DATA.criteria);
  res.status=r.status; res.rec=r;
  res.actualText=res.achieved<0?"ต่ำกว่าเกณฑ์ S":LV[res.achieved];
  res.blockingSet={}; res.blocking.forEach(function(id){res.blockingSet[id]=true;});
  return res;
}

/* ---------------- assess ---------------- */
function renderSel(){
  var sel=$("hospSel");
  var opt=function(h){
    var w=work[h.code], mark=w.dirty?" • ยังไม่บันทึก":(w.status==="ยืนยันแล้ว"?" ✓":(w.status==="ร่าง"?" (ร่าง)":""));
    return '<option value="'+esc(h.code)+'">'+esc(h.name)+' — เป้าหมาย '+LV[h.tgt]+mark+'</option>';
  };
  var provs=provinces();
  sel.innerHTML=provs.length>1 ? provs.map(function(p){ return '<optgroup label="จ.'+esc(p)+'">'+DATA.hospitals.filter(function(h){return h.province===p;}).map(opt).join("")+'</optgroup>'; }).join("")
    : DATA.hospitals.map(opt).join("");
  sel.value=cur;
}
function provinces(){ var seen={}, out=[]; DATA.hospitals.forEach(function(h){ if(h.province&&!seen[h.province]){ seen[h.province]=1; out.push(h.province); } }); return out; }
function specIcon(cat,cls){
  return '<img class="'+(cls||"spec-ic")+'" src="/icons/spec-'+cat+'.webp" alt="" width="40" height="40" loading="lazy" onerror="this.style.visibility=\'hidden\'">';
}
function catStatus(x,res){
  if(x.shown===0) return ["cs-ok","ไม่มีงานในระดับนี้"];
  if(x.capable) return ["cs-ok","ทำได้ครบ"];
  if(x.kind==="other" && res.otherPass) return ["cs-opt","ไม่กระทบเกณฑ์"];
  return ["cs-bad","ต้องพัฒนา"];
}
function renderAssess(){
  var h=H_BY[cur], ti=h.tgt, w=work[cur], res=evalHosp(h);
  $("tgtLbl").textContent=LV[ti];
  $("howtoScope").textContent= ti===0 ? "แสดงงานระดับ S (ระดับเป้าหมายของ รพ.)" : "แสดงงานตั้งแต่ระดับ S ถึง "+LV[ti]+" (ระดับเป้าหมายของ รพ.) ระดับที่สูงกว่าต้องทำงานของระดับต่ำกว่าได้ด้วย";
  var html="";
  CATS.forEach(function(c,ci){
    var x=res.perCat[c.cat], key=cur+"|"+ci;
    var isOpen=openState[key]!==undefined?openState[key]:true;
    var st=catStatus(x,res);
    var tag=c.g==="main"?'<span class="tag main">สาขาหลัก</span>':(c.g==="other"?'<span class="tag other">งานเฉพาะทางอื่น</span>':'');
    html+='<details class="cat '+(c.g==="main"?"main":"")+'" data-ci="'+ci+'"'+(isOpen?" open":"")+'><summary>'+CHEV+
      specIcon(c.cat)+'<span class="cat-name">'+c.cat+'. '+esc(c.n)+tag+'</span>'+
      '<span class="cnt" id="cnt-'+ci+'">'+(x.shown?('ทำไม่ได้ <b>'+x.ticked.length+'</b>/'+x.shown):'')+'</span>'+
      '<span class="cstat '+st[0]+'" id="cst-'+ci+'">'+st[1]+'</span></summary><div class="cat-body">';
    if(x.shown===0) html+='<div class="emptynote">ไม่มีงานที่ต้องประเมินในระดับ '+(ti===0?"S":"S–"+LV[ti])+'</div>';
    var noNew=[];
    for(var lv=0;lv<=ti;lv++){
      var items=c.items.filter(function(it){return it.lv===lv;});
      if(items.length){
        html+='<div class="lvgroup"><div class="lvhead"><span class="lvb">'+LV[lv]+'</span><span>ติ๊กเลือก งานระดับ '+LV[lv]+' <span class="cantword">ที่ยังทำไม่ได้</span></span></div><div class="items">';
        items.forEach(function(it){
          var on=!!w.ticks[it.id];
          html+='<label class="item'+(on?" is-cant":"")+'" for="chk-'+esc(it.id)+'"><input type="checkbox" id="chk-'+esc(it.id)+'" data-id="'+esc(it.id)+'"'+(on?" checked":"")+(CAN_EDIT?"":" disabled")+'>'+
                '<span class="txt">'+esc(it.text)+'</span><span class="cant">ทำไม่ได้</span></label>';
        });
        html+='</div></div>';
      } else if(lv>0 && x.shown>0){
        noNew.push(LV[lv]);
      }
    }
    if(noNew.length) html+='<div class="samenote">ระดับ '+noNew.join(", ")+' ไม่มีงานเพิ่มจากระดับก่อนหน้า</div>';
    html+='</div></details>';
  });
  $("catList").innerHTML=html;
  var cr=DATA.criteria[ti], req=[];
  if(cr.total) req.push("ทันตแพทย์ "+cr.total+" คนขึ้นไป"); if(cr.post) req.push("หลังปริญญา "+cr.post+" คน"); if(cr.board) req.push("board "+cr.board+" สาขา");
  $("dentCard").innerHTML='<span class="cat-name">ทันตแพทย์ <span style="color:var(--bad)">*</span></span><p>นับรวม part-time และผู้ลาศึกษาต่อ · หลังปริญญา = หลักสูตร 4 เดือนขึ้นไปถึงทันตแพทย์ประจำบ้านที่ยังไม่ได้ board · board = วุฒิบัตร/อนุมัติบัตร · ไม่มีให้ใส่ 0 · เกณฑ์ระดับ '+LV[ti]+': <b>'+req.join(", ")+'</b></p>'+
    '<div class="grid3">'+numField("total","ทันตแพทย์ทั้งหมด (คน)",w.total)+numField("post","หลังปริญญา (คน)",w.post)+numField("board","board (สาขา)",w.board)+'</div>';
  $("whoCard").innerHTML='<span class="cat-name">ผู้ประเมิน</span><p>ผู้รับผิดชอบงานทันตกรรมของ รพ. เป็นผู้ยืนยันผล</p><div class="grid3">'+
    txtField("assessor","ชื่อ-สกุล",w.assessor,true)+txtField("position","ตำแหน่ง",w.position)+'</div>';
  if(!CAN_EDIT) document.querySelectorAll("#dentCard input,#whoCard input").forEach(function(i){ i.disabled=true; });
  document.querySelector(".savebar").hidden=!CAN_EDIT;
  ["total","post","board"].forEach(function(f){ $("f_"+f).addEventListener("input",function(e){ var v=e.target.value; work[cur][f]=v===""?null:Math.max(0,parseInt(v,10)||0); markDirty(); renderResult(); }); });
  ["assessor","position"].forEach(function(f){ $("f_"+f).addEventListener("input",function(e){ work[cur][f]=e.target.value; markDirty(); }); });
  renderSaved(); renderResult();
}
function numField(f,label,v){ return '<label class="field" for="f_'+f+'">'+label+' <input type="number" inputmode="numeric" min="0" id="f_'+f+'" value="'+(v==null?"":v)+'"></label>'; }
function txtField(f,label,v,req,type){ return '<label class="field" for="f_'+f+'"><span>'+label+(req?' <span class="req">*</span>':'')+'</span><input type="'+(type||"text")+'" id="f_'+f+'" value="'+esc(v)+'" autocomplete="off"></label>'; }
function markDirty(){ var w=work[cur]; if(!w.dirty){ w.dirty=true; renderSel(); } renderSaved(); }
function renderSaved(){
  var w=work[cur], el=$("savedAt");
  if(w.dirty){ el.className="savedat dirty"; el.textContent="มีการแก้ไขที่ยังไม่บันทึก"; }
  else if(w.status==="ยืนยันแล้ว"){ el.className="savedat ok"; el.textContent="ยืนยันแล้ว · บันทึกล่าสุด "+fmtTime(w.updatedAt); }
  else if(w.status==="ร่าง"){ el.className="savedat"; el.textContent="บันทึกร่างแล้ว "+fmtTime(w.updatedAt)+" · กดยืนยันเพื่อส่งผลเข้าภาพรวม"; }
  else { el.className="savedat"; el.textContent="ติ๊กครบแล้วกดยืนยัน เพื่อส่งผลเข้าภาพรวม"; }
  $("confirmBtn").textContent=w.status==="ยืนยันแล้ว"?"บันทึกการแก้ไข":"ยืนยันผลประเมิน";
  $("draftBtn").hidden=w.status==="ยืนยันแล้ว";
}
$("catList").addEventListener("change",function(e){
  var t=e.target; if(!t.matches('input[type="checkbox"][data-id]')) return;
  var id=t.getAttribute("data-id");
  if(t.checked) work[cur].ticks[id]=true; else delete work[cur].ticks[id];
  t.closest(".item").classList.toggle("is-cant",t.checked);
  markDirty();
  var res=evalHosp(H_BY[cur]);
  CATS.forEach(function(c,ci){ var x=res.perCat[c.cat], cnt=$("cnt-"+ci), cs=$("cst-"+ci); if(!cnt) return;
    if(x.shown) cnt.innerHTML='ทำไม่ได้ <b>'+x.ticked.length+'</b>/'+x.shown;
    var st=catStatus(x,res); cs.className="cstat "+st[0]; cs.textContent=st[1]; });
  renderResult();
});
function setAllOpen(open){
  document.querySelectorAll("#catList details.cat").forEach(function(d){ d.open=open; openState[cur+"|"+d.getAttribute("data-ci")]=open; });
}
$("collapseAll").addEventListener("click",function(){ setAllOpen(false); });
$("expandAll").addEventListener("click",function(){ setAllOpen(true); });
$("catList").addEventListener("toggle",function(e){ var d=e.target; if(d.matches&&d.matches("details.cat")) openState[cur+"|"+d.getAttribute("data-ci")]=d.open; },true);

function save(status){
  if(saving) return;
  var w=work[cur], h=H_BY[cur];
  if(status==="ยืนยันแล้ว"){
    if(w.total==null||w.post==null||w.board==null){ toast("กรอกจำนวนทันตแพทย์ให้ครบ 3 ช่องก่อนยืนยัน (ไม่มีให้ใส่ 0)",true); $("f_total").focus(); return; }
    if(!String(w.assessor||"").trim()){ toast("กรอกชื่อผู้ประเมินก่อนยืนยัน",true); $("f_assessor").focus(); return; }
  }
  saving=true; $("draftBtn").disabled=$("confirmBtn").disabled=true;
  $("savedAt").className="savedat"; $("savedAt").textContent="กำลังบันทึกลง Google Sheet…";
  var payload={code:cur,status:status,ticks:Object.keys(w.ticks),total:w.total,post:w.post,board:w.board,assessor:w.assessor,position:w.position};
  var code=cur;
  api("/api/save",payload).then(function(r){
    saving=false; $("draftBtn").disabled=$("confirmBtn").disabled=false;
    var ww=work[code]; ww.status=r.status; ww.updatedAt=r.savedAt; ww.dirty=false;
    DATA.records[code]={status:r.status,ticks:Object.keys(ww.ticks).filter(function(id){return ITEM_BY_ID[id]&&ITEM_BY_ID[id].lv<=H_BY[code].tgt;}),
      total:ww.total,post:ww.post,board:ww.board,assessor:ww.assessor,position:ww.position,updatedAt:r.savedAt};
    renderSel(); if(code===cur){ renderSaved(); renderResult(); }
    toast((r.status==="ยืนยันแล้ว"?"ยืนยันผลแล้ว: ":"บันทึกร่างแล้ว: ")+H_BY[code].name+" · "+r.result);
  }).catch(function(e){
    saving=false; $("draftBtn").disabled=$("confirmBtn").disabled=false;
    $("savedAt").className="savedat err"; $("savedAt").textContent="บันทึกไม่สำเร็จ: "+(e&&e.message?e.message:e);
    toast("บันทึกไม่สำเร็จ: "+(e&&e.message?e.message:e),true);
  });
}
$("draftBtn").addEventListener("click",function(){ save("ร่าง"); });
$("confirmBtn").addEventListener("click",function(){ save("ยืนยันแล้ว"); });
window.addEventListener("beforeunload",function(e){ if(Object.keys(work).some(function(k){return work[k].dirty;})){ e.preventDefault(); e.returnValue=""; } });

function renderResult(){
  var h=H_BY[cur], res=evalHosp(h), ti=h.tgt;
  var cls=res.status==="none"?"none":(res.pass?"pass":"fail");
  var big=res.status==="none"?"ยังไม่ได้ประเมิน":(res.pass?"✓ ผ่านเกณฑ์ระดับ "+LV[ti]:"ยังไม่ผ่านเกณฑ์ระดับ "+LV[ti]);
  var html='<div class="verdict '+cls+'"><div class="sub">'+esc(h.name)+'</div><div class="big">'+big+'</div>'+
    '<div class="sub">ระดับที่ผ่านเกณฑ์จริง: <b>'+res.actualText+'</b></div></div>';
  var row=function(k,ok,v){return '<div class="brow"><span class="k">'+k+'</span><span class="v '+(ok?"ok":"bad")+'">'+v+'</span></div>';};
  var base=res.perCat[CATS[0].cat];
  html+='<div style="margin-top:8px">'+
    row("ทันตกรรมปฐมภูมิ",res.basePass,res.basePass?"ทำได้ครบ":"ขาด "+base.ticked.length+" งาน")+
    row("สาขาหลัก "+res.mainTotal+" สาขา",res.mainCapable===res.mainTotal,res.mainCapable===res.mainTotal?"ครบ "+res.mainTotal+"/"+res.mainTotal:"ผ่าน "+res.mainCapable+"/"+res.mainTotal+" สาขา")+
    row("งานเฉพาะทางอื่น",res.otherPass,"ผ่าน "+res.otherSat+" สาขา (ต้อง ≥ "+res.otherMin+")")+
    row("ทันตแพทย์",res.dentPass,res.dentPass?"ผ่าน":"ยังไม่ถึงเกณฑ์")+'</div>';
  var li=function(id){ var it=ITEM_BY_ID[id]; return '<li><span class="lvb">'+LV[it.lv]+'</span><span class="t">'+esc(it.text)+'<small>'+esc(it.catName)+'</small></span></li>'; };
  var mustFix=res.blocking.filter(function(id){ var k=ITEM_BY_ID[id].group; return k==="ปฐมภูมิ"||k==="สาขาหลัก"; });
  html+='<div class="gaps">';
  if(mustFix.length) html+='<div><h4 class="bad">ต้องพัฒนาให้ทำได้ ('+mustFix.length+' งาน)</h4><ul class="gl bad">'+mustFix.map(li).join("")+'</ul></div>';
  if(!res.otherPass){
    html+='<div><h4 class="bad">งานเฉพาะทางอื่น: ต้องทำได้ครบเพิ่มอีก '+res.shortfall+' สาขา</h4><p class="hint">'+(res.otherMin>=7?"ระดับนี้ต้องทำได้ทุกสาขา ต้องพัฒนาทุกงานด้านล่าง":"เลือกพัฒนาสาขาที่ใกล้ครบที่สุดก่อน")+'</p>';
    res.candidates.forEach(function(x){ html+='<div class="cand"><b>'+esc(x.name)+'</b> ขาด '+x.ticked.length+' งาน</div><ul class="gl bad" style="margin:5px 0 8px">'+x.ticked.map(li).join("")+'</ul>'; });
    html+='</div>';
  }
  if(!res.dentPass && res.status!=="none") html+='<div><h4 class="bad">ทันตแพทย์ยังไม่ถึงเกณฑ์</h4><ul class="gl bad">'+res.dentGap.map(function(d){return '<li><span class="lvb">ทพ.</span><span class="t">'+esc(d)+'</span></li>';}).join("")+'</ul></div>';
  if(res.optional.length) html+='<div><h4 class="opt">ทำไม่ได้ แต่ไม่กระทบการผ่านเกณฑ์ ('+res.optional.length+' งาน)</h4><p class="hint">งานเฉพาะทางอื่นผ่านครบจำนวนสาขาแล้ว งานเหล่านี้เป็นโอกาสพัฒนาเพิ่ม</p><ul class="gl opt">'+res.optional.map(li).join("")+'</ul></div>';
  html+='</div>';
  if(res.status!=="none" && res.pass && !res.blocking.length && !res.optional.length) html+='<div class="alldone">ทำได้ทุกงานถึงระดับ '+LV[ti]+'</div>';
  if(res.status==="none") html+='<p style="font-size:.85rem;color:var(--muted);text-align:center;margin:12px 0 0">ติ๊กงานที่ทำไม่ได้ และกรอกจำนวนทันตแพทย์ ผลจะคำนวณทันที</p>';
  $("resultPanel").innerHTML=html;
}

/* ---------------- dashboard ---------------- */
function dashHospitals(){ var p=$("fProv").value||"all"; return DATA.hospitals.filter(function(h){ return p==="all"||h.province===p; }); }
function renderDash(){
  var HS=dashHospitals(), multi=provinces().length>1;
  var ev={}; HS.forEach(function(h){ ev[h.code]=savedEval(h); });
  var done=HS.filter(function(h){ return ev[h.code]&&ev[h.code].status==="ยืนยันแล้ว"; });
  var drafts=HS.filter(function(h){ return ev[h.code]&&ev[h.code].status==="ร่าง"; }).length;
  var pass=done.filter(function(h){return ev[h.code].pass;}).length;
  $("tiles").innerHTML=tile("all",HS.length,"โรงพยาบาลทั้งหมด")+tile("ok",pass,"ผ่านเกณฑ์ระดับเป้าหมาย")+tile("bad",done.length-pass,"ยังไม่ผ่าน (ต้องพัฒนา)")+tile("none",HS.length-done.length,"ยังไม่ยืนยัน"+(drafts?" (ร่าง "+drafts+")":""));
  var rank=function(h){ var e=ev[h.code]; return !e||e.status!=="ยืนยันแล้ว"?2:(e.pass?1:0); };
  var order=HS.slice().sort(function(a,b){ return rank(a)-rank(b)||b.tgt-a.tgt; });
  var t='<thead><tr><th>โรงพยาบาล</th>'+(multi?'<th>จังหวัด</th>':'')+'<th>เป้าหมาย</th><th>ผ่านจริง</th><th>สถานะ</th><th>งานที่ต้องพัฒนา</th><th>ทำไม่ได้ทั้งหมด</th><th>ทันตแพทย์</th><th>บันทึกล่าสุด</th></tr></thead><tbody>';
  order.forEach(function(h){ var e=ev[h.code], show=e&&e.status==="ยืนยันแล้ว";
    var sp=!e?'<span class="spill sp-none">ยังไม่ประเมิน</span>':(e.status==="ร่าง"?'<span class="spill sp-draft">ร่าง</span>':(e.pass?'<span class="spill sp-ok">ผ่าน</span>':'<span class="spill sp-bad">ยังไม่ผ่าน</span>'));
    t+='<tr class="click" data-code="'+esc(h.code)+'"><td><b>'+esc(h.name)+'</b></td>'+(multi?'<td>'+esc(h.province)+'</td>':'')+'<td class="num"><span class="lvb">'+LV[h.tgt]+'</span></td>'+
      '<td class="num">'+(show?e.actualText:"–")+'</td><td>'+sp+'</td>'+
      '<td class="num">'+(show?(e.blocking.length?'<b style="color:var(--bad)">'+e.blocking.length+'</b>':"0"):"–")+'</td>'+
      '<td class="num">'+(show?(e.blocking.length+e.optional.length):"–")+'</td>'+
      '<td class="num">'+(show?(e.dentPass?'<span style="color:var(--ok);font-weight:700">ผ่าน</span>':'<span style="color:var(--bad);font-weight:700">ไม่ถึง</span>'):"–")+'</td>'+
      '<td>'+(e?fmtTime(e.rec.updatedAt):"")+'</td></tr>';
  });
  $("statusTable").innerHTML=t+'</tbody>';
  $("statusTable").querySelectorAll("tr.click").forEach(function(tr){ tr.addEventListener("click",function(){ cur=tr.getAttribute("data-code"); $("hospSel").value=cur; go("assess"); }); });
  renderItemRank(ev,done); renderReports(ev,done);
}
function tile(c,n,l){ return '<div class="tile '+c+'"><div class="n">'+n+'</div><div class="l">'+l+'</div></div>'; }
function renderItemRank(ev,done){
  var fc=$("fCat").value, fl=$("fLv").value, fb=$("fBlock").checked, rows=[];
  DATA.items.forEach(function(it){
    if(fc!=="all" && String(it.cat)!==fc) return;
    if(fl!=="all" && String(it.lv)!==fl) return;
    var elig=done.filter(function(h){return h.tgt>=it.lv;});
    var cant=elig.filter(function(h){ return ev[h.code].rec.ticks.indexOf(it.id)>=0; });
    if(fb) cant=cant.filter(function(h){ return ev[h.code].blockingSet[it.id]; });
    if(cant.length) rows.push({it:it,elig:elig,cant:cant});
  });
  rows.sort(function(a,b){ return b.cant.length-a.cant.length || b.cant.length/b.elig.length-a.cant.length/a.elig.length || a.it.lv-b.it.lv; });
  if(!done.length){ $("itemRank").innerHTML='<div class="empty-state">ยังไม่มี รพ. ที่ยืนยันผลประเมิน · เมื่อ รพ. ติ๊กงานที่ทำไม่ได้และกดยืนยัน รายการจะแสดงที่นี่</div>'; return; }
  if(!rows.length){ $("itemRank").innerHTML='<div class="empty-state">ไม่มีงานที่ รพ. ทำไม่ได้ตามตัวกรองนี้</div>'; return; }
  $("itemRank").innerHTML=rows.map(function(o){
    var pct=Math.round(o.cant.length/o.elig.length*100);
    var chips=o.cant.map(function(h){ return '<span class="hchip'+(ev[h.code].blockingSet[o.it.id]?"":" opt")+'">'+esc(h.name.replace("รพ.",""))+'</span>'; }).join("");
    return '<div class="irow"><div><div class="it">'+esc(o.it.text)+'</div><div class="meta"><span class="lvb">'+LV[o.it.lv]+'</span>'+o.it.cat+'. '+esc(o.it.catName)+'</div><div class="hchips">'+chips+'</div></div>'+
      '<div class="meter"><div class="mt"><b>'+o.cant.length+'</b> / '+o.elig.length+' รพ.</div><div class="track"><div class="fill" style="width:'+pct+'%"></div></div></div></div>';
  }).join("");
}
function renderReports(ev,done){
  if(!done.length){ $("reports").innerHTML='<div class="empty-state" style="grid-column:1/-1">ยังไม่มี รพ. ที่ยืนยันผลประเมิน</div>'; return; }
  var list=done.slice().sort(function(a,b){ return (ev[a.code].pass?1:0)-(ev[b.code].pass?1:0) || ev[b.code].blocking.length-ev[a.code].blocking.length; });
  $("reports").innerHTML=list.map(function(h){
    var e=ev[h.code], body="", groups={};
    e.blocking.concat(e.optional).forEach(function(id){ var it=ITEM_BY_ID[id]; (groups[it.cat]=groups[it.cat]||[]).push(it); });
    Object.keys(groups).sort(function(a,b){return a-b;}).forEach(function(c){
      body+='<div class="rsec">'+specIcon(c,"spec-ic xs")+c+'. '+esc(groups[c][0].catName)+'</div><ul>'+groups[c].map(function(it){ var b=e.blockingSet[it.id]; return '<li class="'+(b?"":"opt")+'"><span class="lvb">'+LV[it.lv]+'</span><span>'+esc(it.text)+(b?"":" <small>(ไม่กระทบเกณฑ์)</small>")+'</span></li>'; }).join("")+'</ul>';
    });
    if(!e.otherPass) body+='<div class="rnote">งานเฉพาะทางอื่นผ่าน '+e.otherSat+' สาขา ต้องทำได้ครบเพิ่มอีก '+e.shortfall+' สาขา</div>';
    if(!e.dentPass) body+='<div class="rnote">ทันตแพทย์: '+esc(e.dentGap.join(" · "))+'</div>';
    if(!body) body='<div class="clean">ทำได้ทุกงานถึงระดับ '+LV[h.tgt]+'</div>';
    body+='<div class="by">ผู้ประเมิน: '+esc(e.rec.assessor||"-")+(e.rec.position?" ("+esc(e.rec.position)+")":"")+' · '+fmtTime(e.rec.updatedAt)+'</div>';
    return '<article class="rcard"><header><span class="lvb">'+LV[h.tgt]+'</span><h3>'+esc(h.name)+'</h3>'+(e.pass?'<span class="spill sp-ok">ผ่าน</span>':'<span class="spill sp-bad">ยังไม่ผ่าน</span>')+'</header>'+body+'</article>';
  }).join("");
}
function buildTSV(){
  var lines=[["hcode","โรงพยาบาล","จังหวัด","ระดับเป้าหมาย","ผลประเมิน","สาขา","ระดับของงาน","งานที่ทำไม่ได้","ผลต่อเกณฑ์"].join("\t")];
  dashHospitals().forEach(function(h){ var e=savedEval(h); if(!e||e.status!=="ยืนยันแล้ว") return;
    var st=e.pass?"ผ่าน":"ไม่ผ่าน";
    e.blocking.concat(e.optional).forEach(function(id){ var it=ITEM_BY_ID[id]; lines.push([h.code,h.name,h.province,LV[h.tgt],st,it.catName,LV[it.lv],it.text,e.blockingSet[id]?"ต้องพัฒนา":"ไม่กระทบเกณฑ์"].join("\t")); });
    if(!e.dentPass) lines.push([h.code,h.name,h.province,LV[h.tgt],st,"ทันตแพทย์","",e.dentGap.join(", "),"ต้องพัฒนา"].join("\t"));
    if(!e.blocking.length&&!e.optional.length&&e.dentPass) lines.push([h.code,h.name,h.province,LV[h.tgt],st,"","","ทำได้ทุกงาน",""].join("\t"));
  });
  return lines.join("\n");
}
$("copyBtn").addEventListener("click",function(){
  var txt=buildTSV(), fb=$("copyFallback");
  var showBox=function(){ fb.innerHTML='<p style="font-size:.82rem;color:var(--muted);margin:0">คัดลอกอัตโนมัติไม่ได้ เลือกข้อความด้านล่างแล้วกด Ctrl+C</p><textarea class="copybox" id="copyArea" readonly></textarea>'; var a=$("copyArea"); a.value=txt; a.focus(); a.select(); };
  try{ navigator.clipboard.writeText(txt).then(function(){ fb.innerHTML=""; toast("คัดลอกแล้ว วางใน Excel ได้เลย"); },showBox); }catch(e){ showBox(); }
});
$("reloadBtn").addEventListener("click",function(){ $("reloadBtn").disabled=true; api("/api/init").then(function(d){ $("reloadBtn").disabled=false; boot(d,true); toast("โหลดข้อมูลล่าสุดแล้ว"); }).catch(function(e){ $("reloadBtn").disabled=false; toast("โหลดไม่สำเร็จ: "+(e&&e.message?e.message:e),true); }); });
function fillFilters(){
  var c=$("fCat").value||"all", l=$("fLv").value||"all", pv=$("fProv").value||"all", provs=provinces();
  $("fProv").hidden=provs.length<2;
  $("fProv").innerHTML='<option value="all">ทุกจังหวัด ('+DATA.hospitals.length+' รพ.)</option>'+provs.map(function(p){ return '<option value="'+esc(p)+'">จ.'+esc(p)+' ('+DATA.hospitals.filter(function(h){return h.province===p;}).length+' รพ.)</option>'; }).join("");
  $("fProv").value=provs.indexOf(pv)>=0?pv:"all";
  $("fCat").innerHTML='<option value="all">ทุกสาขา</option>'+CATS.map(function(x){return '<option value="'+x.cat+'">'+x.cat+'. '+esc(x.n)+'</option>';}).join("");
  $("fLv").innerHTML='<option value="all">ทุกระดับ</option>'+LV.map(function(x,i){return '<option value="'+i+'">งานระดับ '+x+'</option>';}).join("");
  $("fCat").value=c; $("fLv").value=l;
}
["fCat","fLv","fBlock","fProv"].forEach(function(id){ $(id).addEventListener("change",renderDash); });

/* ---------------- reference ---------------- */
function renderRule(){
  var d=DATA.criteria.map(function(c){ var p=[]; if(c.total) p.push("ทันตแพทย์ "+c.total+" คน"); if(c.post) p.push("หลังปริญญา "+c.post); if(c.board) p.push("board "+c.board); return c.level+" "+p.join(" + "); });
  var o=DATA.criteria.map(function(c){ return c.level+(c.otherMin>=7?" ทุกสาขา":" ≥ "+c.otherMin+" สาขา"); });
  $("ruleBox").innerHTML='<h3>หลักเกณฑ์การจัดระดับศักยภาพ (SAP) มติ OHSP 23 พ.ค. 68</h3>'+
    '<p>• <b>งานเฉพาะทางสาขาหลัก 4 สาขา</b>: ต้องทำได้ทุกงานตามระดับ ครบทั้ง 4 สาขา</p>'+
    '<p>• <b>งานเฉพาะทางอื่น</b>: '+o.join(" · ")+'</p>'+
    '<p>• <b>ทันตกรรมปฐมภูมิ</b>: ต้องทำได้ทุกระดับ · <b>ทันตแพทย์</b>: '+d.join(" · ")+'</p>'+
    '<p style="color:var(--muted);font-size:.82rem">ระดับที่สูงกว่าครอบคลุมงานของระดับที่ต่ำกว่าทั้งหมด</p>';
}
function renderRef(){
  var h='<thead><tr><th style="text-align:left">ประเภทงาน</th>'+LV.map(function(l){return '<th>'+l+'</th>';}).join("")+'</tr></thead><tbody>';
  CATS.forEach(function(c){
    h+='<tr><th><div class="refname">'+specIcon(c.cat,"spec-ic sm")+'<span>'+c.cat+'. '+esc(c.n)+(c.g==="main"?' <span class="tag main">สาขาหลัก</span>':'')+'</span></div></th>';
    for(var lv=0;lv<LV.length;lv++){
      var items=c.items.filter(function(it){return it.lv===lv;});
      if(items.length){ h+='<td><ul>'+items.map(function(it){return '<li>'+esc(it.text)+'</li>';}).join("")+'</ul></td>'; continue; }
      var prev=-1; for(var p=lv-1;p>=0;p--){ if(c.items.some(function(it){return it.lv===p;})){prev=p;break;} }
      h+='<td class="same">'+(prev>=0?"เหมือน "+LV[prev]:"–")+'</td>';
    }
    h+='</tr>';
  });
  $("refTable").innerHTML=h+'</tbody>';
}

/* ---------------- views ---------------- */
var VIEWS=["assess","dash","ref"];
function currentView(){ for(var i=0;i<VIEWS.length;i++) if($("tab-"+VIEWS[i]).getAttribute("aria-selected")==="true") return VIEWS[i]; return "assess"; }
function go(v){
  VIEWS.forEach(function(x){ $("view-"+x).hidden=x!==v; $("tab-"+x).setAttribute("aria-selected",x===v?"true":"false"); });
  if(v==="assess") renderAssess(); if(v==="dash") renderDash(); if(v==="ref") renderRef();
  window.scrollTo(0,0);
}
document.querySelectorAll(".tab").forEach(function(t){ t.addEventListener("click",function(){ if(DATA) go(t.getAttribute("data-view")); }); });
$("hospSel").addEventListener("change",function(e){ cur=e.target.value; try{ localStorage.setItem("sap-last-hosp",cur); }catch(err){} renderAssess(); });
(function(){
  try{ var t=localStorage.getItem("sap-theme"); if(t) document.documentElement.setAttribute("data-theme",t); }catch(e){}
  $("themeBtn").addEventListener("click",function(){ var c=document.documentElement.getAttribute("data-theme");
    var dark=c==="dark"||(!c&&matchMedia("(prefers-color-scheme: dark)").matches); var n=dark?"light":"dark";
    document.documentElement.setAttribute("data-theme",n); try{ localStorage.setItem("sap-theme",n); }catch(e){} });
})();
api("/api/me").then(function(d){ USER=d.user; startApp(); }).catch(function(){ showLogin(""); });
