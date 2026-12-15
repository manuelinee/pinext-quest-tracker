// Cloudflare Pages Function port of pinext-quest-tracker/server.js
// Static files in /public are served by Pages; this handles /api/*.
// Storage: Workers KV binding `DB` if configured (persistent), else in-memory
// (ephemeral, same caveat as Render/Vercel free). PI_API_KEY / PI_SANDBOX via env.
const QUESTS = [{"category": "Onboarding", "description": "Sign in with Pi and set up your Quest Tracker profile.", "id": "welcome-pioneer", "premium": false, "steps": ["Sign in with Pi Authentication", "View your Pioneer profile", "Complete your first daily check-in"], "title": "Welcome, Pioneer", "xp": 50}, {"category": "Daily", "description": "Come back every day. Streaks are what the Community Engagement Awards reward: real engagement and retention.", "id": "daily-checkin", "premium": false, "steps": ["Check in today", "Check in 3 days in a row", "Check in 7 days in a row"], "title": "Daily Check-in Streak", "xp": 20}, {"category": "Community", "description": "Share Quest Tracker with another Pioneer and help the community grow.", "id": "invite-a-pioneer", "premium": false, "steps": ["Open the share dialog", "Send an invite to a friend", "Your friend completes their first quest"], "title": "Invite a Pioneer", "xp": 100}, {"category": "Payments", "description": "Try the Pi payment flow in sandbox mode. No real Pi moves \u2014 this is a test payment only.", "id": "learn-pi-payments", "premium": false, "steps": ["Open the Premium Quest Pack payment", "Review the sandbox payment", "Confirm the payment completes on the server"], "title": "Learn Pi Payments (Sandbox)", "xp": 80}, {"category": "Premium", "description": "Premium quest pack unlocked with a Pi payment. Harder quests, bigger XP, and a leaderboard badge.", "id": "premium-explorer", "premium": true, "steps": ["Unlock the Premium Quest Pack (1 Pi, sandbox)", "Complete a premium quest", "Reach the top 10 of the leaderboard"], "title": "Premium Explorer Pack", "xp": 200}, {"category": "Community", "description": "Help other Pioneers: complete quests, share progress, and keep coming back.", "id": "community-builder", "premium": true, "steps": ["Complete 5 quests", "Earn 500 total XP", "Share your progress with the community"], "title": "Community Builder", "xp": 150}];
let memDb = null;
const json = (status, obj) => new Response(JSON.stringify(obj), {status, headers:{"Content-Type":"application/json"}});
async function loadDb(env){
  if(env.DB){ try{ const raw=await env.DB.get("db"); if(raw) return JSON.parse(raw);}catch(e){} return {users:{},payments:[]}; }
  if(!memDb) memDb={users:{},payments:[]};
  return memDb;
}
async function saveDb(env,db){ if(env.DB){ try{await env.DB.put("db",JSON.stringify(db));}catch(e){} } else memDb=db; }
function getUser(db,uid){ if(!db.users[uid]) db.users[uid]={uid,username:null,xp:0,steps:{},checkins:[],premium:false,createdAt:new Date().toISOString()}; return db.users[uid]; }
function recomputeXp(user){ let xp=0; for(const q of QUESTS){ const done=(user.steps[q.id]||[]).filter(Boolean).length; if(q.steps.length) xp+=Math.round(q.xp*done/q.steps.length);} user.xp=xp; return xp; }
const todayStr=()=>new Date().toISOString().slice(0,10);
function streak(checkins){ const set=new Set(checkins); let n=0; const d=new Date(); if(!set.has(todayStr())) d.setDate(d.getDate()-1); while(set.has(d.toISOString().slice(0,10))){n++; d.setDate(d.getDate()-1);} return n; }
export async function onRequest(context){
  const {request, env} = context;
  const url = new URL(request.url);
  const PI_SANDBOX = env.PI_SANDBOX !== "false";
  const PI_API_KEY = env.PI_API_KEY || "";
  const db = await loadDb(env);
  const body = request.method==="POST" ? await request.json().catch(()=>({})) : {};
  const p = url.pathname;
  if(request.method==="GET" && p==="/api/health") return json(200,{ok:true,app:"pinext-quest-tracker",host:"cloudflare-pages",piSandbox:PI_SANDBOX,piApiKeyConfigured:Boolean(PI_API_KEY),quests:QUESTS.length,users:Object.keys(db.users).length,payments:db.payments.length,storage:env.DB?"kv":"memory"});
  if(request.method==="GET" && p==="/api/quests") return json(200,{quests:QUESTS});
  if(request.method==="GET" && p==="/api/progress"){
    const uid=url.searchParams.get("uid"); if(!uid) return json(400,{error:"uid is required"});
    const user=getUser(db,uid); recomputeXp(user); await saveDb(env,db);
    return json(200,{uid:user.uid,username:user.username,xp:user.xp,premium:user.premium,streak:streak(user.checkins),checkins:user.checkins,steps:user.steps});
  }
  if(request.method==="POST" && p==="/api/progress"){
    const {uid,questId,stepIndex,done}=body; const quest=QUESTS.find(q=>q.id===questId);
    if(!uid||!quest) return json(400,{error:"uid and a valid questId are required"});
    if(typeof stepIndex!=="number"||stepIndex<0||stepIndex>=quest.steps.length) return json(400,{error:"stepIndex out of range"});
    if(quest.premium && !getUser(db,uid).premium) return json(403,{error:"Premium quest — unlock the Premium Quest Pack first (Pi payment, sandbox)."});
    const user=getUser(db,uid); if(!user.steps[questId]) user.steps[questId]=quest.steps.map(()=>false);
    user.steps[questId][stepIndex]=Boolean(done); recomputeXp(user); await saveDb(env,db);
    return json(200,{ok:true,xp:user.xp,steps:user.steps[questId]});
  }
  if(request.method==="POST" && p==="/api/checkin"){
    if(!body.uid) return json(400,{error:"uid is required"});
    const user=getUser(db,body.uid); const today=todayStr();
    if(!user.checkins.includes(today)) user.checkins.push(today);
    if(!user.steps["daily-checkin"]) user.steps["daily-checkin"]=[false,false,false];
    user.steps["daily-checkin"][0]=true;
    if(streak(user.checkins)>=3) user.steps["daily-checkin"][1]=true;
    if(streak(user.checkins)>=7) user.steps["daily-checkin"][2]=true;
    recomputeXp(user); await saveDb(env,db);
    return json(200,{ok:true,streak:streak(user.checkins),xp:user.xp});
  }
  if(request.method==="POST" && p==="/api/auth/register"){
    if(!body.uid) return json(400,{error:"uid is required"});
    const user=getUser(db,body.uid); if(body.username) user.username=String(body.username).slice(0,64);
    await saveDb(env,db); return json(200,{ok:true,uid:user.uid,username:user.username});
  }
  if(request.method==="POST" && p==="/api/auth/verify"){
    if(!body.accessToken) return json(400,{error:"accessToken is required"});
    try{
      const r=await fetch("https://api.minepi.com/v2/me",{headers:{Authorization:`Bearer ${body.accessToken}`}});
      const me=await r.json().catch(()=>({}));
      if(!r.ok) return json(200,{verified:false,error:me});
      if(body.uid && me.uid && me.uid!==body.uid) return json(200,{verified:false,reason:"Access token belongs to a different Pioneer uid than the one sent by the client."});
      return json(200,{verified:true,me:{uid:me.uid,username:me.username}});
    }catch(e){ return json(502,{verified:false,error:String(e)}); }
  }
  if(request.method==="GET" && p==="/api/leaderboard"){
    const rows=Object.values(db.users).map(u=>({uid:u.uid,username:u.username||u.uid.slice(0,12),xp:recomputeXp(u),premium:u.premium,streak:streak(u.checkins)})).sort((a,b)=>b.xp-a.xp).slice(0,10);
    await saveDb(env,db); return json(200,{leaderboard:rows});
  }
  if(request.method==="POST" && p==="/api/payments/approve"){
    const {paymentId,uid,amount,memo}=body;
    if(!paymentId||!uid) return json(400,{error:"paymentId and uid are required"});
    if(Number(amount)!==1) return json(400,{error:"Unexpected amount — Premium Quest Pack costs 1 Pi."});
    let record=db.payments.find(x=>x.paymentId===paymentId);
    if(!record){ record={paymentId,uid,amount:Number(amount),memo:memo||"Premium Quest Pack",status:"created",createdAt:new Date().toISOString()}; db.payments.push(record); }
    if(PI_API_KEY && !String(paymentId).startsWith("dev-")){
      const r=await fetch(`https://api.minepi.com/v2/payments/${paymentId}/approve`,{method:"POST",headers:{Authorization:`Key ${PI_API_KEY}`}});
      if(!r.ok){ await saveDb(env,db); return json(502,{ok:false,error:"Pi Platform API refused approval",detail:await r.text()}); }
      record.status="approved";
    } else record.status="approved-sandbox";
    await saveDb(env,db);
    return json(200,{ok:true,status:record.status,sandbox:PI_SANDBOX,note:PI_API_KEY?"Approved via Pi Platform API.":"Sandbox simulation — no real Pi moved, no Platform API call made."});
  }
  if(request.method==="POST" && p==="/api/payments/complete"){
    const {paymentId,txid,uid}=body;
    if(!paymentId) return json(400,{error:"paymentId is required"});
    const record=db.payments.find(x=>x.paymentId===paymentId);
    if(!record) return json(404,{error:"Unknown paymentId"});
    if(PI_API_KEY && !String(paymentId).startsWith("dev-")){
      const r=await fetch(`https://api.minepi.com/v2/payments/${paymentId}/complete`,{method:"POST",headers:{Authorization:`Key ${PI_API_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({txid})});
      if(!r.ok){ await saveDb(env,db); return json(502,{ok:false,error:"Pi Platform API refused completion",detail:await r.text()}); }
      record.status="completed";
    } else { record.status="completed-sandbox"; record.txid=txid||"sandbox-txid"; }
    record.completedAt=new Date().toISOString();
    getUser(db,record.uid||uid).premium=true;
    await saveDb(env,db);
    return json(200,{ok:true,status:record.status,premium:true,sandbox:PI_SANDBOX});
  }
  if(request.method==="GET" && p==="/api/payments"){
    const uid=url.searchParams.get("uid");
    return json(200,{payments:db.payments.filter(x=>!uid||x.uid===uid)});
  }
  return json(404,{error:"Unknown API route"});
}
