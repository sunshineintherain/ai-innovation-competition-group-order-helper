import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const root = new URL('./', import.meta.url);
const sources = ['server.mjs','auth.mjs','agent.mjs','agent-default.mjs','assistant.mjs','natural-assistant.mjs','optimizer.mjs',
  'board.mjs','member-board.mjs','order-contacts.mjs','catalog.mjs','engine.mjs','intent.mjs','demo-merchant-prompt.mjs','release.mjs'];
for (const directory of ['public','fixtures']) {
  for (const file of readdirSync(new URL(directory+'/',root),{withFileTypes:true})) {
    if (file.isFile()) sources.push(directory+'/'+file.name);
  }
}
const build = createHash('sha256').update(root.href);
for (const file of sources.sort()) {
  build.update(file).update('\0').update(readFileSync(new URL(file,root))).update('\0');
}
export const buildId = build.digest('hex');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(buildId);
