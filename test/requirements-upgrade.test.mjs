import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../board.mjs';
import {initialBoard} from '../member-board.mjs';
import {ensureTask, updateTask, editTask, taskUndoView, assessOption} from '../task-planner.mjs';

const empty=()=>ensureTask({});
const state=()=>({members:initialBoard(seed())});
const set=(task,field,value,level='hard')=>editTask(task,{field,value,level});
const quotes=(task,time,addons=[])=>assessOption(task,{time,pay:500,quantity:1,addons}).conflicts;

for(const [lang,prefer,before,wait,all,one,switchStore] of [
  ['English','I prefer pickup at 6:30.','I must collect it before 6:30.','I can wait another ten minutes.', "I don't want any snacks.", "I don't want this particular snack.",'I can switch stores but not products.'],
  ['Chinese','我偏好六点半取。','必须六点半前取。','我可以再等十分钟。','不要任何零食。','不要这一款零食。','店可以换，商品不能换。'],
])test(lang+' preferences, strict deadline, relative wait, refusal scope, compound switch',()=>{
  const task=empty();set(task,'time','18:00','soft');
  updateTask(task,prefer,{time:'06:30'});assert.equal(task.constraints.time.value,'18:30');assert.equal(task.constraints.time.level,'soft');assert.equal(task.constraints.deadline,undefined);
  const waiting=structuredClone(task);
  updateTask(waiting,wait);assert.equal(waiting.constraints.time.latest,'18:40');
  updateTask(task,before,{time:'06:30'});assert.equal(task.constraints.time.value,'18:30');assert.equal(task.constraints.deadline.value,'18:30');assert.equal(task.constraints.deadline.exclusive,true);
  assert.ok(!quotes(task,'18:29').some(c=>c.field==='deadline'));assert.ok(quotes(task,'18:30').some(c=>c.field==='deadline'));
  updateTask(task,wait);assert.equal(task.constraints.deadline.value,'18:30');assert.equal(task.clarifications.time,'would_relax_deadline');
  const oneTask=empty();updateTask(oneTask,one,{},state());assert.equal(oneTask.rejections.length,0);assert.equal(oneTask.clarifications.rejections,'unknown_rejected_item');
  updateTask(task,all,{},state());assert.equal(task.constraints.acceptAddons,undefined);assert.ok(task.rejections.some(r=>r.id==='addon_category:snack'));
  set(task,'merchant','暮色茶铺');set(task,'product','经典奶茶','soft');
  updateTask(task,switchStore);assert.equal(task.constraints.merchant.allowAny,true);assert.equal(task.constraints.product.level,'hard');assert.equal(task.constraints.product.value,'经典奶茶');
});

test('ambiguous, hypothetical or incidental hard edits are not committed',()=>{
  const task=empty();
  updateTask(task,'I prefer pickup at 6:30.',{time:'06:30'});assert.equal(task.clarifications.time,'ambiguous_daypart');assert.equal(task.constraints.time,undefined);
  updateTask(task,'I can wait another ten minutes.');assert.equal(task.clarifications.time,'missing_anchor');
  set(task,'time','18:00');set(task,'budget',1200);set(task,'merchant','Fern Table');set(task,'product','经典奶茶');
  const initial=structuredClone(task.constraints);
  updateTask(task,'What if I increase my budget by RM2?',{budget:200});assert.deepEqual(task.constraints,initial);
  updateTask(task,'What is on the menu at the other store?',{merchant:'Cafe',product:'tea'});assert.deepEqual(task.constraints,initial);
  updateTask(task,'最好19:00',{time:'19:00'});assert.deepEqual(task.constraints,initial);
  updateTask(task,'Change my budget to RM14.',{budget:1400});assert.equal(task.constraints.budget.value,1400);
});

test('item rejection and independent undo/redo remain serializable and check revisions',()=>{
 const task=empty();set(task,'product','经典奶茶');set(task,'budget',1200);
 updateTask(task,'不要茶冻，太甜',{product:'茶冻'},state());
 assert.equal(task.constraints.product.value,'经典奶茶');
 assert.ok(task.rejections.some(r=>r.id==='item:tea-jelly'));
 assert.ok(!task.rejections.some(r=>r.strategy==='addon'));
 assert.ok(taskUndoView(task).undoable.includes('item:tea-jelly'));
 let restored=JSON.parse(JSON.stringify(task));
 assert.throws(()=>editTask(restored,{operation:'undo',field:'product',expectedRevision:restored.revision-1}),/revision/i);
 editTask(restored,{operation:'undo',rejectionId:'item:tea-jelly',expectedRevision:restored.revision});
 assert.equal(restored.rejections.length,0);assert.equal(restored.constraints.budget.value,1200);
 assert.ok(taskUndoView(restored).redoable.includes('item:tea-jelly'));
 editTask(restored,{operation:'redo',rejectionId:'item:tea-jelly',expectedRevision:restored.revision});
 assert.equal(restored.rejections[0].id,'item:tea-jelly');
});

test('explicit main product stays when a separate no-add-ons clause is added',()=>{
 const task=empty();
 updateTask(task,'必须18:30，最多RM12，经典奶茶，不加购',{product:'经典奶茶'},state());
 assert.equal(task.constraints.product.value,'经典奶茶');assert.equal(task.constraints.acceptAddons.value,false);
});

test('field undo and redo do not roll back a newer different field',()=>{
 const task=empty();set(task,'budget',1200);set(task,'budget',1400);set(task,'quantity',2);
 editTask(task,{operation:'undo',field:'budget',expectedRevision:task.revision});
 assert.equal(task.constraints.budget.value,1200);assert.equal(task.constraints.quantity.value,2);
 editTask(task,{operation:'redo',field:'budget',expectedRevision:task.revision});
 assert.equal(task.constraints.budget.value,1400);assert.equal(task.constraints.quantity.value,2);
});

test('snack category refusal blocks actual snacks, not an unrelated verified add-on',()=>{
 const task=empty(), s=state();
 const shop=s.members.demo.directories.demo.find(s=>s.id==='evening-tea');
 assert.equal(shop.items.find(i=>i.id==='tea-jelly').category,'小食');
 set(task,'acceptAddons',true);
 updateTask(task,"I don't want any snacks.");
 const o={mode:'demo',merchant:shop.id,item:'milk-tea',time:'18:30',pay:600,quantity:1};
 assert.equal(assessOption(task,{...o,addons:[{item:'tea-jelly'}]},s).allowed,false);
 assert.equal(assessOption(task,{...o,addons:[{item:'milk-tea'}]},s).allowed,true);
});

test('compound natural clauses keep the main product and avoid indiscriminate refusal',()=>{
 const s=state(), task=empty();
 updateTask(task,'I need 1 cup of 经典奶茶 but no snacks.',{product:'经典奶茶'},s);
 assert.equal(task.constraints.product.value,'经典奶茶');
 assert.equal(task.constraints.acceptAddons,undefined);
 assert.equal(task.rejections[0].id,'addon_category:snack');
 set(task,'time','18:00','soft');
 updateTask(task,'I can wait another twenty-five minutes.');
 assert.equal(task.constraints.time.latest,'18:25');
});

test('a particular snack needs verified focused catalog context to resolve anaphora',()=>{
 const s=state(), text="I don't want this particular snack.";
 for(const [item,merchant,valid] of [['tea-jelly','evening-tea',true],['made-up','evening-tea',false],['milk-tea','evening-tea',false],['tea-jelly','other-store',false]]){
   const task=empty();
   updateTask(task,text,{},s,{focusedAddon:{mode:'demo',merchant,item}});
   assert.equal(task.rejections[0]?.id,valid?'item:tea-jelly':undefined);
   assert.equal(task.clarifications.rejections,valid?undefined:'unknown_rejected_item');
   assert.equal(task.constraints.acceptAddons,undefined);
 }
});

test('stated unambiguous time is a relative anchor and numeric noon keeps 24h convention',()=>{
 const task=empty();
 updateTask(task,'晚上7点拿',{time:'19:00'});
 assert.equal(task.constraints.time.level,'unconfirmed');
 updateTask(task,'还是喝无糖，晚半小时也没事',{sugar:'none'});
 assert.equal(task.constraints.time.latest,'19:30');
 const meal=empty();
 updateTask(meal,'Demo Café 12:30 1份 Lunch Set',{time:'12:30',product:'Lunch Set'});
 assert.equal(meal.constraints.time.value,'12:30');
 const midnight=empty();
 updateTask(midnight,'I prefer pickup at 12:30am.',{time:'12:30'});
 assert.equal(midnight.constraints.time.value,'00:30');
});
