import type { Room } from 'colyseus.js';
import { BOT_LEVELS, LADDERS, type GameView, type LadderId } from '@pie/rules';
import * as boardModule from './board.js';
import { forget, net, remember, type ChatLine, type TableInfo } from './net.js';
import { app, seatColors } from './state.js';
import { $, $$, ask, closeModal, esc, initials, toast } from './ui.js';
import { voice } from './voice.js';
import { AvDock } from './av-dock.js';
import { bridge } from './launcher-bridge.js';
import { rankDelta, rankTag } from './rank-badge.js';

/** What the game's board module gets on every render. */
export interface Ctx {
  T: TableInfo;
  v: GameView;
  /** Your seat, or null when watching. */
  me: number | null;
  /** Seat colours (yours is the colour you picked in your profile). */
  cols: string[];
  /** You may act right now. */
  myTurn: boolean;
  /** Wide screen with room for bigger pieces. */
  desk: boolean;
  /** Colour-blind help is on. */
  help: boolean;
  act(a: object): void;
  render(): void;
  nameOf(i: number): string;
}

/** What a game's board.ts exports. The shell (this file) handles seats, chat, voice, waiting room and results. */
interface BoardModule {
  AV_GAME: string;
  initBoard(h: { get(): Ctx | null; act(a: object): void; render(): void; burst(text: string, delay?: number): void }): void;
  renderBoard(c: Ctx): void;
  turnText(c: Ctx): string;
  seatNote(c: Ctx, i: number): string;
  scoreHtml(c: Ctx): string;
  resultCols(c: Ctx): { head: string[]; cells(seat: number): string[] };
  resultTitle?(c: Ctx): string | undefined;
  isActive?(c: Ctx, i: number): boolean;
  reset?(): void;
}
const board = boardModule as unknown as BoardModule;

let room: Room | null = null;
let T: TableInfo | null = null;
let chat: ChatLine[] = [];
let ratings: any = null;
let result: any = null;
let resultShown = '';
let voiceTried = '';
let lastLogAt = 0;
let msgAt = 0;

export const currentRoom = () => room;
export const inTable = () => !!room;

const motionOk = () => !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

function ctx(): Ctx | null {
  if (!T?.view) return null;
  const v = T.view, me = T.you;
  const box = $('#tbl').getBoundingClientRect();
  return {
    T, v, me, cols: seatColors(v.players.length, me),
    myTurn: T.status === 'playing' && !!v.you?.canAct,
    desk: box.width >= 900 && box.height >= 560,
    help: !!app.settings.game.colorHelp,
    act: a => room?.send('act', a),
    render,
    nameOf: i => (i === me ? 'You' : v.players[i]?.name ?? ''),
  };
}

/* ------------------------------------------------------------------ joining */

export async function enter(r: Room) {
  if (room && room !== r) await leave(false);
  room = r; T = null; chat = []; ratings = null; result = null; resultShown = ''; voiceTried = ''; lastLogAt = 0; msgAt = 0;
  board.reset?.();
  $('#fx').innerHTML = '';
  remember(r);
  r.onMessage('table', (t: TableInfo) => { T = t; render(); });
  r.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  r.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  r.onMessage('error', (m: string) => toast(m));
  r.onMessage('notice', (m: string) => toast(m));
  r.onMessage('result', (res: any) => { result = res; showResult(); });
  r.onMessage('ratings', (rr: any) => { ratings = rr; if (resultShown) showResult(true); });
  r.onMessage('pong', () => {});
  r.onLeave(code => {
    if (room !== r) return;
    room = null; T = null; forget(); bridge.setTable(null); void voice.leave();
    if (code === 4001) toast('The host removed you from the table.');
    else if (code > 1000) toast('Disconnected from the table.');
    renderEmpty();
  });
  location.hash = 'play';
}

export async function leave(goLobby = true) {
  const r = room;
  room = null; T = null; forget(); bridge.setTable(null);
  await voice.leave();
  closeModal();
  if (r) await r.leave(true).catch(() => {});
  renderEmpty();
  if (goLobby) location.hash = 'lobby';
}

export async function tryResume() {
  const r = await net.resume();
  if (r) await enter(r);
  return !!r;
}

function renderEmpty() {
  $('#empty').hidden = false; $('#waiting').hidden = true; $('#game').classList.add('idle');
  $('#pop').hidden = true;
  document.body.classList.remove('talk');
}

/* ------------------------------------------------------------------ voice */

const voiceSeat = () => (T && !T.spectator && T.you !== null && T.status === 'playing' ? `table:${T.roomId}` : null);
let dock: AvDock | null = null;

async function syncVoice() {
  if (!T || T.spectator || T.you === null) { if (voice.key.startsWith('table:')) await voice.leave(); dock?.render(); return; }
  const key = `table:${T.roomId}`;
  if (T.status === 'playing' && voice.key !== key && voiceTried !== key) {
    voiceTried = key; // one attempt per table, so a server without voice isn't asked on every move
    await dock?.connect(false); // the MIC and CAM buttons try again
  }
  dock?.render();
}

/* ------------------------------------------------------------------ render */

function put(sel: string, html: string) { const el = $(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }

function render() {
  if (!T) return;
  $('#empty').hidden = true;
  $('#game').classList.remove('idle');
  renderWaiting();
  void syncVoice();
  $('#game').classList.toggle('spectate', !!T.spectator);
  const c = ctx();
  if (!c) { $('#pop').hidden = true; put('#seats', ''); put('#acts', ''); $('#board').innerHTML = ''; return; }
  $('#game').classList.toggle('desk', c.desk);
  renderSeats(c);
  board.renderBoard(c);
  const tag = $('#turnTag');
  tag.textContent = c.v.phase.k === 'over' ? 'GAME OVER' : board.turnText(c);
  tag.classList.toggle('go', c.myTurn);
  put('#score', board.scoreHtml(c));
  renderSide(c);
  renderLog(c.v);
  if (c.v.phase.k === 'over' && result) showResult();
}

function renderSeats(c: Ctx) {
  const { v, cols, me } = c;
  put('#seats', v.players.map((p, i) => {
    const s = T!.seats[i];
    const state = p.bot ? `${BOT_LEVELS[p.level]} bot` : s?.autopilot ? 'bot playing' : s?.connected === false ? 'reconnecting' : '';
    const note = board.seatNote(c, i);
    const on = board.isActive ? board.isActive(c, i) : v.cur === i && v.phase.k !== 'over';
    return `<div class="seat${on ? ' on' : ''}${i === me ? ' me' : ''}" style="--pc:${cols[i]}"><span class="av">${p.bot ? esc(initials(p.name)) : bridge.avatarImg(p.id, p.name) || esc(initials(p.name))}</span><span class="nm"><b>${rankTag(p.bot ? null : p.id)}${esc(c.nameOf(i))}</b><small>${esc([note, state].filter(Boolean).join(' · '))}</small></span></div>`;
  }).join(''));
}

function renderSide(c: Ctx) {
  const { v, cols } = c;
  put('#roster', v.players.map((p, i) => {
    const on = board.isActive ? board.isActive(c, i) : v.cur === i;
    return `<div class="pl${on ? ' cur' : ''}" style="--pc:${cols[i]}"><span class="bar"></span><span class="pn"><b>${rankTag(p.bot ? null : p.id)}${esc(c.nameOf(i))}${p.bot ? ` <i>${BOT_LEVELS[p.level]}</i>` : ''}</b><small>${esc(board.seatNote(c, i))}</small></span>${typeof p.score === 'number' ? `<span class="sc">${p.score}</span>` : ''}</div>`;
  }).join(''));
  put('#tname', `${esc(T!.settings.name)}${v.ladder ? ` <span class="tag rk">Ranked · ${esc(LADDERS[v.ladder as LadderId]?.label ?? '')}</span>` : ' <span class="tag">Casual</span>'}`);
  const last = v.log[v.log.length - 1];
  if (last && last.at !== msgAt) {
    msgAt = last.at;
    const m = $('#msg'); m.textContent = last.text; m.hidden = false; m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop');
  }
}

function renderLog(v: GameView) {
  const last = v.log[v.log.length - 1]?.at ?? 0;
  if (last === lastLogAt) return;
  lastLogAt = last;
  $('#log').innerHTML = v.log.map(l => `<div${l.seat < 0 ? ' class="sys"' : ''}>${esc(l.text)}</div>`).join('');
  $('#log').scrollTop = 1e6;
}

function renderChat() {
  const f = $('#gchat');
  f.innerHTML = chat.map(m => m.sys ? `<div class="sys">${esc(m.text)}</div>` : voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}${m.spectator ? ' (watching)' : ''}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

/** Tell the launcher which table you sit at, so friends you invite land here and show up in the waiting room. */
function reportTable() {
  const t = T;
  if (!t || t.spectator || t.you === null) { bridge.setTable(null); return; }
  const people = t.seats.filter(s => !s.bot).length;
  bridge.setTable({ id: t.roomId, name: t.settings.name, status: t.status === 'waiting' ? 'waiting' : t.status === 'over' ? 'over' : 'playing', host: !!t.seats[t.you]?.host, openSeats: Math.max(0, t.settings.players - people) });
}

function renderWaiting() {
  const t = T!;
  reportTable();
  const w = $('#waiting');
  w.hidden = t.status !== 'waiting';
  if (w.hidden) return;
  const invited = bridge.invited(t.roomId, t.seats.map(s => s.id)).filter(i => i.status !== 'declined').length;
  const host = t.seats[t.you ?? -1]?.host;
  $('#wTitle').textContent = `${t.settings.name}: waiting for players`;
  put('#wSeats', t.seats.map((s, i) => `<div class="seatrow"><span class="lb-who"><span class="dot ${s.connected ? '' : 'off'}"></span>${s.bot ? '' : bridge.avatarImg(s.id, s.name) + rankTag(s.id)}${esc(s.name)}${s.bot ? ` <span class="note">${s.level} bot</span>` : ''}${s.host ? ' <span class="tag">host</span>' : ''}</span>${host && s.bot ? `<button class="pm" data-rm="${i}">Remove</button>` : ''}</div>`).join('') +
    bridge.invitedHtml(t.roomId, t.seats.map(s => s.id)) +
    Array.from({ length: Math.max(0, t.settings.players - t.seats.length - invited) }, () => '<div class="seatrow note">Empty seat: a bot fills it at the start</div>').join(''));
  $('#wRules').innerHTML = t.summary.map(x => `<li>${esc(x)}</li>`).join('');
  $('#wHost').hidden = !host;
  put('#wInvite', t.spectator ? '' : bridge.inviteButtonHtml('Invite friends'));
  $<HTMLButtonElement>('#wBot').disabled = t.seats.length >= t.settings.players;
  $('#wNote').textContent = host ? 'Family members can join from the lobby. Start now and bots fill the empty seats.' : t.spectator ? 'You will watch once the host starts.' : 'Waiting for the host to start the game.';
  const lad = t.ladder ? LADDERS[t.ladder as LadderId]?.label : null;
  $('#wRank').textContent = lad ? `Ranked on the ${lad} ladder (official rules). Ranks move when two or more people play.` : 'Casual game: ranks do not change.';
}

/** A big word over the board ("FOUR IN A ROW!"). */
export function burst(text: string, delay = 0) {
  if (!motionOk()) return;
  const el = document.createElement('div');
  el.className = 'burst';
  el.textContent = text;
  el.style.animationDelay = `${delay}ms`;
  $('#fx').appendChild(el);
  setTimeout(() => el.remove(), delay + 1500);
}

/* ------------------------------------------------------------------ results */

function showResult(update = false) {
  const c = ctx();
  if (!result || !c || !c.v.final) return;
  if (resultShown === result.matchId && !update) return;
  resultShown = result.matchId;
  const { v, cols } = c;
  const order = [...v.final!].sort((a, b) => a.place - b.place);
  const mine = order.find(f => f.seat === T!.you);
  const delta = (seat: number) => { const pid = result.seats.find((s: any) => s.seat === seat)?.playerId; const r = ratings?.ratings?.find((x: any) => x.playerId === pid); return rankDelta(r); };
  const ord = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const title = board.resultTitle?.(c) ?? (T!.spectator ? `${esc(v.players[order[0].seat].name)} wins` : mine?.place === 1 ? (order.filter(f => f.place === 1).length > 1 ? 'A shared win!' : 'You win!') : `You finished ${ord[mine?.place ?? 0] ?? ''}`);
  const note = T!.spectator ? 'You watched as a spectator, so your record does not change.' : result.ranked ? (!ratings ? 'Sending the result to your launcher…' : ratings.ratings?.length ? 'Ranks updated by your launcher.' : (result.seats.filter((x: any) => !x.bot).length < 2 ? 'Saved as a win or loss. Ranks only move when two or more people play.' : 'Saved by your launcher.')) : 'Casual game: wins and losses count, ranks do not change.';
  const rc = board.resultCols(c);
  const head = `<tr><th>Player</th>${rc.head.map(h => `<th class="num">${esc(h)}</th>`).join('')}${result.ranked ? '<th class="num">Rank</th>' : ''}</tr>`;
  const rows = order.map(f => {
    const p = v.players[f.seat], d = delta(f.seat);
    const rate = result.ranked ? `<td class="num ${d === null ? '' : d >= 0 ? 'pos' : 'neg'}">${d === null ? '' : (d >= 0 ? '+' : '') + d}</td>` : '';
    return `<tr class="${f.seat === T!.you ? 'me' : ''}"><td><span class="sw" style="background:${cols[f.seat]}"></span>${f.place}. ${rankTag(p.bot ? null : p.id)}${esc(c.nameOf(f.seat))}${p.bot ? ' <span class="note">bot</span>' : ''}</td>${rc.cells(f.seat).map(x => `<td class="num">${x}</td>`).join('')}${rate}</tr>`;
  }).join('');
  const host = T!.seats[T!.you ?? -1]?.host;
  void ask(title, `<p>${esc((v.phase as any).reason ?? result.endReason)}.</p><div class="scroll"><table class="res">${head}${rows}</table></div><p class="note">${note}</p>
    <div class="row">${host ? '<button class="pri" data-v="again">Rematch</button>' : ''}<button data-v="ranks">See rankings</button><button data-v="lobby">Back to lobby</button><button data-v="stay">Look at the board</button></div>`)
    .then(r => { if (r === 'again') room?.send('rematch'); else if (r === 'ranks') location.hash = 'ranks'; else if (r === 'lobby') void leave(); });
}

/* ------------------------------------------------------------------ input */

let resizeT = 0;

export function initTable() {
  dock = new AvDock({
    game: board.AV_GAME, strip: true, toast,
    seat: voiceSeat,
    join: async () => { const k = voiceSeat(); if (k) await voice.join(k, { mic: false, cam: true }); },
    corner: 'tl', offset: { x: 0, y: 56, ly: 50 },
  });
  board.initBoard({ get: ctx, act: a => room?.send('act', a), render, burst });
  bridge.onChange(() => { if (T && T.status === 'waiting') renderWaiting(); });
  $('#chatBtn').addEventListener('click', () => document.body.classList.toggle('talk'));
  $('#talkClose').addEventListener('click', () => document.body.classList.remove('talk'));
  $('#gsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#gmsg'); if (i.value.trim()) room?.send('chat', { text: i.value }); i.value = ''; });
  $('#gemo').addEventListener('click', e => { const b = e.target as HTMLElement; if (b.tagName === 'BUTTON') room?.send('chat', { text: b.textContent }); });
  $('#talkTabs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); if (!b) return;
    $$('#talkTabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#chatPane').hidden = b.dataset.t !== 'chat'; $('#logPane').hidden = b.dataset.t !== 'log';
  });
  const leaveAsk = async () => {
    if (T?.status === 'playing' && !T.spectator && (await ask('Leave the game?', '<p>An Easy bot finishes the game for you. In a ranked game this counts as your result.</p><div class="row"><button class="pri" data-v="go">Leave</button><button data-v="x">Stay</button></div>')) !== 'go') return;
    void leave();
  };
  $('#leaveBtn').addEventListener('click', leaveAsk);
  $('#backBtn').addEventListener('click', leaveAsk);
  $('#wLeave').addEventListener('click', () => void leave());
  $('#wStart').addEventListener('click', () => room?.send('start'));
  $('#wBot').addEventListener('click', () => room?.send('addBot', {}));
  $('#wSeats').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) room?.send('removeSeat', { seat: +b.dataset.rm! }); });
  addEventListener('resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(render, 80); });
  voice.onChange(() => dock?.render());
  renderEmpty();
}
