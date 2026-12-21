'use strict';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const sections=[
 {name:'Sales & engineering',desc:'Customers, orders, parts and patterns',ids:[1,2,3]},
 {name:'Planning & materials',desc:'Demand, production orders and stock',ids:[4,5]},
 {name:'Casting',desc:'Moulds, cores, melting, lab approval and pouring',ids:[6,7,8,9,10]},
 {name:'Finishing & machining',desc:'Recovery, cleaning, treatment and machining',ids:[11,12,13,15]},
 {name:'Quality & shipment',desc:'Inspection, traceability and dispatch',ids:[14,16,17]},
 {name:'Plant support',desc:'Equipment, maintenance and utilities',ids:[18]}
];
let modules=[],person=null,job=null,roleOptions=[],active=null,selection=0,metrics=new Map(),roleVersion=0,roleBusy=false,queueVersion=0,queues=[],queueExpanded=false,areaOpen=null;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,method='GET',payload){
  const r=await fetch('/suite/'+path,{method,headers:payload?{'content-type':'application/json'}:{},...(payload?{body:JSON.stringify(payload)}:{})});
  const d=await r.json();if(!r.ok&&r.status!==202){const e=Error(d.error||'Request failed.');e.status=r.status;throw e;}return d;
}
function showStartupError(msg){
  selection++;active=null;person=null;metrics.clear();$('moduleFrame').src='about:blank';
  $('app').hidden=true;$('startup').hidden=false;$('startupTitle').textContent='Could not open demo';$('startupMessage').textContent=msg||'Please retry.';$('startupRetry').hidden=false;
}
function showApp(data){
  roleVersion++;metrics.clear();queues=[];queueExpanded=false;areaOpen=null;person=data.person;modules=data.modules;job=data.job;roleOptions=data.roles;$('search').value='';$('kpiMessage').textContent='';$('loadKpis').disabled=false;$('loadKpis').textContent='Load module KPIs';$('startup').hidden=true;$('app').hidden=false;$('personName').textContent=person.name||'Admin';$('personEmail').textContent='No sign-in required';$('personRole').textContent=person.roleLabel;$('avatar').textContent=(person.name||'A')[0].toUpperCase();
  $('introTitle').textContent=person.roleLabel+' dashboard';$('introDescription').textContent=job.summary;
  $('switchRole').hidden=!person.owner;$('rolesNav').hidden=!person.owner;$('rolesCount').textContent=roleOptions.length;$('previewBanner').hidden=false;$('previewBanner').textContent='Demo · '+person.roleLabel+' · Your browser’s independent test data. No login required. Use fictional data only.';
  $('staffNav').hidden=person.role!=='admin';$('systemNav').hidden=person.role!=='admin';
  $('staffRole').replaceChildren();for(const x of roleOptions){if(x.key==='admin')continue;const opt=el('option','',x.label);opt.value=x.key;$('staffRole').append(opt);}
  $('moduleSummary').textContent='Full module library ('+modules.length+')';$('modulesPanel').open=false;$('modulesPanel').hidden=!modules.length;$('search').hidden=!modules.length;$('loadKpis').hidden=!modules.length;
  $('tasks').replaceChildren(el('h2','','Quick actions'));const grid=el('div','task-grid');for(const t of job.tasks){const b=el('button','task-card');b.append(el('strong','',t.label),el('span','',t.detail),el('span','task-link','Open'));b.onclick=()=>goTask(t.route);grid.append(b);} $('tasks').append(grid);home();

}
function statusText(m){return m.status==='ready'?'Available':m.status==='installing'?'Installing':m.status==='starting'?'Starting':m.status==='error'?'Retry available':'On demand';}
function render(){
  const filter=$('search').value.toLowerCase().trim();$('nav').replaceChildren();$('cards').replaceChildren();
  for(const group of sections){
    const items=modules.filter(m=>group.ids.includes(+m.no)&&(m.name.toLowerCase().includes(filter)||m.slug.includes(filter)||m.no.includes(filter)));
    if(!items.length)continue;
    const navGroup=el('details','nav-group');navGroup.open=!!filter||items.some(m=>m.slug===active)||areaOpen===group.name;navGroup.append(el('summary','nav-section',group.name));$('nav').append(navGroup);
    const section=el('section','group');section.append(el('h2','',group.name));const grid=el('div','grid');
    for(const m of items){
      const b=el('button','nav-item'+(m.slug===active?' active':'')+(m.status==='ready'?' ready':''));b.type='button';b.append(el('span','nav-number',m.no),el('span','',m.name),el('span','dot'));b.onclick=()=>openModule(m);navGroup.append(b);
      const tile=el('button','tile');tile.type='button';const top=el('div','tile-top');top.append(el('span','module-index','Module '+m.no),el('span','',statusText(m)));tile.append(top,el('h3','',m.name));
      const metric=metrics.get(m.slug);if(metric?.kpis?.length){const k=metric.kpis[0];const row=el('div','metric');row.append(el('strong','',String(k.value)+(k.unit?' '+k.unit:'')),el('span','',k.label));tile.append(row);}
      else if(metric?.error)tile.append(el('div','metric','KPI summary unavailable'));
      const bottom=el('div','tile-bottom');bottom.append(el('span','', 'Open module'));tile.append(bottom);tile.onclick=()=>openModule(m);grid.append(tile);
    }
    section.append(grid);$('cards').append(section);
  }
  if(!$('cards').children.length)$('cards').append(el('p','','No modules match your search.'));
}
function renderAreas(){
 const panel=$('processCards');panel.replaceChildren();
 for(const area of sections){
   const assigned=modules.filter(m=>area.ids.includes(+m.no));if(!assigned.length)continue;
   const details=el('details','process-card');details.open=areaOpen===area.name;
   const summary=el('summary','process-summary');const title=el('div','');title.append(el('strong','',area.name),el('span','',area.desc));summary.append(title,el('span','process-count',assigned.length+' process'+(assigned.length===1?'':'es')));details.append(summary);
   details.addEventListener('toggle',()=>{if(details.open)areaOpen=area.name;});
   const list=el('div','process-list');for(const m of assigned){const b=el('button','process-action',m.name);b.type='button';b.onclick=()=>openModule(m);list.append(b);}details.append(list);panel.append(details);
 }
}
async function refreshWorkQueue(){
 const ticket=++queueVersion,version=roleVersion;if(!person)return;
 $('queueSummary').textContent='Checking your assigned records…';$('refreshQueue').disabled=true;
 try{const data=await api('work-queue');if(ticket!==queueVersion||version!==roleVersion)return;queues=data.queues;renderQueue();}
 catch(e){if(ticket!==queueVersion||version!==roleVersion)return;$('queueSummary').textContent='Work queue unavailable. Your quick actions still work. Refresh to retry.';}
 finally{if(ticket===queueVersion&&version===roleVersion)$('refreshQueue').disabled=false;}
}
function renderQueue(){
 const list=$('queueCards');list.replaceChildren();const active=queues.filter(q=>q.count>0),errors=queues.filter(q=>q.count===null);
 $('queueSummary').textContent=active.length?active.length+' pending work group'+(active.length===1?'':'s')+' in your assigned modules. Review actual records below.':errors.length?'Some work groups could not be checked.':'No pending records detected in the queues checked. Use quick actions to enter new work.';
 if(errors.length&&active.length)$('queueSummary').textContent+=' '+errors.length+' group(s) unavailable.';
 const rows=queueExpanded?active:active.slice(0,4);
 for(const q of rows){
   const m=modules.find(x=>x.slug===q.slug);if(!m)continue;
   const card=el('article','queue-card');const h=el('div','queue-card-head');h.append(el('h3','',q.label),el('span','queue-count',String(q.count)));card.append(h);
   const details=el('div','queue-items');for(const r of q.items){
     const b=el('button','queue-item');b.type='button';const desc=el('span','');desc.append(el('strong','',r.ref.startsWith('sales-')?'Sales demand':r.ref),el('small','',r.detail));b.append(desc,el('small','queue-date',r.day||''));b.onclick=()=>openModule(m,r.path);details.append(b);
   }card.append(details);
   const open=el('button','queue-open','Open '+m.name+(q.count>q.items.length?' · '+q.count+' records':''));open.type='button';open.onclick=()=>openModule(m,q.path);card.append(open);list.append(card);
 }
 $('moreQueue').hidden=active.length<=4;$('moreQueue').textContent=queueExpanded?'Show fewer groups':'Show all '+active.length+' pending groups';
}
$('moreQueue').onclick=()=>{queueExpanded=!queueExpanded;renderQueue();};$('refreshQueue').onclick=refreshWorkQueue;

function home(){
  $('systemPanel').hidden=true;
  selection++;active=null;$('queuePanel').hidden=false;$('processPanel').hidden=!modules.length;$('staffPanel').hidden=true;$('tasks').hidden=false;$('modulesPanel').hidden=!modules.length;$('loadKpis').hidden=!modules.length;$('overview').hidden=false;$('moduleView').hidden=true;$('moduleFrame').src='about:blank';$('breadcrumb').textContent='Workspace / My work';$('home').classList.add('active');$('operations').classList.remove('active');$('app').classList.remove('nav-open');render();renderAreas();void refreshWorkQueue();
}
async function openModule(m,path=''){
  const ticket=++selection;active=m.slug;$('home').classList.remove('active');$('operations').classList.remove('active');$('app').classList.remove('nav-open');$('overview').hidden=true;$('moduleView').hidden=false;$('moduleFrame').hidden=true;$('moduleFrame').src='about:blank';$('loading').hidden=false;$('spinner').hidden=false;$('loadingLog').hidden=true;$('retry').hidden=true;$('popout').hidden=true;
  $('breadcrumb').textContent='Workspace / '+m.name;$('moduleNo').textContent=m.no;$('moduleTitle').textContent=m.name;$('loadingTitle').textContent='Preparing '+m.name;$('loadingText').textContent='Opening module…';
  render();
  const update=d=>{m.status=d.status;$('loadingText').textContent=d.message||'Opening module…';if(d.log&&d.status!=='ready'){$('loadingLog').textContent=d.log;$('loadingLog').hidden=false;}else{$('loadingLog').hidden=true;}render();};
  try{
    let d=await api('open/'+m.slug,'POST',{});if(ticket!==selection)return;update(d);
    while(d.status!=='ready'&&d.status!=='error'){
      await wait(1800);if(ticket!==selection)return;
      d=await api('status/'+m.slug);if(ticket!==selection)return;update(d);
    }
    if(d.status==='error'){showError(d.message,d.log);return;}
    if(!d.url)d=await api('open/'+m.slug,'POST',{});if(ticket!==selection)return;
    if(!d.url)throw Error('Module is not ready yet.');
    const destination=new URL(d.url,location.origin);
    // Only fixed module pages from the role-filtered work queue are supplied.
    if(path==='sales-import'&&m.slug==='production-planning')destination.searchParams.set('sales','1');
    else if(path&&/^[a-z]+(?:-[a-z]+)*(?:\/[A-Za-z0-9%._~-]+)?$/.test(path))destination.pathname='/modules/'+m.slug+'/'+path;
    $('loading').hidden=true;$('moduleFrame').hidden=false;$('moduleFrame').title=m.name;$('moduleFrame').src=destination.href;
    // The embedded sign-in token is single-use. Never reuse it in a second tab.
    const separate=new URL(destination.href);separate.hash='';$('popout').href=separate.href;$('popout').hidden=false;
    $('popout').onclick=async e=>{
      if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return; // existing signed-in module session
      e.preventDefault();const popup=window.open('about:blank','_blank');if(!popup){alert('Allow popups or open the module link after the module has loaded.');return;}
      popup.opener=null;
      try{const fresh=await api('open/'+m.slug,'POST',{});const signed=new URL(fresh.url,location.origin);separate.hash=signed.hash;popup.location.href=separate.href;separate.hash='';}
      catch(err){popup.close();alert(err.message);}
    };
  }catch(e){if(ticket!==selection)return;if(e.status===401)showStartupError(e.message);else showError(e.message);}
  function showError(message,log){m.status='error';$('spinner').hidden=true;$('loadingTitle').textContent='Could not open module';$('loadingText').textContent=message||'Try opening the module again.';$('retry').hidden=false;$('retry').onclick=()=>openModule(m,path);if(log){$('loadingLog').textContent=log;$('loadingLog').hidden=false;}render();}
}
$('search').addEventListener('input',()=>{if($('search').value.trim())$('modulesPanel').open=true;render();});
$('home').onclick=home;
function openOps(route='ops'){selection++;active=null;$('home').classList.remove('active');$('operations').classList.add('active');$('app').classList.remove('nav-open');$('overview').hidden=true;$('moduleView').hidden=false;$('moduleNo').textContent='';$('moduleTitle').textContent='Operations Control';$('breadcrumb').textContent='Workspace / Operations Control';$('loading').hidden=true;$('retry').hidden=true;$('popout').hidden=true;$('moduleFrame').title='Operations Control';$('moduleFrame').hidden=false;$('moduleFrame').src='/operations/?focus='+encodeURIComponent(route);render();}
$('operations').onclick=()=>openOps();
function goTask(route){if(route==='sales-import'){const m=modules.find(x=>x.slug==='production-planning');if(m)return openModule(m,'sales-import');}if(route==='staff')return showStaff();if(route==='modules'){ $('processPanel').scrollIntoView({behavior:'smooth'});return;}const m=modules.find(x=>x.slug===route);if(m)openModule(m);else openOps(route);}
function renderRoles(){
  const search=$('roleSearch').value.trim().toLowerCase();const list=$('roleList');list.replaceChildren();
  const groups=new Map();for(const r of roleOptions){if(![r.label,r.department].some(x=>x.toLowerCase().includes(search)))continue;if(!groups.has(r.department))groups.set(r.department,[]);groups.get(r.department).push(r);}
  for(const [department,items] of groups){const section=el('section','role-group');section.append(el('h3','',department));const grid=el('div','role-grid');for(const r of items){const current=r.key===person.role;const b=el('button','role-option'+(current?' selected':''));b.type='button';b.disabled=roleBusy;b.setAttribute('aria-current',current?'true':'false');b.append(el('strong','',r.label),el('span','',current?'Current dashboard':'Open dashboard'));b.onclick=()=>switchRole(r.key);grid.append(b);}section.append(grid);list.append(section);}
  if(!groups.size)list.append(el('p','role-empty','No matching job titles.'));
  $('returnAdmin').disabled=roleBusy||person.role==='admin';
}
function openRolePicker(){
  if(!person||roleBusy)return;$('app').classList.remove('nav-open');$('roleSearch').value='';$('roleStatus').textContent='';$('roleStatus').classList.remove('role-error');renderRoles();if(!$('roleDialog').open)$('roleDialog').showModal();$('roleSearch').focus();
}
$('rolesNav').onclick=openRolePicker;$('switchRole').onclick=openRolePicker;$('roleSearch').oninput=renderRoles;
$('roleClose').onclick=()=>{if(!roleBusy)$('roleDialog').close();};$('roleDialog').addEventListener('cancel',e=>{if(roleBusy)e.preventDefault();});$('returnAdmin').onclick=()=>switchRole('admin');
async function switchRole(key){
  if(roleBusy||!person||!roleOptions.some(x=>x.key===key))return;if(person.role===key){$('roleDialog').close();home();return;}
  roleBusy=true;const previous=person;const label=roleOptions.find(x=>x.key===key).label;
  $('roleStatus').classList.remove('role-error');$('roleStatus').textContent='Opening '+label+' dashboard…';$('roleClose').disabled=true;$('roleSearch').disabled=true;renderRoles();home();roleVersion++;
  try{
    await api('view-as','POST',{role:key});
    const data=await api('me');
    if(data.person.id!==previous.id)throw Error('Your browser did not retain the demo session. Open the demo directly in a browser tab and allow site cookies.');
    if(data.person.role!==key)throw Error('The browser did not save your role selection. Allow site cookies and try again.');
    showApp(data);$('roleDialog').close();$('switchRole').focus();
  }catch(e){
    // If the role changed on the server, reconcile with the actual active role.
    try{const latest=await api('me');if(latest.person.id===previous.id)showApp(latest);}catch{}
    $('roleStatus').textContent=e.message||'Could not switch roles. Try again.';$('roleStatus').classList.add('role-error');
  }finally{roleBusy=false;$('roleClose').disabled=false;$('roleSearch').disabled=false;renderRoles();}
}
async function showStaff(){home();$('queuePanel').hidden=true;$('processPanel').hidden=true;$('tasks').hidden=true;$('modulesPanel').hidden=true;$('loadKpis').hidden=true;$('staffPanel').hidden=false;$('breadcrumb').textContent='Workspace / Employee access';await listStaff();}
$('staffNav').onclick=showStaff;$('staffClose').onclick=home;
async function listStaff(){try{const d=await api('members');const list=$('staffList');list.replaceChildren();if(!d.members.length){list.append(el('p','staff-empty','No employee roles have been assigned yet.'));return;}for(const m of d.members){const row=el('div','staff-row');const text=el('div','');text.append(el('strong','',m.name),el('small','',m.email),el('small','',roleOptions.find(r=>r.key===m.role)?.label||m.role));const b=el('button','secondary','Edit');b.onclick=()=>{$('staffName').value=m.name;$('staffEmail').value=m.email;$('staffRole').value=m.role;$('staffActive').checked=!!m.active;$('staffName').focus();};row.append(text,el('span','',m.active?'Active':'Inactive'),b);list.append(row);}}catch(e){$('staffMessage').textContent=e.message;}}
$('staffForm').onsubmit=async e=>{e.preventDefault();try{await api('members','POST',{name:$('staffName').value,email:$('staffEmail').value,role:$('staffRole').value,active:$('staffActive').checked});$('staffMessage').textContent='Demo assignment saved. Switch roles using View as; no credentials are needed.';$('staffForm').reset();await listStaff();}catch(e){$('staffMessage').textContent=e.message;}};
window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==$('moduleFrame').contentWindow||event.data?.type!=='foundry:open-module')return;const m=modules.find(x=>x.slug===event.data.slug);if(m)openModule(m);});
$('menu').onclick=()=>$('app').classList.toggle('nav-open');
$('startupRetry').onclick=()=>location.reload();
$('loadKpis').onclick=async()=>{
  const version=roleVersion;const selectedModules=[...modules];$('loadKpis').disabled=true;$('loadKpis').textContent='Loading…';$('kpiMessage').textContent='Reading KPIs from your demo records. This does not start their frontends.';
  try{const d={results:[]};for(const m of selectedModules){if(version!==roleVersion)return;try{d.results.push(await api('kpi/'+m.slug));}catch{d.results.push({slug:m.slug,error:'Summary unavailable'});}}if(!person||version!==roleVersion)return;metrics=new Map(d.results.map(x=>[x.slug,x]));$('kpiMessage').textContent='Demo module summaries loaded. The first KPI of each module is shown.';render();}
  catch(e){if(version===roleVersion){if(e.status===401)showStartupError(e.message);else $('kpiMessage').textContent=e.message;}}
  finally{if(version===roleVersion){$('loadKpis').disabled=false;$('loadKpis').textContent='Refresh KPIs';}}
};
(async()=>{try{showApp(await api('me'));}catch(e){showStartupError(e.message);}})();

let exportOptions=[],exportOffset=0;
function refreshExportTables(){
 exportOffset=0;const mod=exportOptions.find(m=>m.slug===$('exportModule').value);
 $('exportTable').replaceChildren();for(const table of mod?.tables||[]){const opt=el('option','',table);opt.value=table;$('exportTable').append(opt);}
 $('exportPage').disabled=!$('exportTable').value;$('exportStatus').textContent='';
}
$('exportModule').onchange=refreshExportTables;$('exportTable').onchange=()=>{exportOffset=0;$('exportPage').disabled=false;$('exportStatus').textContent='';};
$('exportPage').onclick=async()=>{
 $('exportPage').disabled=true;
 try{const slug=$('exportModule').value,table=$('exportTable').value;
 const data=await api('export/'+slug+'/'+table+'?offset='+exportOffset);
 const a=document.createElement('a'),href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=href;a.download=slug+'-'+table+'-'+exportOffset+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
 $('exportStatus').textContent=data.rows.length+' records downloaded. '+(data.next_offset===null?'Last page.':'Continue with the next page.');exportOffset=data.next_offset;$('exportPage').disabled=exportOffset===null;
 }catch(e){$('exportStatus').textContent=e.message;$('exportPage').disabled=false;}
};
async function showSystem(){
 home();for(const id of ['queuePanel','processPanel','tasks','modulesPanel','loadKpis'])$(id).hidden=true;$('systemPanel').hidden=false;$('breadcrumb').textContent='Workspace / Demo system health';
 $('systemStatus').textContent='Checking database…';$('systemAttention').replaceChildren();
 try{
  const h=await api('system');$('systemStatus').textContent='Database '+h.database+' · '+h.server_time;
  $('systemAttention').append(el('h3','','Requests needing review'),el('p','',h.recent_attention.length?'Review the affected record before retrying.':'No unfinished or server-error requests in the latest review list.'));
  for(const row of h.recent_attention){$('systemAttention').append(el('p','system-audit',row.started_at+' · '+row.actor_email+' · '+row.method+' '+row.route+' · '+(row.status||'Unfinished')+' · '+row.id));}
  exportOptions=h.exports;$('exportModule').replaceChildren();for(const m of exportOptions){const opt=el('option','',m.slug);opt.value=m.slug;$('exportModule').append(opt);}refreshExportTables();
  const baseline=await api('heat-baseline');$('baselineRows').replaceChildren();
  for(const f of ['F1','F2','F3','F4']){const row=el('div','baseline-row');row.append(el('strong','',f));for(const k of ['lining','patch']){const label=el('label','',k+' heats');const field=document.createElement('input');field.type='number';field.required=true;field.min='0';field.max='1000000';field.step='1';field.id=f+'-'+k;field.value=baseline.counters?.[f]?.[k]??'';label.append(field);row.append(label);} $('baselineRows').append(row);}
  $('baselineEvidence').value=baseline.evidence||'';$('baselineConfirm').checked=false;$('baselineStatus').textContent=baseline.configured?'Last reconciled '+baseline.changed_at:'Not commissioned. Counter-based alerts are disabled.';
 }catch(e){$('systemStatus').textContent=e.message;}
}
$('systemNav').onclick=showSystem;$('systemClose').onclick=home;
$('baselineForm').onsubmit=async e=>{
 e.preventDefault();if(!confirm('Save these fictional opening counters? This affects furnace counter calculations.'))return;
 const counters={};for(const f of ['F1','F2','F3','F4'])counters[f]={lining:Number($(f+'-lining').value),patch:Number($(f+'-patch').value)};
 try{await api('heat-baseline','POST',{counters,evidence:$('baselineEvidence').value,confirm:$('baselineConfirm').checked});$('baselineStatus').textContent='Test counters saved.';$('baselineConfirm').checked=false;}catch(e){$('baselineStatus').textContent=e.message;}
};
