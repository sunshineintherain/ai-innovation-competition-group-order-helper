import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seed} from '../board.mjs';
import {initialBoard} from '../member-board.mjs';
import {initialAgent} from '../agent.mjs';
import {runNaturalTurn,syncNatural,naturalView} from '../natural-assistant.mjs';
import {createExecutionRegistry} from '../decision-progress.mjs';

function setup() {
  const user={id:'test-owner',name:'Synthetic learner',whatsappBound:true};
  let state={members:initialBoard(seed()),assistant:{},accounts:[user],agent:initialAgent()};
  const orders=()=>JSON.stringify([state.members,state.assistant[user.id]?.writes??{},state.assistant[user.id]?.orderId]);
  const task=()=>JSON.stringify(state.assistant[user.id].task);
  const view=()=>naturalView(state,user,state.assistant[user.id]);
  return {user,orders,task,view,reload:()=>{state=JSON.parse(JSON.stringify(state));},
    async say(text,extra={}) {
      const id=randomUUID(), progress=createExecutionRegistry().start(user.id,id);
      await runNaturalTurn({user,text,language:'en',messageId:id,progress,read:()=>state,write:fn=>{
        const next=structuredClone(state),out=fn(next)??{};
        if(out.commit){syncNatural(next,user.id);state=next;}
        return out.result;
      },...extra});
      progress.finish();
      return view();
    }};
}
const noModel={step:async()=>assert.fail('What-if must not invoke the model'),authorize:async()=>assert.fail('What-if must not authorize an order')};

test('what-if keeps formal requirements, orders and real quotes unchanged; decline and apply have different effects',async()=>{
  const h=setup();
  await h.say('暮色茶铺 1杯经典奶茶，预算最多12，最好18:30，可以晚十分钟');
  const before=h.task(), orders=h.orders();
  let result=await h.say('What if I increase my budget by RM2?',{model:noModel});
  assert.ok(result.whatIf?.id);
  assert.ok(result.whatIf.before);assert.ok(result.whatIf.after);
  assert.equal(result.requirements.constraints.budget.value,1200);
  assert.equal(h.task(),before);assert.equal(h.orders(),orders);
  assert.ok(result.execution.events.some(e=>e.stage==='waiting_for_approval' && e.status==='waiting'));
  h.reload();
  assert.equal(h.view().whatIf?.id,result.whatIf.id);
  await h.say('Decline this change',{action:{op:'what_if_decline',proposalId:result.whatIf.id}});
  assert.equal(h.view().whatIf,null);assert.equal(h.task(),before);assert.equal(h.orders(),orders);
  result=await h.say('如果预算增加2令吉？',{model:noModel});
  assert.ok(result.whatIf?.after);
  await h.say('Apply this change',{action:{op:'what_if_accept',proposalId:result.whatIf.id}});
  assert.equal(h.view().whatIf,null);assert.equal(h.view().requirements.constraints.budget.value,1400);
  assert.equal(h.view().requirements.constraints.time.value,'18:30');assert.equal(h.orders(),orders);
});

test('ordinary requirement edit stales a pending what-if; hypothetical containing order words cannot write',async()=>{
  const h=setup();
  await h.say('暮色茶铺 1杯经典奶茶，预算最多12，最好18:30，可以晚十分钟');
  const orders=h.orders();
  let result=await h.say('What if I increase my budget by RM2?',{model:noModel});
  const id=result.whatIf.id;
  await h.say('Edit budget',{action:{op:'requirements',edit:{field:'budget',value:1300}}});
  await assert.rejects(h.say('Apply old change',{action:{op:'what_if_accept',proposalId:id}}),{status:409});
  const before=h.task();
  result=await h.say('What if I immediately place the order?',{model:noModel});
  assert.equal(result.whatIf,null);assert.equal(h.task(),before);assert.equal(h.orders(),orders);
});
