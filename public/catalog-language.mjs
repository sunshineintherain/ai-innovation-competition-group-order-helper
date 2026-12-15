// Match only the shipped synthetic catalog. IDs keep similarly named drinks distinct.
const teaLabels = {
  'evening-tea': ['暮色茶铺','Evening Tea',['经典奶茶','Classic Milk Tea'],['茶冻','Tea Jelly']],
  'courtyard-tea': ['庭院茶屋','Courtyard Tea',['乌龙奶茶','Oolong Milk Tea']],
  'library-milk-tea': ['图书馆茶摊','Library Tea',['经典奶茶','Classic Milk Tea'],['无糖红茶奶茶','Sugar-free Black Milk Tea']],
  'residence-milk-tea': ['宿舍茶摊','Residence Tea',['焙香奶茶','Roasted Milk Tea'],['无糖茉莉奶茶','Sugar-free Jasmine Milk Tea']]
};
const aliases = new Map([
  ['暮色茶铺取货柜台','Evening Tea counter'],['庭院茶屋取货柜台','Courtyard Tea counter'],
  ['图书馆入口茶摊','Library entrance tea stand'],['宿舍服务台茶摊','Residence service desk tea stand'],
  ...Object.values(teaLabels).flatMap(([zh,en,...items])=>[[zh,en],...items]),
  ['奶茶','Milk Tea'],['小食','Snack'],['无糖','Sugar-free']
]);
export function catalogEnglish(value) {
  let text = String(value ?? '');
  for (const [zh,en] of aliases) text = text.replaceAll(zh,en);
  return text;
}
