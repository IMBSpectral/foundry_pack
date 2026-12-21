import specs from './specs.json';
import factories from '../.generated/handlers.mjs';
import pack from '../pack.json';
const modules=pack.apps;
const map=new Map(modules.map(m=>[m.slug,m]));
const PREFIXES={CUSTOMER:'customer-order',PRODUCT:'product-engineering',PATTERN:'pattern-tooling',PLANNING:'production-planning',STORES:'stores',MOULDING:'mould-production',CORE:'core-shop',HEAT:'heat-production',LAB:'metallurgy-lab',POURING:'pouring',RECOVERY:'shakeout-recovery',FETTLING:'fettling',TREATMENT:'heat-treatment',QUALITY:'quality',MACHINING:'machining',WIP:'wip-traceability',DISPATCH:'dispatch',MAINT:'maintenance'};
const base='https://foundry-internal.invalid/cloud/v1/',anon='hosted-site';
const heat=s=>s==='heat-production',mould=s=>s==='mould-production',fn=s=>heat(s)?'summary':'api';
const typed=new Set(['hourly_entries','alerts','parts','part_moulds','week_offs','part_pairs']);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const sign=async(k,s)=>hex(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',new TextEncoder().encode(k),{name:'HMAC',hash:'SHA-256'},false,['sign']),new TextEncoder().encode(s)));
const b64url=s=>btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const fail=(status,message)=>Object.assign(Error(message),{status});
export const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const qid=x=>'"'+x.replaceAll('"','""')+'"';
const value=x=>{if(x===null||typeof x==='number'||typeof x==='string')return x;if(typeof x==='boolean')return Number(x);throw fail(400,'Invalid field value.');};
const equal=(a,b)=>{a=String(a);b=String(b);let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
const first=(db,sql,p=[])=>db.prepare(sql).bind(...p).first();
const all=async(db,sql,p=[])=>(await db.prepare(sql).bind(...p).all()).results;
const run=(db,sql,p=[])=>db.prepare(sql).bind(...p).run();
const qnum=(url,k,def,max)=>{if(!url.searchParams.has(k))return def;const n=Number(url.searchParams.get(k));if(!Number.isSafeInteger(n)||n<0||n>max)throw fail(400,'Invalid '+k);return n;};
async function schemaKey(db){
 let row=await first(db,"SELECT value FROM hosted_config WHERE key='root'");
 if(!row){await run(db,"INSERT OR IGNORE INTO hosted_config(key,value) VALUES ('root',?)",[random()]);row=await first(db,"SELECT value FROM hosted_config WHERE key='root'");}
 return row.value;
}
export async function runtime(db,person){
 const secret=await schemaKey(db);
 const roleKey=async slug=>sign(secret,'role|'+slug);
 const readKey=async slug=>sign(secret,'read|'+slug);
 const ec2Key=async slug=>sign(secret,'ec2|'+slug);
 const ssoKey=await sign(secret,'sso');
 const mouldKey=await sign(secret,'moulds');
 const configs=Object.fromEntries(await Promise.all(modules.map(async m=>[m.slug,{role:await roleKey(m.slug),read:await readKey(m.slug),ec2:await ec2Key(m.slug)}])));
 const platformToken=async(slug,user)=>{const token=random();await run(db,'INSERT INTO hosted_sessions(module,digest,uid,expires) VALUES(?,?,?,?)',[slug,await digest(token),user.id,Date.now()+86400000]);return {token,user:{id:user.id,email:user.email}};};
 const session=async(slug,headers)=>{const h=headers.get('authorization')||'';if(!/^Bearer [a-f0-9]{64}$/.test(h))return null;return first(db,'SELECT u.id,u.email FROM hosted_users u JOIN hosted_sessions s ON u.module=s.module AND u.id=s.uid WHERE s.module=? AND s.digest=? AND s.expires>?',[slug,await digest(h.slice(7)),Date.now()]);};
 const auth=async(slug,path,b)=>{
  if(!object(b))throw fail(400,'Invalid auth request');
  const email=String(b.email??'').toLowerCase(),pw=String(b.password??'');
  if(!(heat(slug)?/^(service|[a-f0-9-]{36})@app\.local$/.test(email):/^(system|[a-f0-9-]{36})@accounts\.example\.com$/.test(email))||pw.length<32||pw.length>512)throw fail(401,'Invalid service credentials');
  const h=await sign(configs[slug].role,email+'|'+pw);
  let u=await first(db,'SELECT * FROM hosted_users WHERE module=? AND email=?',[slug,email]);
  if(path==='signup'&&!u){await run(db,'INSERT OR IGNORE INTO hosted_users(module,id,email,password_hash) VALUES(?,?,?,?)',[slug,crypto.randomUUID(),email,h]);u=await first(db,'SELECT * FROM hosted_users WHERE module=? AND email=?',[slug,email]);}
  if(!u||!equal(h,u.password_hash)||!['signup','login'].includes(path))throw fail(401,'Invalid service credentials');
  return platformToken(slug,u);
 };
 async function rest(slug,req,url,table,user,internal,body){
  const spec=specs[slug];const names=spec.tables[table];if(!names)throw fail(404,'Unknown table');
  if(!user)throw fail(401,'Sign in first');
  if(internal&&spec.kit&&user.email!=='system@accounts.example.com')throw fail(403,'Internal system account required');
  const t=qid(spec.prefix+table),method=req.method;
  const col=k=>{if(!names.includes(k))throw fail(400,'Unknown column');return qid(k);};
  if(!internal){
   if(mould(slug)){
    if(method!=='GET'||!typed.has(table)||!await first(db,'SELECT uid FROM '+qid(spec.prefix+'profiles')+' WHERE uid=?',[user.id]))throw fail(403,'Use the application API');
   }else if(heat(slug)){
    const role=await first(db,'SELECT r.role FROM '+qid(spec.prefix+'user_roles')+' r JOIN '+qid(spec.prefix+'app_users')+' a ON a.email=r.email WHERE a.plat_email=?',[user.email]);
    if(role?.role!==person.native[slug])throw fail(403,'Assigned role has changed. Reopen the module.');
    if(method!=='GET'&&table==='heat_entries')throw fail(403,'Use the hourly entry form. Permanent deletion is disabled.');
    if(table==='heat_maint'&&method==='DELETE')throw fail(403,'Maintenance history cannot be deleted.');
    if(role?.role!=='admin'||(method!=='GET'&&['heat_maint','heat_lunch'].includes(table))){
     const own=await first(db,'SELECT email FROM '+qid(spec.prefix+'app_users')+' WHERE plat_email=?',[user.email]);
     const read=['heat_entries','heat_maint','heat_lunch','role_permissions'];
     if(method==='GET'&&(read.includes(table)||['user_roles','user_shifts'].includes(table)&&url.searchParams.get('email')==='eq.'+own?.email)){}
     else if(table==='heat_entries'&&['POST','PATCH'].includes(method))throw fail(403,'Use the hourly entry form');
     else if(table==='heat_entries'&&method==='DELETE'&&role.role==='manager'){
      const perm=await first(db,'SELECT can_delete FROM '+qid(spec.prefix+'role_permissions')+' WHERE role=? AND page=?',['manager','log']);
      if(Number(perm?.can_delete)!==1||!/^eq\..+$/.test(url.searchParams.get('id')||'')||[...url.searchParams.keys()].some(k=>k!=='id'))throw fail(403,'Choose one entry with delete permission');
     }
     else if(table==='heat_maint'&&method==='PATCH'){
      const perm=await first(db,'SELECT can_update FROM '+qid(spec.prefix+'role_permissions')+' WHERE role=? AND page=?',[role.role,'furnaces']);
      if(Number(perm?.can_update)!==1)throw fail(403,'No permission to complete maintenance');
      const id=url.searchParams.get('id')||'';
      if(!/^eq\..+$/.test(id)||[...url.searchParams.keys()].some(k=>k!=='id')||!object(body)||Object.keys(body).length!==1||typeof body.end!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(body.end))throw fail(400,'Choose one open maintenance record and end time');
      const row=await first(db,'SELECT "start","end" FROM '+qid(spec.prefix+'heat_maint')+' WHERE id=?',[id.slice(3)]);
      const end=Date.parse(body.end+':00Z');
      if(!row||row.end||body.end<row.start||!Number.isFinite(end)||new Date(end).toISOString().slice(0,16)!==body.end||end>Date.now()+330*60000)throw fail(400,'Invalid maintenance completion time');
     }
     else if(table==='heat_maint'&&method==='POST'&&['manager','admin'].includes(role.role)){
      const perm=await first(db,'SELECT can_create FROM '+qid(spec.prefix+'role_permissions')+' WHERE role=? AND page=?',[role.role,'furnaces']);
      if(Number(perm?.can_create)!==1)throw fail(403,'No permission to start maintenance');
      if(!object(body)||Object.keys(body).some(k=>!['id','furnace','kind','start','end'].includes(k))||!['F1','F2','F3','F4'].includes(body.furnace)||!['lining','patching'].includes(body.kind)||body.end!==null||typeof body.start!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(body.start))throw fail(400,'Invalid furnace maintenance');
      const start=Date.parse(body.start+':00Z');
      if(!Number.isFinite(start)||new Date(start).toISOString().slice(0,16)!==body.start||start>Date.now()+330*60000)throw fail(400,'Invalid maintenance start time');
      if(await first(db,'SELECT id FROM '+qid(spec.prefix+'heat_maint')+' WHERE furnace=? AND "end" IS NULL',[body.furnace]))throw fail(409,'Furnace already under maintenance');
     }
     else if(table==='heat_lunch'&&['POST','DELETE'].includes(method)){
      const perm=await first(db,'SELECT can_create FROM '+qid(spec.prefix+'role_permissions')+' WHERE role=? AND page=?',[role.role,'entry']);
      if(Number(perm?.can_create)!==1)throw fail(403,'No permission to change lunch');
      const day=method==='POST'?body?.day:(url.searchParams.get('day')||'').slice(3);
      if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00Z'))||new Date(day+'T00:00Z').toISOString().slice(0,10)!==day)throw fail(400,'Choose a valid production day');
      const today=new Date(Date.now()+330*60000-7*3600000).toISOString().slice(0,10);
      if(role.role==='supervisor'&&day!==today)throw fail(403,'You can only change lunch for the current production day');
      if(method==='DELETE'&&(url.searchParams.get('day')!=='eq.'+day||[...url.searchParams.keys()].some(k=>k!=='day')))throw fail(400,'Choose one production day');
      if(method==='POST'){
       let slots;try{slots=JSON.parse(body.slots);}catch{}
       if(!object(body)||Object.keys(body).some(k=>!['id','day','slots'].includes(k))||body.id!=='l'+day||!Array.isArray(slots)||slots.some(n=>!Number.isInteger(n)||n<0||n>23)||new Set(slots).size!==slots.length)throw fail(400,'Invalid lunch slots');
      }
     }
     // Match the native manager's Shifts and read-only Users permissions. Do not grant
     // role changes or credential administration. Enforce the configured page permission
     // server-side rather than relying on disabled buttons.
     else if(role.role==='manager'&&['user_roles','user_shifts','app_users'].includes(table)){
      const action={GET:'read',POST:'create',PATCH:'update',DELETE:'delete'}[method];
      if(!action||table!=='user_shifts'&&method!=='GET')throw fail(403,'Not permitted for your melting role');
      const pages=table==='user_roles'?['shifts','users']:table==='app_users'?['users']:['shifts'];
      const allowed=await Promise.all(pages.map(page=>first(db,'SELECT can_'+action+' AS allowed FROM '+qid(spec.prefix+'role_permissions')+' WHERE role=? AND page=?',['manager',page])));
      if(!allowed.some(p=>Number(p?.allowed)===1))throw fail(403,'Not permitted for your melting role');
      if(table==='user_shifts'&&method==='POST'){
       if(!object(body)||!['A','B'].includes(body.shift)||typeof body.email!=='string'||Object.keys(body).some(k=>!['id','email','shift'].includes(k))||!await first(db,'SELECT email FROM '+qid(spec.prefix+'user_roles')+' WHERE email=?',[body.email]))throw fail(400,'Select a known user and Shift A or B');
       if(await first(db,'SELECT id FROM '+qid(spec.prefix+'user_shifts')+' WHERE email=?',[body.email]))throw fail(409,'This user already has a shift; update the assignment');
      }
      if(table==='user_shifts'&&method==='PATCH'&&(!object(body)||Object.keys(body).length!==1||!['A','B'].includes(body.shift)))throw fail(400,'Only the shift may be updated');
      if(table==='user_shifts'&&['PATCH','DELETE'].includes(method)&&(!/^eq\..+$/.test(url.searchParams.get('id')||'')||[...url.searchParams.keys()].some(k=>k!=='id')))throw fail(400,'Choose one shift assignment');
     }
     else throw fail(403,'Not permitted for your melting role');
    }
    if(table==='app_users'&&(method!=='GET'||[...url.searchParams.keys()].some(k=>!['limit','offset'].includes(k))))throw fail(403,'Use managed accounts');
   }else throw fail(403,'Use the application API');
  }
  const parts=[],p=[];for(const [k,v] of url.searchParams){if(['order','limit','offset'].includes(k))continue;if(v==='is.null')parts.push(col(k)+' IS NULL');else{const dot=v.indexOf('.'),op={eq:'=',neq:'<>',gte:'>=',lte:'<=',gt:'>',lt:'<',like:'LIKE'}[v.slice(0,dot)];if(dot<1||!op)throw fail(400,'Invalid filter');parts.push(col(k)+' '+op+' ?');p.push(v.slice(dot+1));}}
  const where=parts.length?' WHERE '+parts.join(' AND '):'';
  if(method==='GET'){
   let order='';if(url.searchParams.has('order'))order=' ORDER BY '+url.searchParams.get('order').split(',').map(i=>{const [k,d='asc',...r]=i.split('.');if(r.length||!['asc','desc'].includes(d))throw fail(400,'Invalid sort');return col(k)+' '+d.toUpperCase();}).join(',');
   const limit=qnum(url,'limit',10000,100000),offset=qnum(url,'offset',0,10000000);
   return all(db,'SELECT '+(!internal&&heat(slug)&&table==='app_users'?'id,email,name':'*')+' FROM '+t+where+order+' LIMIT ? OFFSET ?',[...p,limit,offset]);
  }
  if(method==='POST'){
   const rows=Array.isArray(body)?body:[body];if(rows.length>1000||rows.some(x=>!object(x)))throw fail(400,'Invalid insert rows');
   if(!rows.length)return [];
   const stmts=rows.map(row=>{const d={...row};if(names.includes('id')&&!d.id)d.id=crypto.randomUUID();if(names.includes('user_id')&&!d.user_id)d.user_id=user.id;const keys=Object.keys(d);if(!keys.length)throw fail(400,'Empty insert');return db.prepare('INSERT INTO '+t+' ('+keys.map(col).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+') RETURNING *').bind(...keys.map(k=>value(d[k])));});
   const results=stmts.length===1?[await stmts[0].all()]:await db.batch(stmts);
   return results.flatMap(r=>r.results||[]);
  }
  if(!['PATCH','DELETE'].includes(method)||!where)throw fail(400,'Filtered update or delete required');
  let oldAccounts=[],oldHeat=[];
  if(table==='accounts'&&(method==='DELETE'||object(body)&&'ph' in body))oldAccounts=await all(db,'SELECT uid,ph FROM '+t+where,p);
  if(heat(slug)&&table==='app_users'&&(method==='DELETE'||object(body)&&'pw_mac' in body))oldHeat=await all(db,'SELECT plat_email,pw_mac FROM '+t+where,p);
  let res;
  if(method==='PATCH'){
   if(!object(body)||!Object.keys(body).length||'id'in body||'user_id'in body)throw fail(400,'Invalid update');
   const keys=Object.keys(body);res=await run(db,'UPDATE '+t+' SET '+keys.map(k=>col(k)+'=?').join(',')+where,[...keys.map(k=>value(body[k])),...p]);
  }else res=await run(db,'DELETE FROM '+t+where,p);
  for(const old of oldAccounts)if(method==='DELETE'||body.ph!==old.ph)await run(db,'DELETE FROM hosted_sessions WHERE module=? AND uid=?',[slug,old.uid]);
  for(const old of oldHeat)if(method==='DELETE'||body.pw_mac!==old.pw_mac)await run(db,'DELETE FROM hosted_sessions WHERE module=? AND uid IN (SELECT id FROM hosted_users WHERE module=? AND email=?)',[slug,slug,old.plat_email]);
  return {[method==='PATCH'?'updated':'deleted']:Number(res.meta?.changes||0)};
 }
 // The hosted pilot writes the whole hour atomically, never as separate client-side
 // deletes/inserts. The database stores plant wall-clock strings (IST).
 async function saveHour(user,b){
  const own=await first(db,'SELECT a.email,r.role FROM m08_app_users a JOIN m08_user_roles r ON a.email=r.email WHERE a.plat_email=?',[user.email]);
  if(!own||own.role!==person.native['heat-production'])throw fail(403,'Assigned role has changed. Reopen the module.');
  const stamp=b?.stamp,rows=b?.entries,expected=b?.expectedIds;
  if(typeof stamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(stamp)||!Array.isArray(rows)||rows.length<1||rows.length>2||!Array.isArray(expected)||expected.length>2||expected.some(x=>typeof x!=='string'))throw fail(400,'Choose one hour and one or two furnace lines');
  const start=Date.parse(stamp+':00Z');
  if(!Number.isFinite(start)||new Date(start).toISOString().slice(0,16)!==stamp)throw fail(400,'Invalid plant hour');
  const now=Date.now()+330*60000,h=new Date(start).getUTCHours(),slot=(h+17)%24,day=new Date(start-7*3600000).toISOString().slice(0,10);
  const lunch=await first(db,'SELECT slots FROM m08_heat_lunch WHERE day=?',[day]);
  let slots=[5];if(lunch){try{slots=JSON.parse(lunch.slots);}catch{slots=[];}}
  if(start>now||start+3600000>now&&!(Array.isArray(slots)&&slots.includes(slot)))throw fail(400,'This hour has not closed');
  const old=await all(db,'SELECT * FROM m08_heat_entries WHERE ts=?',[stamp]);
  const actual=old.map(r=>r.id).sort(),want=[...expected].sort();
  if(JSON.stringify(actual)!==JSON.stringify(want))throw fail(409,'This hour changed on another device. Reload and try again.');
  const action=old.length?'update':'create';
  const perm=await first(db,'SELECT can_'+action+' AS allowed FROM m08_role_permissions WHERE role=? AND page=?',[own.role,'entry']);
  if(Number(perm?.allowed)!==1)throw fail(403,'You do not have permission to save this hour');
  if(own.role==='supervisor'){
   const shift=await first(db,'SELECT shift FROM m08_user_shifts WHERE email=?',[own.email]);
   if(shift?.shift!==(slot<12?'A':'B'))throw fail(403,'This hour is not in your assigned shift');
   if(now>=start+5400000)throw fail(403,'This hour is locked. Ask a manager to correct it.');
  }
  const section=f=>['F1','F2'].includes(f)?0:1;
  const text=(v,max)=>typeof v==='string'&&v.length<=max;
  const cleaned=[];
  for(const r of rows){
   if(!object(r)||r.ts!==stamp||!['F1','F2','F3','F4'].includes(r.furnace)||cleaned.some(x=>section(x.furnace)===section(r.furnace))||![0,1].includes(r.heats)||r.hours!==1||!Number.isSafeInteger(r.moulds)||r.moulds<0||!Number.isInteger(r.stop_min)||r.stop_min<0||r.stop_min>60||!text(r.part_no,500)||!r.part_no.trim()||!text(r.heat_code,100)||!text(r.reason,500)||!text(r.note,2000)||!r.note.trim()||(r.heats===1?(!r.heat_code.trim()||r.stop_min!==0||r.reason!==''):(!r.reason.trim()||r.stop_min<1||r.heat_code!=='')))throw fail(400,'Invalid furnace, quantity, heat code, stoppage, or required remark');
   if(await first(db,'SELECT id FROM m08_heat_maint WHERE furnace=? AND "start"<=? AND ("end" IS NULL OR "end">?)',[r.furnace,stamp.slice(0,13)+':59',stamp]))throw fail(400,r.furnace+' is under maintenance at that time');
   cleaned.push({id:crypto.randomUUID(),user_id:user.id,ts:stamp,furnace:r.furnace,heat_code:r.heat_code,part_no:r.part_no,heats:r.heats,hours:1,moulds:r.moulds,stop_min:r.stop_min,reason:r.reason,note:r.note.trim()});
  }
  const keys=['id','user_id','ts','furnace','heat_code','part_no','heats','hours','moulds','stop_min','reason','note'];
  // A conditional NOT NULL violation aborts the batch if a concurrent write changed
  // the IDs since the preflight read. The scoped adapter rewrites nested reads.
  const wanted=want.length?' AND id NOT IN ('+want.map(()=>'?').join(',')+')':'';
  const check=db.prepare("INSERT INTO m08_heat_entries (id,ts,furnace) SELECT ?,NULL,'F1' WHERE (SELECT COUNT(*) FROM m08_heat_entries WHERE ts=?)<>? OR EXISTS (SELECT id FROM m08_heat_entries WHERE ts=?"+wanted+")").bind(crypto.randomUUID(),stamp,want.length,stamp,...want);
  try{
   await db.batch([check,db.prepare('DELETE FROM m08_heat_entries WHERE ts=?').bind(stamp),...cleaned.map(r=>db.prepare('INSERT INTO m08_heat_entries ('+keys.join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').bind(...keys.map(k=>r[k]))),db.prepare('INSERT INTO suite_heat_change_audit(id,actor_email,stamp,changed_at,before_json,after_json) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),person.email,stamp,new Date().toISOString(),JSON.stringify(old),JSON.stringify(cleaned))]);
  }catch(e){if(/NOT NULL/i.test(String(e.message)))throw fail(409,'This hour changed on another device. Reload and try again.');throw e;}
  return {entries:cleaned};
 }
 function envOf(slug){
  const c=configs[slug],e={FORGE_CLOUD_URL:base+slug,FORGE_ANON_KEY:anon,ROLE_SIGNING_KEY:c.role,ADMIN_EMAIL:person.email,SUITE_SSO_KEY:ssoKey,READ_API_KEY:c.read,EC2_API_KEY:c.ec2,PART_MOULDS_API_KEY:mouldKey};
  for(const [pre,target] of Object.entries(PREFIXES))if(target!==slug)Object.assign(e,{[pre+'_URL']:base+target+'/functions/'+fn(target),[pre+'_ANON_KEY']:anon,[pre+'_READ_KEY']:configs[target].read});
  if(heat(slug))Object.assign(e,{MOULD_API_URL:base+'mould-production/functions/api?action=part_moulds',MOULD_ANON_KEY:anon});
  return e;
 }
 async function route(slug,req,kind='public',chain=[slug]){
  try{
   if(!map.has(slug))throw fail(404,'Unknown module');
   const url=new URL(req.url),path=url.pathname.slice(('/cloud/v1/'+slug+'/').length);
   if(req.headers.get('apikey')!==anon)throw fail(401,'Invalid project key');
   let body;if(!['GET','HEAD'].includes(req.method)){const raw=await req.text();if(raw.length>2*1024*1024)throw fail(413,'Request too large');try{body=raw?JSON.parse(raw):{};}catch{throw fail(400,'Invalid JSON');}}
   if(kind==='internal'&&path.startsWith('auth/')&&req.method==='POST')return json(await auth(slug,path.slice(5),body));
   const u=await session(slug,req.headers);
   const isSso=kind==='public'&&path.startsWith('functions/')&& ((!heat(slug)&&body?.action==='auth.sso')||(heat(slug)&&path==='functions/auth'&&body?.action==='sso'));
   if(kind==='public'&&!isSso){
    const bearer=req.headers.get('authorization')||'';
    const scope=u&&await first(db,'SELECT actor_id FROM suite_session_scope WHERE digest=? AND module=? AND actor_id=? AND actor_email=? AND role=? AND expires>?',[await digest(bearer.slice(7)),slug,person.id,person.email,person.role,Date.now()]);
    if(!scope)throw fail(401,'Open the module from your assigned workspace again.');
   }
   if(isSso){
    const [payload,sig]=String(body.token||'').split('.');
    let claims;try{claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));}catch{throw fail(401,'Invalid sign-in link');}
    if(!sig||!equal(sig,await sign(ssoKey,payload))||claims.actor!==person.id||claims.email!==person.moduleEmail||claims.suite_role!==person.role||claims.role!==person.native[slug]||claims.aud!==slug||claims.exp<Date.now())throw fail(403,'Sign-in link is not assigned to your role');
    if(typeof claims.nonce!=='string'||!Number.isSafeInteger(claims.exp))throw fail(401,'Reopen the module for a new sign-in link.');
    await run(db,'DELETE FROM suite_sso_used WHERE expires<=?',[Date.now()]);
    const used=await run(db,'INSERT OR IGNORE INTO suite_sso_used(nonce,expires) VALUES(?,?)',[claims.nonce,claims.exp]);
    if(Number(used.meta?.changes)!==1)throw fail(409,'This sign-in link was already used. Reopen the module.');
    await run(db,'DELETE FROM suite_session_scope WHERE expires<=?',[Date.now()]);
    await run(db,'DELETE FROM hosted_sessions WHERE expires<=?',[Date.now()]);

   }
   if(kind==='public'&&path==='functions/api'&&req.method!=='POST')throw fail(405,'Use the application API.');
   if(kind==='public'&&heat(slug)&&path==='functions/hour-entry'&&req.method==='POST')return json(await saveHour(u,body));
   if(kind==='public'&&heat(slug)&&req.method!=='GET'&&/^rest\/(?:user_roles|role_permissions|app_users)$/.test(path))throw fail(403,'Account and role management is disabled in this edition.');
   if(path.startsWith('rest/')&&kind!=='machine')return json(await rest(slug,req,url,path.slice(5),u,kind==='internal',body));
   if(kind==='internal')throw fail(404,'Unsupported internal endpoint');
   const name=path.startsWith('functions/')?path.slice(10):'';
   const factory=factories[slug]?.[name];if(!factory)throw fail(404,'Unknown module operation');
   if(!['POST','GET'].includes(req.method)||req.method==='POST'&&!object(body))throw fail(400,'Invalid request');
   const action=req.method==='GET'?'bootstrap':String(body.action??'bootstrap');
   if(kind==='public'&&(/^(?:roles\.(?:save|delete)|users\.(?:create|update|remove|setRole))$/.test(action)||heat(slug)&&name==='auth'&&['create','update'].includes(action)))throw fail(403,'Account and role management is disabled in this edition.');
   if(kind==='machine'){
    if(req.method!=='GET'||name!==fn(slug))throw fail(403,'Read only');
   }else{
    if(action==='cron'||url.searchParams.has('action')||req.headers.has('x-api-key')||name==='summary')throw fail(403,'Internal operation');
    // The hosted suite uses the owner's ChatGPT identity, not a second password.
    if(action==='auth.login'||action==='login')throw fail(403,'Open the module from the Foundry workspace.');
    const sso=(!heat(slug)&&action==='auth.sso')||(heat(slug)&&name==='auth'&&action==='sso');
    if(!sso&&!u)throw fail(401,'Open the module from the Foundry workspace again.');
    if(!sso&&person.role!=='admin'&&(action.startsWith('admin.')&&!['admin.audit'].includes(action)||heat(slug)&&name==='auth'))throw fail(403,'Administrator required');
   }
   const adapterFetch=async(input,init)=>{
    const next=new Request(input,init),u=new URL(next.url);
    if(!next.url.startsWith(base))throw Error('External services are disabled in this hosted pilot.');
    const target=u.pathname.split('/')[3];
    if(target===slug&&!u.pathname.includes('/functions/'))return route(slug,next,'internal',chain);
    // Quality's accepted_available and Customer's open_orders legitimately consult
    // Dispatch's own stored stock/dispatch rows. These two leaf endpoints cannot
    // recurse; allow the back-reference while rejecting all other cycles.
    const leaf=target==='dispatch'&&u.searchParams.get('action')==='read'&&['fg_stock','dispatches'].includes(u.searchParams.get('name'));
    if(next.method!=='GET'||chain.length>=12||chain.includes(target)&&!leaf)return json({error:'Invalid or circular module read'},409);

    return route(target,next,'machine',[...chain,target]);
   };
   const handler=factory(envOf(slug),adapterFetch);
   const response=await handler(new Request(req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:JSON.stringify(body)}:{})}),{user:u?{id:u.id,email:u.email}:null});
   if(isSso&&response.ok){const result=await response.clone().json();if(result.token)await run(db,'INSERT OR REPLACE INTO suite_session_scope(digest,module,actor_id,actor_email,role,expires) VALUES (?,?,?,?,?,?)',[await digest(result.token),slug,person.id,person.email,person.role,Date.now()+86400000]);}
   return response;
  }catch(e){if(e.status)return json({error:e.message},e.status);console.error('Foundry '+slug+': '+String(e.message).slice(0,200));return json({error:'Backend operation failed. Try again or contact the administrator.'},500);}
 }
 async function sso(slug){const payload=b64url(JSON.stringify({email:person.moduleEmail,name:person.preview?'Preview '+person.roleLabel:person.name,aud:slug,nonce:crypto.randomUUID(),exp:Date.now()+120000,role:person.native[slug],actor:person.id,suite_role:person.role}));return payload+'.'+await sign(ssoKey,payload);}
 async function machine(slug,action='ec2',params={}){
  const url=new URL(base+slug+'/functions/'+fn(slug));url.searchParams.set('action',action);if(action==='read')url.searchParams.set('v','1');for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  return route(slug,new Request(url,{headers:{apikey:anon,'x-api-key':configs[slug][action==='ec2'?'ec2':'read']}}),'machine',[slug]);
 }
 return {route,sso,machine};
}
