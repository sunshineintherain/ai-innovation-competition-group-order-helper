// Post-edit verification hook for Campus Group Order Assistant.
// Automatically validates JS/ESM syntax and checks for accidental secret leaks after file edits.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;

try {
  const payload = raw ? JSON.parse(raw) : {};
  const targetPath = payload?.toolCall?.args?.Path;
  if (typeof targetPath === 'string' && existsSync(targetPath)) {
    const ext = extname(targetPath).toLowerCase();
    if (ext === '.mjs' || ext === '.cjs' || ext === '.js') {
      execFileSync(process.execPath, ['--check', resolve(targetPath)], { stdio: 'pipe' });
      const content = readFileSync(targetPath, 'utf8');
      if (/sk-[a-zA-Z0-9]{20,}/.test(content)) {
        process.stderr.write(`[post-edit-verify] Warning: potential API key literal detected in ${targetPath}\n`);
      }
    }
  }
} catch (error) {
  process.stderr.write(`[post-edit-verify] Syntax or check warning: ${error.message}\n`);
}

process.stdout.write('{}\n');
