import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {decisionStageView} from '../public/assistant-ui.mjs';

test('approved stage labels, no invented counts, and no internal reasoning',()=>{
  assert.deepEqual(decisionStageView({stage:'invented_stage',status:'done',facts:{checkedStores:250}},true),null);
  assert.equal(decisionStageView({stage:'checking_stores',status:'started',facts:{checkedStores:9}},true).detail,'');
  assert.equal(decisionStageView({stage:'checking_stores',status:'done',facts:{checkedStores:2,internal:'untrusted'}},true).detail,'2 stores checked');
  assert.equal(decisionStageView({stage:'calculating_prices',status:'done',facts:{checkedStores:5}},true).detail,'');
  assert.equal(decisionStageView({stage:'comparing_alternatives',status:'done',facts:{comparedOptions:0}},true).detail,'0 valid options compared');
  assert.equal(decisionStageView({stage:'waiting_for_approval',status:'waiting'},true).label,'Waiting for your approval');
});

test('replaces time-based theatrical progress and uses revisioned what-if controls',()=>{
  const code=readFileSync(new URL('../public/assistant-ui.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(code,/think-(ring|orb|text)/);
  assert.match(code,/assistant\/progress\?id=/);
  assert.match(code,/what_if_accept/);
  assert.match(code,/what_if_decline/);
});
