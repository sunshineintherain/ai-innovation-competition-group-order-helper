import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {planCleanup} from '../cleanup-members.mjs';

const admin = {id:'administrator', name:'Admin', role:'admin'};
function fixture() {
  const empty = () => ({requests:[], groups:[], activity:[], waiting:{}, directories:{demo:[],live:[]}});
  const demo = empty();
  demo.requests = [{id:'keepers-order', owner:admin.id, alias:admin.name},
    {id:'order-a', owner:'a', alias:'MemberA'}, {id:'order-b', owner:'b', alias:'MemberB'}];
  demo.groups = [{key:'group', ids:['order-a','order-b'], status:'complete',
    confirmed:['order-a','order-b'], contactConsent:{'order-a':true}}];
  demo.activity = ['Checked Admin’s new request.','Checked MemberA’s new request.','Checked 3 pickup requests against the catalog.'];
  demo.waiting = {'keepers-order':'keep', 'order-a':'remove'};
  demo.directories.demo = [{id:'catalog'}];
  return {legacy:{activity:['anonymous administrator demonstration']}, agent:{}, members:{demo,live:empty()},
    accounts:[{id:'a',name:'MemberA',role:'user'},{id:'b',name:'MemberB',role:'user'}],
    assistant:{a:{orderId:'order-a',history:[{role:'user',text:'test'}]},administrator:{history:[]}}};
}

test('cleanup scopes requests, completed group data, drafts and attributed logs by backend roles', () => {
  const state = fixture();
  const {next,totals,blockers,scopeFingerprint} = planCleanup(state,admin);
  assert.deepEqual(blockers,{mixedGroups:0,unknownOwners:0,adminDraftReferences:0});
  assert.deepEqual([totals.requests,totals.groups,totals.completed,totals.activity,totals.historyEntries,totals.waiting],[2,1,1,1,1,1]);
  assert.deepEqual(next.accounts,state.accounts);
  assert.deepEqual(next.legacy,state.legacy);
  assert.deepEqual(next.members.demo.directories,state.members.demo.directories);
  assert.deepEqual(next.members.demo.requests,[state.members.demo.requests[0]]);
  assert.deepEqual(next.members.demo.waiting,{'keepers-order':'keep'});
  assert.deepEqual(next.members.demo.activity,[state.members.demo.activity[0],state.members.demo.activity[2]]);
  assert.deepEqual(next.assistant,{administrator:{history:[]}});
  state.members.live.activity.push('Rechecked the board at 12:00 MYT.');
  assert.equal(planCleanup(state,admin).scopeFingerprint,scopeFingerprint);
  state.assistant.a.history[0].text='new text';
  assert.notEqual(planCleanup(state,admin).scopeFingerprint,scopeFingerprint);
});

test('mixed group blocks applying cleanup and leaves both sides in the preview', () => {
  const state = fixture();
  state.members.demo.groups[0].ids = ['order-a','keepers-order'];
  const {next,blockers} = planCleanup(state,admin);
  assert.equal(blockers.mixedGroups,1);
  assert.deepEqual(next.members.demo.groups,state.members.demo.groups);
  assert.deepEqual(next.members.demo.requests,state.members.demo.requests.slice(0,2));
});

test('the CLI preview preserves bytes and applying to a disposable file archives both inputs verbatim', () => {
  const directory = mkdtempSync(join(tmpdir(),'campus-cleanup-test-'));
  const store = join(directory,'state.json');
  const stateBytes = JSON.stringify(fixture());
  const adminBytes = JSON.stringify(admin);
  const run = (...args) => execFileSync(process.execPath,['cleanup-members.mjs',...args],
    {encoding:'utf8',env:{...process.env,CAMPUS_STATE:store}});
  try {
    writeFileSync(store,stateBytes);
    writeFileSync(store+'.admin',adminBytes);
    const preview = JSON.parse(run());
    assert.equal(readFileSync(store,'utf8'),stateBytes);
    assert.deepEqual(readdirSync(directory).sort(),['state.json','state.json.admin']);
    run('--apply',preview.scopeFingerprint,'--server-stopped');
    const backup = readdirSync(directory).find(name=>name.startsWith('cleanup-backup-'));
    assert.equal(readFileSync(join(directory,backup,'board.json'),'utf8'),stateBytes);
    assert.equal(readFileSync(join(directory,backup,'board.json.admin'),'utf8'),adminBytes);
    assert.equal(readFileSync(store+'.admin','utf8'),adminBytes);
    assert.ok(Object.values(JSON.parse(run()).totals).every(count=>count===0));
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});
