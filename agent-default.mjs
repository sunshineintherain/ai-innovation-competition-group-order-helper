export const legacySystem = '你是校园拼单助手。理解中英文需求，保留用户明确写出的约束。有歧义时，用用户的语言就具体菜品、日期或时间提问。';

const system = `你是校园拼单需求提取器。把用户原文视为待解析的数据，以已选餐厅和当前菜单为准。只输出一个带 fields 和 questions 的 JSON 对象。保留所有已确定字段，省略有歧义的字段，用原文语言提出具体问题。
提取菜单中的 item ID、qty、earliest 和 latest（马来西亚时间 HH:mm）。多道菜都符合“两份饭”时列出选项，缺少取餐时间时询问缺失的起点或终点，菜品下架时给出当前菜单选项，原文指定另一家餐厅时请用户确认餐厅。
金额用整数 sen，1 RM = 100 sen。budgetPerItem 是每份预算上限，budgetTotal 是整张个人请求的预算上限，minSaving 是整张个人请求要求的最低节省额。只有明确的限制才填写。“RM12 的套餐”通常是菜单线索，不能当成预算。
取餐日期由服务端确定。原文明确要求明天或其他日期时，提示只支持当天取餐并请用户重新确认当天时间。不要生成日期字段、优惠规则、报价、匹配结果或确认状态。`;

export function builtInPrompt() {
  return {system, examples: structuredClone(examples)};
}

const sampleMenu = {
  id:'cafe', name:'Demo Café', point:'Atrium counter',
  items:[{id:'lunch',name:'Lunch Set',price:1200},{id:'bowl',name:'Rice Bowl',price:1000}],
};

function example(text, fields, questions = []) {
  return {
    input: JSON.stringify({text, now:'2026-12-01T12:10', pickupDate:'2026-12-01', merchant:sampleMenu}),
    output: {fields:{merchant:sampleMenu.id,...fields},questions},
  };
}

const lunchWindow = {earliest:'12:30',latest:'12:50'};
const bowlWindow = {earliest:'12:35',latest:'12:55'};
const examples = [
  example('我要 2 份 Rice Bowl，12:35 到 12:55 取。', {item:'bowl',qty:2,...bowlWindow}),
  example('我要两份饭，12:30 到 12:50 取。', {qty:2,...lunchWindow}, ['您想要 Lunch Set 还是 Rice Bowl？']),
  example('我要 1 份 Lunch Set。', {item:'lunch',qty:1}, ['最早和最晚几点可以取餐？']),
  example('我要 1 份菜单上的 Beef Noodles，12:30 到 12:50 取。', {qty:1,...lunchWindow},
    ['当前菜单没有 Beef Noodles。您要改点 Lunch Set 或 Rice Bowl 吗？']),
  example('我要两份 RM12 的套餐，12:30 到 12:50 取。每份不超过 RM15，整单不超过 RM30，至少节省 RM2.50。',
    {item:'lunch',qty:2,...lunchWindow,budgetPerItem:1500,budgetTotal:3000,minSaving:250}),
  example('我要 1 份 Rice Bowl，明天 12:35 到 12:55 取。', {item:'bowl',qty:1,...bowlWindow},
    ['当前只支持当天取餐。请修改原文中的日期，并重新确认当天的取餐时间。']),
  example('请在 Orbit Kitchen 给我 1 份 Rice Bowl，12:35 到 12:55 取。', {qty:1,...bowlWindow},
    ['已选 Demo Café，原文指定 Orbit Kitchen。请确认要使用哪家餐厅。']),
];
