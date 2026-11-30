// Pre-delivery static, security, and architecture integrity audit for Campus Group Order Assistant.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
const errors = [];

function checkSyntaxIn(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.local' || entry.name === 'node_modules' || entry.name === 'Campus Group Order Assistant') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dir === root && ['public', 'test', '.agents'].includes(entry.name)) checkSyntaxIn(full);
      else if (dir !== root) checkSyntaxIn(full);
      continue;
    }
    const ext = extname(entry.name).toLowerCase();
    if (ext === '.mjs' || ext === '.cjs') {
      try {
        execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
      } catch (err) {
        errors.push(`Syntax error in ${full}: ${err.stderr?.toString() || err.message}`);
      }
      const text = readFileSync(full, 'utf8');
      if (/sk-[a-zA-Z0-9]{20,}/.test(text)) {
        errors.push(`Potential hardcoded API secret found in ${full}`);
      }
    }
  }
}

checkSyntaxIn(root);

// 1. Check release.mjs buildId & root runtime modules coverage
const releaseSrc = readFileSync(join(root, 'release.mjs'), 'utf8');
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.mjs')) continue;
  if (['create-admin.mjs', 'cleanup-members.mjs'].includes(entry.name)) continue;
  if (!releaseSrc.includes(`'${entry.name}'`) && !releaseSrc.includes(`"${entry.name}"`)) {
    errors.push(`Root module ${entry.name} is missing from release.mjs sources list`);
  }
}

try {
  const out = execFileSync(process.execPath, [join(root, 'release.mjs')], { encoding: 'utf8' }).trim();
  if (!/^[a-f0-9]{64}$/.test(out)) errors.push(`Invalid buildId output from release.mjs: ${out}`);
} catch (err) {
  errors.push(`Failed executing release.mjs: ${err.message}`);
}

// 2. Check server.mjs staticFiles whitelist covers public/
const serverSrc = readFileSync(join(root, 'server.mjs'), 'utf8');
for (const entry of readdirSync(join(root, 'public'), { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  if (['home.html', 'index.html'].includes(entry.name)) continue;
  if (!serverSrc.includes(entry.name)) {
    errors.push(`Public asset public/${entry.name} is not registered in server.mjs staticFiles`);
  }
  const pubText = readFileSync(join(root, 'public', entry.name), 'utf8');
  if (/\bon(?:click|submit|change|input)\s*=\s*["']/i.test(pubText)) {
    errors.push(`CSP inline event handler detected in public/${entry.name}`);
  }
}

// 3. Ensure assistant-ui.mjs has no legacy button state-machine actions
const assistantUiSrc = readFileSync(join(root, 'public', 'assistant-ui.mjs'), 'utf8');
for (const legacyType of ["type:'start'", 'type: "start"', "type:'waiting-detail'", "type:'sync-model'", "type:'retry-model'"]) {
  if (assistantUiSrc.includes(legacyType)) {
    errors.push(`Legacy shortcut workflow payload (${legacyType}) still present in public/assistant-ui.mjs`);
  }
}

if (errors.length) {
  console.error('❌ Pre-delivery audit failed:\n' + errors.map(e => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log('✅ Pre-delivery audit passed: syntax, buildId, static whitelist, CSP, pure-chat UI, and secret checks all clean.');
