import {randomUUID} from 'node:crypto';
import {availableMerchants, reserveMultiStock} from './board.mjs';
import {fail} from './credentials.mjs';
import {digest, minutes} from './optimizer.mjs';
import {fitsMultiStock, missingMultiFields, multiLimits, multiTerms, planMultiOrder, verifyMultiOrder} from './multi-planner.mjs';

const active = member => member && !['withdrawn','declined'].includes(member.status);
const uuid = value => typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const idPattern = /^[a-z][a-z0-9-]{0,39}$/;
const stages = new Set(['demo','live']);
const tasks = state => state.multiOrders?.tasks ?? [];
const owned = (task,user) => task.members.find(member=>member.account===user.id);
const memberFor = (task,id) => task.members.find(member=>member.id===id);
const contains = (order,id) => order.rows.some(row=>row.id===id);
const finished = (task,id) => task.orders.some(order=>order.status==='submitted' && contains(order,id));
const invitationLife = 24*3600*1000;

function label(value) {
  if (typeof value!=='string' || value.trim().length>80 ||
      /[\u0000-\u001f\u007f]|https?:\/\/|(?:\+?\d[ ().-]*){7}/i.test(value)) fail(400,'multi_invalid');
  return value.trim();
}

function time(value) {
  if (!value) return null;
  if (typeof value!=='string' || !timePattern.test(value)) fail(400,'multi_invalid');
  return value;
}

function requirements(input) {
  if (!input || !Array.isArray(input.lines) || input.lines.length>multiLimits.lines) fail(400,'multi_invalid');
  const lines = input.lines.map(row=>{
    if (!row || !['sku','name','sugar-free','regular-milk-tea'].includes(row.match) ||
        !Number.isSafeInteger(row.qty) || row.qty<1 || row.qty>20) fail(400,'multi_invalid');
    const merchant = row.merchant || null;
    if (merchant && (typeof merchant!=='string' || !idPattern.test(merchant))) fail(400,'multi_invalid');
    const item = row.match==='sku' || row.match==='name' ? label(row.item) : null;
    if ((row.match==='sku' && (!merchant || !idPattern.test(item))) || (row.match==='name' && !item))
      fail(400,'multi_invalid');
    return {match:row.match,merchant,item,qty:row.qty,sugarFree:row.sugarFree===true};
  });
  const budget = input.budget ?? null;
  if (budget!=null && (!Number.isSafeInteger(budget) || budget<0 || budget>1000000)) fail(400,'multi_invalid');
  const earliest = time(input.earliest), latest = time(input.latest), preferred = time(input.preferred);
  if ((earliest && latest && earliest>latest) ||
      (preferred && ((earliest && preferred<earliest) || (latest && preferred>latest))))
    fail(400,'multi_window');
  const pickup = input.pickup ?? 'unknown';
  if (!['unknown','none','self','group','subsidy'].includes(pickup)) fail(400,'multi_invalid');
  return {lines,budget,earliest,latest,preferred,pickup,point:label(input.point??'')||null};
}

function participant(input, account=null) {
  const name = label(input?.name??'');
  if (!name) fail(400,'multi_invalid');
  return {id:randomUUID(),account,name,requirements:requirements(input),revision:1,status:'active'};
}

function planningMembers(task, ids) {
  return ids.map(id=>{
    const member = memberFor(task,id);
    return active(member) ? {id,...member.requirements} : null;
  });
}

function inspectPending(task, board, merchants) {
  const valid = [], invalid = [];
  for (const order of task.orders.filter(order=>order.status==='pending')) {
    const members = planningMembers(task,order.rows.map(row=>row.id));
    const reason = verifyMultiOrder(order,members,merchants,board.now) ??
      (fitsMultiStock([...valid,order],merchants) ? null : 'stock');
    if (reason) invalid.push({order,reason});
    else valid.push(order);
  }
  return {valid,invalid};
}

function invalidate(task, order, reason) {
  order.status='invalid';
  order.reason=reason;
  task.revision++;
}

export function reconcileMultiOrders(state) {
  for (const task of tasks(state)) {
    if (!task.orders.some(order=>order.status==='pending')) continue;
    const board = state.members[task.mode];
    const {invalid} = inspectPending(task,board,availableMerchants(board));
    for (const {order,reason} of invalid) invalidate(task,order,reason);
  }
}

function comparison(task, board) {
  const merchants = availableMerchants(board);
  const {valid,invalid} = inspectPending(task,board,merchants);
  const ids = task.members.filter(member=>active(member) && !finished(task,member.id) &&
    !valid.some(order=>contains(order,member.id))).map(member=>member.id);
  const daily = task.date===board.now.slice(0,10);
  const result = planMultiOrder(planningMembers(task,ids),daily ? merchants : [],board.now,valid);
  return {...result,invalid,expired:!daily,proposals:result.proposals.map(plan=>({
    ...plan,ref:digest([task.id,task.revision,plan.orders.map(multiTerms)]),
    draftCount:plan.orders.flatMap(o=>o.rows).filter(row=>!memberFor(task,row.id).account).length,
  }))};
}

function memberInfo(member, task, mine, host) {
  const settled = finished(task,member.id);
  const sameOrder = task.orders.some(o=>o.status==='submitted' && contains(o,member.id) && contains(o,mine));
  return {id:member.id,name:member.name,me:mine===member.id,accountLinked:!!member.account,
    status:settled ? 'submitted' : member.status,revision:member.revision,
    ...(!settled || sameOrder ? {requirements:member.requirements} : {}),
    ...(host && !member.account && member.invite?.until>Date.now() ? {invite:member.invite.code} : {})};
}

function scopedOrders(task, mine) {
  return task.orders.filter(order=>contains(order,mine.id)).map(order=>{
    const {rows,confirmed,...terms} = order;
    return {...terms,row:rows.find(row=>row.id===mine.id),confirmed:confirmed.includes(mine.id)};
  });
}

export function multiView(state, user, taskId) {
  const visible = tasks(state).filter(task=>task.host===user.id || owned(task,user));
  const catalog = mode=>availableMerchants(state.members[mode]).map(({id,name,point,items})=>({
    id,name,point,items:items.map(({id,name,price})=>({id,name,price})),
  }));
  const result = {tasks:visible.map(task=>({
    id:task.id,title:task.title,mode:task.mode,date:task.date,
    ownOrders:scopedOrders(task,owned(task,user)),
  }))};
  const list = ()=>({...result,catalogs:{demo:catalog('demo'),live:catalog('live')}});
  if (!taskId) return list();
  const task = visible.find(task=>task.id===taskId);
  if (!task) fail(404,'multi_not_found');
  const mine = owned(task,user);
  // Exited members can retrieve their own history and no longer see current group details.
  if (mine.status==='withdrawn' && task.host!==user.id) return list();
  const host = task.host===user.id;
  const board = state.members[task.mode];
  const {invalid,...plan} = comparison(task,board);
  const expired = new Map(invalid.map(({order,reason})=>[order.version,reason]));
  const orders = task.orders.flatMap(order=>{
    if (order.status==='submitted') return contains(order,mine.id) ? scopedOrders(task,mine)
      .filter(own=>own.version===order.version) : [];
    if (order.status==='invalid' || expired.has(order.version)) {
      return contains(order,mine.id) || host ? [{version:order.version,status:'invalid',
        reason:expired.get(order.version)??order.reason,members:order.rows.map(row=>row.id)}] : [];
    }
    if (!contains(order,mine.id)) {
      return [{version:order.version,status:'pending',members:order.rows.map(row=>row.id),
        confirmed:order.confirmed}];
    }
    return [{...order,canConfirm:!!order.runner &&
      order.rows.every(row=>!!memberFor(task,row.id).account)}];
  });
  return {...result,task:{id:task.id,title:task.title,mode:task.mode,date:task.date,host,revision:task.revision,
    members:task.members.map(member=>memberInfo(member,task,mine.id,host)),orders,plan,
    catalog:catalog(task.mode),
    submittedCount:task.orders.filter(order=>order.status==='submitted').length,
  }};
}

function touchMember(task, member, reason) {
  member.revision++;
  task.revision++;
  for (const order of task.orders) {
    if (order.status==='pending' && contains(order,member.id)) invalidate(task,order,reason);
  }
}

function create(state,user,body) {
  if (!uuid(body.requestId) || !stages.has(body.mode) || !Array.isArray(body.members) ||
      !body.members.length || body.members.length>multiLimits.members) fail(400,'multi_invalid');
  const previous = tasks(state).find(task=>task.host===user.id && task.requestId===body.requestId);
  if (previous) return previous.id;
  const title = label(body.title);
  if (!title) fail(400,'multi_invalid');
  const members = body.members.map((input,index)=>participant(input,index===0 ? user.id : null));
  const task = {id:randomUUID(),host:user.id,title,mode:body.mode,date:state.members[body.mode].now.slice(0,10),
    members,orders:[],revision:1,requestId:body.requestId};
  (state.multiOrders??={version:1,tasks:[]}).tasks.push(task);
  return task.id;
}

function join(state,user,code) {
  if (!uuid(code)) fail(404,'multi_invite');
  const hash = digest(code);
  const task = tasks(state).find(task=>task.members.some(member=>member.invite?.hash===hash));
  const member = task?.members.find(member=>member.invite?.hash===hash);
  if (member?.account===user.id) return task.id;
  if (!active(member) || member.account || member.invite.until<=Date.now() ||
      task.date!==state.members[task.mode].now.slice(0,10)) fail(404,'multi_invite');
  if (owned(task,user)) fail(409,'multi_already_joined');
  member.account=user.id;
  member.revision++;
  task.revision++;
  // Retain only the digest for a retry by the account that redeemed it.
  member.invite={hash};
  return task.id;
}

export function multiAction(state, user, body) {
  reconcileMultiOrders(state);
  if (body.type==='create') return create(state,user,body);
  if (body.type==='join') return join(state,user,body.code);
  const task = tasks(state).find(task=>task.id===body.taskId && owned(task,user));
  if (!task) fail(404,'multi_not_found');
  const mine = owned(task,user);
  if (mine.status==='withdrawn' && task.host!==user.id) fail(403,'multi_forbidden');
  const host = task.host===user.id;
  const board = state.members[task.mode];
  if (body.type==='confirm' || body.type==='decline') {
    const order = task.orders.find(order=>order.version===body.version);
    if (!order || !contains(order,mine.id)) fail(404,'multi_not_found');
    if (body.type==='confirm' && order.confirmed.includes(mine.id) && order.status!=='invalid') return task.id;
    if (order.status!=='pending') fail(409,'multi_stale');
    if (body.type==='decline') {
      mine.status='declined';
      touchMember(task,mine,'declined');
      return task.id;
    }
    if (!order.runner || order.rows.some(row=>!memberFor(task,row.id).account)) fail(409,'multi_waiting');
    order.confirmed.push(mine.id);
    if (order.confirmed.length===order.rows.length) {
      reserveMultiStock(board,order);
      order.status='submitted';
    }
    task.revision++;
    return task.id;
  }
  if (body.type==='select') {
    if (!host) fail(403,'multi_forbidden');
    const plan = comparison(task,board).proposals.find(plan=>plan.ref===body.ref);
    if (!plan) fail(409,'multi_stale');
    for (const order of plan.orders) task.orders.push({...order,version:randomUUID(),confirmed:[],status:'pending'});
    task.revision++;
    return task.id;
  }
  if (body.type==='add') {
    if (!host) fail(403,'multi_forbidden');
    if (task.revision!==body.revision) fail(409,'multi_stale');
    if (task.members.filter(m=>m.status!=='withdrawn').length>=multiLimits.members) fail(409,'multi_limit');
    task.members.push(participant(body.member));
    task.revision++;
    return task.id;
  }
  const member = memberFor(task,body.memberId);
  if (!member || (member.account ? member.account!==user.id : !host)) fail(403,'multi_forbidden');
  if (finished(task,member.id) || member.status==='withdrawn') fail(409,'multi_locked');
  if (member.revision!==body.revision) fail(409,'multi_stale');
  switch (body.type) {
    case 'invite': {
      if (!host || member.account) fail(403,'multi_forbidden');
      const code = randomUUID();
      member.invite={code,hash:digest(code),until:Date.now()+invitationLife};
      member.revision++;
      task.revision++;
      break;
    }
    case 'edit': {
      const updated = requirements(body.member);
      if (JSON.stringify(updated)===JSON.stringify(member.requirements) && member.status==='active') return task.id;
      const previouslyActive = member.status==='active';
      member.requirements=updated;
      member.status='active';
      member.revision++;
      task.revision++;
      if (previouslyActive) {
        const order=task.orders.find(order=>order.status==='pending' && contains(order,member.id));
        const row=order?.rows.find(row=>row.id===member.id);
        if (row) {
          row.adjustment=updated.preferred ? minutes(order.pickup)-minutes(updated.preferred) : null;
        }
      }
      reconcileMultiOrders(state);
      break;
    }
    case 'withdraw':
      member.status='withdrawn';
      delete member.invite;
      touchMember(task,member,'withdrawn');
      break;
    default:
      fail(400,'multi_invalid');
  }
  return task.id;
}
