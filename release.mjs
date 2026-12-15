import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = new URL('./', import.meta.url);
const sources = ['guest-agent.mjs','competition-api.mjs','competition-node.mjs','competition-core.mjs','competition-data.mjs','competition-space.mjs','competition-replan.mjs','server.mjs','decision-progress.mjs','decision-comparison.mjs','what-if.mjs','auth.mjs','credentials.mjs','agent.mjs','agent-default.mjs','assistant.mjs','natural-assistant.mjs','optimizer.mjs',
  'board.mjs','member-board.mjs','order-contacts.mjs','catalog.mjs','engine.mjs','intent.mjs','task-planner.mjs',
  'multi-planner.mjs','multi-orders.mjs','demo-merchant-prompt.mjs','release.mjs','launch.mjs',
  'demo-space.mjs','demo-scenario.mjs','replanner.mjs'];
for (const directory of ['public','fixtures']) {
  for (const file of readdirSync(new URL(directory+'/',root),{withFileTypes:true})) {
    if (file.isFile()) sources.push(directory+'/'+file.name);
  }
}

function canonicalPath(filePath) {
  const abs = resolve(filePath);
  let real = abs;
  try { real = realpathSync.native(abs); } catch {}
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

const build = createHash('sha256').update(canonicalPath(fileURLToPath(root)));
for (const file of sources.sort()) {
  build.update(file).update('\0').update(readFileSync(new URL(file,root))).update('\0');
}
export const buildId = build.digest('hex');

if (process.argv[1] && canonicalPath(fileURLToPath(import.meta.url)) === canonicalPath(process.argv[1])) console.log(buildId);
