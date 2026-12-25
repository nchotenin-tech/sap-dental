/* หน้าเว็บแบบประเมิน SAP ทันตกรรม: เรียกข้อมูลผ่าน /api ของ Cloudflare Worker */
"use strict";
var DATA=null, LV=[], CATS=[], ITEM_BY_ID={}, H_BY={};
var USER=null, CAN_EDIT=false, MY="", logoutArmed=false;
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
  VIEWS.forEach(function(v){ $("view-"+v).hidden=true; }); $("adminBar").hidden=true;
  $("tabs").hidden=true; $("userBox").hidden=true; $("pwBanner").hidden=true; $("roBanner").hidden=true; $("pwModal").hidden=true;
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
  DATA=d; LV=d.criteria.map(function(c){return c.level;}); CAN_EDIT=!!d.canEdit; MY=CAN_EDIT?String(d.myCode||""):"";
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
    var extra={}; (r.extra||[]).forEach(function(id){ if(ITEM_BY_ID[id]&&ITEM_BY_ID[id].lv===h.tgt+1) extra[id]=true; });
    work[h.code]={ticks:ticks,extra:extra,total:r.total==null?null:r.total,post:r.post==null?null:r.post,board:r.board==null?null:r.board,
      assessor:r.assessor||"",position:r.position||"",status:r.status||"",updatedAt:r.updatedAt||"",dirty:false};
  });
  var first=!cur;
  if(MY && H_BY[MY]) cur=MY;                            // บัญชี รพ. ประเมินได้เฉพาะของตัวเอง
  if(!cur || !H_BY[cur]){ var saved=null; try{ saved=localStorage.getItem("sap-last-hosp"); }catch(e){} cur=(saved&&H_BY[saved])?saved:d.hospitals[0].code; }
  $("loading").hidden=true; $("tabs").hidden=false;
  // บัญชี รพ.: เห็น Dashboard การส่งข้อมูล และกำลังคนเฉพาะทาง เมื่อระบบส่งข้อมูลทั้งเขตมาให้ (ช่วงทดลอง) · หน้าอื่นของผู้ดูแลซ่อน
  ["kpi","submit","wf"].forEach(function(v){ $("tab-"+v).hidden=CAN_EDIT && d.hospitals.length<2; });
  ["quality","dash"].forEach(function(v){ $("tab-"+v).hidden=CAN_EDIT; });
  document.querySelectorAll(".navgroup").forEach(function(g){ g.hidden=!g.querySelector(".tab:not([hidden])"); });
  $("roBanner").hidden=CAN_EDIT;
  $("hospSel").disabled=!!MY||d.hospitals.length<2;
  renderSel(); fillFilters(); renderRule();
  $("loadedAt").textContent="ข้อมูล ณ "+fmtTime(d.loadedAt);
  go(first?(CAN_EDIT?"assess":"kpi"):(currentView()||"assess"));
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
  var provs=MY?[]:provinces();
  if(MY){ sel.innerHTML=opt(H_BY[MY]); sel.value=cur; return; }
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
  var hasNext=ti<LV.length-1, nExtra=Object.keys(w.extra).length;
  var nextOn=hasNext && (CAN_EDIT || nExtra>0);          // แสดงงานระดับถัดไปเป็นค่าเริ่มต้น (ผู้ดูแลเห็นเมื่อ รพ. ติ๊กไว้)
  $("nextBar").hidden=!nextOn;
  if(hasNext){ $("nextLbl").textContent=LV[ti+1]; $("nextLbl2").textContent=LV[ti+1]; }
  var rec0=DATA.records[cur];
  $("freshNote").hidden=!CAN_EDIT || !!rec0 || w.dirty;
  $("flipNote").hidden=!CAN_EDIT || !rec0 || !(rec0.saveCount>0) || lsGet("sapd_tickflip_ok")==="1";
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
        html+='<div class="lvgroup"><div class="lvhead"><span class="lvb">'+LV[lv]+'</span><span>งานระดับ '+LV[lv]+' · เอาติ๊กออกถ้า <span class="cantword">ยังทำไม่ได้</span></span></div><div class="items">';
        items.forEach(function(it){
          var cant=!!w.ticks[it.id];                        // ข้อมูลเก็บ "งานที่ทำไม่ได้" เหมือนเดิม หน้าจอแสดง ☑ = ทำได้
          html+='<label class="item'+(cant?" is-cant":"")+'" for="chk-'+esc(it.id)+'"><input type="checkbox" id="chk-'+esc(it.id)+'" data-id="'+esc(it.id)+'"'+(cant?"":" checked")+(CAN_EDIT?"":" disabled")+' aria-label="ทำได้">'+
                '<span class="txt">'+esc(it.text)+'</span><span class="cant">ทำไม่ได้</span></label>';
        });
        html+='</div></div>';
      } else if(lv>0 && x.shown>0){
        noNew.push(LV[lv]);
      }
    }
    if(noNew.length) html+='<div class="samenote">ระดับ '+noNew.join(", ")+' ไม่มีงานเพิ่มจากระดับก่อนหน้า</div>';
    if(nextOn){
      var nx=c.items.filter(function(it){ return it.lv===ti+1; });
      if(nx.length){
        html+='<div class="lvgroup next"><div class="lvhead"><span class="lvb nx">'+LV[ti+1]+'</span><span>งานระดับ '+LV[ti+1]+' (สูงกว่าเป้าหมาย · ไม่บังคับ) ติ๊กถ้ามีงานที่<span class="canword">สามารถทำได้</span>ในระดับนี้</span></div><div class="items">';
        nx.forEach(function(it){
          var on=!!w.extra[it.id];
          html+='<label class="item nx'+(on?" is-can":"")+'" for="nx-'+esc(it.id)+'"><input type="checkbox" id="nx-'+esc(it.id)+'" data-extra="'+esc(it.id)+'"'+(on?" checked":"")+(CAN_EDIT?"":" disabled")+'>'+
                '<span class="txt">'+esc(it.text)+'</span><span class="can">ทำได้</span></label>';
        });
        html+='</div></div>';
      } else if(x.shown>0) html+='<div class="samenote">ระดับ '+LV[ti+1]+' ไม่มีงานเพิ่มในสาขานี้</div>';
    }
    html+='</div></details>';
  });
  $("catList").innerHTML=html;
  var cr=DATA.criteria[ti], req=[];
  if(cr.total) req.push("ทันตแพทย์ "+cr.total+" คนขึ้นไป"); if(cr.post) req.push("หลังปริญญา "+cr.post+" คน"); if(cr.board) req.push("board "+cr.board+" สาขา");
  $("dentCard").innerHTML='<span class="cat-name">ทันตแพทย์ <span style="color:var(--bad)">*</span></span><p>นับรวม part-time และผู้ลาศึกษาต่อ · หลังปริญญา = หลักสูตร 4 เดือนขึ้นไปถึงทันตแพทย์ประจำบ้านที่ยังไม่ได้ board · board = วุฒิบัตร/อนุมัติบัตร · ไม่มีให้ใส่ 0 · เกณฑ์ระดับ '+LV[ti]+': <b>'+req.join(", ")+'</b></p>'+
    '<div class="grid3">'+numField("total","ทันตแพทย์ทั้งหมด (คน)",w.total)+numField("post","หลังปริญญา (คน)",w.post)+numField("board","board (สาขา)",w.board)+'</div>'+dentpsHint(h);
  $("whoCard").innerHTML='<span class="cat-name">ผู้ประเมิน</span><p>ผู้รับผิดชอบงานทันตกรรมของ รพ. เป็นผู้ยืนยันผล</p><div class="grid3">'+
    txtField("assessor","ชื่อ-สกุล",w.assessor,true)+txtField("position","ตำแหน่ง",w.position)+'</div>';
  if(!CAN_EDIT) document.querySelectorAll("#dentCard input,#whoCard input").forEach(function(i){ i.disabled=true; });
  document.querySelector(".savebar").hidden=!CAN_EDIT;
  ["total","post","board"].forEach(function(f){ $("f_"+f).addEventListener("input",function(e){ var v=e.target.value; work[cur][f]=v===""?null:Math.max(0,parseInt(v,10)||0); markDirty(); renderResult(); }); });
  ["assessor","position"].forEach(function(f){ $("f_"+f).addEventListener("input",function(e){ work[cur][f]=e.target.value; markDirty(); renderResult(); }); });
  renderSaved(); renderResult();
}
function numField(f,label,v){ return '<label class="field" for="f_'+f+'">'+label+' <input type="number" inputmode="numeric" min="0" id="f_'+f+'" value="'+(v==null?"":v)+'"></label>'; }
function txtField(f,label,v,req,type){ return '<label class="field" for="f_'+f+'"><span>'+label+(req?' <span class="req">*</span>':'')+'</span><input type="'+(type||"text")+'" id="f_'+f+'" value="'+esc(v)+'" autocomplete="off"></label>'; }
function markDirty(){ if(confirmArmed!==null) disarmConfirm(); var w=work[cur]; if(!w.dirty){ w.dirty=true; renderSel(); } renderSaved(); }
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
  var t=e.target;
  if(t.matches('input[type="checkbox"][data-extra]')){
    var xid=t.getAttribute("data-extra");
    if(t.checked) work[cur].extra[xid]=true; else delete work[cur].extra[xid];
    t.closest(".item").classList.toggle("is-can",t.checked);
    markDirty(); renderResult(); return;
  }
  if(!t.matches('input[type="checkbox"][data-id]')) return;
  var id=t.getAttribute("data-id");
  if(t.checked) delete work[cur].ticks[id]; else work[cur].ticks[id]=true;   // ☑ = ทำได้
  t.closest(".item").classList.toggle("is-cant",!t.checked);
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
$("flipOk").addEventListener("click",function(){ lsSet("sapd_tickflip_ok","1"); $("flipNote").hidden=true; });
$("expandAll").addEventListener("click",function(){ setAllOpen(true); });
$("catList").addEventListener("toggle",function(e){ var d=e.target; if(d.matches&&d.matches("details.cat")) openState[cur+"|"+d.getAttribute("data-ci")]=d.open; },true);

/* ก่อนยืนยัน: สรุปให้ดูก่อน แล้วกดยืนยันอีกครั้ง (กันการกดผ่านโดยไม่ได้ไล่ดู เพราะค่าเริ่มต้นคือทำได้ทุกงาน) */
var confirmArmed=null, confirmT=null;
function armConfirm(h,w){
  var res=evalHosp(h), cantN=0, cats=0, full=0;
  CATS.forEach(function(c){ var x=res.perCat[c.cat]; if(!x.shown) return; cantN+=x.ticked.length; if(x.ticked.length) cats++; else full++; });
  var nx=Object.keys(w.extra).length;
  confirmArmed=cur; clearTimeout(confirmT); confirmT=setTimeout(disarmConfirm,20000);
  $("confirmBtn").textContent="กดอีกครั้งเพื่อยืนยัน"; $("confirmBtn").classList.add("armed");
  $("savedAt").className="savedat dirty";
  $("savedAt").textContent="สรุป: ทำไม่ได้ "+cantN+" งาน ใน "+cats+" สาขา · ทำได้ทุกงาน "+full+" สาขา"+(nx?" · งานระดับ "+LV[h.tgt+1]+" ที่ทำได้ "+nx+" งาน":"")+" · ถูกต้องแล้วกดอีกครั้ง";
}
function disarmConfirm(){
  clearTimeout(confirmT);
  if(confirmArmed===null) return;
  confirmArmed=null; $("confirmBtn").classList.remove("armed"); if(cur&&work[cur]) renderSaved();
}
function save(status){
  if(saving) return;
  var w=work[cur], h=H_BY[cur];
  if(status==="ยืนยันแล้ว"){
    if(w.total==null||w.post==null||w.board==null){ toast("กรอกจำนวนทันตแพทย์ให้ครบ 3 ช่องก่อนยืนยัน (ไม่มีให้ใส่ 0)",true); $("f_total").focus(); return; }
    if(!String(w.assessor||"").trim()){ toast("กรอกชื่อผู้ประเมินก่อนยืนยัน",true); $("f_assessor").focus(); return; }
    var errs=workQuality(h,w,evalHosp(h)).filter(function(f){ return f.sev==="error"; });
    if(errs.length){ toast("แก้ข้อมูลก่อนยืนยัน: "+errs[0].msg,true); return; }
    if(confirmArmed!==cur){ armConfirm(h,w); return; }
  }
  disarmConfirm();
  saving=true; $("draftBtn").disabled=$("confirmBtn").disabled=true;
  $("savedAt").className="savedat"; $("savedAt").textContent="กำลังบันทึกลง Google Sheet…";
  var payload={code:cur,status:status,ticks:Object.keys(w.ticks),extra:Object.keys(w.extra),total:w.total,post:w.post,board:w.board,assessor:w.assessor,position:w.position};
  var code=cur;
  api("/api/save",payload).then(function(r){
    saving=false; $("draftBtn").disabled=$("confirmBtn").disabled=false;
    var ww=work[code]; ww.status=r.status; ww.updatedAt=r.savedAt; ww.dirty=false;
    DATA.records[code]={status:r.status,ticks:Object.keys(ww.ticks).filter(function(id){return ITEM_BY_ID[id]&&ITEM_BY_ID[id].lv<=H_BY[code].tgt;}),
      extra:Object.keys(ww.extra),total:ww.total,post:ww.post,board:ww.board,assessor:ww.assessor,position:ww.position,updatedAt:r.savedAt,
      confirmedAt:(DATA.records[code]&&DATA.records[code].confirmedAt)||(r.status==="ยืนยันแล้ว"?r.savedAt:""),saveCount:((DATA.records[code]&&DATA.records[code].saveCount)||0)+1};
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
  html+=qualityBox(h,work[cur],res);
  html+=nextBox(h,work[cur],res);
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
    var ex=savedExtra(h);
    if(ex.length) body+='<div class="rnote nx">ทำงานระดับ '+LV[h.tgt+1]+' (สูงกว่าเป้าหมาย) ได้ '+ex.length+' งาน</div>';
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
function copyText(txt,fb,okMsg){
  var showBox=function(){ fb.innerHTML='<p style="font-size:.82rem;color:var(--muted);margin:0">คัดลอกอัตโนมัติไม่ได้ เลือกข้อความด้านล่างแล้วกด Ctrl+C</p><textarea class="copybox" readonly></textarea>'; var a=fb.querySelector("textarea"); a.value=txt; a.focus(); a.select(); };
  try{ navigator.clipboard.writeText(txt).then(function(){ fb.innerHTML=""; toast(okMsg); },showBox); }catch(e){ showBox(); }
}
$("copyBtn").addEventListener("click",function(){ copyText(buildTSV(),$("copyFallback"),"คัดลอกแล้ว วางใน Excel ได้เลย"); });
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
["fCat","fLv","fBlock"].forEach(function(id){ $(id).addEventListener("change",renderDash); });
$("fProv").addEventListener("change",function(){ go(currentView()); });

/* ---------------- admin: Dashboard / การส่งข้อมูล / คุณภาพข้อมูล ---------------- */
var ADMIN_VIEWS=["kpi","submit","quality","wf","dash"];
function pct(a,b){ return b?Math.round(a/b*100)+"%":"–"; }
function tipAttr(html){ return ' data-tip="'+esc(html)+'"'; }
function emptyMini(t){ return '<div class="empty-mini">'+t+'</div>'; }
function stateOf(h){ var r=DATA.records[h.code]; return !r?"none":(r.status==="ยืนยันแล้ว"?"done":"draft"); }
function nameList(hs){ var n=hs.map(function(h){return h.name;}); return n.length>14?n.slice(0,14).join(", ")+" และอีก "+(n.length-14)+" แห่ง":n.join(", "); }
function savedQuality(h,e){ return e?sapQuality(h,e.rec,DATA.items,DATA.criteria,e,wfOf(h)):[]; }
function workQuality(h,w,res){
  return sapQuality(h,{ticks:Object.keys(w.ticks),extra:Object.keys(w.extra),total:w.total,post:w.post,board:w.board,assessor:w.assessor,position:w.position},DATA.items,DATA.criteria,res,wfOf(h));
}
function qli(f){ return '<li class="q-'+f.sev+'"><span class="sevp">'+QUALITY_SEV[f.sev]+'</span><span>'+esc(f.msg)+'</span></li>'; }
function qualityBox(h,w,res){
  if(res.status==="none") return "";
  var f=workQuality(h,w,res);
  if(!f.length) return "";
  return '<div class="qbox"><h4>'+(CAN_EDIT?"ตรวจข้อมูลก่อนยืนยัน":"ข้อควรตรวจ")+'</h4><ul class="qflags">'+f.map(qli).join("")+'</ul>'+
    (CAN_EDIT?'<p class="hint">ถ้าตรวจแล้วข้อมูลถูกต้อง ยืนยันได้ตามปกติ ยกเว้นรายการ "ผิดพลาด" ต้องแก้ก่อน</p>':'')+'</div>';
}
/* จัดกลุ่มตามจังหวัด ถ้าเห็นจังหวัดเดียวจัดตามระดับ รพ. */
function groupsOf(HS){
  var byProv=provinces().length>1 && ($("fProv").value||"all")==="all";
  var key=byProv?function(h){return h.province;}:function(h){return h.hosLevel||"-";};
  var map={}, list=[], LVL=["A","S","M1","M2","F1","F2","F3"];
  HS.forEach(function(h){ var k=key(h); if(!map[k]){ map[k]={name:k,hs:[]}; list.push(map[k]); } map[k].hs.push(h); });
  list.sort(byProv?function(a,b){ return a.name.localeCompare(b.name,"th"); }
    :function(a,b){ var ia=LVL.indexOf(a.name), ib=LVL.indexOf(b.name); return (ia<0?99:ia)-(ib<0?99:ib); });
  return { by:byProv?"จังหวัด":"ระดับ รพ.", label:function(g){ return byProv?"จ."+g.name:"ระดับ "+g.name; }, list:list };
}
/* แถบซ้อน 100%: segs=[{key,label,cls}] rows=[{label,n,counts,lists,total,right}] */
function stackLegend(segs){ return '<div class="slegend">'+segs.map(function(s){ return '<span><i class="sw '+s.cls+'"></i>'+s.label+'</span>'; }).join("")+'</div>'; }
function stackRows(segs,rows){
  return '<div class="srows">'+rows.map(function(r){
    var bar=segs.map(function(s){
      var hs=r.lists[s.key], n=hs.length; if(!n) return "";
      var p=n/r.n*100;
      return '<div class="seg '+s.cls+'" style="flex-grow:'+n+'"'+tipAttr('<b>'+esc(r.label)+' · '+s.label+' '+n+' รพ. ('+Math.round(p)+'%)</b><br><small>'+esc(nameList(hs))+'</small>')+'>'+(p>=8?n:"")+'</div>';
    }).join("");
    return '<div class="srow'+(r.total?" total":"")+'"><div class="sl" title="'+esc(r.label)+'">'+esc(r.label)+' <small>('+r.n+')</small></div><div class="sbar">'+bar+'</div><div class="sr">'+r.right+'</div></div>';
  }).join("")+'</div>';
}
function splitRows(G,HS,classify,keys,right){
  var mk=function(label,hs,total){ var lists={}; keys.forEach(function(k){ lists[k]=[]; }); hs.forEach(function(h){ lists[classify(h)].push(h); });
    return {label:label,n:hs.length,lists:lists,total:total,right:right(lists,hs)}; };
  var rows=G.list.map(function(g){ return mk(G.label(g),g.hs); });
  if(G.list.length>1) rows.push(mk("รวม",HS,true));
  return rows;
}

/* ---------- Dashboard ---------- */
function renderKpi(){
  var HS=dashHospitals(), ev={}; HS.forEach(function(h){ ev[h.code]=savedEval(h); });
  var done=HS.filter(function(h){ return stateOf(h)==="done"; });
  var pass=done.filter(function(h){ return ev[h.code].pass; });
  var flagged=done.filter(function(h){ return savedQuality(h,ev[h.code]).some(function(f){ return f.sev!=="info"; }); });
  $("kpiTiles").innerHTML=
    tile("all",done.length+'<small> / '+HS.length+'</small>',"รพ. ยืนยันผลแล้ว ("+pct(done.length,HS.length)+")")+
    tile("ok",pass.length,"ผ่านเกณฑ์ระดับเป้าหมาย ("+pct(pass.length,done.length)+" ของที่ยืนยัน)")+
    tile("bad",done.length-pass.length,"ยังไม่ผ่าน ต้องพัฒนา")+
    (MY?tile("warn",HS.filter(function(h){ return stateOf(h)==="draft"; }).length,"บันทึกร่าง ยังไม่ยืนยัน")   // บัญชี รพ. ไม่เห็นผลตรวจคุณภาพของ รพ. อื่น
      :tile("warn",flagged.length,"มีข้อมูลควรตรวจทาน"));
  var G=groupsOf(HS);
  var segs=[{key:"pass",label:"ผ่าน",cls:"s-ok"},{key:"fail",label:"ยังไม่ผ่าน",cls:"s-bad"},{key:"draft",label:"ร่าง",cls:"s-draft"},{key:"none",label:"ยังไม่ประเมิน",cls:"s-none"}];
  var rows=splitRows(G,HS,function(h){ var s=stateOf(h); return s==="done"?(ev[h.code].pass?"pass":"fail"):s; },["pass","fail","draft","none"],
    function(l){ var d=l.pass.length+l.fail.length; return 'ผ่าน '+l.pass.length+'/'+d+(d?' ('+pct(l.pass.length,d)+')':''); });
  $("kStatusTitle").textContent="ผลการประเมินราย"+G.by;
  var tot=rows.filter(function(r){ return r.total; })[0];
  rows=rows.filter(function(r){ return !r.total; });
  $("kStatus").innerHTML=stackLegend(segs)+colChart(segs,rows)+(tot?'<p class="knote">รวม '+tot.n+' รพ.: '+segs.map(function(sg){ return sg.label+' '+tot.lists[sg.key].length; }).join(" · ")+'</p>':'');
  $("kMatrix").innerHTML=matrixHtml(done,ev);
  $("kDent").innerHTML=dentHtml(done,ev,G);
  $("kCats").innerHTML=catHtml(done,ev);
  $("kNext").innerHTML=nextHtml(done);
  $("kSpecCard").hidden=!DATA.specialists;
  if(DATA.specialists) $("kSpec").innerHTML=specCardHtml(HS);
}
function matrixHtml(done,ev){
  if(!done.length) return emptyMini("ยังไม่มี รพ. ที่ยืนยันผล");
  var cols=[-1]; LV.forEach(function(_,i){ cols.push(i); });
  var cell={}, max=0;
  done.forEach(function(h){ var k=h.tgt+"|"+ev[h.code].achieved; (cell[k]=cell[k]||[]).push(h); max=Math.max(max,cell[k].length); });
  var tgts=[]; for(var i=LV.length-1;i>=0;i--) if(done.some(function(h){ return h.tgt===i; })) tgts.push(i);
  var lvName=function(c){ return c<0?"ต่ำกว่า S":LV[c]; };
  var t='<div class="tablewrap"><table class="mtx"><thead><tr><th>เป้าหมาย</th>'+cols.map(function(c){ return '<th>'+lvName(c)+'</th>'; }).join("")+'<th>รวม</th></tr></thead><tbody>';
  tgts.forEach(function(ti){
    t+='<tr><th><span class="lvb">'+LV[ti]+'</span></th>';
    cols.forEach(function(c){
      if(c>ti){ t+='<td class="na"></td>'; return; }
      var hs=cell[ti+"|"+c]||[], n=hs.length, a=n?Math.round(16+64*n/max):0;
      t+='<td class="'+(c===ti?"hit":"")+(a>50?" dk":"")+'"'+(n?' style="background:color-mix(in srgb,var(--primary) '+a+'%,var(--surface))"'+
        tipAttr('<b>เป้าหมาย '+LV[ti]+' · ผ่านจริง '+lvName(c)+' · '+n+' รพ.</b><br><small>'+esc(nameList(hs))+'</small>'):'')+'>'+(n||"")+'</td>';
    });
    t+='<td class="tot">'+done.filter(function(h){ return h.tgt===ti; }).length+'</td></tr>';
  });
  var hit=done.filter(function(h){ return ev[h.code].achieved===h.tgt; }).length;
  return t+'</tbody></table></div><p class="knote">ผ่านตรงเป้าหมาย '+hit+' จาก '+done.length+' รพ. ('+pct(hit,done.length)+') · ช่องลายทาง = สูงกว่าเป้าหมาย ดูส่วน "ศักยภาพเกินระดับเป้าหมาย"</p>';
}
function sumOf(hs,f){ return hs.reduce(function(s,h){ return s+(Number(DATA.records[h.code][f])||0); },0); }
function dentHtml(done,ev,G){
  if(!done.length) return emptyMini("ยังไม่มี รพ. ที่ยืนยันผล");
  var short={total:[],post:[],board:[]}, ok=0;
  done.forEach(function(h){ var r=ev[h.code].rec, cr=DATA.criteria[h.tgt];
    if(ev[h.code].dentPass) ok++;
    if((Number(r.total)||0)<cr.total) short.total.push(h);
    if((Number(r.post)||0)<cr.post) short.post.push(h);
    if((Number(r.board)||0)<cr.board) short.board.push(h); });
  var bar=function(lbl,hs){ var p=Math.round(hs.length/done.length*100);
    return '<div class="cbar"'+(hs.length?tipAttr('<b>'+lbl+' '+hs.length+' รพ.</b><br><small>'+esc(nameList(hs))+'</small>'):'')+'><span class="cn">'+lbl+'</span><div class="track"><div class="fill bad" style="width:'+p+'%"></div></div><span class="cv"><b>'+hs.length+'</b> รพ.</span></div>'; };
  var h='<p class="kstat">ผ่านเกณฑ์ทันตแพทย์ <b>'+ok+'</b> จาก '+done.length+' รพ. ('+pct(ok,done.length)+')</p><div class="cbars">'+
    bar("ทันตแพทย์รวมไม่ถึง",short.total)+bar("หลังปริญญาไม่ถึง",short.post)+bar("board ไม่ถึง",short.board)+'</div>';
  var rows=G.list.map(function(g){ var d=g.hs.filter(function(x){ return stateOf(x)==="done"; }); return [G.label(g),d.length+"/"+g.hs.length,sumOf(d,"total"),sumOf(d,"post"),sumOf(d,"board")]; });
  if(G.list.length>1) rows.push(["รวม",done.length+"/"+dashHospitals().length,sumOf(done,"total"),sumOf(done,"post"),sumOf(done,"board")]);
  h+='<div class="tablewrap" style="margin-top:14px"><table class="small"><thead><tr><th>'+G.by+'</th><th class="num">ยืนยันแล้ว</th><th class="num">ทันตแพทย์ (คน)</th><th class="num">หลังปริญญา (คน)</th><th class="num">board (สาขา)</th></tr></thead><tbody>'+
    rows.map(function(r,i){ var b=G.list.length>1&&i===rows.length-1; return '<tr>'+r.map(function(v,j){ return '<td class="'+(j?"num":"")+'">'+(b?"<b>"+esc(v)+"</b>":esc(v))+'</td>'; }).join("")+'</tr>'; }).join("")+
    '</tbody></table></div><p class="knote">ผลรวมนับเฉพาะ รพ. ที่ยืนยันผลแล้ว</p>';
  return h;
}
/* กราฟแท่งแนวตั้งซ้อน: rows=[{label,n,lists,right}] */
function niceStep(max){ var raw=Math.max(1,max/4), p=Math.pow(10,Math.floor(Math.log10(raw))), f=raw/p; return (f<=1?1:f<=2?2:f<=5?5:10)*p; }
function colChart(segs,rows){
  var max=Math.max.apply(null,rows.map(function(r){ return r.n; }).concat([1])), step=niceStep(max), top=Math.ceil(max/step)*step;
  var grid=""; for(var t=0;t<=top;t+=step) grid+='<div class="vgl" style="bottom:'+(t/top*100)+'%"><span>'+t+'</span></div>';
  var cols=rows.map(function(r){
    var p=r.n/top*100, parts=segs.filter(function(s){ return r.lists[s.key].length; }).length;
    var stack=segs.map(function(s){
      var hs=r.lists[s.key], n=hs.length; if(!n) return "";
      return '<div class="vseg '+s.cls+'" style="flex-grow:'+n+'"'+tipAttr('<b>'+esc(r.label)+' · '+s.label+' '+n+' รพ. ('+Math.round(n/r.n*100)+'%)</b><br><small>'+esc(nameList(hs))+'</small>')+'>'+(parts>1&&n/top>=0.06?n:"")+'</div>';
    }).join("");
    return '<div class="vcol"><div class="vtot" style="bottom:'+p+'%">'+r.n+'</div><div class="vstack" style="height:'+p+'%">'+stack+'</div></div>';
  }).join("");
  var xs=rows.map(function(r){ return '<div class="vx"><b>'+esc(r.label)+'</b><small>'+r.right+'</small></div>'; }).join("");
  return '<div class="vchart"><div class="vplot">'+grid+'<div class="vcols">'+cols+'</div></div><div class="vxs">'+xs+'</div></div>';
}

/* ศักยภาพรายสาขา: แยก สาขาหลัก / สาขารอง / ปฐมภูมิ + radar */
var CAT_GROUPS=[
  {g:"main",name:"สาขาหลัก",note:"ต้องทำได้ครบทุกงานทั้ง 4 สาขาจึงผ่านเกณฑ์"},
  {g:"other",name:"สาขารอง (งานเฉพาะทางอื่น)",note:"ต้องทำได้ครบตามจำนวนสาขาขั้นต่ำของแต่ละระดับ"},
  {g:"base",name:"ทันตกรรมปฐมภูมิ",note:"บริการพื้นฐาน ต้องทำได้ครบทุกระดับ"}
];
var SERIES_COLORS=["var(--ser-1)","var(--ser-2)","var(--ser-3)","var(--ser-4)"];
function shortCat(n){
  var map={"ศัลยศาสตร์":"ศัลยศาสตร์ช่องปาก","ปริทันต์":"ปริทันต์","ผู้สูงอายุ":"ผู้สูงอายุ/พิเศษ","ประดิษฐ์":"ใส่ฟัน","คลองราก":"รักษาคลองรากฟัน"};
  for(var k in map) if(n.indexOf(k)>=0) return map[k];
  return n.replace(/\s*\(.*\)/,"").replace(/^ทันตกรรม/,"").replace(/^สำหรับ/,"");
}
function catStat(hs,ev,c){
  var elig=hs.filter(function(h){ return ev[h.code].perCat[c.cat].shown>0; });
  var cant=elig.filter(function(h){ return !ev[h.code].perCat[c.cat].capable; });
  return {elig:elig.length,cap:elig.length-cant.length,cant:cant,p:elig.length?(elig.length-cant.length)/elig.length:null};
}
function catBar(c,st){
  var p=Math.round(st.p*100);
  return '<div class="cbar"'+tipAttr('<b>'+esc(c.n)+' · ทำได้ครบ '+st.cap+' จาก '+st.elig+' รพ.</b>'+(st.cant.length?'<br><small>ยังทำไม่ครบ: '+esc(nameList(st.cant))+'</small>':''))+'>'+
    '<span class="cn">'+specIcon(c.cat,"spec-ic xs")+'<span>'+c.cat+'. '+esc(c.n)+'</span></span>'+
    '<div class="track"><div class="fill" style="width:'+p+'%"></div></div><span class="cv"><b>'+p+'%</b> '+st.cap+'/'+st.elig+'</span></div>';
}
/* series=[{name,color,vals:[{c,st}]}] */
function radarSvg(title,cats,series){
  if(cats.length<3) return "";
  var W=380,H=330,cx=W/2,cy=H/2+6,R=108,n=cats.length;
  var ang=function(i){ return -Math.PI/2+i*2*Math.PI/n; };
  var pt=function(i,v){ return [cx+Math.cos(ang(i))*R*v, cy+Math.sin(ang(i))*R*v]; };
  var s='<svg class="radar" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(title)+'">';
  [0.25,0.5,0.75,1].forEach(function(f){
    s+='<polygon class="ring" points="'+cats.map(function(_,i){ return pt(i,f).join(","); }).join(" ")+'"/>';
  });
  [50,100].forEach(function(v){ var q=pt(0,v/100); s+='<text class="rt" x="'+(q[0]+4)+'" y="'+(q[1]+11)+'">'+v+'%</text>'; });
  cats.forEach(function(c,i){
    var e=pt(i,1), l=pt(i,1.2), cos=Math.cos(ang(i));
    s+='<line class="spoke" x1="'+cx+'" y1="'+cy+'" x2="'+e[0]+'" y2="'+e[1]+'"/>';
    s+='<text class="rl" x="'+l[0]+'" y="'+(l[1]+4)+'" text-anchor="'+(Math.abs(cos)<0.2?"middle":(cos>0?"start":"end"))+'">'+c.cat+'. '+esc(shortCat(c.n))+'</text>';
  });
  series.forEach(function(se){
    s+='<polygon class="area" style="fill:'+se.color+';stroke:'+se.color+'" points="'+se.vals.map(function(v,i){ return pt(i,v.st.p||0).join(","); }).join(" ")+'"/>';
  });
  series.forEach(function(se){
    se.vals.forEach(function(v,i){ var q=pt(i,v.st.p||0);
      var tip='<b>'+esc(se.name)+' · '+esc(v.c.n)+'</b><br>'+(v.st.elig?'ทำได้ครบ '+Math.round(v.st.p*100)+'% ('+v.st.cap+'/'+v.st.elig+' รพ.)':'ยังไม่มี รพ. ที่ยืนยันผล');
      s+='<circle class="rhit" cx="'+q[0]+'" cy="'+q[1]+'" r="10"'+tipAttr(tip)+'/><circle class="rdot" cx="'+q[0]+'" cy="'+q[1]+'" r="3.5" style="fill:'+se.color+'"/>';
    });
  });
  return s+'</svg>';
}
function catHtml(done,ev){
  if(!done.length) return emptyMini("ยังไม่มี รพ. ที่ยืนยันผล");
  // radar: แยกจังหวัดถ้าดูทั้งเขต ไม่งั้นเป็นเส้นเดียว
  var allProv=provinces(), multi=allProv.length>1 && ($("fProv").value||"all")==="all";
  var series=multi?allProv.map(function(p,i){ return {name:"จ."+p,color:SERIES_COLORS[i%4],hs:done.filter(function(h){ return h.province===p; })}; }).filter(function(x){ return x.hs.length; })
    :[{name:($("fProv").value&&$("fProv").value!=="all")?"จ."+$("fProv").value:(USER.type==="จังหวัด"?"จ."+USER.province:"ภาพรวม"),color:SERIES_COLORS[0],hs:done}];
  var legend=series.length>1?'<div class="slegend rleg">'+series.map(function(se){ return '<span><i class="sw" style="background:'+se.color+'"></i>'+esc(se.name)+' <small>('+se.hs.length+' รพ.)</small></span>'; }).join("")+'</div>':'';
  var radars=["main","other"].map(function(g){
    var cats=CATS.filter(function(c){ return c.g===g; });
    var ser=series.map(function(se){ return {name:se.name,color:se.color,vals:cats.map(function(c){ return {c:c,st:catStat(se.hs,ev,c)}; })}; });
    var grp=CAT_GROUPS.filter(function(x){ return x.g===g; })[0];
    return '<div class="rbox"><h3>'+grp.name+' <small>'+cats.length+' สาขา</small></h3>'+radarSvg(grp.name,cats,ser)+'</div>';
  }).join("");
  var bars=CAT_GROUPS.map(function(grp){
    var rows=CATS.filter(function(c){ return c.g===grp.g; }).map(function(c){ return {c:c,st:catStat(done,ev,c)}; }).filter(function(r){ return r.st.elig; });
    if(!rows.length) return "";
    rows.sort(function(a,b){ return a.st.p-b.st.p || a.c.cat-b.c.cat; });
    return '<div class="cgroup '+grp.g+'"><div class="cghead"><h3>'+grp.name+'</h3><span>'+grp.note+'</span></div><div class="cbars">'+rows.map(function(r){ return catBar(r.c,r.st); }).join("")+'</div></div>';
  }).join("");
  return legend+'<div class="radars">'+radars+'</div>'+
    '<p class="knote" style="text-align:center;margin-top:0">แต่ละแกน = ร้อยละ รพ. ที่ทำได้ครบทุกงานของสาขาถึงระดับเป้าหมาย (ขอบนอก = 100%) · ชี้ที่จุดเพื่อดูตัวเลข</p>'+
    '<div class="cgroups">'+bars+'</div><p class="knote">ตัวหาร = รพ. ที่ยืนยันแล้วและมีงานของสาขานั้นถึงระดับเป้าหมาย · เรียงจากสาขาที่ทำได้น้อยที่สุดในแต่ละกลุ่ม</p>';
}

/* ---------- กำลังคนเฉพาะทาง (DentPS) × ศักยภาพ ---------- */
function wfOf(h){ return DATA.specialists?wfSummary(DATA.specialists[h.code]):null; }
function fmtDay(iso){ if(!iso) return ""; var d=new Date(iso); return isNaN(d)?iso:d.toLocaleDateString("th-TH",{dateStyle:"medium"}); }
function dentpsHint(h){
  if(!DATA.specialists) return "";
  var w=wfOf(h);
  var specs=w.specs.map(function(x){ return esc(x.s)+(x.n?" "+x.n+" คน":"")+(x.board?" (board "+x.board+")":"")+(x.leave?(x.n?" +":" ")+"ลาศึกษาต่อ "+x.leave:""); }).join(" · ");
  return '<div class="dpshint"><b>ข้อมูล DentPS'+(DATA.specialistsAsOf?" ณ "+fmtDay(DATA.specialistsAsOf):"")+':</b> หลังปริญญาประมาณ <b>'+w.post+'</b> คน · board <b>'+w.boardN+'</b> สาขา'+(w.leave?' · ลาศึกษาต่อ '+w.leave+' คน':'')+
    '<br><small>'+(specs||"ไม่มีทันตแพทย์เฉพาะทางใน DentPS")+'</small><br><small class="m">ใช้ช่วยตรวจตัวเลข ถ้าไม่ตรงกับปัจจุบันให้กรอกตามจริง</small></div>';
}
var WF_SEGS=[{key:"both",label:"มีเฉพาะทาง และทำได้ครบ",cls:"w-both"},{key:"gp",label:"ทำได้ครบ โดยไม่มีเฉพาะทาง",cls:"w-gp"},
  {key:"quick",label:"มีเฉพาะทาง แต่ยังทำไม่ครบ",cls:"w-quick"},{key:"gap",label:"ไม่มีเฉพาะทาง และยังทำไม่ครบ",cls:"w-gap"}];
var WF_QUICK_SHOW=10, wfQuickAll=false;
function wfBlocking(e,c){ return e.perCat[c.cat].ticked.some(function(id){ return e.blockingSet[id]; }); }
function renderWf(){
  var box=$("wfBody");
  if(!DATA.specialists){
    box.innerHTML='<div class="empty-state">ยังไม่มีข้อมูลทันตแพทย์เฉพาะทาง · ผู้ดูแลระบบนำเข้าไฟล์ <b>hospital-specialist-summary.csv</b> จาก DentPS เป็นชีตชื่อ <b>ทันตแพทย์เฉพาะทาง</b> ในไฟล์ฐานข้อมูล SAP (ไฟล์ &gt; นำเข้า &gt; แทนที่ชีตปัจจุบัน) แล้วกดโหลดข้อมูลล่าสุด</div>';
    $("wfTiles").innerHTML=""; return;
  }
  var HS=dashHospitals(), ev={}, wf={};
  HS.forEach(function(h){ ev[h.code]=savedEval(h); wf[h.code]=wfOf(h); });
  var done=HS.filter(function(h){ return stateOf(h)==="done"; });
  var sum=function(f){ return HS.reduce(function(s,h){ return s+wf[h.code][f]; },0); };
  var none=HS.filter(function(h){ return !wf[h.code].active && !wf[h.code].leave; });
  $("wfTiles").innerHTML=
    tile("all",sum("active"),"ทันตแพทย์เฉพาะทางที่ปฏิบัติงาน (คน)")+
    tile("ok",sum("board"),"มีวุฒิบัตร (board) (คน)")+
    tile("warn",sum("leave"),"ลาศึกษาต่อ (คน)")+
    tile("none",none.length+'<small> / '+HS.length+'</small>',"รพ. ที่ไม่มีทันตแพทย์เฉพาะทาง");
  var asof=DATA.specialistsAsOf?'ข้อมูล DentPS ณ '+fmtDay(DATA.specialistsAsOf)+' · ':'';
  var bind=function(){ box.querySelectorAll("tr.click").forEach(function(tr){ var c=tr.getAttribute("data-code");
    if(!canOpen(c)){ tr.classList.remove("click"); return; }       // บัญชี รพ. เปิดได้เฉพาะของตัวเอง
    if(c===MY) tr.classList.add("mine");
    tr.addEventListener("click",function(){ openHosp(c); }); }); };
  if(!done.length){ box.innerHTML='<p class="knote">'+asof+'</p><div class="empty-state">ยังไม่มี รพ. ที่ยืนยันผลประเมิน จึงยังเทียบกับศักยภาพไม่ได้</div>'+gridCard(HS,ev,wf); bind(); return; }

  // A. 4 กลุ่มรายสาขา
  var quick=[], gaps={};
  var groups=["main","other"].map(function(g){
    var grp=CAT_GROUPS.filter(function(x){ return x.g===g; })[0];
    var rows=CATS.filter(function(c){ return c.g===g; }).map(function(c){
      var lists={both:[],gp:[],quick:[],gap:[]};
      done.forEach(function(h){ var e=ev[h.code], x=e.perCat[c.cat]; if(!x.shown) return;
        var has=(wf[h.code].byCat[c.cat]||0)>0;
        var k=x.capable?(has?"both":"gp"):(has?"quick":"gap"); lists[k].push(h);
        if(k==="quick") quick.push({h:h,c:c,n:wf[h.code].byCat[c.cat],e:e});
        if(k==="gap") (gaps[c.cat]=gaps[c.cat]||{c:c,hs:[]}).hs.push(h);
      });
      var n=lists.both.length+lists.gp.length+lists.quick.length+lists.gap.length;
      return {label:c.cat+". "+shortCat(c.n),n:n,lists:lists,right:'มีคน <b>'+(lists.both.length+lists.quick.length)+'</b>/'+n};
    }).filter(function(r){ return r.n; });
    return rows.length?'<div class="cgroup '+g+'"><div class="cghead"><h3>'+grp.name+'</h3><span>'+grp.note+'</span></div>'+stackRows(WF_SEGS,rows)+'</div>':'';
  }).join("");
  var html='<div class="kcard"><div class="khead"><h2>ทันตแพทย์เฉพาะทาง เทียบศักยภาพ รายสาขา</h2><p>'+asof+'นับเฉพาะ รพ. ที่ยืนยันผลแล้ว และมีงานของสาขานั้นถึงระดับเป้าหมาย · "มีเฉพาะทาง" = มีทันตแพทย์สาขานั้นที่ปฏิบัติงานอยู่ใน DentPS · ชี้ที่แถบเพื่อดูรายชื่อ</p></div>'+
    stackLegend(WF_SEGS)+'<div class="cgroups" style="margin-top:4px">'+groups+'</div>'+
    '<div class="wfkey"><div><i class="sw w-quick"></i><b>มีเฉพาะทาง แต่ยังทำไม่ครบ</b> มีคนแล้ว น่าจะติดที่เครื่องมือ วัสดุ หรือระบบบริการ พัฒนาได้เร็ว</div>'+
    '<div><i class="sw w-gap"></i><b>ไม่มีเฉพาะทาง และยังทำไม่ครบ</b> ต้องวางแผนกำลังคน ส่งอบรม หรือใช้ระบบส่งต่อในเครือข่าย</div>'+
    '<div><i class="sw w-gp"></i><b>ทำได้ครบ โดยไม่มีเฉพาะทาง</b> ทันตแพทย์ทั่วไปให้บริการได้ หรือควรทบทวนผลประเมิน</div></div></div>';

  // B. พัฒนาได้เร็ว
  quick.sort(function(a,b){ return (wfBlocking(b.e,b.c)?1:0)-(wfBlocking(a.e,a.c)?1:0) || b.e.perCat[b.c.cat].ticked.length-a.e.perCat[a.c.cat].ticked.length || a.h.name.localeCompare(b.h.name,"th"); });
  var multi=provinces().length>1;
  html+='<div class="sect"><div class="sect-head"><div><h2>พัฒนาได้เร็ว: มีทันตแพทย์เฉพาะทาง แต่ยังทำงานของสาขาไม่ครบ ('+quick.length+')</h2><p>คลิกแถวเพื่อเปิดแบบประเมิน · ผลต่อเกณฑ์ "ต้องพัฒนา" = ทำงานนี้ได้แล้วจะช่วยให้ผ่านเกณฑ์</p></div></div>';
  if(!quick.length) html+='<div class="empty-state">ไม่พบ รพ. ที่มีทันตแพทย์เฉพาะทางแต่ยังทำงานของสาขาไม่ครบ</div>';
  else {
    html+='<div class="tablewrap"><table id="wfQuick"><thead><tr><th>โรงพยาบาล</th>'+(multi?'<th>จังหวัด</th>':'')+'<th>สาขา</th><th class="num">เฉพาะทาง (คน)</th><th>งานที่ยังทำไม่ได้</th><th>ผลต่อเกณฑ์</th></tr></thead><tbody>'+
      quick.map(function(q,i){ var t=q.e.perCat[q.c.cat].ticked, b=wfBlocking(q.e,q.c);
        return '<tr class="click'+(i>=WF_QUICK_SHOW&&!wfQuickAll?' more':'')+'" data-code="'+esc(q.h.code)+'"><td><b>'+esc(q.h.name)+'</b> <span class="lvb">'+LV[q.h.tgt]+'</span></td>'+(multi?'<td>'+esc(q.h.province)+'</td>':'')+
          '<td>'+q.c.cat+'. '+esc(q.c.n)+'</td><td class="num">'+q.n+'</td><td><ul class="tl">'+t.slice(0,3).map(function(id){ return '<li><span class="lvb">'+LV[ITEM_BY_ID[id].lv]+'</span> '+esc(ITEM_BY_ID[id].text)+'</li>'; }).join("")+(t.length>3?'<li class="m">และอีก '+(t.length-3)+' งาน</li>':'')+'</ul></td>'+
          '<td>'+(b?'<span class="spill sp-bad">ต้องพัฒนา</span>':'<span class="spill sp-opt">ไม่กระทบเกณฑ์</span>')+'</td></tr>'; }).join("")+'</tbody></table></div>'+
      (quick.length>WF_QUICK_SHOW?'<div class="morebar"><button type="button" class="btn btn-ghost" id="wfMore">'+(wfQuickAll?'แสดงแค่ '+WF_QUICK_SHOW+' รายการแรก':'แสดงทั้งหมด '+quick.length+' รายการ')+'</button></div>':'');
  }
  html+='</div>';

  // C. ช่องว่างที่ต้องวางแผนกำลังคน
  var gl=Object.keys(gaps).map(function(k){ return gaps[k]; }).sort(function(a,b){ return a.c.cat-b.c.cat; });
  html+='<div class="sect"><div class="sect-head"><div><h2>ต้องวางแผนกำลังคน: ไม่มีทันตแพทย์เฉพาะทาง และยังทำไม่ครบ</h2><p><span style="color:var(--bad);font-weight:700">แดง</span> = กระทบการผ่านเกณฑ์ · <span style="color:var(--opt);font-weight:700">ฟ้า</span> = ไม่กระทบ · "กำลังศึกษา" = มีทันตแพทย์ของ รพ. ลาศึกษาต่อสาขานี้อยู่</p></div></div>';
  html+=gl.length?'<div class="reports">'+gl.map(function(g){
    var bl=g.hs.filter(function(h){ return wfBlocking(ev[h.code],g.c); }).length;
    return '<article class="rcard"><header>'+specIcon(g.c.cat,"spec-ic sm")+'<h3>'+g.c.cat+'. '+esc(g.c.n)+'</h3><span class="spill sp-bad">'+g.hs.length+' รพ.</span></header>'+
      '<div class="hchips">'+g.hs.sort(function(a,b){ return a.name.localeCompare(b.name,"th"); }).map(function(h){ var lv=wf[h.code].leaveByCat[g.c.cat];
        return '<span class="hchip'+(wfBlocking(ev[h.code],g.c)?"":" opt")+'">'+esc(h.name.replace("รพ.",""))+(lv?' · กำลังศึกษา '+lv:'')+'</span>'; }).join("")+'</div>'+
      '<div class="by">กระทบการผ่านเกณฑ์ '+bl+' รพ.</div></article>';
  }).join("")+'</div>':'<div class="empty-state">ไม่พบ</div>';
  html+='</div>';

  // D. ลาศึกษาต่อ
  var leave=[];
  HS.forEach(function(h){ (DATA.specialists[h.code]||[]).forEach(function(r){ if(r.st===DENTPS_LEAVE) leave.push({h:h,r:r}); }); });
  leave.sort(function(a,b){ return a.h.province.localeCompare(b.h.province,"th")||a.h.name.localeCompare(b.h.name,"th"); });
  html+='<div class="sect"><div class="sect-head"><div><h2>ทันตแพทย์ลาศึกษาต่อ ('+leave.reduce(function(s,x){ return s+x.r.n; },0)+' คน)</h2><p>กำลังคนที่จะกลับมา เทียบกับงานที่ รพ. ยังทำไม่ได้ในสาขาเดียวกัน</p></div></div>';
  html+=leave.length?'<div class="tablewrap"><table><thead><tr><th>โรงพยาบาล</th>'+(multi?'<th>จังหวัด</th>':'')+'<th>สาขา</th><th>หลักสูตร</th><th class="num">คน</th><th>เทียบกับศักยภาพ</th></tr></thead><tbody>'+leave.map(function(x){
      var cat=DENTPS_CAT[x.r.s], e=ev[x.h.code], st;
      if(!cat) st='<span class="m">ไม่ตรงหมวดงานใน SAP</span>';
      else if(!e||e.status!=="ยืนยันแล้ว") st='<span class="m">รพ. ยังไม่ยืนยันผล</span>';
      else if(!e.perCat[cat].shown) st='<span class="m">ไม่มีงานสาขานี้ในระดับเป้าหมาย</span>';
      else if(e.perCat[cat].capable) st='<span class="spill sp-ok">รพ. ทำได้ครบแล้ว</span>';
      else st='<span class="spill sp-draft">จะช่วยปิดช่องว่าง '+e.perCat[cat].ticked.length+' งาน</span>';
      return '<tr class="click" data-code="'+esc(x.h.code)+'"><td><b>'+esc(x.h.name)+'</b></td>'+(multi?'<td>'+esc(x.h.province)+'</td>':'')+'<td>'+esc(x.r.s)+'</td><td>'+esc(DENTPS_EDU[x.r.e]||x.r.e||"-")+'</td><td class="num">'+x.r.n+'</td><td>'+st+'</td></tr>';
    }).join("")+'</tbody></table></div>':'<div class="empty-state">ไม่มีทันตแพทย์ลาศึกษาต่อ</div>';
  html+='</div>'+gridCard(HS,ev,wf);
  box.innerHTML=html; bind();
  if($("wfMore")) $("wfMore").addEventListener("click",function(){ wfQuickAll=!wfQuickAll; renderWf(); });
}
/* E. ตาราง รพ. × สาขา */
function gridCard(HS,ev,wf){
  var cats=CATS.filter(function(c){ return c.g!=="base"; }), multi=provinces().length>1;
  var list=HS.slice().sort(function(a,b){ return (multi?a.province.localeCompare(b.province,"th"):0) || b.tgt-a.tgt || a.name.localeCompare(b.name,"th"); });
  var t='<table class="wfgrid"><thead><tr><th class="hn">โรงพยาบาล</th><th>เป้า</th>'+cats.map(function(c){ return '<th class="'+c.g+'" title="'+esc(c.n)+'">'+specIcon(c.cat,"spec-ic xs")+'<span>'+c.cat+'</span></th>'; }).join("")+'</tr></thead><tbody>';
  var prov="";
  list.forEach(function(h){
    if(multi && h.province!==prov){ prov=h.province; t+='<tr class="pv"><td colspan="'+(cats.length+2)+'">จ.'+esc(prov)+'</td></tr>'; }
    var e=ev[h.code], ok=e&&e.status==="ยืนยันแล้ว", w=wf[h.code];
    t+='<tr class="click" data-code="'+esc(h.code)+'"><td class="hn">'+esc(h.name)+(ok?'':' <small class="m">'+(e?"ร่าง":"ยังไม่ประเมิน")+'</small>')+'</td><td class="num"><span class="lvb">'+LV[h.tgt]+'</span></td>';
    cats.forEach(function(c){
      var n=w.byCat[c.cat]||0, lv=w.leaveByCat[c.cat]||0, cls="u", tip=c.n+": ";
      if(ok){ var x=e.perCat[c.cat]; if(!x.shown){ cls="na"; tip+="ไม่มีงานในระดับเป้าหมาย"; } else if(x.capable){ cls="ok"; tip+="ทำได้ครบ"; } else { cls=wfBlocking(e,c)?"bad":"opt"; tip+="ทำไม่ได้ "+x.ticked.length+" งาน"; } }
      else tip+="ยังไม่ยืนยันผล";
      tip+=" · เฉพาะทาง "+n+" คน"+(lv?" · ลาศึกษาต่อ "+lv:"");
      t+='<td class="g '+cls+'"'+tipAttr('<b>'+esc(h.name)+'</b><br>'+esc(tip))+'>'+(n||"")+(lv?'<sup>+'+lv+'</sup>':'')+'</td>';
    });
    t+='</tr>';
  });
  return '<div class="kcard"><div class="khead"><h2>ตาราง รพ. × สาขา</h2><p>ตัวเลข = ทันตแพทย์เฉพาะทางที่ปฏิบัติงาน · <sup>+n</sup> = ลาศึกษาต่อ · คลิกชื่อเพื่อเปิดแบบประเมิน</p></div>'+
    '<div class="slegend"><span><i class="sw gk-ok"></i>ทำได้ครบ</span><span><i class="sw gk-bad"></i>ทำไม่ได้ กระทบเกณฑ์</span><span><i class="sw gk-opt"></i>ทำไม่ได้ ไม่กระทบเกณฑ์</span><span><i class="sw gk-na"></i>ไม่มีงานในระดับเป้าหมาย</span><span><i class="sw gk-u"></i>ยังไม่ยืนยันผล</span></div>'+
    '<div class="tablewrap gridwrap">'+t+'</tbody></table></div></div>';
}

/* Dashboard: ทันตแพทย์เฉพาะทางจาก DentPS แยกสาขา (แท่งแบ่งตามจังหวัดเมื่อดูทั้งเขต) */
function specCardHtml(HS){
  var allProv=provinces(), multi=allProv.length>1 && ($("fProv").value||"all")==="all";
  var catOf={}; CATS.forEach(function(c){ catOf[c.cat]=c; });
  var S={}, tot={active:0,board:0,leave:0}, withSpec=0;
  HS.forEach(function(h){
    var any=false;
    (DATA.specialists[h.code]||[]).forEach(function(r){
      var x=S[r.s]||(S[r.s]={s:r.s,cat:DENTPS_CAT[r.s]||0,n:0,board:0,leave:0,byProv:{},hs:{}});
      if(r.st===DENTPS_LEAVE){ x.leave+=r.n; tot.leave+=r.n; return; }
      x.n+=r.n; tot.active+=r.n; any=true;
      if(r.b){ x.board+=r.n; tot.board+=r.n; }
      x.byProv[h.province]=(x.byProv[h.province]||0)+r.n;
      x.hs[h.code]=h;
    });
    if(any) withSpec++;
  });
  var list=Object.keys(S).map(function(k){ return S[k]; });
  if(!list.length) return emptyMini("ไม่มีทันตแพทย์เฉพาะทางใน DentPS ของ รพ. ที่เลือก");
  var max=Math.max.apply(null,list.map(function(x){ return x.n+x.leave; }).concat([1]));
  var colorOf=function(p){ return SERIES_COLORS[allProv.indexOf(p)%4]; };
  var label=function(x){ return x.cat?x.cat+". "+shortCat(catOf[x.cat]?catOf[x.cat].n:x.s):x.s; };
  var row=function(x){
    var hs=Object.keys(x.hs).map(function(k){ return x.hs[k]; });
    var segs=multi?allProv.filter(function(p){ return x.byProv[p]; }).map(function(p){
        var n=x.byProv[p];
        return '<div class="hseg" style="width:'+(n/max*100)+'%;background:'+colorOf(p)+'"'+tipAttr('<b>'+esc(label(x))+' · จ.'+esc(p)+' '+n+' คน</b><br><small>'+esc(nameList(hs.filter(function(h){ return h.province===p; })))+'</small>')+'>'+(n/max>=0.05?n:"")+'</div>';
      }).join("")
      :(x.n?'<div class="hseg" style="width:'+(x.n/max*100)+'%;background:var(--ser-1)"'+tipAttr('<b>'+esc(label(x))+' '+x.n+' คน</b><br><small>'+esc(nameList(hs))+'</small>')+'>'+(x.n/max>=0.05?x.n:"")+'</div>':'');
    if(x.leave) segs+='<div class="hseg leave" style="width:'+(x.leave/max*100)+'%"'+tipAttr('<b>'+esc(label(x))+' · ลาศึกษาต่อ '+x.leave+' คน</b>')+'></div>';
    return '<div class="hrow"><span class="hl">'+(x.cat?specIcon(x.cat,"spec-ic xs"):'<span class="spec-ic xs"></span>')+'<span>'+esc(label(x))+'</span></span>'+
      '<div class="htrack">'+segs+'</div><span class="hr"><b>'+x.n+'</b> คน · '+hs.length+' รพ.'+(x.board?' · board '+x.board:'')+(x.leave?' · ลาศึกษา '+x.leave:'')+'</span></div>';
  };
  var groups=[["main","สาขาหลัก"],["other","สาขารอง (งานเฉพาะทางอื่น)"],["none","สาขาอื่นที่ไม่ตรงหมวดงาน SAP"]].map(function(g){
    var rows=list.filter(function(x){ var c=catOf[x.cat]; return g[0]==="none"?!c:(c&&c.g===g[0]); })
      .sort(function(a,b){ return (b.n+b.leave)-(a.n+a.leave) || a.cat-b.cat; });
    return rows.length?'<div class="cgroup '+g[0]+'"><div class="cghead"><h3>'+g[1]+'</h3></div><div class="hrows">'+rows.map(row).join("")+'</div></div>':'';
  }).join("");
  var legend='<div class="slegend">'+(multi?allProv.filter(function(p){ return HS.some(function(h){ return h.province===p; }); }).map(function(p){ return '<span><i class="sw" style="background:'+colorOf(p)+'"></i>จ.'+esc(p)+'</span>'; }).join(""):'<span><i class="sw" style="background:var(--ser-1)"></i>ปฏิบัติงาน</span>')+
    '<span><i class="sw hseg-leave"></i>ลาศึกษาต่อ</span></div>';
  return '<div class="minitiles">'+
      '<div><b>'+tot.active+'</b><span>ปฏิบัติงาน (คน)</span></div>'+
      '<div><b>'+tot.board+'</b><span>มีวุฒิบัตร (คน)</span></div>'+
      '<div><b>'+tot.leave+'</b><span>ลาศึกษาต่อ (คน)</span></div>'+
      '<div><b>'+withSpec+'<small> / '+HS.length+'</small></b><span>รพ. ที่มีทันตแพทย์เฉพาะทาง</span></div></div>'+
    legend+'<div class="cgroups">'+groups+'</div>'+
    '<p class="knote">'+(DATA.specialistsAsOf?'ข้อมูล DentPS ณ '+fmtDay(DATA.specialistsAsOf)+' · ':'')+'คนที่มีหลายหลักสูตรในสาขาเดียวกันนับแยกตามหลักสูตร · ชี้ที่แท่งเพื่อดูรายชื่อ รพ.</p>';
}

/* ---------- งานระดับถัดไป (เป้าหมาย + 1) ที่ รพ. ทำได้: ไม่บังคับ ไม่มีผลต่อการผ่านเกณฑ์ระดับเป้าหมาย ---------- */
function nextEval(h,ticks,extra,dent){
  if(h.tgt>=LV.length-1) return null;
  var t={}; Object.keys(ticks||{}).forEach(function(id){ t[id]=true; });
  var nx=DATA.items.filter(function(it){ return it.lv===h.tgt+1; });
  nx.forEach(function(it){ if(!extra[it.id]) t[it.id]=true; });   // งานระดับถัดไปที่ไม่ได้ติ๊ก = ยังไม่ยืนยันว่าทำได้
  var r=sapEvaluate(h.tgt+1,t,{total:dent.total,post:dent.post,board:dent.board},DATA.items,DATA.criteria);
  return {lv:h.tgt+1,total:nx.length,can:nx.filter(function(it){ return extra[it.id]; }),pass:r.pass};
}
function nextBox(h,w,res){
  if(!Object.keys(w.extra).length) return "";
  var x=nextEval(h,w.ticks,w.extra,w); if(!x||!x.can.length) return "";
  return '<div class="nxbox"><h4>ศักยภาพเกินระดับเป้าหมาย</h4><p>ทำงานระดับ <b>'+LV[x.lv]+'</b> ได้ <b>'+x.can.length+'</b> จาก '+x.total+' งาน'+
    (x.pass?'<br><span class="ok">ครบเกณฑ์ระดับ '+LV[x.lv]+' ด้วย</span>':'')+'</p><ul class="gl can">'+
    x.can.map(function(it){ return '<li><span class="lvb">'+LV[it.lv]+'</span><span class="t">'+esc(it.text)+'<small>'+esc(it.catName)+'</small></span></li>'; }).join("")+
    '</ul><p class="hint">ไม่มีผลต่อการผ่านเกณฑ์ระดับ '+LV[h.tgt]+' ใช้แสดงศักยภาพที่เกินระดับของ รพ.</p></div>';
}
function savedExtra(h){ var r=DATA.records[h.code]; return ((r&&r.extra)||[]).filter(function(id){ return ITEM_BY_ID[id]&&ITEM_BY_ID[id].lv===h.tgt+1; }); }
function nextHtml(done){
  var list=[], passN=0;
  done.forEach(function(h){
    var ex=savedExtra(h); if(!ex.length) return;
    var r=DATA.records[h.code], exo={}, t={};
    ex.forEach(function(id){ exo[id]=true; }); r.ticks.forEach(function(id){ t[id]=true; });
    var x=nextEval(h,t,exo,r); if(x&&x.pass) passN++;
    list.push({h:h,ex:ex});
  });
  if(!list.length) return emptyMini("ยังไม่มี รพ. ที่ระบุงานระดับสูงกว่าเป้าหมาย (ตัวเลือกไม่บังคับในหน้าประเมิน)");
  var rows=CATS.map(function(c){
    var hs=list.filter(function(o){ return o.ex.some(function(id){ return ITEM_BY_ID[id].cat===c.cat; }); });
    return {c:c,hs:hs};
  }).filter(function(r){ return r.hs.length; }).sort(function(a,b){ return b.hs.length-a.hs.length||a.c.cat-b.c.cat; });
  var max=Math.max.apply(null,rows.map(function(r){ return r.hs.length; }).concat([1]));
  return '<p class="kstat">รพ. ที่ระบุว่าทำงานระดับสูงกว่าเป้าหมายได้ <b>'+list.length+'</b> จาก '+done.length+' รพ.'+(passN?' · ครบเกณฑ์ระดับถัดไป <b>'+passN+'</b> รพ.':'')+'</p>'+
    '<div class="cbars">'+rows.map(function(r){
      var tip='<b>'+esc(r.c.n)+' · '+r.hs.length+' รพ.</b><br><small>'+esc(r.hs.map(function(o){
        var n=o.ex.filter(function(id){ return ITEM_BY_ID[id].cat===r.c.cat; }).length;
        return o.h.name+" ("+LV[o.h.tgt]+"→"+LV[o.h.tgt+1]+" "+n+" งาน)"; }).join(", "))+'</small>';
      return '<div class="cbar"'+tipAttr(tip)+'><span class="cn">'+specIcon(r.c.cat,"spec-ic xs")+'<span>'+r.c.cat+'. '+esc(r.c.n)+'</span></span><div class="track"><div class="fill nx" style="width:'+Math.round(r.hs.length/max*100)+'%"></div></div><span class="cv"><b>'+r.hs.length+'</b> รพ.</span></div>';
    }).join("")+'</div><p class="knote">นับเฉพาะ รพ. ที่ยืนยันผลแล้ว · ชี้ที่แถบเพื่อดูชื่อ รพ. และจำนวนงาน</p>';
}

/* ---------- การส่งข้อมูล ---------- */
var STATE_LABEL={done:"ยืนยันแล้ว",draft:"บันทึกร่าง",none:"ยังไม่เริ่ม"};
var STALE_DAYS=7;
function daysSince(iso){ var t=Date.parse(iso); return isNaN(t)?0:Math.floor((Date.now()-t)/86400000); }
function renderSubmit(){
  var HS=dashHospitals(), G=groupsOf(HS), c={done:0,draft:0,none:0}, stale=0;
  HS.forEach(function(h){ var s=stateOf(h); c[s]++; if(s==="draft" && daysSince(DATA.records[h.code].updatedAt)>=STALE_DAYS) stale++; });
  $("sTiles").innerHTML=
    tile("ok",c.done+'<small> / '+HS.length+'</small>',"ยืนยันผลแล้ว ("+pct(c.done,HS.length)+")")+
    tile("warn",c.draft,"บันทึกร่าง ยังไม่ยืนยัน"+(stale?" (ค้าง "+stale+")":""))+
    tile("none",c.none,"ยังไม่เริ่มประเมิน")+
    tile("all",pct(c.done,HS.length),"ความครบถ้วนของข้อมูล");
  var segs=[{key:"done",label:"ยืนยันแล้ว",cls:"s-ok"},{key:"draft",label:"บันทึกร่าง",cls:"s-draft"},{key:"none",label:"ยังไม่เริ่ม",cls:"s-none"}];
  $("sGroupTitle").textContent="ความครบถ้วนราย"+G.by;
  $("sGroups").innerHTML=stackLegend(segs)+stackRows(segs,splitRows(G,HS,stateOf,["done","draft","none"],function(l,hs){ return '<b>'+pct(l.done.length,hs.length)+'</b>'; }));
  $("sTrend").innerHTML=trendSvg(HS);
  var f=$("sFilter"), fv=f.value||"pending";
  var opts=[["pending","ยังไม่ยืนยัน",c.draft+c.none],["none","ยังไม่เริ่ม",c.none],["draft","บันทึกร่าง",c.draft],["done","ยืนยันแล้ว",c.done],["all","ทั้งหมด",HS.length]];
  f.innerHTML=opts.map(function(o){ return '<option value="'+o[0]+'">'+o[1]+' ('+o[2]+')</option>'; }).join("");
  f.value=fv;
  renderSubmitTable(HS);
}
function dayStart(t){ var d=new Date(t); return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime(); }
function shortDate(t){ return new Date(t).toLocaleDateString("th-TH",{day:"numeric",month:"short"}); }
function trendSvg(HS){
  var by={};
  HS.forEach(function(h){ var r=DATA.records[h.code]; if(!r||r.status!=="ยืนยันแล้ว") return;
    var t=Date.parse(r.confirmedAt||r.updatedAt); if(isNaN(t)) return; var d=dayStart(t); (by[d]=by[d]||[]).push(h); });
  var days=Object.keys(by).map(Number).sort(function(a,b){ return a-b; });
  if(!days.length) return emptyMini("ยังไม่มี รพ. ที่ยืนยันผล");
  var N=HS.length, W=640, H=230, L=34, R=14, T=22, B=28;
  var x0=days[0]-86400000, x1=Math.max(days[days.length-1],dayStart(Date.now()));
  if(x1<=x0) x1=x0+86400000;
  var X=function(t){ return L+(W-L-R)*(t-x0)/(x1-x0); }, Y=function(n){ return T+(H-T-B)*(1-n/N); };
  var s='<svg class="trend" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="จำนวน รพ. ที่ยืนยันผลสะสมตามวัน">';
  [0,Math.round(N/2)].forEach(function(n){ s+='<line class="grid" x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(n)+'" y2="'+Y(n)+'"/><text x="'+(L-6)+'" y="'+(Y(n)+4)+'" text-anchor="end">'+n+'</text>'; });
  s+='<line class="goal" x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(N)+'" y2="'+Y(N)+'"/><text x="'+(L-6)+'" y="'+(Y(N)+4)+'" text-anchor="end">'+N+'</text>';
  s+='<text x="'+(W-R)+'" y="'+(Y(N)-6)+'" text-anchor="end">ทั้งหมด '+N+' รพ.</text>';
  var cum=0, path='M'+X(x0)+','+Y(0), pts=[];
  days.forEach(function(d){ cum+=by[d].length; path+=' H'+X(d)+' V'+Y(cum); pts.push({d:d,n:cum,add:by[d]}); });
  path+=' H'+X(x1);
  s+='<path class="area" d="'+path+' V'+Y(0)+' Z"/><path class="line" d="'+path+'"/>';
  pts.forEach(function(p){
    s+='<circle class="hit" cx="'+X(p.d)+'" cy="'+Y(p.n)+'" r="13"'+tipAttr('<b>'+esc(new Date(p.d).toLocaleDateString("th-TH",{dateStyle:"medium"}))+' · สะสม '+p.n+'/'+N+' รพ.</b><br>ยืนยันเพิ่ม '+p.add.length+' แห่ง: <small>'+esc(nameList(p.add))+'</small>')+'/>'+
      '<circle class="dot" cx="'+X(p.d)+'" cy="'+Y(p.n)+'" r="4"/>';
  });
  s+='<text x="'+X(x0)+'" y="'+(H-8)+'">'+shortDate(x0)+'</text><text x="'+(W-R)+'" y="'+(H-8)+'" text-anchor="end">'+shortDate(x1)+'</text>';
  var last=pts[pts.length-1];
  s+='<text x="'+Math.min(X(last.d)+8,W-R-60)+'" y="'+(Y(last.n)-8)+'" style="fill:var(--fg);font-weight:700">'+last.n+' รพ. ('+pct(last.n,N)+')</text>';
  return s+'</svg>';
}
function renderSubmitTable(HS){
  var f=$("sFilter").value||"pending", multi=provinces().length>1, rank={none:0,draft:1,done:2};
  var list=HS.filter(function(h){ var s=stateOf(h); return f==="all"||(f==="pending"?s!=="done":s===f); })
    .sort(function(a,b){ return rank[stateOf(a)]-rank[stateOf(b)] || a.province.localeCompare(b.province,"th") || a.name.localeCompare(b.name,"th"); });
  if(!list.length){ $("sTable").innerHTML='<tbody><tr><td class="num" style="padding:22px;color:var(--muted)">'+(f==="pending"?"ทุกโรงพยาบาลยืนยันผลแล้ว":"ไม่มีโรงพยาบาลตามตัวกรองนี้")+'</td></tr></tbody>'; return; }
  var pill={done:'<span class="spill sp-ok">ยืนยันแล้ว</span>',draft:'<span class="spill sp-draft">บันทึกร่าง</span>',none:'<span class="spill sp-none">ยังไม่เริ่ม</span>'};
  var t='<thead><tr><th>โรงพยาบาล</th>'+(multi?'<th>จังหวัด</th>':'')+'<th>ระดับ รพ.</th><th>เป้าหมาย</th><th>สถานะ</th><th>ผู้ประเมิน</th><th>บันทึกล่าสุด</th><th>ยืนยันครั้งแรก</th><th>บันทึก (ครั้ง)</th></tr></thead><tbody>';
  list.forEach(function(h){ var s=stateOf(h), r=DATA.records[h.code]||{}, age=s==="draft"?daysSince(r.updatedAt):0;
    t+='<tr class="'+(canOpen(h.code)?"click":"")+(h.code===MY?" mine":"")+'" data-code="'+esc(h.code)+'"><td><b>'+esc(h.name)+'</b></td>'+(multi?'<td>'+esc(h.province)+'</td>':'')+
      '<td class="num">'+esc(h.hosLevel||"-")+'</td><td class="num"><span class="lvb">'+LV[h.tgt]+'</span></td><td>'+pill[s]+(age>=STALE_DAYS?'<span class="stale">ค้าง '+age+' วัน</span>':'')+'</td>'+
      '<td>'+esc(r.assessor||"")+(r.position?'<br><small style="color:var(--muted)">'+esc(r.position)+'</small>':'')+'</td>'+
      '<td>'+fmtTime(r.updatedAt)+'</td><td>'+fmtTime(r.confirmedAt)+'</td><td class="num">'+(r.saveCount||"")+'</td></tr>';
  });
  $("sTable").innerHTML=t+'</tbody>';
  $("sTable").querySelectorAll("tr.click").forEach(function(tr){ tr.addEventListener("click",function(){ openHosp(tr.getAttribute("data-code")); }); });
}
function canOpen(code){ return !MY||code===MY; }
function openHosp(code){ if(!canOpen(code)) return; cur=code; $("hospSel").value=cur; go("assess"); }
function pendingText(){
  var HS=dashHospitals(), lines=["โรงพยาบาลที่ยังไม่ยืนยันผลแบบประเมิน SAP ทันตกรรม","ข้อมูล ณ "+fmtTime(DATA.loadedAt),""], any=false;
  provinces().forEach(function(p){
    var hs=HS.filter(function(h){ return h.province===p; }); if(!hs.length) return;
    var pend=hs.filter(function(h){ return stateOf(h)!=="done"; }); if(!pend.length) return;
    any=true;
    lines.push("จ."+p+" ยังไม่ยืนยัน "+pend.length+" จาก "+hs.length+" แห่ง");
    pend.sort(function(a,b){ return a.name.localeCompare(b.name,"th"); }).forEach(function(h){ lines.push("- "+h.name+" ("+STATE_LABEL[stateOf(h)]+")"); });
    lines.push("");
  });
  if(!any) return "ทุกโรงพยาบาลยืนยันผลแบบประเมิน SAP ทันตกรรมแล้ว (ข้อมูล ณ "+fmtTime(DATA.loadedAt)+")";
  lines.push("เข้าระบบได้ที่ "+location.origin+" (กดบันทึกร่างแล้วต้องกด \"ยืนยันผลประเมิน\" ด้วย)");
  return lines.join("\n");
}
$("sFilter").addEventListener("change",function(){ renderSubmitTable(dashHospitals()); });
$("sCopy").addEventListener("click",function(){ copyText(pendingText(),$("sCopyFallback"),"คัดลอกแล้ว วางในไลน์กลุ่มได้เลย"); });

/* ---------- คุณภาพข้อมูล ---------- */
var qRule="";
function qualityRows(){
  var incl=$("qDraft").checked, rows=[];
  dashHospitals().forEach(function(h){ var s=stateOf(h); if(s==="none"||(s==="draft"&&!incl)) return;
    var e=savedEval(h); rows.push({h:h,s:s,e:e,f:savedQuality(h,e)}); });
  return rows;
}
function worst(f){ return f.some(function(x){ return x.sev==="error"; })?"error":(f.some(function(x){ return x.sev==="warn"; })?"warn":(f.length?"info":"")); }
function renderQuality(){
  var rows=qualityRows(), cnt={error:0,warn:0,info:0,"":0};
  rows.forEach(function(r){ cnt[worst(r.f)]++; });
  $("qTiles").innerHTML=
    tile("all",rows.length,"รพ. ที่ตรวจ"+($("qDraft").checked?" (รวมร่าง)":" (ยืนยันแล้ว)"))+
    tile("ok",cnt[""]+cnt.info,"ไม่มีข้อผิดพลาดหรือข้อน่าสงสัย")+
    tile("bad",cnt.error,"มีข้อผิดพลาด ต้องแก้")+
    tile("warn",cnt.warn,"ควรตรวจทาน")+'';
  if(qRule && !rows.some(function(r){ return r.f.some(function(f){ return f.code===qRule; }); })) qRule="";
  $("qRules").innerHTML=Object.keys(QUALITY_RULES).map(function(code){
    var R=QUALITY_RULES[code], n=rows.filter(function(r){ return r.f.some(function(f){ return f.code===code; }); }).length;
    return '<button type="button" class="qrule '+R.sev+(qRule===code?" on":"")+'" data-code="'+code+'"'+(n?"":" disabled")+' aria-pressed="'+(qRule===code)+'"><span class="qn">'+n+'</span><span class="ql">'+esc(R.label)+'</span><span class="sevp">'+QUALITY_SEV[R.sev]+'</span></button>';
  }).join("");
  $("qRules").querySelectorAll(".qrule").forEach(function(b){ b.addEventListener("click",function(){ var c=b.getAttribute("data-code"); qRule=qRule===c?"":c; renderQuality(); }); });
  var rank={error:0,warn:1,info:2};
  var showInfo=$("qInfo").checked||(qRule&&QUALITY_RULES[qRule].sev==="info");
  var list=rows.filter(function(r){ return r.f.length && (showInfo||worst(r.f)!=="info") && (!qRule||r.f.some(function(f){ return f.code===qRule; })); })
    .sort(function(a,b){ return rank[worst(a.f)]-rank[worst(b.f)] || b.f.length-a.f.length || a.h.name.localeCompare(b.h.name,"th"); });
  if(!rows.length){ $("qList").innerHTML='<div class="empty-state">ยังไม่มี รพ. ที่ยืนยันผลประเมิน'+($("qDraft").checked?"หรือบันทึกร่าง":"")+'</div>'; return; }
  if(!list.length){ $("qList").innerHTML='<div class="empty-state">'+(cnt.info&&!showInfo?"ไม่พบข้อผิดพลาดหรือข้อน่าสงสัย (มี "+cnt.info+" รพ. ที่มีแค่ข้อสังเกต ติ๊ก \"แสดง รพ. ที่มีแค่ข้อสังเกต\" เพื่อดู)":"ไม่พบข้อควรตรวจ ข้อมูลของทุก รพ. ผ่านการตรวจ")+'</div>'; return; }
  var multi=provinces().length>1;
  $("qList").innerHTML='<div class="qlist">'+list.map(function(r){
    var rec=r.e.rec, fs=qRule?r.f.filter(function(f){ return f.code===qRule; }).concat(r.f.filter(function(f){ return f.code!==qRule; })):r.f;
    return '<article class="qcard '+worst(r.f)+'"><header><button type="button" class="hn" data-code="'+esc(r.h.code)+'">'+esc(r.h.name)+'</button>'+
      (multi?'<span class="pv">จ.'+esc(r.h.province)+'</span>':'')+'<span class="lvb">'+LV[r.h.tgt]+'</span>'+
      (r.s==="draft"?'<span class="spill sp-draft">ร่าง</span>':'')+'</header><ul class="qflags">'+fs.map(qli).join("")+'</ul>'+
      '<div class="by">ผู้ประเมิน: '+esc(rec.assessor||"-")+(rec.position?" ("+esc(rec.position)+")":"")+' · บันทึก '+fmtTime(rec.updatedAt)+'</div></article>';
  }).join("")+'</div>';
  $("qList").querySelectorAll(".hn").forEach(function(b){ b.addEventListener("click",function(){ openHosp(b.getAttribute("data-code")); }); });
}
$("qDraft").addEventListener("change",renderQuality);
$("qInfo").addEventListener("change",renderQuality);
$("qCopy").addEventListener("click",function(){
  var lines=[["hcode","โรงพยาบาล","จังหวัด","สถานะ","ระดับ","ประเภท","รายละเอียด","ผู้ประเมิน","ตำแหน่ง"].join("\t")];
  qualityRows().forEach(function(r){ r.f.forEach(function(f){
    lines.push([r.h.code,r.h.name,r.h.province,STATE_LABEL[r.s],QUALITY_SEV[f.sev],QUALITY_RULES[f.code].label,f.msg,r.e.rec.assessor||"",r.e.rec.position||""].join("\t")); }); });
  copyText(lines.join("\n"),$("qCopyFallback"),"คัดลอกแล้ว วางใน Excel ได้เลย");
});

/* ---------- tooltip (ชี้ที่แถบ/ช่อง/จุด เพื่อดูรายละเอียด) ---------- */
(function(){
  var tip=$("tip"), on=null;
  var place=function(x,y){ var w=tip.offsetWidth, h=tip.offsetHeight, vw=window.innerWidth;
    var left=Math.min(Math.max(8,x+14),vw-w-8), top=y+16; if(top+h>window.innerHeight-8) top=y-h-12;
    tip.style.left=left+"px"; tip.style.top=top+"px"; };
  document.addEventListener("mouseover",function(e){
    var t=e.target.closest?e.target.closest("[data-tip]"):null;
    if(!t){ if(on){ tip.hidden=true; on=null; } return; }
    if(t!==on){ on=t; tip.innerHTML=t.getAttribute("data-tip"); tip.hidden=false; }
    place(e.clientX,e.clientY);
  });
  document.addEventListener("mousemove",function(e){ if(on) place(e.clientX,e.clientY); });
  window.addEventListener("scroll",function(){ if(on){ tip.hidden=true; on=null; } },{passive:true});
})();

/* ---------------- เปลี่ยนรหัสผ่าน ---------------- */
var pwLastFocus=null;
function openPw(){
  if(!USER) return;
  pwLastFocus=document.activeElement;
  ["pwOld","pwNew","pwNew2"].forEach(function(id){ $(id).value=""; $(id).type="password"; });
  $("pwShow").checked=false; $("pwErr").hidden=true;
  $("pwUser").value=USER.username;
  $("pwWho").textContent=USER.name+" ("+USER.username+")";
  $("pwModal").hidden=false; setTimeout(function(){ $("pwOld").focus(); },0);
}
function closePw(){ $("pwModal").hidden=true; if(pwLastFocus&&pwLastFocus.focus) pwLastFocus.focus(); }
function pwError(msg,focusId){ var e=$("pwErr"); e.className="lerr"; e.hidden=false; e.textContent=msg; if(focusId) $(focusId).focus(); }
$("pwBtn").addEventListener("click",openPw);
$("pwBtn2").addEventListener("click",openPw);
$("pwCancel").addEventListener("click",closePw);
$("pwModal").addEventListener("click",function(e){ if(e.target===$("pwModal")) closePw(); });
document.addEventListener("keydown",function(e){ if(e.key==="Escape" && !$("pwModal").hidden) closePw(); });
$("pwShow").addEventListener("change",function(e){ ["pwOld","pwNew","pwNew2"].forEach(function(id){ $(id).type=e.target.checked?"text":"password"; }); });
$("pwForm").addEventListener("submit",function(e){
  e.preventDefault();
  var o=$("pwOld").value, n=$("pwNew").value, n2=$("pwNew2").value;
  if(!o) return pwError("กรอกรหัสผ่านเดิม","pwOld");
  if(n.length<8) return pwError("รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร","pwNew");
  if(n!==n2) return pwError("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน","pwNew2");
  if(n===o) return pwError("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม","pwNew");
  if(USER.hcode && n.toLowerCase()==="hos"+USER.hcode.toLowerCase()) return pwError("รหัสผ่านใหม่ต้องไม่ใช่รหัสเริ่มต้น","pwNew");
  $("pwSave").disabled=true; $("pwSave").textContent="กำลังบันทึก…"; $("pwErr").hidden=true;
  api("/api/password",{oldPassword:o,newPassword:n}).then(function(d){
    $("pwSave").disabled=false; $("pwSave").textContent="เปลี่ยนรหัสผ่าน";
    USER=d.user; $("pwBanner").hidden=true; closePw();
    toast("เปลี่ยนรหัสผ่านแล้ว ครั้งต่อไปใช้รหัสผ่านใหม่เข้าสู่ระบบ");
  }).catch(function(ex){
    $("pwSave").disabled=false; $("pwSave").textContent="เปลี่ยนรหัสผ่าน";
    if(ex.status===401) return;
    pwError(ex.message, /เดิม/.test(ex.message)?"pwOld":"pwNew");
  });
});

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
var VIEWS=["assess","kpi","submit","quality","wf","dash","ref"];
function currentView(){ for(var i=0;i<VIEWS.length;i++) if($("tab-"+VIEWS[i]).getAttribute("aria-selected")==="true") return VIEWS[i]; return "assess"; }
function go(v){
  if($("tab-"+v).hidden) v="assess";
  VIEWS.forEach(function(x){ $("view-"+x).hidden=x!==v; $("tab-"+x).setAttribute("aria-selected",x===v?"true":"false"); });
  $("adminBar").hidden=ADMIN_VIEWS.indexOf(v)<0;
  $("tip").hidden=true;
  if(v==="assess") renderAssess(); if(v==="dash") renderDash(); if(v==="ref") renderRef();
  if(v==="kpi") renderKpi(); if(v==="submit") renderSubmit(); if(v==="quality") renderQuality(); if(v==="wf") renderWf();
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
