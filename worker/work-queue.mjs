// Read-only, role-scoped queue. Each item links to an existing approved module page.
// Counts describe records, not physical stage completion or safety authorization.
const rules=[
 ['customer-order','Sales orders awaiting review','orders',"SELECT order_id ref,COALESCE(customer_name,customer_id) detail,order_date day FROM m01_orders WHERE status='draft' OR (status='approved' AND COALESCE(pending_rev,'')<>'')",'orders/'],
 ['product-engineering','Engineering revisions awaiting review','',"SELECT part_no ref,COALESCE(description,'') detail,COALESCE(updated_at,created_at) day FROM m02_parts WHERE status='draft' OR (status='approved' AND COALESCE(pending_rev,'')<>'')",'parts/'],
 ['pattern-tooling','Tooling revisions awaiting review','',"SELECT pattern_code ref,COALESCE(description,'') detail,COALESCE(updated_at,created_at) day FROM m03_patterns WHERE status='draft' OR (status='approved' AND COALESCE(pending_rev,'')<>'')",'patterns/'],
 ['production-planning','Demand waiting for production orders','',"SELECT id ref,customer||' · '||part_no||' · '||qty||' pcs' detail,due_date day FROM m04_demand WHERE status='open'",null],
 ['production-planning','Open production orders','',"SELECT order_id ref,part_no||' · '||qty||' pcs' detail,due_date day FROM m04_orders WHERE status='open'",'orders/'],
 ['production-planning','Weekly plans awaiting review','schedule',"SELECT plan_id ref,COALESCE(remarks,'') detail,week_start day FROM m04_plans WHERE status='draft' OR (status='approved' AND COALESCE(pending_rev,'')<>'')",null],
 ['stores','Open purchase requests','purchasing',"SELECT pr_id ref,material_code||' · '||qty detail,needed_by day FROM m05_purchase_requests WHERE status='open'",null],
 ['stores','Purchase orders awaiting review','purchasing',"SELECT po_id ref,COALESCE(supplier_name,supplier_code) detail,expected_date day FROM m05_purchase_orders WHERE status='draft'",'po/'],
 ['stores','Incoming batches awaiting inspection','receipts',"SELECT grn_id ref,batch_id||' · '||material_code detail,date day FROM m05_batches WHERE inspection='pending'",'grn/'],
 ['metallurgy-lab','Heats pending decision or on hold','',"SELECT heat_no ref,status detail,date day FROM m09_heats WHERE status IN ('pending','held','rejected')",null],
 ['pouring','Open heat allocations','',"SELECT heat_no ref,COALESCE(grade,'') detail,date day FROM m10_heats WHERE status='open'",null],
 ['shakeout-recovery','Pour records without recovery records','',"SELECT p.pour_id ref,p.heat_no||' · '||p.moulds_poured||' moulds' detail,p.date day FROM m10_pours p WHERE NOT EXISTS (SELECT 1 FROM m11_casting_lots l WHERE l.pour_id=p.pour_id)",null],
 ['shakeout-recovery','Open casting lots','lots',"SELECT lot_id ref,part_no||' · '||recovered_pieces||' recovered' detail,date day FROM m11_casting_lots WHERE status='open'",'lots/'],
 ['fettling','Recovered lots with pieces not yet taken into fettling','',"SELECT l.lot_id ref,l.part_no||' · '||(l.recovered_pieces-COALESCE((SELECT SUM(f.pieces_in) FROM m12_fettling_records f WHERE f.lot_key=UPPER(l.lot_id)),0))||' pcs to review' detail,l.date day FROM m11_casting_lots l WHERE l.recovered_pieces>COALESCE((SELECT SUM(f.pieces_in) FROM m12_fettling_records f WHERE f.lot_key=UPPER(l.lot_id)),0)",'lots/'],
 ['fettling','Fettling records still in work','records',"SELECT record_id ref,lot_id||' · '||(pieces_in-cleaned_pieces-rejected_pieces)||' pcs' detail,date day FROM m12_fettling_records WHERE pieces_in>cleaned_pieces+rejected_pieces",'records/'],
 ['heat-treatment','Loaded treatment batches','',"SELECT batch_id ref,furnace||' · '||cycle detail,date day FROM m13_batches WHERE status='loaded'",'batches/'],
 ['quality','Inspections awaiting disposition or on hold','records',"SELECT inspection_id ref,lot_id||' · '||disposition detail,date day FROM m14_inspections WHERE status='open' OR disposition='hold'",'inspections/'],
 ['machining','Open or sent machining jobs','jobs',"SELECT job_id ref,lot_id||' · '||part_no detail,date day FROM m15_jobs WHERE status IN ('open','sent')",'jobs/'],
 ['dispatch','Released final inspections with pieces not yet received in FG','',"SELECT q.inspection_id ref,q.lot_id||' · '||(q.accepted-COALESCE((SELECT SUM(f.received) FROM m17_fg_lots f WHERE f.inspection_id=q.inspection_id AND f.status='ok'),0))||' pcs to review' detail,q.released_date day FROM m14_inspections q WHERE q.status='released' AND q.stage='final' AND q.disposition IN ('accepted','partial') AND q.accepted>COALESCE((SELECT SUM(f.received) FROM m17_fg_lots f WHERE f.inspection_id=q.inspection_id AND f.status='ok'),0)",null],
 ['dispatch','Draft dispatch notes','dispatches',"SELECT dispatch_id ref,customer_name detail,date day FROM m17_dispatches WHERE status='draft'",'dispatches/'],
 ['dispatch','Stock adjustments awaiting review','adjustments',"SELECT fg_lot_id ref,part_no||' · '||delta detail,requested_at day FROM m17_stock_adjustments WHERE status='pending'",null],
 ['maintenance','Open breakdowns','breakdowns',"SELECT bd_id ref,COALESCE(asset_name,asset_id) detail,date day FROM m18_breakdowns WHERE status='open'",null],
 ['maintenance','Open maintenance work orders','work-orders',"SELECT wo_id ref,title detail,due_date day FROM m18_work_orders WHERE status IN ('open','in_progress')",null]
];
export async function workQueue(db,person){
 const result=await Promise.all(rules.filter(r=>Object.hasOwn(person.native,r[0])).map(async ([slug,label,path,query,detailPath])=>{
  try {
   // Window count gives exact total without fetching all rows. No arbitrary client SQL.
   const {results}=await db.prepare('SELECT *,COUNT(*) OVER() AS total FROM ('+query+') ORDER BY COALESCE(day,\'9999\'),ref LIMIT 3').all();
   return {slug,label,path,count:Number(results[0]?.total||0),items:results.map(r=>({ref:String(r.ref),detail:String(r.detail??''),day:r.day?String(r.day).slice(0,10):null,path:detailPath?detailPath+encodeURIComponent(String(r.ref)):path}))};
  } catch(e){console.error('Work queue '+slug+' '+String(e.message).slice(0,140));return {slug,label,path,count:null,items:[]};}
 }));
 return {queues:result};
}
