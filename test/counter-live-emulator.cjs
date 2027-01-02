// Browser rehearsal on Firebase Auth + RTDB emulators, never production.
const fs=require('node:fs'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const fb=process.env.FIREBASE_SDK_DIR;
if(!fb)throw Error('Set FIREBASE_SDK_DIR to firebase@9.22.2 package directory');
const sdk=['firebase-app-compat.js','firebase-auth-compat.js','firebase-database-compat.js'];
const api='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key';
const html=fs.readFileSync('index.html','utf8').replace(/https:\/\/www.gstatic.com\/firebasejs\/9.22.2\//g,'/sdk/');
const js=fs.readFileSync('counter-app.js','utf8').replace(/const firebaseConfig=\{[\s\S]*?\};/,'const firebaseConfig={apiKey:"fake-key",authDomain:"demo-nyuu.firebaseapp.com",projectId:"demo-nyuu",databaseURL:"https://demo-nyuu.firebaseio.com",appId:"1:123:web:test"};').replace('db=app.database();','db=app.database();db.useEmulator("127.0.0.1",9009);').replace('auth=app.auth();','auth=app.auth();auth.useEmulator("http://127.0.0.1:9099",{disableWarnings:true});');
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname;
 if(p==='/'){res.setHeader('content-type','text/html');res.end(html)}
 else if(p==='/counter-app.js'){res.setHeader('content-type','text/javascript');res.end(js)}
 else if(p==='/counter-core.js'){res.setHeader('content-type','text/javascript');res.end(fs.readFileSync('counter-core.js'))}
 else if(sdk.includes(p.slice(5))&&p.startsWith('/sdk/')){res.setHeader('content-type','text/javascript');res.end(fs.readFileSync(fb+'/'+p.slice(5)))}
 else{res.statusCode=404;res.end()}
});
(async()=>{
 const managerKey='e'.repeat(32),nextManager='f'.repeat(32),existingEdit='b'.repeat(32),existingView='a'.repeat(32);
 const env=await initializeTestEnvironment({projectId:'demo-nyuu',database:{rules:fs.readFileSync('firebase-rules-owner-template.json','utf8')}});
 await env.withSecurityRulesDisabled(ctx=>ctx.database().ref().set({default:{items:[{id:'a',name:'初見',count:5,step:1}],goal:10,teiki:'あと◇◇◇人',extra:'keep',viewV2:{key:existingView,active:true},revisionV2:1},viewOwnerV2:{[existingView]:'default'},liveViewV1:{[existingView]:{schema:1,revision:1,active:true,total:5,goal:10,updatedAt:1}},managerKeyV3:{key:managerKey,generation:1},editKeysV2:{default:{key:existingEdit,generation:1}}}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const c=(await import(process.env.CHROMIUM_PACKAGE||'@sparticuz/chromium')).default,br=await chromium.launch({executablePath:await c.executablePath(),headless:true,args:c.args});
 const ctxs=[],errors=[];
 try{
  async function page(){const ctx=await br.newContext({viewport:{width:1024,height:844},permissions:['clipboard-read','clipboard-write']});ctxs.push(ctx);
   const p=await ctx.newPage();p.on('dialog',d=>d.accept());p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text().slice(0,160))});
   await p.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='127.0.0.1'&&['9009','9099',String(server.address().port)].includes(u.port)?r.continue():r.abort()});return p;}
  async function ready(p,count){await p.waitForFunction(n=>document.querySelector('#operatorArea').hidden===false&&document.querySelector('#total').textContent===String(n)&&!document.querySelector('.plus')?.disabled,count,{timeout:25000})}
  async function closePopup(p){await p.locator('#popup').getByRole('button',{name:'閉じる',exact:true}).click()}
  const a=await page();await a.goto(url+'#manage='+managerKey);await ready(a,5);await a.locator('#shareTop').click();assert(await a.locator('#adminPanel').isVisible());assert.equal(await a.locator('input[type=password]').count(),0);
  const plain=await page();await plain.goto(url);await plain.locator('#loginPanel').waitFor();assert(!(await plain.locator('#operatorArea').isVisible()));
  await a.locator('#createEditLinkBtn').click();await a.locator('#popup .output-box').waitFor();const old=await a.locator('#popup .output-box').innerText();assert(old.endsWith('#edit='+existingEdit));await closePopup(a);
  const b=await page(),d=await page();await b.setViewportSize({width:390,height:844});await d.setViewportSize({width:390,height:844});await Promise.all([b.goto(old),d.goto(old)]);await Promise.all([ready(b,5),ready(d,5)]);
  await Promise.all([b.locator('.plus').click(),d.locator('.plus').click()]);await Promise.all([ready(a,7),ready(b,7),ready(d,7)]);
  await b.locator('#mobileUndoBtn').click();await ready(a,6);await b.locator('#mobileCopyBtn').click();await b.waitForFunction(()=>document.querySelector('#notice').textContent.includes('コピーしました'));assert.equal(await b.evaluate(()=>navigator.clipboard.readText()),'あと4人');
  await a.locator('#shareBtn').click();await a.locator('#popup .output-box').waitFor();const view=await a.locator('#popup .output-box').innerText();assert(view.endsWith('?view='+existingView));await closePopup(a);
  const v=await page();await v.goto(view);await v.waitForFunction(()=>document.querySelector('#viewerTotal').textContent==='6');assert(!(await v.locator('#operatorArea').isVisible()));
  await a.locator('#rotateEditLinkBtn').click();await a.locator('#popup .output-box').waitFor();const next=await a.locator('#popup .output-box').innerText();assert.notEqual(old,next);await closePopup(a);
  await Promise.all([b.locator('#accessStatus').filter({hasText:'無効です'}).waitFor(),d.locator('#accessStatus').filter({hasText:'無効です'}).waitFor()]);assert.equal(await v.locator('#viewerTotal').innerText(),'6');
  const e=await page();await e.goto(next);await ready(e,6);await e.locator('.plus').click();await v.waitForFunction(()=>document.querySelector('#viewerTotal').textContent==='7');
  await env.withSecurityRulesDisabled(ctx=>ctx.database().ref("managerKeyV3").set({key:nextManager,generation:2}));
  await a.locator('#accessStatus').filter({hasText:'無効です'}).waitFor();await ready(e,7);assert.equal(await v.locator('#viewerTotal').innerText(),'7');
  const newer=await page();await newer.goto(url+'#manage='+nextManager);await ready(newer,7);await newer.locator('#shareTop').click();assert(await newer.locator('#adminPanel').isVisible());
  await newer.locator('#revokeEditLinkBtn').click();await e.locator('#accessStatus').filter({hasText:'無効です'}).waitFor();await ready(newer,7);assert.equal(await v.locator('#viewerTotal').innerText(),'7');
  assert.deepEqual(errors,[]);console.log('PASS actual SDK 9.22.2 + Auth/RTDB emulators: anonymous manager and editors, manager key rotation with staff/viewer retained, simultaneous transactions, undo, browser clipboard, live viewer, rotate and revoke with unchanged viewer URL.');
 }finally{for(const ctx of ctxs)await ctx.close();await br.close();server.close();await env.cleanup()}
})().catch(e=>{console.error(e);server.close();process.exit(1)});
