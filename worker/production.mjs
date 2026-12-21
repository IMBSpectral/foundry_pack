import {json} from './adapter.mjs';
import specs from './specs.json';
import demoTables from './demo-tables.json';
const mutating=/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;
const LEASE_MS=300000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Each write and its lease check execute in one database transaction. An expired
// request cannot continue writing after another request has acquired the lease.
function fenced(db,token){
 const guard=()=>db.prepare("INSERT INTO suite_write_guard(id) SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM suite_write_lease WHERE id='plant' AND token=? AND expires>?)").bind(token,Date.now());
 function wrap(q,raw){
  const execute=async(method)=>{if(!mutating.test(q))return raw[method]();const [,result]=await db.batch([guard(),raw]);return method==='first'?result.results?.[0]??null:result;};
  return {raw,bind:(...args)=>wrap(q,raw.bind(...args)),first:()=>execute('first'),all:()=>execute('all'),run:()=>execute('run')};
 }
 return {prepare:q=>wrap(q,db.prepare(q)),batch:stmts=>db.batch([guard(),...stmts.map(s=>s.raw||s)]).then(r=>r.slice(1))};
}
export async function mutation(db,person,req,route,work){
 const token=crypto.randomUUID();
 let acquired=false;
 for(let tries=0;tries<5;tries++){
  const now=Date.now();
  const result=await db.prepare("INSERT INTO suite_write_lease(id,token,expires) VALUES('plant',?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,expires=excluded.expires WHERE expires<=?").bind(token,now+LEASE_MS,now).run();
  if(Number(result.meta?.changes)===1){acquired=true;break;}await sleep(100+tries*70);
 }
 if(!acquired)return new Response(JSON.stringify({error:'Another demo update is in progress. Retry after refreshing the record.'}),{status:409,headers:{'content-type':'application/json','retry-after':'2'}});
 try{
  await db.prepare('INSERT INTO suite_write_audit(id,actor_email,role,route,method,started_at) VALUES(?,?,?,?,?,?)').bind(token,person.email,person.role,route,req.method,new Date().toISOString()).run();
  let response;
  try{
   if(!person.owner){const m=await db.prepare('SELECT active,identity_id,role FROM suite_members WHERE email=?').bind(person.email).first();if(!m?.active||m.identity_id!==person.id||m.role!==person.role){response=json({error:'Employee access changed. Sign in again.'},403);}}
   if(!response)response=await work(fenced(db,token));
  }
  catch(e){console.error('Foundry update failed: '+token);response=json({error:'Update failed. Refresh records before retrying.',request_id:token},500);}
  await db.prepare('UPDATE suite_write_audit SET status=?,finished_at=? WHERE id=?').bind(response.status,new Date().toISOString(),token).run();
  return response;
 } finally{
  await db.prepare("DELETE FROM suite_write_lease WHERE id='plant' AND token=?").bind(token).run();
 }
}
const PRIVATE_TABLE=/account|profile|role|session|setting|user|audit|password|secret|token/i;
const extra={operations:{prefix:'',tables:{ops_records:[],ops_cases:[],ops_audit:[]}}};
function tables(slug){const s=specs[slug]||extra[slug];if(!s)return [];return Object.keys(s.tables).filter(t=>slug==='operations'||!PRIVATE_TABLE.test(t));}
export function harden(response,id){
 const h=new Headers(response.headers);
 h.set('cache-control','no-store, private');h.set('x-content-type-options','nosniff');
 h.set('referrer-policy','no-referrer');h.set('permissions-policy','camera=(), microphone=(), geolocation=()');
 h.set('strict-transport-security','max-age=31536000');h.set('x-request-id',id);h.set('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com; object-src 'none'; base-uri 'self'; form-action 'self'");
 return new Response(response.body,{status:response.status,headers:h});
}
export async function systemHealth(db){
 await db.prepare('SELECT 1 AS ok').first();
 await db.prepare('SELECT id FROM suite_write_audit LIMIT 1').first();
 const recent=(await db.prepare('SELECT id,actor_email,role,route,method,started_at,finished_at,status FROM suite_write_audit WHERE status IS NULL OR status>=500 ORDER BY started_at DESC LIMIT 25').all()).results;
 return {database:'available',server_time:new Date().toISOString(),recent_attention:recent,exports:[...Object.keys(specs),'operations'].map(slug=>({slug,tables:tables(slug)})),note:'Exports are paginated browser-scoped test data, not disaster-recovery backups.'};
}
export async function businessExport(db,slug,table,url){
 if(!tables(slug).includes(table)||!(specs[slug]||extra[slug]))return json({error:'Unknown or restricted business table'},404);
 const offset=Number(url.searchParams.get('offset')||0);
 if(!Number.isSafeInteger(offset)||offset<0||offset>10000000)return json({error:'Invalid export offset'},400);
 const t=(specs[slug]||extra[slug]).prefix+table;
 const rows=(await db.prepare('SELECT * FROM "'+t+'" ORDER BY "'+demoTables[t][0]+'" LIMIT 1001 OFFSET ?').bind(offset).all()).results;
 return json({module:slug,table,exported_at:new Date().toISOString(),offset,next_offset:rows.length>1000?offset+1000:null,rows:rows.slice(0,1000)});
}
