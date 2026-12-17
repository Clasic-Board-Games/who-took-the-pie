import type { FinalSeat, LogLine } from './kit.js';
import { MCARDS, ofKind } from './cards.js';
import { canAct, reachable, type GameState, type Phase } from './engine.js';
import type { LadderId, Rules } from './modes.js';

export interface SeatView { id: string; name: string; bot: boolean; level: number; score: number; room: number; out: boolean; cards: number }
/** What you know about a card: in your hand, shown to you by a seat, worked out to be in the tin, or not known. */
export interface NoteView { state: 'mine' | 'seen' | 'tin' | '?'; from: number | null }
export interface YourView {
  seat: number; canAct: boolean;
  hand: number[];
  /** By card id. */
  notebook: NoteView[];
  /** Rooms you can walk to now. */
  reach: number[];
  /** Cards you may show, when it's your turn to show one. */
  showOptions: number[];
}
export interface AskView { n: number; seat: number; who: number; tool: number; room: number; passed: number[]; shower: number | null; card: number | null }

export interface GameView {
  rules: Rules;
  ladder: LadderId | null;
  players: SeatView[];
  you: YourView | null;
  cur: number;
  phase: Phase;
  round: number;
  asks: AskView[];
  accusations: GameState['accusations'];
  /** The tin's three cards, only once the game is over. */
  pie?: number[];
  log: LogLine[];
  final: FinalSeat[] | null;
}

export function notebookFor(s: GameState, seat: number): NoteView[] {
  const me = s.players[seat];
  const notes: NoteView[] = MCARDS.map(c => ({ state: me.hand.includes(c.id) ? 'mine' : '?', from: null }));
  for (const q of s.asks) if (q.seat === seat && q.card !== null && notes[q.card].state === '?') notes[q.card] = { state: 'seen', from: q.shower };
  for (const k of ['who', 'tool', 'room'] as const) {
    const open = ofKind(k).filter(c => notes[c].state === '?');
    if (open.length === 1) notes[open[0]] = { state: 'tin', from: null };
  }
  return notes;
}

export function viewFor(s: GameState, seat: number | null): GameView {
  const over = s.phase.k === 'over';
  const phase: Phase = s.phase.k === 'show' && s.phase.by !== seat ? { k: 'show', by: s.phase.by, options: [] } : s.phase;
  const v: GameView = {
    rules: s.rules, ladder: s.ladder,
    players: s.players.map(p => ({ id: p.id, name: p.name, bot: p.bot, level: p.level, score: s.winner !== null && s.players[s.winner] === p ? 1 : 0, room: p.room, out: p.out, cards: p.hand.length })),
    you: seat === null ? null : {
      seat, canAct: canAct(s, seat), hand: s.players[seat].hand.slice(), notebook: notebookFor(s, seat),
      reach: reachable(s, seat), showOptions: s.phase.k === 'show' && s.phase.by === seat ? s.phase.options.slice() : [],
    },
    cur: s.cur, phase, round: s.round,
    asks: s.asks.slice(-40).map(q => ({ ...q, passed: q.passed.slice(), card: over || (seat !== null && (q.seat === seat || q.shower === seat)) ? q.card : null })),
    accusations: s.accusations.slice(), log: s.log.slice(-60), final: s.final,
  };
  if (over) v.pie = s.pie.slice();
  return v;
}
