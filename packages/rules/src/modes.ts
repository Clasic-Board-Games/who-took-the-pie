import { clamp, cleanName, type BotLevel, type LadderInfo, type RuleField, type RuleSet } from './kit.js';

export const GAME_TITLE = 'Who Took the Pie?';

/** Table rules. Official: roll to move, a wrong accusation puts you out. Only that can be ranked. */
export interface Rules {
  /** Roll a die to move (official), or walk to any room. */
  roll: boolean;
  /** A wrong accusation puts you out of the game (official). Off: it just ends your turn. */
  wrongOut: boolean;
}
export interface TableSettings extends Rules { name: string; players: number; ranked: boolean }

export const OFFICIAL: Rules = { roll: true, wrongOut: true };
export const CASUAL_DEFAULT: Rules = { roll: false, wrongOut: false };
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export type LadderId = 'table';
export const LADDERS: Record<LadderId, LadderInfo> = {
  table: { label: 'Table', desc: '2 to 6 players', blurb: 'Roll to move. A wrong accusation puts you out.', color: '#b45309', min: 2, max: 6, quick: 4 },
};
export const PRESETS: Record<LadderId, { label: string; desc: string; players: number; rules: Rules }> = {
  table: { label: 'Table', desc: '2 to 6 players', players: 4, rules: OFFICIAL },
};
export const RULE_SETS: RuleSet<Rules>[] = [
  { id: 'official', label: 'Official', blurb: 'Roll to move. A wrong accusation puts you out. Can be ranked.', color: '#b45309', rules: OFFICIAL },
  { id: 'kids', label: 'Little detectives', blurb: 'Walk to any room, and a wrong guess just ends your turn.', color: '#0e7490', rules: CASUAL_DEFAULT },
];
export const RULE_FIELDS: RuleField[] = [
  { k: 'roll', label: 'Roll a die to move (off: walk to any room)' },
  { k: 'wrongOut', label: 'A wrong accusation puts you out (off: it just ends your turn)' },
];
export const BOT_BLURB: Record<BotLevel, string> = {
  0: 'Easy: only remembers what it was shown',
  1: 'Normal: also visits rooms it still needs',
  2: 'Hard: works out who must hold what',
  3: 'Expert: works it all out and guesses boldly',
};

export function sanitizeRules(i: any): Rules { return { roll: i?.roll !== false, wrongOut: i?.wrongOut !== false }; }
export function sanitizeTable(input: any): TableSettings {
  return { ...sanitizeRules(input), name: cleanName(input?.name, 'My table'), players: clamp(input?.players, MIN_PLAYERS, MAX_PLAYERS, 4), ranked: input?.ranked !== false };
}
export const isOfficial = (r: Rules) => r.roll && r.wrongOut;
export function ladderFor(r: Rules & { players: number }): LadderId | null { return isOfficial(r) ? 'table' : null; }

export function rulesSummary(r: Rules): string[] {
  return [
    'Three cards are hidden in the pie tin: who took the pie, what they carried it in, and the room. The rest are dealt out.',
    r.roll ? 'On your turn, roll and walk to a room in reach. Corner rooms have secret passages to the opposite corner.' : 'On your turn, walk to any room.',
    'In a room, ask "Was it this person, with this thing, in this room?" Going round the table, the first player holding one of those cards shows you one in secret.',
    'Your notebook fills in by itself as you see cards.',
    `When you're sure, accuse: name all three. Right, and you win. ${r.wrongOut ? 'Wrong, and you are out (you still show cards).' : 'Wrong, and your turn ends.'}`,
  ];
}
