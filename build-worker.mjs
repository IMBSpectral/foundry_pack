import fs from 'node:fs';
fs.mkdirSync('.generated',{recursive:true});
import path from 'node:path';
import zlib from 'node:zlib';
import {build} from './apps/customer-order/node_modules/esbuild/lib/main.js';
const modules=JSON.parse(fs.readFileSync('pack.json')).apps;
const handlers=[];
for(const m of modules){
 const names=m.slug==='heat-production'?['auth','summary','part-masters','part-moulds']:['api'];
 const entries=[];
 for(const n of names){
  const result=await build({entryPoints:[`apps/${m.slug}/functions/${n}.ts`],bundle:true,write:false,format:'iife',globalName:'appHandler',minify:true,platform:'browser',target:'es2022',define:{'process.env':'adapterEnv','fetch':'adapterFetch'},plugins:[{name:'ignore-local-dns',setup(b){b.onResolve({filter:/^node:dns$/},()=>({path:'dns',namespace:'empty-dns'}));b.onLoad({filter:/.*/,namespace:'empty-dns'},()=>({contents:'export const promises={lookup:async()=>{throw new Error("Local DNS unsupported")}}'}));}}]});
  entries.push(JSON.stringify(n)+':(adapterEnv,adapterFetch)=>{'+result.outputFiles[0].text+';return appHandler.default;}');
 }
 handlers.push(JSON.stringify(m.slug)+':{'+entries.join(',')+'}');
}
fs.writeFileSync('.generated/handlers.mjs','export default {'+handlers.join(',')+'};');
const assets={};
const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.woff2':'font/woff2'};
const embed=(key,file)=>{const raw=fs.readFileSync(file);assets[key]=[types[path.extname(file)]||'application/octet-stream',zlib.gzipSync(raw,{level:9}).toString('base64')];};
for(const f of ['index.html','suite.css','suite.js'])embed(f==='index.html'?'/':'/'+f,'web/'+f);
for(const f of ['operations.html','operations.js','operations.css'])embed(f==='operations.html'?'/operations/':'/'+f,'web/'+f);
for(const m of modules){const dir='apps/'+m.slug+'/dist';for(const f of fs.readdirSync(dir,{recursive:true})){const file=dir+'/'+f;if(fs.statSync(file).isFile())embed('/modules/'+m.slug+'/'+f,file);}}
fs.writeFileSync('.generated/assets.json',JSON.stringify(assets));
fs.mkdirSync('dist/server',{recursive:true});
await build({entryPoints:['worker/index.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,outfile:'dist/server/index.js'});
if(fs.existsSync('.openai/hosting.json')){fs.mkdirSync('dist/.openai',{recursive:true});fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');}
console.log('Worker built:',fs.statSync('dist/server/index.js').size,'bytes;',Object.keys(assets).length,'assets');
