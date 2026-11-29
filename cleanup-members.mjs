import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {store} from './auth.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function planCleanup(state, admin) {
  if (!Array.isArray(state.accounts) || !state.members?.demo || !state.members?.live || admin?.role !== 'admin')
    throw Error('无法验证状态格式或管理员角色，停止清理。');
  const admins = new Set([admin.id, ...state.accounts.filter(a => a.role === 'admin').map(a => a.id)]);
  const members = new Map(state.accounts.filter(a => a.role === 'user').map(a => [a.id, a]));
  const next = structuredClone(state);
  const totals = {conversations:0, historyEntries:0, cachedModelReplies:0, retryInputs:0, drafts:0,
    requests:0, waiting:0, groups:0, completed:0, confirmations:0, contactConsents:0,
    activity:0, savedTargets:0, invitations:0, notifications:0};
  const blockers = {mixedGroups:0, unknownOwners:0, adminDraftReferences:0};
  const boards = {};
  const removedIds = new Set();
  const removed = [];
  const memberAliases = new Set([...members.values()].map(a => a.name));
  const adminAliases = new Set([admin.name, ...state.accounts.filter(a => admins.has(a.id)).map(a => a.name)]);
  for (const board of Object.values(state.members)) {
    for (const request of board.requests) {
      if (members.has(request.owner)) memberAliases.add(request.alias);
      if (admins.has(request.owner)) adminAliases.add(request.alias);
    }
  }
  const memberActivity = new Set([...memberAliases].filter(alias => !adminAliases.has(alias)).flatMap(alias =>
    [`Checked ${alias}’s new request.`, `Checked ${alias}’s updated request.`, `${alias} confirmed the displayed price and pickup time.`]));
  for (const [mode, board] of Object.entries(next.members)) {
    const requests = new Map(board.requests.map(row => [row.id, row]));
    const memberIds = new Set(board.requests.filter(r => members.has(r.owner)).map(r => r.id));
    blockers.unknownOwners += board.requests.filter(r => !members.has(r.owner) && !admins.has(r.owner)).length;
    const removeGroups = new Set();
    for (const group of board.groups) {
      const ordinary = group.ids.filter(id => members.has(requests.get(id)?.owner));
      const known = group.ids.every(id => requests.has(id));
      if (!known) blockers.unknownOwners++;
      if (!ordinary.length) continue;
      if (ordinary.length !== group.ids.length) {
        blockers.mixedGroups++;
        for (const id of ordinary) memberIds.delete(id);
        continue;
      }
      removeGroups.add(group.key);
      totals.completed += Number(group.status === 'complete');
      totals.confirmations += group.confirmed?.length ?? 0;
      totals.contactConsents += Object.keys(group.contactConsent ?? {}).length;
    }
    const activityToRemove = board.activity.filter(line => memberActivity.has(line));
    removed.push({mode, activity:activityToRemove, requests:board.requests.filter(r => memberIds.has(r.id)),
      groups:board.groups.filter(g => removeGroups.has(g.key)),
      waiting:Object.entries(board.waiting).filter(([id]) => memberIds.has(id))});
    board.activity = board.activity.filter(line => !memberActivity.has(line));
    let waiting = 0;
    for (const id of memberIds) {
      removedIds.add(id);
      if (Object.hasOwn(board.waiting, id)) waiting++;
      delete board.waiting[id];
    }
    board.requests = board.requests.filter(r => !memberIds.has(r.id));
    board.groups = board.groups.filter(g => !removeGroups.has(g.key));
    const activity = activityToRemove.length;
    boards[mode] = {requests:memberIds.size, waiting, groups:removeGroups.size, activity,
      retainedActivity:board.activity.length, retainedCatalog:board.directories[mode].length};
    for (const key of ['requests','waiting','groups','activity']) totals[key] += boards[mode][key];
  }
  for (const [owner, draft] of Object.entries(next.assistant ?? {})) {
    if (admins.has(owner)) {
      const targets = [draft.orderId,draft.target,draft.pending?.target,...(draft.options??[]).map(option=>option.target)];
      if (targets.some(id => removedIds.has(id))) blockers.adminDraftReferences++;
      continue;
    }
    if (!members.has(owner)) {
      blockers.unknownOwners++;
      continue;
    }
    totals.conversations++;
    totals.historyEntries += draft.history?.length ?? 0;
    totals.cachedModelReplies += Number(Boolean(draft.model));
    totals.retryInputs += Number(Boolean(draft.retryInput));
    totals.savedTargets += Number(Boolean(draft.target));
    totals.drafts++;
    removed.push([owner,draft]);
    delete next.assistant[owner];
  }
  // Invitations and notifications have no standalone persistent collection in this schema.
  if (state.invitations != null || state.notifications != null) throw Error('发现需要另行核对的邀请或通知集合。');
  return {next, scopeFingerprint:digest(JSON.stringify({admins:[...admins], removed})),
    totals, blockers, boards, protectedAccounts:{administrators:admins.size, ordinary:members.size}};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stateBytes = readFileSync(store);
  const adminBytes = readFileSync(store + '.admin');
  const fingerprint = digest(Buffer.concat([stateBytes, Buffer.from('\n'), adminBytes]));
  const {next, ...report} = planCleanup(JSON.parse(stateBytes), JSON.parse(adminBytes));
  console.log(JSON.stringify({store, fingerprint, ...report}, null, 2));
  const args = process.argv.slice(2);
  if (args.length) {
    if (args.length !== 3 || args[0] !== '--apply' || args[1] !== report.scopeFingerprint || args[2] !== '--server-stopped')
      throw Error('需要核对当前预演的指纹并停止所有使用此数据文件的服务后，再提交清理。');
    if (Object.values(report.blockers).some(Boolean)) throw Error('发现混合或无法验证的归属，需要重新确认范围。');
    const backup = mkdtempSync(join(dirname(store), 'cleanup-backup-'));
    writeFileSync(join(backup, 'board.json'), stateBytes, {mode:0o600, flag:'wx'});
    writeFileSync(join(backup, 'board.json.admin'), adminBytes, {mode:0o600, flag:'wx'});
    const temporary = join(backup, 'replacement.json');
    writeFileSync(temporary, JSON.stringify(next), {mode:0o600, flag:'wx'});
    if (!stateBytes.equals(readFileSync(store)) || !adminBytes.equals(readFileSync(store+'.admin')))
      throw Error('备份期间数据发生变化，未执行清理。');
    renameSync(temporary, store);
    const persisted = JSON.parse(readFileSync(store));
    const after = planCleanup(persisted, JSON.parse(readFileSync(store+'.admin')));
    if (Object.values(after.totals).some(Boolean) || !adminBytes.equals(readFileSync(store+'.admin')))
      throw Error(`清理后核对失败，备份位于 ${backup}`);
    console.log(JSON.stringify({backup, after:after.totals, protectedAccounts:after.protectedAccounts}, null, 2));
  }
}
