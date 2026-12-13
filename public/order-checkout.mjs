export const pickupTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dormGroups = [
  Array.from({length: 9}, (_, i) => `LY${i + 1}`),
  Array.from({length: 6}, (_, i) => `D${i + 1}`),
];
const dorms = new Set(dormGroups.flat());
export const isDorm = value => dorms.has(value);

export const deliveryClassOf = shop => shop?.deliveryClass === 1 ? 1 : 2;

export function deliveryLabel(shop) {
  return deliveryClassOf(shop) === 1 ? '一类 · 直送宿舍楼下' : '二类 · 仅送学校门口';
}

export function checkoutDelivery(shop, input) {
  if (!isDorm(input.dorm)) throw Error('请从列表选择宿舍楼。');
  if (deliveryClassOf(shop) === 1) return {dorm: input.dorm, deliveryClass: 1};
  if (typeof input.willPickup !== 'boolean') throw Error('请选择是否愿意去学校门口取餐。');
  return {dorm: input.dorm, deliveryClass: 2, willPickup: input.willPickup};
}

export function deliveryFields(shop, {dorm, willPickup} = {}) {
  const choice = (value, label, selected) => `<option value="${value}"${selected ? ' selected' : ''}>${label}</option>`;
  const gate = deliveryClassOf(shop) === 2;
  return `<label>宿舍楼<select name="dorm" required>
    <option value="">请选择宿舍楼</option>
    ${dormGroups.map((group, i) => `<optgroup label="${i === 0 ? 'LY' : 'D'}">${group.map(code => choice(code,code,code === dorm)).join('')}</optgroup>`).join('')}
  </select></label>
  <small>仅匹配同一栋宿舍楼的同学。</small>
  ${gate ? `<label>愿意去学校门口取整单，再带到宿舍楼下吗？<select name="willPickup" required>
    <option value="">请选择取餐意愿</option>
    ${choice('yes','愿意',willPickup === true)}
    ${choice('no','不愿意',willPickup === false)}
  </select></label><small>成单时优先安排愿意的人；若都不愿意，系统随机指定一位。</small>` : ''}`;
}

export function formDelivery(form) {
  const fields = new FormData(form);
  const answer = fields.get('willPickup');
  return {dorm: fields.get('dorm'), ...(answer ? {willPickup: answer === 'yes'} : {})};
}

export function timeChoices(slots, quoted, limit = 4) {
  const valid = [...new Set(slots)].filter(t => pickupTimePattern.test(t)).sort();
  if (!quoted) return valid.slice(0, limit);
  return [quoted, ...valid.filter(t => t !== quoted).sort((a,b) => {
    const mins = t => Number(t.slice(0,2))*60 + Number(t.slice(3));
    return Math.abs(mins(a)-mins(quoted))-Math.abs(mins(b)-mins(quoted));
  }).slice(0,limit-1)];
}
