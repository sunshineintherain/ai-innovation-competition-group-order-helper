import test from 'node:test';
import assert from 'node:assert/strict';
import {actDemo,createDemo} from '../competition-core.mjs';

test('competition accepts bounds before the ideal and keeps only structured edits through storage', () => {
  let state = createDemo();
  const say = text => actDemo(state,{op:'chat',text});
  say('No later than 18:45, under RM15, two Milk Tea at 18:30');
  say('No store changes, no add-ons, private-notes-here');
  state = JSON.parse(JSON.stringify(state));
  say('改为两杯柠檬茶');
  const session = state.sessions.alex;
  assert.equal(session.prefs.budget,1500);
  assert.equal(session.prefs.product,'Lemon Tea');
  assert.equal(session.prefs.quantity,2);
  assert.equal(session.prefs.time,'18:30');
  assert.equal(session.task.constraints.time.level,'soft');
  assert.equal(session.task.constraints.deadline.value,'18:45');
  assert.equal(session.task.constraints.deadline.level,'hard');
  assert.deepEqual(session.task.rejections.map(r=>r.id).sort(),['addon:all','cross_store:all']);
  assert.doesNotMatch(JSON.stringify(state),/private-notes-here/);
  say('新任务，一份鸡饭，12:30');
  assert.equal(session.prefs.budget,undefined);
  assert.equal(session.prefs.product,'Chicken Rice');
  assert.equal(session.task.constraints.deadline,undefined);
  assert.deepEqual(session.task.rejections,[]);
});
