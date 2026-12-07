# EXPERIMENTS.md

Every feature we ship is a bet. Each bet gets one number that says whether it is
working, a target, and a date when we decide to keep it, change it or remove it.
Without a kill date, features pile up and nobody checks them.

**Status: FIRST DRAFT (2026-12-07). Every metric, target and date below is a
proposal. Alex decides. Nothing gets removed without Alex's OK.**

**Rules**
- New features add a row here in the same commit that ships them: metric, where the number comes from, target, review date.
- If the number can't be measured yet, the first task is to add tracking. A feature with no metric is not done.
- On the review date: **keep** (met target), **fix** (close, one more try with a new date), or **kill** (remove the code and the menu entry, and note it under "Killed").
- Review dates are at most 8 weeks after launch. "Let's give it more time" counts as "fix" and needs a new date.
- Killed features stay listed with the reason. That list is how we learn what our users don't want.

Sources: PostHog (`frontend/src/lib/analytics/events.ts`), Supabase tables, Hermes cost/usage logs.

---

## Active bets

| # | Feature | Shipped | Metric (one number) | Source | Proposed target | Review / kill date |
|---|---------|---------|---------------------|--------|-----------------|--------------------|
| 1 | Hermes AI coach (text + voice) | 2026-09 | % of weekly active users who send ≥1 coach message per week | PostHog `coach_message_sent` / WAU | ≥15% | 2027-01-31 |
| 2 | Coach cost per paying user | 2026-09 | Hermes cost per paying user per month vs plan price | Hermes cost tracking (`35a55d6`) + subscriptions | cost < 30% of plan price | 2027-01-31 |
| 3 | Puzzle Rush | 2026-10-12 | % of users who start a rush who play another one within 7 days | PostHog `puzzle_rush_started` | ≥25% | 2027-01-15 |
| 4 | Tug of War (human vs bot, Arena) | 2026-10-19 | finished games per week, and % started → finished | PostHog `tug_of_war_started` / `_finished` | ≥70% finish; weekly count growing | 2027-01-15 |
| 5 | Game databases + sharing | 2026-10-09 | users with ≥1 database who open it again in a later week | Supabase `user_databases` (+ tracking gap, see below) | ≥20% | 2027-02-01 (after tracking lands) |
| 6 | Play vs named coach bots | 2026-12 | bot games finished per week per active user | PostHog `bot_game_finished` | growing 4 weeks in a row | 2027-01-31 |
| 7 | Game review ("Review with coach") | 2026-09 | % of review requests that reach a finished review | PostHog `game_review_requested` (+ gap) | ≥80% | 2027-01-31 (after tracking lands) |
| 8 | Online registration (Chess Empire) | 2026-09-07 | sign-ups per week that become paying students | Chess Empire DB | Alex to set | 2027-01-31 |
| 9 | Companion / gamification (zebra, quests, weekly goal) | 2026-08 | 4-week retention of users who set a weekly goal vs those who didn't | PostHog `weekly_goal_updated`, `quest_completed` | +5 points retention | 2027-01-31 |

## Tracking gaps (fix before the review date)

These events are defined in `events.ts` but nothing sends them, so their bets above can't be judged yet:
- `database_created`, `database_shared` (bet 5)
- `game_review_completed` (bet 7)
- `lesson_completed` (lessons/courses have no bet until this is sent; check whether the backend sends it first)

## Killed

_None yet._

## Kept

_None yet._
