import assert from 'node:assert/strict';
import {evaluate} from '../../../engine.mjs';

// Synthetic variant of test/engine.test.mjs. No network or stored accounts.
const date = '2026-11-25';
const now = date + 'T12:10';
const shop = {
  id:'demo',name:'Demo Cafe',point:'Commons counter',open:'10:00',close:'15:00',
  cutoff:'14:00',prep:10,fee:0,
  items:[{id:'set',name:'Lunch set',price:1200,stock:5},{id:'bowl',name:'Rice bowl',price:1000,stock:5}],
  offers:[{id:'lunch',name:'Lunch',scope:'group',threshold:2000,discount:400,
    eligible:['set','bowl'],start:date+'T11:00',end:date+'T13:00',stack:false}]
};
const a = {id:'a',alias:'A',merchant:shop.id,point:shop.point,date,qty:1,assistant:true,
  item:'set',earliest:'12:20',latest:'12:50',budgetTotal:1000,minSaving:0};
const b = {...a,id:'b',alias:'B',item:'bowl',earliest:'12:35',latest:'13:00',budgetTotal:900};
const c = {...b,id:'c',alias:'C',earliest:'12:30',latest:'12:45'};
const short = structuredClone(shop);
short.offers[0].threshold=2201;
const out = structuredClone(shop);
out.items[1].stock=0;
const cases=[
  ['initial',[a,b],shop,'12:35'],
  ['withdrawn',[a],shop,null],
  ['replacement',[a,c],shop,'12:30'],
  ['late',[a,{...b,earliest:'12:55'}],shop,null],
  ['one-sen-short',[a,b],short,null],
  ['sold-out',[a,b],out,null],
  ['budget',[{...a,budgetTotal:981},b],shop,null]
];
console.log('case,ids,pickup,total_sen,first_sen,second_sen');
for (const [label,requests,merchant,pickup] of cases) {
  const {groups}=evaluate({requests,merchants:[merchant],now});
  const observed=groups.map(g=>[g.ids,g.pickup,g.total,...g.rows.map(r=>r.pay)]);
  assert.deepEqual(observed,pickup?[[requests.map(r=>r.id),pickup,1800,982,818]]:[],label);
  const g=groups[0];
  console.log([label,g?.ids.join('+'),g?.pickup,g?.total,g?.rows[0].pay,g?.rows[1].pay].join(','));
}
