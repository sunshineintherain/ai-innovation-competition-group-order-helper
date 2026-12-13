// Optional local runtime integration: npm install --no-save miniflare@4 esbuild
const {Miniflare}=require('miniflare');
const {buildSync}=require('esbuild');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
async function check(){
 const script=buildSync({stdin:{contents:"import {competitionRoute} from './sites/competition-worker.mjs';export default {fetch:competitionRoute}",resolveDir:process.cwd()},bundle:true,format:'esm',external:['node:*'],write:false}).outputFiles[0].text;
 const mf=new Miniflare({modules:true,script,compatibilityDate:'2026-04-01',compatibilityFlags:['nodejs_compat'],d1Databases:['DB']});
 try{
   const db=await mf.getD1Database('DB');
   await db.prepare(readFileSync('sites/competition.sql','utf8')).run();
   const url='https://campus.example/api/competition';
   const response=await mf.dispatchFetch(url);
   assert.equal(response.status,200);
   const cookie=response.headers.get('set-cookie').split(';')[0];
   const act=async body=>{
     const result=await mf.dispatchFetch(url,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
     assert.equal(result.status,200);
     return result.json();
   };
   const quote=(await act({op:'chat',text:'Milk Tea 18:30'})).quotes.find(q=>q.type==='join');
   await act({op:'join',ref:quote.ref});
   await act({op:'switch',student:'emma'});
   assert.equal((await act({op:'confirm'})).orders[0].status,'complete');
   console.log('workerd and D1 competition checkout passed');
 }finally{await mf.dispose()}
}
check().catch(error=>{console.error(error);process.exitCode=1});
