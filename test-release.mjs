// Extended release acceptance checks. Entirely isolated, fictional data. The
// baseline worker suite supplies the already-completed 20-piece test order.
import assert from 'node:assert/strict';
import fs from 'node:fs';
export async function extendedQA({req,ok,call,rc,worker,env,base,person,sessions,sql,scope,date,part,pat,grade,customer,order,prod,pour,lot,batch,inspect,job,final,fg,dn,mat,pr,po,grn,gr,assetQ,bd,as,heatManagerToken,heatManagerHeaders,ht,heatHdr}){
const results=[]; const pos=new Set(),negative=new Set();
const approvalRoles={'customer-order/orders.approve':'sales_manager','product-engineering/parts.approve':'engineering_manager','pattern-tooling/patterns.approve':'engineering_manager','production-planning/plans.approve':'production_manager','quality/inspections.release':'quality_manager','dispatch/adjust.approve':'dispatch_manager'};
const roleTokens={};
async function roleRequest(s,a,b,role){
 const h=as(role), key=role+'/'+s;
 if(!roleTokens[key]){
  const op=await ok(await req('/suite/open/'+s,{},undefined,h));
  roleTokens[key]=(await ok(await req('/cloud/v1/'+s+'/functions/api',{action:'auth.sso',token:decodeURIComponent(op.url.split('#sso=')[1])},undefined,h))).token;
 }
 return req('/cloud/v1/'+s+'/functions/api',{...b,action:a},roleTokens[key],h);
}
const T=async(s,a,b={},expect=200,verify=null)=>{
 let status=0,out;
 try{
 const role=approvalRoles[s+'/'+a];const r=role?await roleRequest(s,a,b,role):await call(s,a,b);status=r.status;out=await r.json();
 assert.ok((Array.isArray(expect)?expect:[expect]).includes(status),JSON.stringify(out));
 if(verify)verify(out);
 (status===200?pos:negative).add(s+'/'+a);
 results.push({module:s,action:a,expected:expect,actual:status,result:'PASS',detail:status===200?'Accepted and returned JSON':out.error||'Expected denial'});
 }catch(e){results.push({module:s,action:a,expected:expect,actual:status,result:'FAIL',detail:String(e.message).slice(0,320)});console.log('EXT FAIL',s,a,status,String(e.message).slice(0,170));}
 return out??{};
};
const qa='Release QA: fictional test', due='2027-02-10';
const by=(table,where='',...p)=>sql.prepare('SELECT * FROM d_'+table+' WHERE demo_scope=?'+(where?' AND '+where:'')).all(scope,...p.map(x=>x??null));
const recId=(module,table,where='',...p)=>{
 const m=JSON.parse(fs.readFileSync('worker/specs.json'))[module];return by(m.prefix+table,where,...p)[0]?.id;
};
const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const prev=plus(date,-1),next=plus(date,1);
const S='customer-order',E='product-engineering',P='pattern-tooling',PL='production-planning',ST='stores',C='core-shop',L='metallurgy-lab',PO='pouring',R='shakeout-recovery',F='fettling',H='heat-treatment',Q='quality',M='machining',W='wip-traceability',D='dispatch',MA='maintenance',MO='mould-production';
const row={description:'QA spare test casting',material_code:grade,net_wt:8,gross_wt:10,route:[{op:'moulding'},{op:'pouring'},{op:'shakeout'},{op:'fettling'},{op:'heat_treatment'},{op:'machining'},{op:'final_inspection'},{op:'packing_dispatch'}]};
const p2='QA-SPARE-002',pat2='QA-PAT-002';
const c2=await T(S,'customers.save',{data:{code:'QA-002',name:'Fictional Release Test Customer',status:'active',billing_address:'Demo address',shipping_address:'Demo address',notes:qa,contacts:[]}});
await T(S,'customers.get',{customer_id:c2.customer_id},200,x=>assert.equal(x.customer.name,'Fictional Release Test Customer'));
await T(S,'customers.save',{customer_id:c2.customer_id,data:{code:'QA-002',name:'Fictional Release Test Customer Updated',status:'active',contacts:[]}});
await T(S,'customers.quick_create',{name:'QA release quick customer'});await T(S,'customers.quick_create',{name:'  '},400);
await T(S,'parts.sync');
const sdata={customer_id:c2.customer_id,po_no:'QA-EXT-ORDER',lines:[{part_no:part,qty:10,price:1500,due_date:due}]};
const so=await T(S,'orders.create',sdata);
await T(S,'orders.create',{...sdata,po_no:'QA-NEG-ORDER',lines:[{part_no:part,qty:0,due_date:due}]},400);
await T(S,'orders.approve',{order_id:so.order_id});
await T(S,'schedule.save',{order_id:so.order_id,line:1,entries:[{date:due,qty:11}]},400);
await T(S,'schedule.save',{order_id:so.order_id,line:1,entries:[{date:'2027-02-09',qty:4},{date:due,qty:6}]});
await T(S,'orders.propose',{...sdata,order_id:so.order_id,note:qa,lines:[{part_no:part,qty:12,price:1500,due_date:due}]});
await T(S,'orders.reject',{order_id:so.order_id,note:qa});
await T(S,'orders.propose',{...sdata,order_id:so.order_id,note:qa,lines:[{part_no:part,qty:12,price:1500,due_date:due}]});
await T(S,'orders.discard',{order_id:so.order_id});
await T(S,'orders.close',{order_id:so.order_id,note:qa});
await T(S,'orders.reopen',{order_id:so.order_id,note:qa});
await T(S,'orders.cancel',{order_id:so.order_id,note:qa});
await T(S,'orders.cancel',{order_id:order.order_id,note:qa},400);
await T(S,'orders.import',{csv:'customer,po_no,part_no,qty,due_date\n'+c2.customer_id+',QA-CSV,'+part+',5,'+due,dry_run:true});
await T(E,'parts.create',{part_no:p2,data:row});
await T(E,'parts.create',{part_no:p2,data:row},400);
await T(E,'parts.approve',{part_no:p2});
await T(E,'parts.propose',{part_no:p2,data:{...row,description:row.description+' revised'},note:qa});
await T(E,'parts.reject',{part_no:p2,note:qa});
await T(E,'parts.propose',{part_no:p2,data:{...row,description:row.description+' revised again'},note:qa});
await T(E,'parts.discard',{part_no:p2});
await T(E,'parts.obsolete',{part_no:p2,note:qa});
await T(E,'parts.reinstate',{part_no:p2});
await T(E,'parts.import',{rows:[{part_no:'QA-IMP-01',description:'QA imported part',material_code:grade},{part_no:p2,description:'duplicate'},{part_no:''}]});
await T(E,'drawings.add',{part_no:p2,drawing_no:'QA-DRAW',rev:'A',title:qa,url:'https://example.invalid/drawing'});
await T(E,'drawings.add',{part_no:p2,drawing_no:'QA-DRAW',rev:'A'},400);
await T(E,'drawings.add',{part_no:p2,drawing_no:'QA-DRAW',rev:'B',title:qa});
await T(E,'drawings.remove',{id:recId(E,'drawings','drawing_no=? AND rev=?','QA-DRAW','B')});
await T(E,'customers.save',{part_no:p2,customer_code:'QA-002',customer_name:'QA customer',customer_part_no:'EXT-PART-QA'});
await T(E,'customers.remove',{id:recId(E,'customer_parts','customer_code=?','QA-002')});
const pt={description:'QA extra pattern',flask_size:'600x500',layout:[{part_no:p2,cavities:2}],life_limit:10000};
await T(P,'parts.sync');await T(P,'patterns.create',{code:pat2,data:pt});await T(P,'patterns.approve',{code:pat2});
await T(P,'patterns.propose',{code:pat2,data:{...pt,description:'Revised QA'},note:qa});await T(P,'patterns.reject',{code:pat2,note:qa});
await T(P,'patterns.propose',{code:pat2,data:{...pt,description:'Discarded QA'},note:qa});await T(P,'patterns.discard',{code:pat2});
await T(P,'patterns.info',{code:pat2,location:'',condition:'good'});await T(P,'tooling.log',{code:pat2,kind:'cycles',cycles:25,note:qa});
await T(P,'tooling.log',{code:pat2,kind:'cycles',cycles:-1000,note:qa},400);
await T(P,'patterns.retire',{code:pat2,note:qa});await T(P,'patterns.reinstate',{code:pat2,note:qa});
await T(PL,'masters.sync'); const demandData={customer:'QA customer',part_no:p2,qty:12,due_date:due,note:qa};
const dem=await T(PL,'demand.create',demandData);await T(PL,'demand.update',{id:dem.id,...demandData,qty:14});
const porder=await T(PL,'orders.create',{demand_id:dem.id,part_no:p2,qty:14,pattern_code:pat2,customer:'QA customer',due_date:due});
await T(PL,'orders.update',{order_id:porder.order_id,qty:14,pattern_code:pat2,customer:'QA customer',due_date:due,priority:'high',note:qa});
await T(PL,'orders.priority',{order_id:porder.order_id,priority:'urgent',sort_order:1});
await T(PL,'plans.save',{week:due,lines:[{date:due,shift:'A',order_id:porder.order_id,moulds:7}],remarks:qa});
await T(PL,'plans.approve',{week:due});await T(PL,'plans.save',{week:due,lines:[{date:due,shift:'A',order_id:porder.order_id,moulds:6}],remarks:'QA amendment'});await T(PL,'plans.reject',{week:due,note:qa});
await T(PL,'plans.save',{week:due,lines:[{date:due,shift:'A',order_id:porder.order_id,moulds:5}],remarks:'QA discard'});await T(PL,'plans.discard',{week:due});
await T(PL,'orders.status',{order_id:porder.order_id,status:'done'});await T(PL,'orders.status',{order_id:porder.order_id,status:'open'});await T(PL,'orders.status',{order_id:porder.order_id,status:'cancelled',note:qa});await T(PL,'demand.cancel',{id:dem.id,note:qa});
await T(PL,'demand.import',{csv:'customer,part_no,qty,due_date\nQA Customer,'+part+',6,'+due,dry:true});
await T(ST,'grades.sync');await T(ST,'stock.adjust',{batch_id:gr.batches[0].batch_id,counted:245,note:qa});
const issue=await T(ST,'issues.create',{material_code:mat,qty:10,issued_to:'Other',ref:qa});
await T(ST,'issues.cancel',{issue_id:issue.issue_id,note:qa});
await T(ST,'issues.suggest',{material_code:mat,qty:5});
const pr2=await T(ST,'pr.save',{material_code:mat,qty:50,department:'Other'});await T(ST,'pr.decide',{pr_id:pr2.pr_id,to:'rejected',note:qa});
await T(C,'parts.sync');await T(C,'patterns.sync');const core=await T(C,'batches.save',{core_box:'QA-CORE',part_no:part,made:10,ok:9,rejected:1,rejects:[{reason:'Other',qty:1}],shift:'A'});
const coreId=recId(C,'core_batches','batch_id=?',core.batch_id);
await T(C,'moves.save',{kind:'issue',core_box:'QA-CORE',part_no:part,pattern_code:pat,qty:5,note:qa});
await T(C,'moves.save',{kind:'issue',core_box:'QA-CORE',part_no:part,pattern_code:pat,qty:999999,note:qa},400);
const mv=recId(C,'core_moves','qty=?',5);await T(C,'moves.remove',{id:mv,note:qa});
await T(C,'batches.remove',{id:coreId,note:qa});
await T(C,'plan.save',{date:due,part_no:part,pattern_code:pat,moulds:5,pieces_per_mould:2,note:qa});
await T(C,'plan.remove',{id:recId(C,'typed_plan','date=?',due)});
await T(L,'materials.sync');
const h2='QA-EXT-HEAT';
const t2=await T(L,'tests.save',{date,heat_no:h2,furnace:'F2',grade,sample_type:'final',chemistry:{C:3.5},temp_c:1400});
await T(L,'heats.update',{date,heat_no:h2,furnace:'F2',grade});
await T(L,'corrections.save',{test_id:t2.test_id,material:'QA addition',qty_kg:1,note:qa});
await T(L,'corrections.remove',{id:recId(L,'corrections','test_id=?',t2.test_id)});
await T(L,'mech.save',{date,heat_no:h2,test_ref:'QA-MECH',tensile_mpa:300,yield_mpa:240,hardness:200});
await T(L,'mech.save',{date,heat_no:h2,tensile_mpa:100,yield_mpa:200},400);
await T(L,'mech.remove',{id:recId(L,'mech_tests','test_ref=?','QA-MECH'),note:qa});
await T(L,'equipment.save',{code:'QA-SPEC',name:'QA spectrometer',kind:'Spectrometer',last_cal:prev,cal_due:due,status:'in_use'});
await T(L,'equipment.save',{code:'QA-BAD',name:'Bad calendar',last_cal:date,cal_due:prev},400);
const discardedSample=await T(L,'tests.save',{date,heat_no:'QA-DELETE-HEAT',furnace:'F2',grade,sample_type:'final',chemistry:{C:3.5},temp_c:1400});
await T(L,'tests.remove',{id:recId(L,'tests','test_id=?',discardedSample.test_id),note:qa});
await T(L,'heats.decide',{date,heat_no:h2,to:'approved',reason:qa});
await T(PO,'patterns.sync');await T(PO,'schedule.save',{date:due,pattern_code:pat,moulds_planned:4,note:qa});
await T(PO,'schedule.remove',{id:recId(PO,'pour_schedule','date=?',due)});
await T(PO,'alloc.save',{date,heat_no:h2,furnace:'F2',grade,tapped_kg:250,pattern_code:pat,moulds:6,note:qa});
await T(PO,'alloc.remove',{id:recId(PO,'allocations','pattern_code=?',pat)});
const pour2=await T(PO,'pours.save',{date,heat_no:h2,furnace:'F2',grade,tapped_kg:250,pattern_code:pat,moulds_poured:6,temp_c:1380,metal_kg:120});
await T(PO,'exceptions.save',{date,heat_no:h2,furnace:'F2',grade,reason:'Other',moulds_affected:1,note:qa});
await T(PO,'exceptions.remove',{id:recId(PO,'pour_exceptions','reason=?','Other')});
const removedPour=await T(PO,'pours.save',{date,heat_no:h2,furnace:'F2',grade,tapped_kg:250,pattern_code:pat,moulds_poured:1,temp_c:1380,metal_kg:20});
const disposable=await T(R,'lots.create',{pour_id:removedPour.pour_id,lines:[{part_no:part,recovered_pieces:2,rejects:[]}]});
await T(R,'lots.remove',{lot_id:disposable.lot_ids?.[0],note:qa});
await T(PO,'pours.remove',{id:recId(PO,'pours','pour_id=?',removedPour.pour_id),note:qa});
await T(PO,'heats.update',{date,heat_no:h2,furnace:'F2',grade,tapped_kg:250});
await T(PO,'heats.close',{date,heat_no:h2,note:qa});await T(PO,'heats.reopen',{date,heat_no:h2,note:qa});
const lr=await T(R,'lots.create',{pour_id:pour2.pour_id,lines:[{part_no:part,recovered_pieces:11,rejects:[]}]});
const l2=lr.lot_ids?.[0];await T(R,'lots.update',{lot_id:l2,recovered_pieces:10,rejects:[],operator:'QA operator'});
await T(R,'lots.close',{lot_id:l2,note:qa});await T(R,'lots.reopen',{lot_id:l2,note:qa});
const fr=await T(F,'records.create',{lot_id:l2,pieces_in:5,cleaned_pieces:4,operations:['Grinding'],notes:qa});
await T(F,'records.get',{record_id:fr.record_id});
await T(F,'records.update',{record_id:fr.record_id,pieces_in:5,cleaned_pieces:5,operations:['Grinding'],notes:qa});
await T(F,'records.remove',{record_id:fr.record_id,note:qa});
const fr2=await T(F,'records.create',{lot_id:l2,pieces_in:10,cleaned_pieces:10,operations:['Grinding']});
await T(H,'parts.sync');const tb=await T(H,'batches.save',{date,furnace:'HT-1',cycle:'ANN-900',lots:[{lot_id:l2,part_no:part,pieces:5}]});
await T(H,'batches.complete',{batch_id:tb.batch_id,status:'done',start:date+'T07:00',end:date+'T08:00',actual_temp_c:900,actual_soak_min:60,operator:'QA operator'});
await T(H,'batches.reopen',{batch_id:tb.batch_id,note:qa});await T(H,'batches.remove',{batch_id:tb.batch_id,note:qa});
const tb2=await T(H,'batches.save',{date,furnace:'HT-1',cycle:'ANN-900',lots:[{lot_id:l2,part_no:part,pieces:10}]});
await T(H,'batches.complete',{batch_id:tb2.batch_id,status:'done',start:date+'T07:00',end:date+'T08:00',actual_temp_c:900,actual_soak_min:60,operator:'QA operator'});
await T(Q,'parts.sync');const ip=await T(Q,'inspections.save',{lot_id:l2,stage:'after_treatment',pieces_inspected:10,accepted:9,rejected:1,rework:0,disposition:'partial',defects:[]});
await T(Q,'inspections.release',{inspection_id:ip.inspection_id});await T(Q,'inspections.reopen',{inspection_id:ip.inspection_id,note:qa});await T(Q,'inspections.remove',{inspection_id:ip.inspection_id,note:qa});
const ip2=await T(Q,'inspections.save',{lot_id:l2,stage:'after_treatment',pieces_inspected:10,accepted:10,rejected:0,rework:0,disposition:'accepted'});
await T(Q,'inspections.release',{inspection_id:ip2.inspection_id});
await T(M,'parts.sync');const mj=await T(M,'jobs.create',{lot_id:l2,part_no:part,mode:'outsourced',pieces_in:10,vendor:'Acme Machining',operation:'Turning',expected_date:due});
await T(M,'jobs.update',{job_id:mj.job_id,mode:'outsourced',pieces_in:10,vendor:'Acme Machining',operation:'Turning',expected_date:due,rate:50});
await T(M,'jobs.send',{job_id:mj.job_id,challan_no:'QA-CHALLAN',sent_date:date,expected_date:due});
await T(M,'jobs.receive',{job_id:mj.job_id,pieces_received:10,received_date:date});
await T(M,'jobs.complete',{job_id:mj.job_id,machined_ok:10,rejected:0,done_date:date});
await T(M,'jobs.reopen',{job_id:mj.job_id,note:qa});await T(M,'jobs.remove',{job_id:mj.job_id,note:qa},400);await T(M,'jobs.reopen',{job_id:mj.job_id,note:qa});await T(M,'jobs.reopen',{job_id:mj.job_id,note:qa});await T(M,'jobs.remove',{job_id:mj.job_id,note:qa});
const finJob=await T(M,'jobs.create',{lot_id:l2,part_no:part,mode:'inhouse',pieces_in:10,machine:'CNC-1',operation:'Turning'});
await T(M,'jobs.complete',{job_id:finJob.job_id,machined_ok:10,rejected:0});
const final2=await T(Q,'inspections.save',{lot_id:l2,stage:'final',pieces_inspected:10,accepted:10,rejected:0,rework:0,disposition:'accepted'});
await T(Q,'inspections.release',{inspection_id:final2.inspection_id});
const fg2=await T(D,'fg.receive',{inspection_id:final2.inspection_id,pieces:5,location:'FG store A'});
await T(D,'fg.cancel',{fg_lot_id:fg2.fg_lot_id,note:qa});
await T(W,'sync.run');await T(W,'watch.set',{lot_id:lot,note:qa});await T(W,'watch.list');await T(W,'notes.add',{lot_id:lot,note:qa});
await T(W,'notes.remove',{id:recId(W,'lot_notes','lot_id=?',lot)});await T(W,'watch.clear',{lot_id:lot});
await T(D,'customers.sync');await T(D,'quality.list');await T(D,'fg.move',{fg_lot_id:fg.fg_lot_id,location:'FG store B',bin:'Bin QA'});
await T(D,'fg.cancel',{fg_lot_id:fg.fg_lot_id,note:qa},400);
await T(D,'dispatch.cancel',{dispatch_id:dn.dispatch_id,note:qa});await T(S,'dispatch.sync');await T(S,'orders.get',{order_id:order.order_id},200,x=>assert.equal(x.order.lines[0].balance,20));
const adj=await T(D,'adjust.request',{fg_lot_id:fg.fg_lot_id,delta:-1,reason:'Count correction',note:qa});
await T(D,'adjust.reject',{id:adj.id??recId(D,'stock_adjustments','fg_lot_id=?',fg.fg_lot_id),note:qa});
const adj2=await T(D,'adjust.request',{fg_lot_id:fg.fg_lot_id,delta:1,reason:'Found in store',note:qa});
await T(D,'adjust.approve',{id:adj2.id??by(JSON.parse(fs.readFileSync('worker/specs.json'))[D].prefix+'stock_adjustments','fg_lot_id=? AND status=?',fg.fg_lot_id,'pending')[0]?.id,note:qa});
const d2=await T(D,'dispatch.create',{customer_id:customer,vehicle_no:'QA-VEH',invoice_no:'QA-PARTIAL-INV',invoice_date:date});
await T(D,'dispatch.update',{dispatch_id:d2.dispatch_id,customer_id:customer,vehicle_no:'QA-VEH-2',invoice_no:'QA-PARTIAL-INV',invoice_date:date});
await T(D,'line.options',{dispatch_id:d2.dispatch_id,order_id:order.order_id,line:1});
await T(D,'line.save',{dispatch_id:d2.dispatch_id,order_id:order.order_id,order_line:1,part_no:part,pieces:8,picks:[{fg_lot_id:fg.fg_lot_id,pieces:8}]});
await T(D,'line.remove',{dispatch_id:d2.dispatch_id,line_no:1});
await T(D,'line.save',{dispatch_id:d2.dispatch_id,order_id:order.order_id,order_line:1,part_no:part,pieces:8,picks:[{fg_lot_id:fg.fg_lot_id,pieces:8}]});
await T(D,'dispatch.confirm',{dispatch_id:d2.dispatch_id});await T(S,'dispatch.sync');await T(S,'orders.get',{order_id:order.order_id},200,x=>assert.equal(x.order.lines[0].balance,12));
await T(MA,'assets.hours',{asset_id:assetQ.asset_id,hours:100,note:qa});await T(MA,'assets.hours',{asset_id:assetQ.asset_id,hours:50},400);
await T(MA,'assets.status',{asset_id:assetQ.asset_id,status:'running',note:qa});
await T(MA,'bd.update',{bd_id:bd.bd_id,start:date+'T08:00',end:date+'T09:00',cause:'Mechanical',description:qa,action_taken:'Test repair'});
await T(MA,'plans.save',{asset_id:assetQ.asset_id,title:'QA service',interval_kind:'days',interval_value:1,start_date:prev,checklist:['Check test equipment']});
await T(MA,'wo.generate',{as_of:date});
const wo=await T(MA,'wo.create',{asset_id:assetQ.asset_id,title:'Manual QA work',checklist:['Record check'],date,due_date:date});
await T(MA,'wo.start',{wo_id:wo.wo_id});
await T(MA,'wo.complete',{wo_id:wo.wo_id,checklist:[{item:'Record check',done:true}],done_date:date,findings:qa,minutes_spent:30,hours_at_done:100});
const wo2=await T(MA,'wo.create',{asset_id:assetQ.asset_id,title:'QA cancel',checklist:['QA check'],date,due_date:due});
await T(MA,'wo.cancel',{wo_id:wo2.wo_id,note:qa});
await T(MA,'meters.save',{code:'QA-KWH',name:'QA electricity meter',kind:'power',unit:'kWh',multiplier:1});
await T(MA,'readings.save',{date:prev,readings:[{meter_code:'QA-KWH',reading:1000}]});
await T(MA,'readings.save',{date,readings:[{meter_code:'QA-KWH',reading:1150}]});
await T(MA,'readings.save',{date,readings:[{meter_code:'QA-KWH',reading:500}]},400);
// Complete all read paths with meaningful references and dates. Mutating API
// routes not covered in the scenario above get an invalid-input/guard probe.
// A guard-only test is not counted as a successful feature execution.
const rargs={
 'core-shop':{'day.get':{date},'boxes.get':{code:'QA-CORE'},'batches.get':{batch_id:by(JSON.parse(fs.readFileSync('worker/specs.json'))[C].prefix+'core_batches')[0]?.batch_id},'readiness.get':{date},'records.list':{from:prev,to:date},'moves.list':{from:prev,to:date}},
 [S]:{'customers.get':{customer_id:customer},'orders.get':{order_id:order.order_id},'orders.list':{from:prev,to:date}},
 [E]:{'parts.get':{part_no:part}},[P]:{'patterns.get':{code:pat}},
 [PL]:{'part.options':{part_no:part},'orders.get':{order_id:prod.order_id},'plans.get':{week:due},'pva.get':{from:prev,to:date}},
 [ST]:{'materials.get':{code:mat},'po.get':{po_id:po.po_id},'grn.get':{grn_id:grn.grn_id},'issues.suggest':{material_code:mat,qty:1},'ledger.list':{from:prev,to:date},'grn.list':{from:prev,to:date},'issues.list':{from:prev,to:date}},
 [L]:{'day.get':{date},'heats.get':{heat_no:'QA-HEAT-001',date},'tests.list':{from:prev,to:date},'trends.get':{from:prev,to:date}},
 [PO]:{'day.get':{date},'heats.get':{heat_no:'QA-HEAT-001',date},'records.list':{from:prev,to:date}},
 [R]:{'day.get':{date},'schedule.get':{date},'pour.get':{pour_id:pour.pour_id},'lots.get':{lot_id:lot},'lots.list':{from:prev,to:date},'recon.get':{from:prev,to:date}},
 [F]:{'day.get':{date},'lot.get':{lot_id:lot},'records.get':{record_id:by(JSON.parse(fs.readFileSync('worker/specs.json'))[F].prefix+'fettling_records')[0]?.record_id},'records.list':{from:prev,to:date}},
 [H]:{'day.get':{date},'lots.check':{lot_id:lot},'batches.get':{batch_id:batch.batch_id},'records.list':{from:prev,to:date}},
 [Q]:{'day.get':{date},'lots.check':{lot_id:lot,stage:'final'},'inspections.get':{inspection_id:final.inspection_id},'records.list':{from:prev,to:date},'analytics.get':{from:prev,to:date}},
 [M]:{'lots.check':{lot_id:lot,part_no:part},'jobs.get':{job_id:job.job_id},'jobs.list':{from:prev,to:date}},
 [W]:{'lots.search':{q:lot},'lots.list':{from:prev,to:date},'lots.get':{lot_id:lot}},
 [D]:{'lots.get':{fg_lot_id:fg.fg_lot_id},'dispatch.get':{dispatch_id:d2.dispatch_id},'dispatch.list':{from:prev,to:date},'line.options':{dispatch_id:d2.dispatch_id}},
 [MA]:{'assets.get':{asset_id:assetQ.asset_id},'bd.list':{from:prev,to:date},'reliability':{from:prev,to:date},'wo.get':{wo_id:wo.wo_id},'wo.list':{from:prev,to:date},'readings.day':{date},'utilities.report':{from:prev,to:date}}
};
const knownPos=new Set([...pos]);const baseline=fs.readFileSync('test-worker.mjs','utf8');
for(const found of baseline.matchAll(/\brc\('[^']+','([^']+)','([^']+)'[^\n]*?\);/g)){
 if(!/,(400|403)\)\s*;?$/.test(found[0]))knownPos.add(found[1]+'/'+found[2]);
}
const inventory=[];
for(const f of fs.readdirSync('apps').sort()){
 if(!fs.existsSync('apps/'+f+'/functions/api.ts')||f===MO)continue;
 const src=fs.readFileSync('apps/'+f+'/functions/api.ts','utf8').split('const actions:')[1]?.split('\nconst read:')[0]||'';
 const names=[...src.matchAll(/^  async\s+(?:"([^"]+)"|(\w+))\s*\(c(?:, b)?\)/gm)].map(m=>m[1]||m[2]);
 for(const a of names){
  const key=f+'/'+a;
  const read=/^(overview|summary|options|reliability|readings.day)$|\.(get|list|check|preview|search|options)$|^(day|queue|recon|analytics|readiness|reliability|pva|trends|due|ready|ledger)\.|\.sync$|^sync\.run$|^utilities\.report$/.test(a);
  if(read){await T(f,a,rargs[f]?.[a]||{});inventory.push({module:f,action:a,kind:'read',coverage:pos.has(key)?'functional':'read failed'});}
  else if(knownPos.has(key)||pos.has(key)){inventory.push({module:f,action:a,kind:'mutation',coverage:'scenario'});}
  else{await T(f,a,{},[400,404,409]);inventory.push({module:f,action:a,kind:'mutation',coverage:negative.has(key)?'guard only':'needs functional test'});}
 }
 // All common shared kit controls: settings, audit, access and invalid user/role actions.
 for(const a of ['bootstrap','users.list','audit.list'])await T(f,a,{});
 await T(f,'roles.save',{key:'admin',name:'Invalid admin role',permissions:[]},[400,403]);
 await T(f,'users.create',{email:'invalid',name:'QA invalid'},[400,403]);
 const roleQA=await T(f,'roles.save',{name:'Release QA role',permissions:[]});
const userQA=await T(f,'users.create',{email:'qa-release@example.invalid',name:'QA fictional employee',password:crypto.randomUUID(),role:roleQA.key});
await T(f,'roles.delete',{key:roleQA.key},400);
await T(f,'users.update',{uid:userQA.uid,name:'QA employee updated'});
await T(f,'users.remove',{uid:userQA.uid});
await T(f,'roles.delete',{key:roleQA.key});
const boot=await T(f,'bootstrap');
const cfg=boot.settings||{};
const settingKeys=Object.keys(cfg).filter(k=>k!=='tz'&&k!=='day_start_hour');
const key=settingKeys.find(k=>/four_eyes/.test(k));
if(key){const previous=cfg[key];await T(f,'settings.save',{values:{[key]:previous==='1'?'0':'1'}});await T(f,'settings.save',{values:{[key]:previous}});}
else await T(f,'settings.save',{values:{}});
await T(f,'audit.list',{},200,x=>assert.ok(Array.isArray(x.rows??x.audit??x.entries??x.log??x.history??[])));
 await T(f,'unknown.release.qa',{},400);
}
for(const a of ['bootstrap','parts.list','pairs.list','users.list','shifts.list'])await T(MO,a,{});
for(const a of ['entry.save','parts.save','parts.delete','pairs.save','pairs.delete','roles.save','roles.delete','users.create','users.remove','users.setRole','users.update','shifts.set','settings.save','weekoff.set','lunch.set'])await T(MO,a,{},[200,400,403,404,409]);
// Inventory and all evidence is kept, including failures. Never hide a failed
// test or convert a guard-only result into a completed flow.
fs.writeFileSync('../release-test-results.json',JSON.stringify({results,inventory},null,2));
const failCount=results.filter(x=>x.result==='FAIL').length;
console.log('EXTENDED QA',JSON.stringify({total:results.length,pass:results.length-failCount,fail:failCount,inventory:inventory.length,positiveActions:pos.size,guardActions:negative.size}));
return {results,inventory,failCount};
}
