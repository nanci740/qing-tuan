import './ChatStatusPanel.css';
import { Fragment, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useChatPreferences } from '../../providers/ChatPreferencesProvider';
import { PEER_STATUS_EVENT, STATUS_OPTIONAL, readStatuses } from '../../utils/peerStatus';
import type { PeerStatus } from '../../utils/peerStatus';
import { refreshStatus } from '../../utils/peerStatusRefresh';
import { readChatCharacters } from '../../utils/chatCharacterStorage';
import { isGroup } from '../../utils/chatGroups';
import { contactName } from '../../utils/contactsStorage';
import { showToast } from '../../utils/toast';

/**
 * 聊天室上面那排的「状态」：跳出一个千禧电脑风的小窗，看他这一轮的状态（他的样子、没说出口的、你们之间三页），
 * 可以翻上一轮、下一轮，「刷新」只重写状态不动聊天。右上角齿轮：开关状态栏、勾要另外写哪几格。
 */
type Tab = 'outside' | 'inside' | 'bond';
const activeChatKey = () => String((window as Window & { smallphoneGetActiveChatKey?: () => unknown }).smallphoneGetActiveChatKey?.() || '');
const WEEK = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const pad = (value: number) => String(value).padStart(2, '0');
const HP = 'M1 1h3v1h1v1h1V2h1V1h3v1h1v3h-1v1H9v1H8v1H7v1H4V8H3V7H2V6H1V5H0V2h1z';
const pixel = (d: string, box = '0 0 12 12') => <svg viewBox={box} shapeRendering="crispEdges" fill="currentColor" aria-hidden="true"><path d={d} /></svg>;
const line = (children: ReactNode) => <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">{children}</svg>;
const ICON = {
  look: pixel('M4 1h4v1h3v3H9v6H3V5H1V2h3z'), think: pixel('M3 1h6v1h1v1h1v4h-1v1H9v1H6v1H5v1H4v-2H3V8H2V7H1V3h1V2h1z'), heart: pixel(HP, '0 0 11 10'),
  mood: pixel('M4 1h4v1h2v2h1v4h-1v2H8v1H4v-1H2V8H1V4h1V2h2zm0 3v2h1V4zm3 0v2h1V4zM4 8v1h4V8z'), bolt: pixel('M6 0h3v1H8v3h2v1H9v1H8v1H7v1H6v1H5v1H4v2H3V8H2V7h2V5H2V4h1V3h1V2h1V1h1z'),
  shirt: pixel('M3 1h2v1h2V1h2v1h2v3H9v6H3V5H1V2h2z'), hand: pixel('M5 0h1v5h1V1h1v5h1V2h1v6H9v2H8v2H4v-2H3V8H2V5h1v2h1V1h1z'), leaf: pixel('M6 1h4v1h1v4h-1v2H9v1H7v1H5v1H3v1H2v-1h1V9h1V7h1V5h1V4h1V3H6v1H5v1H4v1H3V4h1V3h1V2h1z'),
  lock: pixel('M4 1h4v1h1v3h1v6H2V5h1V2h1zm1 2v2h2V3zm0 4v2h2V7z'),
  pin: line(<><path d="M6 11s3.5-3.4 3.5-6A3.5 3.5 0 0 0 2.5 5c0 2.6 3.5 6 3.5 6z" /><circle cx="6" cy="5" r="1.2" /></>),
  cloud: line(<path d="M3.5 9.5h5.2a2.3 2.3 0 0 0 .2-4.6A3 3 0 0 0 3.2 5.6 2 2 0 0 0 3.5 9.5z" />),
  phone: line(<><rect x="3.5" y="1.5" width="5" height="9" rx="1" /><path d="M5.5 9h1" /></>),
  search: line(<><circle cx="5" cy="5" r="3" /><path d="m7.5 7.5 3 3" /></>),
  gear: line(<><circle cx="6" cy="6" r="1.8" /><path d="M6 1v1.5M6 9.5V11M1 6h1.5M9.5 6H11M2.5 2.5l1 1M8.5 8.5l1 1M2.5 9.5l1-1M8.5 3.5l1-1" /></>)
};
const STAGES = ['陌生', '朋友', '暧昧', '喜欢', '非你不可'];
/** 心声里 ~~这样~~ 的字画成划掉的。 */
function struck(text: string) {
  return text.split(/(~~[^~]+~~)/g).map((part, index) => /^~~[^~]+~~$/.test(part) ? <s key={index}>{part.slice(2, -2)}</s> : <Fragment key={index}>{part}</Fragment>);
}
/** 他的头像：角色资料里有就用，没有就拿聊天室右边那栏的大头照。 */
function roomPhoto() {
  const node = document.querySelector<HTMLElement>('#chatRoomView [data-cr-peer-photo]');
  return node ? getComputedStyle(node).backgroundImage.match(/url\("?(.+?)"?\)/)?.[1] || '' : '';
}
/** 聊天室现在用的主题色（聊天美化可能另外设过），弹窗挂在 body 上，要自己带过去。 */
function roomColor() {
  const room = document.querySelector('#chatRoomView');
  return room ? getComputedStyle(room).getPropertyValue('--theme-color').trim() : '';
}

export function ChatStatusPanel() {
  const [open, setOpen] = useState(false), [chatKey, setChatKey] = useState(''), [tab, setTab] = useState<Tab>('outside');
  const [index, setIndex] = useState(-1), [version, setVersion] = useState(0), [busy, setBusy] = useState(false), [settings, setSettings] = useState(false), [peek, setPeek] = useState(false), [color, setColor] = useState('');
  const { values, change } = useChatPreferences();
  useLayoutEffect(() => {
    const start = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== 'status') return;
      setChatKey(activeChatKey()); setColor(roomColor()); setTab('outside'); setIndex(-1); setSettings(false); setPeek(false); setOpen(true);
    };
    window.addEventListener('qingtuan:chat-action', start);
    return () => window.removeEventListener('qingtuan:chat-action', start);
  }, []);
  useEffect(() => {
    const sync = (event: Event) => { const key = (event as CustomEvent<{ chatKey: string }>).detail?.chatKey; if (!key || key === chatKey) { setVersion(value => value + 1); setIndex(-1); } };
    window.addEventListener(PEER_STATUS_EVENT, sync); return () => window.removeEventListener(PEER_STATUS_EVENT, sync);
  }, [chatKey]);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [open]);
  const list = useMemo(() => open ? readStatuses(chatKey) : [], [open, chatKey, version]);
  const person = useMemo(() => open ? readChatCharacters().find(item => item.archiveId === chatKey) : undefined, [open, chatKey]);
  if (!open) return null;
  const photo = String(person?.photoUrl || '') || roomPhoto();
  const group = isGroup(person), name = person ? contactName(chatKey, String(person.name || person.nickname || '').trim()) || '他' : '他';
  const at = index < 0 ? list.length - 1 : Math.min(index, list.length - 1), status: PeerStatus | undefined = list[at], previous = at > 0 ? list[at - 1] : undefined;
  const delta = status && previous ? status.favor - previous.favor : 0;
  const round = list.length ? at + 1 : 0, time = status ? new Date(status.at) : new Date();
  const fields = values.peerStatusFields || [];
  const has = (key: string) => fields.includes(key);
  async function refresh() {
    if (busy) return;
    setBusy(true);
    try { await refreshStatus(chatKey, fields); showToast('他重新写好了'); }
    catch (error) { showToast((error as Error).message || '没写成，等一下再试'); }
    finally { setBusy(false); }
  }
  const toggleField = (key: string, on: boolean) => change('peerStatusFields', on ? [...new Set([...fields, key])] : fields.filter(item => item !== key));

  const outside = status && <>
    <div className="hs-h">{ICON.look}OUTSIDE<span>{name}现在的样子</span></div>
    <div className="hs-grid">
      <div className="hs-tile"><div className="hs-k">{ICON.mood}心情</div><div className="hs-mood"><b className="hs-mono">{status.mood || '—'}</b>{status.moodWord && <span>{status.moodWord}</span>}</div></div>
      <div className="hs-tile"><div className="hs-k">{ICON.bolt}精神</div><div className="hs-energy"><span className="hs-ebar"><i style={{ width: `${status.energy}%` }} /></span><span>{status.energy}{status.energyNote ? ` · ${status.energyNote}` : ''}</span></div></div>
      {status.outfit && <div className="hs-tile"><div className="hs-k">{ICON.shirt}穿着</div><p>{status.outfit}</p></div>}
      {status.action && <div className="hs-tile"><div className="hs-k">{ICON.hand}动作</div><p>{status.action}</p></div>}
      {status.detail && <div className="hs-tile w"><div className="hs-k">{ICON.leaf}小细节</div><p>{status.detail}</p></div>}
    </div>
  </>;
  const inside = status && <>
    <div className="hs-h">{ICON.think}INSIDE<span>没说出口的</span></div>
    <div className="hs-note"><div className="hs-note-bar"><span className="hs-dots"><i /><i /><i /></span><span className="hs-mono">unsent_thoughts.txt</span><em className="hs-mono">只有你看得到</em></div>
      <p>{status.thoughts ? struck(status.thoughts) : '（这一轮他心里没写什么）'}</p></div>
    {has('draft') && status.draft && <>
      <div className="hs-h">{ICON.phone}DRAFT<span>打了又删掉的话</span></div>
      <div className="hs-draft"><del>{status.draft}</del><i className="cur" /><span className="hs-send"><svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M1 6l10-5-3 10-2-4z" /></svg></span></div>
      <div className="hs-meta-line hs-mono"><span>{pad(time.getHours())}:{pad(time.getMinutes())} · 打了 {status.draft.length} 个字</span><b>已删除</b></div>
    </>}
    {has('searches') && status.searches.length > 0 && <>
      <div className="hs-h">{ICON.search}SEARCH<span>最近搜索</span></div>
      <div className="hs-tile"><ul className="hs-list hs-search">{status.searches.map((item, i) => <li key={i}><i>{ICON.search}</i><span>{item}</span></li>)}</ul></div>
    </>}
  </>;
  const stage = status ? Math.min(STAGES.length - 1, Math.floor(status.favor / 20)) : 0;
  const bond = status && <>
    <div className="hs-h">{ICON.heart}BOND<span>你们之间</span></div>
    <div className="hs-bond">
      <div className="top"><span>♥ 好感度</span><em className="hs-mono">{status.favor}{previous && delta !== 0 && <small>{delta > 0 ? `↑${delta}` : `↓${-delta}`}</small>}</em></div>
      <div className="hs-track"><div className="hs-fill" style={{ width: `${status.favor}%` }} /></div>
      <div className="hs-steps">{STAGES.map((label, i) => i === stage ? <b key={label}>{label}</b> : <span key={label}>{label}</span>)}</div>
      {has('why') && status.why && <span className="hs-why">{delta < 0 ? '掉下来的原因' : delta > 0 ? '涨上去的原因' : '这一轮'}：<b>{status.why}</b></span>}
    </div>
    {(status.relation || status.nickname || status.care) && <div className="hs-rel">
      {status.relation && <div><span>关系</span><p>{status.relation}</p></div>}
      {status.nickname && <div><span>叫你</span><p><b>{status.nickname}</b>（心里这样叫）</p></div>}
      {status.care && <div><span>最在意</span><p>{status.care}</p></div>}
    </div>}
    {has('wishes') && status.wishes.length > 0 && <>
      <div className="hs-h">{ICON.heart}WISH<span>想跟你一起做的事</span></div>
      <div className="hs-tile"><ul className="hs-list">{status.wishes.map((item, i) => <li key={i} className={item.done ? 'done' : ''}><i>{item.done ? '✓' : ''}</i><span>{item.text}</span></li>)}</ul></div>
    </>}
    {has('secret') && status.secret && <>
      <div className="hs-h">{ICON.lock}SECRET<span>藏着的事</span></div>
      <div className={'hs-secret' + (peek ? ' open' : '')}><p>{status.secret}</p>{!peek && <button type="button" className="hs-peek" onClick={() => setPeek(true)}>{ICON.lock}点一下偷看</button>}</div>
    </>}
  </>;
  const settingsPane = <div className="hs-settings">
    <label className="hs-check main"><input type="checkbox" checked={values.peerStatus} onChange={event => change('peerStatus', event.currentTarget.checked)} /><span>打开状态栏<small>他每回一轮，顺便写一份现在的状态（会多花一点 token）</small></span></label>
    {STATUS_OPTIONAL.map(([key, label, note]) => <label className="hs-check" key={key}><input type="checkbox" checked={has(key)} disabled={!values.peerStatus} onChange={event => toggleField(key, event.currentTarget.checked)} /><span>{label}<small>{note}</small></span></label>)}
    <p className="hs-note-tip">心情、精神、穿着、动作、心声、好感度这些一定会写；上面勾了的才会多写。只在这个聊天有效。</p>
  </div>;
  const empty = group ? <div className="hs-empty"><b>群聊还没有状态栏</b>状态栏现在只在私聊里用。</div>
    : !values.peerStatus ? <div className="hs-empty"><b>状态栏还没打开</b>打开以后，{name}每回一轮都会顺便写一份他现在的状态：心情、穿着、心声、好感度……<br /><button type="button" className="hs-primary" onClick={() => change('peerStatus', true)}>打开状态栏</button></div>
    : <div className="hs-empty"><b>{name}还没写过状态</b>他下次回话就会写。也可以现在按「刷新」请他先写一份。</div>;
  const style = (color ? { '--theme-color': color } : {}) as CSSProperties;

  return createPortal(<div className="chat-status-panel" style={style} onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
    <div className="hs-win" role="dialog" aria-modal="true" aria-label={`${name}的状态`}>
      <div className="hs-title"><span className="hs-dots"><i /><i /><i /></span><b className="hs-mono">♡ HIS_STATUS.EXE</b>
        {round > 0 && <span className="hs-badge hs-mono">R.{round}</span>}
        <button type="button" className="hs-gear" aria-label="状态栏设定" aria-pressed={settings} onClick={() => setSettings(value => !value)}>{ICON.gear}</button>
        <button type="button" className="hs-x" aria-label="关掉" onClick={() => setOpen(false)}>×</button></div>
      <div className="hs-addr hs-mono"><span>ADDR:</span><span className="hs-url">{ICON.lock}qing://status.local/{name}/round_{round}</span><span className="hs-live"><i />LIVE</span></div>
      <div className="hs-scroll"><div className="hs-body">
        {settings ? settingsPane : !status ? empty : <>
          <div className="hs-card">
            <div className="hs-hero"><span className="hs-ava"><i style={photo ? { backgroundImage: `url("${photo.replace(/"/g, '%22')}")` } : undefined} /><b>ONLINE</b></span>
              <div className="hs-meta"><div className="hs-name"><b>{name}</b><small className="hs-mono">NO.{String(round).padStart(4, '0')}</small></div>
                <div className="hs-lcd hs-mono"><b>{pad(time.getHours())}:{pad(time.getMinutes())}</b><span>{pad(time.getMonth() + 1)}.{pad(time.getDate())} {WEEK[time.getDay()]}</span></div>
                <div className="hs-pills">{status.place && <span className="hs-pill">{ICON.pin}{status.place}</span>}{status.weather && <span className="hs-pill">{ICON.cloud}{status.weather}</span>}{status.phone && <span className="hs-pill">{ICON.phone}{status.phone}</span>}</div></div></div>
            {status.now && <div className="hs-now"><b className="hs-mono">NOW</b><span>{status.now}</span></div>}
          </div>
          <div className="hs-tabs" role="tablist">{([['outside', '他的样子', ICON.look], ['inside', '没说出口', ICON.think], ['bond', '你们之间', ICON.heart]] as [Tab, string, ReactNode][]).map(([key, label, icon]) =>
            <button type="button" role="tab" aria-selected={tab === key} key={key} className={'hs-tab' + (tab === key ? ' on' : '')} onClick={() => setTab(key)}>{icon}{label}</button>)}</div>
          <div className="hs-pane">{tab === 'outside' ? outside : tab === 'inside' ? inside : bond}</div>
        </>}
      </div></div>
      <div className="hs-foot hs-mono"><span className="led"><i />{busy ? 'Writing…' : status ? `第 ${round} 轮 · ${pad(time.getHours())}:${pad(time.getMinutes())}` : 'System Ready'}</span>
        <span className="nav">
          <button type="button" className="hs-gbtn" aria-label="上一轮" disabled={at <= 0} onClick={() => { setIndex(at - 1); setPeek(false); }}>◀</button>
          <button type="button" className="hs-gbtn" disabled={busy || group || !values.peerStatus} onClick={() => void refresh()}>{busy ? '…' : '刷新'}</button>
          <button type="button" className="hs-gbtn" aria-label="下一轮" disabled={at >= list.length - 1} onClick={() => { setIndex(at + 1); setPeek(false); }}>▶</button>
        </span></div>
    </div>
  </div>, document.body);
}
