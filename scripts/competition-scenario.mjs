import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seed} from '../board.mjs';
import {initialBoard,memberAction} from '../member-board.mjs';
import {initialAgent} from '../agent.mjs';
import {naturalView,runNaturalTurn,syncNatural} from '../natural-assistant.mjs';
import {createExecutionRegistry} from '../decision-progress.mjs';

export async function competitionScenario({model}={}) {
  const user={id:'competition-a',name:'Demo Student',whatsappBound:true};
  const peer={id:'competition-b',name:'Demo Partner',whatsappBound:true};
  let state={members:initialBoard(seed()),assistant:{},accounts:[user,peer],agent:initialAgent()};
  const shop=state.members.demo.directories.demo.find(s=>s.id==='evening-tea');
  // Translate only display strings in the disposable fixture so the demo is fully English.
  shop.name='Dusk Tea';shop.point='Dusk Tea counter';
  shop.items.find(i=>i.id==='milk-tea').name='Classic Milk Tea';
  memberAction(state.members,peer,{type:'save',request:{merchant:shop.id,item:'milk-tea',qty:3,
    point:shop.point,earliest:'18:30',latest:'18:30',manualMatch:true,dorm:'LY1',willPickup:false}},
    {assistant:true,newId:'demo-peer'});
  const orders=()=>JSON.stringify(state.members);
  let fixtureOrders=orders();
  const active=()=>state.assistant[user.id];
  const get=()=>naturalView(state,user,active());
  const frames=[];
  function capture(event,input) {
    const result=get();
    const orderWrites=Object.keys(active().writes??{}).length;
    assert.equal(orderWrites,0);
    assert.equal(orders(),fixtureOrders,'unauthorized order-side state mutation');
    const latest=result.history.at(-1);
    frames.push({event,input,reply:latest?.text,requirements:result.requirements,
      execution:result.execution.events,comparison:result.comparison?.cards.map(c=>({expired:c.invalid,...c.decision})),
      conflicts:result.comparison?.conflicts,whatIf:result.whatIf?{
        before:result.whatIf.before,after:result.whatIf.after,proposedChanges:result.whatIf.proposedChanges,
      }:null,replan:result.replan?.cause??null,orderWrites,mode:result.modelStatus});
  }
  async function say(text,event,action) {
    const messageId=randomUUID(), progress=createExecutionRegistry().start(user.id,messageId);
    await runNaturalTurn({user,text,messageId,action,language:'en',requireCheckout:true,model,progress,
      read:()=>state,write:fn=>{
        const next=structuredClone(state),out=fn(next)??{};
        if(out.commit){syncNatural(next,user.id);state=next;}
        return out.result;
      }});
    progress.finish();capture(event,text);
    if(model && !action && !/what if|would adding/i.test(text))
      assert.equal(get().modelStatus,'ready','provider fallback is not a real-model pass');
  }
  await say('I want 1 cup of Classic Milk Tea from Dusk Tea. My budget is RM12. I prefer pickup at 6:30 pm.','Set preferences');
  assert.equal(get().requirements.constraints.budget.value,1200);
  assert.equal(get().requirements.constraints.time.value,'18:30');
  await say("I don't want any snacks.",'Reject add-ons');
  assert.ok(get().requirements.rejections.some(r=>r.strategy==='addon_category' && r.item==='snack'));
  await say('I must collect it before 6:35 pm.','Tighten deadline');
  assert.equal(get().requirements.constraints.deadline.exclusive,true);
  const base=JSON.stringify(get().requirements);
  await say('What if I increase my budget by RM2?','Run a read-only preview');
  assert.equal(JSON.stringify(get().requirements),base);
  const id=get().whatIf?.id;
  assert.ok(id && get().whatIf.after);
  await say('Keep my original budget.','Decline preview',{op:'what_if_decline',proposalId:id});
  assert.equal(JSON.stringify(get().requirements),base);
  await say('Use the Match fastest setting.','Rank by fastest match',{op:'requirements',edit:{ranking:'fast'}});
  const joinBefore=get().comparison.cards.find(c=>c.type==='join');
  assert.ok(joinBefore);
  memberAction(state.members,peer,{type:'withdraw',id:'demo-peer'});
  fixtureOrders=orders();syncNatural(state);
  capture('Synthetic partner withdraws','[Independent fixture event: partner withdraws]');
  assert.equal(get().replan.cause,'partner_withdrew');
  assert.ok(get().history.flatMap(h=>h.cards).filter(c=>c.ref===joinBefore.ref).every(c=>c.invalid));
  state=JSON.parse(JSON.stringify(state));capture('Refresh restores requirements','[Reload saved task]');
  return frames;
}
