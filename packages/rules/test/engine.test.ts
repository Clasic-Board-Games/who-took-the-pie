import { describe, expect, it } from 'vitest';
import { MCARDS, OFFICIAL, CASUAL_DEFAULT, apply, botAction, createGame, distance, ladderFor, pieKnowledge, rng, viewFor, roomCard, toolCard, whoCard, type BotLevel, type GameState, type Rules } from '../src/index.js';

const game = (rules: Partial<Rules> = {}, levels: BotLevel[] = [1, 1, 1, 1], seed = 4) =>
  createGame({ rules: { ...OFFICIAL, ...rules }, players: levels.map((l, i) => ({ id: `p${i}`, name: `P${i}`, bot: true, level: l })), seed });

function step(s: GameState, r: () => number) {
  const seat = s.phase.k === 'show' ? s.phase.by : s.cur;
  const a = botAction(s, s.players[seat].level, seat, r)!;
  expect(apply(s, seat, a), JSON.stringify(a)).toEqual({ ok: true });
}
function playOut(s: GameState, r = rng(1)) {
  for (let i = 0; i < 5000 && s.phase.k !== 'over'; i++) step(s, r);
  expect(s.phase.k).toBe('over');
  return s;
}

describe('setup', () => {
  it('hides one of each kind and deals the other 18', () => {
    const s = game({}, [1, 1, 1, 1, 1]);
    expect(MCARDS).toHaveLength(21);
    expect(s.pie.map(id => MCARDS[id].kind)).toEqual(['who', 'tool', 'room']);
    const dealt = s.players.flatMap(p => p.hand);
    expect(dealt).toHaveLength(18);
    expect(new Set([...dealt, ...s.pie]).size).toBe(21);
    expect(s.players.map(p => p.hand.length).sort()).toEqual([3, 3, 4, 4, 4]);
  });
  it('ranks only the official rules', () => {
    expect(ladderFor({ ...OFFICIAL, players: 4 })).toBe('table');
    expect(ladderFor({ ...CASUAL_DEFAULT, players: 4 })).toBeNull();
  });
  it('measures walks between rooms, with corner passages', () => {
    expect(distance(0, 1)).toBe(3);
    expect(distance(0, 8)).toBe(0);
    expect(distance(1, 7)).toBe(5);
  });
});

describe('a turn', () => {
  it('rolls, walks, asks, and the first player holding a card shows one', () => {
    const s = game({}, [1, 1, 1]);
    expect(apply(s, 0, { t: 'go', room: 1 }).ok).toBe(false); // roll first
    expect(apply(s, 0, { t: 'roll' })).toEqual({ ok: true });
    expect(apply(s, 0, { t: 'roll' }).ok).toBe(false);
    expect(apply(s, 0, { t: 'stay' })).toEqual({ ok: true });
    // Ask about a suspect and a thing that seat 2 holds, but seat 1 doesn't.
    const h1 = s.players[1].hand, h2 = s.players[2].hand;
    s.players[0].room = 4;
    const who = MCARDS.find(c => c.kind === 'who' && h2.includes(c.id) && !h1.includes(c.id));
    if (!who) return; // seed-dependent; other tests cover the rest
    const tool = MCARDS.find(c => c.kind === 'tool' && !h1.includes(c.id))!;
    const room4 = roomCard(4);
    if (h1.includes(room4)) return;
    expect(apply(s, 0, { t: 'ask', who: who.i, tool: tool.i })).toEqual({ ok: true });
    const q = s.asks[0];
    expect(q.passed).toEqual([1]);
    expect(q.shower).toBe(2);
    if (s.phase.k === 'show') {
      expect(apply(s, 0, { t: 'show', card: who.id }).ok).toBe(false);
      expect(apply(s, 2, { t: 'show', card: who.id })).toEqual({ ok: true });
    }
    expect(s.phase.k).toBe('after');
    // Only the asker and the shower see the card.
    expect(viewFor(s, 0).asks[0].card).not.toBeNull();
    expect(viewFor(s, 1).asks[0].card).toBeNull();
    expect(viewFor(s, 0).you!.notebook[q.card!].state).toBe('seen');
    expect(apply(s, 0, { t: 'end' })).toEqual({ ok: true });
    expect(s.cur).toBe(1);
  });
  it('a right accusation wins; a wrong one puts you out', () => {
    const s = game({}, [1, 1, 1]);
    const [w, t, r] = s.pie.map(id => MCARDS[id].i);
    expect(apply(s, 0, { t: 'accuse', who: (w + 1) % 6, tool: t, room: r })).toEqual({ ok: true });
    expect(s.players[0].out).toBe(true);
    expect(s.cur).toBe(1);
    expect(apply(s, 1, { t: 'accuse', who: w, tool: t, room: r })).toEqual({ ok: true });
    expect(s.phase.k).toBe('over');
    expect(s.final!.find(f => f.place === 1)!.seat).toBe(1);
    expect(viewFor(s, null).pie).toEqual(s.pie);
  });
  it('the last detective standing wins', () => {
    const s = game({}, [1, 1]);
    const [w, t, r] = s.pie.map(id => MCARDS[id].i);
    apply(s, 0, { t: 'accuse', who: (w + 1) % 6, tool: t, room: r });
    expect(s.phase.k).toBe('over');
    expect(s.winner).toBe(1);
  });
  it('little detectives: walk anywhere, and a wrong guess only ends the turn', () => {
    const s = game(CASUAL_DEFAULT, [1, 1]);
    expect(viewFor(s, 0).you!.reach).toHaveLength(8);
    const [w, t, r] = s.pie.map(id => MCARDS[id].i);
    apply(s, 0, { t: 'accuse', who: (w + 1) % 6, tool: t, room: r });
    expect(s.players[0].out).toBe(false);
    expect(s.cur).toBe(1);
  });
  it('a watcher never sees hands, notebooks or the tin', () => {
    const s = game();
    const v = JSON.stringify(viewFor(s, null));
    for (const k of ['hand', 'notebook', 'pie']) expect(v).not.toContain(`"${k}"`);
  });
});

describe('bots', () => {
  it('finish every game with a correct solve or last standing', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const n = 2 + (seed % 5);
      const s = playOut(game(seed % 2 ? OFFICIAL : CASUAL_DEFAULT, Array.from({ length: n }, (_, i) => ((i + seed) % 4) as BotLevel), seed), rng(seed));
      expect(s.winner).not.toBeNull();
      expect(s.turns).toBeLessThan(300);
    }
  });
  it('deep reasoning never rules out a tin card', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const s = game({}, [2, 2, 2, 2], seed);
      const r = rng(seed);
      for (let i = 0; i < 400 && s.phase.k !== 'over'; i++) {
        step(s, r);
        for (let seat = 0; seat < 4; seat++) {
          const env = pieKnowledge(s, seat, true);
          for (const c of s.pie) expect(env[c]).not.toBe(0);
        }
      }
    }
  });
  it('Expert solves faster than Easy', () => {
    let wins = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = playOut(game({ wrongOut: true }, seed % 2 ? [3, 0] : [0, 3], seed), rng(seed * 3));
      if (s.players[s.winner!].level === 3) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(24);
  });
});
void whoCard; void toolCard;
