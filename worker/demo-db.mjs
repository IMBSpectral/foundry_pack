// A demo browser has an unguessable cookie. The server hashes it and scopes
// every query to that browser's independent set of demo records.
// Only the fixed, parameterized query shapes used by the Foundry adapter are
// supported. Unknown table identifiers or statement types fail closed.
import tables from './demo-tables.json';
const ident=/^[a-z][a-z0-9_]*$/;
const unquote=s=>s.replace(/^"|"$/g,'');
const q=s=>'"'+s+'"';
const checked=name=>{
 const n=unquote(name);
 if(!ident.test(n)||!Object.hasOwn(tables,n))throw Error('Unrecognized demo table');
 return n;
};
const tableToken='("[a-z][a-z0-9_]*"|[a-z][a-z0-9_]*)';
export const scopedDB=(db,scope)=>{
 if(!/^[a-f0-9]{64}$/.test(scope))throw Error('Invalid demo scope');
 const literal="'"+scope+"'";
 // Handle closing quotes as well as unquoted identifiers. Queries are constructed
 // exclusively from server-owned strings and the schema's allowlisted columns.
 const reads=sql=>sql.replace(new RegExp('\\b(FROM|JOIN)\\s+'+tableToken,'gi'),(_m,kw,raw)=>{
  const n=checked(raw);
  return kw+' (SELECT '+tables[n].map(q).join(',')+' FROM '+q('d_'+n)+' WHERE demo_scope='+literal+')';
 });
 const rewrite=sql=>{
  sql=sql.trim();
  if(/^SELECT\s/i.test(sql))return reads(sql);
  let m=sql.match(new RegExp('^(INSERT(?: OR (?:IGNORE|REPLACE))? INTO)\\s+'+tableToken+'\\s*\\(([^)]+)\\)\\s*(VALUES\\s*\\(|SELECT\\s+)([\\s\\S]*)$','i'));
  if(m){
   const [,verb,raw,cols,tail,rest]=m,n=checked(raw);
   if(cols.split(',').some(k=>!tables[n].includes(unquote(k.trim()))))throw Error('Unrecognized demo column');
   let suffix=rest.replace(/ON CONFLICT\s*\(/gi,'ON CONFLICT(demo_scope,');
   // INSERT SELECT is used for the operation audit. No user text is SQL.
   if(/^SELECT/i.test(tail))suffix=reads(suffix);
   suffix=suffix.replace(/RETURNING\s+\*/i,'RETURNING '+tables[n].map(q).join(','));
   return verb+' '+q('d_'+n)+' (demo_scope,'+cols+') '+tail+literal+','+suffix;
  }
  m=sql.match(new RegExp('^UPDATE\\s+'+tableToken+'\\s+SET\\s+([\\s\\S]+?)\\s+WHERE\\s+([\\s\\S]+)$','i'));
  if(m){ const [,raw,sets,where]=m,n=checked(raw);if(/\bdemo_scope\b/i.test(sets))throw Error('Demo scope is immutable');return 'UPDATE '+q('d_'+n)+' SET '+sets+' WHERE demo_scope='+literal+' AND ('+reads(where)+')';}
  m=sql.match(new RegExp('^DELETE FROM\\s+'+tableToken+'\\s+WHERE\\s+([\\s\\S]+)$','i'));
  if(m){const [,raw,where]=m,n=checked(raw);return 'DELETE FROM '+q('d_'+n)+' WHERE demo_scope='+literal+' AND ('+reads(where)+')';}
  throw Error('Unsupported demo query');
 };
 return {prepare(sql){return db.prepare(rewrite(sql));},batch(stmts){return db.batch(stmts);}};
};
