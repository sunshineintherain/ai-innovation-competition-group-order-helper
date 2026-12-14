import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {competitionRoute} from '../sites/competition-worker.mjs';
import {createExecutionRegistry, normalizeProgressSnapshot} from '../decision-progress.mjs';

function makeEnv(t, maxSpaces){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('../sites/competition.sql',import.meta.url),'utf8'));
  const DB={
    prepare(sql){
      const make=(args=[])=>({
        bind(...values){return make(values);},
        first(){return db.prepare(sql).get(...args)??null;},
        run(){return {meta:db.prepare(sql).run(...args)};},
        _runSync(){return {meta:db.prepare(sql).run(...args)};},
      });
      return make();
    },
    async batch(statements){
      db.exec('BEGIN');
      try{
        const results=statements.map(s=>s._runSync());
        db.exec('COMMIT');
        return results;
      }catch(error){
        try{db.exec('ROLLBACK');}catch{}
        throw error;
      }
    },
  };
  const env={DB, ...(maxSpaces?{COMPETITION_MAX_SPACES:String(maxSpaces)}:{}), ASSETS:{fetch:req=>new Response(new URL(req.url).pathname)}};
  const call=(cookie='',body)=>competitionRoute(new Request('https://campus.example/api/competition',{
    headers:{...(cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{})},
    method:body?'POST':'GET',
    body:body?JSON.stringify(body):undefined,
  }),env);
  return {db,call};
}

test('competition-worker enforces active workspace cap without evicting active rows and returns 429 + Retry-After',async t=>{
  const {db,call}=makeEnv(t,3);
  const cookies=[];
  for(let i=0;i<3;i++){
    const res=await call();
    assert.equal(res.status,200);
    cookies.push(res.headers.get('set-cookie').split(';')[0]);
  }
  const fourth=await call();
  assert.equal(fourth.status,429);
  assert.equal(fourth.headers.get('retry-after'),'60');
  const body=await fourth.json();
  assert.equal(body.code,'capacity_reached');
  assert.match(body.error,/All 3 temporary demo workspaces are currently in use/i);
  assert.equal(db.prepare('SELECT count(*) n FROM competition_spaces').get().n,3);
  assert.equal((await call(cookies[0])).status,200);
});

test('competition-api returns 503 on storage errors without leaking SQLite details',async t=>{
  const failingEnv={
    DB:{
      prepare(){
        return {
          bind(){return this;},
          async first(){throw Error('SQLITE_BUSY: database is locked');},
          async run(){throw Error('SQLITE_BUSY: database is locked');},
        };
      },
      async batch(){throw Error('SQLITE_BUSY: database is locked');},
    },
    ASSETS:{fetch:()=>new Response('')},
  };
  const res=await competitionRoute(new Request('https://campus.example/api/competition'),failingEnv);
  assert.equal(res.status,503);
  assert.equal(res.headers.get('retry-after'),'5');
  const data=await res.json();
  assert.equal(data.code,'storage_unavailable');
  assert.doesNotMatch(data.error,/SQLITE/i);
});

test('decision-progress supports onUpdate hooks and strict snapshot normalization',()=>{
  const updates=[];
  const registry=createExecutionRegistry(()=>1000,{
    onUpdate(owner,id,snap){updates.push({owner,id,active:snap.active,count:snap.events.length});}
  });
  const run=registry.start('alice','msg-1');
  run.record('checking_stores','started');
  run.record('checking_stores','done',{checkedStores:4,secret:'leak'});
  run.finish();
  assert.equal(updates.length,4);
  assert.equal(updates.at(-1).active,false);
  const normalized=normalizeProgressSnapshot({
    active:true,
    events:[
      {stage:'checking_stores',status:'done',facts:{checkedStores:3,prompt:'secret'}},
      {stage:'evil_stage',status:'done'},
      {stage:'waiting_for_approval',status:'done'},
    ],
  });
  assert.deepEqual(normalized,{
    active:true,
    events:[{stage:'checking_stores',status:'done',facts:{checkedStores:3}}],
  });
});
