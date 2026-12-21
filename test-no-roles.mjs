import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import worker from './dist/server/index.js';
const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync('drizzle/0000_foundry.sql','utf8'));sql.exec(fs.readFileSync('drizzle/0001_operations.sql','utf8'));sql.exec(fs.readFileSync('drizzle/0002_roles.sql','utf8'));sql.exec(fs.readFileSync('drizzle/0003_demo_scope.sql','utf8'));sql.exec(fs.readFileSync('drizzle/0004_demo_hardening.sql','utf8'));
class Stmt {constructor(query,params=[]){this.q=query;this.p=params;} bind(...p){return new Stmt(this.q,p);} async first(){return sql.prepare(this.q).get(...this.p)||null;} async all(){return {results:sql.prepare(this.q).all(...this.p)};} async run(){return {meta:{changes:sql.prepare(this.q).run(...this.p).changes}};}}
const env={DB:{prepare:q=>new Stmt(q),batch:async stmts=>{sql.exec('BEGIN');try{const results=[];for(const s of stmts){const r=await s.all();r.meta={changes:Number(sql.prepare("SELECT changes() c").get().c)};results.push(r);}sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}}};
let person={};
const base='https://example.test';
async function req(p,body,token,headers=person){return worker.fetch(new Request(base+p,{method:body!==undefined?'POST':'GET',headers:{...headers,apikey:'hosted-site',...(body!==undefined?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);}
async function ok(r){const t=await r.text();assert.equal(r.status,200,t);return JSON.parse(t);}
const first=await req('/suite/me',undefined,undefined,{});
const cookie=first.headers.get('set-cookie').split(';')[0];assert.match(cookie,/^foundry_demo=[a-f0-9]{64}$/);
person={cookie};
const scope=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cookie.split('=')[1]))),v=>v.toString(16).padStart(2,'0')).join('');
const me=await ok(first);assert.equal(me.modules.length,18);assert.equal(me.demo,true);assert.equal(me.roles.length,0);
// Regression: all app assets are served under their own module base (not the suite root).
for (const m of me.modules) {
  const prefix = '/modules/' + m.slug + '/';
  const page = await req(prefix);
  assert.equal(page.status, 200);
  const html = await page.text();
  for (const rel of ['icon', 'apple-touch-icon', 'manifest']) {
    const tag = html.match(new RegExp('<link[^>]*rel="' + rel + '"[^>]*>'))?.[0];
    const href = tag?.match(/href="([^"]+)"/)?.[1];
    assert.ok(href?.startsWith(prefix), m.slug + ': ' + rel + ' ' + href);
    const response = await req(href);
    assert.equal(response.status, 200, href);
    assert.match(response.headers.get('content-type'), rel === 'manifest' ? /application\/manifest\+json/ : /image\/svg\+xml/);
    if (rel === 'manifest') {
      const manifest = await response.json();
      assert.equal(manifest.start_url, prefix);
      assert.equal(manifest.scope, prefix);
      for (const icon of manifest.icons) {
        assert.equal(icon.src, prefix + 'icon.svg');
        const img = await req(icon.src);
        assert.equal(img.status, 200);
        assert.match(await img.text(), /<svg[\s>]/);
      }
    } else {
      assert.match(await response.text(), /<svg[\s>]/);
    }
  }
}
for (const slug of ['mould-production', 'heat-production']) {
  const sw = await req('/modules/' + slug + '/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /javascript/);
  assert.match(await sw.text(), /self\.registration\.scope/);
}
const notificationIcon = await req('/modules/mould-production/icon-512.png');
assert.equal(notificationIcon.status, 200);
assert.equal(notificationIcon.headers.get('content-type'), 'image/png');
assert.deepEqual(Array.from(new Uint8Array(await notificationIcon.arrayBuffer()).slice(0, 8)), [137,80,78,71,13,10,26,10]);
console.log('PASS all 18 module icons, apple touch icons and scoped manifests; both service workers and notification icon');
const initialQueue=await ok(await req('/suite/work-queue'));assert.equal(initialQueue.queues.length,23);assert.ok(initialQueue.queues.every(q=>q.count===0));console.log('PASS all work queue queries and empty counts');

assert.equal((await req('/suite/open/customer-order',{},undefined,{})).status,401);
console.log('PASS anonymous startup creates isolated browser session');
const sessions={};
for(const m of me.modules){const heat=m.slug==='heat-production';const open=await ok(await req('/suite/open/'+m.slug,{}));const token=decodeURIComponent(open.url.split('#sso=')[1]);const path='/cloud/v1/'+m.slug+'/functions/'+(heat?'auth':'api');const session=await ok(await req(path,{action:heat?'sso':'auth.sso',token}));sessions[m.slug]=session.token;if(!heat){const boot=await ok(await req(path,{action:'bootstrap'},session.token));assert.equal(boot.me.role,'admin');}const kpi=await ok(await req('/suite/kpi/'+m.slug));assert.ok(Array.isArray(kpi.kpis),JSON.stringify(kpi));console.log('PASS',m.slug,'SSO and KPI');}
const call=(slug,action,b={})=>req('/cloud/v1/'+slug+'/functions/api',{action,...b},sessions[slug]);
const cust=await ok(await call('customer-order','customers.quick_create',{name:'Hosted Test Customer'}));
assert.equal(cust.created,true);
const dup=await ok(await call('customer-order','customers.quick_create',{name:'hosted test customer'}));assert.equal(dup.customer.customer_id,cust.customer.customer_id);assert.equal(dup.created,false);
const list=await ok(await call('customer-order','customers.list'));assert.equal(list.customers.length,1);
console.log('PASS customer create, read, deduplication');
assert.equal((await req('/cloud/v1/customer-order/rest/customers',undefined,sessions['customer-order'])).status,403);
assert.equal((await req('/modules/customer-order/',undefined,undefined,{})).status,401);
const otherResponse=await req('/suite/me',undefined,undefined,{}),other={cookie:otherResponse.headers.get('set-cookie').split(';')[0]};
assert.notEqual(other.cookie,person.cookie);assert.equal((await ok(otherResponse)).modules.length,18);
assert.equal((await req('/cloud/v1/customer-order/functions/api',{action:'customers.list'},sessions['customer-order'],other)).status,401);
assert.equal((await req('/suite/open/customer-order',{},undefined,{...other,origin:'https://foreign.example'})).status,403);
const secondOpen=await ok(await req('/suite/open/customer-order',{},undefined,other)),secondToken=decodeURIComponent(secondOpen.url.split('#sso=')[1]);
const secondLogin=await ok(await req('/cloud/v1/customer-order/functions/api',{action:'auth.sso',token:secondToken},undefined,other));
const secondList=await ok(await req('/cloud/v1/customer-order/functions/api',{action:'customers.list'},secondLogin.token,other));assert.equal(secondList.customers.length,0);
const secondCustomer=await ok(await req('/cloud/v1/customer-order/functions/api',{action:'customers.quick_create',name:'Independent demo customer'},secondLogin.token,other));assert.equal(secondCustomer.created,true);assert.equal(secondCustomer.customer.customer_id,cust.customer.customer_id);
assert.equal((await ok(await call('customer-order','customers.list'))).customers[0].name,'Hosted Test Customer');
console.log('PASS two isolated demo sessions with independent customer IDs, token isolation and cross-site denial');
// Additional no-sign-in v8 checks: admin exports and furnace baselines remain browser scoped.
const sys=await ok(await req('/suite/system'));assert.equal(sys.database,'available');
const exported=await ok(await req('/suite/export/customer-order/customers'));
const otherExport=await ok(await req('/suite/export/customer-order/customers',undefined,undefined,other));
assert.ok(exported.rows.some(x=>x.name==='Hosted Test Customer'));
assert.ok(otherExport.rows.some(x=>x.name==='Independent demo customer'));
assert.ok(!otherExport.rows.some(x=>x.name==='Hosted Test Customer'));
const counters=Object.fromEntries(['F1','F2','F3','F4'].map(k=>[k,{lining:10,patch:2}]));
assert.equal((await ok(await req('/suite/heat-baseline'))).configured,false);
assert.equal((await req('/suite/heat-baseline',{counters,evidence:'Fictional QA evidence',confirm:false})).status,400);
assert.equal((await ok(await req('/suite/heat-baseline',{counters,evidence:'Fictional QA evidence',confirm:true}))).ok,true);
assert.deepEqual((await ok(await req('/suite/heat-baseline'))).counters,counters);
assert.equal((await ok(await req('/suite/heat-baseline',undefined,undefined,other))).configured,false);
assert.equal((await req('/suite/system',undefined,undefined,{cookie:person.cookie+'; foundry_view=sales'})).status,200);
assert.equal((await req('/suite/export/customer-order/customers',undefined,undefined,{cookie:person.cookie+'; foundry_view=sales'})).status,200);
assert.equal((await req('/suite/heat-baseline',{counters,evidence:'Fictional QA evidence',confirm:true},undefined,{cookie:person.cookie+'; foundry_view=sales'})).status,200);
assert.equal((await req('/cloud/v1/customer-order/functions/api',{action:'auth.sso',token:secondToken},undefined,other)).status,409);
console.log('PASS anonymous v8 system health, scoped exports, baseline validation/isolation, role guards and single-use module handoff');

console.log('PASS all hosted backend smoke tests');
const op=async(path,method='GET',body,headers=person)=>worker.fetch(new Request(base+'/ops/'+path,{method,headers:{...headers,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
const getJSON=async(r,status=200)=>{const t=await r.text();assert.equal(r.status,status,t);return JSON.parse(t);};
const cfg=await getJSON(await op('config'));assert.equal(cfg.catalog.length,100);assert.equal(Object.keys(cfg.kinds).length,9);assert.equal(cfg.catalog[99].title,'Fragmented production evidence');
const rec=async(kind,data,reference='Test '+kind)=>getJSON(await op('records','POST',{kind,occurred_on:'2026-12-19',reference,data}),201);
const heat=await rec('heat',{furnace:'F1',grade:'FG260',charge:1100,tapped:1000,poured:850,good:680,energy:700,metal_cost:30000,energy_cost:5000,other_cost:4000,currency:'INR'});assert.equal(heat.metrics.metal_yield_pct,80);assert.equal(heat.metrics.energy_kwh_per_t_tapped,700);
assert.equal((await op('records','POST',{kind:'heat',occurred_on:'2026-12-19',reference:'Test heat',data:{furnace:'F1',grade:'FG260',charge:1100,tapped:1000}})).status,409);
const measurement=await rec('measurement',{stage:'Moulding',parameter:'Sample property',value:8,unit:'units',lower:2,upper:6,limit_ref:'Approved plant test specification'});assert.equal(measurement.flag,'Out of range');
assert.equal((await op('records','POST',{kind:'measurement',occurred_on:'2026-12-19',reference:'X',data:{stage:'Moulding',parameter:'x',value:3,unit:'u',lower:4}})).status,400);
const shift=await rec('shift',{asset:'Line A',shift:'Day',part:'Part 1',planned:480,downtime:60,cycle:60,total:350,good:315});assert.equal(shift.metrics.oee_pct,65.625);
const delay=await rec('delay',{process:'Pouring',cause:'Crane contention',minutes:15,notes:'No resource available'});
await rec('booking',{resource:'Crane A',department:'Moulding',start:'2026-12-19T10:00',end:'2026-12-19T11:00',state:'Confirmed'},'Order A');await rec('booking',{resource:'crane a',department:'Melting',start:'2026-12-19T10:30',end:'2026-12-19T11:30',state:'Planned'},'Order B');
const waste=await rec('waste',{stream:'Spent sand',process:'Shakeout',generated:500,reused:300,recycled:80,disposed:100});assert.equal(waste.metrics.unallocated_kg,20);assert.equal(waste.metrics.recovery_pct,76);
await rec('asset',{type:'Extraction / exhaust check',asset:'Fan 1',condition:'Attention required',notes:'Inspection finding'});
const cost=await rec('costing',{basis:'Actual lot',part:'P1',units:100,accepted:80,material:1000,energy:500,labour:400,outside:100,overhead:200,currency:'INR',unit_price:40});assert.equal(cost.metrics.total_cost,2200);assert.equal(cost.metrics.cost_per_saleable_unit,27.5);assert.equal(cost.metrics.estimated_margin,1000);
await rec('requirement',{customer:'Test customer',part:'P1 rev A',type:'Quality / inspection',requirement:'Review customer specification',state:'Pending review'});
const tcase={problem_id:1,title:'Investigate variation',reference:'Batch A',department:'Sand',severity:'High',assignee:'Test owner',due_date:'2020-01-01',status:'Open',description:'Sample observation'};const c=await getJSON(await op('cases','POST',tcase),201);assert.equal(c.revision,1);assert.equal((await op('cases/'+c.id,'PATCH',{...tcase,revision:1,status:'Closed'})).status,400);
const closed=await getJSON(await op('cases/'+c.id,'PATCH',{...tcase,revision:1,status:'Closed',root_cause:'Verified cause',corrective_action:'Completed action',verification:'Reviewer evidence'}));assert.equal(closed.revision,2);assert.equal((await op('cases/'+c.id,'PATCH',{...tcase,revision:1})).status,409);
const history=await getJSON(await op('cases/'+c.id+'/history'));assert.equal(history.history.length,2);
const updated=await getJSON(await op('records/'+measurement.id,'PATCH',{revision:1,occurred_on:measurement.occurred_on,reference:measurement.reference,data:{...measurement.data,value:5}}));assert.equal(updated.flag,'Within entered limits');assert.equal((await getJSON(await op('records/'+measurement.id+'/history'))).history.length,2);
sql.prepare("INSERT INTO d_m09_heats(demo_scope,id,heat_key,heat_no,date,status) VALUES (?,'heat-test','heat-TEST','HT-TEST','2026-12-19','held')").run(scope);
sql.prepare("INSERT INTO d_m05_materials(demo_scope,id,code,code_key,description,uom,category,reorder_level) VALUES (?,'mat-test','SAND','SAND','Sand','kg','raw',100)").run(scope);
const overview=await getJSON(await op('overview'));assert.ok(overview.checks.every(s=>!s.error),JSON.stringify(overview.checks.filter(s=>s.error)));assert.equal(overview.checks.find(s=>s.route==='booking').count,1);assert.equal(overview.checks.find(s=>s.label==='Asset checks needing attention').count,1);assert.equal(overview.checks.find(s=>s.route==='measurement').count,0);assert.equal(overview.checks.find(s=>s.label==='Held / rejected heats').count,1);assert.equal(overview.checks.find(s=>s.label==='Materials at or below reorder').count,1);assert.equal(overview.records.reduce((s,r)=>s+r.n,0),10);
assert.equal((await op('records?kind=measurement','GET',undefined,{'oai-authenticated-user-id':'other','oai-authenticated-user-email':'foreign@example.com'})).status,401);assert.equal((await op('overview','GET',undefined,{})).status,401);
console.log('Coverage:',JSON.stringify(Object.fromEntries(['Existing','Added','Assisted'].map(s=>[s,cfg.catalog.filter(x=>x.status===s).length]))));
console.log('PASS 100-problem catalogue, all nine ledgers, calculated heat yield/OEE/waste/cost, booking overlap, measurement validation, CAPA closure, revision history, live read checks and access isolation');

const legacy={cookie:person.cookie+'; foundry_view=sales'};
assert.equal((await ok(await req('/suite/me',undefined,undefined,legacy))).modules.length,18);
assert.equal((await req('/suite/view-as',{role:'sales'})).status,404);
assert.equal((await req('/suite/members')).status,404);
assert.equal((await call('customer-order','roles.save',{name:'Forbidden'})).status,403);
assert.equal((await call('customer-order','users.create',{name:'Forbidden'})).status,403);
assert.equal((await ok(await req('/suite/me'))).job.kinds.length,9);
console.log('PASS no-role workspace, disabled role management, legacy cookie ignored');
