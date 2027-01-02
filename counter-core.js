/* Counter logic. The existing room.items, goal, teiki paths remain compatible. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.CounterCore=api;})(typeof globalThis==="object"?globalThis:this,function(){
"use strict";
const LIMIT=60, VIEW_PATH="liveViewV1";
const obj=x=>x&&typeof x==="object"&&!Array.isArray(x)?x:{};
const number=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
const array=x=>Array.isArray(x)?x.filter(Boolean):Object.values(obj(x)).filter(Boolean);
const keyValid=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x);
const roomValid=x=>typeof x==="string"&&x.length>0&&x.length<=120&&!/[.#$\[\]\/\u0000-\u001f\u007f]/.test(x)&&!["share",VIEW_PATH,"editorAccessV1","editorRequestsV1","editKeysV2","editSessionsV2","viewOwnerV2","managerKeyV3","managerSessionsV3"].includes(x);
function normalize(raw){
 const r=obj(raw),source=array(r.items),items=source.map((i,n)=>({id:typeof i.id==="string"&&i.id?i.id:"legacy-"+n,name:String(i.name||"名称未設定"),step:Math.max(1,number(i.step,1)),count:number(i.count)}));
 const op=array(r.historyV2).filter(x=>typeof x.id==="string"&&["count","undo","reset","remove"].includes(x.kind)).slice(-LIMIT).map(h=>({...h}));
 const view=obj(r.viewV2);
 return {...r,items,goal:Math.max(0,number(r.goal)),teiki:typeof r.teiki==="string"?r.teiki:"",historyV2:op,revisionV2:Number.isSafeInteger(r.revisionV2)&&r.revisionV2>=0?r.revisionV2:0,viewV2:keyValid(view.key)?{key:view.key,active:view.active===true}:null};
}
function total(r){return r.items.reduce((n,i)=>n+number(i.count),0)}
function progress(r){const current=total(r),goal=Math.max(0,number(r.goal));return {total:current,goal,remaining:goal>0?Math.max(0,goal-current):null,achieved:goal>0&&current>=goal};}
function format(text,r){
 const p=progress(r),rem=p.remaining===null?"未設定":String(p.remaining);
 return String(text||"").replace(/○○○|\{現在人数\}/g,String(p.total)).replace(/△△△|\{目標人数\}/g,String(p.goal)).replace(/□□□|\{現在\/目標\}/g,p.total+"/"+p.goal).replace(/◇◇◇|\{残り人数\}/g,rem).replace(/\\n/g,"\n");
}
function undoCandidate(r){
 for(let i=r.historyV2.length-1;i>=0;i--){
  const h=r.historyV2[i];if(h.kind==="reset"||h.kind==="remove")return null;
  if(h.kind==="count"&&!h.undone){const item=r.items.find(v=>v.id===h.itemId);return item&&Number(item.count)===h.after?h:null;}
 }return null;
}
function apply(raw,a){
 const r=normalize(raw),at=Number.isFinite(a.at)?a.at:0;
 const find=()=>r.items.find(x=>x.id===a.itemId);
 const push=h=>{r.historyV2.push({id:a.id,at,...h});r.historyV2=r.historyV2.slice(-LIMIT)};
 if(r.historyV2.some(h=>h.id===a.id))return r;
 switch(a.type){
  case "count":{const i=find();if(!i)throw Error("項目が見つかりません。");
   if(![1,-1].includes(a.direction))throw Error("増減方向が不正です。");
   const before=i.count,delta=a.direction*i.step,after=before+delta;
   if(!Number.isFinite(after)||Math.abs(after)>Number.MAX_SAFE_INTEGER)throw Error("人数が範囲外です。");
   i.count=after;push({kind:"count",itemId:i.id,name:i.name,before,after,delta});break;}
  case "undo":{const h=undoCandidate(r);if(!h||h.id!==a.targetId)throw Error("他の端末で人数が変更されました。履歴を確認してから再度お試しください。");
   const i=r.items.find(x=>x.id===h.itemId);i.count=h.before;h.undone=true;
   push({kind:"undo",itemId:i.id,name:i.name,before:h.after,after:h.before,delta:-h.delta,undoOf:h.id});break;}
  case "reset":{const before=total(r);r.items.forEach(i=>i.count=0);push({kind:"reset",before,after:0,delta:-before});break;}
  case "add":{if(typeof a.name!=="string"||!a.name.trim()||!Number.isSafeInteger(a.step)||a.step<1)throw Error("項目名と増減人数を確認してください。");if(!r.items.some(i=>i.id===a.itemId))r.items.push({id:a.itemId,name:a.name.trim(),count:0,step:a.step});break;}
  case "step":{const i=find();if(!i||!Number.isSafeInteger(a.step)||a.step<1)throw Error("増減人数は1以上の整数にしてください。");i.step=a.step;break;}
  case "move":{const index=r.items.findIndex(i=>i.id===a.itemId),next=index+a.direction;if(index>=0&&next>=0&&next<r.items.length){[r.items[index],r.items[next]]=[r.items[next],r.items[index]]}break;}
  case "remove":{const i=find();if(!i)throw Error("項目が見つかりません。");r.items=r.items.filter(v=>v.id!==i.id);push({kind:"remove",name:i.name,delta:-i.count,after:total(r)});break;}
  case "goal":if(!Number.isSafeInteger(a.goal)||a.goal<0)throw Error("目標人数は0以上の整数にしてください。");r.goal=a.goal;break;
  case "teiki":if(typeof a.text!=="string"||!a.text.trim())throw Error("定期文章を入力してください。");r.teiki=a.text;break;
  case "shareStart":if(!keyValid(a.key))throw Error("共有URLの作成に失敗しました。");if(!r.viewV2?.active)r.viewV2={key:a.key,active:true};break;
  case "shareStop":if(!r.viewV2?.active||r.viewV2.key!==a.key)throw Error("共有状態が変わりました。");r.viewV2={key:a.key,active:false};break;
  default:throw Error("未対応の操作です。");
 }
 if(r.revisionV2>=Number.MAX_SAFE_INTEGER)throw Error("更新番号が範囲外です。");
 r.revisionV2++;return r;
}
function summary(r,at){const p=progress(r);return {schema:1,revision:r.revisionV2,active:r.viewV2?.active===true,total:r.viewV2?.active?p.total:0,goal:r.viewV2?.active?p.goal:0,updatedAt:at};}
function validSummary(x){return x&&x.schema===1&&typeof x.active==="boolean"&&Number.isSafeInteger(x.revision)&&x.revision>=0&&typeof x.total==="number"&&Number.isFinite(x.total)&&typeof x.goal==="number"&&Number.isFinite(x.goal)&&x.goal>=0&&typeof x.updatedAt==="number"&&Number.isFinite(x.updatedAt)&&Object.keys(x).every(k=>["schema","revision","active","total","goal","updatedAt"].includes(k));}
function updateSummary(old,next){return validSummary(old)&&old.revision>=next.revision?undefined:next;}
return {VIEW_PATH,keyValid,roomValid,normalize,total,progress,format,undoCandidate,apply,summary,validSummary,updateSummary};
});
