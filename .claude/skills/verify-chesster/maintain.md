# Maintaining verify-chesster

A feature map nobody updates becomes a liability: a journey that drives a route that moved
"fails" for the wrong reason, or quietly passes on an old path. Do an upkeep pass when a
feature ships or changes, when a journey fails because of a selector/route (not an app bug), and
periodically (e.g. weekly).

**Scope:** edit only this skill's directory (`SKILL.md`, `features/`, `journeys/`, `scripts/`).
Never fix product code in an upkeep pass. A gap between the map and the app is either
**doc drift** (fix the map or journey) or a **product regression** (report it with the evidence
path; don't paper over it by weakening the journey).

## The pass

1. **Index hygiene.** `features/README.md` must list exactly the `features/*.md` files, and each
   needs a matching `journeys/<feature>.<guest|bot>.spec.ts` (and the table in `SKILL.md` §6).
2. **Diff the sources since the last pass.** Each feature file lists its source paths. Check them:
   ```bash
   git log --oneline <last-pass-sha>..HEAD -- \
     frontend/src/app/puzzle frontend/src/app/games frontend/src/components/puzzle-rush frontend/src/lib/puzzle-rush \
     frontend/src/app/play frontend/src/components/play frontend/src/hooks/useLeaveGameGuard.ts \
     frontend/src/components/tug-of-war frontend/src/lib/tug-of-war \
     frontend/src/app/learn frontend/src/components/gamification/LessonPath.tsx \
     frontend/src/app/coach frontend/src/components/coach frontend/src/components/UpgradePrompt.tsx \
     frontend/src/components/chess/ChessgroundBoard.tsx frontend/src/middleware.ts \
     frontend/messages/en.json frontend/e2e/smoke
   ```
   Things to look for:
   - renamed `data-testid`s and i18n keys (journeys match labels via `inAnyLocale(m => …)`, so a
     moved key is a TypeScript error: run the journeys' tsc);
   - routes added to or removed from `isPublicRoute`;
   - new writes (`fetch(` with `POST`/`PATCH`/`PUT`/`DELETE`, `.rpc(`, PowerSync `execute`);
   - pack response shapes (`moves` / `fen` semantics).
3. **New features.** `git log --oneline --since='2 weeks ago' -- frontend/src/app` plus new
   top-level routes. Add a feature file + journey for anything user-facing that ships. Cite the
   source path that makes it real.
4. **Live pass (required).** Run the doctor, then every journey, against `https://chesster.io`
   (and localhost if the doctor shows it serves a newer sha). Re-run the doctor after any
   failed journey. Every run must leave `result.json` + screenshots.
   ```bash
   cd /root/chess-app/frontend && npx tsc -p ../.claude/skills/verify-chesster/journeys
   for f in puzzle-rush play-vs-bot tug-of-war learn-course coach; do
     ../.claude/skills/verify-chesster/scripts/run.sh $f https://chesster.io; done
   ```
   Run it detached in tmux (200 s proxy watchdog).
5. **Triage** each failure using its `result.json` `steps`/`error` and `trace.zip`:
   - **doc drift / harness gap**: fix the feature file or journey, re-drive it live before
     committing;
   - **product bug**: report it with the evidence path, and leave the journey failing;
   - **precondition** (e.g. e2e-bot lost its subscription for `coach`): say which one and the
     route tried.
6. **Ship or stop.** One `chore(verify): …` commit of the skill changes, or report "clean"
   (nothing changed, all journeys pass) / "blocked" (exactly what blocked it). Note the HEAD sha
   of the pass in the commit message so the next pass knows where to diff from.
