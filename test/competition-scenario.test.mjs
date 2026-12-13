import test from 'node:test';
import assert from 'node:assert/strict';
import {competitionScenario} from '../scripts/competition-scenario.mjs';

test('English competition walkthrough is produced by the planner, not by hard-coded replies',async()=>{
  const frames=await competitionScenario();
  assert.equal(frames.length,8);
  assert.ok(frames.every(x=>x.orderWrites===0));
  assert.equal(frames[0].comparison[0].groupPrice,600);
  assert.deepEqual(frames[2].requirements,frames[3].requirements);
  assert.deepEqual(frames[2].requirements,frames[4].requirements);
  assert.equal(frames[6].replan,'partner_withdrew');
  assert.ok(frames[6].comparison.every(c=>c.groupPrice===null));
  assert.deepEqual(frames[7].requirements,frames[6].requirements);
});
