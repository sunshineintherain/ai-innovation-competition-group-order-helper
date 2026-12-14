import {randomInt, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateCatalog} from './catalog.mjs';
import {demoNow} from './board.mjs';

// 比赛演示用的固定目录：每间教室都用同一份已审核菜单，演示结果可复现。
const fixture = JSON.parse(readFileSync(new URL('./fixtures/competition-demo.json', import.meta.url)));
export const competitionMerchants = fixture.map(raw => {
  const {merchant, issues} = validateCatalog(raw);
  if (!merchant) throw Error('Invalid competition fixture: ' + JSON.stringify(issues));
  return merchant;
});

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode(state) {
  const used = new Set(Object.values(state.spaces ?? {}).map(space => space.code));
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)];
    if (!used.has(code)) return code;
  }
  throw Error('无法生成演示空间代码。');
}

function ensureSpaceState(state) {
  if (!state.spaces) state.spaces = {};
  if (!state.spaceMembers) state.spaceMembers = {};
}

export function createSpace(state, {label, createdBy, now} = {}) {
  ensureSpaceState(state);
  const board = {
    mode: 'demo',
    now: demoNow,
    directories: {demo: structuredClone(competitionMerchants), live: []},
    requests: [],
    groups: [],
    waiting: {},
    activity: [],
    version: randomUUID(),
  };
  const space = {
    id: randomUUID(),
    code: newCode(state),
    label: label ?? 'Demo space',
    createdAt: now ?? new Date().toISOString(),
    createdBy: createdBy ?? null,
    board,
    pristine: structuredClone(board.directories.demo),
    events: [],
    seq: 0,
  };
  state.spaces[space.id] = space;
  return space;
}

export function getSpace(state, spaceId) {
  return state.spaces?.[spaceId] ?? null;
}

export function listSpaces(state) {
  const participants = new Map();
  for (const [accountId, spaceId] of Object.entries(state.spaceMembers ?? {})) {
    if (!participants.has(spaceId)) participants.set(spaceId, []);
    participants.get(spaceId).push(accountId);
  }
  return Object.values(state.spaces ?? {}).map(space => {
    const participantIds = participants.get(space.id) ?? [];
    return {
      id: space.id,
      code: space.code,
      label: space.label,
      createdAt: space.createdAt,
      eventCount: space.events.length,
      participantCount: participantIds.length,
      participantIds,
    };
  });
}

export function enterSpace(state, accountId, spaceId) {
  const space = getSpace(state, spaceId);
  if (!space) throw Error('演示空间不存在。');
  if (typeof accountId !== 'string' || !accountId) throw Error('账号无效。');
  ensureSpaceState(state);
  // 一个人同时只能在一个演示空间里，最后一次进入生效。
  delete state.spaceMembers[accountId];
  state.spaceMembers[accountId] = space.id;
  return space;
}

export function leaveSpace(state, accountId) {
  const map = state.spaceMembers ?? {};
  const spaceId = map[accountId];
  if (!spaceId) return null;
  delete map[accountId];
  return spaceId;
}

export function spaceOf(state, accountId) {
  const spaceId = (state.spaceMembers ?? {})[accountId];
  return spaceId ? getSpace(state, spaceId) : null;
}

export function resetSpace(state, spaceId, {now} = {}) {
  const space = getSpace(state, spaceId);
  if (!space) throw Error('演示空间不存在。');
  const board = space.board;
  board.now = demoNow;
  board.directories = {demo: structuredClone(space.pristine), live: []};
  board.requests = [];
  board.groups = [];
  board.waiting = {};
  board.activity = [];
  board.version = randomUUID();
  space.events = [];
  space.seq = 0;
  return space;
}

// 只给这个空间看的状态视图：演示看板换成空间看板，公开看板清空。
export function scopedState(state, spaceId) {
  const space = getSpace(state, spaceId);
  if (!space) return null;
  const live = state.members?.live;
  const emptyLive = {
    mode: 'live',
    now: live?.now ?? demoNow,
    directories: {live: [], demo: []},
    requests: [],
    groups: [],
    waiting: {},
    activity: [],
    version: live?.version ?? randomUUID(),
  };
  return {...state, members: {...state.members, demo: space.board, live: emptyLive}};
}
