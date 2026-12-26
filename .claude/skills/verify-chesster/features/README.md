# Feature map

One file per user-facing feature, one journey per file (`../journeys/<feature>.<guest|bot>.spec.ts`).
Each file covers: route(s), how to reach it, preconditions, the drive, the **end state** that
proves it works, side effects and the read-only rule, and known noise.

| Feature | Route | Signed in | Journey |
|---|---|---|---|
| [puzzle-rush](puzzle-rush.md) | `/puzzle` (also `/games/puzzlerush`) | no | `puzzle-rush.guest.spec.ts` |
| [puzzle-rush-resume](puzzle-rush-resume.md) | `/games/puzzlerush` | no | `puzzle-rush-resume.guest.spec.ts` |
| [play-vs-bot](play-vs-bot.md) | `/play` | e2e-bot | `play-vs-bot.bot.spec.ts` |
| [tug-of-war](tug-of-war.md) | `/games/tug-of-war` | no | `tug-of-war.guest.spec.ts` |
| [learn-course](learn-course.md) | `/learn` → `/learn/<course>` → `/learn/<course>/<lesson>` | e2e-bot | `learn-course.bot.spec.ts` |
| [coach](coach.md) | `/coach` | e2e-bot | `coach.bot.spec.ts` |

Not mapped yet (candidates, by route): `/editor` (smoke covers the e2-e4 drag), `/database`,
`/dashboard`, `/settings`, `/profile`, Chess Empire (`chess-empire.chesster.io`) flows.
