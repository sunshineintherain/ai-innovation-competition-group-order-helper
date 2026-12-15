import {demoNow} from './board.mjs';
import {memberAction, syncMemberCatalog} from './member-board.mjs';

// Frozen campus day. All prices, thresholds and fees are integer sen.
const day = demoNow.slice(0, 10);
const shops = [
  {
    id:'palm-tea', name:'Palm Tea', point:'Library Plaza',
    open:'11:00', close:'20:00', cutoff:'19:45', prep:5, fee:300,
    pickupSlots:['13:00','17:30','18:00','18:30','19:00'],
    items:[
      {id:'milk-tea', name:'Milk Tea', price:650, stock:12, category:'Sugar-free drinks'},
      {id:'lemon-tea', name:'Lemon Tea', price:550, stock:8, category:'Drinks'},
      {id:'iced-cocoa', name:'Iced Cocoa', price:750, stock:5, category:'Drinks'},
    ],
    deal:{id:'tea-waiver',name:'Free delivery from RM12',type:'fee-waiver',threshold:1200},
  },
  {
    id:'grove-kitchen', name:'Grove Kitchen', point:'Student Centre Lobby',
    open:'10:30', close:'15:00', cutoff:'14:40', prep:10, fee:400, minimumSubtotal:1800,
    pickupSlots:['12:30','13:00','13:30','14:00'],
    items:[
      {id:'chicken-rice', name:'Chicken Rice', price:1100, stock:10, category:'Meals'},
      {id:'tofu-bowl', name:'Tofu Bowl', price:950, stock:7, category:'Meals'},
      {id:'egg', name:'Egg', price:200, stock:15, category:'Sides'},
    ],
    deal:{id:'lunch-deal',name:'RM5 off from RM20',type:'discount',threshold:2000,discount:500,cap:500},
  },
  {
    id:'snack-lab', name:'Snack Lab', point:'Sports Hall Entrance',
    open:'12:00', close:'21:00', cutoff:'20:30', prep:8, fee:200, minimumSubtotal:800,
    pickupSlots:['16:30','17:00','17:30','18:30','20:00'],
    items:[
      {id:'fries', name:'Fries', price:500, stock:6, category:'Snacks'},
      {id:'nuggets', name:'Nuggets', price:700, stock:4, category:'Snacks'},
      {id:'corn-cup', name:'Corn Cup', price:400, stock:9, category:'Snacks'},
    ],
    deal:{id:'snack-deal',name:'RM2 off from RM10',type:'discount',threshold:1000,discount:200,cap:200},
  },
];

function emptyBoard(mode) {
  return {mode, now:demoNow, directories:{demo:[],live:[]}, requests:[], groups:[],
    waiting:{}, activity:[], version:'initial'};
}

export function seedDemo(scenario = 0) {
  const accounts = ['Alex','Emma','Daniel'].map(name => ({id:name.toLowerCase(),name,role:'user'}));
  const members = {demo:emptyBoard('demo'),live:emptyBoard('live')};
  for (const {deal,...shop} of shops) {
    syncMemberCatalog(members,{...shop,demo:true,deliveryClass:1,offers:[{
      ...deal, scope:'any', thresholdBasis:'eligible-subtotal', stack:false,
      eligible:shop.items.map(item=>item.id), start:day+'T'+shop.open, end:day+'T'+shop.close,
    }]});
  }
  const shop = shops[scenario];
  const time = ['18:30','12:30','17:00'][scenario];
  const host = accounts[scenario === 1 ? 2 : 1];
  // LY1 is a synthetic matching key only. Pickup uses the shop's public landmark.
  memberAction(members,host,{type:'save',request:{
    merchant:shop.id,item:shop.items[0].id,qty:1,earliest:time,latest:time,dorm:'LY1',manualMatch:true,
  }},{assistant:true,requireDelivery:true});
  return {members,accounts};
}
