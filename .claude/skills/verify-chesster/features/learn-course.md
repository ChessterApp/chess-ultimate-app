# learn-course

Structured courses → lessons (theory text, exercises, puzzle sequences, AI tutor panel).

- Source: `frontend/src/app/learn/LearnClient.tsx`, `src/components/gamification/LessonPath.tsx`,
  `src/app/learn/[courseSlug]/page.tsx`, `src/app/learn/[courseSlug]/[lessonSlug]/page.tsx`,
  `PuzzleSequence.tsx`.

## Sub-features
Course path with locked/unlocked nodes, course page lesson list, lesson types
(Theory / Exercise / Puzzle), completion gate + "Complete Lesson +N XP", AI Tutor chat, hints.

## How to get to it (user POV)
Sidebar "Learn" (ru "Обучение") → `/learn`, click the first course node, then its first lesson's
"Start" / "Review" link.

## Preconditions
Signed in as **e2e-bot** (`learn-course.bot.spec.ts`). Signed out, `/learn` shows a
"sign in to learn" card instead of the path.

## Driving it with Playwright
1. `openPage('/learn')`. First unlocked course: `a[href^="/learn/"]` (locked nodes have `href="#"`).
2. On `/learn/<slug>` (h1 = course title), the first lesson link is `a[href^="/learn/<slug>/"]`.
3. On the lesson page, wait for the h1 lesson title and `div.prose` (markdown) or `cg-board`
   (exercise / puzzle sequence).

## End state that proves it works
The lesson page shows its h1 title plus content (`div.prose` or a board). `notes.hasBoard`
records which. Screenshots: `course`, `lesson`.

## Side effects / read-only rule
**Opening a lesson writes.** It POSTs `{status:'in_progress'}` to
`${API}/api/learn/<course>/<lesson>/progress`, unless the lesson is already completed. The
fixture's write guard aborts it: expect `POST /api/learn/<course>/<lesson>/progress` under
`blockedWrites` (and a matching failed-fetch console error). These also write, so the journey
must not:
- make a correct move in an exercise (`saveCompletion`, which POSTs `completed`);
- complete or reset a puzzle in a sequence (`/puzzles/<i>/complete`, `/puzzles/reset`);
- click "Complete Lesson";
- send a tutor message (`POST /api/tutor/<course>/<lesson>/chat`).

## Gotchas
- If e2e-bot's progress ever gets a lesson written (e.g. a run without the guard), the "first
  unlocked course" may change; the journey follows whatever is first.
- The aborted progress POST may log a console error on the lesson page. That is expected noise.
