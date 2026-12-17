import { OK, fail, newSeed, placesBy, rng, shuffle, type BotLevel, type FinalSeat, type LogLine, type PlayerInfo, type Result } from './kit.js';
import { MCARDS, ROOMS, START_ROOM, SUSPECTS, TOOLS, distance, mcard, roomCard, toolCard, whoCard } from './cards.js';
import type { LadderId, Rules } from './modes.js';

/**
 * A turn: move (roll, then walk to a room in reach, or stay), ask about the room you're in,
 * someone may have to show a card, then end the turn. You may accuse at any point of your own turn.
 */
export type Phase =
  | { k: 'move'; rolled: number | null }
  | { k: 'ask' }
  | { k: 'show'; by: number; options: number[] }
  | { k: 'after' }
  | { k: 'over'; reason: string };

export type Action =
  | { t: 'roll' }
  | { t: 'go'; room: number }
  | { t: 'stay' }
  | { t: 'ask'; who: number; tool: number }
  | { t: 'skip' }
  | { t: 'show'; card: number }
  | { t: 'accuse'; who: number; tool: number; room: number }
  | { t: 'end' };

/** One question and its answer. Everyone sees who passed and who showed; only the asker and the shower see the card. */
export interface Ask { n: number; seat: number; who: number; tool: number; room: number; passed: number[]; shower: number | null; card: number | null }

export interface Seat extends PlayerInfo { hand: number[]; room: number; out: boolean }
export interface Stats { asks: number; shown: number; accusations: number; rooms: number }

export interface GameState {
  rules: Rules;
  ladder: LadderId | null;
  players: Seat[];
  /** The three hidden cards: suspect, thing, room (card ids). */
  pie: [number, number, number];
  cur: number;
  phase: Phase;
  round: number;
  turns: number;
  asks: Ask[];
  /** A wrong accusation, kept so everyone can see what was ruled out. */
  accusations: { seat: number; who: number; tool: number; room: number; right: boolean }[];
  stats: Stats[];
  log: LogLine[];
  final: FinalSeat[] | null;
  winner: number | null;
  seed: number;
  startedAt: number;
  endedAt: number | null;
}

export interface NewGame { rules: Rules; ladder?: LadderId | null; players: { id: string; name: string; bot: boolean; level: BotLevel }[]; seed?: number }
export const MAX_TURNS = 600;

export function createGame(o: NewGame, now = Date.now()): GameState {
  const seed = o.seed ?? newSeed();
  const r = rng(seed);
  const pie: [number, number, number] = [whoCard(Math.floor(r() * 6)), toolCard(Math.floor(r() * 6)), roomCard(Math.floor(r() * 9))];
  const rest = shuffle(MCARDS.map(c => c.id).filter(id => !pie.includes(id)), r);
  const n = o.players.length;
  const players: Seat[] = o.players.map(p => ({ ...p, hand: [], room: START_ROOM, out: false }));
  rest.forEach((id, i) => players[i % n].hand.push(id));
  players.forEach(p => p.hand.sort((a, b) => a - b));
  const s: GameState = {
    rules: o.rules, ladder: o.ladder ?? null, players, pie,
    cur: 0, phase: { k: 'move', rolled: null }, round: 1, turns: 0, asks: [], accusations: [],
    stats: o.players.map(() => ({ asks: 0, shown: 0, accusations: 0, rooms: 0 })),
    log: [], final: null, winner: null, seed, startedAt: now, endedAt: null,
  };
  say(s, -1, `Someone took the pie! Everyone starts in the ${ROOMS[START_ROOM]}. ${s.players[0].name} goes first.`, now);
  return s;
}

function say(s: GameState, seat: number, text: string, at = Date.now()) {
  s.log.push({ at: Math.max(at, (s.log[s.log.length - 1]?.at ?? 0) + 1), seat, text });
  if (s.log.length > 200) s.log.shift();
}

/** Who may act now: the player whose turn it is, or the player who has to show a card. */
export function canAct(s: GameState, seat: number) {
  if (s.phase.k === 'over') return false;
  if (s.phase.k === 'show') return s.phase.by === seat;
  return s.cur === seat;
}

/** Rooms this player can walk to now. Without rolling, every other room. */
export function reachable(s: GameState, seat: number): number[] {
  const p = s.players[seat];
  if (s.phase.k !== 'move' || s.cur !== seat) return [];
  if (!s.rules.roll) return ROOMS.map((_, i) => i).filter(i => i !== p.room);
  const r = s.phase.rolled;
  if (r === null) return [];
  return ROOMS.map((_, i) => i).filter(i => i !== p.room && distance(p.room, i) <= r);
}

const names = (who: number, tool: number, room: number) => `${SUSPECTS[who]} with the ${TOOLS[tool]} in the ${ROOMS[room]}`;
const valid = (x: unknown, n: number): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < n;

export function apply(s: GameState, seat: number, a: Action, now = Date.now()): Result {
  if (!a || typeof a !== 'object') return fail('Bad move');
  if (s.phase.k === 'over') return fail('The game is over');
  const ph = s.phase;
  if (ph.k === 'show') {
    if (seat !== ph.by) return fail(`Waiting for ${s.players[ph.by].name} to show a card`);
    if (a.t !== 'show') return fail('Pick a card to show');
    if (!ph.options.includes(a.card)) return fail('Show one of the asked cards from your hand');
    return shown(s, ph.by, a.card, now);
  }
  if (s.cur !== seat) return fail('It is not your turn');
  const p = s.players[seat];
  if (a.t === 'accuse') {
    if (!valid(a.who, 6) || !valid(a.tool, 6) || !valid(a.room, 9)) return fail('Name a suspect, a thing and a room');
    return accuse(s, seat, a.who, a.tool, a.room, now);
  }
  switch (ph.k) {
    case 'move': {
      if (a.t === 'roll') {
        if (!s.rules.roll) return fail('No rolling at this table: walk to any room');
        if (ph.rolled !== null) return fail('You already rolled');
        const d = 1 + Math.floor(rng(s.seed + 7919 * (s.turns + 1))() * 6);
        s.phase = { k: 'move', rolled: d };
        const can = reachable(s, seat);
        say(s, seat, `${p.name} rolled a ${d}.${can.length ? '' : ' Nothing in reach.'}`, now);
        return OK;
      }
      if (a.t === 'stay') {
        if (s.rules.roll && ph.rolled === null) return fail('Roll first');
        s.phase = { k: 'ask' };
        say(s, seat, `${p.name} stays in the ${ROOMS[p.room]}.`, now);
        return OK;
      }
      if (a.t === 'go') {
        if (s.rules.roll && ph.rolled === null) return fail('Roll first');
        if (!reachable(s, seat).includes(a.room)) return fail('That room is out of reach');
        const via = distance(p.room, a.room) === 0 ? ' by the secret passage' : '';
        p.room = a.room; s.stats[seat].rooms++;
        s.phase = { k: 'ask' };
        say(s, seat, `${p.name} went to the ${ROOMS[a.room]}${via}.`, now);
        return OK;
      }
      return fail(s.rules.roll && ph.rolled === null ? 'Roll first' : 'Pick a room, or stay where you are');
    }
    case 'ask': {
      if (a.t === 'skip') { s.phase = { k: 'after' }; return OK; }
      if (a.t !== 'ask') return fail('Ask a question, or skip it');
      if (!valid(a.who, 6) || !valid(a.tool, 6)) return fail('Pick a suspect and a thing');
      return ask(s, seat, a.who, a.tool, now);
    }
    case 'after':
      if (a.t !== 'end') return fail('End your turn, or accuse');
      return endTurn(s, now);
  }
  return fail('Bad move');
}

function ask(s: GameState, seat: number, who: number, tool: number, now: number): Result {
  const p = s.players[seat], room = p.room;
  const cards = [whoCard(who), toolCard(tool), roomCard(room)];
  const q: Ask = { n: s.asks.length + 1, seat, who, tool, room, passed: [], shower: null, card: null };
  s.asks.push(q); s.stats[seat].asks++;
  say(s, seat, `${p.name} asks: was it ${names(who, tool, room)}?`, now);
  const n = s.players.length;
  for (let k = 1; k < n; k++) {
    const j = (seat + k) % n;
    const opts = s.players[j].hand.filter(c => cards.includes(c));
    if (!opts.length) { q.passed.push(j); continue; }
    q.shower = j;
    if (opts.length === 1) return shown(s, j, opts[0], now);
    s.phase = { k: 'show', by: j, options: opts };
    return OK;
  }
  say(s, -1, 'Nobody could show a card!', now);
  s.phase = { k: 'after' };
  return OK;
}

function shown(s: GameState, by: number, card: number, now: number): Result {
  const q = s.asks[s.asks.length - 1];
  q.shower = by; q.card = card; s.stats[by].shown++;
  const passed = q.passed.length ? `${q.passed.map(j => s.players[j].name).join(', ')} couldn't. ` : '';
  say(s, by, `${passed}${s.players[by].name} showed ${s.players[q.seat].name} a card.`, now);
  s.phase = { k: 'after' };
  return OK;
}

function accuse(s: GameState, seat: number, who: number, tool: number, room: number, now: number): Result {
  const p = s.players[seat];
  const right = s.pie[0] === whoCard(who) && s.pie[1] === toolCard(tool) && s.pie[2] === roomCard(room);
  s.accusations.push({ seat, who, tool, room, right });
  s.stats[seat].accusations++;
  say(s, seat, `${p.name} accuses ${names(who, tool, room)}!`, now);
  if (right) return finish(s, seat, `${p.name} solved it: ${names(who, tool, room)}`, now);
  if (s.rules.wrongOut) {
    p.out = true;
    say(s, seat, `Wrong! ${p.name} is out, but still shows cards.`, now);
    const left = s.players.map((x, i) => (x.out ? -1 : i)).filter(i => i >= 0);
    if (left.length === 1) return finish(s, left[0], `${s.players[left[0]].name} is the last detective standing`, now);
  } else say(s, seat, `Wrong! ${p.name}'s turn ends.`, now);
  return endTurn(s, now);
}

function endTurn(s: GameState, now: number): Result {
  const n = s.players.length;
  s.turns++;
  let j = s.cur;
  do { j = (j + 1) % n; if (j === 0) s.round++; } while (s.players[j].out);
  s.cur = j;
  s.phase = { k: 'move', rolled: null };
  if (s.turns >= MAX_TURNS) return finish(s, null, 'The trail went cold', now);
  return OK;
}

function finish(s: GameState, winner: number | null, reason: string, now: number): Result {
  s.winner = winner;
  s.final = placesBy(s.players.map((_, i) => (i === winner ? 1 : 0)));
  s.phase = { k: 'over', reason };
  s.endedAt = now;
  const [w, t, r] = s.pie.map(id => mcard(id).name);
  say(s, -1, `${reason}. It was ${w} with the ${t} in the ${r}.`, now);
  return OK;
}

export function seatStats(s: GameState, seat: number): Record<string, number> {
  const st = s.stats[seat];
  return { solved: s.winner === seat ? 1 : 0, questions: st.asks, cardsShown: st.shown, accusations: st.accusations, roomsVisited: st.rooms };
}

