export function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

export function credentials(input) {
  const rawName = typeof input.name === 'string' ? input.name : '';
  const name = rawName.normalize('NFKC').trim();
  const length = [...name].length;
  if (length < 2 || length > 40 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(rawName)) {
    fail(400, '用户名须为 2 至 40 个字符，且不能包含换行或控制字符。');
  }
  if (typeof input.password !== 'string' || input.password.length < 10 || input.password.length > 128)
    fail(400, '密码长度须为 10 至 128 个字符。');
  return {name, login: name.toLowerCase(), password: input.password};
}
