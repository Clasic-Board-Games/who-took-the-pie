/**
 * Shared pieces every game in this repo template uses: bot levels, seats, the final standings and small helpers.
 * The game itself lives in modes.ts (table rules), engine.ts (state and moves), bots.ts and view.ts.
 */
export type BotLevel = 0 | 1 | 2 | 3;
export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const;

export interface PlayerInfo { id: string; name: string; bot: boolean; level: BotLevel }
export interface LogLine { at: number; seat: number; text: string }
/** One seat's final standing. place 1 = winner; equal totals share a place. */
export interface FinalSeat { seat: number; place: number; total: number }
export type Result = { ok: true } | { ok: false; error: string };
export const OK: Result = { ok: true };
export const fail = (error: string): Result => ({ ok: false, error });

/** Small seeded random numbers, so a game can be replayed from its seed. */
export function rng(seed: number) {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle<T>(a: T[], r: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const pick = <T>(a: readonly T[], r: () => number): T => a[Math.floor(r() * a.length)];
export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Places from totals: highest total first (or lowest first with low=true). Equal totals share a place. */
export function placesBy(totals: number[], low = false, tie?: (a: number, b: number) => number): FinalSeat[] {
  const order = totals.map((t, seat) => ({ seat, total: t })).sort((a, b) => (low ? a.total - b.total : b.total - a.total) || (tie ? tie(a.seat, b.seat) : 0));
  const out: FinalSeat[] = [];
  order.forEach((o, i) => {
    const prev = out[i - 1];
    const same = prev && prev.total === o.total && (!tie || tie(order[i - 1].seat, o.seat) === 0);
    out.push({ seat: o.seat, total: o.total, place: same ? prev.place : i + 1 });
  });
  return out;
}

export const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
export const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
export const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
export const cleanName = (v: unknown, d: string) => String(v ?? d).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || d;

/** A setup field: a checkbox (no opts) or a select. Values are numbers or booleans. */
export interface RuleField { k: string; label: string; opts?: [number | string, string][]; casualOnly?: boolean }
export interface RuleSet<R> { id: string; label: string; blurb: string; color: string; rules: R }
export interface LadderInfo { label: string; desc: string; blurb: string; color: string; min: number; max: number; quick: number }
