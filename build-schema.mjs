import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
const modules=JSON.parse(fs.readFileSync('pack.json')).apps;
const specs={};
let stmts=[];
for(const m of modules){
 const db=new DatabaseSync(':memory:');
 db.exec(fs.readFileSync('apps/'+m.slug+'/schema/app.sql','utf8'));
 if(m.kit)db.exec(fs.readFileSync('apps/'+m.slug+'/functions/_kit/schema.sql','utf8'));
 const prefix='m'+m.no+'_';
 const tables=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
 specs[m.slug]={prefix,kit:!!m.kit,tables:{}};
 for(const {name,sql} of tables){
  specs[m.slug].tables[name]=db.prepare('PRAGMA table_info("'+name+'")').all().map(c=>c.name);
  stmts.push(sql.replace(/^(CREATE TABLE(?: IF NOT EXISTS)?\s+)(\w+)/i,(_a,b,c)=>b+prefix+c).replace(/(REFERENCES\s+)(\w+)/gi,(_a,b,c)=>b+prefix+c));
 }
 for(const {sql} of db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all())stmts.push(sql.replace(/^(CREATE (?:UNIQUE )?INDEX(?: IF NOT EXISTS)?\s+)(\w+)/i,(_a,b,c)=>b+prefix+c).replace(/(\sON\s+)(\w+)/i,(_a,b,c)=>b+prefix+c));
 db.close();
}
stmts.push('CREATE TABLE IF NOT EXISTS hosted_config (key TEXT PRIMARY KEY, value TEXT NOT NULL)','CREATE TABLE IF NOT EXISTS hosted_users (module TEXT NOT NULL, id TEXT NOT NULL, email TEXT NOT NULL, password_hash TEXT NOT NULL, PRIMARY KEY(module,id), UNIQUE(module,email))','CREATE TABLE IF NOT EXISTS hosted_sessions (module TEXT NOT NULL, digest TEXT NOT NULL, uid TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(module,digest))','CREATE INDEX IF NOT EXISTS hosted_sessions_uid ON hosted_sessions(module,uid)');
fs.mkdirSync('drizzle/meta',{recursive:true});
fs.writeFileSync('drizzle/0000_foundry.sql',stmts.map(s=>s.replace(/;\s*$/,'')+';').join('\n--> statement-breakpoint\n')+'\n');
fs.writeFileSync('drizzle/meta/_journal.json',JSON.stringify({version:"7",dialect:"sqlite",entries:[{idx:0,version:"6",when:Date.now(),tag:"0000_foundry",breakpoints:true}]},null,2));
fs.mkdirSync('.generated',{recursive:true});
fs.writeFileSync('.generated/specs.json',JSON.stringify(specs));
const test=new DatabaseSync(':memory:');test.exec(fs.readFileSync('drizzle/0000_foundry.sql','utf8'));console.log('Validated',test.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n,'tables');
