import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildId} from '../release.mjs';
import {parsePort, supportsWatch, probeHealth, checkPortAvailable} from '../launch.mjs';

const rootDir = path.dirname(fileURLToPath(new URL('../release.mjs', import.meta.url)));

test('release.mjs outputs identical buildId across path casing and drive letter case', () => {
  assert.match(buildId, /^[a-f0-9]{64}$/);
  const direct = execFileSync(process.execPath, [path.join(rootDir, 'release.mjs')], {encoding: 'utf8'}).trim();
  assert.equal(direct, buildId);

  if (process.platform === 'win32') {
    const abs = path.join(rootDir, 'release.mjs');
    const lowerDrive = abs[0].toLowerCase() + abs.slice(1);
    const upperDrive = abs[0].toUpperCase() + abs.slice(1);
    const upperDir = path.join(rootDir.toUpperCase(), 'release.mjs');

    assert.equal(execFileSync(process.execPath, [lowerDrive], {encoding: 'utf8'}).trim(), buildId);
    assert.equal(execFileSync(process.execPath, [upperDrive], {encoding: 'utf8'}).trim(), buildId);
    assert.equal(execFileSync(process.execPath, [upperDir], {encoding: 'utf8'}).trim(), buildId);
  }
});

test('Windows .cmd launchers are pure ASCII, CRLF-only, no BOM, and covered by .gitattributes', () => {
  const attrs = readFileSync(path.join(rootDir, '.gitattributes'), 'utf8');
  assert.match(attrs, /^\*\.cmd\s+text\s+eol=crlf\s*$/m);

  for (const name of ['启动网站.cmd', '创建管理员.cmd']) {
    const bytes = readFileSync(path.join(rootDir, name));
    assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${name} must not have UTF-8 BOM`);
    for (let i = 0; i < bytes.length; i++) {
      assert.ok(bytes[i] <= 127, `${name} byte ${i} must be ASCII`);
      if (bytes[i] === 0x0a) {
        assert.equal(bytes[i - 1], 0x0d, `${name} must use CRLF line endings (bare LF at byte ${i})`);
      }
    }
  }
});

test('launch.mjs parsePort and supportsWatch handle valid and invalid inputs', () => {
  assert.equal(parsePort(undefined), 4173);
  assert.equal(parsePort(''), 4173);
  assert.equal(parsePort(' 4180 '), 4180);
  assert.equal(parsePort('0'), null);
  assert.equal(parsePort('65536'), null);
  assert.equal(parsePort('abc'), null);
  assert.equal(parsePort('-1'), null);

  assert.equal(supportsWatch(process.execPath), true);
  const prev = process.env.CAMPUS_NO_WATCH;
  process.env.CAMPUS_NO_WATCH = '1';
  try {
    assert.equal(supportsWatch(process.execPath), false);
  } finally {
    if (prev === undefined) delete process.env.CAMPUS_NO_WATCH;
    else process.env.CAMPUS_NO_WATCH = prev;
  }
});

test('launch.mjs probeHealth bypasses HTTP_PROXY and checkPortAvailable detects occupied ports', async () => {
  const srv = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({application: 'campus-group-order-assistant', buildId}));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const prevHttp = process.env.HTTP_PROXY;
  const prevHttps = process.env.HTTPS_PROXY;
  process.env.HTTP_PROXY = 'http://127.0.0.1:1';
  process.env.HTTPS_PROXY = 'http://127.0.0.1:1';
  try {
    const health = await probeHealth(port, 2000);
    assert.equal(health.ok, true);
    assert.equal(health.status, 200);
    assert.equal(health.json?.application, 'campus-group-order-assistant');
    assert.equal(health.json?.buildId, buildId);

    const occupied = await checkPortAvailable(port);
    assert.equal(occupied.available, false);
    assert.equal(occupied.code, 'EADDRINUSE');
  } finally {
    if (prevHttp === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = prevHttp;
    if (prevHttps === undefined) delete process.env.HTTPS_PROXY;
    else process.env.HTTPS_PROXY = prevHttps;
    await new Promise((r) => srv.close(r));
  }

  const freeCheck = await checkPortAvailable(port);
  assert.equal(freeCheck.available, true);
});

test('launch.mjs end-to-end startup, duplicate-launch health reuse, and port-conflict detection', async (t) => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'campus-launch-'));
  const stateFile = path.join(tmpDir, 'board.json');
  t.after(async () => { await rm(tmpDir, {recursive: true, force: true}); });

  // Reserve and release an ephemeral port so we get a guaranteed free port
  const probeSrv = net.createServer();
  await new Promise((r) => probeSrv.listen(0, '127.0.0.1', r));
  const port = probeSrv.address().port;
  await new Promise((r) => probeSrv.close(r));

  const env = {
    ...process.env,
    PORT: String(port),
    CAMPUS_STATE: stateFile,
    CAMPUS_NO_BROWSER: '1',
    CAMPUS_NO_WATCH: '1',
    HTTP_PROXY: 'http://127.0.0.1:1',
    HTTPS_PROXY: 'http://127.0.0.1:1',
  };

  const launcher = spawn(process.execPath, [path.join(rootDir, 'launch.mjs')], {
    cwd: rootDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  launcher.stdout.on('data', (d) => { out += d.toString(); });
  launcher.stderr.on('data', (d) => { err += d.toString(); });

  const stopLauncher = async () => {
    if (launcher.exitCode === null && launcher.pid) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(launcher.pid), '/T', '/F'], {stdio: 'ignore', windowsHide: true});
      } else {
        launcher.kill('SIGTERM');
      }
      await new Promise((r) => launcher.once('exit', r));
    }
  };

  t.after(stopLauncher);

  // Wait for server to become healthy
  let healthy = false;
  for (let i = 0; i < 40; i++) {
    const h = await probeHealth(port, 500);
    if (h.ok && h.json?.buildId === buildId) { healthy = true; break; }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(healthy, true, `launcher did not start healthy server.\nstdout:\n${out}\nstderr:\n${err}`);

  // Second launch should detect matching running server and exit 0 immediately
  const second = execFileSync(process.execPath, [path.join(rootDir, 'launch.mjs')], {
    cwd: rootDir,
    env,
    encoding: 'utf8',
  });
  assert.match(second, /already running/);

  // Stop the server and occupy the port with an unrelated HTTP server to verify conflict detection
  await stopLauncher();

  const alien = http.createServer((req, res) => {
    res.writeHead(200, {'Content-Type': 'text/plain'});
    res.end('other app');
  });
  await new Promise((r) => alien.listen(port, '127.0.0.1', r));
  t.after(async () => { await new Promise((r) => alien.close(r)); });

  let failed = false;
  try {
    execFileSync(process.execPath, [path.join(rootDir, 'launch.mjs')], {
      cwd: rootDir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    failed = true;
    assert.equal(e.status, 1);
    assert.match(e.stderr.toString(), /occupied|占用/);
  }
  assert.equal(failed, true, 'launcher must fail with exit code 1 when port is occupied by another service');
});
