const fs=require('node:fs'),assert=require('node:assert/strict');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
(async()=>{
 const env=await initializeTestEnvironment({projectId:"demo-nyuu",database:{rules:fs.readFileSync("firebase-rules-owner-template.json","utf8")}});
 let passed=0;const pass=async p=>{await assertSucceeds(p);passed++},fail=async p=>{await assertFails(p);passed++};
 const key="a".repeat(32),view={schema:1,revision:1,active:true,total:5,goal:10,updatedAt:1};
 const req={name:"スタッフ",email:"staff@example.test",requestedAt:1};
 try{
  await env.withSecurityRulesDisabled(async ctx=>{await ctx.database().ref().set({default:{items:[{id:"a",name:"非公開項目",count:5,step:1}],goal:10,teiki:"private"},editorAccessV1:{owner:{role:"admin",name:"管理者",email:"owner@example.test"}},liveViewV1:{[key]:view},share:{old:{items:[{name:"private"}]}}})});
  const guest=env.unauthenticatedContext().database(),owner=env.authenticatedContext("owner",{email:"owner@example.test",email_verified:true}).database();
  const staff=env.authenticatedContext("staff",{email:"staff@example.test",email_verified:true}).database(),stranger=env.authenticatedContext("other",{email:"other@example.test",email_verified:true}).database(),unverified=env.authenticatedContext("unverified",{email:"x@example.test",email_verified:false}).database();
  await fail(guest.ref().once("value"));await fail(guest.ref("default").once("value"));await fail(guest.ref("default/items").set([]));
  await pass(guest.ref("liveViewV1/"+key).once("value"));await fail(guest.ref("liveViewV1").once("value"));await fail(guest.ref("liveViewV1/"+key).set({...view,revision:2}));
  await fail(guest.ref("share/old").once("value"));await fail(unverified.ref("editorRequestsV1/unverified").set({...req,email:"x@example.test"}));
  await fail(staff.ref("default").once("value"));await fail(staff.ref("editorAccessV1/staff").set({role:"editor",name:req.name,email:req.email}));
  await fail(staff.ref("editorRequestsV1/staff").set({...req,email:"fake@example.test"}));await pass(staff.ref("editorRequestsV1/staff").set(req));
  await fail(stranger.ref("editorRequestsV1/staff").once("value"));await fail(staff.ref("editorRequestsV1").once("value"));
  await pass(owner.ref("editorRequestsV1").once("value"));await fail(owner.ref("editorAccessV1/owner").remove());
  await pass(owner.ref().update({"editorAccessV1/staff":{role:"editor",name:req.name,email:req.email},"editorRequestsV1/staff":null}));
  await pass(staff.ref("default").once("value"));await pass(staff.ref("default/goal").set(20));await pass(staff.ref("editorAccessV1/staff").once("value"));
  await fail(staff.ref("editorAccessV1").once("value"));await fail(staff.ref("editorAccessV1/owner").remove());await fail(staff.ref("editorAccessV1/other").set({role:"editor",name:"other",email:"other@example.test"}));
  await pass(staff.ref("liveViewV1/"+key).set({...view,revision:2,goal:20}));await fail(staff.ref("liveViewV1/"+key).set({...view,revision:1}));
  await fail(staff.ref("liveViewV1/"+key).set({...view,revision:3,privateName:"bad"}));
  await pass(owner.ref("editorAccessV1/staff").remove());await fail(staff.ref("default/goal").set(30));await fail(staff.ref("liveViewV1/"+key).set({...view,revision:3}));
  await pass(guest.ref("liveViewV1/"+key).once("value"));assert.equal(passed,30);console.log("PASS actual RTDB rules: "+passed+" allow/deny tests");
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
