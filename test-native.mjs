import assert from 'node:assert/strict';
import fs from 'node:fs';
export async function nativeQA({req,call,rc,worker,env,base,person,sessions,date,mouldDate,hslot,part,ht,heatHdr,heatManagerToken,heatManagerHeaders,as}){
 const results=[];
 async function N(module,action,request,status=200,verify){
  try {const r=await request(); const body=await r.json();assert.equal(r.status,status,JSON.stringify(body));if(verify)verify(body);results.push({module,action,expected:status,actual:r.status,result:'PASS',detail:status===200?'Response passed'+(verify?' and readback assertion':''):'Expected rejection'});return body;}
  catch(e){results.push({module,action,expected:status,actual:'error',result:'FAIL',detail:String(e.message).slice(0,300)});console.log('NATIVE FAIL',module,action,String(e.message).slice(0,180));return{};}
 }
 const M=(a,b={},status=200,v)=>N('mould-production',a,()=>call('mould-production',a,b),status,v);
 const lst=await M('users.list',{},200,x=>assert.ok(x.users.length));
 const rr=await M('roles.save',{name:'Temporary release QA',permissions:['entry.create']},200,x=>assert.ok(x.key));
 const ur=await M('users.create',{name:'QA temporary operator',email:'qa-native-operator@example.invalid',password:'TemporaryTestOnly123!',role:rr.key},200,x=>assert.ok(x.uid));
 await M('users.update',{uid:ur.uid,name:'QA corrected operator'},200,x=>assert.ok(x.ok));
 await M('users.list',{},200,x=>assert.ok(x.users.some(u=>u.uid===ur.uid&&u.name==='QA corrected operator')));
 await M('roles.delete',{key:rr.key},400);
 await M('users.setRole',{uid:ur.uid,role:'operator'});
 await M('roles.delete',{key:rr.key});
 await M('roles.delete',{key:'admin'},400);
 await M('users.remove',{uid:ur.uid});
 await M('users.list',{},200,x=>assert.ok(!x.users.some(u=>u.uid===ur.uid)));
 await M('settings.save',{values:{target:0}},400);
 await M('settings.save',{values:{target:40,tz:330,admin_email:'',whatsapp_to:''}},200,x=>assert.equal(String(x.settings.target),'40'));
 await M('notify.test',{},200,x=>assert.ok(x.results.every(i=>i.startsWith('No '))));
 await M('parts.list',{},200,x=>assert.ok(x.parts.some(p=>p.part_no===part)));
 await M('patterns.cavities',{},200,x=>assert.ok(x.cavities));
 const local={customer:'QA demo only',part_no:'QA-LOCAL-MOULD',part_name:'Release test part',mould_no:'QA-M1'};
 await M('parts.save',local);
 await M('parts.save',local,400);
 const pList=await M('parts.list',{},200,x=>assert.ok(x.parts.some(p=>p.part_no===local.part_no)));
 const lp=pList.parts?.find(x=>x.part_no===local.part_no);
 await M('parts.save',{...local,id:lp?.id,part_name:'Release test part revised'});
 await M('pairs.save',{part_no:local.part_no,cavity:0},400);
 await M('pairs.save',{part_no:local.part_no,cavity:2,pair_code:''});
 await M('pairs.list',{},200,x=>assert.ok(x.parts.some(p=>p.part_no===local.part_no&&Number(p.cavity)===2)));
 await M('pairs.delete',{part_no:local.part_no});
 await M('parts.delete',{id:lp?.id});
 await M('parts.list',{},200,x=>assert.ok(!x.parts.some(p=>p.part_no===local.part_no)));
 await M('lunch.set',{date:mouldDate,slots:[4]});
 await M('lunch.set',{date:mouldDate,reset:true});
 const historical='2025-01-01';
 await M('weekoff.set',{date:historical,off:true,note:'QA week-off'});
 await N('mould-production','weekoff.read',()=>req('/cloud/v1/mould-production/rest/week_offs',undefined,sessions['mould-production']),200,x=>assert.ok(x.some(r=>r.date===historical)));
 await M('weekoff.set',{date:historical,off:false});
 await M('weekoff.set',{date:'not-a-date'},400);
 await M('shifts.set',{uid:'missing',shift:'A'},404);
 const valid={date:mouldDate,slot:hslot,moulds:10,stop_min:0,part_no:part,part_name:'QA housing',reason:'QA hourly record'};
 for(const [label,patch] of [['negative',{moulds:-1}],['excess',{moulds:1000}],['no remark',{reason:''}],['invalid slot',{slot:24}],['no stop cause',{stop_min:10}],['split mismatch',{part_no:part+' | QA-SPLIT',part_split:[5,4]}],['missing breakdown',{stop_min:10,cause:'Breakdown'}],['missing pattern change',{stop_min:10,cause:'Pattern change'}]])await N('mould-production','entry.save '+label,()=>call('mould-production','entry.save',{...valid,...patch}),400);
 await M('entry.save',valid,200,x=>assert.ok(x.ok));
 await M('escalate',{},200,x=>assert.equal(typeof x.created,'number'));
 // Native REST pages: verify the role-specific lunch and maintenance paths.
 const hr=(path,b,token=ht.token,h=heatHdr)=>req('/cloud/v1/heat-production/rest/'+path,b,token,h);
 const change=(table,id,method,b,token=ht.token,h=heatHdr,filter='id')=>worker.fetch(new Request(base+'/cloud/v1/heat-production/rest/'+table+'?'+filter+'=eq.'+encodeURIComponent(id),{method,headers:{...h,apikey:'hosted-site',authorization:'Bearer '+token,'content-type':'application/json'},...(b?{body:JSON.stringify(b)}:{})}),env);
 const H=(a,request,expected=200,v)=>N('heat-production',a,request,expected,v);
 const today=new Date(Date.now()+330*60000-7*3600000).toISOString().slice(0,10);
 await H('lunch.save supervisor',()=>hr('heat_lunch',{id:'l'+today,day:today,slots:'[4]'}));
 await H('lunch.read',()=>hr('heat_lunch'),200,x=>assert.ok(x.some(r=>r.day===today&&r.slots==='[4]')));
 await H('lunch.invalid slots',()=>hr('heat_lunch',{id:'l'+today,day:today,slots:'[24]'}),400);
 await H('lunch.historical denied',()=>hr('heat_lunch',{id:'l'+historical,day:historical,slots:'[5]'}),403);
 await H('lunch.reset',()=>change('heat_lunch',today,'DELETE',null,ht.token,heatHdr,'day'));
 await H('lunch.reset readback',()=>hr('heat_lunch'),200,x=>assert.ok(!x.some(r=>r.day===today)));
 const now=new Date(Date.now()+330*60000).toISOString().slice(0,16);
 const maintain={id:'qa-furnace-maint-'+crypto.randomUUID(),furnace:'F4',kind:'patching',start:now,end:null};
 await H('maintenance.start denied supervisor',()=>hr('heat_maint',maintain),403);
 await H('maintenance.start manager',()=>hr('heat_maint',maintain,heatManagerToken,heatManagerHeaders));
 await H('maintenance.duplicate denied',()=>hr('heat_maint',{...maintain,id:crypto.randomUUID()},heatManagerToken,heatManagerHeaders),409);
 await H('maintenance.read',()=>hr('heat_maint'),200,x=>assert.ok(x.some(r=>r.id===maintain.id&&!r.end)));
 await H('maintenance.invalid update denied',()=>change('heat_maint',maintain.id,'PATCH',{furnace:'F1'}),400);
 await H('maintenance.complete supervisor',()=>change('heat_maint',maintain.id,'PATCH',{end:now}));
 await H('maintenance.readback',()=>hr('heat_maint'),200,x=>assert.equal(x.find(r=>r.id===maintain.id).end,now));
 await H('maintenance.repeat completion denied',()=>change('heat_maint',maintain.id,'PATCH',{end:now}),400);
 const failed=results.filter(x=>x.result==='FAIL');
 fs.writeFileSync('../native-test-results.json',JSON.stringify(results,null,2));
 console.log('NATIVE QA',JSON.stringify({total:results.length,passed:results.length-failed.length,failed:failed.length}));
 if(failed.length)process.exitCode=1;
}
