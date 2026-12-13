export const draftNow = '2026-12-01T12:10';
export const products = {
  sugar:{id:'qa-sugar',name:'QA Sugar-free Black Tea',price:800,stock:6},
  milk:{id:'qa-milk',name:'QA Regular Milk Tea',price:700,stock:8},
  fruit:{id:'qa-fruit',name:'QA Fruit Tea',price:450,stock:6},
  jelly:{id:'qa-jelly',name:'QA Tea Jelly',price:100,stock:6},
};
export const multiShop = (id,items,options={})=>({
  id,name:id,point:id+' counter',demo:true,open:'12:00',close:'20:00',cutoff:'19:30',prep:10,
  fee:200,pickupSlots:['18:30','19:00'],items:structuredClone(items),offers:[],...options,
});
export const multiShops = ()=>[
  multiShop('qa-common',Object.values(products)),
  multiShop('qa-early',[products.sugar,products.jelly],{pickupSlots:['18:30'],fee:150}),
  multiShop('qa-late',[products.milk,products.fruit],{pickupSlots:['19:00'],fee:300}),
];
export const namedItem = (product,qty=1,options={})=>({match:'name',item:product.name,qty,...options});
export const multiPeople = ()=>[
  {id:'a',name:'Aster',budget:1000,latest:'18:40',preferred:'18:30',pickup:'group',
    lines:[namedItem(products.sugar,1,{sugarFree:true}),namedItem(products.jelly)]},
  {id:'b',name:'Birch',budget:2000,latest:'19:00',preferred:'19:00',pickup:'group',lines:[namedItem(products.milk,2)]},
  {id:'c',name:'Cedar',budget:700,latest:'19:00',preferred:'19:00',pickup:'subsidy',lines:[namedItem(products.fruit)]},
];
