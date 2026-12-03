export const pickupTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const meetingChoices = ['校园主入口', '食堂入口', '宿舍公共大厅'];

export function normalizeHandoff(kind, custom, point) {
  if (kind === 'merchant' && typeof point === 'string' && point) return point;
  if (meetingChoices.includes(kind)) return kind;
  if (kind !== 'custom' || typeof custom !== 'string' || /[\p{Cc}\p{Cf}]/u.test(custom)) return null;
  const value = custom.trim();
  return value && value.length <= 80 ? value : null;
}

export function meetingFields(point, esc, existing) {
  const current = existing && existing !== point
    ? (meetingChoices.includes(existing) ? existing : 'custom')
    : '';
  return `<label>交接位置<select name="meeting" required>
    <option value="">请选择位置</option>
    <option value="merchant">商家取餐点：${esc(point)}</option>
    ${meetingChoices.map(place => `<option${place === current ? ' selected' : ''}>${esc(place)}</option>`).join('')}
    <option value="custom"${current === 'custom' ? ' selected' : ''}>自定义公共地点</option>
  </select></label>
  <label data-custom-meeting hidden>自定义交接位置<input name="customMeeting" maxlength="80"
    placeholder="例如：图书馆正门" value="${esc(current === 'custom' ? existing : '')}"></label>
  <small>其他地点仅记录为你的交接偏好，不会更改商家取餐点。请不要填写住址或房号。</small>`;
}

export function wireMeetingFields(form) {
  const sync = () => {
    const show = form.elements.meeting.value === 'custom';
    form.querySelector('[data-custom-meeting]').hidden = !show;
    form.elements.customMeeting.disabled = !show;
    form.elements.customMeeting.required = show;
  };
  form.elements.meeting.addEventListener('change', sync);
  sync();
}

export function timeChoices(slots, quoted, limit = 4) {
  const valid = [...new Set(slots)].filter(t => pickupTimePattern.test(t)).sort();
  if (!quoted) return valid.slice(0, limit);
  return [quoted, ...valid.filter(t => t !== quoted).sort((a,b) => {
    const mins = t => Number(t.slice(0,2))*60 + Number(t.slice(3));
    return Math.abs(mins(a)-mins(quoted))-Math.abs(mins(b)-mins(quoted));
  }).slice(0,limit-1)];
}
