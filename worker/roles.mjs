import pack from '../pack.json';
export const allKinds=['measurement','heat','shift','delay','booking','waste','asset','requirement','costing'];
const allModules=Object.fromEntries(pack.apps.map(x=>[x.slug,'admin']));
export const workspace={label:'Foundry workspace',department:'Plant operations',summary:'All 18 process modules and operational records are available in one workspace.',modules:allModules,kinds:allKinds,allCases:true,tasks:[
 ['Customer orders','customer-order','Manage customers and sales orders'],['Import sales demand','sales-import','Import approved order lines'],['Production planning','production-planning','Plan and review production orders'],['Quality and traceability','wip-traceability','Follow lots through production'],['Exceptions and corrective actions','ops','Review pending records and plant exceptions'],['Full module library','modules','Open any process']
].map(([label,route,detail])=>({label,route,detail}))};
