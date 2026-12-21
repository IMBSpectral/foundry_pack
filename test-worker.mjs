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
const me=await ok(first);assert.equal(me.modules.length,18);assert.equal(me.demo,true);assert.equal(me.roles.length,27);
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
assert.equal((await req('/suite/system',undefined,undefined,{cookie:person.cookie+'; foundry_view=sales'})).status,403);
assert.equal((await req('/suite/export/customer-order/customers',undefined,undefined,{cookie:person.cookie+'; foundry_view=sales'})).status,403);
assert.equal((await req('/suite/heat-baseline',{counters,evidence:'Fictional QA evidence',confirm:true},undefined,{cookie:person.cookie+'; foundry_view=sales'})).status,403);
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
// Role-by-role authenticated journeys; use isolated in-memory DB only.
const as=key=>({...person,cookie:person.cookie+'; foundry_view='+key});
const roles=me.roles;
let roleBoots=0,denials=0;
for(const role of roles){
 const headers=as(role.key);
 const view=await ok(await req('/suite/me',undefined,undefined,headers));assert.equal(view.person.role,role.key);assert.ok(view.job.tasks.length>0);
 const cfg=await getJSON(await op('config','GET',undefined,headers));assert.deepEqual(Object.keys(cfg.kinds).sort(),view.job.kinds.slice().sort());
 const overview=await getJSON(await op('overview','GET',undefined,headers));assert.ok(overview.checks.every(x=>!x.error));
 for(const module of view.modules){
  const opened=await ok(await req('/suite/open/'+module.slug,{},undefined,headers));
  const heat=module.slug==='heat-production',path='/cloud/v1/'+module.slug+'/functions/'+(heat?'auth':'api');
  const token=decodeURIComponent(opened.url.split('#sso=')[1]);
  const login=await ok(await req(path,{action:heat?'sso':'auth.sso',token},undefined,headers));
  if(!heat){const b=await ok(await req(path,{action:'bootstrap'},login.token,headers));assert.equal(b.me.role,module.nativeRole,role.key+' '+module.slug);}
  else {const email=view.person.preview?'preview-'+role.key+'@foundry.invalid':'demo-admin@foundry.invalid';const r=await ok(await req('/cloud/v1/heat-production/rest/user_roles?email=eq.'+email,undefined,login.token,headers));assert.equal(r[0].role,module.nativeRole);}
  if(role.key!=='admin'){assert.equal((await req(path,{action:heat?'sso':'auth.sso',token},undefined,person)).status,403);assert.equal((await req(path,{action:'bootstrap'},login.token,person)).status,401);denials+=2;}
  roleBoots++;
 }
 const other=me.modules.find(m=>!view.modules.some(x=>x.slug===m.slug));if(other){assert.equal((await req('/suite/open/'+other.slug,{},undefined,headers)).status,403);assert.equal((await req('/modules/'+other.slug+'/index.html',undefined,undefined,headers)).status,403);assert.equal((await req('/suite/kpi/'+other.slug,undefined,undefined,headers)).status,403);denials+=3;}
 const missing=Object.keys((await getJSON(await op('config'))).kinds).find(k=>!view.job.kinds.includes(k));if(missing){assert.equal((await op('records?kind='+missing,'GET',undefined,headers)).status,403);denials++;}
 console.log('PASS role',role.label,view.modules.length+' assigned modules',view.job.kinds.length+' ledgers');
}
const salesHeaders=as('sales'),sales=await ok(await req('/suite/open/customer-order',{},undefined,salesHeaders)),st=decodeURIComponent(sales.url.split('#sso=')[1]),slogin=await ok(await req('/cloud/v1/customer-order/functions/api',{action:'auth.sso',token:st},undefined,salesHeaders));
const salesCustomer=await ok(await req('/cloud/v1/customer-order/functions/api',{action:'customers.quick_create',name:'Role test customer'},slogin.token,salesHeaders));assert.equal(salesCustomer.created,true);
assert.equal((await req('/cloud/v1/customer-order/functions/api',{action:'admin.roles',key:'admin'},slogin.token,salesHeaders)).status,403);
const salesCase=await getJSON(await op('cases','POST',{...tcase,title:'Sales case',department:'Finance'},salesHeaders),201);assert.equal(salesCase.department,'Sales');
assert.equal((await op('cases/'+salesCase.id+'/history','GET',undefined,as('maintenance'))).status,403);
assert.equal((await getJSON(await op('cases','GET',undefined,as('maintenance')))).cases.length,0);
assert.equal((await getJSON(await op('cases','GET',undefined,salesHeaders))).cases.length,1);
const staff={email:'employee@example.com',name:'Test employee',role:'sales',active:true};
await ok(await req('/suite/members',staff));
assert.equal((await ok(await req('/suite/members'))).members.length,1);
assert.equal((await ok(await req('/suite/members',undefined,undefined,other))).members.length,0);
await ok(await req('/suite/members',{...staff,role:'quality_inspector'}));
assert.equal((await ok(await req('/suite/members'))).members[0].role,'quality_inspector');
await ok(await req('/suite/members',{...staff,active:false}));
assert.equal((await ok(await req('/suite/members'))).members[0].active,0);
assert.equal((await req('/suite/members',undefined,undefined,salesHeaders)).status,403);
assert.equal((await getJSON(await op('overview','GET',undefined,other))).records.length,0);
assert.equal((await getJSON(await op('cases','GET',undefined,other))).cases.length,0);
assert.equal((await op('records/'+measurement.id+'/history','GET',undefined,other)).status,404);
console.log('PASS',roles.length,'job titles;',roleBoots,'role/module sign-ins;',denials,'cross-role denials; independent demo employee assignments and operational records.');
const roleSessions=new Map();
async function rc(role,slug,action,b={},expected=200){
 const h=as(role),k=role+'|'+slug;
 if(!roleSessions.has(k)){const o=await ok(await req('/suite/open/'+slug,{},undefined,h)),t=decodeURIComponent(o.url.split('#sso=')[1]);const ses=await ok(await req('/cloud/v1/'+slug+'/functions/api',{action:'auth.sso',token:t},undefined,h));roleSessions.set(k,ses.token);}
 const res=await req('/cloud/v1/'+slug+'/functions/api',{action,...b},roleSessions.get(k),h);
 const out=await res.text();assert.equal(res.status,expected,slug+' '+action+': '+out);console.log('FLOW PASS',role,slug,action,expected);return JSON.parse(out);
}
const date=new Date(Date.now()-7*3600000).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const part='QA-CAST-001', pat='QA-PAT-001',grade='QA-FG260',customer=salesCustomer.customer.customer_id;
await rc('engineering','product-engineering','materials.save',{code:grade,family:'Grey iron',description:'QA grade',chemistry:{C:{min:3,max:4}}});
await rc('engineering','product-engineering','parts.create',{part_no:part,data:{description:'QA pump housing',material_code:grade,net_wt:8,gross_wt:10,route:['moulding','core','melting','pouring','shakeout','fettling','heat_treatment','machining','final_inspection','packing_dispatch'].map(op=>({op}))}});
await rc('engineering','product-engineering','parts.approve',{part_no:part},403);
await rc('engineering_manager','product-engineering','parts.approve',{part_no:part});
await rc('engineering','pattern-tooling','patterns.create',{code:pat,data:{description:'QA two cavity',flask_size:'600x500',layout:[{part_no:part,cavities:2}],life_limit:10000}});
await rc('engineering_manager','pattern-tooling','patterns.approve',{code:pat});
const order=await rc('sales','customer-order','orders.create',{customer_id:customer,po_no:'QA-PO-001',lines:[{part_no:part,qty:20,due_date:'2027-01-15'}]});
const salesQueue=await ok(await req('/suite/work-queue',undefined,undefined,as('sales')));
assert.ok(salesQueue.queues.every(q=>['customer-order','product-engineering','dispatch'].includes(q.slug)));
const draftQueue=salesQueue.queues.find(q=>q.slug==='customer-order');assert.equal(draftQueue.count,1);assert.equal(draftQueue.items[0].path,'orders/'+order.order_id);
assert.equal((await rc('planner','production-planning','demand.sales_preview')).lines.length,0);

await rc('sales','customer-order','orders.approve',{order_id:order.order_id},403);
await rc('sales_manager','customer-order','orders.approve',{order_id:order.order_id});
await rc('planner','production-planning','masters.sync',{});
const salesPreview=await rc('planner','production-planning','demand.sales_preview');
const source=salesPreview.lines.find(l=>l.order_id===order.order_id);
assert.equal(source.state,'ready');assert.equal(source.qty,20);assert.equal(source.part_no,part);
assert.equal((await rc('planner','production-planning','demand.sales_import',{ids:[source.id]})).added,1);
assert.equal((await rc('planner','production-planning','demand.sales_import',{ids:[source.id]})).added,0);
const imported=(await rc('planner','production-planning','demand.list')).demand.find(d=>d.id===source.id);assert.equal(imported.source,'sales');assert.equal(imported.qty,20);
const plannerQueue=await ok(await req('/suite/work-queue',undefined,undefined,as('planner')));
assert.equal(plannerQueue.queues.find(q=>q.label==='Demand waiting for production orders').count,1);
assert.ok(plannerQueue.queues.every(q=>q.count!==null));
const anotherQueue=await ok(await req('/suite/work-queue',undefined,undefined,other));assert.ok(anotherQueue.queues.every(q=>q.count===0));
const prod=await rc('planner','production-planning','orders.create',{demand_id:imported.id,part_no:imported.part_no,qty:imported.qty,due_date:imported.due_date,customer:imported.customer,pattern_code:pat,note:imported.note});
assert.equal((await rc('planner','production-planning','demand.list',{status:'ordered'})).demand.find(d=>d.id===source.id).order_id,prod.order_id);
console.log('PASS approved order imported once, linked production order, role queue and browser data isolation');
console.log('PRODUCTION ORDER',prod);
const heatNo='QA-HEAT-001';
await rc('lab_chemist','metallurgy-lab','tests.save',{date,heat_no:heatNo,furnace:'F1',grade,sample_type:'final',chemistry:{C:3.5},temp_c:1400});
await rc('lab_manager','metallurgy-lab','heats.decide',{date,heat_no:heatNo,to:'approved',reason:'QA test results'});
await rc('pouring_supervisor','pouring','patterns.sync',{});
const pour=await rc('pouring_supervisor','pouring','pours.save',{date,heat_no:heatNo,furnace:'F1',grade,tapped_kg:250,pattern_code:pat,moulds_poured:10,temp_c:1380,metal_kg:220});
console.log('POUR',pour);
assert.equal((await ok(await req('/suite/work-queue',undefined,undefined,as('finishing_operator')))).queues.find(q=>q.label==='Pour records without recovery records').count,1);
const got=await rc('finishing_operator','shakeout-recovery','lots.create',{pour_id:pour.pour_id,lines:[{part_no:part,recovered_pieces:20,rejects:[]} ]});
const lot=got.lot_ids[0];
const finishQueue=(await ok(await req('/suite/work-queue',undefined,undefined,as('finishing_operator')))).queues;
assert.equal(finishQueue.find(q=>q.label==='Pour records without recovery records').count,0);assert.equal(finishQueue.find(q=>q.slug==='fettling'&&q.label.startsWith('Recovered lots')).count,1);
await rc('finishing_operator','fettling','records.create',{lot_id:lot,pieces_in:21,cleaned_pieces:21,operations:['Grinding']},400);
await rc('finishing_operator','fettling','records.create',{lot_id:lot,pieces_in:20,cleaned_pieces:20,operations:['Grinding']});
const batch=await rc('treatment_operator','heat-treatment','batches.save',{furnace:'HT-1',cycle:'ANN-900',lots:[{lot_id:lot,part_no:part,pieces:20}]});
console.log('BATCH',batch);
await rc('treatment_operator','heat-treatment','batches.complete',{batch_id:batch.batch_id,status:'done',start:date+'T08:00',end:date+'T10:00',actual_temp_c:900,actual_soak_min:120,operator:'QA operator'});
const inspect=await rc('quality_inspector','quality','inspections.save',{lot_id:lot,stage:'after_treatment',pieces_inspected:20,accepted:20,rejected:0,rework:0,disposition:'accepted'});
console.log('INSPECT',inspect);
await rc('quality_inspector','quality','inspections.release',{inspection_id:inspect.inspection_id},403);
await rc('quality_manager','quality','inspections.release',{inspection_id:inspect.inspection_id});
const job=await rc('machining_operator','machining','jobs.create',{lot_id:lot,part_no:part,mode:'inhouse',pieces_in:20,machine:'CNC-1',operation:'Turning'});
await rc('machining_operator','machining','jobs.complete',{job_id:job.job_id,machined_ok:20,rejected:0});
const final=await rc('quality_inspector','quality','inspections.save',{lot_id:lot,stage:'final',pieces_inspected:20,accepted:20,rejected:0,rework:0,disposition:'accepted'});
await rc('quality_manager','quality','inspections.release',{inspection_id:final.inspection_id});
const shipQueue=(await ok(await req('/suite/work-queue',undefined,undefined,as('dispatch')))).queues;
assert.equal(shipQueue.find(q=>q.label.startsWith('Released final inspections')).count,1);
const fg=await rc('dispatch','dispatch','fg.receive',{inspection_id:final.inspection_id,pieces:20,location:'FG store A'});
console.log('FG',fg);
assert.equal((await ok(await req('/suite/work-queue',undefined,undefined,as('dispatch')))).queues.find(q=>q.label.startsWith('Released final inspections')).count,0);
console.log('PASS upstream-to-downstream queue updates for pours, recovered lots and released inspections');
const dn=await rc('dispatch','dispatch','dispatch.create',{customer_id:customer,vehicle_no:'QA01TEST',invoice_no:'QA-INV-01',invoice_date:date});
console.log('DN',dn);
await rc('dispatch','dispatch','line.save',{dispatch_id:dn.dispatch_id,order_id:order.order_id,order_line:1,part_no:part,pieces:20,picks:[{fg_lot_id:fg.fg_lot_id,pieces:20}]});
await rc('dispatch','dispatch','dispatch.confirm',{dispatch_id:dn.dispatch_id});
await rc('sales','customer-order','dispatch.sync',{});
const confirmed=await rc('sales','customer-order','orders.get',{order_id:order.order_id});
console.log('CONFIRMED ORDER',JSON.stringify(confirmed).slice(0,1000));
assert.equal(confirmed.order.lines[0].dispatched,20);assert.equal(confirmed.order.lines[0].balance,0);
const completedSales=await rc('planner','production-planning','demand.sales_preview');
assert.ok(!completedSales.lines.some(l=>l.order_id===order.order_id));
assert.ok(completedSales.prior.some(l=>l.id===source.id));
console.log('PASS dispatched sales line is not imported again; existing demand remains for review');

const wip=await rc('quality_inspector','wip-traceability','lots.get',{lot_id:lot});assert.equal(wip.known,true);console.log('WIP genealogy',JSON.stringify(wip.genealogy).slice(0,400));
const mat='QA-SCRAP';
await rc('stores','stores','materials.save',{code:mat,description:'QA scrap',uom:'kg',category:'scrap',reorder_level:100});
await rc('stores_manager','stores','suppliers.save',{code:'QA-SUP',name:'QA Supplier',approved:true,materials:[mat]});
const pr=await rc('stores','stores','pr.save',{material_code:mat,qty:500,department:'Melting'});
await rc('stores_manager','stores','pr.decide',{pr_id:pr.pr_id,to:'approved'});
const po=await rc('stores','stores','po.save',{supplier_code:'QA-SUP',lines:[{material_code:mat,qty:500,rate:30,pr_id:pr.pr_id}]});
await rc('stores_manager','stores','po.decide',{po_id:po.po_id,to:'approved'});
const grn=await rc('stores','stores','grn.create',{po_id:po.po_id,lines:[{material_code:mat,qty:500,supplier_lot:'QA-B1'}]});
const gr=await rc('stores','stores','grn.get',{grn_id:grn.grn_id});await rc('stores','stores','batches.inspect',{batch_id:gr.batches[0].batch_id,accepted:500,rejected:0});
await rc('stores','stores','issues.create',{material_code:mat,qty:250,issued_to:'Melting',ref:prod.order_id});
const stock=await rc('stores','stores','materials.get',{code:mat});assert.equal(stock.on_hand,250);
await rc('stores','stores','issues.create',{material_code:mat,qty:300,issued_to:'Melting'},400);
await rc('production_manager','core-shop','boxes.save',{code:'QA-CORE',description:'QA core box',parts:[{part_no:part,cores_per_piece:1}],cores_per_box:2,process:'Cold-box'});
await rc('core_operator','core-shop','batches.save',{core_box:'QA-CORE',part_no:part,made:24,ok:24,rejected:0,shift:'A'});
const assetQ=await rc('maintenance_manager','maintenance','assets.save',{name:'QA furnace',type:'furnace',location:'Melting shop'});
const bd=await rc('maintenance','maintenance','bd.open',{asset_id:assetQ.asset_id,start:date+'T08:00',cause:'Mechanical',description:'QA breakdown'});
await rc('maintenance','maintenance','bd.close',{bd_id:bd.bd_id,end:date+'T09:00',action_taken:'QA test repair'});
const mould=await rc('mould_operator','mould-production','bootstrap');
const partsM=await rc('production_manager','mould-production','shifts.list');
const uid=partsM.users.find(u=>u.role==='operator'&&u.name==='Preview Moulding Operator')?.uid;assert.ok(uid);
const hour=new Date(Date.now()+330*60000).getUTCHours();
const slot=(hour-7+24)%24-1;const hslot=slot<0?23:slot,shiftName=hslot<12?'A':'B';const mouldDate=slot<0?new Date(Date.now()-31*3600000).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}):date;
await rc('production_manager','mould-production','shifts.set',{uid,shift:shiftName});
await rc('production_manager','mould-production','entry.save',{date:mouldDate,slot:hslot,moulds:10,stop_min:0,part_no:part,part_name:'QA housing',reason:'QA ten moulds'});
const heatHdr=as('melting_supervisor'),heatOpen=await ok(await req('/suite/open/heat-production',{},undefined,heatHdr));
const ht=await ok(await req('/cloud/v1/heat-production/functions/auth',{action:'sso',token:decodeURIComponent(heatOpen.url.split('#sso=')[1])},undefined,heatHdr));
const fixedNow=Math.floor((Date.now()+330*60000)/3600000)*3600000+15*60000-330*60000;
const heatStamp=new Date(fixedNow+330*60000-3600000).toISOString().slice(0,13)+':00';
const meltRow={ts:heatStamp,furnace:'F1',heat_code:'QA-MELT',part_no:part,heats:1,hours:1,moulds:10,stop_min:0,reason:'',note:'Test heat'};
const hourSave=(body,token=ht.token,hdr=heatHdr)=>req('/cloud/v1/heat-production/functions/hour-entry',body,token,hdr);
assert.equal((await req('/cloud/v1/heat-production/rest/heat_entries',{id:crypto.randomUUID(),...meltRow},ht.token,heatHdr)).status,403);
assert.equal((await hourSave({stamp:heatStamp,expectedIds:[],entries:[meltRow]})).status,403);
console.log('PASS direct supervisor heat writes and unassigned shift denied');

// Live UI regression found during role-driven UAT: a manager could see Shifts
// but the API blocked the list. The supervisor must still be denied all-user access.
const heatManagerHeaders=as('production_manager');
const heatManagerOpen=await ok(await req('/suite/open/heat-production',{},undefined,heatManagerHeaders));
const heatManagerSession=await ok(await req('/cloud/v1/heat-production/functions/auth',{action:'sso',token:decodeURIComponent(heatManagerOpen.url.split('#sso=')[1])},undefined,heatManagerHeaders));
const heatManagerToken=heatManagerSession.token;
const heatRoles=await ok(await req('/cloud/v1/heat-production/rest/user_roles',undefined,heatManagerToken,heatManagerHeaders));
const supervisor=heatRoles.find(r=>r.email==='preview-melting_supervisor@foundry.invalid');
assert.ok(supervisor);
const shiftRows=await ok(await req('/cloud/v1/heat-production/rest/user_shifts',undefined,heatManagerToken,heatManagerHeaders));
assert.ok(Array.isArray(shiftRows));
const newShift=await ok(await req('/cloud/v1/heat-production/rest/user_shifts',{email:supervisor.email,shift:'A'},heatManagerToken,heatManagerHeaders));
const shiftId=newShift[0].id;
assert.equal(newShift[0].shift,'A');
assert.equal((await req('/cloud/v1/heat-production/rest/user_shifts',{email:supervisor.email,shift:'B'},heatManagerToken,heatManagerHeaders)).status,409);
assert.equal((await req('/cloud/v1/heat-production/rest/user_shifts',{email:supervisor.email,shift:'INVALID'},heatManagerToken,heatManagerHeaders)).status,400);
const patchShift=await worker.fetch(new Request(base+'/cloud/v1/heat-production/rest/user_shifts?id=eq.'+shiftId,{method:'PATCH',headers:{...heatManagerHeaders,apikey:'hosted-site',authorization:'Bearer '+heatManagerToken,'content-type':'application/json'},body:JSON.stringify({shift:'B'})}),env);
assert.equal(patchShift.status,200);
assert.equal((await ok(await req('/cloud/v1/heat-production/rest/user_shifts?email=eq.'+supervisor.email,undefined,ht.token,heatHdr)))[0].shift,'B');
assert.equal((await req('/cloud/v1/heat-production/rest/user_roles',undefined,ht.token,heatHdr)).status,403);
assert.equal((await req('/cloud/v1/heat-production/rest/user_shifts',undefined,ht.token,heatHdr)).status,403);
assert.equal((await req('/cloud/v1/heat-production/rest/user_roles',{email:'fake@foundry.invalid',role:'admin'},heatManagerToken,heatManagerHeaders)).status,403);
console.log('PASS manager shift list/create/update, duplicate and invalid shift denial, supervisor isolation and role escalation denial');
// Actual hourly entry and correction, with deterministic plant clock and shift.
const originalNow=Date.now;
try{
 Date.now=()=>fixedNow;
 const shift=(Number(heatStamp.slice(11,13))+17)%24<12?'A':'B';
 const setShift=async sh=>worker.fetch(new Request(base+'/cloud/v1/heat-production/rest/user_shifts?id=eq.'+shiftId,{method:'PATCH',headers:{...heatManagerHeaders,apikey:'hosted-site',authorization:'Bearer '+heatManagerToken,'content-type':'application/json'},body:JSON.stringify({shift:sh})}),env);
 assert.equal((await setShift(shift==='A'?'B':'A')).status,200);
 assert.equal((await hourSave({stamp:heatStamp,expectedIds:[],entries:[meltRow]})).status,403);
 assert.equal((await setShift(shift)).status,200);
 const payload={stamp:heatStamp,expectedIds:[],entries:[meltRow]};
 for(const [label,body] of [
  ['bad furnace',{...payload,entries:[{...meltRow,furnace:'F5'}]}],
  ['bad heat count',{...payload,entries:[{...meltRow,heats:2}]}],
  ['missing note',{...payload,entries:[{...meltRow,note:''}]}],
  ['negative mould quantity',{...payload,entries:[{...meltRow,moulds:-1}]}],
  ['same-section pair',{...payload,entries:[meltRow,{...meltRow,furnace:'F2'}]}],
  ['missing stoppage reason',{...payload,entries:[{...meltRow,heats:0,heat_code:''}]}],
 ]){assert.equal((await hourSave(body)).status,400,label);}
 const future=new Date(fixedNow+330*60000+3600000).toISOString().slice(0,13)+':00';
 assert.equal((await hourSave({stamp:future,expectedIds:[],entries:[{...meltRow,ts:future}]})).status,400);
 const entry=await ok(await hourSave(payload));assert.equal(entry.entries.length,1);
 const current=await ok(await req('/cloud/v1/heat-production/rest/heat_entries',undefined,ht.token,heatHdr));assert.ok(current.some(e=>e.heat_code==='QA-MELT'&&e.moulds===10));
 assert.equal((await hourSave(payload)).status,409);
 const amend={stamp:heatStamp,expectedIds:entry.entries.map(r=>r.id),entries:[{...meltRow,moulds:9,note:'Corrected mould count'},{...meltRow,furnace:'F3',heat_code:'QA-MELT-2',moulds:1}]};
 const saved=await ok(await hourSave(amend));assert.equal(saved.entries.length,2);
 const reread=await ok(await req('/cloud/v1/heat-production/rest/heat_entries',undefined,ht.token,heatHdr));assert.equal(reread.filter(r=>r.ts===heatStamp).length,2);assert.equal(reread.find(r=>r.id===saved.entries[0].id).moulds,9);assert.ok(!reread.some(r=>r.id===entry.entries[0].id));
 const later=fixedNow+20*60000;Date.now=()=>later;
 assert.equal((await hourSave({...amend,expectedIds:saved.entries.map(r=>r.id)})).status,403);
 const manager=await ok(await hourSave({...amend,expectedIds:saved.entries.map(r=>r.id)},heatManagerToken,heatManagerHeaders));assert.equal(manager.entries.length,2);
 console.log('PASS melting supervisor hourly create/correction, atomic two-row persistence, stale edit, invalid inputs, future slot, wrong shift, locked slot and manager correction');
} finally {Date.now=originalNow;}
const feed=await ok(await req('/cloud/v1/heat-production/functions/part-moulds',undefined,ht.token,heatHdr));
assert.ok(feed.parts.some(p=>p.part_no===part&&p.total_moulds===10));
console.log('PASS live-style authenticated Mould Production to Melting feed: 10 moulds for '+part);

if(process.env.FOUNDRY_RELEASE_QA==='1'){
 const {nativeQA}=await import('./test-native.mjs');
 await nativeQA({req,call,rc,worker,env,base,person,sessions,date,mouldDate,hslot,part,ht,heatHdr,heatManagerToken,heatManagerHeaders,as});
 const {extendedQA}=await import('./test-release.mjs');
 const release=await extendedQA({req,ok,call,rc,worker,env,base,person,sessions,sql,scope,date,part,pat,grade,customer,order,prod,pour,lot,batch,inspect,job,final,fg,dn,mat,pr,po,grn,gr,assetQ,bd,as,heatManagerToken,heatManagerHeaders,ht,heatHdr});
 if(release.failCount)process.exitCode=1;
}
