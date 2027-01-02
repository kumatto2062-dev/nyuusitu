const fs=require('node:fs'),assert=require('node:assert/strict');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
(async()=>{
 const env=await initializeTestEnvironment({projectId:"demo-nyuu",database:{rules:fs.readFileSync("firebase-rules-owner-template.json","utf8")}});
 let passed=0;const pass=async p=>{await assertSucceeds(p);passed++},fail=async p=>{await assertFails(p);passed++};
 const managerKey="e".repeat(32),managerNext="f".repeat(32),key="a".repeat(32),edit="b".repeat(32),next="c".repeat(32),otherKey="d".repeat(32),view={schema:1,revision:1,active:true,total:5,goal:10,updatedAt:1};
 try{
  await env.withSecurityRulesDisabled(async ctx=>{await ctx.database().ref().set({default:{items:[{id:"a",name:"非公開項目",count:5,step:1}],goal:10,teiki:"private",viewV2:{key,active:true}},other:{goal:99,viewV2:{key:otherKey,active:true}},managerKeyV3:{key:managerKey,generation:1},editorAccessV1:{owner:{role:"admin",name:"管理者",email:"owner@example.test"}},share:{old:{items:[{name:"private"}]}}})});
  const guest=env.unauthenticatedContext().database(),oldOwner=env.authenticatedContext("owner",{email:"owner@example.test",email_verified:true}).database();
  const anon={firebase:{sign_in_provider:"anonymous"}},owner=env.authenticatedContext("manager",anon).database(),staff=env.authenticatedContext("staff",anon).database(),staff2=env.authenticatedContext("staff2",anon).database(),stranger=env.authenticatedContext("other",anon).database();
  await fail(guest.ref().once("value"));await fail(guest.ref("default").once("value"));await fail(guest.ref("default/goal").set(10));
  await fail(staff.ref("default").once("value"));await fail(staff.ref("editorAccessV1/staff").set({role:"admin"}));
  await fail(oldOwner.ref("default").once("value"));await fail(oldOwner.ref("editKeysV2/default").set({key:edit,generation:1}));await fail(owner.ref("default").once("value"));await fail(owner.ref("editorAccessV1/owner").remove());
  await fail(guest.ref("managerKeyV3/key").once("value"));await fail(staff.ref("managerKeyV3").once("value"));await pass(guest.ref("managerKeyV3/generation").once("value"));
  await fail(staff.ref("managerSessionsV3/staff").set(edit));await fail(staff.ref("managerSessionsV3/manager").set(managerKey));await fail(oldOwner.ref("managerSessionsV3/owner").set(managerKey));await fail(guest.ref("managerSessionsV3/guest").set(managerKey));
  await pass(owner.ref("managerSessionsV3/manager").set(managerKey));await pass(owner.ref("default").once("value"));await fail(owner.ref("managerKeyV3/key").once("value"));await fail(owner.ref("managerKeyV3").set({key:managerNext,generation:2}));await fail(staff.ref("managerSessionsV3/manager").once("value"));
  await pass(owner.ref("editKeysV2/default").set({key:edit,generation:1}));await fail(owner.ref("editKeysV2/default").set({key:next,generation:1}));
  await pass(guest.ref("editKeysV2/default/generation").once("value"));await fail(guest.ref("editKeysV2/default/key").once("value"));
  await fail(staff.ref("editKeysV2/default").once("value"));await fail(staff.ref("editKeysV2/default/key").once("value"));await fail(staff.ref("editKeysV2").once("value"));
  await fail(staff.ref("editSessionsV2/staff/default").set(next));await fail(staff.ref("editSessionsV2/staff2/default").set(edit));await fail(guest.ref("editSessionsV2/guest/default").set(edit));
  await pass(staff.ref("editSessionsV2/staff/default").set(edit));await pass(staff2.ref("editSessionsV2/staff2/default").set(edit));
  await fail(stranger.ref("editSessionsV2/staff/default").once("value"));await fail(staff.ref("editKeysV2/default").set({key:next,generation:2}));await fail(staff.ref("other").once("value"));await fail(stranger.ref("default").once("value"));
  await pass(staff.ref("default").once("value"));await pass(staff.ref("default/goal").set(20));await pass(staff2.ref("default/goal").once("value"));
  await fail(staff.ref("viewOwnerV2/"+otherKey).set("other"));await fail(staff.ref("viewOwnerV2/"+otherKey).set("default"));
  await pass(staff.ref("viewOwnerV2/"+key).set("default"));await pass(staff.ref("liveViewV1/"+key).set(view));
  await pass(guest.ref("liveViewV1/"+key).once("value"));await fail(guest.ref("liveViewV1").once("value"));await fail(guest.ref("liveViewV1/"+key).set({...view,revision:2}));
  await fail(stranger.ref("liveViewV1/"+key).set({...view,revision:2}));await fail(staff.ref("liveViewV1/"+key).set({...view,revision:1}));
  await fail(staff.ref("liveViewV1/"+key).set({...view,revision:2,privateName:"bad"}));await pass(staff2.ref("liveViewV1/"+key).set({...view,revision:2,goal:20}));await fail(guest.ref("share/old").once("value"));
  await pass(owner.ref("editKeysV2/default").set({key:next,generation:2}));
  await fail(staff.ref("default/goal").set(30));await fail(staff2.ref("default").once("value"));await fail(staff.ref("liveViewV1/"+key).set({...view,revision:3}));await fail(staff.ref("editSessionsV2/staff/default").set(edit));
  await pass(guest.ref("liveViewV1/"+key).once("value"));await pass(staff.ref("editSessionsV2/staff/default").set(next));await pass(staff.ref("default/goal").once("value"));await pass(staff.ref("default/goal").set(21));await pass(staff.ref("liveViewV1/"+key).set({...view,revision:3,goal:21}));
  // Rotate the manager key through the privileged console only; staff and viewer are unaffected.
  await env.withSecurityRulesDisabled(ctx=>ctx.database().ref("managerKeyV3").set({key:managerNext,generation:2}));
  await fail(owner.ref("default").once("value"));await fail(owner.ref("editKeysV2/default").set({generation:3}));await fail(owner.ref("managerSessionsV3/manager").set(managerKey));await pass(staff.ref("default/goal").once("value"));await pass(guest.ref("liveViewV1/"+key).once("value"));
  await pass(owner.ref("managerSessionsV3/manager").set(managerNext));await pass(owner.ref("editKeysV2/default").set({generation:3}));await fail(staff.ref("default/goal").set(31));await fail(staff.ref("editSessionsV2/staff/default").set(next));await pass(owner.ref("default").once("value"));await pass(guest.ref("liveViewV1/"+key).once("value"));
  console.log("PASS actual RTDB rules: "+passed+" allow/deny tests");
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
