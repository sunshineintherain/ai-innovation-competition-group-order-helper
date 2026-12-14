import {createDemo, actDemo} from '../../competition-core.mjs';
const cases = [
 ['One Milk Tea at 18:30 under RM1','No add-ons this time'],
 ['One Milk Tea at 18:30 under RM12','Change the budget to RM8'],
 ['One Milk Tea at 18:30, no later than 18:45, under RM12'],
 ['One Milk Tea at 18:30 under RM12','What if I increase my budget to RM15?'],
 ['One Milk Tea at 18:30 under RM12','No store changes'],
 ['一杯奶茶，18:30，预算1元','这次不加购']
];
for (const conversation of cases) {
 const state=createDemo();
 for(const text of conversation) {
   const view=actDemo(state,{op:'chat',text});
   const {product,budget,time,quantity}=state.sessions.alex.prefs;
   console.log(JSON.stringify({text,product,budget,time,quantity,quotes:view.quotes.map(q=>[q.time,q.pay]),orders:view.orders.length}));
 }
}
