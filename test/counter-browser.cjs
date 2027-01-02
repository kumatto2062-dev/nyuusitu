const fs=require('node:fs'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root={managerKeyV3:{key:"e".repeat(32),generation:1},default:{items:[{id:"a",name:"初見さん",step:2,count:4},{id:"b",name:"リスナー",step:1,count:1}],goal:10,teiki:"○○○ / △△△、あと◇◇◇人",otherData:"keep"},editorAccessV1:{admin:{role:"admin",name:"管理者",email:"admin@example.test"},editor:{role:"editor",name:"スタッフ",email:"editor@example.test"}},editorRequestsV1:{},share:{oldshare1234:{items:[{id:"old",name:"旧データ",step:1,count:99}],goal:100,teiki:"旧"}}};
const writes=[];let anonN=0;let reads=[];
const get=path=>path.split("/").reduce((r,k)=>r?.[k],root)??null;
function set(path,v){const keys=path.split("/"),last=keys.pop();let p=keys.reduce((r,k)=>r[k]??={},root);if(v===null)delete p[last];else p[last]=v;}
const html=fs.readFileSync("index.html","utf8").replace(/<script src="https:\/\/www.gstatic.com\/firebasejs\/[^"]+"><\/script>/g,"").replace('<script src="counter-core.js?v=021"></script>','<script src="fixture.js"></script><script src="counter-core.js?v=021"></script>');
const fixture=`
(()=>{
const snap=v=>({val:()=>v,exists:()=>v!==null});
let user=null,authCb=null;const auth={async signInAnonymously(){user={uid:"anon-"+crypto.randomUUID(),isAnonymous:true};authCb(user)},onAuthStateChanged(cb){authCb=cb;cb(user)},async signInWithEmailAndPassword(email,password){user={uid:email.split("@")[0],email,emailVerified:true,async reload(){},async getIdToken(){return "fixture"},async sendEmailVerification(){}};authCb(user)},async signOut(){user=null;authCb(null)}};
const observers=new Map();
async function get(path){if(path===".info/connected")return true;return (await (await fetch("/fixture-db?p="+encodeURIComponent(path)+"&uid="+(user?.uid||"guest"))).json()).value;}
const db={ref(path=""){return {on(event,cb,err){let old;const tick=async()=>{try{const value=await get(path),s=JSON.stringify(value);if(s!==old){old=s;cb(snap(value))}}catch(e){err?.(e)}};const timer=setInterval(tick,100);observers.set(cb,timer);tick()},
 off(event,cb){clearInterval(observers.get(cb));observers.delete(cb)},
 async once(){return snap(await get(path))},
 async set(value){const ret=await fetch("/fixture-db?p="+encodeURIComponent(path),{method:"POST",body:JSON.stringify({kind:"set",value,authenticated:!!user,uid:user?.uid})});if(!ret.ok)throw Error("permission_denied")},
 async remove(){return this.set(null)},
 async update(values){const ret=await fetch("/fixture-db?p="+encodeURIComponent(path),{method:"POST",body:JSON.stringify({kind:"update",values,authenticated:!!user,uid:user?.uid})});if(!ret.ok)throw Error("permission_denied")},
 async transaction(fn){for(let i=0;i<80;i++){const before=await get(path),after=fn(before);if(after===undefined)return {committed:false,snapshot:snap(before)};
 const res=await fetch("/fixture-db?p="+encodeURIComponent(path),{method:"POST",body:JSON.stringify({before,after,authenticated:!!user})});
 if(res.status===409)continue;if(!res.ok)throw Error("permission_denied");return {committed:true,snapshot:snap(after)};}throw Error("too many conflicts")}
}}};
window.firebase={initializeApp(){return {database:()=>db,auth:()=>auth}},database:()=>db,auth:()=>auth};
Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copiedText=value}}});
})();
`;
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,"http://localhost");if(u.pathname==="/fixture-db"){
 let path=u.searchParams.get("p");res.setHeader("content-type","application/json");
 if(req.method==="POST"){let raw="";for await(const chunk of req)raw+=chunk;const {before,after,authenticated,kind,value,values}=JSON.parse(raw);if(!authenticated){res.statusCode=403;res.end("{}");return}
 if(kind==="set"){if(path.startsWith("managerSessionsV3/")&&value!==get("managerKeyV3/key")){res.statusCode=403;res.end("{}");return}if(path.startsWith("editSessionsV2/")&&value!==get("editKeysV2/default/key")){res.statusCode=403;res.end("{}");return}set(path,value);writes.push(path);res.end("{}");return}if(kind==="update"){for(const [k,v] of Object.entries(values))set(k,v);writes.push("update");res.end("{}");return}
 if(JSON.stringify(get(path))!==JSON.stringify(before)){res.statusCode=409;res.end("{}");return}set(path,after);writes.push(path);res.end("{}");return;}
 reads.push({path,uid:u.searchParams.get("uid")});res.end(JSON.stringify({value:get(path)}));return;}
 if(u.pathname==="/"){res.setHeader("content-type","text/html");res.end(html);return}
 if(u.pathname==="/fixture.js"){res.setHeader("content-type","text/javascript");res.end(fixture);return}
 if(["/counter-app.js","/counter-core.js"].includes(u.pathname)){res.setHeader("content-type","text/javascript");res.end(fs.readFileSync("."+u.pathname));return}
 res.statusCode=404;res.end();
});
(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));const url="http://127.0.0.1:"+server.address().port,c=(await import(process.env.CHROMIUM_PACKAGE||'@sparticuz/chromium')).default;const br=await chromium.launch({executablePath:await c.executablePath(),headless:true,args:c.args});
const errors=[];try{
 async function mkPage(){let context=await br.newContext({viewport:{width:1024,height:844}}),p=await context.newPage();p.on("pageerror",e=>{errors.push(e.message);console.log("PAGEERROR",e.message)});p.on("dialog",d=>d.accept());await p.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());return p;}
 async function login(p){await p.goto(url+"#manage="+"e".repeat(32));await p.locator(".plus").first().waitFor();await p.waitForFunction(()=>document.querySelector("#total").textContent==="5");}
 const plain=await mkPage();await plain.goto(url);await plain.locator("#loginPanel").waitFor({state:"visible"});assert.equal(await plain.locator('input[type=password]').count(),0);assert(!(await plain.locator("#operatorArea").isVisible()));
 const p=await mkPage();await login(p);assert.equal(await p.locator("#remaining").innerText(),"5");assert(!(await p.locator("#shareSettings").evaluate(x=>x.open)));assert(!(await p.locator(".item-config").first().isVisible()));assert(!(await p.locator("#templateEdit").isVisible()));
 if(process.env.PREVIEW_DIR)await p.screenshot({path:process.env.PREVIEW_DIR+"/operator.png",fullPage:true});
 await p.locator("#shareTop").click();await p.locator("#createEditLinkBtn").click();await p.locator("#popup .output-box").waitFor();const editorLink=await p.locator("#popup .output-box").innerText();assert.match(editorLink,/#edit=[0-9a-f]{32}$/);await p.locator("#popup").getByRole("button",{name:"閉じる",exact:true}).click();
 const q=await mkPage(),q2=await mkPage();await q.goto(editorLink);await q2.goto(editorLink);await q.locator(".plus").first().waitFor();await q2.locator(".plus").first().waitFor();await q.locator("#shareTop").click();assert(!(await q.locator("#adminPanel").isVisible()));assert(!(await q.locator("#loginPanel").isVisible()));
 // Rapid taps and concurrent editor updates use room transactions; no lost increments.
 await Promise.all([p.evaluate(()=>{let b=document.querySelector(".plus");b.click();b.click();b.click()}),q.locator(".plus").last().click(),q2.locator(".plus").last().click()]);
 await p.waitForFunction(()=>document.querySelector("#total").textContent==="13");await q.waitForFunction(()=>document.querySelector("#total").textContent==="13");
 assert.equal(root.default.historyV2.length,5);
 // Undo the exact last transaction once, on both screens.
 const last=root.default.historyV2.at(-1),target=13-last.delta;
 await p.locator("#undoBtn").click();await p.waitForFunction(n=>document.querySelector("#total").textContent===String(n),target);await q.waitForFunction(n=>document.querySelector("#total").textContent===String(n),target);
 assert.equal(root.default.historyV2.at(-1).kind,"undo");
 await p.locator("#editTemplateBtn").click();await p.locator("#teikiText").fill("現○○○人・残◇◇◇人・□□□");await p.locator("#saveTeikiBtn").click();await p.waitForFunction(()=>document.querySelector("#notice").textContent.includes("保存しました"));
 await p.locator("#showTeikiBtn").click();assert.match(await p.locator("#popup .output-box").innerText(),new RegExp("現"+target+"人"));await p.locator("#popup").getByRole("button",{name:"閉じる",exact:true}).click();
 await p.locator("#copyNowBtn").click();await p.waitForFunction(()=>document.querySelector("#notice").textContent.includes("コピー"));
 await p.locator("#shareBtn").click();await p.locator("#popup .output-box").waitFor();let link=await p.locator("#popup .output-box").innerText();assert.match(link,/\?view=[0-9a-f]{32}$/);await p.locator("#popup").getByRole("button",{name:"閉じる",exact:true}).click();
 const v=await mkPage();let w=writes.length;await v.goto(link);await v.locator("#viewerNumbers").waitFor({state:"visible"});assert.equal(await v.locator("#viewerTotal").innerText(),String(target));assert(!(await v.locator("#operatorArea").isVisible()));assert(!(await v.locator("#loginPanel").isVisible()));assert.equal(writes.length,w);
 const key=new URL(link).searchParams.get("view");assert.deepEqual(Object.keys(root.liveViewV1[key]).sort(),["active","goal","revision","schema","total","updatedAt"]);assert(!JSON.stringify(root.liveViewV1[key]).includes("初見"));
 if(process.env.PREVIEW_DIR)await v.screenshot({path:process.env.PREVIEW_DIR+"/viewer.png"});
 await q.locator(".plus").last().click();await v.waitForFunction(n=>document.querySelector("#viewerTotal").textContent===String(n),target+1);
 
 const old=await mkPage(),before=JSON.stringify(root.default),writeBefore=writes.length;await old.goto(url+"?share=oldshare1234");await old.waitForFunction(()=>document.querySelector("#viewerTotal").textContent==="99");assert.equal(JSON.stringify(root.default),before);assert.equal(writes.length,writeBefore);
 await p.locator("#resetTotalBtn").click();await q.waitForFunction(()=>document.querySelector("#total").textContent==="0");assert.equal(root.default.goal,10);assert.equal(root.default.items.length,2);assert.equal(root.default.otherData,"keep");assert(await p.locator("#undoBtn").isDisabled());
 // A registered, verified but unapproved account cannot open the room.
 const n=await mkPage();await n.goto(url+"?room=default#edit="+"f".repeat(32));
 await n.locator("#accessStatus").filter({hasText:"無効です"}).waitFor();assert(!(await n.locator("#operatorArea").isVisible()));
 const beforeRotate=JSON.stringify(root.default),oldKey=root.editKeysV2.default.key;
 await p.locator("#rotateEditLinkBtn").click();await p.locator("#popup .output-box").waitFor();
 const newLink=await p.locator("#popup .output-box").innerText();assert.notEqual(newLink,editorLink);assert.notEqual(root.editKeysV2.default.key,oldKey);
 await q.locator("#accessStatus").filter({hasText:"無効です"}).waitFor();await q2.locator("#accessStatus").filter({hasText:"無効です"}).waitFor();assert(!(await q.locator("#operatorArea").isVisible()));
 assert.equal(JSON.stringify(root.default),beforeRotate);
 await p.locator("#popup").getByRole("button",{name:"閉じる",exact:true}).click();
 const fresh=await mkPage();await fresh.goto(newLink);await fresh.locator(".plus").first().waitFor();await fresh.locator(".plus").first().click();await p.waitForFunction(()=>document.querySelector("#total").textContent==="2");await v.waitForFunction(()=>document.querySelector("#viewerTotal").textContent==="2");assert.equal(root.default.viewV2.key,key);
 await p.locator("#revokeEditLinkBtn").click();await fresh.locator("#accessStatus").filter({hasText:"無効です"}).waitFor();await p.locator("#stopShareBtn").click();await v.waitForFunction(()=>document.querySelector("#viewerMessage").textContent.includes("共有は終了"));
 // Item controls only on demand: add, step, order, delete, and closing configuration.
 await p.locator("#itemSettings").click();assert(await p.locator("#addForm").isVisible());await p.locator("#newItemName").fill("検証項目");await p.locator("#newItemStep").fill("3");await p.locator("#addBtn").click();await p.locator(".item-name").filter({hasText:"検証項目"}).waitFor();
 let x=p.locator(".item").filter({hasText:"検証項目"});await p.waitForFunction(()=>!document.querySelector("#addBtn").disabled);await x.locator("input").fill("4");await x.locator("input").press("Tab");await x.locator(".plus").filter({hasText:"＋4"}).waitFor();await x.locator(".up").click();await p.waitForFunction(()=>document.querySelectorAll(".item-name")[1].textContent.includes("検証項目"));await x.locator(".delete").click();await x.waitFor({state:"detached"});await p.locator("#itemSettings").click();assert(!(await p.locator("#addForm").isVisible()));
 // Production-like large numbers with sample-only state, retaining all controls.
 root.default={...root.default,revisionV2:root.default.revisionV2+1,goal:2000000,items:[{id:"a",name:"通常入室",step:1,count:500000},{id:"b",name:"初見さん",step:1,count:250000},{id:"c",name:"再入室",step:1,count:240000},{id:"d",name:"まとめて加算",step:5,count:10000}],teiki:"【入室耐久】現在○○○人／目標△△△人！\n目標まであと◇◇◇人、応援よろしくお願いします！"};
 await p.waitForFunction(()=>document.querySelector("#total").textContent==="1,000,000");assert.equal(await p.locator("#remaining").innerText(),"1,000,000");assert.equal(await p.locator("#goal").innerText(),"2,000,000");
 await p.locator("#shareSettings summary").click();if(await p.locator("#templateEdit").isVisible())await p.locator("#editTemplateBtn").click();
 for(const width of [320,390,768,840,841,1024,1280,1440]){await p.setViewportSize({width,height:720});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"overflow "+width);assert(await p.evaluate(()=>[...document.querySelectorAll(".value-line")].every(x=>{const r=x.getBoundingClientRect();return [...x.children].every(e=>e.hidden||e.getBoundingClientRect().right<=r.right+1)})),"number overflow "+width)}
 // Narrow widths use a sticky two-metric summary and fixed mobile actions. Wide screens retain the PC UI.
 await p.setViewportSize({width:1440,height:900});assert(!(await p.locator("#mobileDock").isVisible()));assert(await p.locator("#copyNowBtn").isVisible());assert(await p.locator("#historyList").isVisible());
 await p.setViewportSize({width:390,height:844});await p.evaluate(()=>window.scrollTo(0,0));assert(await p.locator("#mobileDock").isVisible());assert(!(await p.locator("#copyNowBtn").isVisible()));assert(!(await p.locator("#historyList").isVisible()));assert(!(await p.locator("#templatePreview").isVisible()));
 root.default={...root.default,revisionV2:root.default.revisionV2+1,goal:2000000,items:[{id:"a",name:"通常入室",step:1,count:1000000},{id:"b",name:"まとめて加算",step:1000,count:0},{id:"c",name:"大量加算",step:10000,count:0},{id:"d",name:"特別加算",step:1000000,count:0}]};
 await p.locator(".plus").last().filter({hasText:"＋1,000,000"}).waitFor();
 for(const width of [320,375,390,430,600]){await p.setViewportSize({width,height:844});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"narrow overflow "+width);assert(await p.evaluate(()=>[...document.querySelectorAll(".icon-btn")].every(x=>x.scrollWidth<=x.clientWidth+1)),"button overflow "+width)}
 await p.setViewportSize({width:390,height:844});await p.locator(".plus").last().click();await p.waitForFunction(()=>document.querySelector("#total").textContent==="2,000,000");await p.locator("#mobileUndoBtn").click();await p.waitForFunction(()=>document.querySelector("#total").textContent==="1,000,000");
 await p.locator("#mobileCopyBtn").click();await p.waitForFunction(()=>document.querySelector("#notice").textContent.includes("コピー"));
 await p.locator("#mobileHistoryToggle").click();assert(await p.locator("#historyList").isVisible());await p.locator("#mobileTemplateToggle").click();assert(await p.locator("#templatePreview").isVisible());
 await p.locator("#editTemplateBtn").click();assert(await p.locator("#teikiText").isVisible());await p.locator("#teikiText").focus();assert(!(await p.locator("#mobileDock").isVisible()));await p.locator("#editTemplateBtn").click();await p.locator("#mobileTemplateToggle").click();await p.locator("#mobileHistoryToggle").click();assert(await p.locator("#mobileDock").isVisible());
 await p.locator("#mobileGoalBtn").click();assert(await p.locator("#popup").isVisible());await p.locator("#popup").getByRole("button",{name:"閉じる",exact:true}).click();
 // Verify header, summary, and bottom stay fixed when viewing detailed settings.
 await p.locator("#shareSettings summary").click();await p.locator("#mobileResetBtn").scrollIntoViewIfNeeded();assert(await p.locator("#mobileResetBtn").isVisible());assert(await p.evaluate(()=>{const a=document.querySelector("#totalBox").getBoundingClientRect(),t=document.querySelector(".top").getBoundingClientRect(),d=document.querySelector("#mobileDock").getBoundingClientRect();return Math.abs(t.top)<2&&Math.abs(a.top-t.bottom)<3&&Math.abs(d.bottom-innerHeight)<2}));await p.locator("#shareSettings summary").click();
 await p.evaluate(()=>window.scrollTo(0,0));await p.locator("#notice").waitFor({state:"hidden"});
 if(process.env.PREVIEW_DIR){
 await p.evaluate(()=>{document.querySelector("#mobileRole").textContent="検証用データ"});
 await p.screenshot({path:process.env.PREVIEW_DIR+"/スマホ_大きな増減数.png"});
 root.default={...root.default,revisionV2:root.default.revisionV2+1,items:[{id:"a",name:"通常入室",step:1,count:500000},{id:"b",name:"初見さん",step:1,count:250000},{id:"c",name:"再入室",step:1,count:240000},{id:"d",name:"まとめて加算",step:5,count:10000}]};
 await p.locator(".plus").last().filter({hasText:"＋5"}).waitFor();await p.setViewportSize({width:1440,height:900});await p.evaluate(()=>{const x=document.createElement("span");x.className="demo";x.textContent="検証用";document.querySelector(".topright").append(x)});await p.screenshot({path:process.env.PREVIEW_DIR+"/PC_維持.png",fullPage:true});
 }
 assert.deepEqual(errors,[]);console.log("PASS: shared editor URL issuance/rotation/revocation, rapid/multi-device counts, undo, templates and copy, live viewer updates, stop, legacy URL no writes, reset safety, config controls, 7-digit labels, adaptive mobile 320–600px and desktop regression", {writes:writes.length});
 }finally{await br.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exit(1)});
