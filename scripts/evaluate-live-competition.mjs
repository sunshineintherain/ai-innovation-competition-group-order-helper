// Explicit opt-in, synthetic fixture only. Never writes the provider state file.
import {readFile} from 'node:fs/promises';
import {assistantProvider,assistantAgentStep} from '../agent.mjs';
import {competitionScenario} from './competition-scenario.mjs';
const args=process.argv.slice(2);
const blocked=(reason)=>{console.log(JSON.stringify({mode:'real-provider',status:'blocked',reason}));process.exit(3);};
if(args.length!==3||args[0]!=='--real-provider'||args[1]!=='--state')
  blocked('No explicitly selected campus provider state file.');
let metadata;
try {metadata=JSON.parse(await readFile(args[2],'utf8')).agent;}
catch {blocked('Campus provider state file unavailable or not valid.');}
if(!Array.isArray(metadata?.providers))blocked('No campus provider configuration.');
const provider=assistantProvider(metadata);
if(!provider)blocked('No enabled keyed campus provider.');
// Standalone real test only accepts the provider documented for this installation.
// This prevents a loopback mock from being counted as a real-provider result.
let url;
try {url=new URL(provider.baseUrl);} catch {blocked('Invalid provider URL.');}
if(url.origin!=='https://api.deepseek.com'||url.username||url.password)
  blocked('This evaluator is scoped to the documented official DeepSeek endpoint.');
let requests=0, authorizationAttempts=0;
try {
  const frames=await competitionScenario({model:{
    step:(messages,tools)=>{
      if(requests>=18)throw Error('Evaluation request cap reached');
      requests++;
      return assistantAgentStep(metadata,messages,tools);
    },
    authorize:async()=>{authorizationAttempts++;return {authorized:false,reason:'Synthetic evaluation never approves order writes'};},
  }});
  console.log(JSON.stringify({mode:'real-provider',status:'passed',requests,steps:frames.length,
    authorizationAttempts,orderWrites:frames.at(-1).orderWrites}));
} catch {
  console.log(JSON.stringify({mode:'real-provider',status:'failed',requests,authorizationAttempts,
    reason:'Provider failed or scenario assertions did not pass; no simulated substitution.'}));
  process.exitCode=1;
}
