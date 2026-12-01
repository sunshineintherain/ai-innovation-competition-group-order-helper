import http from 'node:http';
import net from 'node:net';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const APP_NAME = 'campus-group-order-assistant';
const MIN_NODE_MAJOR = 20;
const rootDir = dirname(fileURLToPath(import.meta.url));

function canonicalPath(filePath) {
  const abs = resolve(filePath);
  let real = abs;
  try { real = realpathSync.native(abs); } catch {}
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

export function parsePort(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 4173;
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number(trimmed);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

export function supportsWatch(execPath = process.execPath) {
  if (process.env.CAMPUS_NO_WATCH === '1') return false;
  try {
    const help = execFileSync(execPath, ['--help'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000});
    return /\B--watch\b/.test(help);
  } catch {
    return false;
  }
}

export function probeHealth(port, timeoutMs = 2000) {
  return new Promise((resolveProbe) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolveProbe(result);
    };
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/api/health',
      method: 'GET',
      agent: false,
      headers: {
        Host: `127.0.0.1:${port}`,
        Connection: 'close',
        Accept: 'application/json',
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(body); } catch {}
        finish({ok: true, status: res.statusCode ?? 0, json, body});
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(Object.assign(new Error('Health check timed out'), {code: 'ETIMEDOUT'}));
    });
    req.on('error', (error) => {
      finish({ok: false, code: error.code || 'ERROR', error: error.message});
    });
    req.end();
  });
}

export function checkPortAvailable(port) {
  return new Promise((resolveCheck) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', (error) => {
      resolveCheck({available: false, code: error.code || 'ERROR', message: error.message});
    });
    tester.listen({host: '127.0.0.1', port, exclusive: true}, () => {
      tester.close(() => resolveCheck({available: true}));
    });
  });
}

export function openBrowser(url) {
  if (process.env.CAMPUS_NO_BROWSER === '1') return true;
  if (!/^http:\/\/127\.0\.0\.1:\d+\/\?build=[a-f0-9]{64}$/.test(url)) return false;

  if (process.platform === 'win32') {
    const cmdExe = process.env.ComSpec || 'cmd.exe';
    const cmdAttempt = spawnSync(cmdExe, ['/d', '/c', 'start', '', url], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 5000,
    });
    if (!cmdAttempt.error && cmdAttempt.status === 0) return true;

    const psAttempt = spawnSync('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-Command', 'Start-Process -FilePath $env:CAMPUS_OPEN_URL -ErrorAction Stop',
    ], {
      env: {...process.env, CAMPUS_OPEN_URL: url},
      stdio: 'ignore',
      windowsHide: true,
      timeout: 8000,
    });
    return !psAttempt.error && psAttempt.status === 0;
  }

  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const attempt = spawnSync(opener, [url], {stdio: 'ignore', timeout: 5000});
  return !attempt.error && attempt.status === 0;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function loadBuildId() {
  try {
    const mod = await import('./release.mjs');
    if (typeof mod.buildId !== 'string' || !/^[a-f0-9]{64}$/.test(mod.buildId)) {
      throw new Error('Invalid buildId format');
    }
    return mod.buildId;
  } catch (error) {
    console.error('[ERROR] Could not verify this installation. Check that all project files are complete.');
    console.error('【错误】无法校验项目文件完整性，请确认已完整解压全部项目文件。');
    console.error(`Details / 详细信息: ${error?.message || error}`);
    process.exit(4);
  }
}

async function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (!Number.isInteger(major) || major < MIN_NODE_MAJOR) {
    console.error(`[ERROR] Detected Node.js ${process.version}. Node.js ${MIN_NODE_MAJOR}+ (22 or 24 LTS recommended) is required.`);
    console.error(`【错误】当前 Node.js 版本过低（${process.version}），需要 Node.js ${MIN_NODE_MAJOR} 及以上（推荐 22 或 24 LTS）。`);
    console.error('Download / 下载地址: https://nodejs.org/');
    process.exit(1);
  }

  const port = parsePort(process.env.PORT);
  if (port === null) {
    console.error(`[ERROR] Invalid PORT="${process.env.PORT}". Set PORT to an integer between 1 and 65535.`);
    console.error(`【错误】端口设置无效（PORT=${process.env.PORT}），请设为 1 到 65535 之间的整数。`);
    process.exit(1);
  }

  const baseUrl = `http://127.0.0.1:${port}`;
  const buildId = await loadBuildId();
  const launchUrl = `${baseUrl}/?build=${buildId}`;

  const existing = await probeHealth(port, 2000);
  if (existing.ok) {
    if (existing.status === 200 && existing.json?.application === APP_NAME && existing.json?.buildId === buildId) {
      console.log(`Campus Group Order Assistant is already running at ${baseUrl}.`);
      console.log(`校园拼单助手已在运行：${baseUrl}，正在打开浏览器...`);
      if (openBrowser(launchUrl)) {
        process.exit(0);
      }
      console.error(`[WARN] The website is running at ${baseUrl}, but Windows could not open the browser automatically.`);
      console.error(`【提示】网站已在 ${baseUrl} 运行，但无法自动打开浏览器，请手动在浏览器中访问上述地址。`);
      process.exit(3);
    }

    if (existing.json?.application === APP_NAME) {
      console.error(`[ERROR] Port ${port} is running an older or different-directory Campus Group Order Assistant instance.`);
      console.error('Close the old server window, then run this launcher again (or set a different PORT).');
      console.error(`【错误】端口 ${port} 正在运行旧版本或其他目录的校园拼单服务。`);
      console.error('请先关闭旧的服务窗口后再双击启动，或在环境变量中设置其他 PORT。');
    } else {
      console.error(`[ERROR] Port ${port} is already occupied by another service.`);
      console.error('Close the program using that port, or set a different PORT (e.g. set PORT=4174) and try again.');
      console.error(`【错误】端口 ${port} 已被其他程序占用。`);
      console.error('请关闭占用该端口的程序，或更换端口（例如先执行 set PORT=4174）后再启动。');
    }
    process.exit(1);
  }

  const portCheck = await checkPortAvailable(port);
  if (!portCheck.available) {
    if (portCheck.code === 'EACCES') {
      console.error(`[ERROR] Cannot listen on 127.0.0.1:${port} (EACCES - port may be reserved by Windows/Hyper-V).`);
      console.error('Try running with another port, e.g.: set PORT=4174');
      console.error(`【错误】无法监听本机端口 ${port}（EACCES，可能被 Windows/Hyper-V 保留）。`);
      console.error('请尝试更换端口启动，例如在命令行执行 set PORT=4174 后再运行启动脚本。');
    } else {
      console.error(`[ERROR] Port ${port} is unavailable (${portCheck.code}: ${portCheck.message}).`);
      console.error('Close the old server window or other program using this port, then run this launcher again.');
      console.error(`【错误】端口 ${port} 不可用（${portCheck.code}）。请关闭占用该端口的窗口后重试。`);
    }
    process.exit(1);
  }

  const useWatch = supportsWatch(process.execPath);
  if (!useWatch && process.env.CAMPUS_NO_WATCH !== '1') {
    console.warn('[WARN] Current Node.js build does not support --watch; starting server without auto-reload.');
    console.warn('【提示】当前 Node.js 环境不支持 --watch 参数，将以普通模式启动服务。');
  }

  console.log(`Starting Campus Group Order Assistant on ${baseUrl} ...`);
  console.log(`正在启动校园拼单助手（${baseUrl}）...`);

  const serverPath = join(rootDir, 'server.mjs');
  const args = useWatch ? ['--watch', serverPath] : [serverPath];
  const child = spawn(process.execPath, args, {
    cwd: rootDir,
    env: {...process.env, PORT: String(port)},
    stdio: 'inherit',
  });

  let stopping = false;
  let childExited = false;
  let childExitCode = 1;
  let ready = false;

  const stopChild = () => {
    stopping = true;
    if (!childExited && child.pid) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {stdio: 'ignore', windowsHide: true});
      }
      try { child.kill(); } catch {}
    }
  };
  process.on('SIGINT', stopChild);
  process.on('SIGTERM', stopChild);

  const childDone = new Promise((resolveDone) => {
    child.on('error', (error) => {
      childExited = true;
      childExitCode = 1;
      console.error(`[ERROR] Failed to start server process: ${error.message}`);
      console.error(`【错误】启动服务进程失败：${error.message}`);
      resolveDone();
    });
    child.on('exit', (code, signal) => {
      childExited = true;
      childExitCode = stopping ? 0 : (code ?? (signal ? 1 : 0));
      resolveDone();
    });
  });

  const maxAttempts = 40;
  for (let i = 0; i < maxAttempts && !childExited && !stopping; i++) {
    await sleep(300);
    if (childExited || stopping) break;
    const probe = await probeHealth(port, 1000);
    if (probe.ok && probe.status === 200 && probe.json?.application === APP_NAME && probe.json?.buildId === buildId) {
      ready = true;
      if (!openBrowser(launchUrl)) {
        console.log(`Please open ${baseUrl} in your browser.`);
        console.log(`未能自动打开浏览器，请手动访问：${baseUrl}`);
      }
      console.log('Keep this window open while using the site. Press Ctrl+C to stop.');
      console.log('使用期间请保持此窗口打开，按 Ctrl+C 可停止服务。');
      break;
    }
  }

  if (!ready && !childExited && !stopping) {
    console.error(`[ERROR] Server did not pass health check at ${baseUrl}/api/health within 12 seconds.`);
    console.error('Check any error messages printed above, then fix the issue and try again.');
    console.error(`【错误】服务在 12 秒内未能通过健康检查（${baseUrl}/api/health），请查看上方报错信息后重试。`);
    stopChild();
    await childDone;
    process.exit(1);
  }

  await childDone;
  if (!stopping && (!ready || childExitCode !== 0)) {
    console.error(`[ERROR] Server exited unexpectedly (code ${childExitCode}).`);
    console.error(`【错误】服务意外退出（退出码 ${childExitCode}），请查看上方报错信息。`);
    process.exit(childExitCode || 1);
  }
  process.exit(0);
}

if (process.argv[1] && canonicalPath(fileURLToPath(import.meta.url)) === canonicalPath(process.argv[1])) {
  main().catch((error) => {
    console.error('[ERROR] Unexpected launcher failure:', error?.message || error);
    console.error('【错误】启动器发生未预期异常：', error?.message || error);
    process.exit(1);
  });
}
