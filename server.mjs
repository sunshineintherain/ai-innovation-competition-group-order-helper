import {competitionHandler} from './competition-node.mjs';
import http from 'node:http';
import {buildId} from './release.mjs';
import {randomBytes, randomUUID} from 'node:crypto';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync} from 'node:fs';
import {resolve, dirname, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {seed, tick, transact, view, addGroupDemos, availableMerchants} from './board.mjs';
import {validateCatalog} from './catalog.mjs';
import {interpret} from './intent.mjs';
import {
  initialAgent,
  adminAgent,
  changeAgent,
  parseIntent,
  testProvider,
  upgradeAgent,
  generateDemoMerchant,
  assistantProvider,
  assistantAgentStep,
  assistantAuthorize,
  resolveChatPrompt,
} from './agent.mjs';
import {demoMerchantPrompt} from './demo-merchant-prompt.mjs';
import {initialBoard, memberView, memberAction, advanceMember, syncMemberCatalog, memberPickup} from './member-board.mjs';
import {store, fail, credentials, newAccount, publicAccount, administrator, verifyPassword, whatsappNumber} from './auth.mjs';
import {assistantView} from './assistant.mjs';
import {createExecutionRegistry} from './decision-progress.mjs';
import {runNaturalTurn, syncNatural, ensureDraft, naturalView, redactText} from './natural-assistant.mjs';
import {completedContacts} from './order-contacts.mjs';
import {multiAction, multiView, reconcileMultiOrders} from './multi-orders.mjs';
import {applyReplanResult} from './natural-assistant.mjs';
import {createSpace, getSpace, listSpaces, enterSpace, leaveSpace, scopedState} from './demo-space.mjs';
import {applyEvent, EVENT_TYPES} from './demo-scenario.mjs';
import {analyzeImpact, planReplan, createReplanGuard, summaryFingerprint} from './replanner.mjs';

const root = dirname(fileURLToPath(import.meta.url));
mkdirSync(dirname(store), {recursive:true});
const previous = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : seed();
function initialize(legacy) {
  return {legacy, accounts:[], members:initialBoard(legacy), agent:initialAgent(), spaces:{}, spaceMembers:{}};
}
let state = previous.legacy ? previous : initialize(previous);
state.spaces ??= {};
state.spaceMembers ??= {};
function commit(next, actorId) {
  reconcileMultiOrders(next);
  syncNatural(next, actorId, scopeForUser);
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
/* ------------------------------------------------------------------ competition demo mode */
// 比赛演示模式：可关可开；关闭后不提供任何演示接口。
const demoModeEnabled = process.env.CAMPUS_DEMO_MODE !== '0';
// @sites:demo-helpers:start
const replanGuard = createReplanGuard();
const notifiedSummaries = new Map();

function spaceFor(user) {
  const spaceId = state.spaceMembers?.[user.id];
  return spaceId ? getSpace(state, spaceId) : null;
}
function switchSpace(next, user, space) {
  const id = user.id;
  const previous = next.spaceMembers[id];
  if (previous === space?.id) return;
  if (naturalBusy.has(id)) fail(409,'请等待助手回复后再切换空间。');
  // Only the active conversation participates in board sync and re-planning.
  next.assistant ??= {};
  const saved = (next.savedConversations ??= {})[id] ??= {};
  if (next.assistant[id]) saved[previous ?? 'main'] = next.assistant[id];
  const destination = space?.id ?? 'main';
  if (saved[destination]) next.assistant[id] = saved[destination];
  else delete next.assistant[id];
  delete saved[destination];
  if (space) enterSpace(next,id,space.id);
  else leaveSpace(next,id);
  commit(next,id);
}
function scopedFor(user) {
  const space = spaceFor(user);
  return space ? (scopedState(state, space.id) ?? state) : state;
}
// 每个人按「自己能看到的看板」同步：演示空间里的同学用空间看板，其余人用正式看板。
// 少了这一步，方案重算会拿正式看板覆盖掉演示空间里的方案。
function scopeForUser(current, userId) {
  const spaceId = current.spaceMembers?.[userId];
  if (!spaceId) return current;
  return scopedState(current, spaceId) ?? current;
}
function scopedCommit(user, fn) {
  const space = spaceFor(user);
  if (!space) {
    const next = structuredClone(state);
    const out = fn(next, next) ?? {};
    if (out.commit) commit(next, user.id);
    return out.result;
  }
  // 空间内的写入必须落在空间看板上，不能污染正式网站或其他空间。
  const next = structuredClone(state);
  const view = scopedState(next, space.id) ?? next;
  const out = fn(view, next) ?? {};
  if (out.commit) {
    next.assistant = view.assistant;
    next.spaces[space.id].board = view.members.demo;
    commit(next, user.id);
  }
  return out.result;
}
function participantSummaries(space) {
  const board = space?.board;
  if (!board) return [];
  return board.requests.map(request => ({
    requestId: request.id,
    alias: request.alias,
    merchantId: request.merchant,
    itemId: request.item,
    time: request.earliest,
  }));
}
function spaceSummary(space) {
  if (!space) return null;
  return {
    id: space.id,
    code: space.code,
    label: space.label,
    seq: space.seq ?? 0,
    createdAt: space.createdAt,
    eventCount: (space.events ?? []).length,
    participants: participantSummaries(space),
  };
}
function demoSession(user) {
  const isAdmin = user.role === 'admin';
  const space = spaceFor(user);
  const board = space?.board;
  const merchants = board
    ? board.directories[board.mode].map(merchant => ({
        id: merchant.id,
        name: merchant.name,
        fee: merchant.fee,
        slots: merchant.pickupSlots ?? [],
        items: (merchant.items ?? []).map(item => ({
          id: item.id, name: item.name, price: item.price, stock: item.stock ?? null,
        })),
        offers: (merchant.offers ?? []).map(offer => ({
          id: offer.id, name: offer.name, end: offer.end ?? null,
        })),
      }))
    : [];
  return {
    enabled: demoModeEnabled,
    isAdmin,
    space: spaceSummary(space),
    spaces: isAdmin ? listSpaces(state) : [],
    merchants: isAdmin ? merchants : [],
    participants: isAdmin ? participantSummaries(space) : [],
    events: (space?.events ?? []).slice(-20).reverse().map(event => ({
      id: event.id, seq: event.seq, type: event.type, summary: event.summary, at: event.at,
    })),
    eventTypes: isAdmin ? EVENT_TYPES : [],
  };
}
async function runReplans(event, spaceId) {
  const space = getSpace(state, spaceId);
  if (!space) return;
  const adminAccount = administrator();
  const members = Object.entries(state.spaceMembers ?? {}).filter(([, id]) => id === spaceId);
  for (const [accountId] of members) {
    const account = state.accounts.find(item => item.id === accountId) ??
      (adminAccount?.id === accountId ? adminAccount : null);
    if (!account) continue;
    const draft = state.assistant?.[accountId];
    if (!draft) continue;
    const key = spaceId + ':' + accountId;
    const persisted = draft.replanState?.spaceId === spaceId ? draft.replanState : null;
    if (persisted?.seenEventIds?.includes(event.id)) continue;
    if (typeof persisted?.lastSeq === 'number' && event.seq <= persisted.lastSeq) continue;
    const begun = replanGuard.begin(key, event.seq);
    if (!begun.ok) continue;
    try {
      const scoped = scopedState(state, spaceId);
      const impact = analyzeImpact({state: scoped, user: account, draft, effects: event.effects});
      // 与当前任务无关的事件不触发重新规划。
      if (!impact.affected) continue;
      if (replanGuard.seen(event.id, key)) continue;
      const plan = planReplan({
        state: scoped, user: account, draft, effects: event.effects, event,
        limits: {maxTools: 8, timeoutMs: 4000},
      });
      if (!plan) continue;
      // 规划期间来了更新的事件，这次结果作废。
      if (replanGuard.isStale(key, event.seq)) continue;
      const fingerprint = summaryFingerprint(plan);
      if (notifiedSummaries.get(key) === fingerprint || persisted?.lastFingerprint === fingerprint) continue;
      const change = {
        id: 'chg_' + event.seq + '_' + accountId,
        eventSeq: event.seq,
        language: plan.summary?.language ?? 'en',
        whatHappened: plan.summary?.whatHappened ?? '',
        previousPlan: plan.previousPlan ?? null,
        newPlan: plan.newPlan ?? null,
        whatChanged: plan.whatChanged ?? [],
        whatStayedTheSame: plan.whatStayedTheSame ?? [],
        nextActions: plan.nextActions ?? [],
        options: (plan.options ?? []).map(option => ({
          ref: option.ref, store: option.store, product: option.product, quantity: option.quantity,
          pickup: option.pickup, pay: option.pay, savings: option.savings,
          matchStatus: option.matchStatus, type: option.type,
        })),
      };
      const next = structuredClone(state);
      applyReplanResult(next, account, {...plan, change});
      const nextDraft = next.assistant?.[accountId];
      if (nextDraft) {
        const prevSeen = nextDraft.replanState?.spaceId === spaceId && Array.isArray(nextDraft.replanState.seenEventIds)
          ? nextDraft.replanState.seenEventIds : [];
        nextDraft.replanState = {
          spaceId,
          lastSeq: event.seq,
          lastFingerprint: fingerprint,
          seenEventIds: [...prevSeen, event.id].slice(-32),
        };
      }
      commit(next, accountId);
      replanGuard.markSeen(event.id, key);
      notifiedSummaries.set(key, fingerprint);
    } finally {
      replanGuard.finish(key, begun.token);
    }
  }
}
async function handleScenarioEvent(user, spaceId, body) {
  const space = getSpace(state, spaceId);
  if (!space) fail(404, '演示空间不存在。');
  const next = structuredClone(state);
  const result = applyEvent(next, spaceId, {
    type: body.type,
    target: body.target,
    expectedSeq: body.expectedSeq,
  }, {actorId: user.id, now: new Date().toISOString()});
  if (!result.ok) return {ok: false, error: result.error, reason: result.reason ?? ''};
  commit(next, user.id);
  await runReplans(result.event, spaceId);
  return {ok: true, event: result.event, space: spaceSummary(getSpace(state, spaceId))};
}
// @sites:demo-helpers:end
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
const types = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp'};
const judge=competitionHandler(store+'.competition',{step:(messages,tools)=>assistantAgentStep(state.agent,messages,tools,true)});
const staticFiles = new Map([['/','public/home.html'],['/admin-demo','public/index.html'],['/demo','public/competition.html'],['/competition','public/competition.html']]);
for (const name of ['catalog-language.mjs','competition.css','competition.mjs','app.mjs','language.mjs','style.css','import.mjs','slides.html','home.css','home.mjs','home-language.mjs','assistant-ui.mjs','admin.mjs','session.mjs','order-checkout.mjs','multi-ui.mjs','multi-intake.mjs','pigeon-dance.webp','demo-console.mjs'])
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
// @sites:board-helpers:start
function myBoard(user) {
  const provider = state.agent.providers.find(p=>p.id===state.agent.activeId && p.enabled);
  const scoped = scopedFor(user);
  return {...memberView(scoped.members,user,(board,group)=>completedContacts(scoped,user,board,group)),
    mode:provider ? '云端模型 · '+provider.name : '离线解析'};
}
function migrateOldDraft(user) {
  const draft=state.assistant?.[user.id];
  if (!draft || (draft.workflow==='natural' && draft.version===2)) return;
  const next=structuredClone(state);
  if (ensureDraft(next,user).changed) commit(next,user.id);
}
function assistantBoard(user) {
  migrateOldDraft(user);
  const scoped = scopedFor(user);
  return {...assistantView(scoped,user),
    merchants:[...availableMerchants(scoped.members.demo),...availableMerchants(scoped.members.live)],
    space: spaceSummary(spaceFor(user))};
}
const naturalBusy=new Map();
const assistantProgress=createExecutionRegistry();
const cardLabels={select:'查看报价',start:'确认发起',join:'确认加入',confirm:'确认成单',cancel:'撤回失效申请',hold:'先不办',requirements:'修改我的要求','approve-adjustment':'批准条件调整','new-task':'开始新任务',what_if_accept:'应用试算',what_if_decline:'弃用试算'};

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
    {op:body.action.op,...(typeof body.action.ref==='string'?{ref:body.action.ref}:{}), checkout:body.action.checkout,edit:body.action.edit,proposalId:typeof body.action.proposalId==='string'?body.action.proposalId:undefined} : null;
  let text=typeof body.text==='string'?body.text.trim():'';
  if (body.type==='retry-natural') {
    if (!draft || draft.workflow!=='natural' || !draft.lastUserText) fail(409,'没有可重试的消息。');
    text=draft.lastUserText;
  } else if (action && !text) {
    text=(body.language==='en'
      ? {select:'Review this quote',hold:'Hold off for now',start:'Confirm starting',join:'Confirm joining',confirm:'Confirm the order',cancel:'Withdraw expired request',requirements:'Edit my requirements','approve-adjustment':'Approve requirement adjustment','new-task':'Start a new task',what_if_accept:'Apply this what-if change',what_if_decline:'Keep my original requirements'}
      : cardLabels)[action.op];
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
    step:(messages,tools)=>{
      if (typeof markModelUsed==='function') markModelUsed();
      return assistantAgentStep(state.agent,messages,tools);
    },
    authorize:(payload)=>{
      if (typeof markModelUsed==='function') markModelUsed();
      return assistantAuthorize(state.agent,payload);
    },
  } : null;
  const promptConfig=resolveChatPrompt(state.agent,{draft:false});
  const progress=assistantProgress.start(user.id,body.messageId);
  const promise=runNaturalTurn({
    user,text,messageId:body.messageId,action,promptConfig,requireCheckout:true,language:body.language,progress,
    read:()=>{ advance(); return scopedFor(user); },
    write:(fn)=>{
      const space = spaceFor(user);
      if (!space) {
        const next=structuredClone(state);
        const out=fn(next);
        if (out.commit) commit(next,user.id);
        return out.result;
      }
      const next=structuredClone(state);
      const view=scopedState(next,space.id) ?? next;
      const out=fn(view);
      if (out.commit) {
        // 视图是对 next 的浅拷贝：草稿如果在视图里新建（比如第一次对话），
        // 必须带回 next，否则刷新后对话就丢了。
        next.assistant=view.assistant;
        next.spaces[space.id].board=view.members.demo;
        commit(next,user.id);
      }
      return out.result;
    },
    model,
    alive:()=>currentUser(req)?.id===user.id,
    log:(entry)=>{
      if (process.env.CAMPUS_AGENT_TRACE==='1')
        console.log('AGENT',user.name,entry.tool,redactText(JSON.stringify(entry.args)));
    },
  }).finally(async ()=>{
    progress.finish();
    naturalBusy.delete(user.id);
    try { await progress.flush?.(); } catch {}
  });
  naturalBusy.set(user.id,{messageId:body.messageId,promise});
  await promise;
}

async function handleAssistant(req,user,body) {
  if (body.type==='message' || body.type==='retry-natural') return handleNaturalMessage(req,user,body);
  fail(400,'快捷选项模式已升级为智能对话模式，请直接发送消息与 AI 拼单助手沟通。');
}

async function handleAdminChatTrial(req,user,body) {
  if (typeof body.text!=='string' || body.text.trim().length<1 || body.text.trim().length>250)
    fail(400,'试跑消息需为 1 至 250 个字符。');
  if (body.system!=null && (typeof body.system!=='string' || body.system.trim().length<1 || body.system.length>12000))
    fail(400,'对话策略提示词需为 1 至 12000 字。');

  const sandbox=structuredClone(state);
  sandbox.assistant ??= {};
  delete sandbox.assistant[user.id];
  ensureDraft(sandbox,user);
  if (Array.isArray(body.history)) {
    sandbox.assistant[user.id].history=body.history
      .filter(entry=>entry && typeof entry==='object' && typeof entry.text==='string' && entry.text.trim())
      .slice(-10)
      .map(entry=>({
        role:entry.role==='assistant'?'assistant':entry.role==='notice'?'notice':'user',
        text:redactText(entry.text.trim().slice(0,500)),
        cards:[],
      }));
  }

  const promptConfig=resolveChatPrompt(sandbox.agent,{
    draft:true,
    ...(body.system!=null?{overrideSystem:body.system}:{}),
  });
  const provider=assistantProvider(sandbox.agent);
  const model=provider ? {
    step:(messages,tools)=>{
      if (typeof markModelUsed==='function') markModelUsed();
      return assistantAgentStep(sandbox.agent,messages,tools);
    },
    authorize:(payload)=>{
      if (typeof markModelUsed==='function') markModelUsed();
      return assistantAuthorize(sandbox.agent,payload);
    },
  } : null;

  const trace=await runNaturalTurn({
    user,
    text:body.text.trim(),
    messageId:randomUUID(),
    action:null,
    promptConfig,
    language:body.language,
    read:()=>sandbox,
    write:(fn)=>{
      const next=structuredClone(sandbox);
      const out=fn(next) ?? {};
      if (out.commit) {
        syncNatural(next,user.id);
        Object.assign(sandbox,next);
      }
      return out.result;
    },
    model,
    alive:()=>currentUser(req)?.id===user.id,
  });

  const viewState=naturalView(sandbox,user,sandbox.assistant[user.id]);
  const lastAssistant=[...viewState.history].reverse().find(entry=>entry.role==='assistant');
  const cards=lastAssistant?.cards ?? [];

  return {
    mode:trace.status==='ready'?'model':trace.status,
    provider:provider?.name ?? null,
    modelNote:sandbox.assistant[user.id]?.modelNote,
    promptVersion:'draft',
    reply:trace.reply,
    cards,
    pending:viewState.pending,
    optimizations:trace.optimizations ?? [],
    hooks:trace.hooks ?? {},
    trace:{promptVersion:trace.promptVersion,steps:trace.steps},
  };
}

function parseSnapshot(user, body) {
  const scoped = scopedFor(user);
  const {target,date} = memberPickup(scoped.members,user,body,{parsing:true});
  const snapshot = myBoard(user);
  return {merchants:snapshot.merchants,now:target.now,pickupDate:date};
}
const legacyPaths = new Set(['/api/state','/api/action','/api/preview','/api/parse']);
// @sites:board-helpers:end
const server = http.createServer(async(req,res)=>{
  function json(status,obj) {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(obj));
  }
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '')) fail(403,'请使用本机地址。');
    const path = new URL(req.url,'http://localhost').pathname;
    if(path==='/api/competition') return await judge(req,res);
    let user = currentUser(req);
    if (req.method === 'POST' && req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)
      fail(403,'请从本机网站提交。');
    // @sites:routes:start
    if (path.startsWith('/api/admin') || legacyPaths.has(path)) {
      if (user?.role !== 'admin') fail(user ? 403 : 401,'仅管理员可访问。');
    }
    // @sites:routes:static-start
    if (req.method==='GET' && staticFiles.has(path)) {
      const file = staticFiles.get(path);
      const data = readFileSync(resolve(root,file));
      const headers = {'Content-Type':types[extname(file)]+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      if (extname(file)==='.html') headers['Content-Security-Policy'] = "script-src 'self'; object-src 'none'; base-uri 'none'";
      res.writeHead(200,headers);
      res.end(data);
      return;
    }
    // @sites:routes:api-me-start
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
    if (req.method==='GET' && path==='/api/assistant/progress') {
      const id=new URL(req.url,'http://localhost').searchParams.get('id');
      if(!id || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))fail(400,'聊天消息编号无效。');
      return json(200,await assistantProgress.view(user.id,id));
    }
    const skipAdvance = body && ['/api/my-parse','/api/admin/trial','/api/admin/test','/api/admin/demo-generate','/api/admin/chat-trial'].includes(path);
    if (!skipAdvance) advance();
    if (req.method==='GET') {
      if (path==='/api/multi-orders')
        return json(200,multiView(state,user,new URL(req.url,'http://localhost').searchParams.get('task')));
      if (path==='/api/my-board') return json(200,myBoard(user));
      if (path==='/api/assistant') return json(200,assistantBoard(user));
      if (path==='/api/admin') return json(200,adminAgent(state.agent));
      if (path==='/api/admin/demo-prompt') return json(200,{prompt:demoMerchantPrompt,active:!!state.agent.activeId});
      if (path==='/api/demo/session') {
        if (!demoModeEnabled) fail(404,'比赛演示模式未开启。');
        return json(200,demoSession(user));
      }
      if (path==='/api/state') return json(200,view(state.legacy));
    }
    if (body) {
      if (path==='/api/demo/enter' || path==='/api/demo/leave') {
        if (!demoModeEnabled) fail(404,'比赛演示模式未开启。');
        let space = null;
        if (path==='/api/demo/enter') {
          const code = typeof body.code==='string' ? body.code.trim().toUpperCase() : '';
          if (!/^[A-Z0-9]{6}$/.test(code)) fail(400,'请输入六位空间代码。');
          space = Object.values(state.spaces).find(item => item.code === code);
          if (!space) fail(404,'找不到对应的演示空间，请核对空间代码。');
        }
        switchSpace(structuredClone(state),user,space);
        return json(200,{space:spaceSummary(spaceFor(user))});
      }
      const demoRoute = path.match(/^\/api\/demo\/spaces\/([A-Za-z0-9_-]+)\/(events|enter)$/);
      if (demoRoute) {
        if (!demoModeEnabled) fail(404,'比赛演示模式未开启。');
        const spaceId = demoRoute[1];
        if (demoRoute[2] === 'events') {
          if (user.role !== 'admin') fail(user ? 403 : 401,'仅管理员可操作演示事件。');
          return json(200,await handleScenarioEvent(user,spaceId,body));
        }
        const space = getSpace(state,spaceId);
        if (!space || space.id !== spaceId) fail(404,'演示空间不存在。');
        switchSpace(structuredClone(state),user,space);
        return json(200,{space:spaceSummary(getSpace(state,spaceId))});
      }
      if (path==='/api/demo/spaces') {
        if (user.role !== 'admin') fail(user ? 403 : 401,'仅管理员可创建演示空间。');
        const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0,40) : '演示空间';
        const next = structuredClone(state);
        const space = createSpace(next,{label,createdBy:user.id,now:new Date().toISOString()});
        switchSpace(next,user,space);
        return json(201,{space:spaceSummary(getSpace(state,space.id))});
      }
      switch (path) {
        case '/api/multi-orders': {
          const next = structuredClone(state);
          const taskId = multiAction(next,user,body);
          commit(next,user.id);
          return json(200,multiView(state,user,taskId));
        }
        case '/api/assistant': {
          await handleAssistant(req,user,body);
          return json(200,assistantBoard(user));
        }
        case '/api/admin/action': {
          const next = structuredClone(state);
          changeAgent(next.agent,body);
          const savedProviderId = body.type==='provider-save' ? body.id || next.agent.providers.at(-1).id : undefined;
          commit(next,user.id);
          return json(200,{...adminAgent(state.agent),...(savedProviderId ? {savedProviderId} : {})});
        }
        case '/api/admin/test': return json(200,await testProvider(state.agent,body.id));
        case '/api/admin/chat-trial': return json(200,await handleAdminChatTrial(req,user,body));
        case '/api/admin/demo-generate': {
          const snapshot=myBoard(user);
          const merchant=await generateDemoMerchant(state.agent,body,snapshot.demoNow,snapshot.merchants);
          return json(200,{merchant});
        }
        case '/api/admin/trial':
        case '/api/my-parse':
          return json(200,await parseIntent(state.agent,body,parseSnapshot(user,body),{draft:path==='/api/admin/trial'}));
        case '/api/my-action': {
          const receipt=body.requestId;
          if (receipt!==undefined && (typeof receipt!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt)))
            fail(400,'Invalid request ID');
          const seen=state.receipts?.[user.id];
          if (receipt && Array.isArray(seen) && seen.includes(receipt)) return json(200,myBoard(user));
          scopedCommit(user, (view, rootState) => {
            const list=(rootState.receipts??={})[user.id]??=[];
            if (receipt && list.includes(receipt)) return {commit:false};
            memberAction(view.members,user,body,{requireDelivery:true});
            if (receipt) rootState.receipts[user.id]=[...list,receipt].slice(-64);
            return {commit:true};
          });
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
    // @sites:routes:end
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
const listenPort = process.env.PORT === undefined || process.env.PORT === '' ? 4173 : Number(process.env.PORT);
if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
  console.error(`无效端口 PORT=${process.env.PORT}，请设置为 1-65535 之间的整数。`);
  process.exit(1);
}
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${listenPort} 已被占用 (EADDRINUSE)。请关闭旧的校园拼单服务窗口，或修改 PORT 后重试。`);
  } else if (error.code === 'EACCES') {
    console.error(`无权监听端口 ${listenPort} (EACCES，可能被系统或 Hyper-V 保留)。请更换其他 PORT 后重试。`);
  } else {
    console.error(`服务启动失败 (${error.code || 'ERROR'}): ${error.message}`);
  }
  process.exit(1);
});
server.listen(listenPort,'127.0.0.1',()=>console.log('Campus Group Order Assistant: http://127.0.0.1:'+server.address().port));
