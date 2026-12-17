import { MCARDS, PASSAGES, ROOMS, SUSPECTS, TOOLS, mcard, roomCard, toolCard, whoCard, type Kind } from '@pie/rules';
import type { Ctx } from './table.js';
import { $, ask, esc, initials } from './ui.js';

export const AV_GAME = 'pie';

interface Hooks { get(): Ctx | null; act(a: object): void; render(): void; burst(text: string, delay?: number): void }
let H: Hooks;
/** Your own pencil marks on cards you haven't seen: x = ruled out by a hunch, ! = suspect. */
let marks = new Map<number, 'x' | '!'>();
let lastAsk = 0;
let shown = '';
export function reset() { marks = new Map(); lastAsk = 0; shown = ''; }

const ROOM_ICON = ['🧳', '🛏️', '🛁', '🪑', '🛋️', '🍳', '🚗', '🌻', '🥫'];
const WHO_ICON = ['👴', '👒', '🧢', '👶', '👨‍🍳', '🐶'];
const TOOL_ICON = ['🧺', '🥄', '🛼', '🍱', '🛒', '☂️'];
const icon = (id: number) => { const c = mcard(id); return c.kind === 'who' ? WHO_ICON[c.i] : c.kind === 'tool' ? TOOL_ICON[c.i] : ROOM_ICON[c.i]; };
const KIND_LABEL: Record<Kind, string> = { who: 'Who', tool: 'Carried in', room: 'Where' };

function cardHtml(id: number, extra = '', attrs = '') {
  const c = mcard(id);
  return `<button class="mc k-${c.kind}${extra}" ${attrs} aria-label="${esc(c.name)}"><span class="ic">${icon(id)}</span><span class="nm">${esc(c.name)}</span></button>`;
}

function houseHtml(c: Ctx) {
  const { v } = c;
  const reach = new Set(c.myTurn && v.phase.k === 'move' ? v.you?.reach ?? [] : []);
  const passage = (r: number) => PASSAGES.find(p => p.includes(r));
  const cells = ROOMS.map((name, r) => {
    const here = v.players.map((p, i) => (p.room === r ? i : -1)).filter(i => i >= 0);
    const pass = passage(r);
    const to = pass ? (pass[0] === r ? pass[1] : pass[0]) : -1;
    const tin = v.pie?.[2] === roomCard(r);
    return `<button class="rm${reach.has(r) ? ' can' : ''}${tin ? ' tin' : ''}${c.me !== null && v.players[c.me].room === r ? ' mine' : ''}" data-room="${r}" ${reach.has(r) ? '' : 'tabindex="-1"'} aria-label="${esc(name)}${reach.has(r) ? ', you can go here' : ''}">
      <span class="ri">${ROOM_ICON[r]}</span><span class="rn">${esc(name)}</span>
      ${pass ? `<span class="psg" title="Secret passage to the ${esc(ROOMS[to])}">↗ ${esc(ROOMS[to])}</span>` : ''}
      <span class="pawns">${here.map(i => `<i class="pawn${v.players[i].out ? ' out' : ''}${v.cur === i ? ' cur' : ''}" style="--pc:${c.cols[i]}" title="${esc(c.nameOf(i))}">${esc(initials(c.nameOf(i)))}</i>`).join('')}</span></button>`;
  }).join('');
  const die = v.phase.k === 'move' && v.phase.rolled !== null ? `<div class="die" aria-label="Rolled ${v.phase.rolled}">${v.phase.rolled}</div>` : '';
  return `<div class="house">${cells}${die}</div>`;
}

function notebookHtml(c: Ctx) {
  const you = c.v.you;
  if (!you) {
    return `<div class="nb watch"><b class="nbt">Watching</b><p>Hands and notebooks are private. Watch the questions to follow the case.</p></div>`;
  }
  const cols = (['who', 'tool', 'room'] as Kind[]).map(k => {
    const rows = MCARDS.filter(m => m.kind === k).map(m => {
      const n = you.notebook[m.id], mk = marks.get(m.id);
      const tag = n.state === 'mine' ? '<em class="t-mine">mine</em>'
        : n.state === 'seen' ? `<em class="t-seen" style="--pc:${c.cols[n.from!]}">${esc(initials(c.nameOf(n.from!)))}</em>`
        : n.state === 'tin' ? '<em class="t-tin">★</em>'
        : mk === 'x' ? '<em class="t-x">✗</em>' : mk === '!' ? '<em class="t-q">!</em>' : '<em class="t-un">?</em>';
      const off = n.state === 'mine' || n.state === 'seen';
      return `<button class="nr${off ? ' off' : ''}${n.state === 'tin' ? ' tin' : ''}${mk === 'x' ? ' hx' : ''}" data-note="${m.id}" ${off || n.state === 'tin' ? 'tabindex="-1"' : ''}><span>${icon(m.id)} ${esc(m.name)}</span>${tag}</button>`;
    }).join('');
    return `<div class="nbc"><b>${KIND_LABEL[k]}</b>${rows}</div>`;
  }).join('');
  return `<div class="nb private"><b class="nbt">Your notebook <small>fills in by itself · tap a ? to pencil a hunch</small></b><div class="nbg">${cols}</div>
    <div class="hand"><b>Your cards</b><div class="hc">${you.hand.map(id => cardHtml(id, ' sm', 'tabindex="-1"')).join('')}</div></div></div>`;
}

function asksHtml(c: Ctx) {
  const { v } = c;
  const list = v.asks.slice(-6).reverse().map(q => {
    const who = esc(c.nameOf(q.seat));
    const passed = q.passed.length ? `${q.passed.map(j => esc(c.nameOf(j))).join(', ')} couldn't` : '';
    const showed = q.shower === null ? (v.phase.k === 'show' && q === v.asks[v.asks.length - 1] ? '' : '<b class="none">nobody could show</b>')
      : q.card !== null ? `<b style="color:${c.cols[q.shower]}">${esc(c.nameOf(q.shower))}</b> showed ${icon(q.card)} <b>${esc(mcard(q.card).name)}</b>`
      : v.phase.k === 'show' && q === v.asks[v.asks.length - 1] ? `<b style="color:${c.cols[q.shower]}">${esc(c.nameOf(q.shower))}</b> is picking a card…`
      : `<b style="color:${c.cols[q.shower]}">${esc(c.nameOf(q.shower))}</b> showed a card`;
    return `<li><span class="qq"><b style="color:${c.cols[q.seat]}">${who}</b>: ${WHO_ICON[q.who]} ${esc(SUSPECTS[q.who])} · ${TOOL_ICON[q.tool]} ${esc(TOOLS[q.tool])} · ${ROOM_ICON[q.room]} ${esc(ROOMS[q.room])}?</span><span class="qa">${[passed, showed].filter(Boolean).join('. ')}</span></li>`;
  }).join('');
  const acc = v.accusations.filter(a => !a.right).map(a => `<li class="wrong"><span class="qq"><b style="color:${c.cols[a.seat]}">${esc(c.nameOf(a.seat))}</b> accused ${esc(SUSPECTS[a.who])} · ${esc(TOOLS[a.tool])} · ${esc(ROOMS[a.room])}</span><span class="qa">Wrong!</span></li>`).join('');
  return `<div class="asks"><b class="nbt">Questions</b><ul>${list || '<li class="empty">No questions yet.</li>'}${acc}</ul></div>`;
}

function tinHtml(c: Ctx) {
  const pie = c.v.pie;
  return `<div class="tin${pie ? ' open' : ''}"><span class="tl">The pie tin</span><div class="tc">${pie ? pie.map(id => cardHtml(id, ' sm', 'tabindex="-1"')).join('') : '<span class="q">?</span><span class="q">?</span><span class="q">?</span>'}</div></div>`;
}

export function renderBoard(c: Ctx) {
  const { v } = c;
  const host = $('#board');
  const wide = host.getBoundingClientRect().width > 760;
  host.innerHTML = `<div class="pie ${wide ? 'wide' : 'tall'}"><div class="left">${tinHtml(c)}${houseHtml(c)}${asksHtml(c)}</div><div class="right">${notebookHtml(c)}</div></div>`;

  const ph = v.phase, mine = c.myTurn && ph.k !== 'show' && ph.k !== 'over';
  const me = c.me !== null ? v.players[c.me] : null;
  const acts: string[] = [];
  if (mine && ph.k === 'move') {
    if (v.rules.roll && ph.rolled === null) acts.push('<button class="go" data-a="roll">🎲 Roll</button>');
    else {
      acts.push(`<span class="hint">${v.you?.reach.length ? 'Tap a glowing room to walk there' : 'Nothing in reach'}</span>`);
      acts.push(`<button data-a="stay">Stay in the ${esc(ROOMS[me!.room])}</button>`);
    }
  }
  if (mine && ph.k === 'ask') {
    acts.push(`<button class="go" data-a="ask">Ask about the ${esc(ROOMS[me!.room])}</button>`);
    acts.push('<button data-a="skip">Don\'t ask</button>');
  }
  if (mine && ph.k === 'after') acts.push('<button class="go" data-a="end">End turn</button>');
  if (mine) acts.push('<button class="acc" data-a="accuse">Accuse!</button>');
  $('#acts').innerHTML = acts.join('');

  // Someone asked, and you hold more than one of the cards: pick which to show.
  const pop = $('#pop');
  let html = '';
  if (ph.k === 'show' && c.myTurn && v.you?.showOptions.length) {
    const q = v.asks[v.asks.length - 1];
    html = `<div class="box private"><b class="t">Show ${esc(c.nameOf(q.seat))} a card</b><p>Only they will see it. Tap one.</p><div class="opts">${v.you.showOptions.map(id => cardHtml(id, '', `data-show="${id}"`)).join('')}</div></div>`;
  }
  if (pop.dataset.html !== html) { pop.innerHTML = html; pop.dataset.html = html; }
  pop.hidden = !html;

  const q = v.asks[v.asks.length - 1];
  if (q && q.n !== lastAsk) {
    if (lastAsk && q.seat === c.me && q.card !== null) H.burst(`${mcard(q.card).name.toUpperCase()}!`);
    lastAsk = q.n;
  }
  if (ph.k === 'over' && shown !== 'over') { shown = 'over'; H.burst(v.final?.find(f => f.place === 1)?.seat === c.me ? 'CASE CLOSED!' : 'MYSTERY SOLVED'); }
}

function picker(kind: 'who' | 'tool' | 'room', c: Ctx) {
  const names = kind === 'who' ? SUSPECTS : kind === 'tool' ? TOOLS : ROOMS;
  const idOf = kind === 'who' ? whoCard : kind === 'tool' ? toolCard : roomCard;
  return `<div class="pick" data-kind="${kind}"><b>${KIND_LABEL[kind]}</b><div class="pl">${names.map((_, i) => {
    const n = c.v.you?.notebook[idOf(i)];
    const known = n && (n.state === 'mine' || n.state === 'seen');
    return cardHtml(idOf(i), known ? ' known' : '', `data-pick="${i}"`);
  }).join('')}</div></div>`;
}

function wirePickers(box: HTMLElement, chosen: Record<string, number>, go: HTMLButtonElement | null) {
  box.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
    if (!b) return;
    const k = b.closest<HTMLElement>('[data-kind]')!.dataset.kind!;
    chosen[k] = +b.dataset.pick!;
    b.parentElement!.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
    b.classList.add('sel');
    if (go) go.disabled = Object.keys(chosen).length < box.querySelectorAll('[data-kind]').length;
  });
}

async function askFlow(c: Ctx) {
  const room = c.v.players[c.me!].room;
  const chosen: Record<string, number> = {};
  const r = await ask(`Ask about the ${esc(ROOMS[room])}`, `<p class="note">"Was it … with the … in the ${esc(ROOMS[room])}?" Faded cards are ones you've already seen.</p>${picker('who', c)}${picker('tool', c)}<div class="row"><button class="pri" data-v="go" disabled>Ask</button><button data-v="x">Cancel</button></div>`,
    box => wirePickers(box, chosen, box.querySelector('[data-v="go"]')));
  if (r === 'go') H.act({ t: 'ask', who: chosen.who, tool: chosen.tool });
}

async function accuseFlow(c: Ctx) {
  const chosen: Record<string, number> = {};
  const warn = c.v.rules.wrongOut ? 'If you\'re wrong, you\'re out (you still show cards).' : 'If you\'re wrong, your turn ends.';
  const r = await ask('Accuse!', `<p class="note">Name all three. ${warn}</p>${picker('who', c)}${picker('tool', c)}${picker('room', c)}<div class="row"><button class="pri" data-v="go" disabled>Accuse</button><button data-v="x">Cancel</button></div>`,
    box => wirePickers(box, chosen, box.querySelector('[data-v="go"]')));
  if (r === 'go') H.act({ t: 'accuse', who: chosen.who, tool: chosen.tool, room: chosen.room });
}

export function turnText(c: Ctx) {
  const { v, me } = c;
  if (v.phase.k === 'show') return me === v.phase.by ? 'SHOW A CARD' : `${v.players[v.phase.by].name.toUpperCase()} IS SHOWING A CARD`;
  if (me === null || v.cur !== me) return `${v.players[v.cur].name.toUpperCase()}'S TURN`;
  if (v.phase.k === 'move') return v.rules.roll && v.phase.rolled === null ? 'YOUR TURN · ROLL' : 'YOUR TURN · MOVE';
  if (v.phase.k === 'ask') return 'YOUR TURN · ASK';
  return 'YOUR TURN';
}

export function isActive(c: Ctx, i: number) {
  const ph = c.v.phase;
  return ph.k === 'show' ? ph.by === i : ph.k !== 'over' && c.v.cur === i;
}

export function seatNote(c: Ctx, i: number) {
  const p = c.v.players[i];
  return `${p.out ? 'Out · ' : ''}${ROOM_ICON[p.room]} ${ROOMS[p.room]} · ${p.cards} cards`;
}

export function scoreHtml(c: Ctx) {
  const { v } = c;
  return `<span>${v.ladder ? 'Ranked · Table' : 'Casual'}</span><b>${v.rules.roll ? 'Roll to move' : 'Walk anywhere'}</b><span>Round ${v.round}</span>`;
}

export function resultTitle(c: Ctx) {
  const pie = c.v.pie;
  if (!pie) return undefined;
  return `${SUSPECTS[mcard(pie[0]).i]} took it, in the ${TOOLS[mcard(pie[1]).i]}, in the ${ROOMS[mcard(pie[2]).i]}!`;
}

export function resultCols(c: Ctx) {
  return { head: ['Solved', 'Questions', 'Room'], cells: (seat: number) => { const p = c.v.players[seat]; return [p.score ? '🥧 Yes' : p.out ? 'Out' : '—', String(c.v.asks.filter(q => q.seat === seat).length), ROOMS[p.room]]; } };
}

export function initBoard(h: Hooks) {
  H = h;
  $('#board').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const c = H.get();
    const note = t.closest<HTMLElement>('[data-note]');
    if (note && c?.v.you) {
      const id = +note.dataset.note!, n = c.v.you.notebook[id];
      if (n.state !== '?') return;
      const m = marks.get(id);
      if (!m) marks.set(id, 'x'); else if (m === 'x') marks.set(id, '!'); else marks.delete(id);
      H.render();
      return;
    }
    const rm = t.closest<HTMLElement>('[data-room]');
    if (rm && c?.myTurn && c.v.phase.k === 'move' && c.v.you?.reach.includes(+rm.dataset.room!)) H.act({ t: 'go', room: +rm.dataset.room! });
  });
  $('#acts').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    const c = H.get();
    if (!b || !c?.myTurn) return;
    const a = b.dataset.a!;
    if (a === 'roll' || a === 'stay' || a === 'skip' || a === 'end') H.act({ t: a });
    else if (a === 'ask') void askFlow(c);
    else if (a === 'accuse') void accuseFlow(c);
  });
  $('#pop').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-show]');
    if (b) H.act({ t: 'show', card: +b.dataset.show! });
  });
}
