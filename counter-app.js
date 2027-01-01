"use strict";
const C=CounterCore,$=id=>document.getElementById(id);
const firebaseConfig={
  apiKey:"AIzaSyCYr6Z1zM9fz9k0QFROcLghAaBWPlxFXJs",authDomain:"nyuusitu.firebaseapp.com",projectId:"nyuusitu",
  storageBucket:"nyuusitu.firebasestorage.app",messagingSenderId:"52996193895",appId:"1:52996193895:web:637df16d38513bd77b9ec2",
  measurementId:"G-JGLQ6MGVMD",databaseURL:"https://nyuusitu-default-rtdb.firebaseio.com/"
};
// Validation default: authenticated editor. Database authorization is enforced
// separately by the reviewed DB rules, never by hiding UI controls alone.

const params=new URLSearchParams(location.search),roomId=params.get("room")||"default",viewId=params.get("view"),legacyId=params.get("share");
const viewerMode=params.has("view")||params.has("share");
let db=null,auth=null,currentUser=null,connected=false,loaded=false,room=C.normalize(null),queue=Promise.resolve(),pending=0;
let roomRef=null,roomHandler=null,teikiDirty=false,noticeTimer=0,viewWrite=Promise.resolve(),publishError="",authEpoch=0,currentViewer=null;
const publishing=new Map();
const popup=$("popup"),overlay=$("popupOverlay");
function status(text,error=false){$("status").textContent=text;$("status").style.color=error?"#bd292f":"var(--muted)"}
function toast(text){$("notice").textContent=text;$("notice").hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$("notice").hidden=true,3500)}
function el(tag,value,cls){let x=document.createElement(tag);if(cls)x.className=cls;if(value!==undefined)x.textContent=value;return x}
function id(){const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")}
function popupOpen(title,body,actions){popup.replaceChildren(el("h2",title),body);for(const [label,fn,secondary] of actions){const b=el("button",label,secondary?"secondary":"");b.type="button";b.onclick=fn;popup.append(b)}overlay.style.display="flex"}
function popupClose(){overlay.style.display="none"}
overlay.onclick=e=>{if(e.target===overlay)popupClose()};
window.addEventListener("keydown",e=>{if(e.key==="Escape")popupClose()});
function canWrite(){return !viewerMode&&connected&&loaded&&isEditor()}
function remainingText(p){return p.remaining===null?"目標未設定":p.achieved?"目標達成！ 残り0人":"あと "+p.remaining+" 人"}
function setProgress(p){$("total").textContent=p.total;$("goal").textContent=p.goal;$("remaining").textContent=remainingText(p);$("remaining").dataset.achieved=String(p.achieved)}
function updateControls(){
 const ok=canWrite();
 for(const k of ["resetTotalBtn","setGoalBtn","addBtn","saveTeikiBtn","shareBtn","stopShareBtn"])$(k).disabled=!ok||pending>0;
 $("undoBtn").disabled=!ok||pending>0||!C.undoCandidate(room);
 $("copyNowBtn").disabled=!loaded||!connected||pending>0||!room.teiki;$("showTeikiBtn").disabled=!loaded||!connected||pending>0||!room.teiki;
 $("items").querySelectorAll("button,input").forEach(b=>{b.disabled=!ok||b.dataset.boundary==="true"});
}
function renderHistory(){
 $("historyTitle").textContent="操作履歴（"+room.historyV2.length+"件）";
 const rows=room.historyV2.slice().reverse().map(h=>{
  const row=el("li");row.dataset.undone=String(!!h.undone);
  const label=h.kind==="count"?h.name+(h.undone?"（取消済み）":""):h.kind==="undo"?h.name+" の取り消し":h.kind==="remove"?h.name+" を削除":"合計をリセット";
  const time=el("time",h.at?new Date(h.at).toLocaleTimeString("ja-JP",{hour:"2-digit",minute:"2-digit",second:"2-digit"}):"—");
  row.append(time,el("span",label),el("strong",(h.delta>0?"+":"")+(h.delta??0)+"人","delta"));return row;
 });$("historyList").replaceChildren(...rows);
 if(!rows.length)$("historyList").append(el("li","まだ操作履歴はありません。"));
}
function render(){
 setProgress(C.progress(room));
 const container=$("items");
 // Keep the original two large -/+ buttons. No per-item count column.
 container.replaceChildren();
 room.items.forEach((item,index)=>{
  const row=el("div","","item");row.dataset.itemId=item.id;
  const minus=el("button","−","icon-btn minus"),plus=el("button","＋","icon-btn plus");
  minus.type=plus.type="button";minus.setAttribute("aria-label",item.name+" を"+item.step+"人減らす");plus.setAttribute("aria-label",item.name+" を"+item.step+"人増やす");
  minus.onclick=()=>void mutate({type:"count",itemId:item.id,direction:-1});plus.onclick=()=>void mutate({type:"count",itemId:item.id,direction:1});
  const stepWrap=el("div","","item-step-input"),step=el("input");step.type="number";step.min="1";step.step="1";step.value=item.step;step.dataset.itemId=item.id;step.setAttribute("aria-label",item.name+" の増減人数");
  step.onchange=()=>{const value=Number(step.value);if(!Number.isSafeInteger(value)||value<1){step.value=item.step;toast("増減人数は1以上の整数にしてください。");return;}void mutate({type:"step",itemId:item.id,step:value})};
  stepWrap.append(step);
  const remove=el("button","削除","delete");remove.type="button";remove.onclick=()=>{if(confirm("「"+item.name+"」を削除しますか？\nこの項目の人数も合計から除外されます。"))void mutate({type:"remove",itemId:item.id})};
  const order=el("div","","order-buttons"),up=el("button","↑","order-btn up"),down=el("button","↓","order-btn down");up.type=down.type="button";up.setAttribute("aria-label",item.name+" を上へ");down.setAttribute("aria-label",item.name+" を下へ");up.dataset.boundary=String(index===0);down.dataset.boundary=String(index===room.items.length-1);up.onclick=()=>void mutate({type:"move",itemId:item.id,direction:-1});down.onclick=()=>void mutate({type:"move",itemId:item.id,direction:1});order.append(up,down);
  row.append(minus,el("div",item.name,"item-name"),stepWrap,plus,remove,order);container.append(row);
 });
 renderHistory();
 if(!teikiDirty)$("teikiText").value=room.teiki;
 const active=!!room.viewV2?.active;
 $("shareBtn").textContent=active?"閲覧用URLを表示・コピー":"閲覧用URLを作成";
 $("stopShareBtn").hidden=!active;
 $("shareStatus").textContent=publishError?publishError:active?"共有中（人数・目標・残りだけ）":"未共有";
 updateControls();
}
function accept(raw){
 const incoming=C.normalize(raw);if(loaded&&incoming.revisionV2<room.revisionV2)return;room=incoming;loaded=true;render();if(pending===0)status(connected?"オンライン・同期済み":"オフライン");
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
 if(!canWrite()){toast("接続・ログインを確認してください。");return Promise.resolve(false);}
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
function stopEditor(){authEpoch++;if(roomRef&&roomHandler)roomRef.off("value",roomHandler);roomRef=roomHandler=null;loaded=false;room=C.normalize(null);teikiDirty=false;$("operatorArea").hidden=true}
function startEditor(){
 if(!isEditor())return;
 if(!C.roomValid(roomId)){status("部屋URLが正しくありません。",true);return}
 if(roomRef)return;
 $("loginPanel").hidden=true;$("operatorArea").hidden=false;
 $("signOutBtn").hidden=!currentUser;$("sessionLabel").textContent=(accessRole==="admin"?"管理者：":"編集者：")+(accessRecord?.name||"");
 roomRef=db.ref(roomId);roomHandler=snap=>accept(snap.val());
 roomRef.on("value",roomHandler,err=>{console.error(err);loaded=false;status("データの読み取り権限がありません。管理者アカウントを確認してください。",true);updateControls()});
 render();
}
function showViewer(p,active,message){
 $("viewerNumbers").hidden=!active;$("viewerMessage").textContent=message;
 if(!active)return;$("viewerTotal").textContent=p.total;$("viewerGoal").textContent=p.goal;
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
  firebase.initializeApp(firebaseConfig);db=firebase.database();
  db.ref(".info/connected").on("value",snap=>{connected=snap.val()===true;status(connected?"オンライン接続中":"オフライン・再接続待ち");if(!viewerMode){updateControls();if(connected&&loaded&&room.viewV2)void schedulePublish(room)}else renderLiveViewer()});
  if(viewerMode){readViewer();return}
  auth=firebase.auth();
  auth.onAuthStateChanged(onAuth);
 }catch(e){console.error(e);status("Firebaseの接続に失敗しました。再読み込みしてください。",true)}
}
$("loginForm").onsubmit=async e=>{e.preventDefault();if(!auth)return;$("loginBtn").disabled=true;try{await auth.signInWithEmailAndPassword($("mail").value.trim(),$("password").value)}catch(err){toast("ログインできません。メールアドレスとパスワードを確認してください。")}finally{$("password").value="";$("loginBtn").disabled=false}};
$("signOutBtn").onclick=async()=>{if(pending>0){toast("保存の完了を待ってください。");return}try{await auth.signOut()}catch{toast("ログアウトに失敗しました。")}};
let accessRole="",accessRecord=null,accessGeneration=0,accessRef=null,accessHandler=null,mineRef=null,mineHandler=null;
let reqRef=null,reqHandler=null,edRef=null,edHandler=null,requests={},editors={};
const isEditor=()=>accessRole==="admin"||accessRole==="editor";
function clearMine(){if(mineRef&&mineHandler)mineRef.off("value",mineHandler);mineRef=mineHandler=null}
function clearAdmin(){if(reqRef&&reqHandler)reqRef.off("value",reqHandler);if(edRef&&edHandler)edRef.off("value",edHandler);reqRef=reqHandler=edRef=edHandler=null;requests={};editors={};$("adminPanel").hidden=true}
function clearAccess(){if(accessRef&&accessHandler)accessRef.off("value",accessHandler);accessRef=accessHandler=null;clearMine();clearAdmin()}
function showWaiting(){
 $("loginPanel").hidden=true;$("operatorArea").hidden=true;$("accessPanel").hidden=false;
 $("accessEmail").textContent=currentUser?.email||"";
 const verified=!!currentUser?.emailVerified;
 $("verifyActions").hidden=verified;$("accessRequestForm").hidden=!verified;
 $("accessStatus").textContent=verified?"編集権限の承認待ちです。名前を入力して申請してください。":"まずメール認証を行ってください。";
 if(verified&&!mineRef){
   mineRef=db.ref("editorRequestsV1/"+currentUser.uid);
   mineHandler=snap=>{const value=snap.val();if(!isEditor()&&currentUser){$("accessRequestForm").hidden=!!value;$("accessStatus").textContent=value?"「"+value.name+"」として承認を申請済みです。管理者の承認をお待ちください。":"編集権限がないため、名前を入力して申請してください。"}};
   mineRef.on("value",mineHandler,()=>{$("accessStatus").textContent="申請状況を読み取れません。接続・権限を確認してください。"});
 }
}
function makePerson(name,email,actions){
 const card=el("div","","access-person");card.append(el("strong",name||"名称未設定"),el("small",email||""));
 if(actions.length){const row=el("div","","person-actions");for(const [label,fn,cls] of actions){let b=el("button",label,cls||"");b.type="button";b.onclick=async()=>{b.disabled=true;try{await fn()}finally{b.disabled=false}};row.append(b)}card.append(row)}return card;
}
function renderAdmin(){
 if(accessRole!=="admin")return;
 const r=$("requestList"),e=$("editorList");r.replaceChildren();e.replaceChildren();
 for(const [uid,x] of Object.entries(requests)){
  if(!x||typeof x.name!=="string"||typeof x.email!=="string")continue;
  r.append(makePerson(x.name,x.email,[
    ["承認",async()=>{if(!confirm(x.name+"（"+x.email+"）に編集権限を付与しますか？"))return;
      try{await db.ref().update({["editorAccessV1/"+uid]:{role:"editor",name:x.name,email:x.email},["editorRequestsV1/"+uid]:null});toast("編集権限を付与しました。")}
      catch(err){toast("承認できませんでした。申請内容・権限を確認してください。")}}],
    ["却下",async()=>{if(!confirm(x.name+" の申請を却下しますか？"))return;try{await db.ref("editorRequestsV1/"+uid).remove();toast("申請を却下しました。")}catch{toast("却下できませんでした。")}},"reject"]
  ]));
 }
 if(!r.children.length)r.append(el("p","承認待ちの申請はありません。","hint"));
 for(const [uid,x] of Object.entries(editors)){
  if(!["editor","admin"].includes(x?.role))continue;
  const actions=x.role==="editor"?[["権限を解除",async()=>{if(!confirm(x.name+" の編集権限を解除しますか？"))return;try{await db.ref("editorAccessV1/"+uid).remove();toast("編集権限を解除しました。")}catch{toast("解除できませんでした。")}},"reject"]]:[];
  e.append(makePerson(x.name+(x.role==="admin"?"（管理者）":""),x.email,actions));
 }
 if(!e.children.length)e.append(el("p","承認済み編集者はありません。","hint"));
}
function startAdmin(){
 if(accessRole!=="admin"||reqRef)return;
 $("adminPanel").hidden=false;reqRef=db.ref("editorRequestsV1");edRef=db.ref("editorAccessV1");
 reqHandler=snap=>{requests=snap.val()||{};renderAdmin()};edHandler=snap=>{editors=snap.val()||{};renderAdmin()};
 reqRef.on("value",reqHandler,()=>toast("申請一覧を読み取れません。"));edRef.on("value",edHandler,()=>toast("編集者一覧を読み取れません。"));
}
function onAuth(user){
 const generation=++accessGeneration;stopEditor();clearAccess();accessRecord=null;accessRole="";currentUser=user;
 $("accessPanel").hidden=true;
 if(!user){$("loginPanel").hidden=false;status("ログイン待ち");return}
 $("loginPanel").hidden=true;$("accessPanel").hidden=false;$("accessEmail").textContent=user.email||"";$("accessStatus").textContent="編集権限を確認中…";
 accessRef=db.ref("editorAccessV1/"+user.uid);
 accessHandler=snap=>{
   if(generation!==accessGeneration)return;
   const record=snap.val(),role=["admin","editor"].includes(record?.role)?record.role:"";
   if(role){
     const changed=role!==accessRole;accessRecord=record;accessRole=role;clearMine();$("accessPanel").hidden=true;
     if(changed)clearAdmin();startEditor();$("sessionLabel").textContent=(role==="admin"?"管理者：":"編集者：")+(record.name||"");
     if(role==="admin")startAdmin();
   }else{
     accessRecord=null;accessRole="";if(roomRef)stopEditor();clearAdmin();showWaiting();status("編集権限の承認待ち");
   }
 };
 accessRef.on("value",accessHandler,()=>{if(generation!==accessGeneration)return;accessRecord=null;accessRole="";stopEditor();clearAdmin();$("accessPanel").hidden=false;$("accessStatus").textContent="権限の確認に失敗しました。再ログインしてください。";$("verifyActions").hidden=true;$("accessRequestForm").hidden=true;status("権限を確認できません。",true)});
}
$("registerBtn").onclick=async()=>{
 if(!auth||!$("loginForm").reportValidity())return;
 const email=$("mail").value.trim(),password=$("password").value;
 if(password.length<6){toast("パスワードは6文字以上にしてください。");return}
 if(!confirm("このメールアドレスで個別アカウントを登録します。編集にはメール認証と管理者の承認が必要です。登録しますか？"))return;
 $("registerBtn").disabled=true;try{await auth.createUserWithEmailAndPassword(email,password);toast("登録しました。メール認証へ進んでください。")}
 catch(err){toast("登録できませんでした。既に登録済みの場合はログインしてください。")}finally{$("password").value="";$("registerBtn").disabled=false}
};
$("resetPasswordBtn").onclick=async()=>{const email=$("mail").value.trim();if(!$("mail").checkValidity()||!email){$("mail").reportValidity();return}if(!confirm("入力したメールアドレスにパスワード再設定案内を送りますか？"))return;try{await auth.sendPasswordResetEmail(email);toast("再設定案内をリクエストしました。メールを確認してください。")}catch{toast("再設定メールを送れませんでした。")}};
$("sendVerificationBtn").onclick=async()=>{if(!currentUser||currentUser.emailVerified)return;try{await currentUser.sendEmailVerification();toast("メール認証リンクを送信しました。")}catch{toast("送信できませんでした。しばらく待って再度お試しください。")}};
$("verifyRefreshBtn").onclick=async()=>{if(!currentUser)return;try{await currentUser.reload();await currentUser.getIdToken(true);if(!currentUser.emailVerified){toast("メール内の認証リンクを確認してください。");return}if(!isEditor())showWaiting();toast("メール認証を確認しました。")}catch{toast("認証状態を確認できませんでした。")}};
$("accessRequestForm").onsubmit=async e=>{e.preventDefault();if(!currentUser?.emailVerified||isEditor()||!connected)return;
 const name=$("requestName").value.trim();if(!name||name.length>80){toast("名前を入力してください。");return}
 try{await db.ref("editorRequestsV1/"+currentUser.uid).set({name,email:currentUser.email,requestedAt:Date.now()});toast("申請しました。管理者の承認をお待ちください。")}catch{toast("申請できませんでした。接続・メール認証を確認してください。")}
};
$("switchAccountBtn").onclick=()=>void auth?.signOut();

init();
