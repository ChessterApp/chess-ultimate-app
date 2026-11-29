-- Migration 020: coach_sessions.coach_state
-- What the student is doing in a session, as the coach's server keeps it: the record of the tasks that went on its
-- boards (src/tasks.py — up, solved, shown, left), the tasks lined up («дай три задачи», a lesson's set) and a warm-up
-- in progress (src/warmup.py). It lived in the process only, so a restart of the server — every update — ended a
-- warm-up in the middle and forgot which tasks the session had already shown.
-- Optional and idempotent: without the column the server keeps this in memory as before (src/session_persistence
-- stops writing it after the first «column does not exist»).

ALTER TABLE coach_sessions ADD COLUMN IF NOT EXISTS coach_state JSONB;
