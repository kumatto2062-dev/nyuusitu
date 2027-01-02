"use strict";
const C=CounterCore,$=id=>document.getElementById(id);
const firebaseConfig={
  apiKey:"AIzaSyCY6r1ZzM9fz9k0QFROcLghAaBWPlxFXJs",authDomain:"nyuusitu.firebaseapp.com",projectId:"nyuusitu",
  storageBucket:"nyuusitu.firebasestorage.app",messagingSenderId:"52996193895",appId:"1:52996193895:web:637df16d38513bd77b9ec2",
  measurementId:"G-JGLQ6MGVMD",databaseURL:"https://nyuusitu-default-rtdb.firebaseio.com/"
};
// Validation default: authenticated editor. Database authorization is enforced
// separately by the reviewed DB rules, never by hiding UI controls alone.

const params=new URLSearchParams(location.search),roomId=params.get("room")||"default",viewId=params.get("view"),legacyId=params.get("share");
const viewerMode=params.has("view")||params.has("share");
const fragment=new URLSearchParams(location.hash.slice(1)),editKey=fragment.get("edit"),linkMode=fragment.has("edit"),managerMode=fragment.has("manage"),managerKey=fragment.get("manage");
let db=null,auth=null,currentUser=null,connected=false,loaded=false,room=C.normalize(null),queue=Promise.resolve(),pending=0;
let roomRef=null,roomHandler=null,teikiDirty=false,noticeTimer=0,viewWrite=Promise.resolve(),publishError="",authEpoch=0,currentViewer=null;
const publishing=new Map();
const popup=$("popup"),overlay=$("popupOverlay");
function status(text,error=false){const node=$("status");node.textContent=text;node.dataset.tone=error||/オフライン|失敗|できません/.test(text)?"error":text==="オンライン・同期済み"?"ok":"pending";node.style.color=error?"#bd292f":"var(--muted)"}
function toast(text){$("notice").textContent=text;$("notice").hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$("notice").hidden=true,3500)}
function el(tag,value,cls){let x=document.createElement(tag);if(cls)x.className=cls;if(value!==undefined)x.textContent=value;return x}
function id(){const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")}
function popupOpen(title,body,actions){popup.replaceChildren(el("h2",title),body);for(const [label,fn,secondary] of actions){const b=el("button",label,secondary?"secondary":"");b.type="button";b.onclick=fn;popup.append(b)}overlay.style.display="flex"}
function popupClose(){overlay.style.display="none"}
overlay.onclick=e=>{if(e.target===overlay)popupClose()};
window.addEventListener("keydown",e=>{if(e.key==="Escape")popupClose()});
function canWrite(){return !viewerMode&&connected&&loaded&&isEditor()}
const formatNumber=n=>Number(n).toLocaleString("ja-JP",{maximumFractionDigits:12});
function paintNumber(node,n){const t=typeof n==="number"?formatNumber(n):String(n);node.textContent=t;node.dataset.unset=String(typeof n!=="number");node.style.setProperty("--fit",Math.min(17,100/(t.length*.60+1.7)).toFixed(3)+"cqw")}
function remainingText(p){return p.remaining===null?"目標未設定":p.achieved?"目標達成！ 残り0人":"あと "+formatNumber(p.remaining)+" 人"}
function setProgress(p){
 paintNumber($("total"),p.total);paintNumber($("goal"),p.goal);$("mobileGoalText").textContent=formatNumber(p.goal);paintNumber($("remaining"),p.remaining===null?"未設定":p.remaining);
 $("remainUnit").hidden=p.remaining===null;$("remainCard").classList.toggle("achieved",p.achieved);
 $("remainHint").textContent=p.remaining===null?"目標を設定してください":p.achieved?"目標達成！":"目標までの残り人数";
 $("remaining").dataset.achieved=String(p.achieved)
}
function updateControls(){
 const ok=canWrite();
 for(const k of ["resetTotalBtn","setGoalBtn","addBtn","saveTeikiBtn","shareBtn","stopShareBtn"])$(k).disabled=!ok||pending>0;
 $("undoBtn").disabled=!ok||pending>0||!C.undoCandidate(room);
 $("copyNowBtn").disabled=!loaded||!connected||pending>0||!room.teiki;$("showTeikiBtn").disabled=!loaded||!connected||pending>0||!room.teiki;
 $("mobileGoalBtn").disabled=$("setGoalBtn").disabled;$("mobileCopyBtn").disabled=$("copyNowBtn").disabled;$("mobileUndoBtn").disabled=$("undoBtn").disabled;$("mobileResetBtn").disabled=$("resetTotalBtn").disabled;
 $("items").querySelectorAll("button,input").forEach(b=>{b.disabled=!ok||b.dataset.boundary==="true"});
}
function renderHistory(){
 $("historyTitle").textContent="操作履歴（"+room.historyV2.length+"件）";
 const last=room.historyV2.at(-1); $("lastOperation").textContent=last?"直前："+(last.name|| (last.kind==="reset"?"合計リセット":"操作"))+" "+(last.delta>0?"+":"")+formatNumber(last.delta??0)+"人":"操作履歴なし";
 $("mobileLast").textContent=$("lastOperation").textContent;$("mobileHistoryCount").textContent=room.historyV2.length+"件";
 const rows=room.historyV2.slice().reverse().map(h=>{
  const row=el("li");row.dataset.undone=String(!!h.undone);row.dataset.negative=String(h.delta<0);
  const label=h.kind==="count"?h.name+(h.undone?"（取消済み）":""):h.kind==="undo"?h.name+" の取り消し":h.kind==="remove"?h.name+" を削除":"合計をリセット";
  const time=el("time",h.at?new Date(h.at).toLocaleTimeString("ja-JP",{hour:"2-digit",minute:"2-digit",second:"2-digit"}):"—");
  row.append(time,el("span",label),el("strong",(h.delta>0?"+":"")+formatNumber(h.delta??0)+"人","delta"));return row;
 });$("historyList").replaceChildren(...rows);
 if(!rows.length)$("historyList").append(el("li","まだ操作履歴はありません。","empty"));
}
function render(){
 setProgress(C.progress(room));
 const container=$("items");
 // Keep the original two large -/+ buttons. No per-item count column.
 container.replaceChildren();
 room.items.forEach((item,index)=>{
  const row=el("div","","item");row.dataset.itemId=item.id;row.dataset.stepSize=item.step>=10000000?"huge":item.step>=1000?"large":item.step>=100?"mid":"normal";
  const minus=el("button","−"+formatNumber(item.step),"icon-btn minus"),plus=el("button","＋"+formatNumber(item.step),"icon-btn plus");
  minus.type=plus.type="button";minus.setAttribute("aria-label",item.name+" を"+item.step+"人減らす");plus.setAttribute("aria-label",item.name+" を"+item.step+"人増やす");
  minus.onclick=()=>void mutate({type:"count",itemId:item.id,direction:-1});plus.onclick=()=>void mutate({type:"count",itemId:item.id,direction:1});
  const stepWrap=el("div","","item-step-input"),step=el("input");step.type="number";step.min="1";step.step="1";step.value=item.step;step.dataset.itemId=item.id;step.setAttribute("aria-label",item.name+" の増減人数");
  step.onchange=()=>{const value=Number(step.value);if(!Number.isSafeInteger(value)||value<1){step.value=item.step;toast("増減人数は1以上の整数にしてください。");return;}void mutate({type:"step",itemId:item.id,step:value})};
  stepWrap.append(step);
  const remove=el("button","削除","delete");remove.type="button";remove.onclick=()=>{if(confirm("「"+item.name+"」を削除しますか？\nこの項目の人数も合計から除外されます。"))void mutate({type:"remove",itemId:item.id})};
  const order=el("div","","order-buttons"),up=el("button","↑","order-btn up"),down=el("button","↓","order-btn down");up.type=down.type="button";up.setAttribute("aria-label",item.name+" を上へ");down.setAttribute("aria-label",item.name+" を下へ");up.dataset.boundary=String(index===0);down.dataset.boundary=String(index===room.items.length-1);up.onclick=()=>void mutate({type:"move",itemId:item.id,direction:-1});down.onclick=()=>void mutate({type:"move",itemId:item.id,direction:1});order.append(up,down);
  const name=el("div",item.name,"item-name");name.append(el("span","1回の増減 "+formatNumber(item.step)+"人","item-step-hint"));const cfg=el("div","","item-config");cfg.append(el("span","増減人数","small muted"),stepWrap,order,remove);row.append(name,minus,plus,cfg);container.append(row);
 });
 if(!room.items.length){container.append(el("p","項目がありません。「項目設定」から追加できます。","muted small"))}
 renderHistory();
 $("templatePreview").textContent=room.teiki?C.format(room.teiki,room):"定期文章が未設定です。「編集」から設定できます。";
 if(!teikiDirty)$("teikiText").value=room.teiki;
 const active=!!room.viewV2?.active;
 $("shareBtn").textContent=active?"閲覧用URLを表示・コピー":"閲覧用URLを作成";
 $("stopShareBtn").hidden=!active;
 $("shareStatus").textContent=publishError?publishError:active?"共有中（人数・目標・残りだけ）":"未共有";
 updateControls();
}
function accept(raw){
 if(!isEditor())return;const incoming=C.normalize(raw);if(loaded&&incoming.revisionV2<room.revisionV2)return;room=incoming;loaded=true;render();if(pending===0)status(connected?"オンライン・同期済み":"オフライン");
 if(room.viewV2&&connected)void schedulePublish(room);
}
function schedulePublish(state){
 const v=state.viewV2;if(!v||!C.keyValid(v.key)||!connected||viewerMode||!isEditor())return Promise.resolve(false);
 const epoch=authEpoch,snapshot=C.summary(state,Date.now()),key=v.key;
 const cacheKey=epoch+":"+key+":"+snapshot.revision;
 if(publishing.has(cacheKey))return publishing.get(cacheKey);
 const run=async()=>{
  if(epoch!==authEpoch||!connected)return false;
  try{
   await db.ref("viewOwnerV2/"+key).set(roomId);
   if(epoch!==authEpoch)return false;
   const r=await db.ref(C.VIEW_PATH+"/"+key).transaction(old=>C.updateSummary(old,snapshot),undefined,false);
   const actual=r.snapshot.val();
   if(!C.validSummary(actual)||actual.revision<snapshot.revision)throw Error("公開側の同期を確認できませんでした。");
   publishError="";$("shareStatus").textContent=room.viewV2?.active?"共有中（人数・目標・残りだけ）":"未共有";
   return true;
  }catch(e){console.error(e);publishError="閲覧用の同期に失敗しました。権限と接続を確認し、もう一度お試しください。";$("shareStatus").textContent=publishError;return false;}
 };
 const result=viewWrite.then(run,run);viewWrite=result.catch(()=>false);publishing.set(cacheKey,result);void result.finally(()=>publishing.delete(cacheKey));return result;
}
function mutate(action){
 if(!canWrite()){toast("接続・専用URLを確認してください。");return Promise.resolve(false);}
 const a={id:id(),at:Date.now(),...action},epoch=authEpoch;pending++;status("保存中… "+pending+"件");updateControls();
 const run=async()=>{
  if(epoch!==authEpoch||!connected||!loaded){toast("接続が切れたため保存できませんでした。");return false;}
  let reason="";
  try{
   const result=await roomRef.transaction(raw=>{try{reason="";return C.apply(raw,a)}catch(e){reason=e.message;return undefined}},undefined,false);
   if(!result.committed)throw Error(reason||"保存が確定しませんでした。");
   if(epoch!==authEpoch)return false;
   accept(result.snapshot.val());
   return true;
  }catch(e){console.error(e);status(e.message||"保存に失敗しました。",true);toast(e.message||"保存に失敗しました。再試行してください。");return false;}
 };
 const result=queue.then(run,run);queue=result.catch(()=>false);
 return result.then(ok=>{pending--;updateControls();if(pending===0&&connected&&loaded&&ok)status("オンライン・同期済み");return ok;});
}
async function copyText(value){
 try{await navigator.clipboard.writeText(value);toast("コピーしました！");return true}
 catch{
  const ta=el("textarea");ta.value=value;ta.style.position="fixed";ta.style.opacity=0;document.body.append(ta);ta.select();let worked=false;
  try{worked=document.execCommand("copy")}catch{}ta.remove();
  if(worked){toast("コピーしました！");return true}const body=el("div",value,"output-box");popupOpen("コピー用の文章",body,[["閉じる",popupClose,true]]);toast("長押しして文章をコピーしてください。");return false;
 }
}
$("resetTotalBtn").onclick=()=>{if(confirm("合計人数を0人にリセットしますか？\n各項目のカウントが0になり、項目名・増減人数・目標人数・定期文章は保持されます。\nリセット前の増減は取り消せません。"))void mutate({type:"reset"})};
$("undoBtn").onclick=()=>{const h=C.undoCandidate(room);if(h)void mutate({type:"undo",targetId:h.id})};
$("setGoalBtn").onclick=()=>{
 const input=el("input");input.type="number";input.min="0";input.step="1";input.value=room.goal;
 popupOpen("目標人数を入力",input,[["決定",async()=>{const goal=Number(input.value);if(!Number.isSafeInteger(goal)||goal<0){toast("0以上の整数を入力してください。");return;}if(await mutate({type:"goal",goal}))popupClose()}],["閉じる",popupClose,true]]);
};
$("addBtn").onclick=async()=>{
 const name=$("newItemName").value.trim(),step=Number($("newItemStep").value);
 if(!name||!Number.isSafeInteger(step)||step<1){toast("項目名と1以上の整数を入力してください。");return}
 if(await mutate({type:"add",itemId:id(),name,step})){if($("newItemName").value.trim()===name)$("newItemName").value="";$("newItemStep").value="1"}
};
$("itemSettings").onclick=()=>{const open=$("counter").classList.toggle("config");$("itemSettings").textContent=open?"設定を閉じる":"⚙ 項目設定";$("itemSettings").setAttribute("aria-expanded",String(open))};
$("editTemplateBtn").onclick=()=>{const open=$("templateEdit").hidden;$("templateEdit").hidden=!open;$("editTemplateBtn").textContent=open?"編集を閉じる":"編集";$("editTemplateBtn").setAttribute("aria-expanded",String(open))};
$("mobileGoalBtn").onclick=()=>$("setGoalBtn").click();
$("mobileCopyBtn").onclick=()=>$("copyNowBtn").click();
$("mobileUndoBtn").onclick=()=>$("undoBtn").click();
$("mobileResetBtn").onclick=()=>$("resetTotalBtn").click();
for(const [button,section] of [["mobileTemplateToggle","templateCard"],["mobileHistoryToggle","historyBox"]]){
 $(button).setAttribute("aria-controls",section);
 $(button).onclick=()=>{const open=$(section).classList.toggle("mobile-open");$(button).setAttribute("aria-expanded",String(open))};
}
document.addEventListener("focusin",e=>{if(e.target.matches("input,textarea,select"))document.body.classList.add("keyboard-editing")});
document.addEventListener("focusout",()=>requestAnimationFrame(()=>{document.body.classList.toggle("keyboard-editing",!!document.activeElement?.matches("input,textarea,select"))}));
$("shareTop").onclick=()=>{$("shareSettings").open=true;$("shareSettings").scrollIntoView({block:"nearest",behavior:"smooth"})};
$("teikiText").oninput=()=>{teikiDirty=true};
$("saveTeikiBtn").onclick=async()=>{const text=$("teikiText").value.trim();if(!text){toast("定期文章を入力してください。");return;}if(await mutate({type:"teiki",text})){if($("teikiText").value.trim()===text)teikiDirty=false;toast("定期文章を保存しました。")}};
$("copyNowBtn").onclick=()=>void copyText(C.format(room.teiki,room));
$("showTeikiBtn").onclick=()=>{let text=C.format(room.teiki,room);popupOpen("現在状況",el("div",text,"output-box"),[["コピーする",()=>void copyText(text)],["閉じる",popupClose,true]])};
function viewUrl(key){return location.origin+location.pathname+"?view="+encodeURIComponent(key)}
function sharePopup(key){const url=viewUrl(key);popupOpen("閲覧用URL",el("div",url,"output-box"),[["URLをコピー",()=>void copyText(url)],["閉じる",popupClose,true]])}
$("shareBtn").onclick=async()=>{
 if(!room.viewV2?.active){if(room.viewV2&&!await schedulePublish(room)){toast("以前の共有停止を確認できません。接続を確認してください。");return;}if(!confirm("現在人数・目標人数・残り人数のみを閲覧用URLで共有します。共有した人はリアルタイムに確認できます。開始しますか？"))return;
  if(!await mutate({type:"shareStart",key:id()}))return;}
 const current=room;if(current.viewV2?.active&&await schedulePublish(current))sharePopup(current.viewV2.key);
 else toast("閲覧用URLの確認に失敗しました。再度お試しください。");
};
$("stopShareBtn").onclick=async()=>{const key=room.viewV2?.key;if(!key||!confirm("閲覧用の共有を停止しますか？"))return;
 if(await mutate({type:"shareStop",key})){if(await schedulePublish(room))toast("共有を停止しました。");else toast("停止の反映に失敗しました。再接続後に再試行してください。")}};
function stopEditor(){authEpoch++;if(roomRef&&roomHandler)roomRef.off("value",roomHandler);roomRef=roomHandler=null;loaded=false;room=C.normalize(null);teikiDirty=false;popupClose();popup.replaceChildren();$("items").replaceChildren();$("historyList").replaceChildren();$("teikiText").value="";$("templatePreview").textContent="";$("lastOperation").textContent="";$("mobileLast").textContent="";$("operatorArea").hidden=true}
function startEditor(){
 if(!isEditor())return;
 if(!C.roomValid(roomId)){status("部屋URLが正しくありません。",true);return}
 if(roomRef)return;
 $("loginPanel").hidden=true;$("operatorArea").hidden=false;
 $("sessionLabel").textContent=accessRole==="admin"?"管理専用URLで編集中":"共有URLで編集中";$("mobileRole").textContent=accessRole==="admin"?"管理用":"編集用";
 roomRef=db.ref(roomId);roomHandler=snap=>accept(snap.val());
 roomRef.on("value",roomHandler,err=>{console.error(err);loaded=false;status("データの読み取り権限がありません。編集用URLまたは管理専用URLを確認してください。",true);updateControls()});
 render();
}
function showViewer(p,active,message){
 $("viewerNumbers").hidden=!active;$("viewerMessage").textContent=message;
 if(!active)return;$("viewerTotal").textContent=formatNumber(p.total);$("viewerGoal").textContent=formatNumber(p.goal);
 $("viewerRemaining").textContent=remainingText(p);$("viewerRemaining").dataset.achieved=String(p.achieved);
}
function renderLiveViewer(){
 const v=currentViewer;if(!v)return;
 if(!v.active){showViewer({},false,"共有は終了しました。");return}
 const p={total:v.total,goal:v.goal,remaining:v.goal>0?Math.max(0,v.goal-v.total):null,achieved:v.goal>0&&v.total>=v.goal};
 showViewer(p,true,"最終更新 "+new Date(v.updatedAt).toLocaleString("ja-JP")+" ／ "+(connected?"リアルタイム":"オフライン・最終保存値"));
}
function readViewer(){
 $("viewerPanel").hidden=false;$("operatorArea").hidden=true;$("loginPanel").hidden=true;
 if(params.has("view")){
  if(!C.keyValid(viewId)){showViewer({},false,"閲覧用URLが正しくありません。");return}
  db.ref(C.VIEW_PATH+"/"+viewId).on("value",snap=>{
   const v=snap.val();if(!C.validSummary(v)){currentViewer=null;showViewer({},false,"共有データが見つかりません。");return;}
   currentViewer=v;renderLiveViewer();
  },()=>showViewer({},false,"閲覧できません。共有URLと権限を確認してください。"));
 }else{
  $("viewerTitle").textContent="以前の共有データ（閲覧のみ）";
  if(!/^[a-z0-9]{8,80}$/i.test(legacyId||"")){showViewer({},false,"共有URLが正しくありません。");return}
  // No legacy URL can copy into the current room automatically.
  db.ref("share/"+legacyId).once("value").then(snap=>{
   if(!snap.exists()){showViewer({},false,"共有データが見つかりません。");return}
   showViewer(C.progress(C.normalize(snap.val())),true,"旧形式の保存時点の人数です。リアルタイム共有は新しい閲覧用URLを発行してください。");
  }).catch(()=>showViewer({},false,"旧共有URLは利用できません。新しい閲覧用URLを発行してください。"));
 }
}
function init(){
 try{
  const app=!viewerMode&&(linkMode||managerMode)?firebase.initializeApp(firebaseConfig,managerMode?"link-manager":"link-editor"):firebase.initializeApp(firebaseConfig);db=app.database();
  db.ref(".info/connected").on("value",snap=>{connected=snap.val()===true;status(connected?"オンライン接続中":"オフライン・再接続待ち");if(!viewerMode){updateControls();if(connected&&loaded&&room.viewV2)void schedulePublish(room)}else renderLiveViewer()});
  if(viewerMode){readViewer();return}
  if(!linkMode&&!managerMode){$("loginPanel").hidden=false;status("専用URLが必要です");return}
  if(!C.roomValid(roomId)||linkMode&&managerMode||(linkMode&&!C.keyValid(editKey))||(managerMode&&!C.keyValid(managerKey))){linkError("専用URLが正しくありません。");return;}
  auth=app.auth();
  auth.onAuthStateChanged(onAuth);
 }catch(e){console.error(e);status("Firebaseの接続に失敗しました。再読み込みしてください。",true)}
}
let accessRole="",accessGeneration=0,accessRef=null,accessHandler=null,linkRef=null,linkHandler=null,linkRecord=null;
const isEditor=()=>accessRole==="admin"||accessRole==="link";
function clearAccess(){
 if(accessRef&&accessHandler)accessRef.off("value",accessHandler);
 if(linkRef&&linkHandler)linkRef.off("value",linkHandler);
 accessRef=accessHandler=linkRef=linkHandler=null;linkRecord=null;$("adminPanel").hidden=true;
}
function linkError(message){
 accessRole="";stopEditor();$("loginPanel").hidden=true;$("accessPanel").hidden=false;$("accessStatus").textContent=message;
 status(message,true);
}
function editUrl(key){return location.origin+location.pathname+"?room="+encodeURIComponent(roomId)+"#edit="+encodeURIComponent(key)}
function editPopup(key){
 const url=editUrl(key);
 popupOpen("編集専用URL（スタッフ用）",el("div",url,"output-box"),[["URLをコピー",()=>void copyText(url)],["閉じる",popupClose,true]]);
}
function renderLinkAdmin(){
 const has=C.keyValid(linkRecord?.key);$("editLinkStatus").textContent=has?"発行済み（共有先だけに送ってください）":"未発行";
 $("createEditLinkBtn").textContent=has?"編集URLを表示・コピー":"編集URLを発行";
 $("rotateEditLinkBtn").hidden=!has;$("revokeEditLinkBtn").hidden=!has;
}
function startLinkAdmin(){
 $("adminPanel").hidden=false;
 linkRef=db.ref("editKeysV2/"+roomId);linkHandler=snap=>{linkRecord=snap.val();renderLinkAdmin()};
 linkRef.on("value",linkHandler,()=>toast("編集URLの設定が読み取れません。"));
}
async function changeLink(mode){
 if(accessRole!=="admin"||!connected)return;
 const prompt=mode==="rotate"?"編集URLを再発行しますか？ 古いURLは使えなくなりますが、人数・履歴・閲覧URLは維持されます。":mode==="revoke"?"編集URLを無効にしますか？ 古いURLは使えなくなります。":"スタッフ用の編集URLを発行しますか？ URLを知っている人は誰でも編集できます。";
 if(!confirm(prompt))return;
 const next=mode==="revoke"?null:id();
 try{
  const result=await db.ref("editKeysV2/"+roomId).transaction(old=>{
   if(mode==="create"&&C.keyValid(old?.key))return;
   return {generation:(Number(old?.generation)||0)+1,...(next?{key:next}:{})};
  },undefined,false);
  linkRecord=result.snapshot.val();renderLinkAdmin();
  if(next&&C.keyValid(linkRecord?.key))editPopup(linkRecord.key);else toast("編集URLを無効にしました。");
 }catch(e){console.error(e);toast("編集URLの変更に失敗しました。")}
}
$("createEditLinkBtn").onclick=()=>{if(accessRole!=="admin")return;if(C.keyValid(linkRecord?.key))editPopup(linkRecord.key);else void changeLink("create")};
$("rotateEditLinkBtn").onclick=()=>void changeLink("rotate");
$("revokeEditLinkBtn").onclick=()=>void changeLink("revoke");
function onAuth(user){
 const generation=++accessGeneration;stopEditor();clearAccess();accessRole="";currentUser=user;
 $("loginPanel").hidden=true;$("accessPanel").hidden=false;
 const label=managerMode?"管理専用URL":"編集URL",key=managerMode?managerKey:editKey;
 $("accessStatus").textContent=label+"を確認中…";
 if(!user){auth.signInAnonymously().catch(err=>{const code=typeof err?.code==="string"?err.code:"";linkError(label+"に接続できません。再読み込みしてください。"+(code?" ("+code+")":""))});return}
 if(!user.isAnonymous){linkError(label+"を確認できません。別タブまたはプライベートブラウズで開いてください。");return}
 let check=0;
 accessRef=db.ref(managerMode?"managerKeyV3/generation":"editKeysV2/"+roomId+"/generation");
 accessHandler=async snap=>{
   if(generation!==accessGeneration)return;
   const attempt=++check;accessRole="";stopEditor();
   if(linkRef&&linkHandler)linkRef.off("value",linkHandler);linkRef=linkHandler=null;linkRecord=null;$("adminPanel").hidden=true;
   $("accessPanel").hidden=false;$("accessStatus").textContent=label+"を確認中…";
   if(!snap.exists()){linkError(label+"が無効です。新しいURLを受け取ってください。");return}
   try{
    await db.ref(managerMode?"managerSessionsV3/"+user.uid:"editSessionsV2/"+user.uid+"/"+roomId).set(key);
    if(generation!==accessGeneration||attempt!==check)return;
    accessRole=managerMode?"admin":"link";$("accessPanel").hidden=true;startEditor();if(managerMode)startLinkAdmin();
   }catch(e){if(generation===accessGeneration&&attempt===check)linkError("この"+label+"は無効です。新しいURLを受け取ってください。");}
 };
 accessRef.on("value",accessHandler,()=>linkError(label+"の確認に失敗しました。"));
}
init();
