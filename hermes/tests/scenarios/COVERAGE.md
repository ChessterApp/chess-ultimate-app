# What the scenarios cover

The tester's reports of 16–28.11 are catalogued outside this repository (`ChessApp/docs/tester-reports/scenarios.json`,
142 items). 44 of them are about what happens between the things a student does; the server decides 28 of
those. This is where each of the 28 is held — exactly, so that «covered» is never said of more than it is true of.

- **scenario** — played here by `tests/support/screen.py` against the real server: 23
- **partly** — the facts the server gives are played here, the model's wording is not: 1
- **unit** — held by a unit test of its module; not played here (it needs the engine's scan or the database): 4
- **open** — not done: 0

| id | report | what the tester saw | held by | where |
|---|---|---|---|---|
| R1-4 | 2026-11-16 | Подсказка в задаче сразу показывает ответ | scenario | tests/scenarios/test_puzzle_secret.py — the hint does not name the move |
| R1-6 | 2026-11-16 | Под доской в задаче не записываются ходы; нет номера задачи; одинаковые задачи | scenario | tests/scenarios/test_warmup.py — five puzzles each with its place |
| R2-2 | 2026-11-17 | После сдачи «Разобрать» открывает не ту партию | scenario | tests/scenarios/test_game_review.py — «Разобрать» after resigning is about the game just played |
| R2-5 | 2026-11-17 | Партия с тренером сбрасывается после перезапуска | scenario | tests/scenarios/test_game_review.py — the game survives the page opened again |
| R2-6 | 2026-11-17 | «Начать партию» срабатывает не с первого раза | scenario | tests/scenarios/test_game_review.py — the game starts at the first press (the server's half; the retry is the clients' — frontend tester-1128.test.ts, mobile test-tester-1128.ts) |
| R2-7 | 2026-11-17 | Разминка из 5 задач не заканчивается | scenario | tests/scenarios/test_warmup.py — five puzzles, then the ending and no sixth |
| R2-8 | 2026-11-17 | Разбор партии с тренером противоречит сам себе | unit | tests/unit/test_review_moments.py — the moments the card shows are the ones the turn is given; needs the engine's scan, not played here |
| R2-11 | 2026-11-17 | Названия сессий | scenario | tests/scenarios/test_sessions.py — the name stays the first question (kept as on the site) |
| R3-2 | 2026-11-18 | Разминка из 5 задач всё ещё не заканчивается | scenario | tests/scenarios/test_warmup.py — five puzzles, then the ending and no sixth |
| R3-4 | 2026-11-18 | Странный итог после сдачи | partly | tests/scenarios/test_game_review.py checks the facts the review is given («resigned after 3 moves», no decisive mistake); the model's own wording is held by the answer checks, not played here |
| R3-5 | 2026-11-18 | Чужую партию тренер называет моей | unit | tests/unit/test_student_side_*.py — whose game it is; needs a master game from the database, not played here |
| R4-5 | 2026-11-19 | «Разбор последней партии» предлагает не последнюю партию | unit | tests/unit/test_coach_games_1119.py, tests/unit/test_daily_plan.py — the plan's card reads the games from the database, which the stand has not |
| R5-4 | 2026-11-20 | После реванша тренер забыл партию, которую только что разобрал | scenario | tests/scenarios/test_game_review.py — after a rematch the game before it is still the coach's to answer about |
| R5-9 | 2026-11-20 | Странные названия сессий (партия с тренером) | scenario | tests/scenarios/test_sessions.py — a session with a game is named by the game, never by a comment |
| R5-11 | 2026-11-20 | Партия или задача пропадает без вопроса | scenario | tests/scenarios/test_warmup.py — a game pasted in the middle is said once and «дальше» comes back |
| R5-12 | 2026-11-20 | Тренер открывает урок из закрытого курса | scenario | tests/scenarios/test_lessons_and_rules.py — a lesson still closed is not put on the board |
| R8-4 | 2026-11-25 | После реванша тренер опять просит запись партии, которую сам разбирал | scenario | tests/scenarios/test_game_review.py — after a rematch the game before it is still the coach's to answer about |
| R8-5 | 2026-11-25 | «Разбор последней партии» снова показывает старую партию | unit | tests/unit/test_coach_games_1119.py — as R4-5 |
| R8-6 | 2026-11-25 | В названии сессии английский служебный текст | scenario | tests/scenarios/test_sessions.py — named by the student's question, not by the page's note |
| R8-7 | 2026-11-25 | Тренер путается, какой урок следующий | scenario | tests/scenarios/test_lessons_and_rules.py — the next lesson is the one the programme is at |
| R8-8 | 2026-11-25 | Тренер не показал взятие на проходе на доске | scenario | tests/scenarios/test_warmup.py — an example put over the puzzle ends that answer with the break |
| R9-4 | 2026-11-26 | Из разминки нельзя вернуться к той же задаче | scenario | tests/scenarios/test_warmup.py — «дальше» comes back to the puzzle left (a pasted game, an example, a game, the panel closed) |
| R9-7 | 2026-11-26 | На вопрос про превращение пешки на доске позиция без пешек | scenario | tests/scenarios/test_lessons_and_rules.py — promotion is shown on a board with a pawn to promote |
| R10-2 | 2026-11-28 | «Разминка приостановлена…» прилипает к разбору партии | scenario | tests/scenarios/test_warmup.py — a game started in the middle: the break is the game's, not the review's |
| R10-4 | 2026-11-28 | Сессия, начатая с FEN, называется строкой FEN | scenario | tests/scenarios/test_sessions.py — a position named in words; a link not named by its address |
| R11-2 | 2026-11-28 | «Дальше» в разминке пропускает нерешённую задачу | scenario | tests/scenarios/test_warmup.py — the panel closed, a question asked, and «дальше» is the same puzzle |
| R11-3 | 2026-11-28 | Задача из урока выдаётся второй раз | scenario | tests/scenarios/test_lesson_tasks.py — a lesson opened with its first task goes on with its second |
| R11-4 | 2026-11-28 | Задание урока, решённое у тренера, не засчитывается в уроке | scenario | tests/scenarios/test_lesson_credit.py — a lesson's task solved at the coach is solved in the lesson (src/lesson_credit.py, 30.11); held on production 30.11: «The Rook» 2/12 → 3/12 |

Not in this table: the flow items the screen alone decides (16 — the clients' own tests: `frontend/src/lib/coach/__tests__`,
`frontend/src/components/coach/__tests__`, `mobile/scripts/test-*.ts`), and `tests/scenarios/test_puzzle_secret.py`,
which holds the theme «подсказка и решение» of five reports (R1-4, R5-10, R7-7, R8-C1, R9-5) from the server's side.

Found by the live check of production, not by a report (30.11, after Hermes 30.11 was installed): a hint that kept the
notation back and named the square («the knight, and the square is e7»), or was left a stub after its sentence was cut
(«Which square lets it do both?»). Held by `tests/scenarios/test_puzzle_secret.py` (the square alone, the square the
student asks about, the comma a cut arrow leaves) and `tests/unit/test_hint_words_1130.py` (the production puzzle).

A new report: add its items to the catalogue, a run for each one the server decides here, and its row above.
