# Who Took the Pie?

A kid-friendly deduction game for 2 to 6 players. It has an original name, story and art. Three cards are hidden
in the pie tin: who took the pie, what they carried it in, and which room they ate it in. Everyone else's cards are
dealt out. Move from room to room, ask "Was it ... with the ... in this room?", and the next player who holds one of
those cards shows you one in secret. Your notebook fills in by itself. Name all three to win.

* **Ranked**: official rules (roll to move, a wrong accusation puts you out). One ladder: Table.
* **Casual**: walk to any room without rolling, and a wrong accusation just ends your turn (good for little kids).

* Bots at four levels (Easy, Normal, Hard, Expert), lobby, quick match, create table, spectators, chat and LiveKit
  voice. Plays on phones and computers (side panel with players, chat and log on wide screens). Works with the
  launcher's couch mode: a paired TV watches from a spectator seat (`#tv=1`), friends can watch (`#watch=`), and a
  dropped player's seat is saved for 5 minutes before a bot covers it.

## Layout

| Package | What |
| --- | --- |
| `packages/rules` | Pure TypeScript rules engine, bots and per-seat views (tests in `test/`). |
| `packages/server` | Colyseus server: lobby, tables, bots, signed results to the launcher, voice tokens. Also serves the built client. |
| `packages/client` | Vite + plain TypeScript client: lobby, create table, board, rankings, profile. |
| `packages/launcher-mock` | A small dev launcher (sign-in, settings, OpenSkill ratings) for local play. |

The launcher contract is in [`docs/launcher-sync.md`](docs/launcher-sync.md). In production the game runs as its own
container behind the launcher at `/play/who-took-the-pie/` (see the launcher repo's `games/who-took-the-pie/`).

## Develop

```bash
npm install
npm run dev      # dev launcher :4000, game server :2567, client :5173 (dev name sign-in)
npm test         # rules + server tests
npm run build
```

Docker: `docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/who-took-the-pie/ .`
