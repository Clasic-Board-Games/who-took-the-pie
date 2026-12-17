/** The mystery cards: 6 suspects, 6 things to carry a pie in, 9 rooms. 21 in all. */
export const SUSPECTS = ['Grandpa Gus', 'Aunt Petunia', 'Cousin Wally', 'Baby Bea', 'Chef Remy', 'Biscuit the Dog'];
export const TOOLS = ['Picnic Basket', 'Big Spoon', 'Roller Skates', 'Lunch Box', 'Wagon', 'Umbrella'];
/** Rooms on a 3 x 3 house plan, read left to right, top to bottom. */
export const ROOMS = ['Attic', 'Bedroom', 'Bathroom', 'Porch', 'Living Room', 'Kitchen', 'Garage', 'Garden', 'Pantry'];
export type Kind = 'who' | 'tool' | 'room';
export interface MysteryCard { id: number; kind: Kind; i: number; name: string }

export const MCARDS: MysteryCard[] = [
  ...SUSPECTS.map((name, i) => ({ id: i, kind: 'who' as const, i, name })),
  ...TOOLS.map((name, i) => ({ id: 6 + i, kind: 'tool' as const, i, name })),
  ...ROOMS.map((name, i) => ({ id: 12 + i, kind: 'room' as const, i, name })),
];
export const whoCard = (i: number) => i;
export const toolCard = (i: number) => 6 + i;
export const roomCard = (i: number) => 12 + i;
export const mcard = (id: number) => MCARDS[id];
export const ofKind = (k: Kind) => MCARDS.filter(c => c.kind === k).map(c => c.id);

/** Secret passages: corner rooms connect diagonally across the house. */
export const PASSAGES: [number, number][] = [[0, 8], [2, 6]];
/** Squares from one room door to another: two per room step on the plan, plus one. 0 by secret passage. */
export function distance(a: number, b: number): number {
  if (a === b) return 0;
  if (PASSAGES.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return 0;
  const d = Math.abs(a % 3 - b % 3) + Math.abs(Math.floor(a / 3) - Math.floor(b / 3));
  return 2 * d + 1;
}
export const START_ROOM = 4;
