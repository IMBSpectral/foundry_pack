import {runtime,json} from './adapter.mjs';
import {scopedDB} from './demo-db.mjs';
import {mutation,harden,systemHealth,businessExport} from './production.mjs';
import {workQueue} from './work-queue.mjs';
import {roles,roleOptions} from './roles.mjs';
import {operations} from '../ops/server.mjs';
import assets from '../.generated/assets.json';
import pack from '../pack.json';
const modules=pack.apps.map(m=>({slug:m.slug,name:m.name,no:m.no,status:'ready'}));
const slugMap=new Set(modules.map(m=>m.slug));
function asset(key){const a=assets[key];if(!a)return null;const data=Uint8Array.from(atob(a[1]),c=>c.charCodeAt(0));const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));return new Response(stream,{headers:{'content-type':a[0],'cache-control':key.includes('/assets/')?'private, max-age=86400':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin'}});}
async function handle(req,env){
 const url=new URL(req.url),p=url.pathname;
 try{
  if(req.method==='GET'&&(p==='/'||p==='/suite.js'||p==='/suite.css'))return asset(p);
  if(p==='/health')return json({ok:true,modules:modules.length});
  // Public demo: no visitor identity or employee credentials required. A
  // cryptographically random HttpOnly browser cookie identifies only its own
  // independent demo dataset in a completely separate Site database.
  if(!env.DB)return json({error:'Demo database is unavailable.'},503);
  if(req.headers.get('origin')&&req.headers.get('origin')!==url.origin)return json({error:'Same-origin request required.'},403);
  if(!['GET','HEAD'].includes(req.method)&&req.headers.get('sec-fetch-site')==='cross-site')return json({error:'Cross-site request denied.'},403);
  let demo=req.headers.get('cookie')?.match(/(?:^|;\s*)foundry_demo=([a-f0-9]{64})(?:;|$)/)?.[1];
  let newCookie=false;
  if(!demo){
   if(p!='/suite/me'||req.method!=='GET')return json({error:'Open the demo dashboard first to start your browser session.'},401);
   demo=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');newCookie=true;
  }
  const scope=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(demo))),v=>v.toString(16).padStart(2,'0')).join('');
  const db=scopedDB(env.DB,scope);
  const id='demo-'+scope.slice(0,32),owner=true,ownerEmail='demo-admin@foundry.invalid',mail=ownerEmail,name='Demo visitor';
  const preview=req.headers.get('cookie')?.match(/(?:^|;\s*)foundry_view=([a-z_]+)/)?.[1];
  const role=preview&&Object.hasOwn(roles,preview)?preview:'admin',job=roles[role];
  const person={email:mail,name,id,owner,role,roleLabel:job.label,department:job.department,preview:role!=='admin',moduleEmail:role!=='admin'?'preview-'+role+'@foundry.invalid':mail,native:job.modules,kinds:job.kinds,allCases:job.allCases};
  if(p==='/suite/view-as'&&req.method==='POST'){
   if(!owner)return json({error:'Owner access required'},403);
   const b=await req.json();if(!Object.hasOwn(roles,b.role))return json({error:'Unknown role'},400);
   return new Response(JSON.stringify({ok:true}),{headers:{'content-type':'application/json','cache-control':'no-store','set-cookie':'foundry_view='+b.role+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000'}});
  }
  if(p==='/suite/system'&&req.method==='GET')return role==='admin'?json(await systemHealth(db)):json({error:'Administrator access required'},403);
  const exp=p.match(/^\/suite\/export\/([a-z-]+)\/([a-z_]+)$/);
  if(exp&&req.method==='GET')return role==='admin'?businessExport(db,exp[1],exp[2],url):json({error:'Administrator access required'},403);
  if(p==='/suite/heat-baseline'&&req.method==='GET'){
   if(!Object.hasOwn(job.modules,'heat-production'))return json({error:'Not assigned to melting'},403);
   const row=await db.prepare("SELECT counters,evidence,changed_at FROM suite_heat_baseline WHERE id='opening'").first();
   return json({configured:!!row,counters:row?JSON.parse(row.counters):null,evidence:row?.evidence,changed_at:row?.changed_at});
  }
  const write=!['GET','HEAD'].includes(req.method);
  if(write&&['POST','PATCH'].includes(req.method)){
   if(!req.headers.get('content-type')?.toLowerCase().includes('application/json'))return json({error:'JSON request required'},415);
   const length=Number(req.headers.get('content-length')||0);if(length>2*1024*1024)return json({error:'Request too large'},413);
  }
  if(write&&req.headers.get('content-length')&&Number(req.headers.get('content-length'))>2*1024*1024)return json({error:'Request too large'},413);
  const dispatch=async db=>{
  if(p==='/suite/heat-baseline'&&req.method==='POST'){
   if(role!=='admin')return json({error:'Administrator access required'},403);
   let b;try{b=await req.json();}catch{return json({error:'Invalid JSON'},400);}
   const f=['F1','F2','F3','F4'],c=b?.counters,e=String(b?.evidence||'').trim();
   if(!c||Object.keys(c).length!==4||!f.every(k=>Number.isSafeInteger(c[k]?.lining)&&Number.isSafeInteger(c[k]?.patch)&&c[k].lining>=0&&c[k].lining<=1000000&&c[k].patch>=0&&c[k].patch<=c[k].lining)||e.length<10||e.length>2000||b.confirm!==true)return json({error:'Enter four verified opening counters and reconciliation evidence.'},400);
   const at=new Date().toISOString();
   await db.batch([db.prepare("INSERT INTO suite_heat_baseline(id,counters,evidence,changed_at,changed_by) VALUES('opening',?,?,?,?) ON CONFLICT(id) DO UPDATE SET counters=excluded.counters,evidence=excluded.evidence,changed_at=excluded.changed_at,changed_by=excluded.changed_by").bind(JSON.stringify(c),e,at,mail),
    db.prepare('INSERT INTO suite_heat_baseline_audit(id,counters,evidence,changed_at,changed_by) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),JSON.stringify(c),e,at,mail)]);
   return json({ok:true});
  }
  if(p==='/suite/members'){
   if(!owner||role!=='admin')return json({error:'Administrator access required'},403);
   if(req.method==='GET')return json({members:(await db.prepare('SELECT * FROM suite_members ORDER BY name,email').all()).results});
   if(req.method==='POST'){
    const b=await req.json(),em=String(b.email||'').trim().toLowerCase(),nm=String(b.name||'').trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)||em.length>200||em===ownerEmail||!nm||nm.length>100||!Object.hasOwn(roles,b.role)||b.role==='admin'||typeof b.active!=='boolean')return json({error:'Enter a valid employee name, email and non-admin job title.'},400);
    await db.prepare('INSERT INTO suite_members(email,name,role,active,updated_at,updated_by) VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,active=excluded.active,updated_at=excluded.updated_at,updated_by=excluded.updated_by').bind(em,nm,b.role,Number(b.active),new Date().toISOString(),mail).run();
    // Role changes revoke every prior session for this employee.
    await db.prepare('DELETE FROM suite_session_scope WHERE actor_id IN (SELECT actor_id FROM suite_session_scope WHERE actor_email=?)').bind(em).run();
    return json({ok:true});
   }
  }
  if(req.method==='GET'&&['/operations/','/operations.js','/operations.css'].includes(p))return asset(p)||json({error:'File not found'},404);
  if(req.method==='GET'&&p.startsWith('/modules/')){
   const slug=p.split('/')[2];if(!slugMap.has(slug))return json({error:'Unknown module'},404);if(!Object.hasOwn(job.modules,slug))return json({error:'Not assigned to your job title'},403);
   return asset(p)||(!p.includes('.')?asset('/modules/'+slug+'/index.html'):null)||json({error:'File not found'},404);
  }
  if(p==='/suite/me'&&req.method==='GET'){
   const resp=json({demo:true,person:{email:'',name,id,owner,role,roleLabel:job.label,department:job.department,preview:person.preview},modules:modules.filter(m=>Object.hasOwn(job.modules,m.slug)).map(m=>({...m,nativeRole:job.modules[m.slug]})),job:{summary:job.summary,tasks:job.tasks,kinds:job.kinds},roles:roleOptions});
   if(newCookie)resp.headers.set('set-cookie','foundry_demo='+demo+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000');
   return resp;
  }
  if(p==='/suite/work-queue'&&req.method==='GET')return json(await workQueue(db,person));
  const target=p.match(/^\/suite\/(?:open|status|kpi)\/([a-z-]+)$/)||p.match(/^\/cloud\/v1\/([a-z-]+)\//);
  if(target&&!Object.hasOwn(job.modules,target[1]))return json({error:'Not assigned to your job title'},403);
  if(p.startsWith('/ops/'))return operations(req,db,person);
  const rt=await runtime(db,person);
  const open=p.match(/^\/suite\/open\/([a-z-]+)$/);
  if(open&&slugMap.has(open[1])&&req.method==='POST')return json({status:'ready',url:'/modules/'+open[1]+'/#sso='+encodeURIComponent(await rt.sso(open[1]))});
  const status=p.match(/^\/suite\/status\/([a-z-]+)$/);if(status&&slugMap.has(status[1]))return json({status:'ready'});
  const kpi=p.match(/^\/suite\/kpi\/([a-z-]+)$/);if(kpi&&slugMap.has(kpi[1])&&req.method==='GET'){const r=await rt.machine(kpi[1]);return json(r.ok?{slug:kpi[1],...await r.json()}:{slug:kpi[1],error:'Summary unavailable'});}
  const api=p.match(/^\/cloud\/v1\/([a-z-]+)\//);if(api&&slugMap.has(api[1]))return rt.route(api[1],req);
  return json({error:'Not found'},404);
  };
  return await (write?mutation(db,person,req,p,dispatch):dispatch(db));
 }catch(e){console.error('Foundry workspace: '+String(e.message).slice(0,200));return json({error:'Hosted database request failed. Please retry.'},500);}
}
export default {async fetch(req,env){return harden(await handle(req,env),crypto.randomUUID());}};
