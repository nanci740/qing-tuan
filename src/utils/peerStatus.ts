import { kv } from './kvStorage';

/**
 * 状态栏：他每回一轮，顺便在回话的 JSON 里写一份「他现在的状态」（"status":{…}）。
 * 每个聊天存最近 40 轮（kv），弹窗看得到上一轮、下一轮；好感度跟上一轮比涨了还是跌了。
 */
const KEY = 'qingtuan_peer_status_v1', LIMIT = 40;
export const PEER_STATUS_EVENT = 'qingtuan:peer-status';
/** 可以另外勾的几格：打了又删掉的话、最近搜索、好感变化的原因、想跟你一起做的事、藏着的事。 */
export const STATUS_OPTIONAL: [string, string, string][] = [
  ['draft', '打了又删掉的话', '他打好又全部删掉、没发出去的一句话'],
  ['searches', '最近搜索', '他手机里偷偷搜过的东西'],
  ['why', '好感变化的原因', '好感度涨了、跌了是因为你哪句话'],
  ['wishes', '想跟你一起做的事', '两三件小事，做过了会打勾'],
  ['secret', '藏着的事', '他不想让你知道的一件事，点了才看得到']
];

export interface PeerStatus {
  /** 写好的时间、这一轮最后一条消息的编号（重回时一起拿掉） */
  at: number; rowId: string;
  place: string; weather: string; phone: string; now: string;
  mood: string; moodWord: string; energy: number; energyNote: string;
  outfit: string; action: string; detail: string;
  thoughts: string; draft: string;
  favor: number; why: string; relation: string; nickname: string; care: string;
  searches: string[]; wishes: { text: string; done: boolean }[]; secret: string;
}

const str = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (value: unknown, fallback: number) => { const n = Math.round(Number(value)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fallback; };

/** 模型写的 status 整理成认得的样子；什么都没写就回传 null。 */
export function normalizeStatus(raw: unknown, previous?: PeerStatus | null): Omit<PeerStatus, 'at' | 'rowId'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const out = {
    place: str(data.place, 30), weather: str(data.weather, 20), phone: str(data.phone, 30), now: str(data.now, 60),
    mood: str(data.mood, 16), moodWord: str(data.mood_word ?? data.moodWord, 8), energy: num(data.energy, previous?.energy ?? 60), energyNote: str(data.energy_note ?? data.energyNote, 16),
    outfit: str(data.outfit, 80), action: str(data.action, 80), detail: str(data.detail, 120),
    thoughts: String(data.thoughts ?? '').trim().slice(0, 400), draft: str(data.draft, 80),
    favor: num(data.favor, previous?.favor ?? 50), why: str(data.why, 50), relation: str(data.relation, 50), nickname: str(data.nickname, 16), care: str(data.care, 50),
    searches: (Array.isArray(data.searches) ? data.searches : []).map(item => str(item, 30)).filter(Boolean).slice(0, 3),
    wishes: (Array.isArray(data.wishes) ? data.wishes : []).map(item => typeof item === 'string' ? { text: str(item, 30), done: false } : { text: str((item as Record<string, unknown>)?.text, 30), done: (item as Record<string, unknown>)?.done === true }).filter(item => item.text).slice(0, 3),
    secret: str(data.secret, 100)
  };
  return out.mood || out.thoughts || out.now || out.action ? out : null;
}

function readAll(): Record<string, PeerStatus[]> {
  try { const data = JSON.parse(kv.getItem(KEY) || '{}'); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch { return {}; }
}
function writeAll(all: Record<string, PeerStatus[]>, chatKey: string) {
  try { kv.setItem(KEY, JSON.stringify(all)); } catch { /* 存不了就只在这次有效 */ }
  window.dispatchEvent(new CustomEvent(PEER_STATUS_EVENT, { detail: { chatKey } }));
}
/** 这个聊天存着的每一轮（旧的在前）。 */
export function readStatuses(chatKey: string): PeerStatus[] { const list = readAll()[chatKey]; return Array.isArray(list) ? list : []; }
export const latestStatus = (chatKey: string) => readStatuses(chatKey).at(-1) || null;
export function saveStatus(chatKey: string, status: Omit<PeerStatus, 'at' | 'rowId'>, rowId: string) {
  const all = readAll(), list = [...(all[chatKey] || []), { ...status, at: Date.now(), rowId }].slice(-LIMIT);
  all[chatKey] = list; writeAll(all, chatKey);
}
/** 换掉最新那一轮（「刷新」）。 */
export function replaceLatest(chatKey: string, status: Omit<PeerStatus, 'at' | 'rowId'>) {
  const all = readAll(), list = all[chatKey] || [];
  if (!list.length) return;
  list[list.length - 1] = { ...status, at: Date.now(), rowId: list[list.length - 1].rowId };
  all[chatKey] = list; writeAll(all, chatKey);
}
/** 重回：那一轮的消息拿掉了，状态也跟着拿掉。 */
export function dropStatusForRows(chatKey: string, rowIds: string[]) {
  const all = readAll(), list = all[chatKey] || [], ids = new Set(rowIds.filter(Boolean));
  const next = list.filter(item => !ids.has(item.rowId));
  if (next.length === list.length) return;
  all[chatKey] = next; writeAll(all, chatKey);
}
export function clearStatuses(chatKey: string) { const all = readAll(); if (!all[chatKey]) return; delete all[chatKey]; writeAll(all, chatKey); }

/** 上一轮的状态写成给模型看的样子（让他接着写，好感度、想做的事才连得起来）。 */
function previousText(previous: PeerStatus | null) {
  if (!previous) return '这是第一份状态。好感度照你们现在的关系给一个合理的起点。';
  const keep = { mood: previous.mood, mood_word: previous.moodWord, energy: previous.energy, favor: previous.favor, relation: previous.relation, nickname: previous.nickname, wishes: previous.wishes };
  return `你上一轮写的状态（接着写，不要突然跳太多）：${JSON.stringify(keep)}`;
}
/** 回话时接在系统提示词后面的说明。fields：另外勾的那几格。 */
export function statusPrompt(previous: PeerStatus | null, fields: string[]) {
  const on = (key: string) => fields.includes(key);
  const shape: Record<string, string> = {
    place: '你现在在哪里（10 字以内）', weather: '天气（8 字以内）', phone: '你的手机现在的样子，例如「把对方置顶了」「停在对方的朋友圈」（12 字以内）',
    now: '你正在做的事，一句话（25 字以内）', mood: '一个颜文字', mood_word: '心情，两四个字', energy: '精神 0～100 的整数', energy_note: '为什么累或有精神（10 字以内）',
    outfit: '穿着（30 字以内）', action: '现在的动作（30 字以内）', detail: '身体感受或小细节（40 字以内）',
    thoughts: '心声：心里没说出口的话，第一人称，口语，可以零碎、口是心非；写了又不想承认的字用 ~~这样~~ 包起来（最多一两处），60 到 150 字',
    ...(on('draft') ? { draft: '你打好想发给对方、最后又全部删掉没发的一句话（30 字以内）；这一轮没有就空着' } : {}),
    favor: '你对对方的好感 0～100 的整数，照这一轮发生的事小幅变动', ...(on('why') ? { why: '好感这样变是因为对方哪句话或哪件事（20 字以内）' } : {}),
    relation: '你们现在的关系，你心里怎么看（20 字以内）', nickname: '你心里怎么叫对方（6 字以内）', care: '你现在最在意对方的什么（20 字以内）',
    ...(on('searches') ? { searches: '["你手机里最近偷偷搜过的东西，1～3 条，每条 15 字以内"]' } : {}),
    ...(on('wishes') ? { wishes: '[{"text":"想跟对方一起做的小事（15 字以内）","done":false}]，最多 3 件，照着上一轮的接着写，做过了 done 写 true' } : {}),
    ...(on('secret') ? { secret: '一件你不想让对方知道的事（40 字以内）' } : {})
  };
  return [
    '【状态栏】每一次回复，在 JSON 最外层（跟 replies 同一层）一定要加 "status":{…}，写你此刻真实的状态，对方会在聊天的状态栏里看到。照你的人设、现在的时间和你们刚刚聊的写，像真人，不要每轮都一样；status 只用来写状态，不要把要说的话写进去。',
    `status 的样子：${JSON.stringify(shape)}`,
    previousText(previous)
  ].join('\n');
}
/** 从回话的原文里拿出 status（找最外层的 "status":{…}）。 */
export function statusFromReply(raw: string, previous: PeerStatus | null) {
  const text = String(raw || '');
  const at = text.search(/"status"\s*:\s*\{/);
  if (at < 0) return null;
  const start = text.indexOf('{', at);
  let depth = 0, quote = false, escape = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (quote) { if (escape) escape = false; else if (char === '\\') escape = true; else if (char === '"') quote = false; continue; }
    if (char === '"') quote = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try { return normalizeStatus(JSON.parse(text.slice(start, index + 1)), previous); } catch { return null; }
    }
  }
  return null;
}
