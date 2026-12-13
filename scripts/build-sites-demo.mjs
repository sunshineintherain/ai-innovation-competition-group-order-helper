import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {resolve,normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {competitionScenario} from './competition-scenario.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(root,'dist/competition-demo');
await mkdir(output,{recursive:true});
for(const name of ['index.html','demo.css','demo.mjs'])await copyFile(resolve(root,'sites',name),resolve(output,name));
const frames=await competitionScenario();
const publicFrames=frames.map(frame=>({
  event:frame.event,input:frame.input,reply:frame.reply,
  requirements:frame.requirements.constraints,ranking:frame.requirements.ranking,
  rejectionCount:frame.requirements.rejections.length,
  // Historical evidence from the real server planner, not a live status animation.
  execution:frame.execution,comparison:frame.comparison,whatIf:frame.whatIf,
  conflicts:frame.conflicts,replan:frame.replan,orderWrites:frame.orderWrites,
}));
await writeFile(resolve(output,'scenario.json'),JSON.stringify(publicFrames,null,2)+'\n');
console.log(JSON.stringify({mode:'local-static-replay',events:publicFrames.length,orderWrites:0,directory:normalize(output),published:false}));
