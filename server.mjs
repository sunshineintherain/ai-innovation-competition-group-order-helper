import http from 'node:http';
import {buildId} from './release.mjs';
import {randomBytes} from 'node:crypto';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync} from 'node:fs';
import {resolve, dirname, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {seed, tick, transact, view, addGroupDemos, availableMerchants} from './board.mjs';
import {validateCatalog} from './catalog.mjs';
import {interpret} from './intent.mjs';
import {initialAgent, adminAgent, changeAgent, parseIntent, testProvider, upgradeAgent, generateDemoMerchant, assistantModel, assistantProvider, assistantAgentStep, assistantAuthorize} from './agent.mjs';
import {demoMerchantPrompt} from './demo-merchant-prompt.mjs';
import {initialBoard, memberView, memberAction, advanceMember, syncMemberCatalog, memberPickup} from './member-board.mjs';
import {store, fail, credentials, newAccount, publicAccount, administrator, verifyPassword, whatsappNumber} from './auth.mjs';
import {assistantView, assistantTurn, changeAssistant} from './assistant.mjs';
import {runNaturalTurn, syncNatural, ensureDraft, redactText} from './natural-assistant.mjs';
import {completedContacts} from './order-contacts.mjs';

const root = dirname(fileURLToPath(import.meta.url));
mkdirSync(dirname(store), {recursive:true});
const previous = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : seed();
function initialize(legacy) {
  return {legacy, accounts:[], members:initialBoard(legacy), agent:initialAgent()};
}
let state = previous.legacy ? previous : initialize(previous);
function commit(next, actorId) {
  syncNatural(next, actorId);
  writeFileSync(store + '.tmp', JSON.stringify(next), {mode:0o600});
  renameSync(store + '.tmp', store);
  state = next;
}
const legacyCatalogChanged = addGroupDemos(state.legacy);
const memberCatalogChanged = addGroupDemos(state.members.demo, state.members.live.directories.live, {member:true});
const agentChanged = upgradeAgent(state.agent);
if (previous.legacy && (legacyCatalogChanged || memberCatalogChanged || agentChanged)) commit(state);
function advance() {
  const next = structuredClone(state);
  const changed = advanceMember(next.members);
  if (tick(next.legacy) || changed) commit(next);
}
const sessions = new Map();
const ttl = 12 * 3600000;
function sessionToken(req) {
  return req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
}
function currentUser(req) {
  const token = sessionToken(req);
  const entry = sessions.get(token);
  if (entry && entry.expires > Date.now()) {
    const account = entry.user.role === 'admin' ? administrator() : state.accounts.find(a=>a.id===entry.user.id);
    if (account?.id===entry.user.id) return publicAccount({...account,whatsapp:account.whatsapp ?? state.adminWhatsApp?.[account.id]});
  }
  sessions.delete(token);
  return null;
}
function startSession(req, account) {
  sessions.delete(sessionToken(req));
  const token = randomBytes(32).toString('hex');
  const user = publicAccount({...account,whatsapp:account.whatsapp ?? state.adminWhatsApp?.[account.id]});
  sessions.set(token, {user, expires:Date.now()+ttl});
  return {user,token};
}
const types = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.json':'application/json'};
const staticFiles = new Map([['/','public/home.html'],['/demo','public/index.html']]);
for (const name of ['app.mjs','style.css','import.mjs','slides.html','home.css','home.mjs','assistant-ui.mjs','admin.mjs','session.mjs'])
  staticFiles.set('/'+name,'public/'+name);
for (const name of ['demo','needs-review']) staticFiles.set('/fixtures/'+name+'.json','fixtures/'+name+'.json');

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 128*1024) fail(413, '请求内容超过 128 KB。');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  fail(400,'请求需要 JSON 对象。');
}
function myBoard(user) {
  const provider = state.agent.providers.find(p=>p.id===state.agent.activeId && p.enabled);
  return {...memberView(state.members,user,(board,group)=>completedContacts(state,user,board,group)),
    mode:provider ? '云端模型 · '+provider.name : '离线解析'};
}
function migrateOldDraft(user) {
  const draft=state.assistant?.[user.id];
  if (!draft || draft.workflow==='form' || (draft.workflow==='natural' && draft.version===2)) return;
  const next=structuredClone(state);
  if (ensureDraft(next,user).changed) commit(next,user.id);
}
function assistantBoard(user) {
  migrateOldDraft(user);
  return {...assistantView(state,user),merchants:[...availableMerchants(state.members.demo),...availableMerchants(state.members.live)]};
}
const modelRequests=new Map();
const modelChoices=new Set(['time','recommend','wait','switch','addon','offer','reset-offer','join','leave-detail']);
const explicitConfirm=/^(确认|同意|是的|yes|confirm)$/i;
const naturalBusy=new Map();
const cardLabels={select:'查看报价',start:'确认发起',join:'确认加入',confirm:'确认成单',hold:'先不办'};

async function handleNaturalMessage(req,user,body) {
  if (typeof body.messageId!=='string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.messageId))
    fail(400,'聊天消息编号无效。');
  const draft=state.assistant?.[user.id];
  if (draft?.messageIds?.includes(body.messageId)) return;
  const active=naturalBusy.get(user.id);
  if (active) {
    if (active.messageId===body.messageId) { await active.promise; return; }
    fail(409,'上一条消息仍在处理中，请稍候。');
  }
  const action=body.action && typeof body.action==='object' && !Array.isArray(body.action) &&
    typeof body.action.op==='string' && Object.hasOwn(cardLabels,body.action.op) ?
    {op:body.action.op,...(typeof body.action.ref==='string'?{ref:body.action.ref}:{})} : null;
  let text=typeof body.text==='string'?body.text.trim():'';
  if (body.type==='retry-natural') {
    if (!draft || draft.workflow!=='natural' || !draft.lastUserText) fail(409,'没有可重试的消息。');
    text=draft.lastUserText;
  } else if (action && !text) {
    text=cardLabels[action.op];
  }
  if (!text || text.length>250) fail(400,'聊天消息需为 1 至 250 个字符。');
  if (draft?.workflow==='natural' && draft.version===2) {
    if (body.id!==draft.id || body.revision!==draft.revision) fail(409,'对话已更新，请查看最新消息后重试。');
  } else if (draft) {
    if (body.id!==draft.id) fail(409,'对话已更新，请查看最新消息后重试。');
  } else if (body.id!=null || body.revision!=null) {
    fail(409,'对话已更新，请查看最新消息后重试。');
  }
  const provider=assistantProvider(state.agent);
  const model=provider ? {
    step:(messages,tools)=>assistantAgentStep(state.agent,messages,tools),
    authorize:(payload)=>assistantAuthorize(state.agent,payload),
  } : null;
  const promise=runNaturalTurn({
    user,text,messageId:body.messageId,action,
    read:()=>{ advance(); return state; },
    write:(fn)=>{
      const next=structuredClone(state);
      const out=fn(next) ?? {};
      if (out.commit) commit(next,user.id);
      return out.result;
    },
    model,
    alive:()=>currentUser(req)?.id===user.id,
    log:(entry)=>{
      if (process.env.CAMPUS_AGENT_TRACE==='1')
        console.log('AGENT',user.name,entry.tool,redactText(JSON.stringify(entry.args)));
    },
  }).finally(()=>naturalBusy.delete(user.id));
  naturalBusy.set(user.id,{messageId:body.messageId,promise});
  await promise;
}

async function modelTurn(req,user,turn,{text,interpret=false}={}) {
  const config=state.agent;
  const provider=assistantProvider(config);
  if (!provider || !turn) return null;
  const key=JSON.stringify([user.id,turn.stamp,text,interpret]);
  let request=modelRequests.get(key);
  if (!request) {
    request=assistantModel(config,{facts:turn.facts,history:turn.chat.history,text,interpret})
      .then(reply=>({status:'ready',...reply}),()=>({status:'error'}))
      .finally(()=>modelRequests.delete(key));
    modelRequests.set(key,request);
  }
  const result=await request;
  if (currentUser(req)?.id!==user.id) fail(401,'请先登录。');
  advance();
  const currentProvider=assistantProvider(state.agent);
  if (assistantTurn(state,user)?.stamp!==turn.stamp || JSON.stringify(provider)!==JSON.stringify(currentProvider)) {
    if (interpret) fail(409,'对话或拼单状态已更新，请查看最新状态。');
    return null;
  }
  return result;
}

function rememberModel(next,user,result) {
  const turn=assistantTurn(next,user);
  if (!turn || !result) return;
  const draft=next.assistant[user.id];
  draft.model={stamp:turn.stamp,status:result.status,message:result.message,
    suggestions:(result.suggestionIndexes??[]).map(index=>turn.chat.actions[index]?.key).filter(Boolean)};
}

async function handleAssistant(req,user,body) {
  if (body.type==='message' || body.type==='retry-natural') return handleNaturalMessage(req,user,body);
  const before=assistantTurn(state,user);
  const draft=state.assistant?.[user.id];
  const retry=body.type==='retry-model';
  const sync=body.type==='sync-model';
  if (retry || sync) {
    if (!before || body.id!==before.chat.id) fail(409,'会话已更新，请查看最新拼单。');
    if (sync && (draft.retryInput || draft.model?.stamp===before.stamp)) return;
    if (!retry || !draft.retryInput) {
      const result=await modelTurn(req,user,before);
      if (result) {
        const next=structuredClone(state);
        rememberModel(next,user,result);
        commit(next,user.id);
      }
      return;
    }
    body={type:'reply',id:draft.id,text:draft.retryInput.text};
  }
  const text=typeof body.text==='string'?body.text.trim().normalize('NFKC'):'';
  if (text.length>100) fail(400,'聊天回复最多 100 个字符。');
  const verifiedConfirm=explicitConfirm.test(text) && before?.chat.actions.some(action=>
    action.type==='confirm' && action.key===body.confirmKey);
  let action=body;
  const displayed=before && (draft.model?.stamp===before.stamp && draft.model.status==='ready' ?
    draft.model.message : before.chat.message);
  if (body.type==='reply' && text && assistantProvider(state.agent) && !verifiedConfirm) {
    if (!before || body.id!==before.chat.id || before.chat.matched) fail(409,'会话或配对状态已更新。');
    const result=await modelTurn(req,user,before,{text,interpret:true});
    if (result?.status==='error') {
      const next=structuredClone(state);
      next.assistant[user.id].retryInput={text};
      rememberModel(next,user,result);
      commit(next,user.id);
      return;
    }
    const choice=before.chat.actions[result?.choiceIndex];
    if (result && !modelChoices.has(choice?.type)) {
      const next=structuredClone(state);
      const current=next.assistant[user.id];
      delete current.retryInput;
      current.history=[...current.history,{role:'assistant',text:displayed},{role:'user',text}].slice(-16);
      rememberModel(next,user,result);
      commit(next,user.id);
      return;
    }
    if (choice) action={type:'reply',id:body.id,key:choice.key};
  }
  const next=structuredClone(state);
  if (next.assistant?.[user.id]) delete next.assistant[user.id].retryInput;
  changeAssistant(next,user,action);
  const afterDraft=next.assistant?.[user.id];
  if (afterDraft && afterDraft.id===draft?.id &&
      JSON.stringify(afterDraft.history)!==JSON.stringify(draft.history)) {
    if (displayed) afterDraft.history.at(-2).text=displayed;
    if (text) afterDraft.history.at(-1).text=text+(action.key?' · '+afterDraft.history.at(-1).text:'');
  }
  commit(next,user.id);
  const after=assistantTurn(state,user);
  if (after && assistantProvider(state.agent)) {
    const result=await modelTurn(req,user,after);
    if (result) {
      const latest=structuredClone(state);
      rememberModel(latest,user,result);
      commit(latest);
    }
  }
}
function parseSnapshot(user, body) {
  const {target,date} = memberPickup(state.members,user,body,{parsing:true});
  const snapshot = myBoard(user);
  return {merchants:snapshot.merchants,now:target.now,pickupDate:date};
}
const legacyPaths = new Set(['/api/state','/api/action','/api/preview','/api/parse']);
const server = http.createServer(async(req,res)=>{
  function json(status,obj) {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(obj));
  }
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '')) fail(403,'请使用本机地址。');
    const path = new URL(req.url,'http://localhost').pathname;
    let user = currentUser(req);
    if (req.method === 'POST' && req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)
      fail(403,'请从本机网站提交。');
    if (path.startsWith('/api/admin') || legacyPaths.has(path)) {
      if (user?.role !== 'admin') fail(user ? 403 : 401,'仅管理员可访问。');
    }
    if (req.method==='GET' && staticFiles.has(path)) {
      const file = staticFiles.get(path);
      const data = readFileSync(resolve(root,file));
      const headers = {'Content-Type':types[extname(file)]+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      if (path==='/' || path==='/demo') headers['Content-Security-Policy'] = "script-src 'self'; object-src 'none'; base-uri 'none'";
      res.writeHead(200,headers);
      res.end(data);
      return;
    }
    if (req.method==='GET' && path==='/api/me') {
      if (process.env.CAMPUS_AUTH_DIAGNOSTICS==='1') console.log('GET /api/me | account',user?.name ?? 'anonymous');
      return json(200,{user});
    }
    if (req.method==='GET' && path==='/api/health')
      return json(200,{application:'campus-group-order-assistant',assistantProtocol:2,buildId});
    const body = req.method==='POST' ? await readBody(req) : null;
    if (body) user = currentUser(req);
    if (body && (path==='/api/register' || path==='/api/login')) {
      const admin = administrator();
      const loginName = typeof body.name === 'string' ? body.name.trim().normalize('NFKC').toLowerCase() : '';
      if (path==='/api/login' && admin && loginName===admin.login) {
        if (typeof body.password!=='string' || body.password.length>128 || !await verifyPassword(admin,body.password))
          fail(401,'账号或密码错误。');
        return json(200,startSession(req,admin));
      }
      const {name,login,password} = credentials(body);
      if (path==='/api/register') {
        const whatsapp = whatsappNumber(body.whatsapp);
        const exists = ()=>login==='admin' || login===admin?.login || state.accounts.some(a=>a.login===login);
        if (exists()) fail(409,'该账号名已被使用。');
        const account = {...await newAccount(name,password,'user'),whatsapp};
        if (exists()) fail(409,'该账号名已被使用。');
        commit({...state,accounts:[...state.accounts,account]});
        return json(201,startSession(req,account));
      }
      const account = state.accounts.find(a=>a.login===login);
      if (!await verifyPassword(account,password)) fail(401,'账号或密码错误。');
      migrateOldDraft(account);
      return json(200,startSession(req,account));
    }
    if (body && path==='/api/logout') {
      sessions.delete(sessionToken(req));
      return json(200,{user:null});
    }
    if (!user) fail(401,'请先登录。');
    if (body && path==='/api/whatsapp') {
      if (user.whatsappBound) fail(409,'账号已绑定 WhatsApp 号码。');
      const whatsapp = whatsappNumber(body.whatsapp);
      const next = structuredClone(state);
      if (user.role==='admin') next.adminWhatsApp = {...next.adminWhatsApp,[user.id]:whatsapp};
      else next.accounts.find(account=>account.id===user.id).whatsapp = whatsapp;
      commit(next,user.id);
      return json(200,{user:currentUser(req)});
    }
    if (!user.whatsappBound && body && (path==='/api/assistant' || path==='/api/my-action' ||
        (user.role!=='admin' && path==='/api/my-parse')))
      fail(403,'请先绑定带国家或地区区号的 WhatsApp 号码。');
    advance();
    if (req.method==='GET') {
      if (path==='/api/my-board') return json(200,myBoard(user));
      if (path==='/api/assistant') return json(200,assistantBoard(user));
      if (path==='/api/admin') return json(200,adminAgent(state.agent));
      if (path==='/api/admin/demo-prompt') return json(200,{prompt:demoMerchantPrompt,active:!!state.agent.activeId});
      if (path==='/api/state') return json(200,view(state.legacy));
    }
    if (body) {
      switch (path) {
        case '/api/assistant': {
          await handleAssistant(req,user,body);
          return json(200,assistantBoard(user));
        }
        case '/api/admin/action': {
          const next = structuredClone(state);
          changeAgent(next.agent,body);
          commit(next,user.id);
          return json(200,adminAgent(state.agent));
        }
        case '/api/admin/test': return json(200,await testProvider(state.agent,body.id));
        case '/api/admin/demo-generate': {
          const snapshot=myBoard(user);
          const merchant=await generateDemoMerchant(state.agent,body,snapshot.demoNow,snapshot.merchants);
          return json(200,{merchant});
        }
        case '/api/admin/trial':
        case '/api/my-parse':
          return json(200,await parseIntent(state.agent,body,parseSnapshot(user,body),{draft:path==='/api/admin/trial'}));
        case '/api/my-action': {
          const next = structuredClone(state);
          memberAction(next.members,user,body);
          commit(next,user.id);
          return json(200,myBoard(user));
        }
        case '/api/preview': return json(200,validateCatalog(body.raw));
        case '/api/parse': return json(200,await interpret(body,view(state.legacy),process.env.CAMPUS_MODEL));
        case '/api/action': {
          const next = structuredClone(state);
          const action=body.type==='catalog-create'?{...body,type:'catalog'}:body;
          if (body.type==='catalog-create') {
            const {merchant}=validateCatalog(body.raw);
            if (!merchant?.demo) fail(400,'生成草稿只能加入演示目录。');
            const directories=memberView(state.members,user).merchants;
            if (directories.some(shop=>shop.id===merchant.id || shop.name.toLowerCase()===merchant.name.toLowerCase())) {
              fail(409,'这个商家已经在目录中。请更换商家 ID 和名称，或重新生成。');
            }
          }
          next.legacy = transact(next.legacy,action);
          if (action.type==='catalog') syncMemberCatalog(next.members,validateCatalog(action.raw).merchant);
          commit(next,user.id);
          return json(200,view(state.legacy));
        }
      }
    }
    fail(404,'找不到该页面。');
  } catch (error) {
    return json(error.status || 400,{error:error.code ? '本机暂时无法完成操作。' : error.message,
      ...(error.serviceDate ? {serviceDate:error.serviceDate} : {})});
  }
});
const timer = setInterval(()=>{
  for (const [token,entry] of sessions) if (entry.expires<=Date.now()) sessions.delete(token);
  try { advance(); } catch { console.error('本地状态更新失败，请检查数据目录。'); }
},15000);
timer.unref();
server.listen(Number(process.env.PORT || 4173),'127.0.0.1',()=>console.log('Campus Group Order Assistant: http://127.0.0.1:'+server.address().port));

