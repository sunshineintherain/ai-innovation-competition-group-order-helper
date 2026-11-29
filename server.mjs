import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync} from 'node:fs';
import {resolve, dirname, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {seed, tick, transact, view, addGroupDemos} from './board.mjs';
import {validateCatalog} from './catalog.mjs';
import {interpret} from './intent.mjs';
import {initialAgent, adminAgent, changeAgent, parseIntent, testProvider, upgradeAgent, generateDemoMerchant} from './agent.mjs';
import {demoMerchantPrompt} from './demo-merchant-prompt.mjs';
import {initialBoard, memberView, memberAction, advanceMember, syncMemberCatalog, memberPickup} from './member-board.mjs';
import {store, fail, credentials, newAccount, publicAccount, administrator, verifyPassword} from './auth.mjs';

const root = dirname(fileURLToPath(import.meta.url));
mkdirSync(dirname(store), {recursive:true});
const previous = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : seed();
function initialize(legacy) {
  return {legacy, accounts:[], members:initialBoard(legacy), agent:initialAgent()};
}
let state = previous.legacy ? previous : initialize(previous);
function commit(next) {
  writeFileSync(store + '.tmp', JSON.stringify(next), {mode:0o600});
  renameSync(store + '.tmp', store);
  state = next;
}
const legacyCatalogChanged = addGroupDemos(state.legacy);
const memberCatalogChanged = addGroupDemos(state.members.demo, state.members.live.directories.live);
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
  return req.headers.cookie?.match(/(?:^|;\s*)campus_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}
function currentUser(req) {
  const token = sessionToken(req);
  const entry = sessions.get(token);
  if (entry && entry.expires > Date.now() && (entry.user.role !== 'admin' || entry.user.name === administrator()?.name)) return entry.user;
  sessions.delete(token);
  return null;
}
function startSession(req, res, account) {
  sessions.delete(sessionToken(req));
  const token = randomBytes(32).toString('hex');
  const user = publicAccount(account);
  sessions.set(token, {user, expires:Date.now()+ttl});
  res.setHeader('Set-Cookie', 'campus_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl/1000);
  return {user};
}
const types = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.json':'application/json'};
const staticFiles = new Map([['/','public/home.html'],['/demo','public/index.html']]);
for (const name of ['app.mjs','style.css','import.mjs','slides.html','home.css','home.mjs','admin.mjs'])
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
  return {...memberView(state.members,user),mode:provider ? '云端模型 · '+provider.name : '离线解析'};
}
function parseSnapshot(user, body) {
  const {target,date} = memberPickup(state.members,user,body,{parsing:true});
  const snapshot = myBoard(user);
  return {merchants:snapshot.merchants,now:target.now,pickupDate:date};
}
const legacyPaths = new Set(['/demo','/api/state','/api/action','/api/preview','/api/parse']);
const server = http.createServer(async(req,res)=>{
  function json(status,obj) {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(obj));
  }
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '')) fail(403,'请使用本机地址。');
    const path = new URL(req.url,'http://localhost').pathname;
    const user = currentUser(req);
    if (req.method === 'POST' && req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)
      fail(403,'请从本机网站提交。');
    if (path.startsWith('/api/admin') || legacyPaths.has(path)) {
      if (user?.role !== 'admin') fail(user ? 403 : 401,'仅管理员可访问。');
    }
    if (req.method==='GET' && staticFiles.has(path)) {
      const file = staticFiles.get(path);
      const data = readFileSync(resolve(root,file));
      res.writeHead(200,{'Content-Type':types[extname(file)]+'; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
      res.end(data);
      return;
    }
    if (req.method==='GET' && path==='/api/me') return json(200,{user});
    const body = req.method==='POST' ? await readBody(req) : null;
    if (body && (path==='/api/register' || path==='/api/login')) {
      const admin = administrator();
      const loginName = typeof body.name === 'string' ? body.name.trim().normalize('NFKC').toLowerCase() : '';
      if (path==='/api/login' && admin && loginName===admin.login) {
        if (typeof body.password!=='string' || body.password.length>128 || !await verifyPassword(admin,body.password))
          fail(401,'账号或密码错误。');
        return json(200,startSession(req,res,admin));
      }
      const {name,login,password} = credentials(body);
      if (path==='/api/register') {
        const exists = ()=>login==='admin' || login===admin?.login || state.accounts.some(a=>a.login===login);
        if (exists()) fail(409,'该账号名已被使用。');
        const account = await newAccount(name,password,'user');
        if (exists()) fail(409,'该账号名已被使用。');
        commit({...state,accounts:[...state.accounts,account]});
        return json(201,startSession(req,res,account));
      }
      const account = state.accounts.find(a=>a.login===login);
      if (!await verifyPassword(account,password)) fail(401,'账号或密码错误。');
      return json(200,startSession(req,res,account));
    }
    if (body && path==='/api/logout') {
      sessions.delete(sessionToken(req));
      res.setHeader('Set-Cookie','campus_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return json(200,{user:null});
    }
    if (!user) fail(401,'请先登录。');
    advance();
    if (req.method==='GET') {
      if (path==='/api/my-board') return json(200,myBoard(user));
      if (path==='/api/admin') return json(200,adminAgent(state.agent));
      if (path==='/api/admin/demo-prompt') return json(200,{prompt:demoMerchantPrompt,active:!!state.agent.activeId});
      if (path==='/api/state') return json(200,view(state.legacy));
    }
    if (body) {
      switch (path) {
        case '/api/admin/action': {
          const next = structuredClone(state);
          changeAgent(next.agent,body);
          commit(next);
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
          commit(next);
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
          commit(next);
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
