import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionRegistry} from '../decision-progress.mjs';

test('progress exposes only owner-scoped, validated execution facts',()=>{
  let now=1000;
  const registry=createExecutionRegistry(()=>now);
  const run=registry.start('alice','message');
  assert.deepEqual(registry.view('alice','message'),{active:true,events:[]});
  assert.deepEqual(registry.view('bob','message'),{active:false,events:[]});
  run.record('hidden_chain','done',{content:'private'});
  run.record('understanding','done',{checkedStores:99});
  assert.deepEqual(run.events(),[]);
  run.record('checking_stores','started',{checkedStores:25});
  run.record('checking_stores','done',{checkedStores:2,text:'private'});
  run.record('comparing_alternatives','started');
  run.record('comparing_alternatives','done',{comparedOptions:0});
  run.record('waiting_for_approval','waiting');
  run.finish();
  assert.deepEqual(registry.view('alice','message'),{active:false,events:[
    {stage:'checking_stores',status:'started'},
    {stage:'checking_stores',status:'done',facts:{checkedStores:2}},
    {stage:'comparing_alternatives',status:'started'},
    {stage:'comparing_alternatives',status:'done',facts:{comparedOptions:0}},
    {stage:'waiting_for_approval',status:'waiting'},
  ]});
  now+=120001;
  assert.deepEqual(registry.view('alice','message'),{active:false,events:[]});
});

test('terminal run cannot invent later stages and pending work is not marked completed',()=>{
  const run=createExecutionRegistry().start('u','m');
  run.record('understanding','started');
  run.finish();
  run.record('calculating_prices','started');
  assert.deepEqual(run.events(),[{stage:'understanding',status:'started'}]);
});
