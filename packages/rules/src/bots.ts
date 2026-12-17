import type { BotLevel } from './kit.js';
import { MCARDS, distance, ofKind, roomCard, toolCard, whoCard, type Kind } from './cards.js';
import { reachable, type Action, type GameState } from './engine.js';

/** 1 = yes, 0 = no, -1 = not known yet. */
type Tri = 1 | 0 | -1;

/**
 * What this seat can work out about the pie tin: for each card, 1 = it's in the tin, 0 = it isn't, -1 = unknown.
 * Simple: only its own hand and the cards shown to it. Deep: also who passed and who showed whom
 * (each card has one owner, hand sizes are known, and the tin holds one of each kind).
 */
export function pieKnowledge(s: GameState, seat: number, deep: boolean): Tri[] {
  const n = s.players.length, E = n, C = MCARDS.length;
  const has: Tri[][] = Array.from({ length: n + 1 }, () => Array<Tri>(C).fill(-1));
  const me = s.players[seat];
  for (let c = 0; c < C; c++) {
    has[seat][c] = me.hand.includes(c) ? 1 : 0;
  }
  for (const q of s.asks) if (q.seat === seat && q.shower !== null && q.card !== null) has[q.shower][q.card] = 1;
  const clauses: { o: number; cards: number[] }[] = [];
  if (deep) for (const q of s.asks) {
    const cards = [whoCard(q.who), toolCard(q.tool), roomCard(q.room)];
    for (const j of q.passed) if (j !== seat) for (const c of cards) if (has[j][c] === -1) has[j][c] = 0;
    if (q.shower !== null && q.shower !== seat && q.seat !== seat) clauses.push({ o: q.shower, cards });
  }
  const size = s.players.map(p => p.hand.length);
  const kinds: Kind[] = ['who', 'tool', 'room'];
  const set = (o: number, c: number, v: 0 | 1) => { if (has[o][c] === -1) { has[o][c] = v; return true; } return false; };
  for (let changed = true, guard = 0; changed && guard < 50; guard++) {
    changed = false;
    for (let c = 0; c < C; c++) {
      const owners = has.map(r => r[c]);
      const yes = owners.indexOf(1);
      if (yes >= 0) { for (let o = 0; o <= n; o++) if (o !== yes) changed = set(o, c, 0) || changed; continue; }
      const open = owners.map((v, o) => (v === -1 ? o : -1)).filter(o => o >= 0);
      if (open.length === 1) changed = set(open[0], c, 1) || changed;
    }
    if (!deep) {
      // Without deep reasoning, a card is only ruled out of the tin once this seat has seen it.
      for (let c = 0; c < C; c++) if (has[E][c] === -1 && has.slice(0, n).some(r => r[c] === 1)) changed = set(E, c, 0) || changed;
    } else for (let o = 0; o < n; o++) {
      const row = has[o], ones = row.filter(v => v === 1).length, open = row.filter(v => v === -1).length;
      if (!open) continue;
      if (ones === size[o]) for (let c = 0; c < C; c++) changed = set(o, c, 0) || changed;
      else if (ones + open === size[o]) for (let c = 0; c < C; c++) changed = set(o, c, 1) || changed;
    }
    for (const k of kinds) {
      const ids = ofKind(k);
      if (ids.some(c => has[E][c] === 1)) { for (const c of ids) changed = set(E, c, 0) || changed; continue; }
      const open = ids.filter(c => has[E][c] === -1);
      if (open.length === 1) changed = set(E, open[0], 1) || changed;
    }
    if (deep) for (const cl of clauses) {
      if (cl.cards.some(c => has[cl.o][c] === 1)) continue;
      const open = cl.cards.filter(c => has[cl.o][c] === -1);
      if (open.length === 1) changed = set(cl.o, open[0], 1) || changed;
    }
  }
  return has[E];
}

/** Cards of a kind that could still be in the tin, as indexes within that kind (suspect 0-5, thing 0-5, room 0-8). */
export function candidates(env: Tri[], k: Kind): number[] {
  return ofKind(k).filter(c => env[c] !== 0).map(c => MCARDS[c].i);
}

export function botAction(s: GameState, level: BotLevel, seat: number, rnd: () => number = Math.random): Action | null {
  const ph = s.phase;
  if (ph.k === 'over') return null;
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  if (ph.k === 'show') {
    if (ph.by !== seat) return null;
    const asker = s.asks[s.asks.length - 1].seat;
    // Smarter bots show a card that asker has already seen from them, so they learn nothing new.
    const seen = level >= 2 ? ph.options.filter(c => s.asks.some(q => q.seat === asker && q.shower === seat && q.card === c)) : [];
    return { t: 'show', card: pick(seen.length ? seen : ph.options) };
  }
  if (s.cur !== seat) return null;
  const env = pieKnowledge(s, seat, level >= 2);
  const who = candidates(env, 'who'), tool = candidates(env, 'tool'), room = candidates(env, 'room');
  if (who.length === 1 && tool.length === 1 && room.length === 1) return { t: 'accuse', who: who[0], tool: tool[0], room: room[0] };
  if (level === 3 && !s.rules.wrongOut && ph.k === 'move' && who.length * tool.length * room.length <= 2)
    return { t: 'accuse', who: pick(who), tool: pick(tool), room: pick(room) };
  const p = s.players[seat];
  switch (ph.k) {
    case 'move': {
      if (s.rules.roll && ph.rolled === null) return { t: 'roll' };
      if (level >= 1 && room.includes(p.room) && (room.length === 1 || rnd() < 0.35)) return { t: 'stay' };
      const can = reachable(s, seat);
      if (!can.length) return { t: 'stay' };
      if (level === 0) return rnd() < 0.2 ? { t: 'stay' } : { t: 'go', room: pick(can) };
      const want = can.filter(r => room.includes(r));
      if (want.length) return { t: 'go', room: pick(want) };
      if (room.includes(p.room)) return { t: 'stay' };
      // Head towards the nearest room still worth asking about.
      const score = (r: number) => Math.min(...room.map(t => distance(r, t)));
      const best = can.slice().sort((a, b) => score(a) - score(b))[0];
      return score(best) < score(p.room) ? { t: 'go', room: best } : { t: 'stay' };
    }
    case 'ask': {
      const w = level === 0 && rnd() < 0.3 ? Math.floor(rnd() * 6) : pick(who);
      const t = level === 0 && rnd() < 0.3 ? Math.floor(rnd() * 6) : pick(tool);
      return { t: 'ask', who: w, tool: t };
    }
    case 'after': return { t: 'end' };
  }
  return null;
}

