import {scrypt, randomBytes, timingSafeEqual, randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync, mkdirSync, writeFileSync, linkSync, unlinkSync} from 'node:fs';

const derive = promisify(scrypt);
const root = dirname(fileURLToPath(import.meta.url));
export const store = resolve(process.env.CAMPUS_STATE || resolve(root, '.local', 'board.json'));
const adminFile = store + '.admin';

export function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

export function credentials(input) {
  const name = typeof input.name === 'string' ? input.name.trim().normalize('NFKC') : '';
  if (!/^[\p{L}\p{N}_-]{2,40}$/u.test(name)) fail(400, '账号须为 2 至 40 个字母、汉字、数字、下划线或连字符。');
  if (typeof input.password !== 'string' || input.password.length < 10 || input.password.length > 128)
    fail(400, '密码长度须为 10 至 128 个字符。');
  return {name, login: name.toLowerCase(), password: input.password};
}

export async function newAccount(name, password, role) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await derive(password, salt, 64)).toString('hex');
  return {id: randomUUID(), name, login: name.toLowerCase(), role, salt, hash};
}

export function whatsappNumber(value) {
  const number = typeof value === 'string' ? value.trim().replace(/[ ()-]/g, '') : '';
  if (!/^\+[1-9]\d{6,14}$/.test(number)) fail(400, '请输入包含国家或地区区号的 WhatsApp 号码，例如 +60123456789。');
  return number;
}

export function publicAccount({id, name, role, whatsapp}) {
  return {id, name, role, whatsappBound: Boolean(whatsapp)};
}

export async function verifyPassword(account, password) {
  const hash = await derive(password, account?.salt || 'unknown-account', 64);
  return Boolean(account && timingSafeEqual(hash, Buffer.from(account.hash, 'hex')));
}

export function administrator() {
  try { return JSON.parse(readFileSync(adminFile, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function createAdministrator(password) {
  const account = await newAccount('admin', credentials({name:'admin', password}).password, 'admin');
  mkdirSync(dirname(adminFile), {recursive:true});
  const payload = JSON.stringify(account);
  const temporary = adminFile + '.' + randomUUID() + '.tmp';
  writeFileSync(temporary, payload, {mode:0o600, flag:'wx'});
  try { linkSync(temporary, adminFile); }
  catch (error) {
    if (error.code === 'EEXIST') fail(409, '首位管理员已存在。');
    if (error.code === 'EPERM' || error.code === 'EXDEV' || error.code === 'ENOSYS' || error.code === 'ENOTSUP') {
      try { writeFileSync(adminFile, payload, {mode:0o600, flag:'wx'}); return; }
      catch (fallbackError) {
        if (fallbackError.code === 'EEXIST') fail(409, '首位管理员已存在。');
        throw fallbackError;
      }
    }
    throw error;
  }
  finally { try { unlinkSync(temporary); } catch {} }
}
