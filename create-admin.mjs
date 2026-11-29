import {randomBytes} from 'node:crypto';
import {createAdministrator} from './auth.mjs';

const password = randomBytes(18).toString('base64url');
try {
  await createAdministrator(password);
  console.log('管理员已创建。请将以下登录信息保存到密码管理器。');
  console.log('账号 admin\n密码 ' + password);
} catch (error) {
  console.error(error.status ? error.message : '无法创建管理员，请检查本地数据目录。');
  process.exitCode = 1;
}
