import { ask, personaOf, recentChat } from './friendRequests';
import { normalizeStatus, readStatuses, replaceLatest, saveStatus, statusPrompt } from './peerStatus';

/** 状态栏的「刷新」：不动聊天，只请他照人设和最近的私聊重写一份现在的状态（换掉最新那一轮）。 */
export async function refreshStatus(chatKey: string, fields: string[]) {
  const { lines } = personaOf(chatKey), recent = recentChat(chatKey), list = readStatuses(chatKey);
  const previous = list.length > 1 ? list[list.length - 2] : null, now = new Date();
  const clock = `${now.getMonth() + 1}月${now.getDate()}日 ${now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  const guide = statusPrompt(previous, fields).replace(/^【状态栏】[^\n]*/, '【状态栏】重新写一份你此刻真实的状态，对方会在聊天的状态栏里看到。照你的人设、现在的时间和你们刚刚聊的写，像真人。');
  const data = await ask([...lines, recent ? `你们最近的私聊：\n${recent}` : '', `现在是 ${clock}。`, guide, '只输出一个 JSON：{"status":{…}}'].filter(Boolean).join('\n'));
  const status = normalizeStatus((data as Record<string, unknown>)?.status, previous);
  if (!status) throw new Error('他没写出状态，再试一次');
  if (list.length) replaceLatest(chatKey, status); else saveStatus(chatKey, status, '');
}
