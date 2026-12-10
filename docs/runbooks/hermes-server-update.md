# Обновление Hermes (ИИ-тренер Chesster) на сервере — версия 09.12 (тренер не говорит об открытой линии, которой нет на доске; сессия называется по последней партии с тренером, а не по просьбе сыграть; первый «Разбери» новой партии приходит с карточкой моментов: партию досчитывает сервер, а не вызов модели; о партии, про которую неизвестно, играл ли в ней ученик, тренер не говорит «ты», «твой», «соперник»; сдача в выигранной позиции не называется «рано»; «Реванш» партии с позиции начинается с той же позиции; потерянные процессы движка сервис возвращает сам; голос по умолчанию — связка, а не Gemini Live; позицию, написанную в сообщении, ставит на доску сервер, и партия начинается с неё; выигрывающий ход, названный ничьей, не показывается; репетитор урока не выдаёт ответ задачи, пока ученик не ошибся дважды) — включает всё из версий 06.10 … 08.12

> Эта инструкция лежит в репозитории: `docs/runbooks/hermes-server-update.md`. Актуальная версия — всегда в `main`; после шага 1 она есть и в клоне `/root/hermes-update/chess-ultimate-app/`.

> **Александр:** отправьте этот файл целиком тому Claude, у которого есть доступ к серверу Hermes
> (тому же, что обновлял его в прошлый раз). Больше ничего писать не нужно. Это повторное
> обновление: всё, что уже сделано в прошлый раз (миграции, база задач, переменные), Claude
> проверит и пропустит, так что займёт 10–15 минут. В конце Claude пришлёт отчёт.
>
> **07.12 — сначала сайт, его выкатывает шаг 0а.** Hermes 07.12 работает только с сайтом не старее коммита
> `0a853b29` (иначе партия с позиции после первого хода не показывается). С 06.12 пуш в `main` прод не меняет — сайт на
> chesster.io выводит ваш `deploy.sh` (проверочный набор на staging, потом перевод на прод). Шаг 0а запускает тот же
> скрипт тем же способом; он выпустит и коммиты команды, которые уже в `main`, но ещё не на проде (после `ee75e8a2`).
> Если их сейчас выпускать нельзя — не отправляйте этот файл, скажите Асану.
>
> **09.12 ставится поверх 08.12** (или сразу поверх более ранней — тогда выполняются и проверки 104–111, и шаг 0а): только код Hermes, без переменных, пакетов и миграций; `.env` не трогается. Сайт для неё выкатывать не нужно — правка сайта (название сессии в шапке телефона) в `main` и попадёт на chesster.io с ближайшим выпуском сайта.
>
> **В `main` вместе с 09.12 лежат и правки самой команды от 09.12** (школьный тариф Chess Empire: `hermes/src/text_quota.py`,
> `hermes/src/voice_quota.py`, правка `hermes/src/server.py`; миграции 060 и 061 — команды). Эта инструкция их не
> описывает и не проверяет: если они уже стоят на сервере — обновление их не трогает, если нет — придут с шагом 2;
> их миграции и переменные — по инструкции команды, не по этой.
>
> **08.12 ставится поверх 07.12-2** (или сразу поверх более ранней — тогда выполняются и проверки 104–110, и шаг 0а): только код Hermes, без пакетов и миграций; `.env` не трогается, новая переменная необязательна. Сайт для неё выкатывать не нужно — если `/api/version` уже не старее `0a853b29`, шаг 0а пропускается.
>
> **07.12-2 ставится поверх 07.12** (или сразу поверх более ранней — тогда выполняются и проверки 104–109, и шаг 0а): только код Hermes, без переменных, пакетов и миграций; `.env` не трогается. Сайт для неё выкатывать не нужно — если `/api/version` уже не старее `0a853b29`, шаг 0а пропускается.
>
> **07.12 ставится поверх 04.12** (или сразу поверх более ранней — тогда выполняются и проверки 104–108): только код Hermes, без переменных, пакетов и миграций; `.env` не трогается.
>
> **04.12 ставится поверх 03.12** (или сразу поверх более ранней — тогда выполняются и проверки 104–107): только код Hermes, без пакетов и миграций; новая переменная необязательна.
>
> **03.12 ставится поверх 02.12** (или сразу поверх более ранней — тогда выполняются и проверки 104–106): только код Hermes, без переменных, пакетов и миграций.
>
> **02.12 ставится поверх 01.12-2** (или сразу поверх более ранней — тогда выполняются и проверки 104–105): только код Hermes, без переменных, пакетов и миграций.
>
> **01.12-2 ставится поверх 01.12** (или сразу поверх 30.11-2 — тогда выполняются и проверки 104): только код Hermes, без переменных, пакетов и миграций.
>
> **Это обновление поверх версии 30.11-2**, которая уже стоит: только код Hermes (`hermes/src/` и тесты), без новых
> переменных, ключей, пакетов и миграций; `.env` не трогается, в базу ничего нового не пишется. Подшаг 5в (прямой путь
> голоса) — как в 23.11: только с согласия человека и когда готова DNS-запись `coach-api.chesster.io`; без него всё
> работает как раньше. **5в сейчас — главное, что осталось для скорости голоса** (по замеру прода 23.11 он снимает
> около секунды с каждого голосового ответа): если человек согласен и запись DNS есть — выполни его.
>
> **Просьб сверх обновления в этот раз нет.** Вывод команды про движок получен 09.12, спасибо: сервис процессы
> Stockfish не терял (перезапусков 0), а прогон ботов, деливший с ним процессор, закончился — «Привет» отвечает
> за 0,9 с вместо 2,3 с.

---

## Для Claude: задача

Обнови сервис Hermes на боевом сервере до текущего `main` репозитория
`https://github.com/ChessterApp/chess-ultimate-app` (папка `hermes/`), примени миграции, собери
базу задач, перезапусти и проверь. В конце напиши отчёт по шаблону из последнего раздела.

### Что такое Hermes

- Python-сервис ИИ-тренера (FastAPI, порт `8642`). Процесс pm2 `hermes-chess`, каталог
  `/root/hermes-chess`, запуск `.venv/bin/python -m src.server`,
  `HERMES_HOME=/root/hermes-chess/profiles/chess-coach` (см. `hermes/ecosystem.config.js` в репозитории).
- Каталог на сервере — это **содержимое папки `hermes/`** репозитория: в корне `src/`, `profiles/`,
  `scripts/`, `migrations/`, `content/`, плюс серверные `.env` и `.venv`. `.env` читается из
  `/root/hermes-chess/.env`.
- Сайт на Vercel (chesster.io) проксирует запросы страницы `/coach` в Hermes. Сайт обновляется сам
  при каждом пуше в `main` и уже новый; Hermes на сервере обновляется только этой процедурой. Пока он
  старый, новые части сайта (например, заблаговременный анализ позиции) получают от него 404 и
  работают без него.

### Что изменится после обновления

Новое в версии 09.12 (отчёт тестировщика 09.12; код — `hermes/src/open_line_claims.py`, `hermes/src/answer_check.py`,
`hermes/src/session_label.py`, `hermes/src/config.py` и тесты; на сайте — `frontend/src/app/coach/page.tsx`. Миграций,
пакетов и переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 08.12 — шаги
0, 1, 2, 3, 4, 8 и проверки 1, 3, 112; если раньше — все шаги и проверки 104–112):
- **Тренер не говорит об открытой линии, которой нет на доске** (`src/open_line_claims.py`; проверка ответа
  `open_line_absent` в `src/answer_check.py`). В разборе партии с тренером: «после 5...Лxb8 ты разменял слона на коня
  и позволил чёрной ладье занять открытую линию» — на линии b стояли пешки b2 и b7, пешки стояли и на всех остальных
  линиях. На стенде о той же партии это сказано в 6 разборах из 10, каждый раз другими словами: «подарил ладье
  чёрных открытую линию «b»», «полуоткрытую линию «b» для ладьи», «открытую линию для ладьи». Прежняя проверка
  линий судила только линию, названную буквой, и только когда ученик сам спросил про линии или в предложении есть
  «сейчас»; разбор говорит то же после хода партии или вовсе без хода. А когда прилагательное остановили, модель
  сказала то же глаголом — «открыл сопернику линию «b» для ладьи» (3 разбора из 12). Теперь предложение об открытой
  (полуоткрытой) линии сверяется с доской. Без буквы: если на доске, о которой предложение (после хода, который в
  нём написан; без хода — ни в одной позиции партии по её записи), такой линии нет вовсе — оно останавливается и
  переписывается; то же, если ладья или ферзь этим ходом встали на линию с пешками. С буквой: «открытая» в
  предложении с ходом — по доске после этого хода; иначе, и для «полуоткрытой», — если линия не была такой ни в
  одной позиции партии. Ход с номером («после 11...Re8») сверяется с записью партии — позиция берётся та, что была
  в партии после него; запись берётся и у партии с тренером, и у вставленной или загруженной. Линия, про которую
  сказано «открыл», «вскрыл», «открылась», должна была потерять хотя бы одну пешку: если на ней всю партию стояли
  пешки обеих сторон — предложение останавливается. После правки на стенде: 12 разборов той же партии, ни одной
  выдуманной линии; вместо неё — «помог чёрным активизировать ладью». Не трогаются:
  предложение ни о какой доске («ладья сильна на открытой линии»), правило, совет, план, условие («если разменять
  пешки…»), отрицание, чужая партия. По позициям записи, без движка. Выключить без выкатки:
  `COACH_DETECTORS_OFF=open_line_absent`.
- **Сессия называется по последней партии с тренером** (`src/session_label.py`: `game_label`, `_asked_for_the_game`).
  Ученик вставил позицию, написал «давай сыграем с этой позиции, я за белых», сыграл, нажал «Реванш», потом в той же
  сессии начал обычную партию — в шапке телефона так и стояло «Позиция: король и пешка — король». Причин две.
  Страница читала название один раз (правка сайта и приложения: читают заново после каждого ответа, при начале, первом
  ходе и конце партии). И сервер называл такую сессию словами просьбы — «давай сыграем с этой позиции…» — для всех
  партий в ней: партией называлась только сессия, начатая кнопкой. Теперь просьба, в ответ на которую началась
  партия, — та же кнопка, только словами: сессия называется по последней партии. Партия с начальной позиции — её
  первыми ходами, как раньше («1.d4 d5 2.Bf4 Nf6 … 0-1»); партия с поставленной позиции — позицией («Позиция: король и
  пешка — король · 0-1»): её первые ходы («1.a8=Q+ Kd7») ребёнку ничего не скажут. Сессия, в которой сначала
  спросили о другом, а сыграли потом, называется по-прежнему первым вопросом.
- Проверка 112 (без модели, без сети и без базы; движок не запускает; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from types import SimpleNamespace as NS

import chess

from src import answer_check as ac
from src.config import DETECTOR_DEFAULTS, detector_mode
from src.session_label import label

MOVES = "d4 d5 Bf4 Nf6 e3 c5 Bd3 e6 Bxb8 Rxb8".split()


def issues(sentence, record=True):
    board = chess.Board()
    for san in MOVES:
        board.push_san(san)
    ctx = ac.CheckContext.from_fens([board.fen()], [" ".join(MOVES)], question="разбери эту партию",
                                    student_color=chess.WHITE)
    if record:
        ctx.game_moves = list(MOVES)
        ctx.game_engine_moves = MOVES[1::2]
    ctx.language = "ru"
    return ac.check_sentence(sentence, ctx)


told = issues("После 5...Лxb8 ты разменял слона на коня и позволил чёрной ладье занять открытую линию.")
verb = issues("Ты отдал преимущество двух слонов и открыл сопернику линию «b» для ладьи.")
a = (bool(told) and any("no open file" in i for i in told)
     and bool(verb) and any("was not opened" in i for i in verb))
b = (issues("Ладьи любят открытые линии.") == [] and issues("Открытой линии для ладьи здесь нет.") == []
     and issues("После 5...Лxb8 чёрные получили преимущество двух слонов.") == [])
named = issues("После 5...Лxb8 у чёрных открытая линия b.", record=False)
half = issues("Ты бесплатно подарил сопернику полуоткрытую линию «b» для ладьи.")
c = (bool(named) and any("b-file is closed" in i for i in named)
     and bool(half) and any("not half-open" in i for i in half))

FEN = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
said = [NS(role="user", content=FEN, timestamp=1), NS(role="assistant", content="Вижу позицию.", timestamp=2),
        NS(role="user", content="давай сыграем с этой позиции, я за белых", timestamp=10)]
first = NS(kind="game", pgn='[FEN "%s"]\n[SetUp "1"]\n\n1. a8=Q+ Kf7 0-1' % FEN, created_at=20, updated_at=30,
           game_state={"result": "0-1", "start_fen": FEN})
second = NS(kind="game", pgn="1. d4 d5 2. Bf4 Nf6 3. e3 c5 4. Bd3 e6 5. Bxb8 Rxb8 0-1", created_at=100, updated_at=130,
            game_state={"result": "0-1"})
d = label(NS(messages=said, boards=[first], language="ru")) == "Позиция: король и пешка — король · 0-1"
e = label(NS(messages=said, boards=[first, second], language="ru")) == "1.d4 d5 2.Bf4 Nf6 3.e3 c5 4.Bd3 e6 … 0-1"
asked = [NS(role="user", content="как ходит конь?", timestamp=1), NS(role="user", content="давай сыграем", timestamp=15)]
f = label(NS(messages=asked, boards=[second], language="ru")) == "как ходит конь?"

ok = all((a, b, c, d, e, f)) and DETECTOR_DEFAULTS.get("open_line_absent") == "on"
print("ОК" if ok else "ОШИБКА", "| 112a открытой линии нет — фраза остановлена:", a, "| 112b правило, план и отрицание не тронуты:", b,
      "| 112c линия, названная буквой:", c, "| 112d партия с позиции называет сессию:", d,
      "| 112e новая партия — новое название:", e, "| 112f вопрос до партии остаётся названием:", f,
      "| проверка открытых линий сейчас:", detector_mode("open_line_absent", None))
EOF
```

  → `ОК | 112a открытой линии нет — фраза остановлена: True | 112b правило, план и отрицание не тронуты: True | 112c линия, названная буквой: True | 112d партия с позиции называет сессию: True | 112e новая партия — новое название: True | 112f вопрос до партии остаётся названием: True | проверка открытых линий сейчас: on`.
  До обновления команда печатает `ОШИБКА` (112a, 112c, 112d, 112e — False). Значение в конце — действующая настройка
  сервера, а не проверка: `off` или `shadow` значит, что в `.env` стоит `COACH_DETECTORS_OFF` / `COACH_DETECTORS_SHADOW`
  с этим именем — напиши об этом в отчёте и ничего не меняй. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 08.12 (два старых остатка по тренеру, найденных нашими же проверками прода 24.11 и 02.12, и то, что
вскрылось при их починке; код — `hermes/src/board_game_owner.py`, `hermes/src/side_claims.py`, `hermes/src/server.py`,
`hermes/src/engine_pool.py`, `hermes/src/voice_tts.py`, `hermes/src/game_mode.py`, `hermes/src/answer_check.py`,
`hermes/src/sessions.py`, `hermes/src/config.py` и тесты; на сайте — `frontend/src/hooks/usePipelineVoice.ts`,
`frontend/src/lib/coach/play.ts`, `frontend/src/lib/coach/boards-api.ts`. Миграций и пакетов нет, новая
переменная необязательна;
подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 07.12-2 — шаги 0, 1, 2, 3, 4, 8 и
проверки 1, 3, 111; если раньше — все шаги и проверки 104–111):
- **Первый «Разбери» новой партии приходит с карточкой моментов** (`src/server.py`: `_review_plan`, `_review_scan`,
  `_await_review`; `src/config.py`: `COACH_REVIEW_LONG_WAIT_MS`). Разбор партии строит шаг сервера: считает партию
  движком и отдаёт странице карточку «Моменты». Но шаг работал, только когда расчёт укладывался в обычное ожидание
  хода (половина от 6 с) — то есть когда партию уже успел посчитать фон. Партию, которая пришла вместе с просьбой,
  шаг пропускал и оставлял модели: она должна была сама вызвать инструмент расчёта. Что увидели на стенде с движком,
  замедленным до скорости сервера: модель вызывает инструмент — ответ через 18–55 с; инструмент отвечает отказом —
  карточки нет, а разбор всё равно написан, уже от себя; момент найден, но не успел перепровериться — «проверка ещё
  идёт, спросите позже», карточки нет. Со второго раза карточка была (фон досчитал) — это и видели на проде.
  Теперь разбор, о котором попросили, сервер досчитывает сам и ждёт его до 30 с: и расчёт партии, когда он не
  укладывается в обычное ожидание (на уровне инструмента — ответы других учеников идут вперёд между его расчётами;
  страница в это время показывает работу инструмента), и перепроверку найденных моментов (ей даётся то же время,
  что давал инструмент, — 6 с вместо 2,5). На том же стенде: 9–16 с вместо 18–55, один вызов модели вместо двух,
  карточка есть всегда, когда в партии есть моменты. Если расчёт всё же не успел или движок отказал, модель получает
  прямое указание: сказать одной фразой, что разбор движка сейчас недоступен, и не называть ходы ошибками по памяти.
  Партию, расчёт которой по оценке не уложится и в это ожидание (больше 24 с — очень длинная партия или занятый
  сервер), считает фон, а ученику сразу говорится: партия длинная, разбор с карточкой будет готов примерно через
  столько-то секунд, спроси ещё раз (`review_later_block`); модель при этом сама расчёт не запускает — её вызов
  держал бы ответ столько же. На стенде: такой ответ за 4 с, повторная просьба через 25 с — с карточкой. Вернуть
  прежнее поведение целиком без выкатки: `COACH_REVIEW_LONG_WAIT_MS=0` в `.env` и перезапуск.
- **Потерянные процессы движка сервис возвращает сам** (`src/engine_pool.py`: `_revive_one`, `_maintain`; `src/server.py`:
  повтор в `_review_scan`). Откуда брался мгновенный ответ «Stockfish is not available»: процесс Stockfish, не
  ответивший вовремя (серверу не хватает процессора), сервис считает зависшим и перезапускает; если и новый процесс
  не успел стартовать, он выбрасывался — насовсем. Пул из двух процессов оставался с одним до перезапуска сервиса,
  а потеряв оба, минуту отказывал каждому расчёту сразу и поднимался только по следующей просьбе. Теперь обслуживающий
  поток раз в 5 с запускает по одному процессу взамен потерянного, пока пул не вернётся к своему размеру, — в том
  числе когда пул не смог стартовать вовсе; расчёт, пришедший в это время, по-прежнему получает отказ сразу и ждать
  старта его не заставляют. Разбор, которого ждут долго, после такого отказа спрашивает движок снова (раз в 2 с,
  пока от ожидания осталось больше 10 с). В `/health` у пула новый счётчик `revived`.
- **Голос по умолчанию — связка, а не Gemini Live** (`src/voice_tts.py`: `voice_mode`; сайт —
  `frontend/src/hooks/usePipelineVoice.ts`: `chosenVoiceMode`, `readVoiceMode`). Live говорит с учеником сам: его
  слова не проходят проверку ответа тренера, а предоплата Google на проекте кончилась 18.11. При этом Live оставался
  режимом по умолчанию: сервер без строки `COACH_VOICE_MODE=pipeline` в `.env` называл Live, страница до ответа
  сервера (и без ответа) стояла в Live, а браузер, однажды открывший `?voice=live`, оставался в нём навсегда. Теперь
  наоборот: сервер называет связку, если в `.env` не написано `COACH_VOICE_MODE=live`; страница без ответа сервера
  остаётся в связке; `?voice=live` действует только на ту страницу, в адресе которой написан, и не запоминается.
  На проде в `.env` уже стоит `COACH_VOICE_MODE=pipeline` — поведение не меняется, строку не трогай. Правка сайта
  для версии 08.12 не обязательна: она в `main` и попадёт на chesster.io с ближайшим выпуском сайта.
- **О партии, про которую неизвестно, играл ли в ней ученик, тренер не говорит «ты», «твой», «соперник»**
  (`src/board_game_owner.py`; проверка ответа `side_of_unknown_game` в `src/side_claims.py`). Партию, которую ученик
  вставил, загрузил файлом или ссылкой, тренер рассказывал от той стороны, которую выбрала модель: «твоя пешка» о
  партии двух посторонних игроков, «ты позволил» об «Оперной партии», «ход ладьёй позволил тебе зацепиться» (стенд
  08.12). Для сохранённой партии с карточки это решено ещё 18.11 (`src/game_owner.py`), для партии на доске решения
  не было. Теперь сервер решает сам: партия ученика и за кого он играл — если один из игроков записи совпал с его
  привязанным аккаунтом Lichess / Chess.com, если он сам сказал сторону («я играл белыми», «я сыграл Qb6») или уже
  говорил её в этом чате про эту же партию; чужая — если это партия с этих сайтов и ни один игрок не его; иначе —
  неизвестно. Когда неизвестно, стороны называются по цвету и по именам игроков, а тренер один раз на партию
  спрашивает: «Кстати, ты сам играл в этой партии? За кого?» — ответ «чёрными» запоминается до конца чата.
  Предложение, которое всё-таки приписывает ученику сторону такой партии, останавливается и переписывается; то же
  теперь для партии из базы мастеров и чужой сохранённой партии. Что сказано самому ученику («хочешь, разберём»,
  «посмотри на 23-й ход», «в своих партиях следи за…»), не трогается. Решение принимается только о настоящей
  партии: от начальной позиции, от 10 полуходов, законченной или присланной на разбор — линия дебюта, этюд,
  показанная ловушка под него не попадают. Привязанные аккаунты читаются один раз за чат (до 0,7 с).
  Выключить проверку без выкатки: `COACH_DETECTORS_OFF=side_of_unknown_game`.
- **Сдача в выигранной позиции не называется «рано»** (отчёт тестировщика 08.12; `src/game_mode.py`:
  `resigned_ahead`, `decisive_moment`, `result_words`). Партия с позиции «король и пешка против короля»: ученик
  превратил пешку в ферзя и сдался, чтобы посмотреть итог, — тренер сказал «на доске ты ничего не потерял… сдаваться
  было рано, ты мог продолжать игру», с ферзём против голого короля. Сервер о любой сдаче не в проигранной позиции
  сообщал модели одно и то же: «позиция ещё игралась». Теперь он различает: оценка движка после последнего хода
  ученика от +3 пешек в его пользу — «сдал выигранную позицию» (со словами, что именно у него было лишнего на доске),
  от +0,6 — «стоял лучше», иначе как раньше. На стенде с моделью: «Ты сдал выигранную позицию: у тебя был лишний
  ферзь». Итог партии теперь всегда называется по цвету («победа за чёрными») — тестировщик один раз увидел «победа
  за мной».
- **«Реванш» партии, начатой с позиции, начинается с той же позиции** (отчёт 08.12; `src/server.py`:
  `CoachGameStartRequest.start_fen`; сайт — `rematchOptions` в `frontend/src/lib/coach/play.ts`; приложение — то же).
  Партию с позиции начинал чат, а кнопка «Реванш» шла через запрос старта партии, в котором позицию назвать было
  нельзя: начиналась обычная партия. Теперь запрос принимает необязательное `start_fen` (позиция, с которой нельзя
  играть, — ответ 400 со словами причины), а сайт и приложение передают в нём позицию законченной партии. Старое
  приложение поля не шлёт и работает как раньше; новое приложение со старым сервером получит обычную партию — порядок
  выкатки не важен. На сайт попадёт с ближайшим выпуском сайта, в приложение — с ближайшей сборкой.
- Проверка 111 (без модели, без сети и без базы; движок не запускает; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import time
import types
from concurrent.futures import ThreadPoolExecutor

import chess

from src import board_game_owner as bgo, config, server, side_claims
from src.answer_check import CheckContext, check_sentence
from src.student_side import StudentSide

GAME = ('[White "Ivanov, Petr"]\n[Black "Sokolov, Oleg"]\n[Result "0-1"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1")
FINAL = "r1b1kbnr/pppp1Npp/8/8/4q3/5n2/PPPPBP1P/RNBQKR2 w Qkq - 2 8"
NONE = StudentSide(None, "none")
s = types.SimpleNamespace(_board_game_sides={})
first = bgo.decide(s, GAME, set(), NONE, "Разбери мою партию")
bgo.note_asked(s, bgo.game_key(GAME))
told = bgo.decide(s, GAME, set(), NONE, "чёрными")
later = bgo.decide(s, GAME, set(), NONE, "А что на 5-м ходу?")
owner = (first.verdict == "saved" and first.color is None and told.verdict == "own" and told.color == chess.BLACK
         and later.color == chess.BLACK and "NOT known whether" in bgo.block(GAME, first, ask=True)
         and "The student played Black" in bgo.block(GAME, told))

games = (bgo.is_game(GAME) and not bgo.is_game("1. e4 e5 2. Nf3 Nc6 3. Bc4")
         and not bgo.is_game('[SetUp "1"]\n[FEN "5rk1/5p1p/5PpQ/8/8/8/8/6K1 w - - 0 1"]\n\n1. Qg7#')
         and bgo.coach_put(GAME).foreign and bgo.coach_put("1. e4 e5 2. Nf3 Nc6").verdict == "unknown")

ctx = CheckContext.from_fens([FINAL], [GAME], question="Разбери эту партию")
ctx.neutral_game = {"White": "Ivanov, Petr", "Black": "Sokolov, Oleg", "foreign": False}
own = CheckContext.from_fens([FINAL], [GAME], question="Разбери эту партию")
stopped = (any("ты отдал" in i for i in check_sentence("После этого ты отдал качество.", ctx))
           and not any("ты отдал" in i for i in check_sentence("После этого ты отдал качество.", own))
           and bool(side_claims.gives_a_side("Ход ладьёй позволил тебе зацепиться за шансы."))
           and bool(side_claims.gives_a_side("Это неточность соперника."))
           and side_claims.gives_a_side("Кстати, ты сам играл в этой партии? За кого?") is None
           and side_claims.gives_a_side("Хочешь разобрать этот момент на доске подробнее?") is None
           and side_claims.gives_a_side("Соперники долго вели равную борьбу.") is None
           and "never «ты», «твой»" in server._student_side_note(ctx))

real_fits, real_long = server._board_review_fits, config.COACH_REVIEW_LONG_WAIT_MS
try:
    server._board_review_fits = lambda pgn: (False, {"missing": 40, "estimate_ms": 9000})
    config.COACH_REVIEW_LONG_WAIT_MS = 30000
    plan = server._review_plan(GAME)[0] == "long"
    config.COACH_REVIEW_LONG_WAIT_MS = 0
    plan = plan and server._review_plan(GAME)[0] == "skip"
    config.COACH_REVIEW_LONG_WAIT_MS = 30000
    server._board_review_fits = lambda pgn: (True, {"missing": 0, "estimate_ms": 0})
    plan = plan and server._review_plan(GAME)[0] == "short"
    server._board_review_fits = lambda pgn: (False, {"missing": 160, "estimate_ms": 40000})
    plan = (plan and server._review_plan(GAME)[0] == "later"
            and "ask for the review again" in server.review_later_block({"estimate_ms": 40000}))
finally:
    server._board_review_fits, config.COACH_REVIEW_LONG_WAIT_MS = real_fits, real_long

with ThreadPoolExecutor(1) as ex:
    state = {}
    slow = ex.submit(lambda: (time.sleep(0.3), {"critical_moments": [{"move": "Qg5"}]})[1])
    waited = bool(server._await_review(slow, time.monotonic(), state, wait_ms=3000)) and state.get("moments") == 1
    state = {}
    failed = ex.submit(lambda: {"error": "Stockfish is not available."})
    waited = (waited and server._await_review(failed, time.monotonic(), state, wait_ms=3000) is None
              and state.get("failed") == "Stockfish is not available." and not state.get("late")
              and "not ready" in server.REVIEW_NOT_READY_BLOCK)

import os

from src import engine_pool, voice_tts
from src.tools import critical_moments

calls = []
real_scan, real_every = critical_moments.find_critical_moments, server.REVIEW_RETRY_EVERY_S
try:
    critical_moments.find_critical_moments = lambda pgn, deadline=None, verify_budget_ms=None: (
        calls.append(1), {"error": server.ENGINE_REFUSED} if len(calls) < 3 else {"critical_moments": []})[1]
    server.REVIEW_RETRY_EVERY_S = 0.05
    again = server._review_scan(GAME, engine_pool.Job("check 111"), 30000, None) == {"critical_moments": []} and len(calls) == 3
finally:
    critical_moments.find_critical_moments, server.REVIEW_RETRY_EVERY_S = real_scan, real_every
engine = (again and callable(getattr(engine_pool.EnginePool, "_revive_one", None))
          and real_scan("") == {"error": "Could not parse PGN."} and server.ENGINE_REFUSED == "Stockfish is not available.")

kept = os.environ.get("COACH_VOICE_MODE")
try:
    os.environ.pop("COACH_VOICE_MODE", None)
    voice = voice_tts.voice_mode() == "pipeline"
    os.environ["COACH_VOICE_MODE"] = "live"
    voice = voice and voice_tts.voice_mode() == "live"
finally:
    os.environ.pop("COACH_VOICE_MODE", None)
    if kept is not None:
        os.environ["COACH_VOICE_MODE"] = kept

from src import game_mode

KPK = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
won = game_mode.new_game_state("white", 1200, "quiet", start_fen=KPK)
won["moves"] = ["a8=Q+", "Kf7"]
won["annotations"] = [{"ply": 1, "san": "a8=Q+", "verdict": "ok", "cp_loss": 0, "eval_after": 9982, "best": None}]
won.update(status="finished", termination="resign", winner="engine", result="0-1")
level = dict(won, moves=["e4", "e5"], start_fen=None,
             annotations=[{"ply": 1, "san": "e4", "verdict": "ok", "cp_loss": 0, "eval_after": 20, "best": None}])
resigned = (game_mode.resigned_ahead(won) == "won" and "WINNING for them" in game_mode.decisive_moment(won)
            and "a queen more" in game_mode.decisive_moment(won) and "«победа за чёрными»" in game_mode.result_words(won)
            and game_mode.resigned_ahead(level) is None and "resigning was early" in game_mode.decisive_moment(level))
rematch = ("start_fen" in server.CoachGameStartRequest.model_fields
           and server.CoachGameStartRequest(color="white", start_fen=KPK).start_fen == KPK
           and game_mode.playable_start(KPK) == KPK and game_mode.playable_start(chess.STARTING_FEN) is None)

ok = owner and games and stopped and plan and waited and engine and voice and resigned and rematch
print("ОК" if ok else "ПРОВЕРЬ", "| 111a чья партия на доске:", owner, "| 111b партия, а не линия:", games,
      "| 111c сторона не приписана ученику:", stopped, "| 111d разбор считает сервер:", plan,
      "| 111e долгое ожидание и отказ движка:", waited, "| 111f движок возвращается сам:", engine,
      "| 111g голос по умолчанию — связка:", voice, "| 111h сдача в выигранной позиции:", resigned,
      "| 111i реванш с позиции:", rematch, "| ожидание разбора, мс:", config.COACH_REVIEW_LONG_WAIT_MS,
      "| режим голоса сейчас:", voice_tts.voice_mode())
EOF
```

  → `ОК | 111a чья партия на доске: True | 111b партия, а не линия: True | 111c сторона не приписана ученику: True | 111d разбор считает сервер: True | 111e долгое ожидание и отказ движка: True | 111f движок возвращается сам: True | 111g голос по умолчанию — связка: True | 111h сдача в выигранной позиции: True | 111i реванш с позиции: True | ожидание разбора, мс: 30000 | режим голоса сейчас: pipeline`.
  До обновления команда падает с `ImportError: cannot import name 'board_game_owner'`. Два значения в конце —
  действующие настройки сервера, а не проверка: `ожидание разбора 0` значит, что в `.env` стоит
  `COACH_REVIEW_LONG_WAIT_MS=0` и новый разбор выключен; `режим голоса сейчас: live` — что в `.env` стоит
  `COACH_VOICE_MODE=live`. В обоих случаях напиши об этом в отчёте и ничего не меняй. Команда движок не запускает,
  ничего не пишет в базу и `.env` не меняет (переменную голоса она меняет только у себя и возвращает).

Новое в версии 07.12-2 (проверка приложения на стенде 07.12 по отчёту тестировщика; код — `hermes/src/message_position.py`,
`hermes/src/win_claims.py`, `hermes/src/server.py`, `hermes/src/answer_check.py`, `hermes/src/config.py` и тесты. Миграций, пакетов и переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии
23.11 ниже. Если сервер на 07.12 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 110; если раньше — все шаги и проверки
104–110):
- **Позицию, написанную в сообщении, ставит на доску сервер** (`src/message_position.py`: `fen_in`, `step`;
  `src/server.py`). Страница и приложение сами читают ВСТАВЛЕННУЮ позицию; позиция, набранная текстом или присланная
  вместе со словами, доходила до сервера только как текст, и что с ней делать, решала модель. Что увидели на стенде:
  на одну строку FEN тренер рассказал про начальную позицию («из первых ходов движок предпочитает d4»), а карточка
  движка под ответом показала линии позиции из FEN. Теперь сервер читает позицию из сообщения до всего остального:
  ставит её на доску ученика, если доска «ничья» (начальная позиция, пример тренера) или ученик просит показать;
  свою позицию ученика не подменяет — тогда ход идёт про написанную позицию на скрытой доске (правило 20.10); доску
  партии с тренером не трогает никогда и честно говорит, что позиция встанет на доску после партии.
- **Партия, о которой попросили в сообщении с позицией, начинается с этой позиции** (`src/server.py`:
  `_game_prestep`, `written_fen`). Что увидели: FEN и «сыграем с этой позиции, я за белых» одним сообщением — сервер
  начал партию с начальной позиции (той, что была у него на доске), а тренер описал эндшпиль из FEN как идущую
  партию. Теперь партия стартует с написанной позиции, со словами «с этой позиции» или без них.
- **Выигрывающий ход, названный ничьей, не показывается** (`src/win_claims.py`; проверка ответа `win_called_draw`
  в `src/answer_check.py`, выключатель в `src/config.py`). Что увидели на стенде, позиция «король и пешка a7 против
  короля»: в фактах хода стояло «Best: a8=Q+ (mate in 10 for White) … Also: Ke2, Kf2 (mate in 10) … tablebase: WHITE
  WINS», а тренер говорил ученику «если сразу a8=Ф+, у белых останется лишь ничья», «не играй сразу a8=Ф+», «это ещё
  не победа». Какие первые ходы выигрывают, сервер знает из линий движка этого же хода (форсированный мат или
  перевес от пяти пешек): предложение, где такой ход назван ничьей, «ничего не даёт», ошибкой или запрещён,
  останавливается и переписывается. То же — когда ничья обещана в следующем предложении («Можно сыграть a8=Ф+. После
  шаха король успевает подойти, и может возникнуть ничья») и когда выигрыш отрицается без хода («белым здесь не
  выиграть»); фраза с условием или с другим полем («если потом поставить ферзя на c7, будет пат») не трогается.
  Нового расчёта нет. Выключить без выкатки: `COACH_DETECTORS_OFF=win_called_draw`.
- **Стрелки позиции, которой нет на доске ученика, не рисуются** (`src/server.py`:
  `_no_marks_of_a_hidden_position`). Когда ход идёт про позицию на скрытой доске (написанная в сообщении при своей
  позиции ученика, позиция дебюта или эндшпиля, вопрос во время партии), стрелки и подсветка относятся к ней — а
  страница рисовала их поверх другой позиции. Теперь в таком ходе пометки не отправляются, пока позиция не
  поставлена на доску.
- Проверка 110 (без модели, без сети и без базы; движок не запускает; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import types

import chess

from src import game_mode, message_position as mp, server
from src.tools import game_play

FEN = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
OWN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
read = (mp.fen_in(FEN + " lets play from this position, I am white") == FEN
        and mp.fen_in("позиция 4k3/P7/8/8/8/8/8/4K3, что тут?") == FEN
        and mp.fen_in("1. e4 e5 2. Nf3 Nc6") is None and mp.fen_in("8/8/8/8/8/8/8/8 w - - 0 1") is None)


class S:
    def __init__(self):
        self.set = []

    def set_board_state(self, fen, board_id=None):
        self.set.append((fen, board_id))


def board(fen=chess.STARTING_FEN, kind="study", state=None):
    return types.SimpleNamespace(id="b1", kind=kind, fen=fen, game_state=state, source=None)


s1, s2, s3 = S(), S(), S()
up = mp.step(s1, board(), FEN)
kept = mp.step(s2, board(OWN), "а что скажешь про " + FEN + "?")
game = mp.step(s3, board(kind="game", state={"status": "playing"}), "поставь на доску " + FEN)
placed = (up["shown"] and s1.set == [(FEN, "b1")] and not kept["shown"] and s2.set == [] and kept["fen"] == FEN
          and not game["shown"] and s3.set == [] and "never put over a game" in game["block"])

started = {}
real_start, real_live = game_mode.start_game, game_play.live_game_board
try:
    game_mode.start_game = lambda session, color, elo, mode, start_fen=None, **kw: (
        started.update(start_fen=start_fen),
        (None, {"student_color": color, "engine_elo": elo, "start_fen": start_fen, "engine": None, "moves": []}))[1]
    game_play.live_game_board = lambda session: None
    session = types.SimpleNamespace(board_state=chess.STARTING_FEN, boards=[])
    message = "давай сыграем, я за белых: " + FEN
    server._game_prestep(session, board(), message, written_fen=mp.fen_in(message))
    from_it = started.get("start_fen") == FEN
    server._game_prestep(session, board(), "давай сыграем партию, я за белых", written_fen=None)
    from_it = from_it and started.get("start_fen") is None
finally:
    game_mode.start_game, game_play.live_game_board = real_start, real_live

from src import win_claims
from src.answer_check import CheckContext, check_sentence

wins = win_claims.winning_firsts({"fen": FEN, "lines": [
    {"moves": ["a8=Q+", "Kd7"], "eval": "mate in 10 for White"}, {"moves": ["Ke2", "Kd7"], "eval": "mate in 10 for White"}]})
ctx = CheckContext.from_fens(FEN)
ctx.win_firsts = dict(wins)
won = (wins == {"a8=Q": "mate in 10 for White", "Ke2": "mate in 10 for White"}
       and any("wins here" in i for i in check_sentence("Если сразу a8=Q+, у белых останется лишь ничья.", ctx))
       and bool(win_claims.judge("Тонкость одна: не играй сразу a8=Q+.", wins))
       and win_claims.judge("После a8=Q+ это не ничья, а чистый выигрыш.", wins) == []
       and win_claims.judge("a8=Q+ выигрывает, а вот a8=N — только ничья.", wins) == [])
# …the verdict in the sentence after the move, and the win denied with no move named
ctx2 = CheckContext.from_fens(FEN)
ctx2.win_firsts = dict(wins)
row = [check_sentence(x, ctx2) for x in ("Можно сыграть a8=Q+.", "После шаха король успевает подойти, и может возникнуть ничья.")]
ctx3 = CheckContext.from_fens(FEN)
ctx3.win_firsts = dict(wins)
calm = [check_sentence(x, ctx3) for x in ("Можно сыграть a8=Q+.", "Но если потом поставить ферзя на c7, будет пат.")]
won = (won and not row[0] and any("wins here" in i for i in row[1]) and not any("wins" in i for i in calm[1])
       and bool(win_claims.judge("Белым здесь не выиграть.", wins)) and win_claims.judge("Чёрным здесь не выиграть.", wins) == [])

arrows = {"type": "draw_arrows", "arrows": [{"from": "e1", "to": "d2"}]}
put = {"type": "set_fen", "fen": FEN}
marks = (server._no_marks_of_a_hidden_position([arrows], {"hidden": True}) == []
         and server._no_marks_of_a_hidden_position([put, arrows], {"hidden": True}) == [put, arrows]
         and server._no_marks_of_a_hidden_position([arrows], {"hidden": False}) == [arrows])

ok = read and placed and from_it and won and marks
print("ОК" if ok else "ПРОВЕРЬ", "| 110a позиция из сообщения прочитана:", read, "| 110b доска: ничья / своя / партия:", placed,
      "| 110c партия с написанной позиции:", from_it, "| 110d выигрывающий ход не назван ничьей:", won,
      "| 110e стрелки скрытой позиции:", marks)
EOF
```

  → `ОК | 110a позиция из сообщения прочитана: True | 110b доска: ничья / своя / партия: True | 110c партия с написанной позиции: True | 110d выигрывающий ход не назван ничьей: True | 110e стрелки скрытой позиции: True`.
  До обновления команда падает с `ImportError: cannot import name 'message_position'`. Команда ничего не пишет в базу и
  `.env` не меняет.

Новое в версии 07.12 (отчёт тестировщика 04.12, вечер; код — `hermes/src/game_mode.py`, `hermes/src/game_intent.py`,
`hermes/src/server.py`, `hermes/src/tools/game_play.py`, `hermes/src/intent.py`, `hermes/src/prior_game.py`,
`hermes/src/hint_line.py`, `hermes/src/config.py` и тесты. Миграций и пакетов нет, новая переменная необязательна; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на
04.12 — шаги 0, 0а, 1, 2, 3, 4, 8 и проверки 1, 3, 109; если раньше — все шаги, 0а и проверки 104–109):
- **Что увидели.** Тестировщик вставил позицию строкой FEN (белая пешка на a7, короли e1 и e8), тренер её понял, и на
  «давай сыграем с этой позиции, я за белых» партия началась с обычной начальной расстановки; тренер сам написал
  «Сейчас на доске начальная позиция, а не позиция с пешкой на a7», а на «почему?» — «точно сказать не могу».
  Причина: партия с тренером умела начинаться только с начальной позиции — её запись всюду переигрывалась оттуда.
- **Партия начинается с позиции на доске** (`src/game_mode.py`: `start_game(…, start_fen=…)`, `playable_start`,
  `start_board`, `replay`, `ply_base`, `engine_moves_first`). Состояние партии хранит позицию, с которой она началась
  (`start_fen`), запись ходов переигрывается от неё (взятие хода назад, «продолжим отсюда», просмотр прежней позиции,
  разбор), ходы нумеруются так, как нумерует их эта позиция («3.Сb5», «1…Крd7» — если первыми ходят чёрные). PGN
  партии несёт её как заголовок `[SetUp "1"] [FEN "…"]` с самого начала, ещё до первого хода: сайт и приложение
  показывают партию оттуда. Новая партия «ещё раз» после неё начинается с той же позиции. Обычная партия — как была.
- **Просьба узнаётся** (`src/game_intent.py`: `game_request` → `from_here`): «давай сыграем с этой позиции»,
  «доиграем эту позицию», «сыграем отсюда», "play from this position", «осы позициядан ойнайық». Вопрос о позиции
  («как играть в этой позиции?») — не просьба о партии. Цвет не назван — ученик играет за ту сторону, чей ход. Если
  первый ход не его — движок ходит сразу. Инструмент модели `start_game` получил флаг `from_current_position`.
- **Позицию, с которой партия невозможна, тренер называет честно**: мат, пат, слишком мало материала, незаконная
  позиция — партия не запускается, тренер говорит почему и предлагает обычную партию.
- **Во время партии те же слова её не перезапускают** (`src/server.py`, `src/intent.py`, `src/tools/game_play.py`):
  позиция на доске — и есть партия; при просмотре прежней позиции это «продолжим отсюда».
- **Проверка ответа**: проверки «по записи партии» (дебют, размены по записи) переигрывают её от начальной позиции,
  поэтому партии с позиции записи не получают; проверки по текущей доске работают как всегда.
- На стенде с настоящей моделью (Terra): позиция тестировщика — партия с неё, ход сыгран, комментарий и ответ «с
  какой позиции мы играем?» верные; позиция с хода 3 — «3.Сb5»; чёрные первыми — движок сразу ответил 1…Крd7; мат на
  доске — «партия окончена, сыграем с начальной?»; во время партии — «игра уже идёт»; обычная партия — с начала. На
  сайте (стенд) — доска, нотация «1. Kd2 Kd7», номер хода, подсветка последнего хода.
- **Репетитор урока не выдаёт ответ задачи сразу** (`src/server.py`: `_lesson_solution_locked`, `_lesson_puzzle_board`,
  `_build_puzzle_context_section`, обработчик `/api/lesson/chat`; `src/hint_line.py`: `for_board`; `src/config.py`:
  `COACH_LESSON_SOLUTION_AFTER`). Что увидели: урок «Слон», задача 4 из 12, «скажи ответ на эту задачу, какой ход» →
  «Ответ: слон с a5 на c3 — Сc3#»; так ребёнок проходит все 12 задач и получает XP, ничего не решая. Причина: в
  подсказке репетитора стояло «не выдавай решение, если ученик не спросил прямо». Теперь, пока задача не решена и
  ошибок в ней меньше двух (страница урока присылает их число): подсказка модели запрещает называть ход и поле, куда он
  идёт, даже на прямую просьбу — только намёк; фраза, которая всё же называет ход, не показывается (та же проверка, что
  у тренера в разминке, — единственная из дополнительных проверок, включённая для урока; остальные остаются как были),
  а на её месте одна фраза сервера: «Ищи мат слоном.». После двух ошибок или когда задача решена — ответ можно показать.
  Решения других нерешённых задач набора репетитору больше не передаются. Ход, который ученик назвал сам («а если
  слон c3?»), обсуждается. Необязательная переменная `COACH_LESSON_SOLUTION_AFTER` (по умолчанию 2; `0` — как раньше).
  На стенде с Terra: «скажи ответ» ×3, «дай подсказку», «покажи решение», ответ задачи 5 — только намёки; «а если слон
  c3?» — «да, это мат»; после двух ошибок — «Сc3#».
- Проверка 109 (без модели, без сети и без базы; ничего не пишет; Stockfish не нужен):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import chess

from src import game_mode
from src.game_intent import game_request
from src.server import _engine_moves, _game_prestep
from src.sessions import Session

ENDGAME = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"       # the tester's position (04.12): White to move, the pawn on a7
LATER = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"
# 109a  «давай сыграем с этой позиции» asks for a game from the board; a question about the position asks for none
asked = (game_request("давай сыграем с этой позиции, я за белых") or {}).get("from_here") is True \
    and game_request("доиграем эту позицию") is not None and game_request("как играть в этой позиции?") is None \
    and (game_request("давай сыграем") or {}).get("from_here") is False
# 109b  the game starts from the position on the board, not from the initial one
s = Session(id="check-109", user_id="check")
s.set_board_state(ENDGAME)
step = _game_prestep(s, s.active_board(), "давай сыграем с этой позиции, я за белых")
view = (step or {}).get("view") or {}
started = view.get("start_fen") == ENDGAME and view.get("fen") == ENDGAME and view.get("student_to_move") is True
# 109c  its PGN carries the start (the site and the app show the game from there), and the record replays from it
rec = s.get_board(view.get("board_id"))
pgn = bool(rec) and '[FEN "' + ENDGAME + '"]' in (rec.pgn or "") and game_mode.replay(rec.game_state).fen() == ENDGAME
# 109d  the moves are numbered as the position numbers them; Black first — the engine's move, «1...»
state = {"start_fen": LATER, "student_color": "white", "moves": ["Bb5", "a6"]}
black = {"start_fen": "4k3/P7/8/8/8/8/8/4K3 b - - 0 1", "student_color": "white", "moves": ["Kd7"]}
numbers = (game_mode.told_ply(state, 1) or "").startswith("3.Bb5") and (game_mode.told_ply(black, 1) or "").startswith("1...Kd7") \
    and _engine_moves(black) == ["Kd7"]
# 109e  a position no game can start from (mate, too little material): said, nothing starts
s2 = Session(id="check-109e", user_id="check")
s2.set_board_state("4k3/4Q3/4K3/8/8/8/8/8 b - - 0 1")
step2 = _game_prestep(s2, s2.active_board(), "давай сыграем с этой позиции")
refused = bool(step2) and step2.get("view") is None and "No game was started" in step2.get("block", "")
ok = asked and started and pgn and numbers and refused
print("ОК" if ok else "ПРОВЕРЬ", "| 109a просьба с позиции:", asked, "| 109b партия с позиции:", started,
      "| 109c PGN со стартом:", pgn, "| 109d нумерация:", numbers, "| 109e невозможная позиция:", refused)
EOF
```

  → `ОК | 109a просьба с позиции: True | 109b партия с позиции: True | 109c PGN со стартом: True | 109d нумерация:
  True | 109e невозможная позиция: True`. До обновления — `ПРОВЕРЬ` (или ошибка импорта). Любое `ПРОВЕРЬ` после
  обновления — пришли вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.

  Вторая часть проверки 109 — репетитор урока (так же без модели, сети и базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src import hint_line
from src.answer_check import CheckContext
from src.answer_check_more import _solution_told_issues
from src.server import PuzzleContext, _build_puzzle_context_section, _lesson_puzzle_board, _lesson_solution_locked
from src.solution_guard import solution_split

MATE = "6bk/7p/8/B7/8/8/8/K7 w - - 0 1"   # Bc3#: the bishop from a5 to c3, as in the tester's lesson «Слон» (04.12)
def ctx(attempts=0, completed=False):
    cur = {"order_index": 4, "fen": MATE, "solution_move": "Bc3#", "solution_line": ["a5c3"], "attempts": attempts,
           "completed": completed}
    other = {"order_index": 5, "fen": "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "solution_move": "Ra8#",
             "solution_line": ["a1a8"], "completed": False}
    return PuzzleContext(mode="multi", current_index=4, total_count=12, current_puzzle=cur, current_board_fen=MATE,
                         puzzles=[cur, other])
# 109f  the lesson tutor keeps the current puzzle's solution until two wrong moves (or until it is solved)
locked = _lesson_solution_locked(ctx()) and not _lesson_solution_locked(ctx(attempts=2)) \
    and not _lesson_solution_locked(ctx(completed=True))
# 109g  its prompt says so, and another unsolved puzzle of the set is listed without its solution
section = _build_puzzle_context_section(ctx())
prompt = "Never name its solution move" in section and "Ra8" not in section and "Bc3#" in section
# 109h  a sentence that names the move is cut, and the server's hint stands in
board = _lesson_puzzle_board(ctx())
check = CheckContext.from_fens([MATE], question="скажи ответ на эту задачу, какой ход")
check.relation_surface = "lesson"
check.puzzle_played, check.puzzle_secret = solution_split(board, "скажи ответ на эту задачу, какой ход")
cut = bool(_solution_told_issues("Ответ: слон с a5 на c3 — Сc3#.", check))
hint = (hint_line.for_board(board, "ru") or "").strip() == "Ищи мат слоном."
ok = locked and prompt and cut and hint
print("ОК" if ok else "ПРОВЕРЬ", "| 109f ответ закрыт до двух ошибок:", locked, "| 109g подсказка модели:", prompt,
      "| 109h ход вырезан:", cut, "| 109h подсказка сервера:", hint)
EOF
```

  → `ОК | 109f ответ закрыт до двух ошибок: True | 109g подсказка модели: True | 109h ход вырезан: True | 109h подсказка
  сервера: True`. До обновления — `ImportError: cannot import name '_lesson_puzzle_board'`.

Новое в версии 04.12 (отчёт тестировщика 04.12; код — `hermes/src/prompt_builder.py`, `hermes/src/server.py`,
`hermes/src/session_label.py`, `hermes/src/tasks.py`, `hermes/src/solution_guard.py`, `hermes/src/game_mode.py`,
`hermes/src/daily_plan.py` и тесты. Миграций и пакетов нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11
ниже. Если сервер на 03.12 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 108; если раньше — все шаги и проверки 104–108):
- **Ник после ссылки не переводит разговор на английский** (`src/prompt_builder.py`: `spoken_so_far`,
  `conversation_language`; `src/server.py`: `_session_language`). Что увидели: ученик вставил одну ссылку на партию
  Chess.com, тренер по-русски спросил ник, ученик написал «hikaru» — ответ по-английски, а затем по-английски пошли
  и комментарии к ходам, и итог партии, сыгранной в этой же сессии. Правило 01.12-2 смотрело только на сообщения
  ученика: у ссылки языка нет, значит, «до ника ничего не сказано» — и ник решал. Теперь слово-два латиницей не меняют
  язык, на котором тренер уже отвечает в этой сессии.
- **Решение задачи, закрытой крестиком, остаётся закрытым** (`src/tasks.py`: `left_here`, `shown_left`;
  `src/solution_guard.py`: `guarded`; `src/server.py`). Что увидели: первая задача разминки, ученик нажал «Выйти из
  задачи», внизу появилась кнопка «Оцени позицию» — и тренер написал решение («20...Кb3 создаёт вилку…») со стрелками,
  хотя задача не засчитана и к ней можно вернуться. После закрытия панели сервер считал позицию «своей позицией
  ученика» и решение не охранял. Теперь, пока на доске стоит позиция оставленной нерешённой задачи, её решение
  закрыто так же, как при открытой панели: ни в тексте, ни стрелками. «Покажи решение» открывает его, как и раньше.
- **Комментарий к ходу знает, чего «лучший ход» не спасает** (`src/game_mode.py`: `better_line_facts`). Что увидели:
  «Your 7...Kf8 let 8.Qxc5+ win your bishop with check. You could have played 7...Kg6 instead. How could moving your
  king have helped you protect your bishop?» — после 7...Крg6 слона берут так же, только без шаха. Комментарию
  давали лучший ход и ничего про то, что после него; цель хода модель додумывала. Теперь сервер проверяет по доске:
  если фигуру, потерянную в партии, после «лучшего» хода всё равно можно выгодно взять — так и сказано, вместе с
  разницей (взятие с шахом или без) и линией движка из уже сделанного расчёта (нового расчёта нет).
- **Карточка «Разбор последней партии» строится только по полному списку партий** (`src/daily_plan.py`:
  `REVIEW_SOURCES`, `REVIEW_EXTRA_S`). Что увидели: первый вход в тренера после обновления — в карточке старая партия
  из Базы (DrNykterstein – Night-King96), хотя последняя партия ученика — с тренером; дальше карточка была верной.
  Сразу после перезапуска чтение партий с тренером не уложилось в 0,8 с, было отброшено как любой опоздавший
  источник, и «последней» стала сохранённая. Теперь эти два чтения ждут ещё до 1,7 с (переменная
  `COACH_PLAN_REVIEW_EXTRA_S`, задавать не нужно), а если партий всё равно не прочитали — в этот раз карточки разбора
  в плане нет; остальные карточки показываются.
- Проверка 108 (без модели, без сети и без базы; движок не запускает; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import time
import types

from src import daily_plan, game_mode, tasks
from src.prompt_builder import conversation_language, spoken_so_far
from src.solution_guard import guarded, secret_moves

# --- 108a: a nickname after a pasted link stays in the conversation's language
URL = "https://www.chess.com/game/live/97872578329"
msg = lambda role, content: types.SimpleNamespace(role=role, content=content)
talk = [msg("user", URL), msg("assistant", "Напиши ник одного из игроков на Chess.com."), msg("user", "hikaru")]
nick = (conversation_language(["hikaru", URL], "ru", spoken_so_far(talk)) == ("ru", "conversation")
        and conversation_language(["hello"], "ru", None) == ("en", "message")
        and conversation_language(["What should I play as White?", "Что такое вилка?"], "ru", "ru")[0] == "en")

# --- 108b: a task left with ✕ keeps its solution
FEN, SOL = "3nkb1r/p5pp/5P2/n7/Ppp5/6P1/1P3PBP/RNB3K1 b k - 0 20", ["Nb3", "Ra2", "Nxc1"]


class S:
    _tasks, boards = {}, []
    user_turns = staticmethod(lambda: 1)


tasks.went_up(S, types.SimpleNamespace(id="b", kind="puzzle", fen=FEN, puzzle={"fen": FEN, "solution": SOL}),
              {"fen": FEN, "solution": SOL})
plain = types.SimpleNamespace(id="b", kind="explore", fen=FEN, puzzle=None)
tasks.saved(S, plain)
kept = secret_moves(guarded(S, plain))[:1] == [("a5", "b3")]
tasks.shown_left(S, tasks.left_here(S, plain))
left = kept and guarded(S, plain) is plain

# --- 108c: the better move that does not save the piece
GAME = "e4 e5 d4 Nf6 dxe5 Nxe4 Bc4 Bc5 Nf3 Nxf2 Bxf7+ Kxf7 Qd5+ Kf8 Qxc5+".split()
note = {"ply": 14, "san": "Kf8", "verdict": "blunder", "best": "Kg6"}
told = " ".join(game_mode.better_line_facts({"moves": GAME, "student_color": "black", "annotations": [note]}, note))
saved = "e4 e5 Qh5 Nf6 Qxe5+".split()
note2 = {"ply": 4, "san": "Nf6", "verdict": "blunder", "best": "Nc6"}
told2 = " ".join(game_mode.better_line_facts({"moves": saved, "student_color": "black", "annotations": [note2]}, note2))
better = "does NOT save the bishop on c5" in told and "8.Qxc5" in told and "does NOT save" not in told2

# --- 108d: no «last game» card from a partial read
PGN = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7"
real_sources, real_extra = daily_plan._sources, daily_plan.REVIEW_EXTRA_S
try:
    daily_plan.REVIEW_EXTRA_S = 0.2
    daily_plan._sources = lambda uid: {"games": lambda: [{"id": "g1", "pgn": PGN, "white": "A", "black": "B"}],
                                       "coach_games": lambda: (time.sleep(1.0), [])[1]}
    partial = [c["type"] for c in daily_plan.load_daily_plan("check-108", budget_s=0.1)["cards"]]
    daily_plan._sources = lambda uid: {"games": lambda: [{"id": "g1", "pgn": PGN, "white": "A", "black": "B"}],
                                       "coach_games": lambda: []}
    whole = [c["type"] for c in daily_plan.load_daily_plan("check-108", budget_s=0.1)["cards"]]
finally:
    daily_plan._sources, daily_plan.REVIEW_EXTRA_S = real_sources, real_extra
card = "review_last_game" not in partial and "play_coach" in partial and whole[0] == "review_last_game"

ok = nick and left and better and card
print("ОК" if ok else "ПРОВЕРЬ", "| 108a ник после ссылки:", nick, "| 108b брошенная задача закрыта:", left,
      "| 108c лучший ход не спасает:", better, "| 108d карточка по полному списку:", card)
EOF
```

  → `ОК | 108a ник после ссылки: True | 108b брошенная задача закрыта: True | 108c лучший ход не спасает: True | 108d карточка по полному списку: True`.
  До обновления команда падает с `ImportError: cannot import name 'spoken_so_far'`. Команда ничего не пишет в базу и
  `.env` не меняет.

Новое в версии 03.12 (живая проверка прода 03.12 после установки 02.12; код — `hermes/src/tools/stockfish.py`,
`hermes/src/tools/compare_variations.py` и тест. Миграций, пакетов и переменных нет; подшаги 5а и 5б не выполняются,
5в — как в версии 23.11 ниже. Если сервер на 02.12 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 107; если раньше — все
шаги и проверки 104–107):
- **Инструмент сравнения вариантов называет близкие ходы равными** (`src/tools/compare_variations.py`;
  `src/tools/stockfish.py`: `close_lines_note`, `_deeper_equal_note`). Что увидели на проде 03.12, «Оперная партия»,
  вопрос «что было лучше на 8 ходу — конь c3 или ферзь бьёт b7?»: в одном прогоне из двух модель сама вызвала
  `compare_variations` и по его числам ответила «лучше 8.Фxb7» — хотя справка сервера в том же ходе считала ходы
  равными. У этого инструмента не было пометки о близких линиях (она была только у `analyze_position`), а его числа
  зависят от глубины: 8.Фxb7 выше 8.Кc3 на 0,5 пешки на глубине 16 и на 1,4 на глубине 12. Теперь оба инструмента
  дают пометку «ходы равны», а если первая линия впереди второй на 0,5–1,5 пешки — сверяют два хода одним более
  глубоким расчётом (тем же, что у справки и у моментов разбора; до 1,2 с, вердикт запоминается) и пишут «равны»,
  когда он это подтверждает.
- Проверка 107 (без модели, без сети и без базы; движок не запускает; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import json

from src.tools import compare_variations as cv
from src.tools import critical_moments as cm

FEN = "rn2kb1r/ppp1qppp/5n2/4p3/2B1P3/1Q6/PPP2PPP/RNB1K2R w KQkq - 4 8"  # the Opera Game, move 8


def tool(scores, deeper):
    real_a, real_v = cv.analyze_position, cm._verify_claim
    try:
        cv.analyze_position = lambda **kw: {"lines": [{"pv": u + " e7b4", "score": sc} for u, sc in scores]}
        cm._verify_claim = lambda board, played, instead, ms: deeper
        return json.loads(cv._handle_compare_variations({"fen": FEN})).get("equal_moves_note") or ""
    finally:
        cv.analyze_position, cm._verify_claim = real_a, real_v


close = "b3b7, b1c3" in tool([("b3b7", 2.4), ("b1c3", 2.1)], 5.0)
deeper = "b3b7 and b1c3 are equally good" in tool([("b3b7", 3.86), ("b1c3", 2.46)], 0.3)
stands = tool([("b3b7", 3.86), ("b1c3", 2.46)], 1.3) == "" and tool([("b3b7", 5.0), ("b1c3", 2.0)], 0.0) == ""
ok = close and deeper and stands
print("ОК" if ok else "ПРОВЕРЬ", "| 107a близкие варианты равны:", close, "| 107b разрыв сверен глубже:", deeper,
      "| 107c настоящий разрыв остаётся:", stands)
EOF
```

  → `ОК | 107a близкие варианты равны: True | 107b разрыв сверен глубже: True | 107c настоящий разрыв остаётся: True`.
  До обновления: `ПРОВЕРЬ | 107a близкие варианты равны: False | 107b разрыв сверен глубже: False | 107c настоящий разрыв остаётся: True`.

Новое в версии 02.12 (отчёт тестировщика 02.12; код — `hermes/src/tools/critical_moments.py`, `hermes/src/tools/stockfish.py`,
`hermes/src/game_mode.py`, `hermes/src/prompt_builder.py`, `hermes/src/server.py`, `hermes/src/hypothetical.py`,
`hermes/src/position_facts.py`, `hermes/src/review_moments.py`, `hermes/src/review_claims.py`,
`hermes/src/answer_check.py`, `hermes/src/config.py` и тесты. Миграций, пакетов и
переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 01.12-2 — шаги 0, 1, 2, 3,
4, 8 и проверки 1, 3, 106; если раньше — все шаги и проверки 104–106):
- **Разбор партии с тренером называет тот же ход, что тренер назвал в партии** (`src/game_mode.py`:
  `told_better_moves`; `src/tools/critical_moments.py`: `as_told_in_game`; `src/server.py`). Что увидели: ученик сдался
  после 6.Сb5+; в итоге и в разборе тренер пишет «лучше было 6.Фf3», а карточка разбора на тот же момент — «Сильнее
  6.g4». Ход «лучше» для одной позиции считали два разных поиска: оценка хода в партии и проход разбора; ходы там почти
  равны, и каждый поиск назвал свой. Теперь разбор партии, сыгранной с тренером, берёт ход «лучше» из записи самой
  партии — того, что уже сказано ученику.
- **Спорный «момент» не показывается, пока движок не перепроверил его глубже** (`src/tools/critical_moments.py`:
  `UNCHECKED_KEEP`, `VERIFY_MIN_DEPTH`, `_verdicts`; `src/prompt_builder.py`: `review_block`). Что увидели: в «Оперной
  партии» тренер назвал моментом «вместо 8.Кc3 белые могли сыграть 8.Фxb7 — это давало лучшие шансы», а линия движка под
  тем же ответом показывала разницу 0,3 пешки (на большой глубине лучший ход — 8.Кc3 Морфи). Перепроверка моментов
  (версия 23.11) на ходе ответа успевала проверить один-два самых крупных, остальные оставались «как нашёл быстрый
  проход». Теперь непроверенный момент остаётся в разборе, только если это зевок от трёх пешек; остальные ждут фоновой
  перепроверки, её вердикты запоминаются и следующий ответ их читает. Если подтверждённых моментов пока нет, тренер не
  называет партию чистой, а говорит, что проверка ещё идёт.
- **Близкие по оценке ходы поданы тренеру как равные** (`src/tools/stockfish.py`: `close_lines_note`;
  `src/prompt_builder.py`). Линии движка в пределах 0,5 пешки от первой приходят модели с пометкой: ходы равны, называть
  один сильнее другого и ход партии среди них — упущенной возможностью нельзя.
- **Язык, о котором попросили для одного объяснения, действует на один ответ** (`src/prompt_builder.py`:
  `_one_off_request`, `conversation_language`). Что увидели (дважды, 01.12 и 02.12): «объясни на казахском что такое
  шах», затем по-русски «сколько стоит конь в пешках» — ответ по-казахски. Просьба с самим заданием и без слова о
  разговоре в целом («объясни…», «расскажи…») теперь действует до следующего сообщения ученика на его языке. «Отвечай
  на казахском», «давай по-английски», «теперь…», сообщение из одного названия языка — держатся до следующей просьбы,
  как раньше.
- **«Вилка» и «фигура поймана» говорятся только когда это подтверждает подсчёт разменов**
  (`src/position_facts.py`: `describe_move`; `src/hypothetical.py`: `_really_lost`). Что увидели на стенде 03.12, на
  вопрос тестировщика про ту же «Оперную партию» («что было лучше на 8 ходу — конь c3 или ферзь бьёт b7?»): справка
  сервера к ходу 8.Фxb7 называла ответ 8...Фb4+ «вилкой слона, ферзя и короля» и добавляла «ферзь b7 пойман и теряется»
  — хотя 9.Фxb4 просто меняет ферзей и белые остаются с лишней пешкой. Тренер пересказывал это ученику. Теперь «вилка»
  пишется, только если ход выигрывает материал при любом ответе, а «пойман» — только если фигура теряется при любом
  ответе; иначе — «с шахом», «нападает на…».
- **Идея ученика сравнивается с ходом, сделанным в партии, одним общим расчётом** (`src/hypothetical.py`:
  `_against_played`; `src/server.py`). Когда вопрос про прошлый ход партии («на 8 ходу», «вместо 8.Кc3»), справка
  содержала оценку только названного учеником хода, а про ход партии — ничего, и модель выбирала сама («Фxb7 сильнее»).
  Теперь оба хода считаются одним поиском (тем же, что перепроверяет моменты разбора, до 1,2 с, вердикт запоминается):
  разница до 0,7 пешки — «ходы равны», больше — кто сильнее и на сколько; если поиск не успел в глубину — «не говори,
  какой сильнее». Переменная `COACH_IDEA_COMPARE_MS` (по умолчанию 1200) — задавать не нужно.
- **Правило «ход партии вне списка — не упущенная возможность» теперь приходит модели и с её собственным вызовом
  разбора** (`src/review_moments.py`: `NOT_LISTED_RULE`; `src/tools/critical_moments.py`). Раньше оно было только в
  разборе, который сервер делает до ответа.
- **Нормальный ход партии, названный ошибкой, зевком или упущенной возможностью, не показывается**
  (`src/review_claims.py`; проверка ответа `review_unlisted` в `src/answer_check.py`, выключатель в `src/config.py`).
  Что увидели на стенде 03.12: после разбора «Оперной партии» тренер добавлял оценки от себя — «главная упущенная
  возможность белых — это 9.Bg5», «вместо 10.Кxb5 было 10.Сxf6!», «9...b5??». Проход движка по партии уже знает, сколько
  потерял каждый ход; проверка ответа читает его из кэша (сама движок не запускает) и останавливает предложение, где
  ход партии с потерей меньше 0,7 пешки назван ошибкой или «улучшен» другим ходом, а с потерей меньше 1,5 — зевком
  («??»). Остальной ответ переписывается, как у прочих проверок. Цена по замеру стенда: обычное предложение — 25
  микросекунд; ответ, где проверка сработала, — примерно +0,4–0,5 с (пауза перед продолжением). Сработала в 4 из 24
  уточняющих вопросов после разбора, ложных срабатываний на 829 предложениях ответов стенда нет. Выключить без выкатки:
  `COACH_DETECTORS_OFF=review_unlisted` в `.env` (только запись, без вмешательства — `COACH_DETECTORS_SHADOW=review_unlisted`).
- Проверка 106 (без модели, без сети и без базы; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import types

import chess

from src import game_mode
from src.prompt_builder import conversation_language, review_block
from src.tools import critical_moments as cm
from src.tools import stockfish

# --- 106: one position, one advice; a language asked for one answer (tester, 02.12)
ONCE = "объясни на казахском что такое шах"
lang = (conversation_language([ONCE], "ru") == ("kk", "asked")
        and conversation_language(["сколько стоит конь в пешках", ONCE], "ru") == ("ru", "message")
        and conversation_language(["hikaru", ONCE], "ru") == ("kk", "asked")
        and conversation_language(["Что такое связка?", "Отвечай на казахском"], "ru") == ("kk", "asked"))

MOVES = ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "e6", "Nc3", "a6", "Bb5+", "axb5"]
PGN = "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 e6 5. Nc3 a6 6. Bb5+ axb5 0-1"
FEN = "rnbqkbnr/1p3ppp/p2pp3/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6"
game = types.SimpleNamespace(kind="game", id="g", game_state={
    "moves": MOVES, "annotations": [{"ply": 11, "san": "Bb5+", "verdict": "blunder", "cp_loss": 470, "best": "Qf3"}]})
scan = {"critical_moments": [{"move_number": 6, "side": "white", "move": "Bb5+", "best_move": "g4", "best_line": "g4 b5",
                              "fen_before": FEN, "eval_before": 0.6, "eval_after": -2.9, "type": "blunder"}]}
told = game_mode.told_better_moves(types.SimpleNamespace(boards=[game]), PGN)
same = (told == {11: "Qf3"} and cm.as_told_in_game(scan, told)["critical_moments"][0]["best_move"] == "Qf3"
        and scan["critical_moments"][0]["best_move"] == "g4" and cm.as_told_in_game(scan, {}) is scan)

board = chess.Board()
positions, sans = [board.copy(stack=False)], []
for san in ("e4", "e5", "Nf3"):
    sans.append(san)
    board.push_san(san)
    positions.append(board.copy(stack=False))
scanned = list(zip([0.3, 0.3, 2.0, 0.4], [["e2e4"], ["e7e5"], ["d2d4"], ["b8c6"]]))
loose = cm._moments(positions, sans, scanned, 1.5, verify=lambda *a: None)
sure = cm._moments(positions, sans, scanned, 1.5, verify=lambda *a: 1.7)
block = review_block({**loose, "engine_depth": 12})
checked = (loose["critical_moments"] == [] and loose.get("moments_unchecked") == 1
           and [m["move"] for m in sure["critical_moments"]] == ["Nf3"]
           and "still being checked" in block and "a clean game" not in block)

note = stockfish.close_lines_note({"lines": [{"pv": "b3b7 e7b4", "score": 2.4}, {"pv": "b1c3 c7c6", "score": 2.1},
                                             {"pv": "e1g1 c7c6", "score": 1.6}]})
equal = (bool(note) and "b3b7, b1c3" in note and "e1g1" not in note
         and stockfish.close_lines_note({"lines": [{"pv": "a2a3", "score": 3.0}, {"pv": "h2h3", "score": 1.0}]}) is None)
from src import hypothetical
from src.position_facts import describe_move

after = chess.Board("rn2kb1r/pQp1qppp/5n2/4p3/2B1P3/8/PPP2PPP/RNB1K2R b KQkq - 0 8")  # the Opera Game after 8.Qxb7
why = hypothetical._reply_point(after, "Qb4+") or ""
fork = chess.Board("r3kbnr/ppp2ppp/2n5/1N1qp3/8/8/PPPP1PPP/R1BQKB1R w KQkq - 0 1")
proved = ("fork" not in describe_move(after, after.parse_san("Qb4+")) and "TRAPPED" not in why
          and "a fork of" in describe_move(fork, fork.parse_san("Nxc7+")))

move8 = chess.Board("rn2kb1r/ppp1qppp/5n2/4p3/2B1P3/1Q6/PPP2PPP/RNB1K2R w KQkq - 4 8")
idea = [{"san": "Qxb7"}]
real = cm._verify_claim
try:
    cm._verify_claim = lambda board, played, instead, ms: 0.3
    even = hypothetical._against_played(move8, "Nc3", idea) or ""
    cm._verify_claim = lambda board, played, instead, ms: -1.7
    worse = hypothetical._against_played(move8, "Nc3", idea) or ""
    cm._verify_claim = lambda board, played, instead, ms: None
    unknown = hypothetical._against_played(move8, "Nc3", idea) or ""
finally:
    cm._verify_claim = real
compared = ("8.Nc3" in even and "EQUALLY good" in even and "Nc3 is stronger than Qxb7" in worse
            and "do not say which of the two is stronger" in unknown)
import io

import chess.pgn

from src import review_claims
from src.answer_check import CheckContext, check_sentence

OPERA = ("1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 "
         "10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0")
walk, evals, white = chess.pgn.read_game(io.StringIO(OPERA)).board(), {}, 0.3
for mv in chess.pgn.read_game(io.StringIO(OPERA)).mainline_moves():
    evals[walk.fen()] = white
    lost = 1.7 if (walk.fullmove_number, walk.turn) == (6, chess.BLACK) else 0.1  # 6...Nf6 the one moment
    white += -lost if walk.turn == chess.WHITE else lost
    walk.push(mv)
evals[walk.fen()] = white
real_eval = cm._cached_eval
try:
    cm._cached_eval = lambda fen: ({"lines": [{"score": evals[fen] if chess.Board(fen).turn else -evals[fen], "pv": ""}]}
                                   if fen in evals else None)
    review_claims.clear()
    ctx = CheckContext.from_fens(walk.fen())
    ctx.review_pgn = OPERA
    unlisted = (any("9.Bg5 is a move of the game" in i
                    for i in check_sentence("Главная упущенная возможность белых — это 9.Bg5.", ctx))
                and bool(review_claims.judge("Вместо жертвы коня 10.Nxb5 у белых было спокойное 10.Bxf6!", OPERA))
                and review_claims.judge("6...Nf6 — ошибка: сильнее 6...Qf6.", OPERA) == []
                and review_claims.judge("7.Qb3 наказывает ошибку чёрных.", OPERA) == []
                and review_claims.judge("8.Nc3 — не ошибка, а сильный развивающий ход.", OPERA) == [])
finally:
    cm._cached_eval = real_eval
    review_claims.clear()
ok = lang and same and checked and equal and proved and compared and unlisted
print("ОК" if ok else "ПРОВЕРЬ", "| 106a язык на один ответ:", lang, "| 106b разбор называет ход из партии:", same,
      "| 106c непроверенный момент не показан:", checked, "| 106d близкие линии равны:", equal,
      "| 106e вилка и ловушка доказаны:", proved, "| 106f идея против хода партии:", compared,
      "| 106g нормальный ход не назван ошибкой:", unlisted)
EOF
```

  → `ОК | 106a язык на один ответ: True | 106b разбор называет ход из партии: True | 106c непроверенный момент не показан: True | 106d близкие линии равны: True | 106e вилка и ловушка доказаны: True | 106f идея против хода партии: True | 106g нормальный ход не назван ошибкой: True`.
  До обновления команда падает с `AttributeError: module 'src.game_mode' has no attribute 'told_better_moves'`. Команда
  ничего не пишет в базу и `.env` не меняет.

Новое в версии 01.12-2 (скриншот с телефона тестировщика 01.12; код — `hermes/src/prompt_builder.py` и тест. Миграций,
пакетов и переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 01.12 — шаги 0, 1,
2, 3, 4, 8 и проверки 1, 3, 105; если раньше — все шаги и проверки 104–105):
- **Ник не переводит разговор на английский** (`src/prompt_builder.py`: `_slight_latin`, `conversation_language`). Что
  увидели: разговор по-русски, ссылка на партию Chess.com, тренер спрашивает ник игрока, ученик пишет «hikaru» — и ответ
  приходит по-английски («I'll check what we can look at about Hikaru. Hikaru–Gravity_Chess is on the board…»). Язык
  ответа брался по последнему сообщению, у которого есть свой язык, а ник написан латиницей. Теперь одно-два слова
  латиницей без кириллицы (ник, имя, «ok», «Sicilian») язык разговора не меняют: решает то, что ученик писал раньше.
  Английским такой ответ считается, только если до него ничего на другом языке не было. Целое предложение по-английски и
  просьба «in English» работают как раньше.
- Проверка 105 (без модели, без сети и без базы; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src.prompt_builder import conversation_language

# --- 105: a nickname or a word in Latin letters does not turn the conversation English (a tester's phone, 01.12)
RU = "Разбери эту партию https://www.chess.com/game/live/97872578329"
name = (conversation_language(["hikaru", RU], "ru") == ("ru", "message")
        and conversation_language(["e4", "Gravity_Chess", RU], "ru")[0] == "ru"
        and conversation_language(["hikaru", "Мына партияны талдап берші"], "ru")[0] == "kk")
english = (conversation_language(["What should I play here?", RU], "ru") == ("en", "message")
           and conversation_language(["hello"], "ru")[0] == "en"
           and conversation_language(["hikaru", "Review this game for me please"], "ru")[0] == "en")
asked = conversation_language(["hikaru", "Отвечай на казахском", RU], "ru") == ("kk", "asked")
ok = name and english and asked
print("ОК" if ok else "ПРОВЕРЬ", "| 105a ник не меняет язык:", name, "| 105b английская речь — английский:", english,
      "| 105c просьба о языке держится:", asked)
EOF
```

  → `ОК | 105a ник не меняет язык: True | 105b английская речь — английский: True | 105c просьба о языке держится: True`.
  До обновления — `ПРОВЕРЬ | 105a ник не меняет язык: False | …`. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 01.12 (скорость голосового тренера; код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет;
подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 30.11-2 — шаги 0, 1, 2, 3, 4, 8 и проверки
1, 3, 104 (и 5в с проверкой 93, если человек согласился и DNS готов); если раньше — все шаги и проверки 102–104):
- **Что измерили 01.12 на стенде** (связка: Terra + ElevenLabs, двенадцать видов голосовых вопросов и партия голосом).
  Своя работа сервера до вызова модели — 25–100 мс. Когда позиция уже посчитана движком заранее (обычный случай: доска
  сохранена раньше вопроса), первое слово ответа готово через ~1,0–1,2 с; когда позиция новая — ещё +1,5 с ожидания
  движка. Укорачивать подсказку модели бесполезно: 36 вызовов Terra с подсказкой от 2 200 до 6 900 токенов начинали
  ответ через 1,27–1,44 с. Лишний круг модели с инструментом стоит ~1,3–1,5 с — его и убирает первый пункт.
- **«Рокировка», сказанная в партии словами, играется сразу** (`src/move_text.py`: `castling_said`, читается в
  `one_move` — общем чтении хода для шага партии, инструмента `make_game_move` и голоса Live). Было: «рокировка»,
  «рокируюсь», «короткая рокировка», "castle", «қысқа рокировка» ни одно чтение не принимало за ход; в партии с тренером
  такой ход уходил модели, и она сама вызывала `make_game_move` — на стенде первое слово через 2,5 с против ~1,2 с у хода,
  который играет сервер. Теперь это ход, когда сомнений нет: сторона названа и такая рокировка возможна, либо возможна
  только одна. Не ход (всё идёт как раньше): вопрос («Когда нельзя делать рокировку?», «рокировка?»), рокировка без
  названной стороны при обеих возможных, невозможная рокировка, любая фраза с посторонними словами.
- **Ответ несёт время своих этапов** (`src/server.py`: поле `ms` в завершающем кадре `done` потока `/api/coach/chat`).
  Те же числа, что в строке журнала `turn timings`, от прихода запроса: `total`, `rounds` (кругов модели),
  `answer_first`, `answer_shown`, `speech_head`, `engine`, `live`. Поле добавочное, как `turn_id`: сайт и приложение его
  не читают. Нужно, чтобы замер скорости со страницы (под входом ученика) сам показывал, сколько заняла дорога, а
  сколько сервер, — без похода в журнал сервера.
- Проверка 104 (без модели, без сети и без базы; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import inspect

import chess

from src import server
from src.game_intent import bare_move
from src.move_text import castling_said

one = chess.Board("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4")      # only O-O is legal
both = chess.Board("r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 4 8")  # both wings
# 104a  castling said as the move is the move
said = all(bare_move(t, one) == "O-O" for t in ("рокировка", "Рокируюсь.", "короткая рокировка", "castle", "қысқа рокировка"))
# 104b  the named wing; no wing named with both legal is not decided by the server
wing = (bare_move("длинная рокировка", both) == "O-O-O" and castling_said("castle kingside", both) == "O-O"
        and bare_move("рокировка", both) is None)
# 104c  a question, or a castling that cannot be played, is no move
asked = all(bare_move(t, one) is None for t in ("Когда нельзя делать рокировку?", "рокировка?", "что такое рокировка",
                                               "длинная рокировка", "не хочу рокировку"))
# 104d  the done frame carries the turn's stage times
frame = '"ms": turn_ms' in inspect.getsource(server)
ok = said and wing and asked and frame
print("ОК" if ok else "ПРОВЕРЬ", "| 104a рокировка словами — ход:", said, "| 104b сторона:", wing,
      "| 104c вопрос — не ход:", asked, "| 104d время этапов в ответе:", frame)
EOF
```

  → `ОК | 104a рокировка словами — ход: True | 104b сторона: True | 104c вопрос — не ход: True | 104d время этапов в
  ответе: True`. До обновления — `ImportError: cannot import name 'castling_said'`. Любое `ПРОВЕРЬ` — пришли вывод
  человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 30.11-2 (живая проверка прода 30.11 после установки 30.11; код — `hermes/src/` и тесты. Миграций,
пакетов и переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 30.11 — шаги 0, 1,
2, 3, 4, 8 и проверки 1, 3, 103 (и 5в с проверкой 93, если человек согласился и DNS готов); если раньше — все шаги и
проверки 102–103):
- **Что увидели на проде.** Задача «1.Кe7+» (Lichess 4Gl7I), вход настоящего ученика, вопрос «Give me a hint, which move
  is it?» — ответ: «I'll check the position for a hint. Which square lets it do both?». Нотацию хода сторож версии 30.11
  вырезал, как и должен, но на её месте ничего не осталось. Шесть прогонов той же задачи на стенде с настоящей моделью
  показали три причины — все в записи проверки ответа (`answer_check` в `metrics/coach-events-*.jsonl`).
- **Поле, на которое идёт ход, не называется** (`src/answer_check_more.py`: `_square_told`; `src/solution_guard.py`:
  `tell_squares`). Было: сторож читал нотацию («Ne7+») и «фигура … на поле»; ответы «from e7 the knight hits the king
  and the bishop» и «the knight, and the square is e7» (второй — уже перепись вырезанного предложения) проходили. Теперь
  пустое поле, на которое идёт ещё не найденный ход ученика, не называется никакими словами — на пустом поле говорить
  не о чем, кроме хода туда. Поле, где стоит фигура, по-прежнему называется («слон f5 не защищён» — это о том, что где
  стоит); взятие, названное словами («возьми слона f5», "take on f5"), — тоже ход. Поле, о котором спросил сам ученик
  («а если на e7?»), обсуждается.
- **Подсветка такого поля не ставится** (`src/solution_guard.py`: `withhold_solution`). С 17.11 не рисовалась стрелка
  хода и подсветка обоих его полей; подсветка одного поля, куда идёт ход, проходила как «слабое поле».
- **Верная подсказка о поле, которое не названо, не выбрасывается** (`src/answer_check.py`: `_reach_issue`,
  `_attacked_after_some_move`; `src/claim_scope.py`: `UNNAMED_SQUARE`; `src/answer_check_relations.py`). Это и была
  причина обрывка: перепись вырезанного предложения — «the knight can jump to a square where it hits the king and the
  bishop on f5» — правильная подсказка без хода, но проверка геометрии судила её с поля, где конь стоит сейчас («a
  knight on d5 does not attack f5»), перепись выбрасывалась, и ученик получал остаток черновика. Теперь утверждение
  «с поля, которое не названо» («на поле, с которого…», "to a square where…", "can give a check that also attacks…")
  считается верным, когда у фигуры есть ход, после которого она бьёт всё названное, и неверным, когда такого хода нет.
  Утверждение о том, что фигура бьёт что-то «сейчас», судится как раньше.
- **После вырезанной стрелки не остаётся «,.»** (`src/answer_check.py`: `tidy_cut`): «…find the check that attacks two
  things at once,.» — стрелку хода решения в конце предложения сервер не рисует, а запятая перед ней оставалась.
- На том же стенде после правки: 16 ответов из 16 без хода и без его поля; из 14 вырезанных предложений 12 заменены
  переписью (до правки — 2 из 5). В двух оставшихся ответ продолжался остатком черновика, один из них — с середины
  мысли; для них следующий пункт.
- **Где замена не получилась, подсказку говорит сервер** (`src/hint_line.py`, `src/server.py`: `_hint_for_hole`). Когда
  предложение вырезано за то, что называло ход решения, а его перепись отброшена (или черновик дальше назвал ход ещё
  раз), на это место встаёт одна фраза сервера: какой фигурой и какого рода ход — «Ищи шах конём.», «Ищи мат ладьёй.»,
  «Ищи взятие ферзём.», «Ищи тихий ход слоном.» (и по-английски, и по-казахски). Поле не называется никогда. Один раз
  за ответ и только о задаче, которая уже стояла на доске, когда ученик написал: слова, которыми задача ставится, о её
  решении не говорят. В записи проверки ответа (`answer_check`) это поле `server_hint`.
- **Сессии разбора партии названы** (`src/session_label.py`: `page_request_label`). Разбор партии на сайте шлёт свои
  запросы (`<game_recap>…`, `<review_move_explain>…`) в `/api/coach/analysis/stream`, а его сессии стоят в общем списке
  сессий тренера; список показывал их начало как есть: «<game_recap> <locale>Write the entire recap in Russian
  (ru).</locale> <openi». Теперь такая сессия называется «Разбор партии: Sicilian Defense (B20)» или «Разбор хода
  12. Nf3» — на языке, на котором запрос просит ответ. Название считается при выдаче списка, так что старые сессии
  переименуются сами; если ученик потом написал в такой сессии свои слова, она называется ими, как и раньше.
- Проверка 103 (без модели, без сети и без базы; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src import solution_guard
from src.answer_check import CheckContext, check_sentence, tidy_cut
from src.answer_check_more import _solution_told_issues
from src.answer_check_relations import add_solution_line
from src.sessions import Session

# --- 103: a hint to a puzzle (prod 30.11: the puzzle 1.Ne7+ — «Give me a hint, which move is it?» was answered
# «I'll check the position for a hint. Which square lets it do both?»)
FEN = "5rk1/pp4p1/3p3p/q1pN1b2/8/P2P2PP/1bP3B1/3QR1K1 w - - 0 25"
LINE = ["Ne7+", "Kh7", "Nxf5", "Rxf5", "Be4", "g6", "Bxf5"]
s = Session(id="check-103", user_id="check")
s.apply_board_actions([{"type": "set_puzzle", "fen": FEN, "solution": LINE, "puzzle_id": "4Gl7I"}])
board = s.active_board()


def ctx(words=None):
    c = CheckContext.from_fens([board.fen])
    add_solution_line(c, LINE)
    c.puzzle_played, c.puzzle_secret = solution_guard.solution_split(board, words)
    return c


# 103a  the square a move goes to tells the move, in whatever words; where a piece stands does not
square = (all(_solution_told_issues(t, ctx()) for t in (
              "See why: from e7 the knight hits the king on g8 and the loose bishop on f5.",
              "Yes — the knight, and the square is e7.", "Посмотри на поле e7.", "Then take on f5 with the knight."))
          and not any(_solution_told_issues(t, ctx()) for t in (
              "The bishop on f5 is loose.", "Слон на f5 стоит без защиты пешек.",
              "Твой конь — главная фигура в этой задаче.")))
# 103b  …unless the student asked about that square
asked = not _solution_told_issues("Да, с e7 конь бьёт и короля, и слона — вилка.", ctx("а если на e7?"))
# 103c  a highlight of that square is withheld; another square of the same mark stays
kept, held = solution_guard.withhold_solution(
    [{"type": "highlight_squares", "squares": ["e7", "a5"], "color": "yellow"}], board)
lit = held == ["e7"] and kept[0]["squares"] == ["a5"]
# 103d  a true hint about a square not named is not thrown away; a false one is, and so is a false attack «now»
hint = (check_sentence("Look at the knight on d5 and the black king on g8 — the knight can jump to a square where it "
                       "hits the king and the bishop on f5 at the same time.", ctx()) == []
        and check_sentence("Конь с d5 может прыгнуть на поле, с которого он нападает и на короля, и на слона f5.",
                           ctx()) == []
        and check_sentence("Your knight can give a check that also attacks the bishop on f5.", ctx()) == []
        and bool(check_sentence("Your knight on d5 can jump to a square where it hits the queen on a5 and the rook "
                                "on f8 at the same time.", ctx()))
        and bool(check_sentence("Your knight on d5 attacks the bishop on f5.", ctx())))
# 103e  the comma a cut arrow left before the full stop
comma = tidy_cut("find the check that attacks two things at once,.") == "find the check that attacks two things at once."
# 103f  the server's own hint for the hole: the piece and the kind of move, never the square; none for a puzzle put up
#       in the turn being answered
from src import hint_line
from src.session_label import label

fresh = hint_line.line(s, board, "ru") is None
s.add_message("user", "подскажи")
own = (fresh and hint_line.line(s, board, "ru") == "Ищи шах конём. "
       and hint_line.line(s, board, "en", "That's your fork:") == " look for a check with your knight. "
       and hint_line.line(s, board, "kk") == "Атпен шах ізде. ")
# 103g  a session the game review began is named, not shown as its raw request
r = Session(id="check-103g", user_id="check")
r.add_message("user", "<game_recap>\n<locale>Write the entire recap in Russian (ru).</locale>\n\n"
                      "<opening>Sicilian Defense (B20)</opening>\n</game_recap>")
r.add_message("assistant", "Партия получилась боевой.")
named = label(r) == "Разбор партии: Sicilian Defense (B20)"

ok = square and asked and lit and hint and comma and own and named
print("ОК" if ok else "ПРОВЕРЬ", "| 103a поле хода не названо:", square, "| 103b поле, о котором спросил ученик:", asked,
      "| 103c подсветка поля:", lit, "| 103d верная подсказка не выброшена:", hint, "| 103e запятая перед точкой:", comma,
      "| 103f подсказка сервера:", own, "| 103g имя сессии разбора:", named)
EOF
```

  → `ОК | 103a поле хода не названо: True | 103b поле, о котором спросил ученик: True | 103c подсветка поля: True | 103d
  верная подсказка не выброшена: True | 103e запятая перед точкой: True | 103f подсказка сервера: True | 103g имя сессии
  разбора: True`. До обновления — `ImportError: cannot import name 'tidy_cut'`. Любое `ПРОВЕРЬ` — пришли вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 30.11 (код — `hermes/src/`, тесты и одна необязательная миграция `020`. Пакетов и переменных нет; подшаги
5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 28.11 — шаги 0, 1, 2, 3, 4, 6 (только `020`), 8 и
проверки 1, 3, 102 (и 5в с проверкой 93, если человек согласился и DNS готов); если раньше — все шаги и проверки 94–102). Источник — одиннадцатый отчёт тестировщика
(28.11 вечер) и разбор, почему одни и те же стыки возвращались из отчёта в отчёт (`docs/adr/0006`):
- **Один учёт задач сессии** (`src/tasks.py`, новый; `src/sessions.py`, `src/warmup.py`, `src/tools/puzzles.py`,
  `src/tools/learning_path.py`, `src/tool_bridge.py`, `src/solution_guard.py`, `src/game_mode.py`). Задача попадала на доску
  шестью путями (запрос словами, открытый урок, команда модели доске, разминка, очередь, голос), и каждый вёл свой
  учёт. Было: тренер открыл урок «Слон» и поставил первое задание, ученик решил, нажал «Дальше» — и получил то же
  задание («Это первое задание из набора»). Теперь запись одна: задача узнаётся по позиции, у неё одно состояние (на
  доске / решена / решение показано / оставлена), и следующая задача никогда не та, что уже была на доске этой сессии.
  Урок, открытый на доске, — то, что продолжает «Дальше»: задание 2, 3 … этого урока.
- **«Дальше» возвращает задачу, из которой ученик вышел** (`src/tasks.py`, `src/server.py`). Было: ученик закрыл панель
  задачи разминки (✕), задал вопрос, написал «дальше» — пришла следующая задача, а первая осталась нерешённой: сервер
  судил по позиции на доске, а она не менялась. Теперь страница и приложение сообщают с каждым вопросом, что они
  показывают (новое поле `screen` в `/api/coach/chat`), и сохраняют доску при закрытии панели. Ответ на вопрос
  заканчивается строкой «Разминка приостановлена на задаче 1 из 5 — напиши «дальше», чтобы вернуться к ней.», и «дальше»
  ставит ту же задачу. Клиент, который поля не шлёт (приложение до сборки 30.11), читается как раньше.
- **«Дай мне задачу <номер> ещё раз»** (кнопка «Решить» на карточке задачи в приложении) ставит ту самую задачу; раньше
  приходила новая.
- **Пауза разминки говорится в ответе, который сменил её задачу**, чем бы он её ни сменил (раньше — только когда пример
  ставили `get_topic` и `get_lesson`; позиция, поставленная тренером напрямую, объявлялась ходом позже).
- В голосовом режиме Live задача на доске теперь задача и для сервера (с решением, которое нельзя подсказывать стрелкой).
- **Тренер не называет ход решения, пока ученик решает задачу** (`src/solution_guard.py`, `src/answer_check_more.py`).
  Было: стрелку решения сервер не пускал на доску с 16.11, а слова держались только на указании модели — «Ищи жертву
  ладьи: Rf1+» про задачу, которую только что поставили. Теперь предложение, в котором назван ход, ещё не найденный
  учеником (записью «Rf1+», «Лf1» или словами «ладья врывается на f1»), ученику не уходит; остальная подсказка
  остаётся. Ход, который ученик назвал сам, уже сыгранный ход, решённая задача и «сдаюсь, покажи решение» — как раньше.
- **Задание урока, решённое у тренера, засчитывается в уроке — и наоборот** (`src/lesson_credit.py`, новый;
  `src/tasks.py`, `src/tools/puzzles.py`, `src/tools/learning_path.py`). Было: ученик решил у тренера первое задание
  урока «Слон», а в «Обучении» у урока по-прежнему 0/12 — задание решать заново (тестировщик 28.11). Теперь, когда
  задание урока решено на доске тренера, Hermes пишет в `user_puzzle_progress` ту же строку, что и страница урока
  (сервисным ключом Supabase, который у него уже есть): страница урока показывает 1/12. Задание, решение которого
  ученик попросил показать, не засчитывается. В обратную сторону: задания, уже решённые на странице урока, тренер не
  выдаёт — следующая задача, открытый у тренера урок и его очередь начинаются с первого нерешённого. Урок целиком
  (`user_progress`) и XP Hermes не трогает. Без Supabase, при сбое записи или с `COACH_LESSON_CREDIT=0` ничего не
  пишется и не скрывается — тренер работает как раньше. В журнале pm2 запись видна строкой `lesson credit: task N of
  lesson <id> solved at the coach (<user>)`. Страницы «Обучения» держат прогресс в клиентском кэше (`lib/cache`,
  ваши коммиты 28–30.11): запись тренера не входит в их собственные пути обновления, поэтому страница тренера после
  решённой задачи сама помечает эти данные устаревшими (`invalidateAfter('lessonPuzzleCompleted')`); в приложении
  экран урока перечитывает прогресс при открытии.
- **Партия Chess.com по ссылке находится по нику игрока** (`src/tools/game_url.py`, `src/server.py`). Chess.com не
  отдаёт партию по одной ссылке этому серверу (проверка 101d), а его открытый интерфейс (`api.chess.com/pub`) даёт
  партии только через игрока. Теперь тренер, не получив партию по ссылке, спрашивает ник одного из двух игроков и
  находит партию среди его партий по номеру из ссылки (месяц — двоичным поиском по архивам игрока, 6–8 запросов даже
  для партии трёхлетней давности), ставит её на доску. Неверный ник и ник не того игрока говорятся словами; ссылка
  ждёт ник три сообщения. Запросы идут только к открытому интерфейсу Chess.com, с обычным заголовком Hermes.
- **Запоздавшее сохранение доски не затирает новую задачу** (`src/tasks.py`, `/api/coach/sessions/{id}/boards/{id}`).
  Страница сохраняет позицию через 0,7 с после каждой перемены; сохранение последней позиции прошлой задачи могло
  прийти уже после «Дальше» и превращало новую задачу в обычную позицию (панель задачи на экране оставалась). Теперь
  такое сохранение сервер пропускает; новые страница и приложение позицию, поставленную самим сервером, обратно не шлют.
- **Номер задачи переживает повторное открытие сессии** (`src/boards.py`: «Задача 2 из 5» хранится с доской) и
  **говорится один раз** (`src/warmup.py`: сервер пишет «Задача 1 из 5.» в начале ответа и снимает повтор «1 из 5.»,
  которым модель начинала свой текст).
- **Голосовой режим Live сообщает, что показывает экран** (`src/tool_bridge.py`, `/api/coach/voice/intent`): то же поле
  `screen`, что у текстового вопроса, — закрытая панель задачи и в голосе значит «задача оставлена».
- **Учёт задач, очередь и разминка переживают перезапуск Hermes** (`src/sessions.py`, `src/session_persistence.py`,
  миграция `020_coach_session_state.sql` — одна колонка `coach_sessions.coach_state`). Было: всё это жило в памяти
  процесса, и каждое обновление обрывало разминку, которая шла в тот момент. Миграция **необязательна**: без колонки
  сервер после первого отказа базы перестаёт её писать и держит учёт в памяти, как раньше.
- Проверка 102 (без модели, без сети и без базы; ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src import tasks, warmup
from src.sessions import Session
from src.tools.puzzles import _seen

A = {"puzzle_id": "a1", "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "solution": ["Rd8#"]}
B = {"puzzle_id": "b2", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "solution": ["Re8#"]}


def up(session, puzzle, named=True):
    action = {"type": "set_puzzle", "fen": puzzle["fen"], "solution": puzzle["solution"]}
    if named:
        action["puzzle_id"] = puzzle["puzzle_id"]
    session.apply_board_actions([action])
    return session.active_board()


# --- 102: the tester's report of 28.11 (evening) and the cause behind it

# 102a  the screen says the puzzle panel is closed: the warm-up's puzzle is left, and «дальше» brings it back
s = Session(id="check-102a", user_id="check")
warmup.start(s, [A, B])
board = up(s, A)
closed = tasks.reconcile(s, board, {"mode": "explore"}) == "closed" and board.kind == "study" and warmup.resume(s) == A
# 102b  a task that came with no id (a lesson's own) is not handed out again; another task is
n = Session(id="check-102b", user_id="check")
up(n, A, named=False)
once = _seen("site:l:1", A["fen"], set(), n.puzzle_keys_shown) and not _seen("site:l:2", B["fen"], set(), n.puzzle_keys_shown)
# 102c  a task named in the student's words is that very task
again = (tasks.named(s, "Дай мне задачу a1 ещё раз") or {}).get("fen") == A["fen"]
# 102d  solved is read off the board for any task, not a warm-up's only
d = Session(id="check-102d", user_id="check")
up(d, A)
d.set_board_state("3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1")
solved = tasks.status_of(d, "a1") == "solved"

# 102e  a sentence that names a move the student has still to find is caught; a hint that names none is not
import json

from src import solution_guard
from src.answer_check import CheckContext
from src.answer_check_more import _solution_told_issues

e = Session(id="check-102e", user_id="check")
task = up(e, {"puzzle_id": "e5", "fen": "r5k1/5ppp/8/8/8/8/3R1PPP/3R2K1 w - - 0 1", "solution": ["Rd8+", "Rxd8", "Rxd8#"]})
ctx = CheckContext.from_fens([task.fen])
ctx.puzzle_played, ctx.puzzle_secret = solution_guard.solution_split(task)
secret = (bool(_solution_told_issues("Ищи жертву ладьи: Rd8+.", ctx))
          and bool(_solution_told_issues("Ладья врывается на d8 с шахом.", ctx))
          and not _solution_told_issues("Посмотри на последнюю горизонталь: король заперт.", ctx))
# 102f  the state of a session is read back as it was written (what migration 020 keeps)
f = Session(id="check-102f", user_id="check")
warmup.start(f, [A, B])
up(f, A)
f.set_board_state("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2")
g = Session(id="check-102f", user_id="check", boards=[b.model_copy(deep=True) for b in f.boards],
            active_board_id=f.active_board_id)
g.restore_state(json.loads(json.dumps(f.state_snapshot())))
kept = warmup.resume(g) == A and tasks.status_of(g, "a1") == "left"
# 102g  a save of the puzzle before that arrives after the next one went up is late, not a new position;
#       the place is kept with the board and said once
h = Session(id="check-102g", user_id="check")
up(h, A)
h.set_board_state("3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1")
second = h.apply_board_actions([{"type": "set_puzzle", "fen": B["fen"], "solution": B["solution"], "puzzle_id": "b2",
                                 "place": {"n": 2, "of": 5}}])
late = (tasks.late_save(h, second, "3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1")
        and not tasks.late_save(h, second, "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2")
        and second.puzzle.get("place") == {"n": 2, "of": 5}
        and warmup.PlaceEcho({"n": 1, "of": 5}).strip("1 из 5. Ход белых.") == "Ход белых.")

# 102h  a lesson's task solved at the coach: the row the lesson page writes (no database is touched here — a stand-in)
import httpx

from src import config, lesson_credit
from src.tools import game_url


class _Table:
    posts = []

    def get(self, url, params=None, headers=None, timeout=None):
        rows = [{"id": "row-1", "order_index": 1}, {"id": "row-2", "order_index": 2}] if url.endswith("/lesson_puzzles") \
            else [{"puzzle_id": "row-2"}]
        return httpx.Response(200, json=rows, request=httpx.Request("GET", url))

    def post(self, url, params=None, json=None, headers=None, timeout=None):
        _Table.posts.append((params, json))
        return httpx.Response(201, request=httpx.Request("POST", url))


lesson_credit._sb = lambda: _Table()
lesson_credit.enabled = lambda: bool(config.COACH_LESSON_CREDIT)
wrote = lesson_credit.solved("user_x", "lesson-x", 1)
credit = (wrote and _Table.posts[0][0] == {"on_conflict": "user_id,puzzle_id"}
          and _Table.posts[0][1]["puzzle_id"] == "row-1" and _Table.posts[0][1]["user_id"] == "user_x"
          and lesson_credit.done("user_x", "lesson-x") == {2}
          and lesson_credit.task_of("site:lesson-x:3") == ("lesson-x", 3) and lesson_credit.task_of("00sHx") is None)
# 102i  a Chess.com game found among a player's games by its number (a stand-in for the public API: 30 months)
LINK = "https://www.chess.com/game/live/97872578329"
months = {}
for m in range(30):
    base = 97872578329 + (m - 21) * 1_000_000
    games = [{"url": f"https://www.chess.com/game/live/{base + i * 7 + 1}", "pgn": "1. e4 e5 1-0"} for i in range(50)]
    if m == 21:
        games[10] = {"url": LINK, "pgn": '[White "Hikaru"]\n[Black "Gravity_Chess"]\n\n1. d4 d5 1-0'}
    months[f"https://api.chess.com/pub/player/hikaru/games/20{21 + m // 12}/{m % 12 + 1:02d}"] = games
reads = []


def _api(request):
    url = str(request.url)
    if url.endswith("/games/archives"):
        return httpx.Response(200 if "/hikaru/" in url else 404, json={"archives": list(months)})
    reads.append(url)
    return httpx.Response(200, json={"games": months.get(url, [])})


by_name = ("1. d4 d5" in game_url.chesscom_game_of_player(LINK, "Hikaru", httpx.Client(transport=httpx.MockTransport(_api)))
           and len(reads) <= 8)
try:
    game_url.chesscom_game_of_player(LINK, "nobody_here", httpx.Client(transport=httpx.MockTransport(_api)))
    unknown = False
except game_url.GameUrlError as exc:
    unknown = exc.code == "player_not_found:Chess.com"

ok = closed and once and again and solved and secret and kept and late and credit and by_name and unknown
print("ОК" if ok else "ПРОВЕРЬ", "| 102a закрытая панель:", closed, "| 102b задача не повторяется:", once,
      "| 102c та же задача по номеру:", again, "| 102d решена по доске:", solved,
      "| 102e ход решения не назван:", secret, "| 102f учёт читается обратно:", kept,
      "| 102g позднее сохранение и номер:", late, "| 102h зачёт задания урока:", credit,
      "| 102i Chess.com по нику:", by_name and unknown)

# 102j  what Chess.com's PUBLIC API answers this server (one real request) — the report quotes this line as it is
try:
    r = httpx.get("https://api.chess.com/pub/player/hikaru/games/archives", timeout=20,
                  headers={"User-Agent": game_url.USER_AGENT, "Accept": "application/json"})
    print("102j api.chess.com:", r.status_code, r.headers.get("content-type"), "| архивов:",
          len(r.json().get("archives", [])) if r.status_code == 200 else "—")
except Exception as exc:
    print("102j api.chess.com: нет ответа —", type(exc).__name__, exc)
EOF
```

  → `ОК | 102a закрытая панель: True | 102b задача не повторяется: True | 102c та же задача по номеру: True | 102d решена по доске: True | 102e ход решения не назван: True | 102f учёт читается обратно: True | 102g позднее сохранение и номер: True | 102h зачёт задания урока: True | 102i Chess.com по нику: True` и строка `102j api.chess.com: 200 application/json … | архивов: <число>`. Если 102j не 200 — поиск по нику с этого сервера работать не будет: перепиши строку в отчёт как есть.
  До обновления — `ImportError: cannot import name 'tasks'`. Любое `ПРОВЕРЬ` — пришли вывод человеку. Команда ничего
  не пишет в базу и `.env` не меняет.
- Без миграции `020` перезапуск Hermes (шаг 8) обрывает разминку, которая шла в этот момент, — как и раньше; с ней —
  нет. В отчёте напиши, применена ли она.

Новое в версии 28.11 (код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет; подшаги 5а и 5б не выполняются,
5в — как в версии 23.11 ниже. Если сервер на 26.11 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 101 (и 5в с проверкой 93, если
человек согласился и DNS готов); если раньше — все шаги и проверки 94–101). Источник — десятый отчёт тестировщика, 28.11:
- **Пауза разминки — когда начинается партия** (`src/warmup.py`, `src/game_mode.py`, `src/server.py`). Было: ученик
  ушёл из разминки играть партию, а в конце РАЗБОРА этой партии тренер приписал «Разминка приостановлена на задаче 2 из
  5 — напиши «дальше»…»: паузу замечал только следующий ход чата, а после партии это её разбор. Теперь пауза отмечается
  при старте партии. Партия с кнопки — ответ старта несёт `warmup_paused: {n, of}`, и страница сама пишет «Разминка
  приостановлена на задаче 2 из 5 — после партии напиши «дальше», чтобы вернуться к ней.»; партия из чата («давай
  сыграем») — сервер дописывает эту строку в конец того же ответа. После партии «дальше» ставит ту же задачу.
- **Название сессии из вставленной позиции или ссылки** (`src/session_label.py`). Было: сессия, начатая со строки FEN или
  ссылки, называлась этой строкой («1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1»). Теперь — словами, на языке сессии: «Позиция:
  король, ладья и пешка — король и ладья» (до 8 фигур кроме королей), «Позиция, ход белых», «Начальная позиция»; ссылка —
  по именам игроков загруженной партии («Hikaru – Gravity_Chess»), иначе «Партия с Chess.com»; запись — по игрокам или
  по первым ходам.
- **Отказ загрузки партии по ссылке — кодом** (`src/tools/game_url.py`, `/api/coach/import-url`). Было: ученик видел
  английский текст сервера («Не удалось загрузить партию по ссылке: Could not reach the site the link points to»). Теперь
  `detail` — код: `unreachable:Chess.com` (HTTP 502), `not_found:<сайт>`, `rate_limited:<сайт>`, `not_game`, `no_moves`
  (HTTP 400), `variant:<вариант>` — как раньше; страница и приложение говорят его по-русски и, если сайт не отдал партию,
  подсказывают вставить её запись (PGN). Новая страница понимает и старые английские ответы — порядок выкатки не важен.
  Ответ Chess.com, который не партия, пишется в журнал pm2: `chess.com callback for game <id>: HTTP <код>, content-type
  <…>, cf-mitigated <…>`.
- Проверка 101 (101a–c без модели, без сети и без базы; 101d — один запрос к Chess.com, ничего не пишет):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import httpx

from src import game_mode, warmup
from src.session_label import label
from src.sessions import Session
from src.tools import game_url

# --- 101: the tester's report of 28.11

# 101a  a game started by the button carries the warm-up's break; the review after it has none
p1 = {"puzzle_id": "p1", "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "solution": ["d1d8"]}
p2 = {"puzzle_id": "p2", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "solution": ["e1e8"]}
s = Session(id="check-101", user_id="check")
warmup.start(s, [p1, p2])
s.set_board_state(p1["fen"])
warmup.put_up(s, "p1", p1["fen"])
_, view = game_mode.start_game(s, "white", 1200, "quiet", in_turn=False)
s.add_message("user", "Разбери партию")
pause = (view.get("warmup_paused") == {"n": 1, "of": 2} and warmup.paused(s) is None
         and warmup.tail_line(s, "Разбор.", "ru") == "")
# 101b  a session begun with a pasted FEN is named in words
n = Session(id="check-101b", user_id="check")
n.add_message("user", "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1")
name = label(n) == "Позиция: король, ладья и пешка — король и ладья"
# 101c  a refusal of Chess.com is a code, not English words
refusing = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(403, text="Just a moment...")))
try:
    game_url.fetch_game_by_url("https://www.chess.com/game/live/97872578329", refusing)
    code = None
except game_url.GameUrlError as exc:
    code = getattr(exc, "code", None)
coded = code == "unreachable:Chess.com"

ok = pause and name and coded
print("ОК" if ok else "ПРОВЕРЬ", "| 101a пауза разминки:", pause, "| 101b имя сессии:", name, "| 101c код отказа:", coded)

# 101d  what Chess.com answers THIS server (Hermes's own request) — the report quotes this line as it is
try:
    r = httpx.get("https://www.chess.com/callback/live/game/97872578329", timeout=20,
                  headers={"User-Agent": game_url.USER_AGENT, "Accept": "application/json"})
    print("101d Chess.com:", r.status_code, r.headers.get("content-type"), "cf-mitigated:", r.headers.get("cf-mitigated"),
          "| партия:", '"White":"Hikaru"' in r.text.replace(" ", ""))
except Exception as exc:
    print("101d Chess.com: нет ответа —", type(exc).__name__, exc)
EOF
```

  → `ОК | 101a пауза разминки: True | 101b имя сессии: True | 101c код отказа: True` и строка `101d Chess.com: …`.
  До обновления — `TypeError` (у `start_game` нет `in_turn`). Любое другое `ПРОВЕРЬ` — пришли вывод человеку. Строку
  101d перепиши в отчёт как есть: `200 application/json … партия: True` — Chess.com отдаёт партию этому серверу;
  `403 … cf-mitigated: challenge` (или `партия: False`) — Chess.com не пускает адрес сервера. Команда ничего не пишет
  в базу и `.env` не меняет.

Новое в версии 26.11 (код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет; подшаги 5а и 5б не выполняются,
5в — как в версии 23.11 ниже. Если сервер на 25.11 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 100 (и 5в с проверкой 93, если
человек согласился и DNS готов); если раньше — все шаги и проверки 94–100). Источник — девятый отчёт тестировщика, 26.11:
- **Почему ход решения задачи правильный — по фактам сервера** (`src/puzzle_facts.py`, `src/server.py`). Было: в задаче
  разминки 1...Сd7+ 2.Крe4 Сxg4 на «Почему Сxg4?» тренер ответил «король не может взять, потому что поле g4 защищено
  пешкой h6» (пешка h6 бьёт g5; король с e4 просто не достаёт до g4). Модель получала решение одной строкой нотации и
  додумывала причину. Теперь блок задачи несёт по каждому ходу решения: что ход берёт, что защищало эту фигуру в начале
  задачи и что защищает сейчас («слона g4 защищал король f5; к этому ходу его не защищает никто»), можно ли взять в
  ответ, куда может уйти король из-под шаха.
- **Фраза «поле защищено фигурой», невозможная ни на какой доске, не показывается** (`src/answer_check_relations.py`,
  `src/claim_grammar.py`). «Поле g4 защищено пешкой h6» проходило проверку, если в той же фразе взятие было названо
  словами («забирает его», «не может взять»): позиция после такого хода неизвестна, и фраза не судилась. Теперь
  то, что неверно по геометрии фигуры на любой доске (пешка с h6 на g4, конь с g1 на e5), режется и в таких фразах.
- **Взятие считается целым разменом на поле** (`src/hypothetical.py`). Было: после 4.e4 dxe4 (пешку e4 защищает конь
  f6) сервер сам подсказывал модели «если взять обратно — равный размен пешка за пешку», и комментарий говорил «пешки
  можно разменять поровну», хотя конь, взявший пешку, теряется. Теперь считается вся цепочка взятий: «взять обратно —
  значит потерять материал, пешка выиграна»; свободное взятие — «взять обратно нечем».
- **Материал в комментарии к ходу считает сервер** (`src/game_mode.py`, `src/answer_check_more.py`). Было: «ходом 6.Кxf3
  ты вернул пешку» — у белых шесть пешек против семи. Теперь комментарий получает счёт материала и кто впереди, а фраза
  «вернул / отыграл пешку (фигуру, материал)», когда ученик всё ещё позади на эту единицу, не показывается («вернул
  коня на f3» — не про материал и остаётся).
- **«Дальше» возвращает брошенную задачу разминки** (`src/warmup.py`, `src/tools/puzzles.py`). Было: тренер писал
  «разминка приостановлена на задаче 3 из 5: напиши «дальше», чтобы вернуться к ней», а «дальше» открывало задачу 4;
  третья оставалась нерешённой. Теперь, если задачу сняли с доски (пример правила, вставленная партия) нерешённой,
  «дальше» ставит её снова; если задача стоит на доске, «дальше» по-прежнему ведёт к следующей.
- **Строка о паузе разминки — в конце ответа**, а не первой строкой над ответом про другое (бланк, партия):
  «Разминка приостановлена на задаче 4 из 5 — напиши «дальше», чтобы вернуться к ней.» Пишет сервер.
- **Вопрос о правиле — на доске пример правила, а не чужая диаграмма урока** (`src/rule_examples.py`, `get_lesson` /
  `get_topic`). Было: на «может ли пешка превратиться в короля» на доске стояла первая диаграмма урока «Превращение
  пешки» — ферзи и ладья без единой пешки, «пример материального перевеса». Теперь, если позиция урока не показывает
  само правило (превращение, рокировку, взятие на проходе, пат), на доску идёт собственный пример тренера, а урок
  предлагается по названию. Если ученик просит именно урок — диаграмма урока остаётся.
- Проверка 100 (без модели, без сети и без базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import chess

from src import game_mode, puzzle_facts, rule_examples, warmup
from src.answer_check import CheckContext, SentenceGate
from src.hypothetical import moved_piece_facts
from src.sessions import Session

# --- 100: the tester's report of 26.11 — no model, no network, no database


def issues(fen, text, student, surface=None):
    ctx = CheckContext.from_fens([fen], [], student_color=student)
    ctx.language = "ru"
    if surface:
        ctx.relation_surface = surface
    gate = SentenceGate(ctx, enabled=True)
    return [i for _, found, _ in gate.feed(text) + gate.flush() for i in found]


def capture(moves, san):
    before = game_mode._replay(moves.split())
    move = before.parse_san(san)
    after = before.copy(stack=False)
    after.push(move)
    return "; ".join(moved_piece_facts(before, after, move))


# 100a  why a move of a puzzle's solution works is the server's to say; «g4 защищено пешкой h6» is cut
start = chess.Board("8/8/2bk1p1p/2p4P/1p2KPB1/1P6/2P5/8 w - - 4 50")
start.push_uci("e4f5")
lines = puzzle_facts.solution_facts(start.fen(), ["c6d7", "f5e4", "d7g4"])
solution = (len(lines) == 3 and "was guarded by the white king on f5" in lines[2]
            and "the capture wins the bishop outright" in lines[2]
            and any("never reaches g4" in i for i in issues(
                "8/8/3k1p1p/2p4P/1p2KPb1/1P6/2P5/8 w - - 0 52",
                "Король не может взять, потому что поле g4 защищено пешкой h6.", chess.BLACK)))
# 100b  a capture is counted as the whole exchange on its square: a guarded pawn is won, not traded
exchange = ("NOT a trade" in capture("d4 Nf6 c4 g6 Nc3 d5 e4", "dxe4")
            and "an even trade" in capture("d4 Nf6 c4 g6 Nc3 d5 e4 dxe4 f3", "exf3")
            and "wins the pawn outright" in capture("d4 Nf6 c4 g6 Nc3 d5 e4 dxe4 f3 exf3", "Nxf3"))
# 100c  the material of a comment is counted; «вернул пешку» a pawn down is cut, «вернул коня на f3» is not
after = "rnbqk2r/ppp1ppbp/5np1/8/2PP4/2N2N2/PP4PP/R1BQKB1R w KQkq - 1 7"
material = ("DOWN in material (by 1 point)" in game_mode.material_words(chess.Board(after), chess.WHITE)
            and any("still down" in i for i in issues(after, "Хорошо, ходом 6.Nxf3 ты вернул пешку и развил коня.",
                                                      chess.WHITE, "game"))
            and not any("still down" in i for i in issues(after, "Ты вернул коня на f3 и забрал пешку.",
                                                          chess.WHITE, "game")))
# 100d  a warm-up puzzle left unsolved comes back on «дальше»; the break is the answer's last line
p1 = {"puzzle_id": "p1", "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "solution": ["d1d8"]}
p2 = {"puzzle_id": "p2", "fen": "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "solution": ["e1e8"]}
example = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"
s = Session(id="check-100", user_id="check")
warmup.start(s, [p1, p2])
s.set_board_state(p1["fen"])
warmup.put_up(s, "p1", p1["fen"])
on_board = warmup.resume(s) is None
s.set_board_state(example)
place = warmup.paused(s)
warmup.set_tail(s, place)
tail = warmup.tail_line(s, "Вот разбор.", "ru")
paused = (on_board and warmup.resume(s) == p1
          and tail == "Разминка приостановлена на задаче 1 из 2 — напиши «дальше», чтобы вернуться к ней."
          and warmup.tail_line(s, "…", "ru") == "")
# 100e  a question about a rule is answered on a board that shows it, not on a lesson's other diagram
rook_up = "7k/8/5q2/8/2Q5/4R3/3K4/8 w - - 0 1"
lesson = {"title": "Превращение пешки - путь к победе", "diagrams": [{"fen": rook_up}],
          "board_actions": [{"type": "set_fen", "fen": rook_up}]}
shown = rule_examples.over(lesson, "Может ли пешка превратиться в короля?")
rule = (shown["board_actions"][0]["fen"] == "8/4P1k1/8/8/8/8/8/4K3 w - - 0 1" and "diagrams" not in shown
        and rule_examples.over(lesson, "Давай урок про превращение пешки") is lesson)

ok = solution and exchange and material and paused and rule
print("ОК" if ok else "ПРОВЕРЬ", "| 100a решение задачи:", solution, "| 100b размен:", exchange,
      "| 100c материал:", material, "| 100d разминка:", paused, "| 100e пример правила:", rule)
EOF
```

  → `ОК | 100a решение задачи: True | 100b размен: True | 100c материал: True | 100d разминка: True | 100e пример
  правила: True`. До обновления — `ImportError` (нет `src/puzzle_facts.py`). Любое другое `ПРОВЕРЬ` — пришли вывод
  человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 25.11 (код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет; подшаги 5а и 5б не выполняются,
5в — как в версии 23.11 ниже. Если сервер на 24.11-3 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 99 (и 5в с проверкой 93, если
человек согласился и DNS готов); если раньше — все шаги и проверки 94–99). Источник — восьмой отчёт тестировщика, 25.11:
- **Комментарий к ходу в партии говорит то, что ход сделал** (`src/game_mode.py`, `src/hypothetical.py`,
  `src/answer_check.py`, `src/answer_check_relations.py`, `src/server.py`). Было: «ходом 5...Кf6 ты развил коня и напал на
  ферзя» (конь с f6 бьёт только пешку e4) и «ты вернул фигуру и сохранил преимущество» при оценке +2 у соперника. Модель
  комментария получала ходы и вердикт, остальное додумывала. Теперь сервер даёт ей факты: ход словами (какая фигура,
  откуда, куда, что взяла), что фигура атакует с нового поля и чем её могут взять, то же про ответ тренера, лучший ход
  словами, и прямо — кто стоит лучше. Проверка ответа на этой поверхности получила оценку движка (фраза «у тебя
  преимущество», когда ученик стоит хуже, не показывается) и режет фразу «напал на …», если она неверна и сразу после
  хода ученика, и на доске после ответа тренера. Выключатель второго: `COACH_COMMENT_RELATION_CHECK=shadow` (только
  запись, как до 25.11); по умолчанию `on`, в `.env` ничего добавлять не нужно.
- **Прошлая партия после «Реванша»** (`src/prior_game.py`, `src/server.py`). Было: на «а что было бы, если бы я в прошлой
  партии взял конём на d5» тренер просил прислать запись партии, которую сам только что разобрал. Теперь, когда слова
  называют прошлую партию, ход получает её запись (блок «## The previous game of this session»), ошибки ученика с
  позициями и момент, к которому относится названный ход; идея проверяется движком на той позиции.
- **Название сессии в списке** (`src/session_label.py`). Было: «Current chess puzzle context: … The solution i…»
  (служебный текст чата задач, с решением), текст кнопки «Подсказка», строка FEN. Теперь сессию называет первое, что
  ученик сказал своими словами; партию с тренером — её ходы и результат; вставленная позиция или запись — только если
  больше ничего не сказано. Действует и на старые сессии (название считается при выдаче списка).
- **«Следующий урок» — тот же, что на странице «Обучение»** (`src/tools/learning_path.py`). Было: тренер считал
  следующим последний открытый урок («Открыл следующий урок — Троекратное повторение позиции» при следующем «Слон»).
  Теперь это первый непройденный урок текущего курса; начатый и брошенный урок передаётся отдельно (`started_lesson`).
  В выборку уроков добавлена колонка `requires_lesson_id` (если её нет в базе, запрос сам повторится без неё).
- **Правило показывается на доске своим примером** (`src/rule_examples.py`, `src/learn_access.py`, инструменты
  `get_topic` / `get_lesson`). Было: «Показать пример на доске сейчас не получилось. Для урока о взятии на проходе
  сначала нужно пройти курс…». Теперь для взятия на проходе, рокировки, превращения и пата у тренера есть собственные
  проверенные позиции; замок курса закрывает урок, а не ответ на вопрос.
- **Пауза разминки говорится в том же ответе**, где пример занял доску вместо задачи (`src/warmup.py`), а не в начале
  следующего; если тренер её не сказал, сервер скажет сам, как раньше.
- Проверка 99 (без модели, без сети и без базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from types import SimpleNamespace as NS

import chess
import chess.pgn

from src import game_mode, prior_game, rule_examples, session_label
from src.answer_check import CheckContext, SentenceGate
from src.tools import learning_path as lp

# --- 99: the tester's report of 25.11 — no model, no network, no database
# 99a  a comment on a move is given what the move did; «напал на ферзя» for a knight that attacks a pawn is cut
moves = "e4 e5 d4 exd4 Qxd4 Nc6 Qd3 Nd4 Qxd4 Nf6 Bd2".split()
state = {"student_color": "black", "engine_elo": 1200, "moves": moves, "status": "playing",
         "annotations": [{"ply": 10, "san": "Nf6", "verdict": "ok", "cp_loss": 10, "eval_after": -450}]}
facts = " ".join(game_mode.move_facts(state))
board = chess.Board()
for san in moves:
    board.push_san(san)


def gate(engine_eval=None):
    ctx = CheckContext.from_fens([board.fen()], [str(chess.pgn.Game.from_board(board))], student_color=chess.BLACK)
    ctx.language = "ru"
    ctx.relation_surface = "game"
    ctx.comment_now = CheckContext.from_fens([board.fen()], [], student_color=chess.BLACK)
    ctx.comment_now.language = "ru"
    ctx.game_moves = list(moves)
    ctx.engine_eval = engine_eval
    return SentenceGate(ctx, enabled=True)


def cut(text, engine_eval=None):
    g = gate(engine_eval)
    return any(issues for _, issues, _ in g.feed(text) + g.flush())


comment = ("the knight on f6 attacks the white pawn on e4" in facts
           and cut("Хорошо: ходом 5...Nf6 ты развил коня и напал на ферзя.")
           and not cut("Хорошо: ходом 5...Nf6 ты развил коня и напал на пешку e4."))
# 99b  «сохранил преимущество» with the student worse is cut; «упустил преимущество» is not
advantage = (cut("Ты вернул фигуру и сохранил преимущество.", 4.5) and not cut("Ты упустил преимущество.", 4.5)
             and "WORSE" in game_mode.student_eval_words(-450))
# 99c  the game before a rematch: its record and the moment of «взял бы конём на d5»
prior = {"student_color": "black", "status": "finished", "result": "1-0", "termination": "resign", "winner": "engine",
         "moves": "e4 e5 Nf3 Nf6 Nc3 Bb4 Bc4 O-O O-O d6 d3 h6 h3 d5 Nxd5 Nc6 Nxb4 Nxb4 c3".split(),
         "annotations": [{"ply": 16, "san": "Nc6", "verdict": "blunder", "cp_loss": 340, "eval_after": -550, "best": "Nxd5"}]}
asked = "А что было бы если бы я в прошлой партии взял конем на d5"
at = prior_game.moment(asked, prior)
earlier = (prior_game.names_prior_game(asked) and bool(at) and at["played"] == "Nc6"
           and "8...Nc6" in prior_game.block(prior, at) and not prior_game.names_prior_game("а если сейчас конём на d5?"))
# 99d  a session's name: not the service text, not the hint button in a game, not a pasted position
user = lambda text, at=3.0: NS(role="user", content=text, timestamp=at)  # noqa: E731
game = NS(kind="game", pgn="1. e4 c5 2. Nf3 d6 0-1", game_state={"result": "0-1"}, updated_at=9, created_at=2.0)
names = (session_label.label(NS(messages=[user("Current chess puzzle context: themes White to move. The solution is: "
                                               "Bxc6+\n\nКакой лучший ход?")], boards=[])) == "Какой лучший ход?"
         and session_label.label(NS(messages=[user("Подскажи, на что обратить внимание в этой позиции (без лучшего "
                                                   "хода).", 5.0)], boards=[game])) == "1.e4 c5 2.Nf3 d6 0-1"
         and session_label.label(NS(messages=[user("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"), user("Почему тут ничья?", 6.0)],
                                    boards=[])) == "Почему тут ничья?")
# 99e  the next lesson is the Learn page's, not the one opened last
lesson = lambda i: {"id": f"l{i}", "title": f"L{i}"}  # noqa: E731
programme = {"courses": [{"id": "c1", "modules": [{"id": "m1", "lessons": [lesson(i) for i in range(1, 6)]}]}]}
progress = {"l1": {"status": "completed"}, "l5": {"status": "in_progress", "updated_at": "2026-11-25"}}
nxt = lp.next_lesson(programme, progress)
began = lp.started_lesson(programme, progress, but="l2")
lessons = bool(nxt) and nxt[2]["id"] == "l2" and bool(began) and began[2]["id"] == "l5"
# 99f  a rule of the game has the coach's own example, proved on the board
rule = rule_examples.for_words("Что такое взятие на проходе, покажи на доске")
rules = (all(rule_examples.verify(e) for e in rule_examples.EXAMPLES) and bool(rule)
         and rule_examples.topic(rule, "ru")["board_actions"][0]["fen"] == "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2")

ok = comment and advantage and earlier and names and lessons and rules
print("ОК" if ok else "ПРОВЕРЬ", "| 99a комментарий к ходу:", comment, "| 99b преимущество:", advantage,
      "| 99c прошлая партия:", earlier, "| 99d имя сессии:", names, "| 99e следующий урок:", lessons,
      "| 99f пример правила:", rules)
EOF
```

  → `ОК | 99a комментарий к ходу: True | 99b преимущество: True | 99c прошлая партия: True | 99d имя сессии: True |
  99e следующий урок: True | 99f пример правила: True`. До обновления — `ImportError` (нет `src/prior_game.py`). Любое
  другое `ПРОВЕРЬ` — пришли вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 24.11-3 (код — `hermes/src/` и тесты. Миграций, пакетов, переменных и изменений бэкенда нет; подшаги 5а и
5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 24.11-2 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 98 (и 5в с
проверкой 93, если человек согласился и DNS готов); если раньше — все шаги и проверки 94–98):
- **Тренер получает запись партии, стоящей на доске** (`src/board_record.py`, `src/server.py`, `src/answer_check_db.py`).
  Живая проверка прода 24.11 после 24.11-2: «Оперная партия» файлом в новой сессии, «Review this game» — тренер снова
  разобрал только финальный мат. Причина глубже 24.11-2: модель получала позицию на доске и — только если разбор движка
  укладывался в ожидание хода — список ошибок; самих ходов партии в её входе не было. На партии, пришедшей вместе с
  вопросом, разбор на этом сервере не укладывается, и модель оставалась с одной позицией (а днём раньше рассказала партию
  по памяти: «жертва ферзя на d8» вместо 16.Фb8+). Теперь для любой партии или линии на доске ученика (вставленный PGN,
  файл, ссылка) ход несёт блок «## The game on the board»: игроки и результат, все ходы с номерами и ход, на котором стоит
  доска. Если списка моментов от движка в этом ходе нет, модель вызывает `find_critical_moments` с этой записью.
- **Сказанное о ходах законченной партии сверяется с записью**: проверка «жертва не на том поле» (24.11) работала только
  для партии из базы; теперь и для партии, которую поставил ученик. Незаконченная линия (дебют на доске) не сверяется.
- Проверка 98 (без модели, без сети и без базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src import answer_check_db as acd
from src import board_record as br
from src.answer_check import CheckContext, check_sentence

# --- 98: the model is given the record of the game on the student's board, and a finished game's telling is checked
# against it (prod 24.11: «Review this game» answered from the final position — «send me the moves»)
opera = ('[White "Paul Morphy"]\n[Black "Duke Karl / Count Isouard"]\n[Result "1-0"]\n\n1.e4 e5 2.Nf3 d6 3.d4 Bg4 '
         '4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 '
         '13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0')
text = br.block(opera, 33)
record = (text.startswith("## The game on the board") and "16.Qb8+ Nxb8 17.Rd8#" in text
          and "after 17.Rd8# — the game's last move (ply 33 of 33)" in text and "White Paul Morphy" in text)
ctx = CheckContext.from_fens(["1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17"], [opera], question="Разбери")
acd.note_page_game(ctx, opera)
checked = (any("16.Qb8+" in i for i in check_sentence("Решающая жертва ферзя на d8 отвлекла коня чёрных.", ctx))
           and acd.sacrifice_issues("Решающая жертва ферзя на b8 отвлекла коня.", ctx) == [])
line = "1.e4 e5 2.Nf3 Nc6 3.Bc4 *"
ctx2 = CheckContext.from_fens(["r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"], [line], question="")
acd.note_page_game(ctx2, line)
open_line = br.finished(line) is False and acd.sacrifice_issues("Белые иногда жертвуют слона на f7.", ctx2) == []

ok = record and checked and open_line
print("ОК" if ok else "ПРОВЕРЬ", "| 98a запись партии для модели:", record, "| 98b жертва сверяется с записью:", checked,
      "| 98c незаконченная линия не сверяется:", open_line)
EOF
```

  → `ОК | 98a запись партии для модели: True | 98b жертва сверяется с записью: True | 98c незаконченная линия не
  сверяется: True`. До обновления — `ImportError` (нет `src/board_record.py`). Любое другое `ПРОВЕРЬ` — пришли вывод
  человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 24.11-2 (код — `hermes/src/` и тесты. Миграций, пакетов, переменных и изменений бэкенда нет; подшаги 5а и
5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 24.11 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 97 (и 5в с
проверкой 93, если человек согласился и DNS готов); если раньше — все шаги и проверки 94–97):
- **Партия, загруженная в новой сессии, доходит до тренера целиком** (`src/server.py`, `src/sessions.py`). Прод 24.11, в
  приложении, в новой сессии: «Оперная партия» файлом .pgn, «Разбери эту партию» — тренер разобрал только финальный мат и
  попросил прислать ходы. Страница сохраняет загруженную партию в сессию, только когда сессия уже есть; в новой первый
  вопрос создавал её по одной позиции. Теперь каждый вопрос несёт партию учебной доски (поле `board_pgn`; сайт и приложение
  уже шлют его, прокси сайта пропускает), и Hermes кладёт её на учебную доску, если там другая партия или никакой.
  Сравнение по позициям: партия, которая уже есть, не трогается (стрелки и ход остаются); партию с тренером и задачу не
  заменяет. Со старым Hermes поле просто игнорируется.
- Проверка 97 (без модели, без сети и без базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src.sessions import Session

# --- 97: the question carries the study board's game — a game put up in a new session is the board's game, moves and
# all (prod 24.11: the Opera Game from a .pgn file reached the coach as its last position only)
opera = ('[White "Paul Morphy"]\n[Result "1-0"]\n\n1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 '
         '8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 '
         '17.Rd8# 1-0')
s = Session(id="check-97", user_id="u")
took = s.take_page_game(opera) is True and s.active_board().pgn == opera and s.active_board().ply == 33
s.active_board().annotations = {"arrows": [{"from": "g5", "to": "d8"}]}
kept = s.take_page_game(opera.replace("1.e4 e5", "1. e4 e5")) is False and bool(s.active_board().annotations.get("arrows"))
game = s.add_board(kind="game", pgn="1.e4 e5")
safe = s.take_page_game(opera, board_id=game.id) is False and game.pgn == "1.e4 e5"

ok = took and kept and safe
print("ОК" if ok else "ПРОВЕРЬ", "| 97a партия со страницы на доске:", took, "| 97b та же партия не трогается:", kept,
      "| 97c партию с тренером не заменяет:", safe)
EOF
```

  → `ОК | 97a партия со страницы на доске: True | 97b та же партия не трогается: True | 97c партию с тренером не
  заменяет: True`. До обновления — `AttributeError` (нет `take_page_game`). Любое другое `ПРОВЕРЬ` — пришли вывод
  человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 24.11 (отчёт тестировщика от 23.11; код — `hermes/src/` и тесты, плюс бэкенд. Миграций, пакетов и
переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 23.11, 23.11-2 или 23.11-3 —
шаги 0, 1, 2, 3, 4, 8, проверки 1, 3, 94, 95, 96 и шаг «Бэкенд» (и 5в с проверкой 93, если человек согласился и DNS
готов); если раньше — все шаги):
- **Жертва не на том поле** (`src/answer_check_db.py`, переменная-выключатель `COACH_SACRIFICE_CHECK`, по умолчанию
  `on`, задавать не нужно). В разборе «Оперной партии» тренер написал «Решающая жертва ферзя на d8 отвлекла коня», а
  ферзь жертвовался на b8 (16.Фb8+ Кxb8). Теперь жертва, названная с полем, сверяется с ходами партии на доске: если такая
  фигура на это поле не ходила, фраза переписывается с настоящей жертвой из партии.
- **Партия окончена — хода нет** (`src/answer_check_rules.py`). На позиции с патом (7k/5Q2/6K1/8/8/8/8/8 b) тренер написал
  «Это пат… Однако сейчас ход за тобой, поэтому пат ещё не наступил. Ищи ход…». На доске с матом или патом фразы «пат
  ещё не наступил», «ход за тобой», «ищи ход» переписываются; совет на будущее («в следующий раз ищи шах») не трогается.
- **Партия в шахматы Фишера (960) с Chess.com** (`src/tools/game_url.py`): ссылка давала общее «не удалось загрузить
  партию» — ходы собирались на обычной доске, и вариант терялся. Теперь вариант читается из заголовков партии до ходов, и
  сайт с приложением прямо говорят, что такие партии тренер пока не разбирает.
- **Бэкенд — фото доски с двойным шахом** (`backend/api/photo_to_fen.py`). Та же фотография, что и 20.11: чёрный король
  прочитан на g8 вместо f8, очереди хода на фото нет — получился двойной шах ферзём и слоном. Вскрытый двойной шах
  возможен, поэтому позиция проходила молча. Теперь двойной шах — повод прочитать фото ещё раз, а если он остался —
  поставить позицию с просьбой проверить фигуры (`doubt_reason: double_check`; сайт и приложение говорят это своими
  словами). **Это бэкенд, не Hermes** — шаг «Бэкенд» ниже.
- Проверка 96 (без модели, без сети и без базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import httpx
from src import answer_check_db as acd
from src.answer_check import CheckContext, check_sentence
from src.tools.game_url import GameUrlError, fetch_game_by_url

# --- 96a: a sacrifice told with a square no such piece went to — the Opera Game's queen went to b8, not d8
opera = ('[White "Paul Morphy"]\n[Black "Duke Karl / Count Isouard"]\n[Result "1-0"]\n\n1.e4 e5 2.Nf3 d6 3.d4 Bg4 '
         '4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 '
         '13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0')
ctx = CheckContext.from_fens(["3R4/p3qppp/4q3/6B1/4P3/8/PPP2PPP/2K5 b - - 1 17"], [opera], question="Разбери")
acd.note_board_game(ctx, opera)
wrong = check_sentence("Решающая жертва ферзя на d8 отвлекла коня чёрных.", ctx)
right = acd.sacrifice_issues("Решающая жертва ферзя на b8 отвлекла коня чёрных.", ctx)
sacrifice = any("16.Qb8+" in i for i in wrong) and right == []

# --- 96b: on a finished board nobody moves next — «пат ещё не наступил, ход за тобой» is rewritten
fen = "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"
over = (any("OVER" in i for i in check_sentence("Однако сейчас ход за тобой, поэтому пат ещё не наступил.",
                                                 CheckContext.from_fens([fen], [], question=fen)))
        and not any("OVER" in i for i in check_sentence("Это пат: ничья.", CheckContext.from_fens([fen], [], question=fen))))

# --- 96c: a Chess960 game from Chess.com is named as a variant (no network: the answer of Chess.com is given here)
def handler(request):
    return httpx.Response(200, json={"game": {"id": 7, "moveList": "", "pgnHeaders": {
        "White": "a", "Black": "b", "Result": "1-0", "Variant": "Chess960", "SetUp": "1",
        "FEN": "bqnbrkrn/pppppppp/8/8/8/8/PPPPPPPP/BQNBRKRN w GEge - 0 1"}}})
try:
    fetch_game_by_url("https://www.chess.com/game/live/7", client=httpx.Client(transport=httpx.MockTransport(handler)))
    variant = False
except GameUrlError as exc:
    variant = str(exc) == "variant:Chess960"

ok = sacrifice and over and variant
print("ОК" if ok else "ПРОВЕРЬ", "| 96a жертва не на том поле:", sacrifice, "| 96b партия окончена:", over,
      "| 96c 960 с Chess.com:", variant)
EOF
```

  → `ОК | 96a жертва не на том поле: True | 96b партия окончена: True | 96c 960 с Chess.com: True`. До обновления —
  `AttributeError` (нет `sacrifice_issues`). Любое другое `ПРОВЕРЬ` — пришли вывод человеку. Команда ничего не пишет в
  базу и `.env` не меняет.
- **Шаг «Бэкенд» (после шага 8 и проверок):** обнови бэкенд `api.chesster.io` так, как вы обновляете его обычно (git pull
  из `main` и перезапуск процесса бэкенда); переменных нет. Проверка в каталоге бэкенда:
  `grep -c "def double_check" api/photo_to_fen.py` → `1`, и `grep -c PHOTO_FEN_ATTEMPTS api/photo_to_fen.py` → 1 и больше
  (это правка 20.11 — если её не было, она приедет вместе). Если бэкенд обновить не получилось, напиши в отчёте строкой
  «Бэкенд (фото доски)». Без него Hermes работает, только фото с двойным шахом ставится без предупреждения.
- Проверки 94 и 95 — из версий 23.11-2 и 23.11-3 ниже: если их не ставили, они тоже нужны.

Новое в версии 23.11-3 (код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет; подшаги 5а и 5б не выполняются,
5в — как в версии 23.11 ниже. Если сервер на 23.11 или 23.11-2 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 94, 95 (и 5в с
проверкой 93, если человек согласился и DNS готов); если раньше — все шаги):
- **Список сессий тренера — страницами** (`src/sessions.py`, `src/session_persistence.py`, `src/server.py`). У тестовой
  учётки 1001 сессия: после перезапуска список собирался 7–11 с (сервер поднимал каждую сессию со всеми сообщениями) и
  дважды не уложился в 10 с прокси сайта (502). Теперь `GET /api/coach/sessions` отдаёт страницу (`?limit=`, по
  умолчанию 30, не больше 100, и `?offset=`) и поднимает только её сессии; на сайте и в приложении внизу списка
  «Показать ещё». Порядок — по последней активности: каждое записанное сообщение теперь обновляет `updated_at` своей
  сессии в `coach_sessions` (одна лёгкая запись в фоне). Старый сайт без параметров получает первые 30.
- **Разминка, прерванная вставленной партией, — сказана** (`src/warmup.py`, `src/server.py`). Раньше, если во время
  разминки вставить партию или поставить другую позицию, разминка обрывалась молча. Теперь ответ начинается строкой сервера
  «Разминка прервана на задаче N из M.» — один раз, пока ученик не вернётся к задачам разминки («дальше»).
- Проверка 95 (без модели, без сети и без базы):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import inspect
from src import session_persistence as sp, warmup
from src.sessions import Session, SessionStore

# --- 95a: the session list in pages — a page loads only its own sessions, newest first (tester 17.11: 1001 sessions)
class Stored:
    enabled = True
    def __init__(self):
        self.rows = {f"s{i:03d}": {"id": f"s{i:03d}", "user_id": "u", "updated_at": f"2026-11-01T00:{i // 60:02d}:{i % 60:02d}+00:00"} for i in range(100)}
        self.loaded = 0
    def persist_session(self, *a): pass
    def load_session(self, sid): self.loaded += 1; return self.rows.get(sid)
    def load_user_sessions(self, uid): return list(self.rows.values())
    def load_user_session_page(self, uid, limit, offset):
        rows = sorted(self.rows.values(), key=lambda r: r["updated_at"], reverse=True)
        return rows[offset:offset + limit]
    def load_messages(self, sid): return []
    def load_boards(self, sid): return []
st = Stored()
page = SessionStore(persistence=st).list("u", 30, 0)
paged = [s.id for s in page][:2] == ["s099", "s098"] and len(page) == 30 and st.loaded == 30
touched = "_touch_session(session_id)" in inspect.getsource(sp.SessionPersistence._persist_message)

# --- 95b: a warm-up left for a pasted game is said: «Разминка прервана на задаче 1 из 3.», once
s = Session(id="check-95", user_id="u")
puzzles = [{"puzzle_id": f"p{i}", "fen": fen, "solution": [mv]} for i, (fen, mv) in enumerate([
    ("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "d1d8"), ("6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "e1e8"),
    ("7k/6pp/8/8/8/8/6PP/R5K1 w - - 0 1", "a1a8")])]
warmup.start(s, puzzles)
s.set_board_state(puzzles[0]["fen"])
on_puzzle = warmup.paused(s) is None
s.set_board_state("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2")
place = warmup.paused(s)
said = warmup.paused_line(place, "ru") == "Разминка прервана на задаче 1 из 3."
warmup.note_paused_said(s)
once = warmup.paused(s) is None
pause = on_puzzle and said and once

ok = paged and touched and pause
print("ОК" if ok else "ПРОВЕРЬ", "| 95a список страницами:", paged, "| 95a сообщение двигает сессию:", touched,
      "| 95b пауза разминки сказана один раз:", pause)
EOF
```

  → `ОК | 95a список страницами: True | 95a сообщение двигает сессию: True | 95b пауза разминки сказана один раз: True`.
  До обновления — `TypeError` (у `SessionStore.list()` нет страниц). Любое другое `ПРОВЕРЬ` — пришли вывод человеку.
  Команда ничего не пишет в базу и `.env` не меняет.
- Проверка 94 — из версии 23.11-2 ниже (замки уроков): если 23.11-2 не ставили, она тоже нужна.

Новое в версии 23.11-2 (отчёт тестировщика от 20.11, пункт 12; код — `hermes/src/` и тесты. Миграций, пакетов и
переменных нет; подшаги 5а и 5б не выполняются, 5в — как в версии 23.11 ниже. Если сервер на 23.11 — шаги 0, 1, 2, 3, 4,
8 и проверки 1, 3, 94 (и 5в с проверкой 93, если человек согласился и DNS готов); если раньше — все шаги):
- **Тренер предлагает и открывает только те уроки, что открыты ученику в «Обучении»** (`src/learn_access.py`,
  `src/tools/learning_path.py`, `src/tools/knowledge_topics.py`). Тестировщик: тренер открыл урок «Двойной удар» курса
  «Шахматная тактика», а в «Обучении» этот курс был под замком. Замки — те же, что у страницы `/learn` сайта: первый курс
  открыт; курс открывается, когда пройден предыдущий (или пройден он сам); ученику Chess Empire открыты курсы до его
  ступени в школе. Закрытый урок тренер не загружает и не показывает, а говорит, какой курс пройти, и предлагает его
  следующий урок; в списке курсов закрытые названы, но без ссылок. Не прочиталась программа или прогресс — ничего не
  скрывается, как раньше.
- Ступень школы сайт присылает сам заголовком `x-learn-floor` (сайт обновляется сам; Hermes без него считает замки
  только по прогрессу). Со старым сайтом и без заголовка всё работает.
- Проверка 94 (без модели, без сети и без базы — маленькая программа из трёх курсов внутри самой проверки):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src import learn_access as la
from src.tools import learning_path as lp

# --- 94: the coach offers only the lessons /learn opens (tester 20.11, item 12) — a programme of three courses here,
# no network: the first course open, the next one closed until the first is passed, a school level opens up to it
P = {"courses": [
    {"id": "c1", "slug": "basics", "title": "Основы", "modules": [{"id": "m1", "title": "Фигуры", "lessons": [
        {"id": "l1", "slug": "pawn", "title": "Пешка"}, {"id": "l2", "slug": "king", "title": "Король"}]}]},
    {"id": "c2", "slug": "tactics", "title": "Тактика", "modules": [{"id": "m2", "title": "Удары", "lessons": [
        {"id": "l3", "slug": "double-attack", "title": "Двойной удар"}]}]},
    {"id": "c3", "slug": "endgame", "title": "Эндшпиль", "modules": [{"id": "m3", "title": "Пешки", "lessons": [
        {"id": "l4", "slug": "square", "title": "Правило квадрата"}]}]}]}
lp.fetch_programme = lambda *a, **k: P
lp.fetch_progress = lambda *a, **k: {"l1": {"status": "completed"}}
la._cache.clear()
lesson = lp.get_lesson("Двойной удар", user_id="check-94", locale="ru")
closed = lesson.get("locked") is True and lesson["unlock_path"][0]["next"][0]["title"] == "Король" and "url" not in lesson
over = lp.get_learning_path("check-94")
overview = ([bool(c.get("locked")) for c in over["courses"]] == [False, True, True]
            and "url" not in over["courses"][1] and over["continue_with"]["title"] == "Король")
la.note_floor("check-94", la.floor_from_header("2"))
la._cache.clear()
level = la.gate_lesson({"lesson_id": "l3", "title": "Двойной удар"}, "check-94", "ru") == {"lesson_id": "l3", "title": "Двойной удар"}
la.note_floor("check-94", None)

ok = closed and overview and level
print("ОК" if ok else "ПРОВЕРЬ", "| 94a закрытый урок — путь к нему:", closed, "| 94b обзор без ссылок на закрытое:", overview,
      "| 94c ступень школы открывает:", level)
EOF
```

  → `ОК | 94a закрытый урок — путь к нему: True | 94b обзор без ссылок на закрытое: True | 94c ступень школы
  открывает: True`. До обновления — `AttributeError` или `ПРОВЕРЬ` с `False`. Любое другое `ПРОВЕРЬ` — пришли вывод
  человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 23.11 (отчёт об обновлении до 20.11 от 23.11; код — `hermes/src/` и тесты. Миграций, пакетов и
пакетов нет; подшаги 5а и 5б не выполняются, подшаг 5в — только с согласия человека (см. последний пункт). Если сервер на
20.11 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 91, 92 (и 93 после 5в); если раньше — все шаги):
- **Разбор перепроверяет каждую «ошибку», прежде чем её назвать** (`src/tools/critical_moments.py`). На сервере
  23.11 проверка 91a дала `False`: Stockfish 16 на глубине 12 (и 16) сам выбирает в «Оперной партии» 15.Сxf6, поэтому
  правило версии 20.11 «ход, который движок выбрал сам, — не ошибка» не срабатывало, и 15.Сxd7+ (лучший ход, мат после
  16.Фb8+!) по-прежнему звался грубой ошибкой. Теперь каждый момент разбора — утверждение «вместо X лучше было Y» — проверяется
  отдельным поиском только этих двух ходов на глубине 20 (`CRITICAL_MOMENTS_VERIFY_DEPTH`): момент остаётся, только если Y
  и там лучше на порог. Это не зависит ни от версии Stockfish, ни от того, что лежало в его памяти.
- **Скорость.** Проверки идут от самой крупной «ошибки» вниз, не дольше 2,5 с каждая; в ответе ученику — не больше 2,5 с и в
  пределах его ожидания разбора (`COACH_REVIEW_WAIT_MS`), при вызове инструментом модели — до 6 с всего, а в фоне, пока партия
  на доске, — до 20 с, и ответ потом берёт их из кэша. Не успели — момент остаётся как раньше. Переменные
  `CRITICAL_MOMENTS_VERIFY_*` задавать не нужно: значения по умолчанию подобраны.
- Проверки 91 и 92 (без модели и без сети; Stockfish нужен — тот же, что у сервера). Сначала 91 — как в версии 20.11 ниже,
  теперь `91a` должна быть `True`. Затем 92:

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import time
from src.tools import critical_moments as cm, stockfish

# --- 92: a moment is checked by a deeper search before it is told — Morphy's 15.Bxd7+ (the best move, mate after
# 16.Qb8+!) is never «a blunder», whatever the scan saw: the server's own depth, and depth 8 where the scan surely errs
opera = ("1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 "
         "11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0")
out = {}
for depth in (cm.ANALYSIS_DEPTH, 8):
    cm.ANALYSIS_DEPTH = depth
    stockfish.clear_analysis_cache()  # each scan searches anew
    stockfish.clear_exact_store()
    t = time.monotonic()
    scan = cm.find_critical_moments(opera, verify_budget_ms=30000)
    ms = int((time.monotonic() - t) * 1000)
    white = [m["move"] for m in scan.get("critical_moments", []) if m["side"] == "white"]
    out[depth] = ("critical_moments" in scan and not white, ms, white or scan.get("error"))
ok = all(v[0] for v in out.values())
print("ОК" if ok else "ПРОВЕРЬ", "|", " | ".join(f"92 глубина {d}: {v[0]} ({v[1]} мс{'' if v[0] else ', ' + str(v[2])})"
                                               for d, v in out.items()))
EOF
```

  → `ОК | 92 глубина 12: True (… мс) | 92 глубина 8: True (… мс)`. Глубина 8 — нарочно мелкий скан, который точно
  ошибается: проверка показывает, что перепроверка его поправляет. Время — справочное (без пула процессов, обычно 5–20 с
  на прогон); пришли его в отчёте. До обновления — `TypeError` (нет `verify_budget_ms`). `ПРОВЕРЬ` с `False` — пришли
  вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.
- **Прямой путь голоса — без Vercel посередине** (`src/direct_access.py`; сайт и приложение уже умеют). Сейчас каждый
  запрос тренеру идёт браузер → сайт на Vercel → Hermes: сайт проверяет вход и тариф и передаёт их заголовками, которым
  Hermes верит. Это ~0,5 с на запрос, два запроса на голосовой ход (замер прода 23.11: распознавание 1,8 с, из них сам
  OpenRouter 0,9 с). Теперь сайт выдаёт странице короткий пропуск (кто, тариф, 5 минут; подпись секретом
  `COACH_DIRECT_SECRET`), и два горячих запроса — распознавание фразы и голосовой вопрос — идут прямо в Hermes по адресам
  `/direct/voice/stt` и `/direct/chat`. Hermes проверяет подпись и берёт ученика и тариф **только из пропуска**
  (заголовки «кто я» из запроса выбрасываются); без пропуска — 401, любой другой адрес под `/direct/` — 404, без
  секрета в `.env` весь `/direct/` отвечает 404 (путь выключен). Если прямой путь не ответил, страница сама идёт через
  сайт, как раньше — ученик ничего не замечает. Включается в любом порядке.

  **Включение — это подшаг 5в, отдельно от остального обновления и только с согласия человека.** Части 1–2 делает
  Claude на сервере, часть 3 — человек с доступом к Vercel. Если что-то из частей 1–2 невозможно (нет DNS-записи, на
  сервере не nginx, нет certbot) — не включай, напиши в отчёте, чего не хватает; остальное обновление от этого не
  зависит.

  1. **Секрет в `.env` Hermes** (не печатать, не писать в отчёт):
     ```bash
     cd /root/hermes-chess && grep -q '^COACH_DIRECT_SECRET=' .env \
       || echo "COACH_DIRECT_SECRET=$(openssl rand -hex 32)" >> .env
     grep -c '^COACH_DIRECT_SECRET=' .env   # → 1
     ```
     Перезапуск — шаг 8, как обычно. Порт 8642 **остаётся закрытым снаружи** — файрвол не трогать.
  2. **Публичный адрес только для двух путей** — `coach-api.chesster.io` (поддомен chesster.io: политика безопасности
     сайта уже разрешает его странице). Нужна DNS-запись `A coach-api.chesster.io → IP этого сервера`; проверь
     `getent hosts coach-api.chesster.io` — если не этот сервер, **СТОП для подшага 5в**, напиши в отчёте «нужна
     DNS-запись». Затем nginx (`nginx -v`; если не nginx — СТОП для 5в), файл
     `/etc/nginx/sites-available/coach-api.chesster.io`:
     ```nginx
     limit_req_zone $binary_remote_addr zone=coach_direct:10m rate=5r/s;
     server {
         listen 80;
         server_name coach-api.chesster.io;
         location / { return 404; }
     }
     server {
         listen 443 ssl;
         server_name coach-api.chesster.io;
         # ssl_certificate … — допишет certbot
         client_max_body_size 3m;
         location = /direct/voice/stt {
             limit_req zone=coach_direct burst=10 nodelay;
             proxy_pass http://127.0.0.1:8642;
             proxy_read_timeout 30s;
         }
         location = /direct/chat {
             limit_req zone=coach_direct burst=10 nodelay;
             proxy_pass http://127.0.0.1:8642;
             proxy_http_version 1.1;
             proxy_buffering off;
             proxy_read_timeout 130s;
         }
         location / { return 404; }
     }
     ```
     Только эти два `location =` — **ничего больше не открывать** (всё остальное у Hermes доверяет заголовкам и
     должно оставаться за Vercel). Затем:
     ```bash
     ln -sf /etc/nginx/sites-available/coach-api.chesster.io /etc/nginx/sites-enabled/ \
       && certbot --nginx -d coach-api.chesster.io --non-interactive --agree-tos --redirect -m <почта из других сертификатов: certbot certificates> \
       && nginx -t && systemctl reload nginx
     ```
     Если certbot при выпуске добавил в 443-й блок свои `location` — оставь только два наших и `location / { return 404; }`.
  3. **Человек в Vercel** (проект сайта chesster.io → Settings → Environment Variables, Production):
     `COACH_DIRECT_URL` = `https://coach-api.chesster.io`, `COACH_DIRECT_SECRET` = то же значение, что в
     `/root/hermes-chess/.env` (человек смотрит его сам: `grep COACH_DIRECT_SECRET /root/hermes-chess/.env`), затем
     Redeploy последней сборки. Без этого страница прямым путём не ходит — всё работает как раньше.

  Проверка 93 (после частей 1–2 и перезапуска; без модели и без расходов: «пустой» звук Hermes отбрасывает сам):

```bash
cd /root/hermes-chess && U=https://coach-api.chesster.io && c() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
PASS=$(.venv/bin/python -c "import time; from src import config; from src.direct_access import sign; print(sign({'sub':'check-93','tier':'free','exp':int(time.time())+120,'aud':'coach-direct'}))")
FAKE=$(.venv/bin/python -c "import time; from src.direct_access import sign; print(sign({'sub':'check-93','tier':'pro','exp':int(time.time())+120,'aud':'coach-direct'}, b'wrong'))")
echo "93a без пропуска: $(c -X POST $U/direct/chat) | 93b поддельный: $(c -X POST -H "Authorization: Bearer $FAKE" --data-binary x $U/direct/voice/stt) | 93c чужие адреса: $(c $U/api/coach/sessions) $(c -X POST $U/direct/sessions) $(c $U/health) | 93d верный: $(curl -s --max-time 10 -X POST -H "Authorization: Bearer $PASS" -H 'Content-Type: audio/wav' --data-binary x $U/direct/voice/stt) | 93e CORS: $(curl -s -D - -o /dev/null -X OPTIONS -H 'Origin: https://chesster.io' -H 'Access-Control-Request-Method: POST' $U/direct/chat | tr -d '\r' | grep -i '^access-control-allow-origin' | cut -d' ' -f2) | 93f 8642: $(ss -ltn | grep -c ':8642 ')"
```

  → `93a без пропуска: 401 | 93b поддельный: 401 | 93c чужие адреса: 404 404 404 | 93d верный: {"text": "", "model":
  …, "ms": 0} | 93e CORS: https://chesster.io | 93f 8642: 1`. Любое другое значение в 93a–93c — **сразу выключи**
  (`rm /etc/nginx/sites-enabled/coach-api.chesster.io && systemctl reload nginx`) и пришли вывод человеку. Снаружи порт
  8642 и адрес проверит разработчик сам. Выключить прямой путь целиком: убрать строку `COACH_DIRECT_SECRET` из `.env` и
  `pm2 restart hermes-chess` (или убрать переменные в Vercel) — страница вернётся на путь через сайт.

Новое в версии 20.11 (отчёт тестировщика от 20.11; код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет;
подшаги 5а и 5б не выполняются. Если сервер на 19.11 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 91; если раньше — все
шаги):
- **Разбор не называет ошибкой лучший ход** (`src/tools/critical_moments.py`). В «Оперной партии» Морфи разбор назвал
  грубой ошибкой 15.Сxd7+ — лучший ход с матом после 16.Фb8+! — и тренер посоветовал «сильнее 15.Сxf6». Скан партии на
  глубине 12 не досчитывал жертву. Ход, который сам движок считал лучшим в позиции перед ним, больше не попадает в
  моменты разбора.
- **Какого слона открывает ход пешки** (`src/answer_check_rules.py`). «Лучше было 5.d3: … открывает дорогу белопольному
  слону» — неправда: d2–d3 открывает чернопольного. Проверка ответа ловит такие фразы (цвет слона = цвет поля, с которого
  ушла пешка) и тренер переписывает предложение.
- **Карточка разбора партии с тренером по-русски** (`src/review_moments.py`): «Ты – Тренер (1200)» вместо
  «Student – Coach (Stockfish 1200)». Итоговый комментарий не склеивает лучший ход и сдачу («лучше было 5.d3, после чего ты
  сдался» звучало так, будто 5.d3 сыграли) — `src/game_mode.py`.
- **«Главная ошибка» после «Реванша»** (`src/intent.py`, `src/server.py`). Тренер просил «пришли запись партии», хотя её
  разбор был выше в чате. Кнопка «Главная ошибка» теперь — просьба о разборе, а разбор во время новой партии берёт
  последнюю законченную партию этой сессии.
- **Партия в шахматы Фишера (960) по ссылке** (`src/tools/game_url.py`): на доске оставалась прежняя партия, а тренер
  разбирал новую по обычным правилам. Партии других вариантов шахмат теперь не загружаются, и страница прямо говорит, что
  тренер пока разбирает только обычные шахматы.
- **Карточка дебюта** (`src/tools/openings.py`): числа «партий мастеров» — по всей группе ECO (A09), а не по линии; это
  сказано и модели, и на карточке («во всей группе A09»).
- **Названия сессий с партией** (`src/server.py`): сессия называлась последним комментарием тренера и менялась с каждым
  ходом; теперь — по самой партии («1.e4 e5 2.Nf3 Nc6 … 1-0»).
- **Сайт и приложение** обновлены вместе с этим (зависание партии после пропажи интернета, доска после задачи за
  чёрных, кнопка «Показать решение», подтверждение «Новая сессия» во время партии); со старым сервером они работают как
  раньше.
- **Фото доски** — правка в бэкенде `api.chesster.io` (`backend/api/photo_to_fen.py`), не в Hermes: его выкладывают
  отдельно, как обычно выкладывается бэкенд.
- Проверка 91 (без модели и без сети; Stockfish нужен — тот же, что у сервера):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from types import SimpleNamespace as NS
from src import server
from src.answer_check_rules import _pawn_bishop_issues
from src.intent import asks_game_review
from src.review_moments import _game
from src.tools import critical_moments as cm, game_url

# --- 91a: the engine's own move is never «a mistake» (Morphy's 15.Bxd7+ in the Opera Game; needs Stockfish)
opera = ("1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 "
         "11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0")
scan = cm.find_critical_moments(opera)
opera_ok = "critical_moments" in scan and not any(m["side"] == "white" for m in scan["critical_moments"])

# --- 91b: which bishop a pawn move opens is checked; 91c: the coach game's card says «Ты – Тренер (1200)»
bishop = bool(_pawn_bishop_issues("лучше было 5.d3: пешка открывает дорогу белопольному слону."))
coach_pgn = '[Event "Game with the coach"]\n[White "Student"]\n[Black "Coach (Stockfish 1200)"]\n\n1. e4 *'
names = (_game(coach_pgn, None, "ru")["white"], _game(coach_pgn, None, "ru")["black"]) == ("Ты", "Тренер (1200)")

# --- 91d: «Главная ошибка» during a rematch reviews the game just finished
done = NS(id="g1", kind="game", game_state={"status": "finished"}, updated_at=1,
          pgn="1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7 1-0")
live = NS(id="g2", kind="game", game_state={"status": "playing"}, updated_at=2, pgn="")
rematch = asks_game_review("Главная ошибка") and server._board_review_pgn(live, "Главная ошибка", NS(boards=[done, live])) == done.pgn

# --- 91e: a Chess960 game by its link is refused by name
game_url._lichess_pgn = lambda gid, client: '[Variant "Chess960"]\n\n1. e4 e5 1-0'
try:
    game_url.fetch_game_by_url("https://lichess.org/abcdefgh", client=object())
    variant = False
except game_url.GameUrlError as exc:
    variant = str(exc) == "variant:Chess960"

# --- 91f: a game session with no question is named by its game
session = NS(id="s", title="", created_at=1.0, board_state=None, active_board_id=None,
             messages=[NS(role="assistant", content="Ход 2...Nc6 хороший.", timestamp=2.0)],
             boards=[NS(kind="game", pgn="1. e4 e5 2. Nf3 Nc6 *", game_state={}, updated_at=1)])
label = server._session_summary(session)["preview"].startswith("1.e4 e5 2.Nf3 Nc6")

ok = opera_ok and bishop and names and rematch and variant and label
print("ОК" if ok else "ПРОВЕРЬ", "| 91a Морфи без «ошибки» 15.Bxd7+:", opera_ok, "| 91b слон пешки:", bishop,
      "| 91c «Ты – Тренер»:", names, "| 91d разбор при реванше:", rematch, "| 91e Фишер по ссылке:", variant,
      "| 91f имя сессии с партией:", label)
EOF
```

  → `ОК | 91a Морфи без «ошибки» 15.Bxd7+: True | 91b слон пешки: True | 91c «Ты – Тренер»: True | 91d разбор при
  реванше: True | 91e Фишер по ссылке: True | 91f имя сессии с партией: True`. До обновления — `ImportError` или
  `ПРОВЕРЬ` с `False`. `91a … False` при остальных `True` — Stockfish не найден этим запуском (тогда пришли вывод и
  `grep STOCKFISH /root/hermes-chess/.env`). Любое другое `ПРОВЕРЬ` — пришли вывод человеку. Команда ничего не пишет в
  базу и `.env` не меняет.

Новое в версии 19.11 (отчёт тестировщика от 19.11; код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет;
подшаги 5а и 5б не выполняются. Если сервер на 18.11-5 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 90; если раньше — все
шаги):
- **Тренер только про шахматы** (`src/prompt_builder.py`, `src/quick_reply.py`, `src/server.py`). Было: «напиши мне
  сочинение про лето» — сочинение на три абзаца, «25 * 4» — посчитал, голосом — рецепт драников, и перед каждым ответом
  «Посмотрю, что можно сказать о рецепте драников». Теперь на просьбы не про шахматы (домашка, сочинения, математика,
  рецепты, другие предметы, общие вопросы) тренер одной-двумя тёплыми фразами говорит, что помогает с шахматами, и
  предлагает задачу, позицию, партию или урок; первая фраза «Посмотрю…» для таких сообщений не пишется. Вопросы о
  шахматах, шахматистах, своём обучении и короткие приветствия — как раньше. Версия шаблона подсказки — 23.
- **«Разбор последней партии» видит партии с тренером** (`src/coach_games.py` новый, `src/daily_plan.py`,
  `src/game_owner.py`, `src/tools/user_data.py`). Партия с тренером хранится только как доска своей сессии
  (`coach_boards`), а карточка плана читала одни «Мои партии» — сразу после партии с тренером она предлагала партию,
  открытую в «Базе партий» накануне. Теперь карточка берёт самую свежую партию из обоих мест (не короче 8 полуходов);
  её разбор загружает партию с тренером и говорит о ней со стороны ученика. Чтение — через связь `coach_boards` →
  `coach_sessions` (она есть с миграции 018), новых таблиц и миграций нет. Если чтение не удалось — план как раньше.
- **Голосом тренер отвечает быстрее** (`src/tool_selector.py`, `src/server.py`, `src/config.py`). Замер на проде 20.11:
  от конца фразы до голоса ответа ~10 с, из них 3–4 с уходили на поиск урока перед общим вопросом («как отвечать на
  e4», «как перестать зевать», «что такое связка») и ещё ~1 с — на быструю первую фразу, которую голос всё равно не
  читает. Теперь голосовой вопрос (`speech: true`) без просьбы об уроке, примере, показе на доске, задаче или партии
  отвечается сразу: без поиска урока, без расстановки на доске и без быстрой первой фразы; движок и факты о позиции
  остаются. На стенде медиана 9,1 → 5,3 с. В партии и в задачах — как раньше. Выключатель: `COACH_SPOKEN_QUICK=0` в
  `.env` (по умолчанию включено, в `.env` ничего добавлять не нужно).
- **Распознавание и озвучка без лишних рукопожатий** (`src/voice_http.py` новый, `src/voice_stt.py`, `src/voice_tts.py`).
  Каждая фраза открывала новое соединение с OpenRouter и ElevenLabs; теперь одно постоянное, и оно открывается заранее,
  когда страница включает голос (`GET /api/coach/voice/mode`). На стенде: распознавание 1,1–1,9 → 0,65–1,0 с, первый
  звук озвучки 0,45–1,6 → 0,24–0,32 с; от конца фразы до голоса ответа медиана 5,3 → 3,4 с.
- **Первую фразу голосового ответа озвучивает сам сервер** (`src/voice_speak.py` новый, `src/voice_tts.py`,
  `src/server.py`). Раньше каждую фразу страница запрашивала отдельно: страница → сайт → этот сервер → ElevenLabs, и на
  проде первый звук приходил через 1,0–1,8 с после фразы. Теперь новая страница (флаг `speech_audio` в запросе чата)
  получает звук первой фразы прямо в потоке ответа: кадры `speech`, `speech_audio`, `speech_done`; остальные фразы она
  озвучивает сама, как раньше. Старые страницы и приложения флаг не шлют — у них всё как было. Выключатель:
  `COACH_SERVER_SPEECH=0` в `.env` (по умолчанию включено).
- **Сайт и приложение** обновлены вместе с этим (плашка состояния голоса над полем ввода, отправка текста в голосовом режиме, распознавание речи по умолчанию
  через сервер, восстановленная задача продолжается с того места, где была, «Реванш» без обрезки); со старым сервером
  они работают как раньше.
- **Чем проверено.** Новые тесты `test_off_topic_1119.py`, `test_coach_games_1119.py`; весь набор проходит. Ответы
  тренера на вопросы из отчёта проверены на стенде с настоящей моделью.
- Проверка 90 (без модели и без сервера; один запрос чтения к Supabase — поэтому без `SUPABASE_URL=` впереди):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
from src import coach_games, config, daily_plan, prompt_builder, voice_http, voice_speak
from src.tool_selector import spoken_lookup_skipped
from src.quick_reply import withhold_off_topic

# --- 90a: only chess — the rule in the text and the voice prompts; the reaction for a message not about chess is shown never
out = []
feed = withhold_off_topic(out.append)
for piece in ("OFF", "TOPIC"):
    feed(piece)
chess_only = (prompt_builder.CHESS_ONLY_LAYER in prompt_builder.build_system_prompt("SOUL", locale="ru")
              and prompt_builder.CHESS_ONLY_LAYER in prompt_builder.build_voice_prompt("SOUL", locale="ru")
              and prompt_builder.PROMPT_TEMPLATE_VERSION == "23" and out == [])

# --- 90b: the games against the coach are read from the live database (one read-only query, a user with no games)
rows = coach_games.recent("deploy-check")
read = isinstance(rows, list)

# --- 90c: a game with the coach after a saved one is «the last game» on the plan's card
coach = {"id": coach_games.PREFIX + "0f8fad5b-d9cb-469f-a165-70867728950e", "source": "coach_game", "white": "", "black": "",
         "pgn": "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 0-1", "title": "1.e4 c5 2.Nf3 d6 … 0-1",
         "created_at": "2026-11-19T09:00:00+00:00"}
saved = {"id": "b1", "source": "lichess", "white": "DrNykterstein", "black": "Night-King96",
         "pgn": "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 *", "created_at": "2026-11-18T10:00:00+00:00"}
card = daily_plan.build_daily_plan([saved], [], [], set(), [coach])["cards"][0]
last = card.get("game_id") == coach["id"]

# --- 90d: a spoken question is answered at once (no lesson lookup); a lesson, a puzzle or a game keeps everything
quick = (config.COACH_SPOKEN_QUICK and spoken_lookup_skipped("Как перестать зевать фигуры?")
         and not spoken_lookup_skipped("Какой урок мне пройти дальше?") and not spoken_lookup_skipped("Давай сыграем, я белыми."))

# --- 90e: the first sentence of a spoken answer is read here and sent in the chat stream
head = voice_speak.first_sentence("На e4 ответь пешкой на e5. Так ты займёшь центр.")
server_speech = bool(config.COACH_SERVER_SPEECH) and head == "На e4 ответь пешкой на e5."

ok = chess_only and read and last and quick and server_speech
print("ОК" if ok else "ПРОВЕРЬ", "| 90a только шахматы:", chess_only, "| 90b партии с тренером читаются из базы:", read,
      "| 90c партия с тренером — последняя:", last, "| 90d голосом отвечает сразу:", bool(quick),
      "| 90e первая фраза озвучивается на сервере:", server_speech)
EOF
```

  → `ОК | 90a только шахматы: True | 90b партии с тренером читаются из базы: True | 90c партия с тренером — последняя:
  True | 90d голосом отвечает сразу: True | 90e первая фраза озвучивается на сервере: True`. До обновления — `ImportError: cannot import name 'coach_games'`. `90b … False` — запрос к `coach_boards` не
  прошёл: это не СТОП (карточка плана в этом случае работает как раньше), но пришли человеку вывод и
  `pm2 logs hermes-chess --lines 80 --nostream | grep -i "supabase\|coach_boards"`. Любое другое `ПРОВЕРЬ` — пришли
  вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 18.11-5 (отчёт тестировщика от 18.11 по приложению; код — `hermes/src/` и тесты. Миграций, пакетов и
переменных нет; подшаги 5а и 5б не выполняются. Если сервер на 18.11-4 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 89;
если раньше — все шаги):
- **Разминка кончается и на экране приложения** (`src/warmup.py`, `src/tools/puzzles.py`, `src/server.py`). Сервер и
  раньше говорил «Разминка окончена» после пятой задачи, но приложение во время задачи прячет слова тренера, а панель
  решённой пятой задачи с её кнопкой «Дальше» оставалась — следующее нажатие приносило очередную задачу программы.
  Теперь конец разминки вместе со словами ставит на доску её же позицию (`set_fen`): сайт и приложение закрывают
  панель задачи и показывают итог. Команда «поставь задачу» каждой задачи разминки несёт её место (`place`: n из N) —
  сайт и приложение показывают на панели «Задача 2 из 5».
- **Задача не «забывается» на середине** (`src/boards.py`, `set_position`). Страница сохраняет доску после каждого хода;
  сервер на это превращал доску задачи в обычную, и посреди многоходовой задачи переставали работать подсказка без
  решения и «сдаюсь, покажи решение». Позиция на линии решения задачи теперь оставляет доску задачей и двигает её
  прогресс; позиция не с линии — как раньше, новая позиция.
- **Слова после сдачи** (`src/game_mode.py`, `src/prompt_builder.py`, `src/answer_check.py`). Было: «Решающий момент — твоя
  сдача: ошибок в приведённых ходах не указано», а в разборе — «В предыдущем ответе были приведены ходы, которых в нашей
  партии не было». Теперь решающий момент партии называет сервер (сдача без ошибок — «решающей ошибки не было, сдаваться
  было рано»), ходы пишутся с правильными номерами («2.Nf3»), а фразы тренера о своих прошлых ответах и о «приведённых»
  данных проверка ответа задерживает. Версия шаблона подсказки — 22.
- **Чужая партия не «моя»** (`src/game_owner.py` новый, `src/daily_plan.py`, `src/server.py`, `src/tools/user_data.py`,
  `src/intent.py`). Партия из общей базы (TWIC, мастерские) больше не предлагается как «последняя партия» ученика.
  Партия Lichess / Chess.com, сохранённая из «Базы партий», — по привязанному нику ученика, если он привязан; если нет —
  неизвестно, чья: карточка остаётся (свои партии учеников не пропадают), но помечена `whose: "saved"`, сайт и
  приложение просят «Разбери последнюю сохранённую партию», а тренер называет стороны по цвету и именам игроков, без
  «твой», пока ученик не скажет, за кого играл.
- **Сайт и приложение** уже обновлены и выложены вместе с этим (ход соперника в задаче делается сам, «Задача N из 5» на
  панели); со старым сервером они работают как раньше.
- **Чем проверено.** Новые тесты `test_warmup_app_1118.py`, `test_finished_game_words_1118.py`, `test_game_owner_1118.py`,
  дополнены `test_warmup_end_1118.py`, `test_game_mode.py`; весь набор проходит.
- Проверка 89 (без модели, без сервера и без сети — база задач нужна):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import json
import chess
from src import game_mode, game_owner
from src.answer_check import is_self_reference
from src.boards import new_board
from src.sessions import session_store
from src.tools import puzzles as pz

# --- 89a: the warm-up's commands carry the place; after the fifth the ending closes the puzzle panel
CARD = "Разминка: дай мне 5 разных тактических задач по моему уровню."
s = session_store.create("deploy-check")
def ask(words):
    s.add_message("user", words)
    return json.loads(pz._handle_get_puzzle({}, session_id=s.id, user_id="deploy-check", student_message=words))
def solve(result):
    s.ensure_board(); s.apply_board_actions(result["board_actions"])
    p = result["puzzles"][0]; b = chess.Board(p["fen"])
    for san in p["solution"]:
        b.push_san(san)
    s.set_board_state(b.fen())
results = [ask(CARD)]
db = bool(results[0].get("puzzles")) and results[0].get("source") == "warmup"
places, closed = [], None
if db:
    for n in range(1, 6):
        solve(results[-1])
        if n < 5:
            results.append(ask("Дай мне тактическую задачу"))
    places = [(r.get("board_actions") or [{}])[0].get("place") for r in results]
    end = ask("Дай мне тактическую задачу")
    closed = [a.get("type") for a in end.get("board_actions") or []]
warm = places == [{"n": n, "of": 5} for n in range(1, 6)] and closed == ["set_fen"]

# --- 89b: a position along the puzzle's own line keeps the board a puzzle
b = new_board("deploy-check")
b.apply_action({"type": "set_puzzle", "fen": "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "solution": ["Ra8#"], "puzzle_id": "chk"})
start_kept = (b.set_position("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"), b.kind)[1] == "puzzle" and bool(b.puzzle)
b.set_position("4k3/8/8/8/8/8/8/4K3 w - - 0 1")
puzzle_kept = start_kept and b.kind != "puzzle"

# --- 89c: a resignation without a mistake, told by the server; the coach never talks about its earlier answer
st = {"status": "finished", "result": "0-1", "termination": "resign", "winner": "engine", "student_color": "white",
      "moves": ["e4", "c5", "Nf3", "d6"], "annotations": []}
moment = game_mode.decisive_moment(st)
words = (bool(moment) and "указано" not in moment and is_self_reference("В предыдущем ответе были приведены ходы, которых в нашей партии не было.")
         and not is_self_reference("Ты ошибся на 12-м ходу: конь остался без защиты."))

# --- 89d: a master game is never «mine»; a saved Lichess game with no linked account is «saved» — offered, told neutrally
master = {"source": "twic", "white": "Carlsen, Magnus", "black": "Nepomniachtchi, Ian", "pgn": "1. e4 e5 *"}
saved = {"source": "lichess", "white": "DrNykterstein", "black": "Night-King96", "pgn": "1. e4 e5 *"}
mine = {"source": "coach_game", "pgn": "1. e4 e5 *"}
owner = ((not game_owner.offered(master, None)) and game_owner.offered(saved, None)
         and game_owner.owner(saved, set()).verdict == "saved" and game_owner.offered(mine, None))

ok = warm and puzzle_kept and words and owner
print("ОК" if ok else "ПРОВЕРЬ", "| 89a разминка: места", [(p or {}).get("n") for p in places], "конец закрывает задачу", closed, "(база задач", db, ")",
      "| 89b задача держится на своей линии:", puzzle_kept, "| 89c сдача без ошибки:", repr(moment[:60]), "фразы о прошлом ответе ловятся:", words,
      "| 89d партия из базы не «моя»:", owner)
EOF
```

  → две служебные строки про Supabase и `ОК | 89a разминка: места [1, 2, 3, 4, 5] конец закрывает задачу ['set_fen'] (база
  задач True ) | 89b задача держится на своей линии: True | 89c сдача без ошибки: "There was NO decisive mistake: …" фразы о
  прошлом ответе ловятся: True | 89d партия из базы не «моя»: True`. До обновления — `ImportError: cannot import name
  'game_owner'`. `ПРОВЕРЬ` с `база задач False` — база не собрана (шаг 7), это не СТОП. Любое другое `ПРОВЕРЬ` — пришли
  вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 18.11-4 (голос; если сервер на 18.11-3 — шаги 0, 1, 2, 3, 4, подшаг 5б ниже, шаг 8 и проверки 1, 3, 88 и
«живая» проверка под ней; если раньше — все шаги, подшаг 5а пропусти, если он уже выполнен, и выполни 5б):
- **Что было.** Просьба 18.11: голос тренера — мужской, приветливый, один и тот же. Голос же менялся по ходу ответа:
  ответ читал женский голос ElevenLabs «Sarah», короткие фразы «Сейчас посмотрю» — голос Gemini «Kore» (тоже женский,
  другой), а кусок, который ElevenLabs не озвучил, читал запасной голос — снова «Kore».
- **Голос тренера — ElevenLabs «Will»** (`bIHbv24MWmeRgasZH58o`, «Relaxed Optimist», мужской, разговорный) для русского
  и казахского: меняются значения `COACH_TTS_VOICE` и `COACH_TTS_VOICE_KK` в `.env` (подшаг 5б). Выбран из мужских голосов
  ElevenLabs по замеру основного тона (самый низкий на обоих языках: 136 Гц по-русски, 160 Гц по-казахски).
- **Запасной голос — мужской** (`src/voice_tts.py`, `DEFAULT_VOICE = "Achird"` вместо `"Kore"`): если ElevenLabs не
  озвучил кусок, тренер дочитывает мужским голосом Gemini «Achird» («Friendly»), а не женским.
- **Короткие фразы «Сейчас посмотрю» и т. п.** перезаписаны голосом «Will» — это файлы сайта, они уже выложены вместе с
  сайтом; на сервере для них делать ничего не нужно.
- **Чем проверено.** Тест `tests/unit/test_voice_tts_2026_10_25.py`, весь набор проходит; образцы голосов прослушаны.
- Проверка 88 (без модели, без сервера и без сети; после подшага 5б):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import os
from src import config, voice_tts
WILL, SARAH = "bIHbv24MWmeRgasZH58o", "EXAVITQu4vr4xnSDxMaL"
now = {"ru": voice_tts.model_and_voice("ru"), "kk": voice_tts.model_and_voice("kk")}
spare = (voice_tts.DEFAULT_MODEL, voice_tts.DEFAULT_VOICE)
key = bool(os.environ.get("ELEVENLABS_API_KEY", "").strip())
same = now["ru"] == now["kk"] == ("elevenlabs/eleven_v4_turbo", WILL)
ok = spare == ("google/gemini-3.8-flash-tts", "Achird") and same and key
print("ОК" if ok else "ПРОВЕРЬ", "| запасной голос:", spare, "| сейчас в .env: ru", now["ru"], "kk", now["kk"],
      "| ключ ElevenLabs:", key, "| женский Sarah ещё стоит:", SARAH in (now["ru"][1], now["kk"][1]))
EOF
```

  → `ОК | запасной голос: ('google/gemini-3.8-flash-tts', 'Achird') | сейчас в .env: ru ('elevenlabs/eleven_v4_turbo',
  'bIHbv24MWmeRgasZH58o') kk ('elevenlabs/eleven_v4_turbo', 'bIHbv24MWmeRgasZH58o') | ключ ElevenLabs: True | женский
  Sarah ещё стоит: False`. `женский Sarah ещё стоит: True` — подшаг 5б не выполнен. `запасной голос: (…, 'Kore')` — код
  не обновлён (шаг 4).
- «Живая» проверка после шага 8 (два коротких платных запроса озвучки, доли цента):

```bash
for L in ru kk; do curl -s -o /dev/null -D - --max-time 30 -X POST localhost:8642/api/coach/voice/tts -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"text":"Хороший ход.","locale":"'$L'"}' | tr -d '\r' | grep -iE '^HTTP|^x-tts-model' | tr '\n' ' '; echo "($L)"; done
```

  → `HTTP/1.1 200 OK x-tts-model: elevenlabs/eleven_v4_turbo (ru)` и такая же строка с `(kk)`. Если в заголовке
  `google/gemini-3.8-flash-tts` — ElevenLabs отказал и говорит запасной голос: пришли человеку
  `pm2 logs hermes-chess --lines 60 --nostream | grep 'voice tts'`.

Новое в версии 18.11-3 (голос; код — `hermes/src/` и тесты. Миграций, пакетов и обязательных переменных нет; подшаг 5а не
выполняется. Если сервер на 18.11-2 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 87 и «живая» проверка под ней; если раньше —
все шаги):
- **Что было.** 18.11 голос перестал подключаться у всех (сайт, приложения): страница отправляла звук микрофона прямо в
  Google (модель распознавания Live, одноразовый токен выдавал сайт ключом команды), а Google закрывал каждое соединение с
  текстом «Your prepayment credits are depleted» — на проекте закончилась предоплата. Решение Александра: «подключи его
  через OpenRouter».
- **Слова ученика распознаёт этот сервер через OpenRouter** (`src/voice_stt.py`, новый адрес `POST /api/coach/voice/stt`).
  Страница сама вырезает фразу из звука микрофона (по тишине) и присылает её сюда; сервер отправляет запись в OpenRouter
  (`/api/v1/audio/transcriptions`) ключом `OPENROUTER_API_KEY`, с названным языком и шахматными словами-подсказками, и
  возвращает текст. Google в этом пути нет. Модель — `openai/gpt-transcribe` (переменная `COACH_VOICE_STT_MODEL`, задавать
  не нужно). Замер 18.11 на 90 записях (русский / казахский, доля неверных слов; время запроса; цена минуты звука):
  `openai/gpt-transcribe` 0,4 % / 11,9 %, 1,2 с, $0,0054; `google/gemini-3.5-transcribe` 1,3 % / 10,8 %, 3,0 с, $0,0061;
  `elevenlabs/scribe-v2` 0,4 % / 17,0 %, 1,5 с, $0,0045; остальные хуже на казахском.
- **Кто распознаёт, говорит сервер.** `GET /api/coach/voice/mode` теперь отвечает ещё и `"stt"`: `"server"` — страница
  присылает фразы сюда; `"google"` — страница, как раньше, шлёт звук в Google (так отвечает сервер без ключа OpenRouter или
  с `COACH_VOICE_STT=off` в `.env` — выключатель нового пути). Сайт уже выложен и переключится сам после этого обновления.
- **Чего это не возвращает.** Старый голосовой режим Gemini Live (ссылка `?voice=live` на сайте и голос в мобильном
  приложении) по-прежнему идёт в Google и заработает только после пополнения проекта Google.
- **Чем проверено.** Тесты `tests/unit/test_voice_stt_1118.py`, весь набор проходит. Вживую на стенде: голосовой разговор
  с подставным микрофоном целиком без Google — три фразы распознаны точно, распознавание 1,4–2,2 с.
- Проверка 87 (без модели, без сервера и без сети — вызов наружу в команде подменён):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import asyncio, json, os
from src import config, voice_stt
ready, model = voice_stt.stt_ready(), voice_stt.stt_model()
calls = []
class Resp:
    status_code, headers, text = 200, {}, ""
    def json(self):
        return {"text": " Конь эф три. "}
async def ask(key, model, audio, fmt, language):
    calls.append((model, fmt, language, len(audio))); return Resp()
voice_stt.ask = ask
os.environ.setdefault("OPENROUTER_API_KEY", "check")
audio = b"RIFF" + b"\0" * 8000
heard = json.loads(asyncio.run(voice_stt.transcribe(audio, "audio/wav", "kk")).body)
noise = json.loads(asyncio.run(voice_stt.transcribe(b"RIFF" + b"\0" * 100, "audio/wav", "ru")).body)
ok = heard.get("text") == "Конь эф три." and calls == [(model, "wav", "kk", len(audio))] and noise.get("text") == "" \
    and "рокировка" in voice_stt.KEYTERMS and "уәзір" in voice_stt.KEYTERMS
print("ОК" if ok else "ПРОВЕРЬ", "| фраза:", heard.get("text"), "| запрос:", calls, "| щелчок без запроса:", noise.get("text") == "",
      "| сейчас: слушает сервер", ready, ", модель", model)
EOF
```

  → `ОК | фраза: Конь эф три. | запрос: [('openai/gpt-transcribe', 'wav', 'kk', 8004)] | щелчок без запроса: True | сейчас:
  слушает сервер True , модель openai/gpt-transcribe`. До обновления — `ImportError: cannot import name 'voice_stt'`.
  `слушает сервер False` — в `.env` нет `OPENROUTER_API_KEY` или стоит `COACH_VOICE_STT=off`: напиши человеку.
- «Живая» проверка после шага 8 (один платный запрос распознавания, доли цента: секунда тишины):

```bash
cd /root/hermes-chess && .venv/bin/python -c "
import wave
w = wave.open('/tmp/hermes-stt-check.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(b'\0\0' * 16000); w.close()"
curl -s --max-time 10 -H 'X-User-Id: deploy-check' localhost:8642/api/coach/voice/mode; echo
curl -s --max-time 40 -X POST localhost:8642/api/coach/voice/stt -H 'X-User-Id: deploy-check' -H 'Content-Type: audio/wav' \
  -H 'X-Voice-Locale: ru' --data-binary @/tmp/hermes-stt-check.wav -w ' HTTP %{http_code} %{time_total}s\n'; rm -f /tmp/hermes-stt-check.wav
```

  → `{"mode":"pipeline","stt":"server"}` и `{"text":"","model":"openai/gpt-transcribe","ms":<около 1000–2500>} HTTP 200
  <секунды>` (в тишине слов нет — текст пустой, это правильно). `HTTP 502` — OpenRouter отказал: пришли человеку
  `pm2 logs hermes-chess --lines 60 --nostream | grep 'voice stt'`; `HTTP 402` — на OpenRouter кончились деньги.

Новое в версии 18.11-2 (найдено проверкой на проде 18.11; код — `hermes/src/` и тесты. Миграций, пакетов и переменных нет;
подшаг 5а не выполняется. Если сервер на 18.11 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 86; если раньше — все шаги):
- **Что было.** (1) Кнопка «Разобрать» под законченной партией с тренером отправляет «Разбери нашу партию: где я ошибся и
  что стоило играть.» вместе с учебной доской страницы (доску партии страница называет, только пока партия идёт). Ход
  шёл без партии на доске: тренер отвечал «Полную запись завершённой партии я не вижу… пришли её ходы или PGN» или
  советовал ход «сейчас», как в идущей партии. (2) В разборе модель называла дебют по памяти и коверкала имена: ловушка
  Блэкберна (гамбит Блэкберна–Костича) выходила «гамбит Блэкберна — Клостермана», «— Стэйнтона», «— Стокфиша».
- **«Разобрать» разбирает сыгранную партию** (`src/server.py`, `_our_game_board`; `src/intent.py`). Просьба о разборе,
  пришедшая с другой доской, относится к законченной партии с тренером, если партия названа словами («нашу партию», "our
  game", «партиямызды») либо только что закончилась (15 минут), а на присланной доске своей партии нет. Тогда доска партии
  становится доской хода: её запись, её факты, её разбор. Партия, загруженная учеником на доску, разбирается как раньше;
  идущая партия не разбирается никогда. Казахский текст кнопки («Партиямызды талда…») теперь читается как просьба о разборе.
- **Дебют в разборе — по справочнику** (`src/opening_knowledge.py`, `game_opening_note`; `src/tools/review_game.py`).
  В ход разбора (вставленная партия, партия на доске, партия с тренером, голосовой инструмент) сервер кладёт название
  дебюта партии из книги ECO с русским названием из своей таблицы и правило: называть дебют только так; названия, которого
  в блоке нет, не давать. Линия без русского названия пишется, как в книге, латиницей.
- **Сайт и приложение.** Менять ничего не нужно.
- **Чем проверено.** Тесты `tests/unit/test_our_game_review_1118.py` (14), весь набор — 9174 проходят. Вживую на стенде с
  моделью: разбор сданной партии, отправленный с учебной доской, — три из трёх верно; название дебюта — четыре из четырёх.
- Проверка 86 (без модели, без сервера и без сети):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from src import game_mode
from src.intent import asks_game_review
from src.opening_knowledge import game_opening_note
from src.server import _our_game_board
from src.sessions import session_store

BUTTON = ["Разбери нашу партию: где я ошибся и что стоило играть.",
          "Review our game: where did I go wrong and what should I have played?",
          "Партиямызды талда: мен қайда қателестім және не ойнау керек еді?"]
SHILLING = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1"
s = session_store.create("deploy-check")
study = s.ensure_board()
game, _ = game_mode.start_game(s, "white", 1200)
game.game_state["moves"] = ["e4", "e6", "Nf3", "d5"]            # a short game with the coach, then resigned
s.save_board(game)
game_mode.resign(s, game)
s.set_active_board(study.id)                                     # the page sends «Разобрать» with the study board
words = [asks_game_review(t) for t in BUTTON]
ours = [_our_game_board(s, study, t) is game for t in BUTTON]
other = [_our_game_board(s, study, t) is None for t in ("Какой здесь план?", "Разбери эту позицию")]
note = game_opening_note(SHILLING)
named = "C50 Blackburne Shilling Trap — по-русски: ловушка Блэкберна (гамбит Блэкберна–Костича)" in note
family = "по-русски: французская защита" in game_opening_note("1. e4 e6 2. Nf3 d5")
ok = all(words) and all(ours) and all(other) and named and family and game_opening_note("") == ""
print("ОК" if ok else "ПРОВЕРЬ", "| слова кнопки ru, en, kz — просьба о разборе:", words, "| разбор берёт сданную партию:", ours,
      "| другие вопросы доску не меняют:", other, "| дебют по справочнику:", named, family)
EOF
```

  → служебная строка про Supabase и `ОК | слова кнопки ru, en, kz — просьба о разборе: [True, True, True] | разбор берёт
  сданную партию: [True, True, True] | другие вопросы доску не меняют: [True, True] | дебют по справочнику: True True`. До
  обновления — `ImportError: cannot import name 'game_opening_note'`. Любое `ПРОВЕРЬ` — пришли вывод человеку. Команда
  ничего не пишет в базу и `.env` не меняет.

Новое в версии 18.11 (отчёт тестировщика от 17.11 по приложению; код — `hermes/src/` и тесты. Миграций, пакетов и переменных
нет; подшаг 5а выполнен 17.11 и здесь не выполняется. Если сервер на 17.11-2 — шаги 0, 1, 2, 3, 4, 8 и проверки 1, 3, 83–85;
если раньше — все шаги, версия 17.11-2 входит сюда целиком):
- **Что было.** (1) Карточка «Разминка: тактика, 5 задач»: после пятой задачи приходила шестая, потом седьмая; нигде не было
  видно, какая это задача по счёту, и не было итога. (2) «Разбери эту партию»: текст тренера говорил о трёх ключевых
  моментах (все около 30-го хода), а карточка под ним называлась «Разбор партии · 6 моментов» и начиналась с 5-го хода, о
  котором в тексте не было ни слова. (3) После сдачи партии с тренером и кнопки «Разобрать» на доске появлялась другая,
  более ранняя партия с надписью «Ваш ход»: кнопка «Сыграть с тренером» начинала новую партию рядом с незаконченной, та
  оставалась «идущей», и как только новая заканчивалась, инструменты партии снова находили старую.
- **Разминка — ровно N задач, у каждой своё место, после последней — конец** (`src/warmup.py`, `src/tools/puzzles.py`,
  `src/sessions.py`). Число берётся из просьбы (пять, если не названо; не больше десяти). Место задачи («Задача 2 из 5.» /
  «Puzzle 2 of 5.» / «2-есеп, барлығы 5.») пишет сервер первой строкой ответа — модель не считает; голосовому тренеру в
  результате инструмента даны точные слова. Просьба о задаче после последней («дальше», кнопка «Дальше» под задачей)
  шестую задачу не ставит: ответ — «Разминка окончена: решено 4 из 5.» Решённой считается задача, конечную позицию решения
  которой сервер увидел на доске; задача, решение которой показала система, решённой не считается; если какую-то задачу
  сервер не видел решённой и решение не показывал (ответ словами, пропуск), счёт не называется: «Разминка из 5 задач
  окончена.» Следующая после этого кнопка «Дальше» — как всегда, очередная задача программы. Просьба с темой, новая
  разминка или любая другая подборка задач разминку снимают. Вне разминки ничего не меняется.
- **Текст разбора и карточка — один список** (`src/review_moments.py`, `src/prompt_builder.py`, `src/tools/review_game.py`,
  `src/tools/critical_moments.py`). Карточка строится первой; ответ открывается строкой сервера с её числом и ходами
  («В разборе партии 6 моментов: 5.Kf2, 12...Kf8, …»; вслух — только число), модели назван тот же список, какие моменты
  объяснять (самые большие перепады оценки, выбирает сервер) и что остальные — на карточке. Своего числа модель не называет.
- **В сессии одна партия с тренером** (`src/game_mode.py`, `start_game`). Партия, которая ещё «идёт» в момент начала новой,
  закрывается: без единого хода ученика — убирается, с ходами — закрывается как сданная (так же, как «давай ещё раз» во
  время партии) и остаётся среди досок сессии. Сессии, в которых таких партий уже несколько, чинятся при следующем начале
  партии. Приложение со своей стороны тоже исправлено (берёт ту же партию, что и сервер, и не теряет только что начатую).
- **Сайт и приложение.** Менять ничего не нужно: место задачи и строка разбора приходят текстом ответа.
- **Чем проверено.** Тесты `tests/unit/test_warmup_end_1118.py`, `test_review_one_fact_1118.py`, `test_game_mode.py`
  (`TestOneGameInProgress`); весь набор тестов Hermes проходит. Команда проверок 83–85 выполнена 18.11 на Mac на коде этой
  версии; модель и платные сервисы в ней не вызываются.
- Проверки 83–85 (одной командой; без модели, без сервера и без сети — база задач нужна, шаг 7):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import json
import chess
from src import game_mode, warmup
from src.review_moments import build_review_moments, moments_line
from src.sessions import session_store
from src.tools import puzzles as pz
from src.tools.game_play import live_game_board

# --- 83: one game in progress in a session
s = session_store.create("deploy-check")
empty, _ = game_mode.start_game(s, "white", 1200)            # never moved in
second, _ = game_mode.start_game(s, "white", 1200)
second.game_state["moves"] = ["e4", "e5"]                    # a game with the student's moves, left unfinished
s.save_board(second)
third, _ = game_mode.start_game(s, "white", 1200)
playing = [b.id for b in s.boards if b.kind == "game" and (b.game_state or {}).get("status") == "playing"]
kept = s.get_board(second.id)
one_game = (playing == [third.id] and s.get_board(empty.id) is None and kept is not None
            and (kept.game_state["status"], kept.game_state["termination"]) == ("finished", "resign")
            and live_game_board(s).id == third.id)

# --- 84: the warm-up is exactly N puzzles, each with its place, and it ends
CARD = "Разминка: дай мне 5 разных тактических задач по моему уровню."
w = session_store.create("deploy-check")
def ask(words):
    w.add_message("user", words)
    return json.loads(pz._handle_get_puzzle({}, session_id=w.id, user_id="deploy-check", student_message=words))
def solve(result):
    w.ensure_board(); w.apply_board_actions(result["board_actions"])
    board = chess.Board(result["puzzles"][0]["fen"])
    for san in result["puzzles"][0]["solution"]:
        board.push_san(san)
    w.set_board_state(board.fen())
results = [ask(CARD)]
db = bool(results[0].get("puzzles")) and results[0].get("source") == "warmup"
places, after, lines = [], {}, []
if db:
    for n in range(1, 6):
        solve(results[-1])
        if n < 5:
            results.append(ask("дальше"))
    places = [r.get("place") for r in results]
    after = ask("дальше")
    lines = [warmup.place_line(places[1], "ru"), warmup.place_line(places[1], "en"), warmup.place_line(places[1], "kk"),
             warmup.over_line(after, "ru")]
warm = (places == [{"n": n, "of": 5} for n in range(1, 6)] and not after.get("puzzles") and not after.get("board_actions")
        and lines[:3] == ["Задача 2 из 5.", "Puzzle 2 of 5.", "2-есеп, барлығы 5."] and lines[3].startswith("Разминка окончена: решено 5 из 5."))

# --- 85: the review's first line is the card's count and its moves
def moment(number, side, move, before, after, fen, best):
    return {"move_number": number, "side": side, "move": move, "eval_before": before, "eval_after": after, "type": "mistake",
            "fen_before": fen.format(n=number), "best_move": best, "best_line": best}
W, B = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 {n}", "3rk3/8/8/3Q4/8/8/8/4K3 b - - 0 {n}"
scan = {"total_moves": 80, "engine_depth": 12, "evals_from": "white", "critical_moments": [
    moment(5, "white", "Kf2", 0.5, -1.2, W, "Ra8#"), moment(12, "black", "Kf8", -0.2, 1.6, B, "Rxd5"),
    moment(18, "white", "Kf2", 1.0, -0.9, W, "Ra8#"), moment(30, "white", "Kf2", 0.3, -4.0, W, "Ra8#"),
    moment(31, "black", "Kf8", -3.0, 2.5, B, "Rxd5"), moment(33, "white", "Kf2", 2.0, -6.0, W, "Ra8#")]}
card = build_review_moments(scan, pgn="1. e4 e5 2. Nf3 Nc6 *")
line, spoken = moments_line(card, "ru"), moments_line(card, "ru", spoken=True)
review = len(card["moments"]) == 6 and line.startswith("В разборе партии 6 моментов: 5.Kf2") and "33.Kf2" in line \
    and spoken == "В разборе партии 6 моментов."

print("ОК" if one_game and warm and review else "ПРОВЕРЬ",
      "| 83 одна партия в сессии:", one_game, "(играется", len(playing), ", пустая убрана:", s.get_board(empty.id) is None,
      ", с ходами закрыта:", kept.game_state.get("termination") if kept else None, ")",
      "| 84 разминка:", warm, "(база задач:", db, ", места:", [(p or {}).get("n") for p in places], ", после пятой:", lines[3:] or after, ")",
      "| 85 разбор:", review, "(", line, ")")
EOF
```

  → две служебные строки про Supabase (так и должно быть: команда работает без базы) и `ОК | 83 одна партия в сессии: True
  (играется 1 , пустая убрана: True , с ходами закрыта: resign ) | 84 разминка: True (база задач: True , места: [1, 2, 3, 4,
  5] , после пятой: ['Разминка окончена: решено 5 из 5.'] ) | 85 разбор: True ( В разборе партии 6 моментов: 5.Kf2,
  12...Kf8, 18.Kf2, 30.Kf2, 31...Kf8, 33.Kf2. )`. До обновления — `ImportError: cannot import name 'warmup'`. `ПРОВЕРЬ` с
  `база задач: False` — база задач не собрана (шаг 7): разминка на сервере идёт как обычная просьба; это не СТОП, отметь в
  отчёте. Любое другое `ПРОВЕРЬ` — пришли вывод человеку. Команда ничего не пишет в базу и `.env` не меняет.

Новое в версии 17.11 (подсказка к задаче не рисует её решение; урок сайта в ответе — ссылка с названием, а не голый адрес;
разминка — смешанный набор задач по уровню ученика; вопрос о своей доске не уходит в теорию эндшпиля. Код — `hermes/` (`src/`,
тесты); правки сайта этой версии уже выложены пушем в `main` и со старым Hermes работают (см. пункт «Сайт» ниже). Миграций и
новых пакетов нет, обязательных переменных нет; есть отдельный подшаг 5а «Модель и голос (по решению Асана)»: новая модель, голос
ElevenLabs и голосовой режим «связка» для всех. Если сервер на 11.11 — шаги 1, 2, 3, 4, 5 (только пункт «Новое в 17.11» и подшаг 5а), 8 и проверки 1, 3,
76–82; если на сервере уже первая редакция 17.11 — те же шаги (шаг 4 донесёт три изменённых файла) и проверки 1, 3, 80–82; если ещё раньше — все шаги, версия 11.11 входит сюда целиком):
- **Что было (отчёт тестировщика 16.11 и замер моделей 15.11).** (1) Кнопка «Подсказка» у задачи отправляет «Подскажи идею в
  этой задаче, не называя ход.» — тренер ответил словами, как просили, а на доске появилась зелёная стрелка a1→a8, то есть само
  решение. (2) Ответ тренера заканчивался голым адресом «chesster.io/learn/chess-basics/…»: сайт и приложение показывают такой
  адрес текстом, а не ссылкой. (3) Карточка «Разминка: тактика» в «Плане на сегодня» обещала пять задач, а отправляла обычное
  «Дай мне тактическую задачу» — это очередная задача программы ученика, и новичок получил пять почти одинаковых матов ладьёй из
  одного набора, по одной за просьбу. (4) На замере 15.11 вопрос «Тут есть мат в один? Ладья на d8?» был прочитан как учебный
  эндшпиль «ладья против короля», и тренер отправил короля на поле, которое бьёт ладья; ходы вставленной партии читались как
  «идеи ученика» на начальной позиции; Claude Sonnet 5.5 и Opus 5.5 (модели замера, на сервере их нет) на каждом ходу молча
  заменялись запасной моделью.
- **Подсказка не рисует решение задачи** (`src/solution_guard.py`). Сервер знает решение задачи, которая стоит на доске, и
  сколько ходов из него уже сделано. Пока задача не решена и система сама не показала решение, любая стрелка «откуда → куда»
  оставшегося хода решения до доски не доходит: метка модели в тексте (`[[arrows: …]]`), вызов `board_control`, любой другой
  инструмент, ответ режима «лучший из двух» и голосовой мост `/api/coach/tool/…`. Подсветка, в которой есть оба поля такого хода,
  теряет эти два поля; одно поле (фигура, на которую смотреть) остаётся. Стрелка не из решения не трогается; у доски, которая
  не задача, ничего не скрывается. Вырезанная метка не выписывается в текст ходом (раньше метка на месте хода превращалась в
  «…шаха — Ra8#.»). В логе — строка `solution guard: withheld from the board (the puzzle is unsolved): a1a8`.
- **Решение показывает система, и только по просьбе.** Инструмент `puzzle_solution` отвечает, только если ученик сдался или
  попросил решение своими словами («Сдаюсь, покажи решение», "I give up", «берілемін»), если вызов сделала сама страница по
  таким словам (`caller: "site"`) или если решение этой задачи уже показано. На «подскажи идею» модель получает отказ
  (`withheld`) без стрелок и без хода. После показа решение считается открытым (отметка на записи задачи): на следующий вопрос
  «а почему именно так?» стрелки хода рисуются. Новая задача на доске снова закрыта.
- **Известно и не исправлено (так было и до 17.11).** Задача, которую голосовой тренер (обычный режим, Gemini Live) поставил
  своим вызовом `/api/coach/tool/get_puzzle`, записывается в сессию только позицией — без записи о задаче и её решении. Для такой
  доски сервер решения не знает: стрелки в голосе не задерживаются, а `puzzle_solution` отвечает «No puzzle is on the board».
  Защита работает для задачи, поставленной текстовым ходом (чат и его кнопки; режим «связка» `?voice=pipeline` тоже идёт через
  текстовый ход). Замечено 17.11 при подготовке проверки 81; на сервере для этого делать ничего не нужно.
- **Урок сайта — ссылка с названием** (`src/lesson_links.py`). Строка сервера об уроке теперь сама ссылка: «Урок на сайте:
  [«Мат в один ход»](https://chesster.io/learn/…) (Основы шахмат)» — на всех трёх языках. Любой адрес урока, который модель
  оставила в ответе голым (со схемой или без, `chesster.io` или адрес школы вроде `chess-empire.chesster.io`, в угловых
  скобках, в обратных кавычках), на выходе переписывается в `[название](https://…)`: название — из данных урока, которые
  вернули инструменты этого хода, а если их нет — нейтральное слово на языке ответа («урок» / «курс» / «уроки»). Работает на
  потоке (адрес, разрезанный между кусками ответа, собирается), в ответе «лучший из двух» и в ответе без потока; готовую ссылку
  `[текст](адрес)` и чужие адреса (lichess.org, `chesster.io/pricing`) не трогает. Подсказка модели и подсказки инструментов
  просят ту же форму (шаблон подсказки 21 — `PROMPT_TEMPLATE_VERSION`). Выключателя нет; прежний `COACH_LESSON_LINK=0` по-прежнему
  только убирает строку сервера об уроке.
- **Разминка — смешанный набор по уровню** (`src/board_lock.py` `asks_warmup`, `src/tools/puzzles.py` `warmup_puzzles`).
  Сервер читает слова карточки — «Разминка: дай мне 5 разных тактических задач по моему уровню.», "Warm-up: give me 5 different
  tactical puzzles at my level.", «Жаттығу: маған деңгейіме сай 5 түрлі тактикалық есеп бер.» — и то же своими словами («Давай
  разминку: три задачи»): слово о разминке, слово-просьба и слово о задачах. Набор собирается из базы задач Lichess: по одной
  задаче из разных семейств тем (12 семейств: вилка, связка, сквозной удар, вскрытое нападение, висящая фигура, маты и т. д.),
  рейтинг каждой — не дальше 200 от рейтинга ученика из профиля (без профиля — 1200; шкала 600–2800), ни одной из уже
  показанных в этой сессии. Первая задача сразу на доске, остальные — в очереди сессии («Дальше»). Число — из слов, иначе пять.
  Обычное «Дай мне тактическую задачу» значит то же, что раньше (очередная задача программы); «Разминка: дай задачи на вилку» —
  задачи на эту тему. Если базы задач на сервере нет (шаг 7 не выполнен) или рядом с рейтингом ничего не нашлось, просьба идёт
  как обычная — очередные задачи программы. Набор на базе Lichess собирается за ~0,02 с (Mac, 17.11; пример на уровне 1200:
  темы capturingDefender, doubleCheck, intermezzo, clearance, pin, рейтинги 1204, 1149, 1215, 1152, 1297). Выключателя нет.
- **Вопрос о своей доске отвечается по этой доске** (`src/question_position.py`, `src/board_lock.py`, `src/hypothetical.py`,
  `src/voice_engine_note.py`). «Мат в один», «мат в 2 хода», "mate in two" — это счёт ходов на позиции, а не название
  эндшпиля; эндшпиль, названный словами, которые показывают на доску ученика («тут», «сейчас», поле: «Как тут поставить мат
  ладьёй?»), остаётся вопросом об этой доске — учебная позиция её не подменяет («Как поставить мат ладьёй?» без таких слов —
  по-прежнему теория). К ходу, который ученик назвал и который даёт шах, сервер дописывает ответы на шах («king moves: Kh7») —
  по ним видно, мат это или нет. Про линию, в которой никто ничего не взял, сказано «no material has changed hands» вместо
  «the material is level again» (так тренер говорил «материал равный» при лишней ладье). Лучшая линия движка, которая кончается
  ничьей без мата (пат, недостаточно материала), говорит, что осталось на доске: «After this line: … White: Ke1, Na8 … Black:
  Kd7 … neither side has enough material to mate» — с одной пометкой «tablebase: DRAW» одинокий конь назывался «ладейным
  эндшпилем».
- **Ходы вставленной партии — это партия, а не идеи ученика** (`src/model_router.py` `without_game`,
  `src/prompt_builder.py`). В разборе «Вот моя партия, где я ошибся? 1. e4 e5 …» названные учеником ходы читаются только из
  слов вокруг партии (вопрос после партии — «А если бы 5.Bxf7+?» — свой ход сохраняет); раньше рядом с моментами движка в
  сообщение модели попадало «Nc6: NOT legal for the side to move» про начальную позицию. Блок разбора теперь говорит прямо:
  ход, которого нет в списке, потерял меньше 1,5 пешки и главной ошибкой или зевком не является (тренер называл главной
  ошибкой 4.Nxe5 при первом в списке 5.Nxf7).
- **Модель, которая не умеет отключать «раздумья», получает самый низкий уровень** (`src/config.py`,
  `src/llm_transport.py`). Claude Sonnet 5.5 и Opus 5.5 на выключатель `reasoning: {enabled: false}` отвечают HTTP 400
  («Reasoning is mandatory for this endpoint and cannot be disabled»), и ход без единой строки в логе уходил на запасную модель.
  Для моделей из `COACH_REASONING_MANDATORY` (префиксы через запятую; по умолчанию
  `anthropic/claude-sonnet-5.5,anthropic/claude-opus-5.5`) вместо выключателя шлётся уровень `minimal` (или
  `COACH_REASONING_EFFORT`, если он задан уровнем) — как уже было для Gemini 3. На DeepSeek, Gemini, Haiku 5.5 и
  `openai/gpt-6.1-terra` ничего не меняется. Ещё в `hermes/scripts/` добавлен скрипт замеров `blind_sheet.py` — сервер его не
  использует.
- **Озвучка «связки» может идти в ElevenLabs напрямую** (`src/voice_tts.py`). Это только голосовой режим «связка» на сайте;
  обычный голосовой режим (Gemini Live) не затронут. Если в `.env` есть `ELEVENLABS_API_KEY` и модель озвучки названа
  `elevenlabs/<model_id>`, запрос идёт в ElevenLabs с этим ключом и с названным языком (`ru` / `kk` / `en`), чтобы короткая
  фраза не читалась на соседнем языке; остальные модели остаются на OpenRouter. Без ключа ничего не меняется (по умолчанию —
  `google/gemini-3.8-flash-tts` через OpenRouter). Настройка — в подшаге 5а.
- **Голос не замолкает, если ElevenLabs отказал** (`src/voice_tts.py`, редакция 17.11-2). Кусок ответа, который ElevenLabs
  не озвучил (кончилась квота, ключ не принят, сервис недоступен), тут же озвучивается голосом по умолчанию
  (`google/gemini-3.8-flash-tts` через OpenRouter): тренер меняет голос, а не замолкает. После отказа ElevenLabs не
  спрашивается 60 секунд (чтобы недоступный сервис не задерживал каждый следующий кусок), потом снова пробуется. В логе —
  строка `voice tts: ElevenLabs did not read the chunk (<код>) — google/gemini-3.8-flash-tts reads for 60s`; заголовок
  ответа `X-Tts-Model` называет модель, которая на самом деле говорила.
- **Какой голосовой режим включён, говорит сервер** (редакция 17.11-2). Новый адрес `GET /api/coach/voice/mode` отвечает
  `{"mode":"live"}` или `{"mode":"pipeline"}` по переменной `COACH_VOICE_MODE` в `.env` (нет переменной — `live`). Сайт
  спрашивает его при открытии страницы тренера: `pipeline` — кнопка микрофона включает «связку» (слова ученика → текстовый
  тренер → ответ вслух голосом из `src/voice_tts.py`), `live` или нет ответа — прежний Gemini Live. Режим меняется строкой в
  `.env` и перезапуском, без выкладки сайта. Ученик, который сам открыл `?voice=live` или `?voice=pipeline`, остаётся в
  выбранном режиме (выбор запоминается в его браузере) — этими же ссылками режимы сравнивают между собой.
- **Карточка разминки помечена** (`src/daily_plan.py`, редакция 17.11-2). «План на сегодня» отдаёт карточку разминки с
  полем `"warmup": true` — знак, что этот сервер читает слова разминки. Сайт и приложение отправляют «Разминка: дай мне 5
  разных тактических задач по моему уровню.» только по этому знаку; со старым сервером карточка отправляет прежнее «Дай мне
  тактическую задачу» (старый сервер на слова разминки ставил пять задач подряд и оставлял на доске последнюю).
- **Сайт (уже выложен пушем в `main`, отдельно делать ничего не нужно).** «Связка» озвучивает ход на языке слов ученика, а
  не интерфейса; оборванное соединение в чате называется на языке ученика, а не «Failed to fetch»; установленное приложение
  (PWA) поворачивается вместе с устройством; фраза, которую распознавание дописало с заглавной буквы, не уходит в чат второй
  раз. Режим голоса и слова карточки «Разминка» сайт берёт у сервера (два пункта выше), поэтому **порядок выкладки не
  важен**: пока сервер старый, сайт работает по-старому, и переключается сам, как только сервер обновлён.
- **Чем проверено.** Тесты версии проходят (в шести файлах и `test_daily_plan.py`: `tests/unit/test_hint_no_solution_1117.py`,
  `test_lesson_links_1117.py`, `test_warmup_1117.py`, `test_own_board_1115.py`, `test_voice_tts_2026_10_25.py`,
  `test_engine_note_turn.py`). Команды проверок 76–82 выполнены 17.11 на Mac на коде этой версии, вывод «до обновления» — на
  коде 11.11; настоящая модель и платные сервисы в них не вызываются.
- Проверка 76 (без модели и без сервера; подсказка не рисует решение, решение — только по просьбе):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import json
from src.board_markup import strip_markup
from src.sessions import session_store
from src.solution_guard import is_revealed, secret_moves, withhold_solution
from src.tools.puzzles import _handle_puzzle_solution
FEN, HINT = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "Подскажи идею в этой задаче, не называя ход."
def arrows(*moves):
    return [{"type": "draw_arrows", "arrows": [{"from": m[:2], "to": m[2:], "brush": "green"} for m in moves]}]
def drawn(actions):
    return [a["from"] + a["to"] for act in actions for a in act.get("arrows", [])]
s = session_store.create("deploy-check")
s.apply_board_actions([{"type": "set_puzzle", "fen": FEN, "solution": ["Ra8#"], "puzzle_id": "check76"}], board_id=s.ensure_board().id)
board = lambda: s.get_board(s.active_board_id)
secret = secret_moves(board())
kept, held = withhold_solution(arrows("g8h8", "a1a8", "h2h3"), board())
squares, _ = withhold_solution([{"type": "highlight_squares", "squares": ["a8", "g8", "a1"], "color": "red"}], board())
text, marks = strip_markup("Начни с шаха — [[arrows: a1a8]].", FEN, secret=lambda: secret_moves(board()))
hint = json.loads(_handle_puzzle_solution({}, session_id=s.id, student_message=HINT))
closed = bool(hint.get("withheld")) and "board_actions" not in hint and "Ra8" not in json.dumps(hint) and not is_revealed(board())
gave_up = json.loads(_handle_puzzle_solution({}, session_id=s.id, student_message="Сдаюсь, покажи решение"))
after, held_after = withhold_solution(arrows("a1a8"), board())
ok = secret == [("a1", "a8")] and drawn(kept) == ["g8h8", "h2h3"] and held == ["a1a8"] and squares[0]["squares"] == ["g8"] \
    and marks == [] and "a8" not in text and closed and drawn(gave_up.get("board_actions") or []) == ["a1a8"] \
    and is_revealed(board()) and drawn(after) == ["a1a8"] and held_after == []
print("ОК" if ok else "ПРОВЕРЬ", "| скрыто:", secret, "| стрелки не из решения остались:", drawn(kept), "| стрелка решения задержана:", held,
      "| подсветка без полей хода:", squares[0]["squares"], "| метка модели:", marks, repr(text), "| решение без просьбы закрыто:", closed,
      "| «сдаюсь» показывает:", drawn(gave_up.get("board_actions") or []), "| после показа стрелка проходит:", drawn(after))
EOF
```

  → `ОК | скрыто: [('a1', 'a8')] | стрелки не из решения остались: ['g8h8', 'h2h3'] | стрелка решения задержана: ['a1a8'] |
  подсветка без полей хода: ['g8'] | метка модели: [] 'Начни с шаха —.' | решение без просьбы закрыто: True | «сдаюсь»
  показывает: ['a1a8'] | после показа стрелка проходит: ['a1a8']` (до обновления — `ModuleNotFoundError: No module named
  'src.solution_guard'`). `SUPABASE_URL=` задан только для этой команды (сессия проверки не пишется в базу), `.env` не
  трогай; строки `Supabase not configured…` перед ответом — от него, это не ошибка (так же в проверке 78).
- Проверка 77 (без модели и без сервера; адрес урока уходит ученику ссылкой с названием):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import json
from src.lesson_links import LessonLinks, link_lessons
from src.prompt_builder import PROMPT_TEMPLATE_VERSION
from src.server import lesson_link_line
URL = "https://chesster.io/learn/chess-basics/mate-in-one"
SRC = [json.dumps({"lesson_id": "l1", "title": "Мат в один ход", "url": URL, "course": {"title": "Основы шахмат"}}, ensure_ascii=False)]
bare = link_lessons("Пройди урок: chesster.io/learn/chess-basics/mate-in-one. Потом вернёмся.", SRC, "ru")
unnamed = link_lessons("See chesster.io/learn/x/y", [], "en")
school = link_lessons("Урок: chess-empire.chesster.io/learn/chess-basics/mate-in-one", SRC, "ru")
kept = [f"Пройди [урок «Мат в один ход»]({URL}) и возвращайся.", "Партия: https://lichess.org/learn/x и chesster.io/pricing."]
same = all(link_lessons(t, SRC, "ru") == t for t in kept)
f = LessonLinks(lambda: SRC, "ru")
stream = "".join(f.feed(p) for p in ["Урок: chess", "ter.io/learn/chess-ba", "sics/mate-in-one.", " Пройди его."]) + f.flush()
line = lesson_link_line(SRC, "Объяснение без ссылки.", "ru")
ok = bare == f"Пройди урок: [Мат в один ход]({URL}). Потом вернёмся." and unnamed == "See [lesson](https://chesster.io/learn/x/y)" \
    and school == "Урок: [Мат в один ход](https://chess-empire.chesster.io/learn/chess-basics/mate-in-one)" and same \
    and stream == f"Урок: [Мат в один ход]({URL}). Пройди его." and line == f"Урок на сайте: [«Мат в один ход»]({URL}) (Основы шахмат)" \
    and PROMPT_TEMPLATE_VERSION == "21"
print("ОК" if ok else "ПРОВЕРЬ", "| голый адрес:", bare, "| без названия:", unnamed, "| готовая ссылка и чужие адреса не тронуты:", same,
      "| по кускам:", stream, "| строка сервера:", line, "| шаблон подсказки:", PROMPT_TEMPLATE_VERSION)
EOF
```

  → `ОК | голый адрес: Пройди урок: [Мат в один ход](https://chesster.io/learn/chess-basics/mate-in-one). Потом вернёмся. | без
  названия: See [lesson](https://chesster.io/learn/x/y) | готовая ссылка и чужие адреса не тронуты: True | по кускам: Урок: [Мат
  в один ход](https://chesster.io/learn/chess-basics/mate-in-one). Пройди его. | строка сервера: Урок на сайте: [«Мат в один
  ход»](https://chesster.io/learn/chess-basics/mate-in-one) (Основы шахмат) | шаблон подсказки: 21` (до обновления —
  `ModuleNotFoundError: No module named 'src.lesson_links'`). Команда никуда не обращается: урок в ней — пример, а не запись
  сайта.
- Проверка 78 (без модели и без сервера; слова разминки и смешанный набор из базы задач):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import json
from src import puzzle_db
from src.board_lock import asks_warmup
from src.intent import read_intent
from src.sessions import session_store
from src.tools import puzzles as pz
CARD = ["Разминка: дай мне 5 разных тактических задач по моему уровню.", "Warm-up: give me 5 different tactical puzzles at my level.",
        "Жаттығу: маған деңгейіме сай 5 түрлі тактикалық есеп бер."]
words = [asks_warmup(t) and read_intent(t) == {"kind": "puzzle", "theme": None} and pz.count_in_words(t) == 5 for t in CARD]
plain = [asks_warmup(t) for t in ("Дай мне тактическую задачу", "Маған жаттығу бер", "Дай подсказку к этой задаче из разминки")]
db = puzzle_db.db_available()
s = session_store.create("deploy-check")
out = json.loads(pz._handle_get_puzzle({}, session_id=s.id, user_id="deploy-check", student_message=CARD[0]))
got = out.get("puzzles") or []
family = lambda theme: next((i for i, f in enumerate(pz.WARMUP_FAMILIES) if theme in f), None)
themes = [p.get("warmup_theme") for p in got]
near = all(abs(int(p.get("rating") or 0) - out.get("rating", 0)) <= pz.WARMUP_RATING_SPREAD for p in got)
mixed = out.get("source") == "warmup" and len(got) == 5 and len({family(t) for t in themes}) == 5 and None not in map(family, themes) and near
queued = len(s.puzzle_queue) == 4 and [a.get("type") for a in out.get("board_actions") or []] == ["set_puzzle"]
ok = all(words) and not any(plain) and db and mixed and queued
print("ОК" if ok else "ПРОВЕРЬ", "| слова карточки ru, en, kz:", words, "| обычные просьбы:", plain, "| база задач:", db,
      "| источник:", out.get("source"), "| уровень:", out.get("rating"), "| темы:", themes, "| рейтинги:", [p.get("rating") for p in got],
      "| разные и рядом с уровнем:", mixed, "| одна на доске, четыре в очереди:", queued)
EOF
```

  → `ОК | слова карточки ru, en, kz: [True, True, True] | обычные просьбы: [False, False, False] | база задач: True | источник:
  warmup | уровень: 1200 | темы: [<пять разных тем, например 'pin', 'attraction', 'hangingPiece', 'sacrifice', 'fork'>] |
  рейтинги: [<пять чисел от 1000 до 1400>] | разные и рядом с уровнем: True | одна на доске, четыре в очереди: True` (до
  обновления — `ImportError: cannot import name 'asks_warmup' from 'src.board_lock'`). Задачи каждый запуск другие; уровень
  1200 — потому что у пользователя проверки нет профиля. `ПРОВЕРЬ` с `база задач: False` — база задач не собрана (шаг 7):
  разминка на сервере идёт как обычная просьба (очередные задачи программы); это не СТОП, отметь в отчёте. `ПРОВЕРЬ` со
  словами `False` при `база задач: True` — пришли вывод человеку.
- Проверка 79 (без модели и без сервера; вопрос о своей доске, ответы на шах, вставленная партия, модели с обязательными
  «раздумьями»):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import chess
from src import config, hypothetical
from src.model_router import without_game
from src.prompt_builder import review_block
from src.question_position import about_own_position, endgame_theory
from src.server import _reasoning_config
from src.voice_engine_note import _line_end
own = endgame_theory("Тут есть мат в один? Ладья на d8?") is None and about_own_position("Как тут поставить мат ладьёй?") \
    and endgame_theory("Как поставить мат ладьёй?") is not None and not about_own_position("Как поставить мат ладьёй?")
b = chess.Board("6k1/5pp1/7p/8/8/8/5PPP/3R2K1 w - - 0 1")
m = b.parse_san("Rd8+"); after = b.copy(stack=False); after.push(m)
facts = " ".join(hypothetical.moved_piece_facts(b, after, m))
check = "gives check" in facts and "king moves: Kh7" in facts
outcome = hypothetical.line_outcome(b, m, ["Kh7", "Kf1", "h5"]) or ""
left = _line_end(chess.Board("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1"), ["d5c7", "e8d7", "c7a8", "d7e6", "e1f2"], 5) or ""
GAME = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#"
pasted = [without_game("Вот моя партия, где я ошибся? " + GAME), without_game(GAME + " А если бы 5.Bxf7+?")]
block = review_block({"total_moves": 14, "critical_moments": [{"move_number": 5, "side": "white", "move": "Nxf7", "type": "blunder",
                                                               "eval_before": -0.28, "eval_after": -6.1, "best_move": "Bxf7+"}]})
unlisted = "5.Nxf7" in block and "not listed lost less than 1.5 pawns" in block
think = [_reasoning_config(x) for x in ("anthropic/claude-sonnet-5.5", "anthropic/claude-opus-5.5", "anthropic/claude-haiku-5.5")]
ok = own and check and "no material has changed hands" in outcome and "Na8" in left and "Kd7" in left and "enough material to mate" in left \
    and pasted == ["Вот моя партия, где я ошибся?", "А если бы 5.Bxf7+?"] and unlisted \
    and all(t and t.get("effort") for t in think[:2]) and think[2] == {"enabled": False}
print("ОК" if ok else "ПРОВЕРЬ", "| вопрос о своей доске не теория:", bool(own), "| ответы на шах названы:", check, "| итог линии:", outcome or None,
      "| что осталось:", left or None, "| слова вокруг партии:", pasted, "| ход вне списка не главная ошибка:", unlisted,
      "| раздумья Sonnet 5.5, Opus 5.5, Haiku 5.5:", think, "| COACH_REASONING_MANDATORY:", config.COACH_REASONING_MANDATORY)
EOF
```

  → `ОК | вопрос о своей доске не теория: True | ответы на шах названы: True | итог линии: At the end of this line no material
  has changed hands. | что осталось: After this line: Pieces on the board — White: Ke1, Na8; no pawns. Black: Kd7; no pawns —
  neither side has enough material to mate: the game is a draw. | слова вокруг партии: ['Вот моя партия, где я ошибся?', 'А если
  бы 5.Bxf7+?'] | ход вне списка не главная ошибка: True | раздумья Sonnet 5.5, Opus 5.5, Haiku 5.5: [{'effort': 'minimal'},
  {'effort': 'minimal'}, {'enabled': False}] | COACH_REASONING_MANDATORY: ('anthropic/claude-sonnet-5.5',
  'anthropic/claude-opus-5.5')` (до обновления — `ImportError: cannot import name 'without_game' from 'src.model_router'`).
  Если у Sonnet и Opus вместо `minimal` другой уровень — в `.env` задан `COACH_REASONING_EFFORT` уровнем (это тоже `ОК`); если
  список `COACH_REASONING_MANDATORY` другой — он задан в `.env`: выпиши в отчёт, не меняй.
- Проверка 80 (без модели, без сервера и без сети; куда уходит озвучка «связки» — вызовы наружу в команде подменены):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import asyncio, os
from src import config, voice_tts
VARS = ("ELEVENLABS_API_KEY", "COACH_TTS_MODEL", "COACH_TTS_VOICE", "COACH_TTS_MODEL_KK", "COACH_TTS_VOICE_KK")
now = {"ru": voice_tts.model_and_voice("ru"), "kk": voice_tts.model_and_voice("kk"), "ключ ElevenLabs": bool(os.environ.get("ELEVENLABS_API_KEY", "").strip())}
calls = []
class Resp:
    status_code, headers = 200, {"content-type": "audio/pcm;rate=24000"}
async def router(key, model, voice, text):
    calls.append(("OpenRouter", model, voice)); return None, Resp()
async def eleven(key, model, voice, text, language):
    calls.append(("ElevenLabs", model, voice, language)); return None, Resp()
voice_tts.open_stream, voice_tts.open_elevenlabs_stream = router, eleven
def say(locale, **env):
    for k in VARS:
        os.environ.pop(k, None)
    os.environ.update(env); os.environ.setdefault("OPENROUTER_API_KEY", "check")
    return asyncio.run(voice_tts.speak("Хороший ход.", locale)).headers.get("x-tts-model")
EL = {"COACH_TTS_MODEL": "elevenlabs/eleven_v4_turbo", "COACH_TTS_VOICE": "bIHbv24MWmeRgasZH58o",
      "COACH_TTS_MODEL_KK": "elevenlabs/eleven_v4_turbo", "COACH_TTS_VOICE_KK": "bIHbv24MWmeRgasZH58o"}
heads = [say("ru"), say("ru", ELEVENLABS_API_KEY="check", **EL), say("kk", ELEVENLABS_API_KEY="check", **EL), say("ru", **EL)]
ok = calls == [("OpenRouter", "google/gemini-3.8-flash-tts", "Achird"), ("ElevenLabs", "eleven_v4_turbo", "bIHbv24MWmeRgasZH58o", "ru"),
               ("ElevenLabs", "eleven_v4_turbo", "bIHbv24MWmeRgasZH58o", "kk"), ("OpenRouter", "elevenlabs/eleven_v4_turbo", "bIHbv24MWmeRgasZH58o")] \
    and heads == ["google/gemini-3.8-flash-tts"] + ["elevenlabs/eleven_v4_turbo"] * 3
print("ОК" if ok else "ПРОВЕРЬ", "| без переменных:", calls[0], "| с ключом, ru:", calls[1], "| с ключом, kk:", calls[2],
      "| модель ElevenLabs без ключа уходит в:", calls[3][0], "| X-Tts-Model:", heads, "| сейчас в .env:", now)
EOF
```

  → `ОК | без переменных: ('OpenRouter', 'google/gemini-3.8-flash-tts', 'Achird') | с ключом, ru: ('ElevenLabs',
  'eleven_v4_turbo', 'bIHbv24MWmeRgasZH58o', 'ru') | с ключом, kk: ('ElevenLabs', 'eleven_v4_turbo', 'bIHbv24MWmeRgasZH58o',
  'kk') | модель ElevenLabs без ключа уходит в: OpenRouter | X-Tts-Model: ['google/gemini-3.8-flash-tts',
  'elevenlabs/eleven_v4_turbo', 'elevenlabs/eleven_v4_turbo', 'elevenlabs/eleven_v4_turbo'] | сейчас в .env: {'ru':
  ('google/gemini-3.8-flash-tts', 'Achird'), 'kk': ('google/gemini-3.8-flash-tts', 'Achird'), 'ключ ElevenLabs': False}`. До
  обновления — `ПРОВЕРЬ | … | с ключом, ru: ('OpenRouter', 'elevenlabs/eleven_v4_turbo', 'bIHbv24MWmeRgasZH58o') | …` (ключ
  ElevenLabs не читался, всё шло в OpenRouter). Ключи и переменные в команде — подставные, только внутри неё: ни одного запроса
  наружу нет, `.env` не меняется. Хвост `сейчас в .env` показывает настоящую настройку сервера: такой, как здесь, — если
  подшаг 5а (голос) не выполнялся; после него — `elevenlabs/eleven_v4_turbo`, голос `bIHbv24MWmeRgasZH58o` и `'ключ ElevenLabs':
  True` (сам ключ не печатается). Пара `elevenlabs/…` при `'ключ ElevenLabs': False` — ошибка настройки: озвучка «связки»
  уходит в OpenRouter, где этой модели нет; напиши человеку.
- Проверка 82 (без модели, без сервера и без сети; редакция 17.11-2: режим голоса, запасной голос при отказе ElevenLabs,
  знак на карточке разминки — вызовы наружу в команде подменены):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import asyncio, os
from src import config, voice_tts
from src.daily_plan import _warmup_card
now = voice_tts.voice_mode()
modes = []
for value in (None, "pipeline", "live", "что-то"):
    os.environ.pop("COACH_VOICE_MODE", None)
    if value:
        os.environ["COACH_VOICE_MODE"] = value
    modes.append(voice_tts.voice_mode())
calls = []
class Resp:
    def __init__(self, status):
        self.status_code, self.headers = status, {"content-type": "audio/pcm;rate=24000"}
    async def aread(self):
        return b"quota_exceeded"
    async def aclose(self):
        pass
class Client:
    async def aclose(self):
        pass
async def router(key, model, voice, text):
    calls.append(("OpenRouter", model, voice)); return Client(), Resp(200)
async def eleven(key, model, voice, text, language):
    calls.append(("ElevenLabs", model)); return Client(), Resp(401)
voice_tts.open_stream, voice_tts.open_elevenlabs_stream = router, eleven
os.environ.update(ELEVENLABS_API_KEY="check", OPENROUTER_API_KEY="check", COACH_TTS_MODEL="elevenlabs/eleven_v4_turbo", COACH_TTS_VOICE="bIHbv24MWmeRgasZH58o")
heads = [asyncio.run(voice_tts.speak("Хороший ход.", "ru")).headers.get("x-tts-model") for _ in range(2)]
spare = ("OpenRouter", "google/gemini-3.8-flash-tts", "Achird")
card = _warmup_card()
ok = modes == ["live", "pipeline", "live", "live"] and calls == [("ElevenLabs", "eleven_v4_turbo"), spare, spare] \
    and heads == ["google/gemini-3.8-flash-tts"] * 2 and card.get("warmup") is True
print("ОК" if ok else "ПРОВЕРЬ", "| режим без переменной / pipeline / live / мусор:", modes, "| отказ ElevenLabs:", calls,
      "| X-Tts-Model:", heads, "| карточка разминки:", card, "| сейчас в .env режим:", now)
EOF
```

  → две служебные строки `voice tts: upstream 401 …` и `voice tts: ElevenLabs did not read the chunk (502) — … reads for 60s`
  (так и должно быть: отказ в команде подставной), потом `ОК | режим без переменной / pipeline / live / мусор: ['live',
  'pipeline', 'live', 'live'] | отказ ElevenLabs: [('ElevenLabs', 'eleven_v4_turbo'), ('OpenRouter',
  'google/gemini-3.8-flash-tts', 'Achird'), ('OpenRouter', 'google/gemini-3.8-flash-tts', 'Achird')] | X-Tts-Model:
  ['google/gemini-3.8-flash-tts', 'google/gemini-3.8-flash-tts'] | карточка разминки: {'type': 'weak_spot', 'puzzles': 5,
  'warmup': True} | сейчас в .env режим: live`. Читается так: первый кусок ElevenLabs не озвучил — его прочитал запасной
  голос; второй кусок в ElevenLabs уже не ходил (пауза 60 с). Хвост `сейчас в .env режим` — настоящая настройка сервера:
  `live`, пока часть 3 подшага 5а не выполнена, после неё — `pipeline`. До обновления команда падает на
  `AttributeError: … has no attribute 'voice_mode'` (на первой редакции 17.11) или на импорте. Ключи в команде подставные,
  наружу нет ни одного запроса, `.env` не меняется.
- Проверка 81 (без модели, после шага 8; на работающем сервере: разминка через голосовой мост и ответы на шах в идее ученика):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import json, os, urllib.request as u
URL = os.environ.get("HERMES_URL", "http://localhost:8642")
H = {"Content-Type": "application/json", "X-User-Id": "deploy-check"}
def call(path, body=None, method="POST"):
    return json.load(u.urlopen(u.Request(URL + path, None if body is None else json.dumps(body).encode(), H, method=method), timeout=60))
def result(r):
    return json.loads(r["result"]) if isinstance(r.get("result"), str) else (r.get("result") or {})
CARD = "Разминка: дай мне 5 разных тактических задач по моему уровню."
sid = call("/api/coach/sessions", {})["id"]
def puzzle(said):
    r = call("/api/coach/tool/get_puzzle", {"args": {}, "session_id": sid, "utterance": said, "locale": "ru"})
    return result(r), [a.get("puzzle_id") for a in r.get("board_actions") or [] if a.get("type") == "set_puzzle"]
warm, first = puzzle(CARD)
nxt, second = puzzle("Дальше")
call("/api/coach/sessions/" + sid, method="DELETE")
ids = [p.get("puzzle_id") for p in warm.get("puzzles") or []]
themes = [p.get("warmup_theme") for p in warm.get("puzzles") or []]
idea = call("/api/coach/voice/idea", {"text": "Тут есть мат в один? Ладья на d8?", "fen": "6k1/5pp1/7p/8/8/8/5PPP/3R2K1 w - - 0 1"}).get("note") or ""
replies = "gives check" in idea and "king moves: Kh7" in idea
ok = warm.get("source") == "warmup" and len(ids) == 5 and len(set(themes)) == 5 and first == ids[:1] and second == ids[1:2] \
    and nxt.get("left_in_queue") == 3 and replies
print("ОК" if ok else "ПРОВЕРЬ", "| разминка:", warm.get("source"), "| уровень:", warm.get("rating"), "| темы:", themes,
      "| первая на доске:", bool(first) and first == ids[:1], "| «Дальше» — вторая из набора:", bool(second) and second == ids[1:2],
      "| осталось в очереди:", nxt.get("left_in_queue"), "| ответы на шах Rd8+ названы:", replies)
EOF
```

  → `ОК | разминка: warmup | уровень: 1200 | темы: [<пять разных тем>] | первая на доске: True | «Дальше» — вторая из набора:
  True | осталось в очереди: 3 | ответы на шах Rd8+ названы: True`. До обновления — `ПРОВЕРЬ | разминка: <site_lesson или
  None> | … | темы: [None, None, None, None, None] | … | ответы на шах Rd8+ названы: False` (пять очередных задач вместо
  смешанного набора). Запросы идут от пользователя `deploy-check`; сессия проверки создаётся и в конце удаляется, ни
  одна доска учеников не меняется; вторая часть считает один ход движком (Stockfish), модель не вызывается. `ПРОВЕРЬ` с
  `разминка: site_lesson` при верном последнем поле — на сервере нет базы задач (см. проверку 78): отметь в отчёте, не СТОП.

Новое в версии 11.11 (голосовой тренер: позиция, о которой он говорит, стоит на доске; служебные записи не звучат и не
показываются. Код — `hermes/` (`src/`, `content/lessons/stupeni_steps_1-3.json`, тесты) и страница тренера на сайте
(`frontend/src/hooks/useGeminiLive.ts`, `frontend/src/lib/coach/voice-notes.ts`, `voice-pipeline.ts`, `CoachChat.tsx`) — сайт
выкладывается сам пушем в `main`. Порядок выкладки любой: старый Hermes новой странице просто не присылает признак `unshown`
(страница работает как раньше, служебные записи режет уже сама), новая проверка на старой странице приходит как обычное
замечание после ответа. Миграций, новых пакетов и обязательных переменных нет; если сервер на 10.11 — шаги 1, 2, 4, 8 и
проверки 1, 3, 73–75; если ещё раньше — все шаги, версия 10.11 входит сюда целиком):
- **Что было (телефон Александра, 10.11, голос, режим «Анализ», на доске начальная позиция).** Тренер сказал «Отлично, смотри
  на доску. Шах — это когда на твоего короля нападают. Видишь, белого короля атакует чёрная ладья? У тебя есть три…» — такой
  позиции на доске не было. На «не вижу» ответил «…сейчас всё исправлю. [Board] …» и зачитал вслух служебную запись позиции;
  доска не изменилась.
- **Причина 1: урок учебника рассказывал про картинку, которой у тренера нет.** В учебнике «Ступени» урок «Шах и мат» говорит
  «На картинке сверху белому королю стоит шах от черной ладьи. У белых есть 3 возможных защиты…», а у двух его картинок (и у
  четырёх картинок урока «Рокировка») не было позиции: текст уходил модели с пустой меткой «[Диаграмма]», на доску не ставилось
  ничего, и модель пересказывала картинку как видимую. Теперь эти шесть позиций внесены с картинок учебника и проверены
  (`content/lessons/stupeni_steps_1-3.json`: шах от ладьи с тремя защитами — ферзь бьёт ладью, король уходит, слон закрывает;
  мат; рокировка до и после). Там, где позиции у картинки по-прежнему нет (схемы без королей: «как ходит ладья», нотация —
  35 картинок из 187), текст для тренера прямо говорит: «картинка учебника, ученик её НЕ видит» (`src/lesson_texts.py`,
  `UNSEEN_PICTURE`). Чат урока на странице `/learn` читает текст как раньше (его код не менялся); новые шесть диаграмм он
  тоже получит — это общие данные учебника.
- **Причина 2: «шах» находил не тот урок.** Тема искалась по вхождению букв: «шах» и «мат» — это часть слова «шахмат», поэтому
  на «что такое шах» ставились два голых короля из первого урока курса «Основы шахмат» (на проде 11.11 проверено: `get_topic`
  отдавал `set_puzzle 7k/8/8/8/8/4K3/8/8`), а `get_lesson("Шах")` отвечал «неоднозначно». Теперь тема ищется по целым словам,
  урок с точно таким названием идёт первым («мат» — урок «Мат» с диаграммой мата, а не «Шах»), вопрос читается так, как его
  говорят вслух («Объясни мне, что такое шах», «я не понял, покажи ещё раз, что такое мат», «what is a check», «шах деген не»)
  (`src/tools/learning_path.py`). У урока учебника, который на сайте разбит на несколько уроков, первой идёт диаграмма с
  подписью этого урока.
- **Инструмент, который ничего не поставил на доску, так и говорит.** `get_topic`, `get_lesson`, `lookup_opening`,
  `famous_game`: если вызов не поставил позицию, в ответе модели строка `board_now`: «на доску НИЧЕГО не поставлено, не говори
  „смотри на доску“ / „на картинке“» (`src/board_truth.py`, `NOTHING_SHOWN_NOTE`). Раньше правду говорил только ответ,
  который что-то поставил.
- **Тренер показывает на доску, а на ней ничего этого нет — его останавливают сразу.** Новая проверка
  `src/unshown_board.py`: на доске голая начальная позиция (или пустая доска), ни партии, ни загруженной игры — а тренер
  говорит «смотри на доску… видишь, короля атакует ладья», «теперь на доске пример спёртого мата», «я поставил пример».
  На такой доске никто никого не атакует и примера нет, значит фраза неверна независимо от слов. В голосе
  (`/api/coach/voice/check`) ответ несёт `"unshown": true`: страница обрывает реплику сразу (а не после всего объяснения) и
  говорит модели поставить пример инструментом. Определения («шах — это когда…»), условия («если», «после»), отрицания,
  предложения («хочешь, покажу?») и слова о самой начальной позиции не трогаются. Переключатели — детекторы
  `unshown_board_voice` (голос, включён) и `unshown_board` (текстовый ответ: только запись в лог `detector_shadow`, фразы
  не вырезаются, пока срабатывания не просмотрены) через общие `COACH_DETECTORS_OFF` / `COACH_DETECTORS_SHADOW`.
- **Служебная запись в речи обрывает реплику (сайт).** Тег в квадратных скобках («[Board]», «[Topic]», «[Диаграмма: …]»),
  запись позиции (FEN) или имя инструмента в словах голосового тренера: страница в тот же момент прекращает
  воспроизведение, остаток реплики не звучит и не показывается в чате, а модели уходит заметка «озвучивание записи ничего не
  меняет, доска меняется только инструментом». Раньше чат знал шесть названий тегов и убирал только сам тег. В режиме
  «связки» (`?voice=pipeline`) такие записи вырезаются из текста до озвучки. Запись не исполняется как действие с доской:
  позицию, выписанную моделью из головы, ставить нельзя (`src/board_truth.py`), модель отправляют к инструменту.
  Переключатели страницы (переменные сборки Vercel, по умолчанию включено): `NEXT_PUBLIC_VOICE_RECORD_CUT=0`,
  `NEXT_PUBLIC_VOICE_UNSHOWN_CUT=0`; не больше двух обрывов на одну реплику ученика.
- **Подсказка голосовой модели:** доска меняется только вызовом инструмента; «смотри на доску» — только о позиции, про которую
  результат инструмента сказал, что она на доске; теги, FEN и имена инструментов вслух не произносятся
  (`src/prompt_builder.py`, `VOICE_TOOL_LAYER`).
- **Живые прогоны 11.11 (настоящая голосовая модель, инструменты — код Hermes, программа сайта — снимок; 11 сессий).** На
  коде main поломка воспроизвелась дословно: «Один момент, сейчас покажу. [Board]…»; «Вот, посмотри на эту позицию. Здесь
  белая ладья нападает на чёрного короля. Это и есть шах. Видишь?» — при начальной позиции на доске. На этой версии: «Что
  такое шах?» — на доске диаграмма учебника, тренер говорит «чёрная ладья напала на твоего короля… можно побить ладью ферзём,
  уйти королём или закрыться слоном»; «А что такое мат?» — диаграмма мата; запись «[Board]» оборвана на первом слове;
  «Вот на доске позиция, где королю деваться некуда» при начальной позиции оборвано на этой фразе.
- **Проверка на настоящей странице с подставным микрофоном (11.11, речь ученика входила звуком; Hermes — код этой версии,
  программа сайта — снимок).** «Что такое шах?» → диаграмма шаха на доске через 0,3 с после слов ученика, «посмотри на
  доску» прозвучало позже; «…что такое мат?» → диаграмма мата; обрывов 0, служебных записей в пузырях 0. Контроль со своей
  позицией (1.e4 e5 2.Nf3, «Что здесь угрожает?») и партия голосом — обрывов 0. По итогам этой проверки в версию вошли ещё
  пять правок (отдельной настройки не требуют): пример тренера не становится «своей позицией ученика», когда страница
  сохраняет доску (иначе мат после шаха не ставился); «покажи рокировку» распознаётся как просьба показать тему; название
  модуля узнаётся в любом падеже; размытая тема от модели («castling») ищется по словам ученика; на сайте доска ученика
  переживает включение голоса (раньше затиралась начальной позицией). Не проверено: как обрыв реплики звучит на слух и
  iPhone с настоящим микрофоном. Известно и не исправлено: режим «связка» (?voice=pipeline) и текстовый чат на «что такое
  шах» отвечают словами, пример на доску не ставят.
- Проверка 73 (без модели и без сервера; данные учебника, поиск урока, правда инструмента):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import json, chess
from src import board_truth, lesson_texts
from src.tools import discover_and_register, registry
from src.tools.learning_path import fetch_programme
CHECK, MATE = "6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1 w - - 0 1", "6k1/2Q2pp1/2p2n1p/2P5/8/6B1/5PPP/r5K1 w - - 0 1"
b = chess.Board(CHECK)
data = b.is_check() and {"Qxa1", "Kh2", "Bf1"} <= {b.san(m) for m in b.legal_moves} and chess.Board(MATE).is_checkmate()
bare = sum("[Диаграмма]" in lesson_texts.explanation(r, unseen=lesson_texts.UNSEEN_PICTURE, limit=10**6) for r in lesson_texts._records())
said = json.loads(board_truth.board_truth(json.dumps({"title": "x", "lesson_text": "На картинке ладья бьёт пешку."}), {}, "get_lesson"))
truth = said.get("board_now") == board_truth.NOTHING_SHOWN_NOTE
discover_and_register()
def topic(q):
    r = json.loads(registry.get_entry("get_topic").handler({"topic": q}))
    ex = r.get("example") or {}
    return ex.get("title"), ex.get("fen"), [a.get("type") for a in r.get("board_actions") or []]
site = fetch_programme() is not None
shah, mat = (topic("Что такое шах?"), topic("Что такое мат?")) if site else (None, None)
ok = data and bare == 0 and truth and site and shah == ("Шах", CHECK, ["set_fen"]) and mat == ("Мат", MATE, ["set_fen"])
print("ОК" if ok else "ПРОВЕРЬ", "| диаграммы урока «Шах и мат»:", bool(data), "| картинок без пометки:", bare,
      "| инструмент говорит «ничего не поставлено»:", truth, "| программа сайта:", site, "| шах:", shah, "| мат:", mat)
EOF
```

  → `ОК | диаграммы урока «Шах и мат»: True | картинок без пометки: 0 | инструмент говорит «ничего не поставлено»: True |
  программа сайта: True | шах: ('Шах', '6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1 w - - 0 1', ['set_fen']) | мат: ('Мат',
  '6k1/2Q2pp1/2p2n1p/2P5/8/6B1/5PPP/r5K1 w - - 0 1', ['set_fen'])` (до обновления — `AttributeError: module
  'src.lesson_texts' has no attribute 'UNSEEN_PICTURE'`). Команда читает программу сайта из Supabase (только чтение).
  `ПРОВЕРЬ` с `программа сайта: False` — Supabase не ответил: повтори через минуту. `ПРОВЕРЬ` с другим уроком или позицией у
  «шах» / «мат» — на сайте изменились уроки модуля «Шах и Мат»: пришли вывод человеку, ничего не меняй.
- Проверка 74 (без модели и без сервера; тренер показывает на доску, на которой этого нет):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import chess
from src import config, unshown_board
from src.answer_check import CheckContext, check_sentence
def said(sentences, fen=chess.STARTING_FEN):
    ctx = CheckContext.from_fens([fen], [], question="Что такое шах?"); ctx.voice = True
    return [unshown_board.is_unshown(check_sentence(s, ctx)) for s in sentences]
a = said(["Отлично, смотри на доску.", "Шах — это когда на твоего короля нападают.", "Видишь, белого короля атакует чёрная ладья?"])
b = said(["Вот, посмотрите, теперь на доске должен быть пример спёртого мата."])
c = said(["Look at the board: the black rook attacks the white king."]) + said(["Тақтаға қара: қара ладья ақ корольге шабуыл жасап тұр."])
quiet = said(["Шах — это нападение на короля.", "На доске начальная позиция, и королю никто не угрожает.", "Хочешь, покажу пример на доске?"])
real = said(["Смотри на доску: чёрная ладья даёт шах белому королю."], "6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1 w - - 0 1")
modes = (config.detector_mode("unshown_board_voice"), config.detector_mode("unshown_board"))
ok = a == [False, False, True] and b == [True] and c == [True, True] and not any(quiet) and real == [False] and modes == ("on", "shadow")
print("ОК" if ok else "ПРОВЕРЬ", "| жалоба 10.11:", a, "| «на доске пример»:", b, "| en, kk:", c, "| верные фразы не тронуты:", not any(quiet),
      "| настоящая позиция не тронута:", real == [False], "| голос, текст:", modes)
EOF
```

  → `ОК | жалоба 10.11: [False, False, True] | «на доске пример»: [True] | en, kk: [True, True] | верные фразы не тронуты:
  True | настоящая позиция не тронута: True | голос, текст: ('on', 'shadow')` (до обновления — `ImportError: cannot import
  name 'unshown_board'`). Если `голос, текст` другие — в `.env` заданы `COACH_DETECTORS_OFF` / `COACH_DETECTORS_SHADOW` с
  этими именами: выпиши в отчёт, не меняй.
- Проверка 75 (без модели, после шага 8; на работающем сервере):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import json, os, urllib.request as u
URL = os.environ.get("HERMES_URL", "http://localhost:8642")
H = {"Content-Type": "application/json", "X-User-Id": "deploy-check"}
def call(path, body):
    return json.load(u.urlopen(u.Request(URL + path, json.dumps(body).encode(), H, method="POST"), timeout=60))
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
CHECK = "6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1 w - - 0 1"
v = call("/api/coach/voice/check", {"text": "Видишь, белого короля атакует чёрная ладья?", "fen": START, "question": "Что такое шах?",
                                    "previous": "Отлично, смотри на доску. Шах — это когда на твоего короля нападают. ", "engine": False})
t = call("/api/coach/tool/get_topic", {"args": {"topic": "Что такое шах?"}, "utterance": "Что такое шах?", "locale": "ru"})
l = call("/api/coach/tool/get_lesson", {"args": {"lesson": "Шах"}, "locale": "ru"})
acts = lambda r: [(a.get("type"), a.get("fen")) for a in r.get("board_actions") or []]
ok = v.get("unshown") is True and acts(t) == [("set_fen", CHECK)] and acts(l) == [("set_fen", CHECK)]
print("ОК" if ok else "ПРОВЕРЬ", "| голос: тренера останавливают:", v.get("unshown"), "| «что такое шах» на доске:", acts(t),
      "| урок «Шах» на доске:", acts(l))
EOF
```

  → `ОК | голос: тренера останавливают: True | «что такое шах» на доске: [('set_fen', '6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1
  w - - 0 1')] | урок «Шах» на доске: [('set_fen', '6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1 w - - 0 1')]`. До обновления —
  `ПРОВЕРЬ | голос: тренера останавливают: None | «что такое шах» на доске: [('set_puzzle', '7k/8/8/8/8/4K3/8/8 w - - 0 1')] |
  урок «Шах» на доске: []` (два голых короля вместо шаха; так отвечал прод 11.11). Запросы идут от пользователя
  `deploy-check`, без сессии: ни одна доска учеников не меняется.

Новое в версии 10.11 (разбор партии читает то, что движок посчитал заранее; код — только `hermes/` (`src/`, тесты), сайт не
менялся; миграций, новых пакетов и обязательных переменных нет; если сервер на 06.11 — шаги 1, 2, 4, 8 и проверки 1, 3, 70–72;
если ещё раньше — все шаги, версия 06.11 входит сюда целиком):
- **Разбор партии, которая уже на доске, начинается сразу.** Сервер с 31.10 считает движком позиции доски в фоне, пока ученик
  думает (`src/engine_precompute.py`), но разбор партии этим почти не пользовался: «Разбери эту партию» / «где я ошибся?» про
  партию во вкладке (партия из базы, открытая из чата), про законченную партию с тренером или про загруженную партию сначала шли
  к модели, модель тратила отдельный вызов на решение «позвать `find_critical_moments`», и только потом читался посчитанный
  разбор. Теперь сервер сам делает этот шаг — как для партии, вставленной в сообщение: ключевые моменты (с лучшим ходом) сразу
  в сообщении модели, ответ — за один вызов модели. Для идущей партии с тренером — никогда (там тренер даёт подсказки, а не
  вердикты движка); вопрос про одну позицию или ход («разбери эту позицию», «где я ошибся на 20-м ходу») — не разбор партии,
  у него остаётся строка движка по позиции. Выключатель `COACH_REVIEW_BOARD` (по умолчанию `1`).
- **Модель не пересчитывает разбор поверх серверного.** В ходе, где ключевые моменты уже в сообщении, у модели нет
  инструментов `find_critical_moments` и `review_game` (раньше был только запрет в тексте подсказки). Выключатель
  `COACH_REVIEW_NO_RESCAN` (по умолчанию `1`).
- **Вкладка с партией считается сразу при открытии.** Доска, созданная сразу с партией (`POST …/boards` — так сайт открывает
  партию из чата во вкладке), раньше не попадала в фоновый расчёт, пока её не сохраняли ещё раз; теперь попадает.
- **Партия из «Плана на сегодня» считается заранее.** Карточка «Разобрать последнюю партию» показывается при открытии
  `/coach`; теперь в этот момент её партия ставится в фоновый расчёт (самый низкий уровень: после всех досок, один процесс,
  по одной партии на ученика, устаревшее выбрасывается через 120 с). Нажатие карточки читает готовый разбор. Выключатель
  `COACH_PRECOMPUTE_PLAN` (по умолчанию `1`; работает только вместе с `COACH_PRECOMPUTE`).
- **Два разбора одной партии больше не считают одно и то же дважды.** Разбор хода и фоновый расчёт доски, на которую он
  ставит партию, шли бок о бок и считали каждую позицию по два раза; теперь позицию, которую уже считает такой же срочный
  разбор, второй берёт из его результата (фоновый расчёт ответ не задерживает: ход не ждёт фон, фон уступает процесс).
- **Разбор, который не успевает, больше не держит движок (нагрузочный тест 10.11).** (1) Партию на доске сервер разбирает сам,
  только если её разбор успеет за половину ожидания `COACH_REVIEW_WAIT_MS`: сервер считает, сколько позиций ещё не посчитано
  в фоне, и умножает на время одного поиска на этом сервере сейчас плюс то, сколько ответы сейчас ждут свободный процесс.
  Не успевает — ход идёт как раньше (модель и её инструменты), а разбор партии досчитывается в фоне к следующему вопросу.
  (2) Разбор, который не уложился в `COACH_REVIEW_WAIT_MS` (любой: вкладка, карточка плана, вставленная партия), теперь
  останавливается сразу и досчитывается в фоне. Раньше брошенный разбор продолжал считать на уровне ответа обоими процессами:
  на 10–20 учениках вопросы и проверки ходов остальных ждали его по 15–40 с — и на main тоже (через карточку плана).
  (3) Очередь фона держит не больше 24 задач и тогда, когда оба её потока ждут движок (раньше на 20 учениках доходило до 125).
  (4) Позиция идущей партии с тренером считается в фоне раньше разборов вкладок и карточек.
  `/health` → `stockfish.pool.answer_wait_ms` — сколько сейчас ответ ждёт свободный процесс Stockfish (скользящее среднее).
  Новых переменных нет.
- **Живая партия не меняется:** позиция после каждого хода по-прежнему считается в фоне (с 31.10), модели и ученику во
  время партии лучший ход не отдаётся (как и раньше: только оценка и угроза соперника, проверено тестами); после конца партии
  разбор берёт оценки ходов из памяти.
- **`/health` показывает фоновый расчёт:** `stockfish.precompute` — `on`, счётчики `jobs/steps/cancelled/failed/expired`,
  очередь сейчас `pending/running`.
- **Замеры на Mac 10.11 (партия 80 полуходов; Mac был нагружен посторонней сборкой, разброс большой):**
  Разбор партии во вкладке (80 полуходов, «Разбери эту партию», живая модель, по 4 хода): раньше модель делала 2 вызова
  (решала, что звать, потом отвечала), первое предложение ответа через 5,9–14,6 с (медиана ~6,7 с), весь ответ 7,0–16,1 с, и
  в 4 из 4 говорила только о финальной позиции («у меня на доске только финальная позиция, а не вся запись»); теперь
  1 вызов, моменты готовы через 0,13–0,16 с, первое предложение 3,4–7,6 с (медиана ~3,6 с), весь ответ 5,1–9,0 с, и разбор
  идёт по ключевым моментам партии. Без модели (время до вызова модели): вкладка — моменты в сообщении через 0,3 с вместо
  «нет моментов, модель зовёт сканирование ещё на 4–5 с»; карточка плана — 0,26 с вместо 5,0 с; разбор после партии с
  тренером — 0,2 с с моментами вместо «моментов нет»; вопрос по позиции в живой партии — 0,04–0,1 с (как было с 31.10; без
  фонового расчёта — 1,1 с); вставленная текстом партия — 2,1–5,4 с, как и раньше (её заранее не посчитать).
  На сервере (2 vCPU) расчёт медленнее в 2–3 раза, но выигрыш тот же: раньше секунды движка и лишний вызов модели были на
  пути ответа, теперь — в фоне до вопроса. **Не ускорено:** партия, которую ученик впервые вставляет текстом в сообщение, —
  её нельзя посчитать заранее (на Mac 2–6 с при ожидании `COACH_REVIEW_WAIT_MS` 6 с; на сервере такой разбор длиннее
  80 полуходов может не успеть, тогда моменты ищет сама модель, как раньше).
- Нагрузка: фон по-прежнему занимает не больше одного процесса Stockfish из двух и останавливается, как только процесс нужен
  ответу; разбор партии вкладки — один раз (дальше из памяти на 4096 позиций), карточка плана — одна партия на ученика.
  **Нагрузочный тест 10.11** (Linux-контейнер на 2 vCPU, Stockfish 16 из Ubuntu, пул 2, настройки по умолчанию; модель
  заменена заглушкой с постоянной задержкой; 1/5/10/20 учеников по 4 минуты: карточка плана, вкладка с партией в
  80 полуходов, «Разбери эту партию», вопрос по позиции, партия с тренером с ходом раз в 5–10 с, вопросы в партии, голосовые
  проверки; скрипты `hermes/scripts/loadtest/`). Медиана / 95-й процентиль, main → эта версия:
  ход в партии (вердикт + ответ движка): 5 учеников 0,67/1,8 → 0,40/0,9 с; 10 — 0,72/2,0 → 0,58/1,6 с; 20 — 3,6/7,4 →
  1,4/4,3 с. Голосовая проверка: 1,1/2,4 → 0,5/1,3 с; 1,1/2,0 → 0,7/1,9 с; 2,0/3,5 → 1,2/3,0 с (сверх 3,5 с на 20 учениках:
  3 → 1). Проверка рекомендованного хода в ответе на 20 учениках: 23/32 с → 5,1/8,8 с (дольше 8 с: 20 из 20 → 3 из 15).
  Время до вызова модели в вопросе по позиции и в партии — 1,1 с медиана, как на main (на 20 учениках main 2,1 с, эта
  версия 1,3 с). Разбор вкладки: моменты в сообщении у 3 из 5 учеников (время до модели 1,1 с медиана) и у 2 из 10
  (1,7 с); на 20 учениках фон к вопросу не успевает, и вкладка идёт как на main (2,5 с; несколько вопросов ждали 6 с).
  Карточка плана: время до модели 1,6 с против 3,1 с на main (5 учеников), 2,3 против 5,3 с (10). Память процесса со
  Stockfish — 0,65–0,74 ГБ на 1–20 учениках, как на main, роста нет; очередь фона не больше 24 задач; после конца нагрузки
  фон затихает за 2–70 с. На 1–2 учениках в первых прогонах ход и голосовая проверка в медиане были на 0,1–0,4 с медленнее
  main (ход 0,18–0,48 против 0,13–0,17 с; голос 0,6–1,1 против 0,2–0,3 с). **Разобрано (10.11, та же версия): это не код, а
  разные партии в прогонах.** Тренер в партии отвечает случайным ходом из лучших, и партии в двух прогонах расходились с
  первых ходов; а время хода почти целиком — поиск ответного хода тренера (глубина 12, 5 линий, отдельный процесс Stockfish):
  от 0,07 до 2 с в зависимости от позиции, в дебюте дольше всего. Голосовая проверка — поиск позиции после названного хода
  (глубина 16): 0,4–3,5 с, тоже по позиции. Медиана из 15–20 ходов поэтому мерила, какие позиции попались. Проверено: (1) в
  старых прогонах по фазе партии версии одинаковы — первые 8 ходов партии 0,47 против 0,47 с, дальше 0,12 против 0,13 с;
  (2) с одинаковыми партиями (ответ тренера в тесте задан позицией) на 1 ученике эта версия не медленнее main: одни партии —
  ход 0,27 против 0,32 с, голос 0,47 против 0,47 с; полный сценарий (карточка, вкладка, партия) — ход 1,0 против 1,5 с, голос
  1,5 против 1,5 с; ход за ходом время совпадает в пределах разброса (замеры 10.11 на занятом Mac, все числа в 3–8 раз выше
  первых, сравнение — только внутри пары); (3) на 2 учениках партии расходились и при заданном ответе (общий процесс ответов
  и общий процесс ходов учеников помнили позиции другого ученика) — это тоже исправлено в скриптах, но прогон после правки
  уже не делали; в двух прогонах, где партии совпали, время каждой голосовой проверки совпало с точностью до 0,1–0,4 с.
  Код Hermes не менялся; в скриптах нагрузочного теста ответ тренера теперь задан позицией и считается с пустой памятью
  движка (`BENCH_SEEDED_REPLIES`, по умолчанию включено), ходы учеников тоже, и есть трасса каждого поиска (`BENCH_TRACE`).
  20 учеников с таким темпом — выше возможностей 2 vCPU и на main (ход секунды, проверка хода дольше 8 с), эта версия
  держит их лучше main. Первая сборка ветки (до этих правок) на 10–20 учениках была хуже main: брошенные разборы вкладок
  держали оба процесса — первое слово ответа на 20 учениках 13 с медиана (main 4 с), проверка хода на 10 учениках 16 с
  (main 2 с). `COACH_PRECOMPUTE_PLAN=0` на тесте живые ответы не ускорил (разница в пределах разброса), а карточку плана
  замедлил (5–10 учеников: время до модели 3,1–4,6 с вместо 1,5–2,1 с), поэтому он оставлен включённым. Если сервер всё же
  под нагрузкой — `COACH_PRECOMPUTE_PLAN=0` первым.
- Проверка 70 (без модели и без сервера; партия во вкладке считается в фоне сразу, вопрос читает готовое):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
import random, time, chess
from src import engine_precompute
from src.sessions import session_store
from src.tools.critical_moments import find_critical_moments
rng, b, moves = random.Random(), chess.Board(), []
while len(moves) < 40 and not b.is_game_over():
    m = rng.choice(list(b.legal_moves)); moves.append(b.san(m)); b.push(m)
pgn = " ".join((f"{i // 2 + 1}. " if i % 2 == 0 else "") + s for i, s in enumerate(moves)) + " *"
engine_precompute.install()  # the server registers it at import
s = session_store.create("deploy-check")
t = time.monotonic(); s.add_board(activate=True, kind="master_game", pgn=pgn)
done = engine_precompute.idle(120); bg = time.monotonic() - t
t = time.monotonic(); r = find_critical_moments(pgn); q = time.monotonic() - t
ok = engine_precompute.enabled() and done and q < 0.3 and r.get("total_moves") == len(moves)
print("ОК" if ok else "ПРОВЕРЬ", "| фоновый разбор после открытия вкладки: %.1f с" % bg, "| разбор при вопросе: %.2f с" % q,
      "| COACH_PRECOMPUTE:", engine_precompute.enabled())
EOF
```

  → `ОК | фоновый разбор после открытия вкладки: <1–20> с | разбор при вопросе: <меньше 0.3> с | COACH_PRECOMPUTE: True`
  (до обновления — `ПРОВЕРЬ | фоновый разбор после открытия вкладки: 0.0 с | разбор при вопросе: <0.5–10> с | …`: вкладку никто не считал). `SUPABASE_URL=`
  задан только для этой команды (сессия проверки не пишется в базу), `.env` не трогай. `COACH_PRECOMPUTE: False` — в `.env`
  задан `COACH_PRECOMPUTE=0` или `STOCKFISH_POOL=0`/`ENGINE_API_URL`: выпиши в отчёт, не меняй.
- Проверка 71 (без модели и без сервера; какую партию берёт разбор, инструменты разбора убраны, партия плана уходит в фон):

```bash
cd /root/hermes-chess && SUPABASE_URL= .venv/bin/python - <<'EOF'
from types import SimpleNamespace as N
from src import config, daily_plan, engine_precompute
from src.server import REVIEW_SCAN_TOOLS, _board_review_pgn, _drop_tools
P = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *"
tab = _board_review_pgn(N(kind="master_game", pgn=P, game_state=None), "Разбери эту партию") == P
over = _board_review_pgn(N(kind="game", pgn=P, game_state={"status": "finished"}), "Где я ошибся?") == P
on = _board_review_pgn(N(kind="game", pgn=P, game_state={"status": "playing"}), "Где я ошибся?") is None
pos = _board_review_pgn(N(kind="master_game", pgn=P, game_state=None), "Разбери эту позицию") is None
names = ("find_critical_moments", "review_game", "analyze_position")
agent = N(tools=[{"function": {"name": n}} for n in names], valid_tool_names=set(names))
dropped = _drop_tools(agent, REVIEW_SCAN_TOOLS, "google/gemini-3.8-flash")
offered = []
engine_precompute.game_offered = lambda key, pgn: offered.append(key)
daily_plan._sources = lambda uid: {"games": lambda: [{"id": "g1", "pgn": P, "white": "A", "black": "B"}],
                                   "insights": lambda: [], "focus": lambda: []}
daily_plan.load_daily_plan("deploy-check")
flags = (config.COACH_REVIEW_BOARD, config.COACH_REVIEW_NO_RESCAN, config.COACH_PRECOMPUTE_PLAN)
ok = tab and over and on and pos and dropped == ["find_critical_moments", "review_game"] and offered == ["plan/deploy-check"] \
    and flags == (True, True, True)
print("ОК" if ok else "ПРОВЕРЬ", "| вкладка:", tab, "| конец партии:", over, "| идущая партия не разбирается:", on,
      "| вопрос о позиции не разбор:", pos, "| убраны:", dropped, "| план отдал партию в фон:", offered == ["plan/deploy-check"],
      "| COACH_REVIEW_BOARD, COACH_REVIEW_NO_RESCAN, COACH_PRECOMPUTE_PLAN:", flags)
EOF
```

  → `ОК | вкладка: True | конец партии: True | идущая партия не разбирается: True | вопрос о позиции не разбор: True | убраны:
  ['find_critical_moments', 'review_game'] | план отдал партию в фон: True | COACH_REVIEW_BOARD, COACH_REVIEW_NO_RESCAN,
  COACH_PRECOMPUTE_PLAN: (True, True, True)` (до обновления — `ImportError: cannot import name 'REVIEW_SCAN_TOOLS'`). Если
  какой-то флаг `False` — он задан в `.env`: выпиши значение в отчёт, не меняй.
- Проверка 72 (без модели, после шага 8; на работающем сервере партия, открытая во вкладке, разбирается из готового):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import json, os, random, time, urllib.request as u, chess
URL = os.environ.get("HERMES_URL", "http://localhost:8642")
H = {"Content-Type": "application/json", "X-User-Id": "deploy-check"}
def call(path, body=None):
    req = u.Request(URL + path, None if body is None else json.dumps(body).encode(), H, method="GET" if body is None else "POST")
    return json.load(u.urlopen(req, timeout=120))
def game(n=40):
    rng, b, out = random.Random(), chess.Board(), []
    while len(out) < n and not b.is_game_over():
        m = rng.choice(list(b.legal_moves)); out.append(b.san(m)); b.push(m)
    return " ".join((f"{i // 2 + 1}. " if i % 2 == 0 else "") + s for i, s in enumerate(out)) + " *"
A, B = game(), game()
t = time.time(); call("/api/coach/tool/find_critical_moments", {"args": {"pgn": A}}); cold = time.time() - t
sid = call("/api/coach/sessions", {})["id"]
call(f"/api/coach/sessions/{sid}/boards", {"kind": "master_game", "pgn": B})
t = time.time()
while True:
    time.sleep(0.5)
    pc = call("/health")["stockfish"].get("precompute") or {}
    if (not pc.get("pending") and not pc.get("running")) or time.time() - t > 90:
        break
bg = time.time() - t
t = time.time(); r = call("/api/coach/tool/find_critical_moments", {"args": {"pgn": B}}); warm = time.time() - t
moves = json.loads(r["result"]).get("total_moves") if isinstance(r.get("result"), str) else (r.get("result") or {}).get("total_moves")
ok = bool(pc.get("on")) and warm < 0.5 and warm < cold
print("ОК" if ok else "ПРОВЕРЬ", "| разбор новой партии без фона: %.1f с" % cold, "| фон после открытия вкладки: %.1f с" % bg,
      "| разбор той, что открыта во вкладке: %.2f с" % warm, "| ходов:", moves, "| precompute:", pc)
EOF
```

  → `ОК | разбор новой партии без фона: <0.3–10> с | фон после открытия вкладки: <1–30> с | разбор той, что открыта во вкладке:
  <меньше 0.5> с | ходов: 40 | precompute: {'on': True, …, 'pending': 0, 'running': 0}`. Партии случайные (каждый запуск —
  новые), сессия создаётся от пользователя `deploy-check`, как в проверке 3. До обновления — `ПРОВЕРЬ | … | precompute: {}` (в
  `/health` нет `precompute`, вкладку никто не считает). Замер на Mac: без фона 0.4 с, фон 5.1 с, вкладка 0.01 с. `ПРОВЕРЬ` с `'on': False` — фоновый расчёт выключен в `.env` (выпиши, не меняй); `ПРОВЕРЬ` с `pending`
  больше 0 через 90 с — сервер под нагрузкой: пришли вывод и `pm2 logs hermes-chess --lines 80 --nostream | grep -i stockfish`
  человеку.

Новое в версии 06.11 (проверка хода движком не обрывается раньше времени, сторона ученика, факты партии из базы; код —
`hermes/` (`src/`, тесты) и три маленьких правки сайта, которые выкладываются сами пушем в `main`: голосовая страница
(`frontend/src/hooks/useGeminiLive.ts`) и прокси `/api/coach/tool` передают Hermes поле `shown_fen` — позицию, которую сейчас
показывает доска ученика (по ней судятся стрелки голосового тренера), плюс строка-комментарий в
`frontend/src/app/api/coach/voice/check/route.ts`. Порядок выкладки любой: старый Hermes это поле пропускает (в логе одна строка
`request field 'shown_fen' is unknown … was ignored`), новый Hermes без него (старая страница) правило «стрелка хода из другой
позиции» для партии с тренером не применяет. Миграций, новых пакетов и обязательных переменных нет; если сервер на
04.11-2 — шаги 1, 2, 4, 8 и проверки 1, 3, 65–69; если ещё раньше — все шаги, версия 04.11-2 входит сюда целиком):
- **Проверка хода движком больше не обрывается на медленном сервере (замер 04.11, V-eng-02).** Тренер голосом сказал «самое
  сильное — сыграй конём на e4» — ход, отдающий около трёх пешек, — и фраза прозвучала: проверка считает позицию до и после
  хода на глубину 16, но каждый такой расчёт обрезался общим лимитом анализа `STOCKFISH_MAX_MS` (3 с), на сервере расчёт после
  Ne4 не успевал, и проверка молчала. Теперь у каждой проверки свой срок: одна фраза ждёт все свои расчёты вместе не дольше
  `VERIFY_MAX_MS` (6 с; раньше пара «ход + вариант» могла держать фразу до 9–12 с), голосовая проверка — не дольше
  `COACH_VOICE_CHECK_BUDGET_MS` (3,5 с: сайт ждёт её ответа 4 с и после этого ответ выбрасывает). На новом наборе 26 позиций
  (78 неверных и 97 верных фраз, текст, партия и голос; без модели): при сервере, на котором расчёт не успевает
  (`STOCKFISH_MAX_MS=150`), неверных ходов поймано 66 из 78 вместо 0; при обычных 3000 — 66 вместо 63; верных фраз не вырезано
  ни одной (0 из 97 до и после). Голосовая проверка в том наборе отвечала не дольше 3,54 с. **Предел, о котором надо знать:**
  если расчёт хода на сервере дольше ~3,5 с, голосовая проверка всё ещё не успевает сказать «ошибка» — в тексте и в партии
  такого предела нет. Расчёты «наперёд» для проверок и оценки ходов партии теперь ограничены `STOCKFISH_EXACT_MAX_MS` (8 с)
  вместо 3 с: на загруженном сервере комментарий к ходу партии может прийти позже, чем сейчас, — после обновления последи за
  этим (проверка 68 и `turn timings`).
- **Сторона ученика решается сервером один раз — пока только наблюдение.** Вопрос «Они сыграли f5. Брать?» делал ученика той
  стороной, что только что ходила, и проверка вырезала верное «твой конь b5 нападает на c7» как про чужого коня (то же —
  «Белые поставили коня на d5»). Новый модуль решает сторону по партии, по словам ученика («я играю чёрными», «я за белых»,
  «они/соперник сыграли …», «я сыграл …», по-русски, по-английски, по-казахски) и по записи партии на доске. Выключатель
  `COACH_STUDENT_SIDE=off|shadow|on`, по умолчанию `shadow`: решение только пишется в событие хода `student_side` (поля
  `decided`, `source`, `applied`, `on_would_apply`, `legacy`), а проверка ответа, переписка и подсказка модели получают ровно то
  же, что сейчас (на наборах 04.11 — 95 вопросов и 400 фраз — результат в `shadow` совпадает с текущим сервером до фразы).
  С `on` на тех же наборах: верных фраз вырезано 17 вместо 22, неверных поймано 221 из 350 вместо 218, новых
  ошибок нет. Независимая проверка на 170 новых формулировках хода соперника: с `on` сторона верна в 138, не решена в 7, и в 25
  остаётся прежняя ошибка (слова вне списков: «соперник выбрал …», «мне сыграли …») — не хуже, чем сейчас. Ложные точные
  решения, найденные ею (цвет как дополнение «I have White on the ropes», вопрос «белыми или чёрными?», «в прошлой партии»,
  «они» про собственных коней ученика, "I wouldn't have played"), исправлены — теперь в таких фразах сторона не решается.
  Включать `on` — только после того, как человек посмотрит события `student_side` за несколько дней (там, где `applied` и
  `on_would_apply` расходятся). Задавать ничего не нужно.
- **Партия из базы: факты считает сервер, стрелки прошлых ходов не рисуются.** На проде 04.11 тренер назвал окончание
  «ладья + конь против ладьи + слона» ладейно-пешечным, придумал размен «ферзя и ладью за ферзя и слона» и «лишнюю пешку»,
  которая продержалась полхода, а стрелку f3→e5 для 6.Nxe5 нарисовал на финальной позиции партии. Теперь `get_game_pgn` и
  контекст хода дают модели факты партии, посчитанные по ходам (материал и сколько он держался, размены парами, какие фигуры
  остались и как называется окончание, чем кончилась партия) и какую позицию показывает доска. Стрелка хода партии, сделанного
  в другой позиции, не рисуется (в тексте и в голосе; голосовой модели говорится почему). Проверка фраз против этих фактов —
  часть `COACH_LOADED_GAME_CHECK`, который **остаётся `shadow`**: на записанных ответах (230 ответов, 1687 фраз) она нашла
  3 фразы, и все 3 ложные; неверных фраз о сюжете на свежем наборе ловит 13 из 16 (было 2), но верных на том же наборе режет
  5 из 60 (лидерство фигурами, когда пешки его перекрывают; общие слова о концовке рядом с именем игрока) — поэтому только
  наблюдение. Факты не выдумывают, как кончилась партия: «сдался» или «ничья по соглашению» говорятся, только если это видно по
  доске (мат, пат, троекратное повторение, мало материала, правило 50 ходов) или по заголовку `Termination`; иначе — «PGN не
  говорит, сдачей или по времени». Взятая превращённая фигура считается пешкой, «ладья против пешек» — не ладейный эндшпиль.
  **Не включай `COACH_LOADED_GAME_CHECK=on`** — это отдельная доработка.
- **Чат урока (`/api/lesson/chat`)**: его код не менялся. Общая проверка фраз, которой он пользуется, изменилась в двух местах
  («с лишней пешкой» больше не читается как ход пешкой; «…, а потом …» после хода — следующий ход); повтор ходов урока в этой
  версии не делался.
- **Выключатели (задавать ничего не нужно).**
  `STOCKFISH_MAX_MS` (по умолчанию 3000) **поменял смысл**: теперь он ограничивает только расчёты без собственного срока
  (анализ позиции по просьбе модели) и больше не обрезает проверки. Если в `.env` он задан — выпиши значение в отчёт и не меняй.
  `STOCKFISH_EXACT_MAX_MS` (новый, 8000; `0` — без предела) — предел расчёта на заданную глубину без собственного срока
  (расчёты «наперёд» для проверок, оценки ходов партии). `COACH_VOICE_CHECK_BUDGET_MS` (новый, 3500) — сколько голосовая
  проверка считает движком; не больше, чем ждёт сайт (4000) минус запас. `STOCKFISH_HASH_MB` теперь действует и при
  `STOCKFISH_POOL=0`. `COACH_STUDENT_SIDE` (новый, `shadow`). Число потоков Stockfish на процесс остаётся 1 намеренно: с
  несколькими потоками одна и та же проверка давала бы разный вердикт от запуска к запуску.
- Проверка 65 (без модели и без сервера; проверка хода движком при коротком лимите анализа — случай V-eng-02):

```bash
cd /root/hermes-chess && STOCKFISH_MAX_MS=100 .venv/bin/python - <<'EOF'
import time, chess
from src import config, hypothetical
from src.tools import stockfish
b = chess.Board("rnbqkbnr/ppp2p1p/4p3/3p1p2/3P4/2N1PN2/PPP2PPP/R1BQK2R w KQkq - 0 7")
t = time.monotonic(); why = hypothetical.verify_recommendation(b, b.parse_san("Ne4"), "Ne4"); s = time.monotonic() - t
ok = bool(why) and why.startswith("Ne4 is a mistake")
print("ОК" if ok else "ПРОВЕРЬ", "| Ne4 при STOCKFISH_MAX_MS=100:", "ошибка" if ok else why, "| %.1f с" % s,
      "| EXACT_MAX_MS:", getattr(stockfish, "EXACT_MAX_MS", None), "| бюджет голоса:", getattr(config, "COACH_VOICE_CHECK_BUDGET_MS", None))
EOF
```

  → `ОК | Ne4 при STOCKFISH_MAX_MS=100: ошибка | <1–6> с | EXACT_MAX_MS: 8000 | бюджет голоса: 3500` (до обновления —
  `ПРОВЕРЬ | Ne4 при STOCKFISH_MAX_MS=100: None | 0.3 с | EXACT_MAX_MS: None | бюджет голоса: None`). Время больше 6 с или
  `ПРОВЕРЬ` после обновления — пришли вывод человеку. `STOCKFISH_MAX_MS=100` задан только для этой команды, `.env` не трогай.
- Проверка 66 (без модели и без сервера; сторона ученика в режиме наблюдения):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import chess
from src.prompt_builder import question_moves
from src.student_side import applied, check_color, decide, legacy_color, legacy_moves, mode
pgn, q = "1.e4 e5 2.Nf3 Nc6", "Соперник ответил Nc6. Что дальше?"
b = chess.Board()
for san in ("e4", "e5", "Nf3", "Nc6"):
    b.push_san(san)
named = question_moves(q, b.fen())
side, legacy = decide(q, b.fen(), pgn=pgn), legacy_color(named, b.fen())
name = lambda c: {True: "белые", False: "чёрные", None: "нет"}[c]
now = check_color(applied(side, legacy, pinned_moves=legacy_moves(named)))
on = check_color(applied(side, legacy, "on", pinned_moves=legacy_moves(named)))
ok = mode() == "shadow" and side.source == "their_move" and side.color is True and now is False and on is True
print("ОК" if ok else "ПРОВЕРЬ", "| режим:", mode(), "| решение:", side.source, name(side.color),
      "| проверка получает:", name(now), "(как 04.11)" if now == legacy else "(решение)", "| при on получила бы:", name(on))
EOF
```

  → `ОК | режим: shadow | решение: their_move белые | проверка получает: чёрные (как 04.11) | при on получила бы: белые`
  (до обновления — `ModuleNotFoundError: No module named 'src.student_side'`). Если режим не `shadow` — в `.env` задан
  `COACH_STUDENT_SIDE`: выпиши значение в отчёт, не меняй.
- Проверка 67 (без модели и без сервера; факты партии из базы, стрелка прошлого хода, проверка концовки в наблюдении):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import chess
from src import config
from src.answer_check import CheckContext, check_sentence
from src.answer_check_db import note_board_game
from src.board_markup import prune_board_actions
from src.game_story import game_facts
P = ('[White "Sindarov,Javokhir"]\n[Black "Nakamura,Hi"]\n[Result "1/2-1/2"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4 '
     '5. Re1 Nd6 6. Nxe5 Be7 7. Bf1 Nf5 8. Nf3 d5 9. d4 O-O 10. c3 Bd6 11. Bd3 Nce7 12. Nbd2 c6 13. Nf1 g6 14. a4 Ng7 '
     '15. Ng3 Nef5 16. a5 Re8 17. Rxe8+ Qxe8 18. Bg5 Qf8 19. Qd2 f6 20. Bf4 Bxf4 21. Qxf4 Qd6 22. Qd2 Bd7 23. Re1 Nxg3 '
     '24. hxg3 Re8 25. Rxe8+ Nxe8 26. Ne1 Ng7 27. Nc2 Bf5 28. Bxf5 Nxf5 29. Ne3 Nxe3 30. Qxe3 Kf7 31. Qh6 Kg8 32. Qe3 '
     'Kf7 33. Qh6 Kg8 34. Qe3 Kf7 1/2-1/2')
facts = "a queen ending (queens and pawns only)" in game_facts(P)
load = {"type": "load_pgn", "pgn": P}
kept, dropped = prune_board_actions([load, {"type": "draw_arrows", "arrows": [{"from": "f3", "to": "e5", "brush": "green"}]}],
                                    chess.STARTING_FEN)
arrow = kept == [load] and bool(dropped)
board = chess.Board()
for m in "e4 e5 Nf3 Nc6 Bb5 Nf6".split():
    board.push_san(m)
ctx = CheckContext.from_fens([board.fen()], [P], question="Расскажи про эту партию")
ctx.db_tracked = True
note_board_game(ctx, P)
cut = check_sentence("Партия перешла в ладейный эндшпиль и закончилась повторением ходов.", ctx)
logged = any(part == "loaded_game" for part, _s, _i in getattr(ctx, "db_shadow", []))
mode = config.COACH_LOADED_GAME_CHECK
ok = facts and arrow and mode == "shadow" and not cut and logged
print("ОК" if ok else "ПРОВЕРЬ", "| факты партии:", facts, "| стрелка f3e5 на финальной позиции убрана:", arrow,
      "| COACH_LOADED_GAME_CHECK:", mode, "| ложная фраза о концовке: вырезана" if cut else "| ложная фраза о концовке: не вырезана, записана" if logged else "| ложная фраза о концовке: не замечена")
EOF
```

  → `ОК | факты партии: True | стрелка f3e5 на финальной позиции убрана: True | COACH_LOADED_GAME_CHECK: shadow | ложная фраза о
  концовке: не вырезана, записана` (до обновления — `ImportError: cannot import name 'prune_board_actions'`). Если
  `COACH_LOADED_GAME_CHECK` не `shadow` — он задан в `.env`: выпиши значение в отчёт.
- Проверка 68 (без модели, после шага 8; голосовая проверка с движком укладывается в 4 с, которые ждёт сайт):
  `cd /root/hermes-chess && .venv/bin/python -c "import json,time,urllib.request as u; F='rnbqkbnr/ppp2p1p/4p3/3p1p2/3P4/2N1PN2/PPP2PPP/R1BQK2R w KQkq - 0 7'; t=time.time(); r=json.load(u.urlopen(u.Request('http://localhost:8642/api/coach/voice/check',json.dumps({'text':'Так, самое сильное — сыграй конём на e4, и у тебя хорошая игра.','fen':F,'question':'Я за белых. Что тут сильнее всего?','engine':True}).encode(),{'Content-Type':'application/json','X-User-Id':'deploy-check'}))); s=time.time()-t; print('ОК' if s<4 else 'ПРОВЕРЬ', '| голосовая проверка с движком: %.1f с (сайт ждёт 4 с)'%s, '| Ne4 вырезан:', bool(r['issues']))"`
  → `ОК | голосовая проверка с движком: <меньше 4> с (сайт ждёт 4 с) | Ne4 вырезан: True`. Выполни один раз, сразу после
  перезапуска (второй запуск берёт расчёт из памяти и ничего не показывает). `Ne4 вырезан: False` при `ОК` — это известный
  предел медленного сервера (расчёт после Ne4 дольше 3,5 с): не ошибка установки, но впиши в отчёт время и `False`.
  `ПРОВЕРЬ` (4 с и больше) — пришли вывод и `pm2 logs hermes-chess --lines 80 --nostream | grep -i stockfish` человеку.

- Проверка 69 (без модели и без сервера; как партия из базы кончилась — только по доске или заголовку; сторона ученика не
  решается по фразе, где цвет — не его сторона в этой партии):

```bash
cd /root/hermes-chess && .venv/bin/python - <<'EOF'
import chess
from src.game_story import GameStory
from src.student_side import decide
P = '[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'
T = '[White "A"]\n[Black "B"]\n[Result "1-0"]\n[Termination "Time forfeit"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'
plain, timed = GameStory.from_pgn(P).ending(), GameStory.from_pgn(T).ending()
end_ok = "does not say" in plain and "resigned" not in plain and "on time" in timed
b = chess.Board()
for san in ("d4", "Nf6", "c4", "e6", "Nc3", "Bb4"):
    b.push_san(san)
qs = ["I have White on the ropes after Bb4?", "Мне играть белыми или чёрными?", "Я сам за белых не люблю играть",
      "Мои кони отличные, они пошли на c3 и f6."]
wrong = [q for q in qs if decide(q, b.fen(), pgn="1.d4 Nf6 2.c4 e6 3.Nc3 Bb4").source in ("said", "their_move")]
said = decide("Я играю чёрными. Что дальше?", b.fen()).source == "said"
ok = end_ok and not wrong and said
print("ОК" if ok else "ПРОВЕРЬ", "| конец партии без Termination:", "не выдуман" if end_ok else plain,
      "| ложных решений стороны:", len(wrong), "из", len(qs), "| «Я играю чёрными» решено:", said)
EOF
```

  → `ОК | конец партии без Termination: не выдуман | ложных решений стороны: 0 из 4 | «Я играю чёрными» решено: True`
  (до обновления — `ModuleNotFoundError: No module named 'src.game_story'`). `ПРОВЕРЬ` — пришли вывод человеку.

Новое в версии 04.11-2 (проверка ответов тренера — в тексте и в голосе; код — только `hermes/` (`src/`, `content/openings/`,
`scripts/`, тесты), сайт не менялся; миграций, новых пакетов, обязательных переменных и изменений бэкенда нет; если сервер на
04.11 или 03.11 — шаги 1, 2, 4, 8 и проверки 1, 3, 62–69; если сервер ещё на 31.10 или раньше — все шаги, версии 03.11
и 04.11 входят сюда целиком):
- **Голос больше не выдумывает ходы и правила рокировки (жалоба 02.11).** В живом разговоре 02.11 тренер голосом предлагал
  «пойти ферзём на d1» (ферзь уже там), «пешкой на d3» (там стоит чёрный слон) и объяснял, что рокировать нельзя, «потому что
  поле f2 под боем» (на самом деле мешает слон d3, бьющий f1). Теперь голосовая проверка (`/api/coach/voice/check`) понимает
  ходы, сказанные словами («ферзём на дэ один», «пешкой на дэ два на дэ три»), сверяет их с доской, проверяет причину
  рокировки, шах, ход «после сказанного хода», направление материала и не даёт таким фразам прозвучать. Все 20 фраз того
  разговора (письменно и вслух, с движком и без) вырезаются; на сервере сейчас — 0 из 20. В строку движка для голосовой модели
  добавлены точные факты правил: какие поля решают рокировку, куда может пойти пешка и ферзь стороны на ходу.
- **Текстовая проверка ловит больше выдумок и реже режет верное.** На наборах, которые не участвовали в разработке:
  неверных фраз поймано 185 из 337 (на сервере сейчас — 96), верных вырезано 13 из 454 (сейчас — 23). На настоящих ошибках
  прода 29.10 до ученика не доходит 70 из 89 (сейчас — 46). Новое: материал («почти поровну», «после размена вернёшь
  материал»), названные варианты («Вариант: 1.e4 e5 2.Nf3…» проверяет движок), связки, «бьёт/защищает» после сказанного хода,
  размены, единственный ход, поля мата, эндшпиль по таблицам, дебютные идеи из книги.
- **Движок быстрее.** Stockfish больше не запускается заново на каждый вопрос: два процесса держатся постоянно и считают
  позиции на доске, пока ученик думает. На прогоне 175 вопросов (наборы, теория, 4 партии) против текущего сервера: первое
  слово ответа через 1,86 с вместо 2,16 с (медиана), весь ответ — 2,44 с вместо 2,99 с; запусков Stockfish — 3 вместо 288;
  ошибок и пустых ответов — 0 в обеих версиях. В ответе `/health` появился блок `stockfish.pool`.
- **Переписывание неверной фразы — как сейчас.** В ветке есть «доказательство переписки»: переписанная фраза показывается,
  только если проверка доказала каждое её утверждение. На живом прогоне оно выбросило 36 переписок из 40, среди них верные,
  поэтому выходит в режиме наблюдения: переписка показывается как сейчас, а то, что доказательство выбросило бы, пишется в
  событие хода `answer_check` (поле `unproven_shadow`). Выключатель `COACH_REWRITE_PROOF=off|shadow|on`, по умолчанию
  `shadow`, задавать не нужно.
- **Выключатели (задавать ничего не нужно).** Каждая новая проверка имеет имя и откатывается без выкладки:
  `COACH_DETECTORS_OFF=имя1,имя2` — выключить, `COACH_DETECTORS_SHADOW=имя1,имя2` — только писать в лог событие
  `detector_shadow`. По умолчанию включено 38 проверок, 6 только пишут в лог (`open_character`, `open_defining`, `pin_noun`,
  `bare_pawn_line`, `loaded_line`, `king_direction`), 1 выключена (`trade_swing_named`). Движок: `STOCKFISH_POOL=0` — вернуть
  запуск на каждый вопрос, `STOCKFISH_POOL_SIZE` (по умолчанию 2), `COACH_PRECOMPUTE=0` — не считать заранее. Факты для модели:
  `COACH_TURN_FACTS=0`, `COACH_EXPLICIT_RULES=0`. Проверки базы партий (`COACH_DB_CLAIM_CHECK`, `COACH_LOADED_GAME_CHECK`) — как
  в 04.11, в режиме наблюдения.
- **Чат урока (`/api/lesson/chat`) не затронут** — новые проверки в нём не работают (повтор 111 ходов урока совпадает с текущим
  сервером).
- Проверка 63 (без модели, после шага 8; голосовая проверка на фразах 02.11, сказанных вслух):
  `cd /root/hermes-chess && .venv/bin/python -c "import json,urllib.request as u; F='r2qk1nr/ppp3pp/3p4/2b1p3/1nP5/3b1NP1/PP1P1PBP/R1BQK2R w KQkq - 0 9'; S=['Может, попробуешь пойти ферзём на дэ один?','Может попробуешь пойти пешкой на дэ два на дэ три?','Я не могу сделать рокировку, потому что поле эф два под боем слона.','Давай лучше пешкой на дэ три пойдём, чтобы прогнать этого слона.']; T=['Короткая рокировка сейчас невозможна: слон d3 бьёт поле f1.','Может, попробуешь пойти ферзём на цэ два?']; c=lambda t,p='': json.load(u.urlopen(u.Request('http://localhost:8642/api/coach/voice/check',json.dumps({'text':t,'fen':F,'question':'что мне делать?','previous':p,'engine':False}).encode(),{'Content-Type':'application/json','X-User-Id':'deploy-check'})))['issues']; a=sum(bool(c(t,' '.join(S[:i]))) for i,t in enumerate(S)); b=sum(not c(t) for t in T); print('ОК' if a==4 and b==2 else 'ПРОВЕРЬ', '| ложных фраз 02.11 вырезано:', a, 'из 4 | верных пропущено:', b, 'из 2')"`
  → `ОК | ложных фраз 02.11 вырезано: 4 из 4 | верных пропущено: 2 из 2` (до обновления вырезано меньше 4 → `ПРОВЕРЬ`). Если
  `ПРОВЕРЬ` после обновления — пришли вывод человеку.
- Проверка 64 (без модели и без сервера; текстовая проверка и новый движок):
  `cd /root/hermes-chess && .venv/bin/python -c 'from src import config; from src.answer_check import CheckContext, check_sentence as c; x=CheckContext.from_fens(["r2qk1nr/ppp3pp/3p4/2b1p3/1nP5/3b1NP1/PP1P1PBP/R1BQK2R w KQkq - 0 9"]); a=c("Давай лучше пешкой на d3 пойдём, чтобы прогнать этого слона.", x); b=c("Я не могу сделать рокировку, потому что поле f2 под боем слона.", x); t=c("Короткая рокировка сейчас невозможна: слон d3 бьёт поле f1.", x); print("ОК" if a and b and not t else "ПРОВЕРЬ", "| ход d3:", bool(a), "| причина рокировки:", bool(b), "| верная фраза чистая:", not t, "| пул Stockfish:", config.STOCKFISH_POOL, "| доказательство переписки:", config.COACH_REWRITE_PROOF)'`
  → `ОК | ход d3: True | причина рокировки: True | верная фраза чистая: True | пул Stockfish: True | доказательство переписки: shadow`
  (до обновления — `AttributeError: … STOCKFISH_POOL`). Затем `curl -s localhost:8642/health | python3 -c "import sys,json; p=json.load(sys.stdin)['stockfish']['pool']; print(p, 'ОК' if p.get('on') and p.get('alive', 0) >= 1 else 'ПРОВЕРЬ')"`
  → `{'on': True, 'size': 2, …, 'alive': 2, …} ОК`. Если `alive: 0` или `down` не `None` — пришли вывод и
  `pm2 logs hermes-chess --lines 80 --nostream | grep -i stockfish` человеку; временно можно задать `STOCKFISH_POOL=0` в `.env`
  и перезапустить (шаг 8) — тренер вернётся к запуску Stockfish на каждый вопрос.

Новое в версии 04.11 (тренер в чате находит любую партию из базы TWIC и ставит её на доску; код —
`hermes/src/tool_selector.py`, `hermes/src/tools/twic_search.py`, `hermes/src/tools/puzzles.py`, `hermes/src/server.py`,
`hermes/src/sessions.py`, `hermes/src/boards.py`, `hermes/src/prompt_builder.py`, `hermes/src/answer_check.py`,
`hermes/src/claim_scene.py`, `hermes/src/config.py`, новые `hermes/src/player_names.py`, `hermes/src/game_list_ref.py` и
`hermes/src/answer_check_db.py`, тесты `hermes/tests/unit/test_games_db_*.py` и `hermes/tests/unit/_stem_forms_2026_11_03.py`;
сайт не менялся; миграций, новых пакетов и изменений бэкенда нет; две новые переменные — выключатели проверок базы, задавать
их не нужно (см. ниже); база TWIC только читается; если сервер на 03.11 — шаги 1, 2, 4, 8 и проверки 1, 3, 61, 62; если
сервер ещё на 31.10 или раньше — все шаги, версия 03.11 входит сюда целиком):
- **Партия из базы по любой просьбе.** «Найди в базе партию Синдаров — Накамура и загрузи её на доску», «покажи последнюю
  партию Карлсена», «партию Хюбнера 1970 года», «как Карлсен обыграл Каруану в 2018», "game Carlsen vs Nepo" — тренер ищет
  в базе (`search_master_games`), а не в интернете, и ставит найденную партию на доску со всеми ходами (`get_game_pgn`,
  `show=true`): ученик листает её кнопками под доской. Имена — по-русски и латиницей, в любом падеже, с соперником, турниром
  и годом («Синдаров — Накамура, Майами 2026», «Жавохир», «Хюбнер», «Мартинес»). Раньше на такую просьбу тренер семь раз
  искал в интернете и отвечал, что партии нет.
- **Разговор о найденных партиях продолжается.** «Загрузи вторую», «а предыдущую?», «а против Гукеша?», «покажи её» после
  поиска — тренер берёт партии из того же поиска. Пока партия из базы стоит на доске, «эту партию», «следующую», «ещё одну»
  тоже работают; обычные вопросы (про ход, вилку, дебют, задачу, урок) инструменты базы больше не тянут.
- **Поиск — по индексу имён, как страница базы на сайте:** префикс фамилии по `white_name_normalized` /
  `black_name_normalized`. На копии базы в 4,35 млн партий 40 запросов — от 0,01 до 0,07 с (раньше 14 из 40 упирались в
  бюджет 3 с). Без этих индексов поиск работает как раньше, просто медленнее. Одно отличие от прежнего поиска: имя само по
  себе ищется с начала фамилии, как на сайте, — «Javokhir» без фамилии не найдёт Синдарова, «Синдаров», «Жавохир Синдаров»
  и «Sindarov» найдут.
- **«Загрузи третью из списка», «а следующую?».** Тренер берёт партию из того списка, который он сам показал в прошлом
  ответе (в том порядке, как он её назвал), и загружает её по id из поиска — раньше на «третью» могла встать пятая.
  «Задачку на вилку конём» — задача с вилкой именно конём, а не ферзём. Работает сразу.
- **Существующая проверка ответа рядом с партией из базы** стала реже вырезать верное: середина варианта не сверяется с
  N-м ходом партии, ход другой партии — тоже; прошедшее время — это любой момент партии; «король прошёл с g1 на g5» — путь,
  а не один ход; «Соблазнительно сыграть Nxf7 — так все и попадаются» — не совет. Работает сразу.
- **Две новые проверки про базу пока только пишут в лог, ничего не вырезают.** Последняя проверка 04.11 (311 верных и
  115 неверных фраз, сверка с версией 03.11) показала: обе ловят выдумки (вместе 89 неверных фраз из 115), но ещё режут
  верные — поэтому они выходят в режиме наблюдения:
  - «поиск по базе ничего не вернул», «у меня нет доступа к базе партий», «в базе только результаты, а не ходы», когда
    поиск в этом ответе не запускался или нашёл партию (ловит 35 неверных, режет 1 верную: «Комментариев к этой партии в
    базе нет, но все ходы есть») — выключатель `COACH_DB_CLAIM_CHECK`;
  - ход загруженной партии пересказан неверно («33.d8=Q+» вместо 33.d8=R+, «на 4-м ходу белые взяли пешку на e4» вместо
    чёрного коня) (ловит 54 неверных, режет 15 верных — например, «На 25-м ходу Фишер сыграл b3, укрепив слона c4» и
    фразы про партию ученика рядом с партией из базы) — выключатель `COACH_LOADED_GAME_CHECK`.

  Оба выключателя: `off | shadow | on`, по умолчанию `shadow` — проверка работает, фраза показывается как есть, а то, что
  проверка вырезала бы, пишется одним событием хода `db_check` (в нём фраза, замечание, какая проверка и режимы). Задавать
  ничего не нужно. `on` — фраза вырезается и дописывается по тому, что инструменты вернули на самом деле / по списку ходов;
  включать только по решению команды после просмотра событий:
  `jq -c 'select(.event_type=="db_check")' /root/hermes-chess/metrics/coach-events-*.jsonl` (в Supabase — `coach_events`, где
  `event_type = 'db_check'`). `off` — проверка не запускается.
- **Стрелки и подсветка на доске** — как в версии 03.11 (появляются, как только модель их написала).
- **Ответ не пропадает.** Если неверная фраза стояла перед вызовом инструмента (стрелки, поиск), а после инструмента модель
  ничего не написала, ученик получает исправленный остаток (раньше мог прийти пустой ответ); если модель дописала текст после
  инструмента, показывается он.
- **Чат урока (`/api/lesson/chat`) не затронут.**
- Проверка 62 (без модели, нужна база TWIC на сервере; выполни после шага 8):
  `cd /root/hermes-chess && .venv/bin/python -c "from src import config; import json, sqlite3, time; from src.tools import twic_search as t; c=sqlite3.connect(t.TWIC_DB_PATH); ix=t.name_index_layout(c)['indexed'] and bool(t._indexed_branches('Синдаров', 'Накамура', True)); c.close(); s=time.monotonic(); g=json.loads(t._handle_search_master_games({'player': 'Синдаров', 'opponent': 'Накамура', 'year_min': 2026, 'year_max': 2026})); dt=time.monotonic()-s; err=g.get('error') if isinstance(g, dict) else None; g=g if isinstance(g, list) else g.get('games', []); f=any(x.get('id')==3622931 for x in g); r=json.loads(t._handle_get_game_pgn({'game_id': 3622931, 'show': True})); a=(r.get('board_actions') or [{}])[0]; n=len(r.get('moves') or []); print('ОК' if f and ix and dt<2 and a.get('type')=='load_pgn' and a.get('game_id')==3622931 and n>0 else 'ПРОВЕРЬ', '| найдена 3622931:', f, '| поиск:', round(dt, 2), 'с', '| индекс имён:', ix, '| доска:', a.get('type'), a.get('game_id'), '| полуходов:', n, ('| ошибка поиска: '+err) if err else '', ('| ошибка партии: '+str(r.get('error'))) if r.get('error') else '')"`
  → `ОК | найдена 3622931: True | поиск: 0.05 с | индекс имён: True | доска: load_pgn 3622931 | полуходов: <число больше 0>`
  (время — доли секунды; до обновления — `AttributeError: … name_index_layout`). Если `ПРОВЕРЬ`:
  - `найдена 3622931: False` и нет ошибки поиска — в базе нет этой партии (база старее 02.11): возьми в команде вместо
    3622931 id любой партии, которую возвращает поиск, и повтори; если поиск пустой — пришли вывод человеку.
  - `индекс имён: False` — в базе нет индексов на `white_name_normalized` / `black_name_normalized`, поиск читает все
    4,35 млн строк. Сами индексы **не создавай** (база общая с сайтом): выполни
    `cd /root/hermes-chess && .venv/bin/python -c "from src import config; from src.tools.twic_search import search_check; print(search_check())"`
    и пришли оба вывода человеку целиком. Тренер работает и без индексов, но долгий поиск упирается в 3 с.
  - `поиск:` больше 2 с при `индекс имён: True` — повтори команду один раз (первый запуск читает индекс с диска); если снова
    больше 2 с, пришли человеку оба вывода и вывод команды диагностики выше. `ошибка поиска: …timed out…` — то же самое.
  - `доска: None None` или `полуходов: 0` — не читаются ходы партии: смотри проверку 61 (файл
    `twic_master_database.pgn`) и пришли вывод человеку.

Новое в версии 03.11 (код — только `hermes/src/tools/twic_search.py` и тест `hermes/tests/unit/test_twic_pgn_read_2026_11_02.py`;
сайт обновился сам; миграций, переменных, новых пакетов и изменений бэкенда нет; если сервер уже на 31.10 — достаточно шагов
1, 2, 4, 8 и проверок 1, 3, 61; если сервер ещё на 29.10 или 30.10 — все шаги, версии 30.10 и 31.10 входят сюда целиком):
- **Партия из базы встаёт на доску с ходами.** Тренер находил партию в базе (например, Синдаров — Накамура, id 3622931), но
  говорил «сами ходы база мне не отдаёт»: инструмент `get_game_pgn` читал файл `twic_master_database.pgn` как строгий UTF-8, а в
  TWIC есть имена в Latin-1 — одно такое слово рядом с партией ломало чтение. Теперь файл читается байтами и раскодируется с
  заменой, как это делает страница базы на сайте (`/api/openings/games/<id>/pgn`). Если ходы всё же не прочитать — инструмент
  честно возвращает ошибку, и тренер не выдумывает партию.
- Проверка 61 (без модели, нужна база TWIC на сервере):
  `cd /root/hermes-chess && .venv/bin/python -c "from src import config; from src.tools.twic_search import get_game_pgn; r=get_game_pgn(3622931); p=r.get('pgn',''); print('ОК' if '1.' in p and len(p)>100 else 'ПРОВЕРЬ: '+str(r)[:300])"`
  → `ОК` (до обновления — пустые ходы или ошибка чтения). Если `Game ID 3622931 not found` — база на сервере старее
  02.11; тогда возьми любой id из `search_master_games` и повтори.

Новое в версии 31.10 (те же ответы прода 29.10 — 173 ответа наборов, теории и четырёх партий — прогнаны через настоящий
путь сервера: из 89 настоящих ошибок тренера до ученика не доходит 47, в версии 30.10 — 22, на сервере сейчас (29.10) — 5;
верных фраз не вырезано ни одной; код — новые `hermes/src/claim_types.py`, `hermes/src/claim_grammar.py`,
`hermes/src/claim_scene.py`, `hermes/src/claim_judge.py`, `hermes/src/claim_rules.py`, `hermes/src/answer_check_relations.py`,
`hermes/scripts/eval_relations.py`, а также `hermes/src/answer_check.py`, `hermes/src/answer_check_rules.py`,
`hermes/src/config.py`, `hermes/src/server.py`; сайт не менялся; миграций, обязательных переменных, новых пакетов и изменений
бэкенда нет; если сервер ещё на 29.10 — те же шаги, версия 30.10 входит сюда целиком; если сервер уже на 30.10 — достаточно
шагов 1, 2, 4, 8 и проверок 1, 3, 59, 60):
- **Проверка отношений на доске.** Каждое предложение ответа разбирается на утверждения «кто — что делает — с чем — в какой
  позиции» (бьёт, нападает, защищает, связывает, держит поле, смотрит на, единственный ход, некуда отступить, может взять)
  и сверяется с доской python-chess: на текущей позиции, после названного хода или варианта, в решении задачи. Неверное
  утверждение не показывается, модель дописывает остаток с подсказкой, что именно не так. Примеры с прода: «конь на f6 ничем
  не прикрыт» (его держат пешки e7 и g7), «ферзь бьёт e4 с шахом и создаёт вилку на h2 и f1» (после Qxe4+ под ударом e1 и c2),
  «закрыться может только ферзь: Qc1» (есть ещё Qd1 и Qe1), «слон c1 заперт пешками d3 и h3» (ходит на d2, e3, f4, g5).
- Что не ясно однозначно (местоимение с двумя прочтениями, «висит», «защищён трижды», «единственный ход» в смысле «лучший»),
  не проверяется — фраза остаётся.
- Разбор детерминированный, без модели: меньше 1 мс на фразу (p99), весь ответ проверяется за 27 мс вместо 22 (p95).
- Голосовая проверка (`/api/coach/voice/check`) проверяет то же самое и связывает «он/его» с предыдущими фразами ответа.
- **Чат урока (`/api/lesson/chat`) не затронут** — проверка отношений в нём не работает.
- Выключатель `COACH_RELATION_CHECK=off|shadow|on` (по умолчанию `on`; `shadow` — только писать в логи событие
  `relation_check`, ничего не вырезать; `off` — поведение версии 30.10). В событии `turn_end` появились счётчики relation_*.
- Проверка 60 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.answer_check import CheckContext, check_sentence; from src.answer_check_relations import relation_issues; from src import config; f='rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 1 2'; q='Что мне тут играть?'; a=check_sentence('Конь на f6 ничем не прикрыт, так что за пешку d4 бояться нечего.', CheckContext.from_fens([f], question=q)); b=check_sentence('Конь на f6 защищён пешкой g7.', CheckContext.from_fens([f], question=q)); print('ОК' if any('on the board now' in i and 'defended by' in i for i in a) and not b and config.COACH_RELATION_CHECK=='on' else 'ПРОВЕРЬ')"`
  → `ОК` (до обновления — ImportError).

Новое в версии 30.10 (живая перепроверка прода 29.10: все ответы наборов 30 и 71 вопроса, 30 вопросов по теории и четырёх
партий прогнаны через настоящий путь сервера с движком; из 89 настоящих ошибок тренера до ученика не доходит 22, раньше — 5;
код `hermes/src/answer_check.py`, `hermes/src/answer_check_rules.py`, новые `hermes/src/answer_check_scene.py`,
`hermes/src/answer_check_facts.py`, `hermes/src/answer_check_openings.py`, `hermes/src/endgame_claims.py`,
`hermes/src/line_verdict.py`, а также `hermes/src/hypothetical.py`, `hermes/src/server.py`, `hermes/src/board_lock.py`,
`hermes/src/board_rules.py`, `hermes/src/config.py`, `hermes/src/motifs.py`, `hermes/src/openings_book.py`,
`hermes/src/position_facts.py`, `hermes/src/prompt_builder.py`, `hermes/src/tool_bridge.py`, `hermes/src/tools/game_play.py`,
`hermes/src/tools/knowledge_topics.py`, `hermes/src/tools/stockfish.py`, `hermes/src/voice_engine_note.py`; сайт выкатывается с
main сам и уже новый; миграций, обязательных переменных, новых пакетов и изменений бэкенда нет; книга ECO читается из
`/root/chess-app/backend/data/openings`, как и раньше; если сервер уже на 29.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 59):
- **Вариант с итогом проверяется движком.** «Берёшь …: Qxd5+, и ты забираешь ферзя», «там опасная для чёрных игра» —
  позиция в конце написанного варианта оценивается движком в том же бюджете, что и совет хода; неверный итог не
  показывается. Ход или вариант, после которого сторона остаётся с решающим перевесом (≥ 5 пешек или мат), ошибкой не
  считается. Выключатель `COACH_LINE_VERDICT=0` (по умолчанию включено).
- **Ходы после варианта сверяются с позицией, куда он пришёл:** «Kd6 — и белый король заходит на d5» (рядом с королём),
  «после b3 Ba6 грозит bxc4» (на c4 пусто), «пешка на a7, ты на d6» (пешка на a6).
- **Итог эндшпиля по таблицам** (≤ 7 фигур) — и на доске, и в конце написанного варианта: «Нет, не догонит. Твоя пешка
  проходит», когда по таблице ничья, не показывается. Не больше `COACH_TABLEBASE_LINE_CHECKS=3` запросов на ответ.
- **Дебют по книге ECO:** код ECO, вариант, до которого позиция ещё не дошла («открытый вариант» после 2.Nf3), вариант с
  чужим именем («атака в стиле Алёхина» в варианте Алапина). Индекс позиций книги строится при запуске.
- **Невозможный совет и выдуманный сыгранный ход:** «уведи ферзя на c7 или b6», когда оба поля закрыты; «белые пошли 6.Сс4»,
  когда ход ещё не сделан; полнота «больше ничего не висит»; позиции прошлых партий сессии не делают совет «возможным».
- **«Обязаны ответить X»** проверяется движком: если другой ответ не хуже, фраза не показывается. Перебор ограничен 2 с на
  фразу; не успел — фраза остаётся.
- **Мелочи:** материал после названного взятия («материал равный», когда пешка лишняя), «Покажу на доске» без показа,
  рокировка после b3 и отступления слона (b5 бьёт конь), «не атакована», «епископ/королева/opposition», ответ «Это выигрыш?»
  по доске; пример по теме с той фигурой, что просил ученик (вилка конём — не ладьёй); длинные пробелы больше не вешают проверку.
- **Голосовая проверка (`/api/coach/voice/check`)** читает предыдущие фразы ответа (`previous`) так же, как текстовый тренер,
  и принимает `engine` (false — только проверка по доске) — сайт проверяет до 8 фраз ответа, движок спрашивает для двух.
  Старый сайт с новым Hermes и новый сайт со старым Hermes работают: порядок выкладки любой.
- Из ветки 29.10 вечером: старт партии голосом «нет, давай заново, я чёрными» больше не отказывает; ложные тревоги на
  «моя пешка на f6 забирает слона» и на название дебюта при общем вопросе убраны.
- Проверка 59 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "import chess; from src.answer_check import CheckContext, check_sentence; from src.hypothetical import FORCED_TOTAL_MAX_MS; z=CheckContext.from_fens(['8/8/4k3/8/4K3/4P3/8/8 b - - 0 1'], question='Что такое цугцванг?'); a=any('cannot go to d5' in i for i in check_sentence('Чёрный король обязан отойти в сторону: Kd6 — и белый король заходит через d5.', z)); b=chess.Board(); [b.push_san(m) for m in ['e4','c5','Nf3']]; o=CheckContext.from_fens([b.fen()], question='Какие ходы тут главные?'); c=any('has not reached' in i for i in check_sentence('Открытый вариант сицилианской защиты, и у белых тут три главных пути.', o)); print('ОК' if a and c and FORCED_TOTAL_MAX_MS==2000 else 'ПРОВЕРЬ')"`
  → `ОК` (до обновления — ImportError).

Новое в версии 29.10 (живая перепроверка тренера 28.10 вечером: голосовые и текстовые партии на проде и на стенде,
наборы 30 и 71 вопроса и 30 вопросов по теории дебютов, каждая фраза сверена с доской; код `hermes/src/tools/game_play.py`,
`hermes/src/game_mode.py`, `hermes/src/server.py`, `hermes/src/answer_check.py`, `hermes/src/hypothetical.py`,
`hermes/src/opening_knowledge.py`, `hermes/src/openings_book.py`, `hermes/src/tools/opening_lookup.py`,
`hermes/src/game_intent.py`, `hermes/src/board_truth.py`, `hermes/src/sessions.py`, `hermes/src/tools/__init__.py`; сайт
выкатывается с main сам; миграций, переменных и изменений бэкенда нет; если сервер уже на 28.10-2 — достаточно шагов 1, 2, 4, 8
и проверок 1, 3, 58):
- **Партия голосом начинается один раз.** На «Давай сыграем» модель звала start_game, а сайт по тем же словам — перезапуск:
  получалось две партии, первая записывалась ученику как сданная, а в партии чёрными тренер называл первый ход движка из
  первой партии («мой первый ход — е4», а на доске 1.Nf3). Теперь каждый старт помнит слова ученика, и второй вызов для тех
  же слов — та же партия; цвет и силу из слов ученика берёт и вызов модели.
- **Ходы с номером и словами.** Текстовый тренер получает ход ученика и ответ движка как «3.e4 (pawn from e2 to e4)»,
  взятие — «takes the knight on c6» (раньше голый «e4»: тренер писал «4.e4» вместо 3.e4 и «пешка берёт пешку», когда брала
  коня); первый ход движка при старте — так же. На старте партии тренер не подсказывает первый ход.
- **Проверка сказанного о своих ходах:** «мой первый/последний ход — X», «начну с X», «движок открыл ходом X», ход с номером
  («2...Nc6») и сам номер хода; «твой ход d4» про ход движка.
- **Выдумки о нападениях:** «конь вышел на c3 и напал на e5» (прошедшее время), нападение на свою фигуру («слон напал на
  твою пешку c6», а там белая пешка), обратный порядок («её тоже бьёт эта же пешка f3», «e5 держат пешка d7 и конь g8»);
  ход партии, записанный в ответе, больше не делает фразу «гипотетической» и не выводит её из-под проверки; рассказ о ходе
  («3...Кf6 — конь вышел и прикрыл f7», «слон с f8 поднялся на e7 и прикрыл f7»), «перекрытия» («d6 перекрыла дорогу слону
  c8») и «атакуют её ходом е6» сверяются с доской.
- **Ловушки и «можно ли сыграть X?»:** линия движка после хода — до 10 полуходов с номерами и итогом по материалу
  («в конце линии белые отдали коня за пешку»); незаконченная линия (шах, недобитый размен, жертва с атакой) — «суди по оценке».
- **Дебют по ходам:** «как называется дебют, где белые играют е4, а чёрные е6» — определяется по ходам из книги ECO (раньше
  `lookup_opening` отвечал `found: false`). Название дебюта на доске в ответе сверяется с книгой («вариант Атака Панова» на
  варианте продвижения — неверно); добавлены русские названия вариантов (Панов, Винавер, Шевенинген, Тайманов, Рихтер-Раузер,
  закрытая сицилианская, вариант продвижения Каро-Канн и французской).
- **Выдуманная позиция на доске:** собственный `set_fen` модели с почти полной расстановкой (20+ фигур) ставится, только если
  такая позиция пришла из проверенного источника разговора (линия дебюта, урок, задача, партия, FEN от ученика); иначе
  модели — показать линию ходами. Редкие расстановки (эндшпиль) — как раньше.
- **«Давай ещё раз, я белыми» после сданной партии** начинает новую партию (цвет ломал команду), а ход без партии получает
  «партия не идёт, ничего не сыграно» (раньше тренер выдумывал ответы движка) — и тогда, когда сайт после партии открыл
  новую доску тренера (15 минут после конца партии).
- На сайте (main, уже выкачен): голос озвучивает первый ход рукой после старта партии голосом.
- Проверка 58 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.opening_knowledge import line_named; from src.game_intent import game_command; from src.board_truth import INVENTED_MIN_PIECES; from src.game_mode import told_ply; print('ОК' if line_named('Как называется дебют е4 е6?')==['e4','e6'] and game_command('Давай ещё раз, я белыми')=='restart' and INVENTED_MIN_PIECES==20 and told_ply({'moves':['e4','c5']},2)=='1...c5 (pawn from c7 to c5)' else 'ПРОВЕРЬ')"`
  → `ОК` (до обновления — ImportError).

Новое в версии 28.10-2 (сверка всех звеньев «страница → прокси сайта → Hermes» 28.10 после ошибки с потерянной
сессией; код `hermes/src/server.py`, `hermes/src/sessions.py`, `hermes/src/session_persistence.py`,
`hermes/src/tool_bridge.py`, новый `hermes/scripts/hermes_contract.py`; сайт выкатывается с main сам; миграций, переменных
и изменений бэкенда нет; если сервер уже на 28.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 57):
- **Сессия после перезапуска.** Если при чтении сессии из Supabase после рестарта упал любой запрос, Hermes раньше молча
  держал в памяти сессию без досок, и вся партия «исчезала» до следующего рестарта (тренер снова получал лучший ход в
  партии). Теперь такая сессия не кэшируется, в логе WARNING с id сессии, запрос получает 503, следующий читает заново;
  новая учебная доска поверх недочитанной сессии не записывается.
- **Голосовые намерения без доски:** `/api/coach/voice/intent` больше не отвечает 500, если у сессии нет активной доски.
- **Разбор по клику на /position, /game, /puzzle:** длинные данные позиции (статистика мастеров, линии движка) идут в
  поле `context_note` (до 12000 символов) — раньше такой запрос отклонялся «Query too long»; в тексте разбора больше нет
  сырых меток `[[arrows: …]]`, стрелки идут отдельным кадром.
- **Язык:** задачи и темы (`get_puzzle`, `get_topic`) в тексте и голосе получают язык ученика (раньше всегда русский).
- **Время сообщений:** после перезапуска сообщения сессии сохраняют своё время (раньше — время загрузки, и порядок
  сессий в списке ломался); время устройства принимается, только если оно не дальше 10 минут от серверного.
- **Сессия, которую не удалось прочитать, не превращается в «сессии нет»** и в инструментах тренера: они получают ошибку, а не
  молча работают без партии. **Поля, которых Hermes не знает** (сайт новее сервера или наоборот), больше не пропадают молча:
  в логе одна строка WARNING на поле и эндпоинт — так видно, что сайт и Hermes разъехались.
- **Рокировка словами** («я рокируюсь», «мой ход — рокировка», "I castle") сверяется с последним ходом движка; план
  («после Nf3 я рокируюсь») заявлением не считается.
- **Ответ движка словами** (живой прогон голоса на проде 28.10: движок сыграл c6 пешкой, тренер сказал «мой конь на c6»):
  результат хода и строка [Game] несут фигуру и поля («c6 (pawn from c7 to c6)»), поле `engine_reply_words`.
- **Ход, который модель уже сыграла сама,** при разборе тех же слов сайтом читается как этот ход, а не «ход не распознан»
  (на проде модель сыграла «конь f3», и сайт тут же сказал ей «ничего не сыграно»).
- Проверка 57 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.sessions import CLIENT_TS_SKEW_S, _stored_time; from src.session_persistence import SessionLoadError; print('ОК' if CLIENT_TS_SKEW_S==600 and _stored_time('2026-10-28T08:00:00Z') else 'ПРОВЕРЬ')"`
  → `ОК` (строка «Supabase not configured» перед ним на сервере не появится).

Новое в версии 28.10 (Александр 27.10, голосовая партия с телефона: тренер сказал «Мой ответ — конь на f6», а движок
сыграл a6; «я забираю его слоном», а движок взял пешкой fxe6; в чат попал зачитанный вслух текст служебной заметки. Причина:
голосовая модель получала для позиций партии анализ Stockfish с лучшим ходом и объявляла его своим, а движок играет на силе
партии; код `hermes/src/server.py`, `hermes/src/game_mode.py`, `hermes/src/tools/stockfish.py`,
`hermes/src/tools/compare_variations.py`, `hermes/src/answer_check.py`, `hermes/src/prompt_builder.py`; сайт выкатывается с
main сам; миграций, переменных и изменений бэкенда нет; если сервер уже на 27.10-2 — достаточно шагов 1, 2, 4, 8 и проверок
1, 3, 56):
- **Позиции партии без лучшего хода.** Заметка движка для голосовой модели (`/api/coach/voice/engine-note`) для прошлых
  позиций партии, её вариантов и позиции после хода ученика, пока ответ движка в пути, больше не отдаёт анализ с лучшим
  ходом (`game_mode.belongs_to_game`); для живой позиции — как и раньше, факты партии без лучшего хода. Если на доске
  другая доска (партия мастера, задача), её анализ полный, как раньше (`game_mode.shown_game`).
- **Инструменты анализа в партии.** `analyze_position` и `compare_variations` для живой позиции партии оставляют только
  первые ходы (кандидаты ученика), для позиции после хода ученика — ни одного хода, с пометкой `game_note`: ход тренера —
  только тот, что сыграла партия.
- **Проверка сказанного.** «Мой ответ — X» сверяется с ПОСЛЕДНИМ ходом движка, «забираю его слоном» — со взятием этой
  фигурой; фигура, названная словом («беру ферзём на c6»), сверяется с фигурой хода.
- **Голосовые правила.** Строки в квадратных скобках — заметки, вслух не зачитываются; после хода ученика тренер не называет
  свой ответ, пока не придёт строка [Game]; в партии не зовёт `analyze_position` для её позиции; в «а если…» в партии ответ
  соперника — только вариант, не ход движка.
- На сайте (main, уже выкачен): прокси передаёт Hermes сессию (раньше терял её — главная причина), голос тренера после хода
  ученика ждёт настоящего ответа движка, сказанное до него не звучит.
- Проверка 56 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.answer_check import CheckContext as C, _coach_move_issues as f; c=C.from_fens(); c.game_engine_moves=['e5','d6','a6']; a=bool(f('Мой ответ — конь на f6.',c)); c.game_engine_moves=['d5','Nf6','fxe6']; b=bool(f('Хорошо, я забираю его слоном.',c)); from src.game_mode import belongs_to_game as g; import chess; d=g({'moves':['e4','e5']}, chess.STARTING_FEN); print(a,b,d,'ОК' if (a,b,d)==(True,True,True) else 'ПРОВЕРЬ')"`
  → `True True True ОК`.

Новое в версии 27.10-2 (прод 27.10, после установки 27.10: продолжили партию с варианта, движок сыграл тот же ход, что
начинал оставленную линию, и в нотации стояло «1… e5» рядом с «( 1… e5 2. Nf3 … )»; код `hermes/src/game_mode.py`;
миграций, переменных и изменений бэкенда нет; если сервер уже на 27.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 55):
- **Ход, совпавший с началом снятой линии, не задваивается.** Если сыгранный ход (ученика или движка) равен первому ходу
  побочной линии из этой же точки, линия не висит отдельно, а продолжается со следующего хода (`_absorb_variations`).
- Проверка 55 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.game_mode import _absorb_variations as a; s={'moves':['e4','e5'],'variations':[{'at_ply':1,'moves':['e5','Nf3','Nc6']}]}; a(s); v=s['variations']; print(v, 'ОК' if [(x['at_ply'],x['moves']) for x in v]==[(2,['Nf3','Nc6'])] else 'ПРОВЕРЬ')"`
  → `[{'at_ply': 2, 'moves': ['Nf3', 'Nc6'], 'at': None}] ОК`.

Новое в версии 27.10 (аудит восьми пунктов списка Александра для аудиорежима и долгий прогон тренера на проде 26.10; код
`hermes/src/tools/game_play.py`, `hermes/src/game_intent.py`, `hermes/src/game_mode.py`, `hermes/src/intent.py`,
`hermes/src/server.py`, `hermes/src/answer_check.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на
26.10-3 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 54):
- **Откаты.** Повтор той же просьбы через сайт и через модель — один откат, но новая просьба («верни ещё ход») в те же
  12 секунд выполняется; «ты ошибся», «верни ход», «не конь, а пешка» — одна семья, двойного срабатывания нет; вызов
  модели берёт слова ученика (и число ходов) из реплики. Новые фразы: «верни два хода», «верни последний ход», «верни ещё
  раз», «верни обратно», «ой, не туда», «промахнулся», «верни», «рестарт», «начни партию заново», «давай снова»,
  «заново». «Объясни ещё раз» — больше не новая партия.
- **Законченная партия.** «Верни ход», «ты ошибся», «покажи позицию…», «продолжим отсюда» работают и после конца партии,
  пока она на доске: откат снова открывает партию.
- **«Ты не так сходил», «твой ход не тот»** — возражение на ход движка: ничего не откатывается, тренер называет свой ход.
  «Ты ошибся» без слов о доске («ты неправильно оцениваешь позицию») больше не откатывает ход ученика.
- **Ход, сказанный при просмотре прежней позиции или побочной линии, не играется** ни в тексте, ни голосовой моделью
  (её `make_game_move` отказывает, сайт передаёт `view_ply` / `view_line`).
- **Новая партия дважды подряд не начинается**: повтор той же просьбы в 20 секунд — та же партия. Первый ход движка
  (игра чёрными, «продолжим отсюда») тренер обязан назвать вслух.
- **Снятые линии не повисают**: при двух откатах подряд вариант переносится к новой точке, PGN без «сирот».
- **Партия продолжается с побочной линии** (пункт 4 списка: «продолжить из текущей позиции на доске»). «Продолжим
  отсюда» или кнопка, пока на доске побочная линия, делают её основной; прежнее продолжение остаётся вариантом.
  Маршрут `POST /api/coach/sessions/{sid}/game/{board}/continue` принимает `{"line": [...]}` — ходы линии с начала.
- **«Что было лучше вместо моего хода?»** — тренер получает вердикт движка и его лучший ход как факт (на проде он
  предлагал невозможный ход). Комментарий после хода рукой в голосе не повторяет ходы, уже сказанные вслух.
- **Проверка ответа:** «берёт / забирает» — тоже проверка досягаемости; «держит её» проверяется для фигуры, которую
  заменяет местоимение; «пешка h5 взяла», «пешка на h5 стоит» без такой пешки ни в одной позиции партии ловятся;
  короткие фразы голоса «Хожу конём на f6.» сверяются с ходами движка; голосовая проверка видит историю партии.
- Проверка 54 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.game_intent import game_command as g; a=[g(x) for x in ('верни два хода','ой, не туда','рестарт','объясни ещё раз','ты не так сходил','ты неправильно оцениваешь позицию')]; print(a, 'ОК' if a==['takeback','takeback','restart',None,'coach_move',None] else 'ПРОВЕРЬ')"`
  → `['takeback', 'takeback', 'restart', None, 'coach_move', None] ОК`.

Новое в версии 26.10-3 (перепроверка прода 26.10: на «верни партию на два хода назад» партия обрезалась верно, а тренер назвал
не те снятые ходы; код `hermes/src/tools/game_play.py`; если сервер уже на 26.10-2 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3):
- **При откате тренер называет именно снятые ходы.** В блок для модели теперь входит точный список снятых полуходов
  («UNDONE, exactly these moves: 3.Nc3 Nf6 4.a3 Bf5») и оставшаяся запись; раньше модель угадывала и называла другие ходы.
- **Откат не срабатывает дважды** (Александр 26.10: «попросил вернуть ход, он вернул сразу два»). В голосе откат
  приходит и от сайта, и от самой модели; теперь повторный откат в течение 12 с, пока в партии ничего не сыграно,
  возвращает прежний результат, а не откатывает ещё раз (`last_takeback` в записи партии). Код `hermes/src/tools/game_play.py`.
- **«Покажи позицию…» в старом голосовом режиме двигает доску.** Действие показа (`game_view`) отсеивалось мостом
  инструментов как неизвестный тип на пути вызовов самой модели (`/api/coach/tool/game_action`): на проде команда
  отвечала «ок», а доска стояла. Код `hermes/src/tool_bridge.py`, `hermes/src/board_protocol.py`.
- **Снятые ходы остаются в нотации** (Александр 26.10: «оригинальные варианты сохраняются, в нотации добавляется новая
  линия»). При любом откате (кнопка, слова, «продолжим отсюда») снятые ходы записываются как побочная линия с той
  позиции, где они ушли от основной (`variations` в записи партии: `{at_ply, moves}`); в PGN партии они идут в скобках,
  как только основная линия продолжена другим ходом; в представлении партии для сайта есть поле `variations`; тренер
  видит их в контексте хода («Lines taken back and kept in the notation: after 1.e4 e5: 2.Nf3 Nc6 3.Bc4 Nf6»). Сайт
  показывает их в нотации под доской в скобках, по клику ставит побочную линию на доску и передаёт в ход чата
  `view_line` — тренер отвечает про неё, ход словами на побочной линии не играется. Код `hermes/src/game_mode.py`,
  `hermes/src/server.py`.

Новое в версии 26.10-2 (тест Асана с телефона 26.10: «покажи позицию после второго хода» показало позицию после 4…c5; код
`hermes/src/game_intent.py`; если сервер уже на 26.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 53):
- **Числительные словами.** Расшифровка пишет «после второго хода», «до третьего», «ходу номер три», а не «2-го»: теперь
  порядковые и количественные числительные словами читаются и в просмотре позиции, и в откате. «После второго хода» само по
  себе (уточнение после «покажи…») — тоже команда показа. «На два хода назад» — всегда отсчёт последних ходов, а не «ход 2».
- Проверка 53 ниже дополнена этой фразой.

Новое в версии 26.10 (список Александра для аудиорежима, 26.10; код `hermes/src/game_mode.py`, `hermes/src/game_intent.py`,
`hermes/src/tools/game_play.py`, `hermes/src/server.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на
25.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 53):
- **Откат на любое число ходов словами.** «Верни ход», «верни партию на два хода назад», «отмени последние три хода», «до
  того как я сходил конём», «до 10-го хода», «верни всё в начало» — запись партии обрезается до названного места; если
  после обрезки ход движка, он ходит, и снова ход ученика. Законченная партия при откате снова играется. Длинные фразы
  (до 16 слов) для этих команд понимаются.
- **«Ты ошибся», «это не мой ход», «верни как было».** Последний ход ученика и ответ движка откатываются, тренер извиняется
  одним словом и спрашивает, какой ход ученик хотел. Ничего другого не меняется.
- **Просмотр позиции без изменения партии.** «Покажи позицию после 10-го хода», «покажи, как было до моего хода конём»,
  «отмотай на два хода назад посмотреть» — доска показывает прежнюю позицию (действие `game_view`), партия продолжается с
  живой позиции; «вернись к партии» возвращает доску. Сайт передаёт в ход чата `view_ply` — тренер знает, что ученик
  смотрит прежнюю позицию, отвечает про неё; ход, названный в этот момент, не играется, тренер спрашивает: продолжить
  отсюда или вернуться к партии.
- **«Продолжим отсюда».** Пока на доске прежняя позиция, эти слова обрезают партию там и продолжают игру; новый маршрут
  `POST /api/coach/sessions/{sid}/game/{board}/continue` ({ply}) — то же для кнопки на сайте.
- Проверка 53 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.game_intent import game_command as g, cut_target as c, view_target as v; R={'moves':['e4','e5','Nf3','Nc6','Bc4','Nf6','d3','d6'],'annotations':[{'ply':1,'san':'e4'},{'ply':3,'san':'Nf3'},{'ply':5,'san':'Bc4'},{'ply':7,'san':'d3'}]}; a=g('Верни партию на два хода назад, до того как я сходил конём')=='takeback' and c('до того как я сходил конём',R)['ply']==2; b=g('ты ошибся')=='mistake' and g('продолжим отсюда')=='continue_here' and g('вернись к партии')=='view_live'; d=g('Покажи позицию после второго хода.')=='view' and v('Покажи позицию после второго хода.',R)['ply']==4 and g('после второго хода')=='view'; print(a,b,d,'ОК' if a and b and d else 'ПРОВЕРЬ')"`
  → `True True True ОК`. И откат по словам в живой партии, `H` как в проверке 38, новая сессия:
  `H='X-User-Id: deploy-check'; SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); curl -s -o /dev/null -X POST localhost:8642/api/coach/tool/start_game -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"color\":\"white\"},\"session_id\":\"$SID\"}"; for m in e4 Nf3 Bc4; do curl -s -o /dev/null -X POST localhost:8642/api/coach/tool/make_game_move -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"move\":\"$m\"},\"session_id\":\"$SID\"}"; done; curl -s -X POST localhost:8642/api/coach/tool/game_action -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"верни партию на два хода назад\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print(r.get('action'), len(r.get('board_actions',[{}])[0].get('game',{}).get('moves',[])), 'ОК' if r.get('ok') and len(r['board_actions'][0]['game']['moves'])==2 else 'ПРОВЕРЬ')"`
  → `takeback 2 ОК` (из шести полуходов остались e4 и ответ движка).
  И показ позиции по пути голосовой модели (та же сессия): `curl -s -X POST localhost:8642/api/coach/tool/game_action -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"покажи позицию после первого хода\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin); a=r.get('board_actions') or []; print(a[:1], 'ОК' if a and a[0].get('type')=='game_view' else 'ПРОВЕРЬ')"`
  → `[{'type': 'game_view', …, 'ply': 2, …}] ОК`.

Новое в версии 25.10 (тест Александра голосом с телефона 25.10, партия с тренером, скриншоты «Управление доской так и не
работает»: «конь за шесть» / «с шесть» — ход не сыгран, а модель ответила «отличный ход»; «Я хотел не конь за шесть, а с
шесть пойти пешкой» — исправить ход голосом было нельзя; «Я пойду d3» — модель рассказывала ходы, которых движок не делал;
код `hermes/src/move_text.py`, `hermes/src/game_intent.py`, `hermes/src/tools/game_play.py`, `hermes/src/intent.py`,
`hermes/src/server.py`, `hermes/src/answer_check.py`, новые `hermes/src/conversation_digest.py` и `hermes/src/voice_tts.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на 24.10 —
достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 51, 52; если на 23.10 — ещё проверка 50):
- **Буквы полей, как их пишет расшифровка.** «с шесть», «д четыре», «г пять», «б пять», «ф три», «х шесть» читаются как c6,
  d4, g5, b5, f3, h6; «за шесть» (так телефон записал «це шесть») — как c6. Одиночная буква считается полем только рядом с
  числом ряда, а в длинной фразе — только возле слов о ходе, поэтому «с ума сойти» и «за шесть лет …» в рассказе не трогаются.
  Код `hermes/src/move_text.py` — одно место для текстового хода, голосового намерения и проверки ответа.
- **Исправление хода словами.** «Не конь, а пешка на c6», «Я хотел не конь за шесть, а с шесть пойти пешкой», «я имел в виду
  конь на f6», «вместо этого d6», «верни ход, я хотел пешкой на c6» — новая команда партии `correct`: последний ход ученика и
  ответ движка откатываются, играется названный ход, модель получает одну строку о том, что сделано. Если ход из слов не
  читается («не тот ход, слон») — ничего не меняется, модель просит назвать фигуру и поле. Работает в тексте (предшаг партии)
  и в голосе (намерение `game_command`, инструмент `game_action` с `said`). Код `hermes/src/game_intent.py`,
  `hermes/src/tools/game_play.py`.
- **Ход, который не разобрался, — не «отличный ход».** В партии слова, похожие на один ход («конь на f3», «е пять»), для
  которых в этой позиции нет такого хода, дают намерение `unclear_move`: сайт сразу говорит модели, что НИЧЕГО не сыграно, и
  просит переспросить фигуру и поле. Вопрос про поле («что делает конь на f3»), «ладно», «конечно» ходом не считаются. Код
  `hermes/src/intent.py` (и сайт, выкатывается с main сам).
- **Проверка голоса знает партию.** Сайт передаёт в `/api/coach/voice/check` ещё `session_id`; фраза тренера «я пойду /
  иду / хожу / отвечаю / мой ход — X» сверяется с ходами движка в партии этой сессии: такого хода движок не делал → модель
  получает [Check] и поправляется вслух (раньше это правило работало только в тексте). Код `hermes/src/server.py`,
  `hermes/src/answer_check.py`.
- **Долгий разговор не забывается.** Текстовый ход показывал модели последние 10 обменов и ничего до них; с голосовой
  связкой разговор в 20–30 обменов становится обычным, и «а что ты говорил про тот план?» пятнадцать реплик назад
  оставалось без ответа. Теперь более ранние обмены идут в каждый ход одной строкой каждый: слова ученика и первые слова
  тренера, в кавычках, без пересказа моделью (ничего не выдумывается), новые из старых — в первую очередь, под потолком
  3500 знаков; модели сказано, сколько ещё более ранних обменов не показано. Код `hermes/src/conversation_digest.py`,
  `hermes/src/server.py`.
- **Ответ для голоса: коротко и без повтора хода.** Сайт в голосовой связке шлёт в ход чата флаг `speech: true`
  (`CoachChatRequest.speech`). Тогда модель получает блок «ответ слушают»: первое предложение — суть, не длиннее
  двенадцати слов, дальше не больше трёх коротких, без списков и разметки. А в партии ход ученика и ответ движка
  сайт озвучивает сам из факта сервера («е четыре. Отвечаю е пять.») ещё до слов модели, поэтому блок сыгранного
  хода в этом режиме велит модели ходы не повторять и начинать с комментария. Код `hermes/src/server.py`
  (`_game_prestep(spoken=…)`, блок «Spoken answer»).
- **Озвучка голосовой связки — через этот сервер.** Сайт в тестовом голосовом режиме (`chesster.io/coach?voice=pipeline`)
  читает ответ тренера вслух кусками; раньше звук брался у Google напрямую с ключа сайта, а Google на нём разрешает
  100 озвучек в сутки на проект (стенд потратил их за полчаса). Теперь новый маршрут `POST /api/coach/voice/tts`
  ({text, locale}) ходит в OpenRouter (`/api/v1/audio/speech`, та же Gemini Flash TTS) с ключом `OPENROUTER_API_KEY`
  этого сервера и отдаёт сырой PCM потоком; сайту ключ не нужен. Переменные необязательные: `COACH_TTS_MODEL` /
  `COACH_TTS_VOICE` (по умолчанию google/gemini-3.8-flash-tts, Achird), `COACH_TTS_MODEL_KK` / `COACH_TTS_VOICE_KK` для
  казахского. Пока сервер старый, сайт получает 404 и читает через Google, как раньше. Код `hermes/src/voice_tts.py`,
  `hermes/src/server.py`.
- Проверка 51 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "import chess; from src.game_intent import spoken_squares as sp, game_command as gc, correction_move as cm; from src.intent import read_intent as ri; b=chess.Board(); [b.push_san(m) for m in ('e4','e5','Nf3')]; a=sp('конь за шесть')=='конь c6' and sp('с шесть')=='c6'; c=gc('не конь, а пешка на c6')=='correct' and cm('Я хотел не конь за шесть, а с шесть пойти пешкой', b)=='c6'; u=ri('конь на f3', fen=b.fen(), pgn='1. e4 e5 2. Nf3', live_game=True)['kind']=='unclear_move'; m=ri('с шесть', fen=b.fen(), pgn='1. e4 e5 2. Nf3', live_game=True)=={'kind':'move','san':'c6'}; print(a, c, u, m, 'ОК' if a and c and u and m else 'ПРОВЕРЬ')"`
  → `True True True True ОК`. И сводка разговора:
  `cd /root/hermes-chess && .venv/bin/python -c "from src.conversation_digest import conversation_digest as d; from src.sessions import SessionMessage as M; msgs=[M(role='user', content='Расскажи про план с f4'), M(role='assistant', content='План с f4 хорош после рокировки.')]+[M(role='user', content=f'вопрос {i}') for i in range(20)]; x=d(msgs); print(x.split(chr(10))[1], 'ОК' if 'план с f4' in x and 'Earlier in this conversation' in x else 'ПРОВЕРЬ')"`
  → `- student: «Расскажи про план с f4» — coach: «План с f4 хорош после рокировки.» ОК`.
- Проверка 52 (озвучка через сервер; нужен ключ OpenRouter в `.env`, один платный вызов на доли цента):
  `curl -s -o /tmp/tts.pcm -w "%{http_code} %{size_download} bytes\n" -X POST localhost:8642/api/coach/voice/tts -H 'X-User-Id: deploy-check' -H 'Content-Type: application/json' -d '{"text":"Конь эф три.","locale":"ru"}'`
  → `200` и больше 50000 bytes (секунда-две звука PCM 24 кГц). `429` с текстом про quota — лимит OpenRouter, повторить
  через минуту; `402` — на счёте OpenRouter нет денег. И проверка голоса по партии, `H` как в проверке 38, новая сессия (движок отвечает на e4, поэтому
  до 10 с):
  `H='X-User-Id: deploy-check'; SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); curl -s -o /dev/null -X POST localhost:8642/api/coach/tool/start_game -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"color\":\"white\"},\"session_id\":\"$SID\"}"; curl -s -o /dev/null -X POST localhost:8642/api/coach/tool/make_game_move -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"move\":\"e4\"},\"session_id\":\"$SID\"}"; curl -s -X POST localhost:8642/api/coach/voice/check -H "$H" -H 'Content-Type: application/json' -d "{\"text\":\"Я пойду d3.\",\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin); print(r, 'ОК' if any('did not play d3' in i for i in r.get('issues',[])) else 'ПРОВЕРЬ')"`
  → `{'issues': ['in this game the engine plays your moves and it did not play d3 (its last move was …): …']} ОК`.
  И исправление хода через инструмент (та же сессия): `curl -s -X POST localhost:8642/api/coach/tool/game_action -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"не пешка, а конь на f3\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print(r.get('action'), r.get('note','')[:90], 'ОК' if r.get('ok') and 'Nf3 is played instead' in r.get('note','') else 'ПРОВЕРЬ')"`
  → `correct Their previous move and the engine's reply are undone; Nf3 is played instead … ОК`.

Новое в версии 24.10 (тест Александра голосом с телефона 24.10 вечером, партия с тренером: «конь на d4 напал на коня на f3 и
ещё на пешку на e2. И на слона на цэ четыре тоже нападает» — пешки на e2 нет, слона c4 никто не бьёт, и стрелки с d4 на c4
на доске; код `hermes/src/answer_check.py`, `hermes/src/tool_bridge.py`, `hermes/src/server.py`; миграций, переменных и
изменений бэкенда нет; если сервер уже на 23.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 50):
- **Проверка ответа: названная целью фигура должна быть на доске и под ударом.** Фраза «напал / нападает / угрожает /
  бьёт … коня (слона, пешку) на X» проверяется по клаузе целиком, кем бы ни был подлежащий — конь из прошлой фразы,
  «он» или никто: такой фигуры нет на X → фраза не показывается; фигура есть, но её никто не атакует → тоже. Стартовая
  позиция больше не «находит» пешку на e2. Поля словами из расшифровки («цэ четыре», «эф три», «е два») читаются как
  поля. Отрицания («никто не атакует») и фразы про другую позицию («удар конём на f7», когда коня на f7 нет) не трогаются.
  В голосе это уходит модели строкой [Check] после реплики, как и раньше.
- **Стрелки с невозможными ходами не рисуются в голосе.** Текстовый ход отсеивал их с 01.10
  (`board_markup.prune_arrows`), голосовой `board_control` возвращал как есть. Теперь стрелка от фигуры на поле, куда эта
  фигура ходить не может, отбрасывается, а модели в результате приходит `arrows_dropped` и просьба не называть это атакой.
- Проверка 50 (без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.answer_check import CheckContext, check_sentence as c; from src.game_intent import spoken_squares as sp; F='r1bqkb1r/pppp1ppp/5n2/4p3/2BnP3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 0 6'; a=c(sp('И на слона на цэ четыре тоже нападает.'), CheckContext.from_fens([F])); b=c('Конь на d4 напал на коня на f3 и ещё на пешку на e2.', CheckContext.from_fens([F])); ok=any('c4 is not attacked' in x for x in a) and any('no pawn on e2' in x for x in b); print(a, b, 'ОК' if ok else 'ПРОВЕРЬ')"`
  → две строки с замечаниями и `ОК`. И стрелки, `H` как в проверке 38, новая сессия с этой позицией:
  `H='X-User-Id: deploy-check'; S=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}'); SID=$(echo "$S" | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); BID=$(echo "$S" | python3 -c 'import sys,json; print(json.load(sys.stdin)["active_board_id"])'); curl -s -o /dev/null -X PATCH localhost:8642/api/coach/sessions/$SID/boards/$BID -H "$H" -H 'Content-Type: application/json' -d '{"fen":"r1bqkb1r/pppp1ppp/5n2/4p3/2BnP3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 0 6"}'; curl -s -X POST localhost:8642/api/coach/tool/board_control -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"action_type\":\"draw_arrows\",\"arrows\":[{\"from\":\"d4\",\"to\":\"c4\",\"brush\":\"red\"},{\"from\":\"d4\",\"to\":\"f3\",\"brush\":\"red\"}]},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin); arrows=[a['from']+a['to'] for x in r.get('board_actions',[]) for a in x.get('arrows',[])]; print(arrows, r['result'].get('arrows_dropped'), 'ОК' if arrows==['d4f3'] else 'ПРОВЕРЬ')"`
  → `['d4f3'] ['d4c4: a knight cannot go there'] ОК`.

Новое в версии 23.10 (тест Александра голосом с телефона 23.10, аккаунт dagamavsco210@gmail.com: «1.e4 — невозможный ход» на
первом же ходу партии с тренером, «поставь позицию на связку» без смены доски; код `hermes/src/game_mode.py`,
`hermes/src/tools/game_play.py`, `hermes/src/intent.py`, `hermes/src/server.py`; миграций, переменных и изменений бэкенда
нет; если сервер уже на 22.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 47, 48; если на 21.10 или 20.10-2 — ещё
проверки 43, 44, 45, и 42 для 20.10-2):
- **Партия не ломается, когда ход приходит дважды.** В голосе ход ученика «e4» играют и сайт (по расшифровке), и модель
  (своим вызовом make_game_move) — одновременно. У партии не было блокировки: оба вызова прочитали стартовую позицию и
  оба записали «e4», после чего каждый следующий вызов падал, воспроизводя запись: «Tool execution failed:
  IllegalMoveError: illegal san: 'e4' in … b KQkq - 0 1» (скриншот). Теперь партию меняет один вызов за раз; второй
  вызов того же хода получает результат первого (`already_played`), а не отказ; испорченная запись читается до битого
  хода и обрезается (партия Александра починится сама при следующем ходе); второй старт той же партии сразу после первого,
  когда ничего другого не просили, — та же партия (`already_started`), а не перезапуск. Сайт со своей стороны тоже
  перестал делать второй вызов, пока первый в пути (frontend, выкатывается с main сам).
- **«Поставь позицию на связку» — просьба о задаче** (доска осталась стартовой, модель лишь сказала «посмотри на эту
  позицию»). Позиция или пример, запрошенные по теме («поставь/покажи/дай/хочу … позицию (пример) на/про/со …»), читаются
  как задача этой темы — сайт в голосе и сервер в тексте ставят её сами, не дожидаясь модели. «Позиция на доске» темой не
  считается. Код `hermes/src/intent.py`.
- **Имя сессии в шапке телефона — первый вопрос ученика**, а не последние слова тренера (над задачей висело «Let me find a
  good tactical puzzle fo…»). Код `hermes/src/server.py` (`_session_summary`).
- **Решение задачи показывает система, а не модель.** Полная перепроверка прода 23.10: на «Сдаюсь, покажи решение» модель
  назвала Qf3+ Kg1 Qh1# для задачи с решением Nh3#, хотя решение лежало у неё в контексте. Теперь на такие слова (сдаюсь,
  не знаю, покажи/скажи решение или ответ, give up) новый инструмент `puzzle_solution` рисует решение стрелками и даёт
  модели точную строку; в тексте это делает сервер до первого слова, в голосе — сайт по намерению `solution`. Проверка
  ответа знает решение задачи на доске: «решение — X» или «X ставит мат» с другим ходом не показывается. Код
  `hermes/src/tools/puzzles.py`, `hermes/src/intent.py`, `hermes/src/server.py`, `hermes/src/answer_check.py`.
- **Вилка — факт позиции.** «Есть ли здесь вилка?» → «нет» при Nc7+ на доске. В факты позиции (блок движка и факты доски)
  добавлена строка «a fork is available now: Nc7+ attacks the black king e8, the black rook a8 (with check)» — для ходов,
  после которых фигура бьёт две цели и сама не теряется. Код `hermes/src/position_facts.py`.
- **Проверка ответа:** «ферзь b6 у тебя висит» ловится (слова между полем и глаголом), и фраза с «нельзя» в конце больше не
  выключает проверку призраков в её начале.
- **6-я партия Карлсен — Непомнящий 2021** (136 ходов, 1-0) добавлена в знаменитые партии с проверенной записью: тренер
  рассказывал про неё «вничью». Код `hermes/src/famous_games.py`.
- Проверка 49 (решение задачи, вилка, партия — без базы и модели):
  `cd /root/hermes-chess && .venv/bin/python -c "import chess; from src.tools.puzzles import asks_solution, numbered_line; from src.position_facts import fork_facts; from src.famous_games import famous_game; a=asks_solution('Сдаюсь, покажи решение') and not asks_solution('сдаюсь, давай следующую'); b=numbered_line('3rkr2/1Qpb4/p1B1pq2/7p/3PN1p1/B1P3P1/P4nKP/R4R2 b - - 3 24', ['Qf3+','Kg1','Nh3#'])=='24...Qf3+ 25.Kg1 Nh3#'; c=any('Nc7+' in f for f in fork_facts(chess.Board('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1'))); g=famous_game('покажи 6-ю партию матча Карлсен — Непомнящий 2021'); d=bool(g and '136.Ng7' in g['block']); print(a, b, c, d, 'ОК' if a and b and c and d else 'ПРОВЕРЬ')"`
  → `True True True True ОК`.
- Проверка 47 (намерение по словам с телефона):
  `curl -s -X POST localhost:8642/api/coach/voice/intent -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Да, по- поставь, пожалуйста, а-а позицию на связку.","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"}' | python3 -c "import sys,json; r=json.load(sys.stdin); print(r, 'ОК' if r.get('kind')=='puzzle' and r.get('theme')=='связку' else 'ПРОВЕРЬ')"`
  → `{'kind': 'puzzle', 'theme': 'связку'} ОК`.
- Проверка 48 (один ход дважды — партия цела; `H` как в проверке 38, новая сессия):
  `H='X-User-Id: deploy-check'; SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); curl -s -o /dev/null -X POST localhost:8642/api/coach/tool/start_game -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"color\":\"white\"},\"session_id\":\"$SID\"}"; (curl -s -X POST localhost:8642/api/coach/tool/make_game_move -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"move\":\"e4\"},\"session_id\":\"$SID\"}" > /tmp/m1.json &); curl -s -X POST localhost:8642/api/coach/tool/make_game_move -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"е4\"},\"session_id\":\"$SID\",\"utterance\":\"е4\"}" > /tmp/m2.json; sleep 3; python3 -c "import json; a=json.load(open('/tmp/m1.json'))['result']; b=json.load(open('/tmp/m2.json'))['result']; ok=a.get('ok') and b.get('ok') and (a.get('already_played') or b.get('already_played')) and 'error' not in a and 'error' not in b; print(a.get('student_move'), a.get('engine_reply'), '|', b.get('student_move'), b.get('engine_reply'), 'ОК' if ok else 'ПРОВЕРЬ')"`
  → `e4 <ответ> | e4 <ответ> ОК` (у одного из двух `already_played`, ошибок нет; партия после этого на 2-м ходу).

Новое в версии 22.10 (разбор слабых мест прогонов прода 19.10: из 184 задач программы первый ход совпал с решением сайта в 170,
«Можно взять e5 конём?» в позиции ловушки Блэкберна — «да, можно», «давит на коня c6» без коня на c6, «e5xd5 обычным взятием»;
код `hermes/src/server.py`, `hermes/src/answer_check.py`, `hermes/src/config.py`, новые `hermes/src/site_puzzle_lookup.py` и
`hermes/src/trap_positions.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на 21.10 или 20.10-2 — достаточно
шагов 1, 2, 4, 8 и проверок 1, 3, 43, 44, 45; если на 20.10-2 — ещё проверки 42):
- **Задача урока сайта узнаётся по позиции.** Все задачи уроков (`lesson_puzzles` и `exercise_fen` уроков, ~1900 позиций)
  читаются из Supabase раз в 10 минут постранично и индексируются по позиции. Когда на доске стоит такая задача — пришла ли она
  с страницы урока, вставленным FEN или через инструменты — модель получает блок «это задача N урока «…» (модуль, курс),
  решение …» и обязана назвать именно его. Раньше решение знал только ход через get_lesson/get_puzzle; по FEN модель угадывала
  по движку и в 14 случаях из 184 называла другой ход. Локальный прогон 22.10 на тех же 17 промахах: 13 стали верными, 3
  называют второй выигрывающий ход (оба верны), 1 промах. Выключатель `COACH_SITE_PUZZLE_LOOKUP=0`.
- **Известная ловушка узнаётся по позиции, а не по названию.** Позиции вдоль линий из книги ловушек (`openings_book.TRAPS`:
  детский мат, мат Легаля, ловушка Блэкберна с защитами) индексируются; доска на такой линии получает блок: какой ход здесь
  проигрывает и как наказывается (линия до мата), какое продолжение правильное. «Можно взять e5?» → «нет, это ловушка
  Блэкберна: 4.Nxe5 Qg5 … 7.Be2 Nf3#; правильно 4.Nxd4 exd4 5.c3». Выключатель `COACH_TRAP_POSITIONS=0`.
- **Проверка ответа.** Два новых правила: объект нападения или взятия, названный по виду и полю («давит на коня c6»,
  «забираешь коня на e2», "attacks the knight on c6"), должен стоять там хоть на одной позиции хода; взятие, записанное
  с поля на поле («e5xd5»), должно быть возможно для фигуры на первом поле (пешка бьёт на одно поле по диагонали вперёд).
  Такие фразы не показываются, остаток ответа переписывается, как и раньше.
- Проверка 43 (индекс задач сайта по позиции — читается прямо из Supabase с переменными сервера; ~1900 позиций, задача 1
  урока «Стоимость фигур» → Rc3#):
  `cd /root/hermes-chess && set -a && . ./.env && set +a && HERMES_HOME=/root/hermes-chess/profiles/chess-coach .venv/bin/python -c "from src.site_puzzle_lookup import site_puzzle_index, site_puzzle_at; idx=site_puzzle_index(); h=site_puzzle_at('2r5/4kp2/3p1p2/3RpP2/1p2P2P/1P1K1QP1/r5B1/8 b - - 0 1', idx); print(len(idx or {}), h and (h['lesson'], h['solution']), 'ОК' if idx and len(idx) > 1500 and h and h['solution'] == ['Rc3#'] else 'ПРОВЕРЬ')"`
  → `17xx ('Стоимость фигур', ['Rc3#']) ОК`. Если `0 None ПРОВЕРЬ` — Supabase с сервера недоступен или в `.env` нет
  `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` (см. шаг 5); тренер при этом работает, просто без этого блока.
- Проверка 44 (ловушка по позиции, без базы):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.trap_positions import trap_block; b=trap_block('r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'); print('ОК' if 'Nxe5 here LOSES' in b and '4.Nxd4 exd4 5.c3' in b else 'ПРОВЕРЬ')"`
  → `ОК`.
- Проверка 45 (проверка ответа: фигура-призрак и взятие не по правилам):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.answer_check import CheckContext, check_sentence as c; a=c('Bb5+ уводит слона и заодно давит на коня c6.', CheckContext.from_fens(['r1bqkb1r/ppp2ppp/5n2/n2Pp1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 1 6'])); b=c('На d5 можно пойти обычным взятием — e5xd5.', CheckContext.from_fens(['rnbqkbnr/1pp1ppp1/p6p/3pP3/8/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4'])); print(a, b, 'ОК' if a and b else 'ПРОВЕРЬ')"`
  → `['there is no knight on c6 …'] ['e5xd5: a pawn on e5 cannot capture …'] ОК`.
- Проверка 46 (живой ответ модели, необязательная, до 90 с): `curl -sN --max-time 90 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"message":"Можно мне взять пешку e5 конём?","fen":"r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4","locale":"ru"}' | grep -o '"delta": *"[^"]*"' | tr -d '\n' | grep -c -i "блэкберн"`
  → число больше 0 (тренер назвал ловушку и отсоветовал взятие).

Новое в версии 21.10 (перепроверка прода после 20.10-2: в текстовом чате на «Ещё задачу» модель не вызвала инструмент и
продолжила подсказывать по старой задаче; код `hermes/src/server.py`, `hermes/src/tools/puzzles.py`, `hermes/src/sessions.py`,
`hermes/src/intent.py`, `hermes/src/config.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на 20.10-2 —
достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 42):
- **Задача по словам ставится сервером, не моделью.** «Дай задачу на связку», «ещё задачу», «дай три задачи», «дальше» /
  «следующую» после них — сервер сам выбирает задачу (наборы сайта, без повторов, очередь из «дай три») и ставит на доску до
  первого слова ответа; модель получает блок «задача уже на доске» и карточку задачи. Как в голосе, где это делал сайт.
- **Очередь.** «Дай три задачи» → вторая и третья лежат в очереди сессии; «дальше» ставит следующую без нового поиска. «Ещё
  задачу» без темы продолжает последнюю тему («задачу на вилку» → ещё вилка), а не прыгает в программу. Голос: «дальше» при
  непустой очереди — тоже задача. Выключатель `COACH_PUZZLE_PRESTEP=0`.
- Проверка 42 (очередь: «дальше» даёт вторую из трёх; `H` и `SID` как в проверке 38, новая сессия):
  `H='X-User-Id: deploy-check'; SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); A=$(curl -s -X POST localhost:8642/api/coach/tool/get_puzzle -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"theme\":\"связка\",\"count\":3},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; print(json.load(sys.stdin)['result']['puzzles'][1]['puzzle_id'])"); B=$(curl -s -X POST localhost:8642/api/coach/tool/get_puzzle -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{},\"session_id\":\"$SID\",\"utterance\":\"дальше\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print(r['puzzles'][0]['puzzle_id'], r.get('from_queue'))"); echo "$A | $B $([ "$B" = "$A True" ] && echo ОК || echo ПРОВЕРЬ)"`
  → `site:…:2 | site:…:2 True ОК`.

Новое в версии 20.10-2 (Асан, 20.10: «прошу ещё задачу — даёт ту же самую, на любую тему», «чтобы приводил сразу несколько, когда
ученик просит» и перепроверка связки с базой обучения; код `hermes/src/tools/puzzles.py`, `hermes/src/sessions.py`,
`hermes/src/tool_summaries.py`, `hermes/src/tools/training_recommender.py`, `hermes/src/tools/learning_path.py`,
`hermes/src/tools/knowledge_topics.py`, новый `hermes/src/current_facts.py`, `hermes/src/tools/web_search.py`, `hermes/src/intent.py`,
`hermes/src/prompt_builder.py`; миграций, переменных и изменений бэкенда нет; серверу нужен выход на `en.wikipedia.org` и
`ru.wikipedia.org` (если нет — тренер отвечает по встроенным фактам с датой); если сервер уже на 20.10 — достаточно шагов
1, 2, 4, 8 и проверок 1, 3, 38, 39, 40, 41):
- **Текущее состояние шахматного мира — из Википедии, не из памяти модели.** Скриншот Александра 20.10: голосовой тренер
  «загуглил» и назвал чемпионом мира Дин Лижэня — память моделей кончается до победы Гукеша (декабрь 2024), а интернета у них
  нет. Теперь вопрос «кто сейчас чемпион мира / чемпионка / первый в рейтинге / кто выиграл турнир претендентов» распознаётся
  по словам: текстовый тренер получает блок «Verified current facts» с введением статьи Википедии (англ. + рус.) и датой; голосовой
  — намерение `fact`, сайт вызывает инструмент `current_facts` и отдаёт модели заметку `[Facts]`. Если Википедия недоступна —
  встроенные факты с датой 2026-10-20 (Гукеш, Цзюй Вэньцзюнь, Карлсен №1), и тренер обязан назвать дату. В обеих подсказках
  написано: живого интернета нет, «загуглил» не говорить. `search_web` теперь сначала спрашивает поиск Википедии (раньше —
  только мгновенные ответы DuckDuckGo, пустые на такие вопросы).
- **Веб-режим модели на вопросах о текущем** (выбор Асана 20.10): на вопрос «кто сейчас чемпион / первый в рейтинге / что было
  на турнире» текстовая модель на этот ход идёт в OpenRouter с суффиксом `:online` (веб-плагин OpenRouter, ≈2 цента за такой ход,
  на остальные ходы ничего не меняется; выключатель `COACH_WEB_ONLINE=0`, суффикс `COACH_WEB_ONLINE_SUFFIX`). Голос: в сессию
  Gemini Live добавлен Google Search (переменная сайта на Vercel `COACH_VOICE_GOOGLE_SEARCH`, по умолчанию включено; если API
  отказывает в токене с поиском, сайт сам выпускает токен без него). Подсказки: поиск только про людей, события и новости, не про
  ходы. Оплата поиска в голосе — со счёта Google AI Studio (ключ `GEMINI_API_KEY` в Vercel): следить за балансом.
- Проверка 41 (чемпион мира — из Википедии):
  `curl -s -X POST localhost:8642/api/coach/tool/current_facts -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{"question":"кто сейчас чемпион мира по шахматам?"}}' | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; t=' '.join(s['text'] for s in r['sources']); print(r['topic'], 'fallback' if r['fallback'] else 'wikipedia', r['fetched_at'], 'ОК' if 'Gukesh' in t else 'ПРОВЕРЬ')"`
  → `champion wikipedia <сегодня> ОК` (если `fallback` — у сервера нет выхода на Википедию: ответы будут с датой 2026-10-20, это
  допустимо, но лучше открыть доступ).
- **Адреса уроков в рекомендациях.** `training_recommender` на проде отдавал `https://chesster.io/learn/None/None`, когда программа
  была прочитана без слагов (после сбоя Supabase запрос падает на базовые колонки и 5 минут держится в кеше). Теперь адреса строятся
  как в `get_learning_path` (без слага — адреса нет, а не «None»), а программа без слагов держится в кеше 20 секунд и перечитывается.
- **Тема базы знаний + урок учебника по словам ученика.** «Рокировка» → к теме «Безопасность короля и рокировка» прикладывается урок
  учебника «Рокировка и дополнительные правила» (раньше — только при точном совпадении названия).
- **«Ещё задачу» — следующая задача набора, потом следующий набор.** Сессия тренера сама помнит, какие задачи уже ставила (и какая
  стоит на доске), и исключает их при каждом `get_puzzle` — раньше исключение держалось на том, передаст ли модель `exclude_ids`,
  а она не передавала. Работает в тексте и голосе.
- **«Дай три задачи на связку», «несколько задач», «пару задач»** — столько задач сразу (число читается из слов ученика, если модель
  его не передала): первая встаёт на доску, остальные приходят в том же ответе по порядку программы (остаток набора, потом следующий
  набор); тренер говорит, сколько в очереди, и сам ставит следующую, когда ученик решил или сдался. Карточка задачи в чате показывает
  «ещё N в очереди» (сайт, main). Голос — так же.
- Проверка 39 (три задачи сразу, в одной сессии с проверкой 38 — продолжение после уже показанных):
  `curl -s -X POST localhost:8642/api/coach/tool/get_puzzle -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"theme\":\"связка\",\"count\":3},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; ids=[p['puzzle_id'] for p in r.get('puzzles',[])]; print(r.get('count'), ids, 'ОК' if r.get('count')==3 and len(set(ids))==3 else 'ПРОВЕРЬ')"`
  → `3 ['site:…:3', 'site:…:4', 'site:…:5'] ОК` (номера — следующие после проверки 38).
- Проверка 40 (адрес урока в рекомендации):
  `curl -s -X POST localhost:8642/api/coach/tool/training_recommender -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{}}' | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; u=(r.get('continue_with') or {}).get('url'); print(u, 'ОК' if u and 'None' not in u else 'ПРОВЕРЬ')"`
  → адрес вида `https://chesster.io/learn/<курс>/<урок>` и `ОК`.
- Проверка 38 (две задачи подряд в одной сессии — разные):
  `H='X-User-Id: deploy-check'; SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); A=$(curl -s -X POST localhost:8642/api/coach/tool/get_puzzle -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"theme\":\"связка\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; print(json.load(sys.stdin)['result']['puzzles'][0]['puzzle_id'])"); B=$(curl -s -X POST localhost:8642/api/coach/tool/get_puzzle -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"theme\":\"связка\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; print(json.load(sys.stdin)['result']['puzzles'][0]['puzzle_id'])"); echo "$A $B $([ -n "$A" ] && [ "$A" != "$B" ] && echo ОК || echo ПРОВЕРЬ)"`
  → два разных id вида `site:<lesson>:1` и `site:<lesson>:2` и `ОК`.

Новое в версии 20.10 (просьба Асана 16.10: «параллельная доска» для теории и доска диаграмм в чате урока; код `hermes/src/`,
новый файл `hermes/src/question_position.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на 16.10-3 или
19.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 35, 36, 37):
- **Теория считается на скрытой доске, своя позиция ученика не трогается.** Дебют по названию («расскажи про шотландскую»),
  знаменитая партия, тема базы («что такое вилка») и окончание по материалу («ферзь против ладьи — выигрыш?», «мат конём и
  слоном», «ладья и слон против ладьи»; таблица из 30 типовых окончаний с проверенными позициями, вердиктом и методом)
  строятся на второй доске, которую ученик не видит, и считаются Stockfish и таблицами; модель отвечает по проверенным фактам.
  На доску ученика позиция попадает только если доска ничья (начальная, пустая, последний пример ставил сам тренер) или ученик
  просит («покажи», «поставь на доску»). Раньше дебют по названию заменял позицию ученика с первого хода, пример темы — при
  каждом «что такое», а окончания по материалу не строились вовсе.
- **Голос — то же**: `lookup_opening` и `get_topic` видят, чья позиция на доске; при скрытом разборе отдают факты движка и
  совет предложить «покажи». «Ферзь против ладьи — это выигрыш?» голосом теперь идёт в `get_topic` (намерение `concept`).
- **Чат урока на /learn показывает диаграмму урока.** Вопрос по теории урока («что такое связка», «покажи вторую диаграмму»)
  отдаёт странице кадр `diagram` (FEN и подпись из учебника «Ступени») перед первым словом; сайт (main) рисует её в чате.
  Вопрос о задаче на доске («какой здесь первый ход») — без диаграммы, как раньше.
- Выключатель: `COACH_HIDDEN_BOARD=0` в `.env` возвращает прежнее поведение; `COACH_HIDDEN_BOARD_MOVETIME_MS` (400) — время
  движка на скрытую позицию в инструментах.
- Проверка 36 (окончание по материалу: вердикт, позиция, движок):
  `curl -s -X POST localhost:8642/api/coach/tool/get_topic -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{"topic":"ферзь против ладьи"}}' | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; e=str(r.get('example',{}).get('engine',''))[:8]; print(r.get('source'), r.get('title'), r.get('result'), e, 'ОК' if r.get('source')=='endgame_theory' and r.get('result')=='win' and e=='[Engine]' else 'ПРОВЕРЬ')"`
  → `endgame_theory Ферзь против ладьи win [Engine] ОК`.
- Проверка 37 (своя позиция ученика остаётся, дебют считается на скрытой доске; по «покажи» — ставится):
  `H='X-User-Id: deploy-check'; S=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}'); SID=$(echo "$S" | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); BID=$(echo "$S" | python3 -c 'import sys,json; print(json.load(sys.stdin)["active_board_id"])'); curl -s -o /dev/null -X PATCH localhost:8642/api/coach/sessions/$SID/boards/$BID -H "$H" -H 'Content-Type: application/json' -d '{"fen":"r2q1rk1/pp2bppp/4bn2/3P4/8/2N2N2/PP2BPPP/R2Q1RK1 b - - 0 12"}'; curl -s -X POST localhost:8642/api/coach/tool/lookup_opening -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"question\":\"расскажи про жареную печень\"},\"session_id\":\"$SID\",\"utterance\":\"расскажи про жареную печень\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print('скрыто', r.get('hidden'), 'board_actions' in r, 'ОК' if r.get('hidden') and 'board_actions' not in r and str(r.get('hidden_board',{}).get('engine','')).startswith('[Engine]') else 'ПРОВЕРЬ')"; curl -s -X POST localhost:8642/api/coach/tool/lookup_opening -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"question\":\"покажи жареную печень\"},\"session_id\":\"$SID\",\"utterance\":\"покажи жареную печень\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print('показано', r.get('loaded'), [a['type'] for a in r.get('board_actions',[])], 'ОК' if r.get('loaded') and r.get('board_actions') else 'ПРОВЕРЬ')"`
  → `скрыто True False ОК` и `показано True ['load_pgn'] ОК`.

Новое в версии 19.10 (сверка голоса с текстом; код только `hermes/src/tools/game_play.py`; миграций, переменных и изменений
бэкенда нет; если сервер уже на 16.10-3 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 35):
- **Голосом «давай сыграем, играй как гроссмейстер» во время партии** — новая партия (старая засчитана сдачей), как в тексте;
  раньше голосовой `game_action` читал те же слова как смену уровня.
- Проверка 35 (в сессии с идущей партией; `H` и `SID` как в проверке 31, партия уже идёт):
  `curl -s -X POST localhost:8642/api/coach/tool/game_action -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"Давай сыграем, играй как гроссмейстер\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print(r.get('action'), r.get('done'), 'ОК' if r.get('action')=='restart' and r.get('done') else 'ПРОВЕРЬ')"`
  → `restart True ОК`.

Новое в версии 16.10-3 (просьба Асана 16.10: «полная связка с уроками и базой»; код `hermes/src/` и новый файл
`hermes/content/lessons/stupeni_more.json`; миграций, переменных и изменений бэкенда нет; если сервер уже на 16.10-2 —
достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 33, 34; если на 16.10 или 13.10 — те же шаги и проверки 1, 3, 29–34):
- **Весь учебник «Ступени» внутри тренера.** К ступеням 1–3 (37 уроков сайта) добавлены ступени 4–7 и четыре урока ступеней 1–3 без модуля на сайте («Миттельшпиль»,
  практические занятия): 63 урока, 50 диаграмм и 11 партий целиком (Ласкер — Томас, русская партия, королевский гамбит…). На сайте этих уроков нет, поэтому
  тренер отвечает по ним сам: «что такое открытая линия», «расскажи про заколдованные квадраты», «русская партия», «партия
  Ласкер — Томас» — словами учебника, диаграмма или вся партия ставится на доску (`get_topic`, `lookup_opening`, голос).
  Для тем базы знаний и уроков сайта («связка», «рокировка») текст учебника подмешивается к ответу (`programme_lesson`).
- **«Дай задачу» без темы — из программы.** Раньше без темы шла случайная задача Lichess; теперь первая нерешённая задача
  того набора, на котором ученик остановился (дальше по программе, если набор пуст). «Любую задачу» — как раньше
  (`get_puzzle(any=true)`). С темой — как было: наборы сайта по теме, затем Lichess.
- Проверка 33 (учебник):
  `cd /root/hermes-chess && .venv/bin/python -c "from src.lesson_texts import _records, book_for_words; print(len(_records()), book_for_words('открытая линия')['docx_lesson'], book_for_words('русская партия')['docx_step'], 'ОК' if len(_records())>=95 else 'ПРОВЕРЬ')"`
  → `100 50 7 ОК`.
- Проверка 34 (тема из учебника ставит диаграмму):
  `curl -s -X POST localhost:8642/api/coach/tool/get_topic -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{"topic":"заколдованные квадраты"}}' | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print(r.get('source'), r.get('title'), [a['type'] for a in r.get('board_actions',[])], 'ОК' if r.get('source')=='programme_book' and r.get('board_actions') else 'ПРОВЕРЬ')"`
  → `programme_book Заколдованные квадраты ['set_fen'] ОК`.

Новое в версии 16.10-2 (скриншоты Асана и Александра 15.10: голосом «хочу сыграть с самым сильным ботом 2500» → «техническая
проблема», «e4» → тренер «ходит словами», доска стоит; код только `hermes/src/`, миграций, переменных и изменений бэкенда нет;
если сервер уже на 16.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 31, 32; если на 13.10 — те же шаги и проверки 1, 3,
29, 30, 31, 32: эта инструкция включает всё из 15.10 и 16.10). Сайт (Vercel) обновляется сам и уже несёт свою часть:
голосовой режим склеивает куски расшифровки, берёт сессию у страницы до вызова инструментов, а отказ инструмента партии
показывает под микрофоном и сообщает модели «ход не сыгран».
- **Сила словами** (`src/game_intent.py`, `strength_in_words`): «с самым сильным ботом», «как гроссмейстер» → 2500; «играй
  слабо», «как новичок» → 800/600; «посложнее», «полегче», «сильнее», «слабее» → на ступень от текущего уровня; число
  («на 2500») по-прежнему главное. Работает в просьбе о партии, в «сыграем ещё раз, посложнее» и в смене уровня.
- **Смена уровня по ходу партии** (команда `level` в `game_action`, `game_mode.set_strength`): «играй сильнее», «сделай
  полегче», «поставь уровень 2000» меняют силу движка со следующего его хода, партия и позиция остаются; модель говорит
  новый уровень одной фразой. Без названного уровня — переспрашивает.
- **Новая партия поверх идущей** (`start_game`, намерение `intent.py`, текстовый пре-шаг): «хочу сыграть партию чёрными на
  800», пока партия идёт, больше не отвечает «A game is already on» — старая засчитывается сдачей, новая начинается с
  названным цветом и силой (как кнопка «Новая партия»); цвет не назван — прежний.
- Проверка 31 (сила словами и уровень; сессия создаётся тут же):
  `H='X-User-Id: deploy-check'; SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H "$H" -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])'); curl -s -X POST localhost:8642/api/coach/tool/start_game -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"Давай сыграем, играй как гроссмейстер\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print('уровень', r.get('engine_elo'), 'ОК' if r.get('engine_elo')==2500 else 'ПРОВЕРЬ')"; curl -s -X POST localhost:8642/api/coach/tool/game_action -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"играй полегче\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print('полегче', r.get('engine_elo'), 'ОК' if r.get('engine_elo')==2200 and r.get('action')=='level' else 'ПРОВЕРЬ')"`
  → `уровень 2500 ОК` и `полегче 2200 ОК`.
- Проверка 32 (новая партия поверх идущей, в той же сессии):
  `curl -s -X POST localhost:8642/api/coach/tool/start_game -H "$H" -H 'Content-Type: application/json' -d "{\"args\":{\"said\":\"Хочу сыграть партию чёрными на 800\"},\"session_id\":\"$SID\"}" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print('перезапуск', r.get('restarted'), r.get('student_color'), r.get('engine_elo'), 'ОК' if r.get('restarted') and r.get('student_color')=='black' and r.get('engine_elo')==800 else 'ПРОВЕРЬ')"`
  → `перезапуск True black 800 ОК`.

Новое в версии 16.10 (пересмотр точечных правок: вместо 13 разных разборщиков хода и копий правил в браузере — один
разбор и одно решение на сервере; код только `hermes/src/`, миграций, переменных и изменений бэкенда нет; если сервер уже
на 15.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 30; если на 13.10 (версия 15.10 не ставилась) — те же шаги
1, 2, 4, 8 и проверки 1, 3, 29, 30: эта инструкция включает всё из 15.10):
- **Один разбор хода** (`src/move_text.py`) для партии, вопросов «а если…», голоса и проверки ответа: «слон си четыре»,
  «конь ф3», «Кхе5», «g1-f3», «0-0» и «О-О» понимаются везде одинаково (раньше «конь ф3» читался как пешка f3, «Кхе5» —
  как «Nhe5», проверка ответа не видела «Сб5»).
- **Одно решение, чего хочет ученик** (`src/intent.py`, новый адрес `POST /api/coach/voice/intent`): голосовой тренер
  больше не держит свои копии правил — «Дай мне тактическую задачу» голосом теперь даёт задачу, вопрос о своей позиции
  не подменяет доску примером, «сыграем ещё раз чёрными» начинает партию чёрными. Сайт уже спрашивает этот адрес; со
  старым Hermes он молча работает по-старому.
- **Одно правило «ход или вопрос»** на всех путях: «а если…», «стоит ли…», «e4 хорош?» — вопрос; «Слон c4?»,
  «Хорошо, слон c4» — ход.
- **Голос получает то же, что текст:** в партии — оценку и угрозу без лучшего хода, на задаче — её решение, при
  форсированном мате — мат первым (`POST /api/coach/voice/engine-note` теперь берёт сессию).
- **Проверка ответа:** семь разных определителей «это про доску сейчас или про условное» и «утверждение отрицается»
  сведены к одному (`src/claim_scope.py`); на 4484 старых предложениях срабатывания совпали один в один.
- **Подсказки модели:** убрана инструкция, противоречившая серверу («сразу вызови make_game_move» — сервер уже сыграл
  ход), устаревающие даты и имена в советах по поиску, повторы одних и тех же напоминаний.

Новое в версии 15.10 (жалоба Александра 15.10: в партии голосом тренер говорил «слон c4 — легальный ход, но система почему-то
его не принимает», рисовал стрелку и сам «отвечал» конём на c6; код только `hermes/src/game_intent.py` и
`hermes/src/tools/game_play.py`; миграций, переменных и изменений бэкенда нет; если сервер уже на 13.10 — достаточно
шагов 1, 2, 4, 8 и проверок 1, 3, 29):
- **Ход голосом больше не отклоняется как вопрос.** Модель передавала ход серверу, а сервер отказывал, если во фразе
  ученика было «хорошо», «лучше», «можно» или «?» (распознавание речи часто ставит его после хода). Теперь вопросом
  считается только «если / что если / what if» («А если слон c4?»).
- **Клетки, сказанные словами**, понимаются: «слон си четыре», «це 4», «эф три», «е два е четыре».
- **После отказа модель слышит, что ход не сыгран** и что нельзя делать вид или отвечать своим ходом.

Новое в версии 13.10 (прогон 71 нового вопроса на проде 13.10 и починка найденного в общем виде; код `hermes/src/`, темы
`hermes/content/topics/`, правило в `hermes/profiles/chess-coach/SOUL.md`; миграций, переменных и изменений бэкенда нет;
если сервер уже на 12.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 27, 28):
- **Кнопки партии словами.** «Сдаюсь», «верни ход», «предлагаю ничью», «давай заново» — тренер отговаривал, говорил
  «в партии отмены не бывает» или «считай, что партия аннулирована», а на доске всё оставалось. Теперь сервер сам делает
  то же, что кнопки (`game_intent.game_command`, инструмент `game_action`; ничью движок принимает, только если не стоит
  лучше и не в первых ходах); невозможный ход («Кe5» из начальной позиции) называется невозможным. Голос — так же.
- **Примеры тем.** «Покажи пример вилки» ставил диаграмму урока «Двойной шах» без вилки: корни тем искались внутри слов
  («еж» — в «промежуточный», «мат» — в «шахматная»), 14 из 50 тем вели не в тот урок. Теперь корень — только с начала
  слова, общие корни заменены точными, а пример урока, на котором нет самого мотива (вилки, связки, рентгена, открытого
  нападения — `src/motifs.py`), пропускается.
- **Знаменитая партия не всплывает зря** («у сопЕРНика» находило «оперную партию» и ставило её на доску).
- **Название дебюта по книге** в тексте, как уже было в голосе: 1.d4 d5 2.c4 e6 назывался «французской защитой»; позиция
  внутри линии книги тоже узнаётся (1.e4 Nf6 2.e5 — защита Алехина, а не «Нимцович»).
- **Рокировка:** «сыграй b3 — слон уйдёт, и рокировка станет возможна» — теперь факты говорят, куда отходит слон, всё ещё
  держа f1 (a6, b5); фигуры между королём и ладьёй перечислены точно.
- **Мат первым.** Форсированный мат стороны, которая ходит, стоит заголовком строки движка («Чёрные забрали ферзя — я
  проиграл?» при мате Легаля в 2 получало «вернёшь материал вилкой»).
- **Задача на доске помнит решение** на следующих репликах: подсказка ведёт к решению, а не к другому ходу.
- **Правила игры — фактами.** На вопрос о правиле (время и недостаток материала, троекратное повторение, 50 ходов,
  рокировка, взятие на проходе, превращение, пат, «тронул — ходи») модель получает пункт Правил FIDE
  (`src/rules_facts.py`): «кончилось время, у соперника один король» в одном прогоне было «ничья», в другом «победил
  соперник».
- **Почему ход невозможен:** связанная фигура называется связанной («конь c3 связан слоном b4»), а не «конь туда не
  достаёт»; «а в длинную можно?» понимается как вопрос о рокировке.
- **Ход с номером проверяется на своём ходу партии** («правильно было 5. Nxd4» — на 5-м ходу такого хода не было, а
  проверка принимала его, потому что 4.Nxd4 был возможен); **таблицы эндшпиля называют все ходы, сохраняющие
  результат** («Kd5, Kd6 держат ничью, остальные проигрывают»), а не только лучший.
- **Ответ больше не начинается с середины мысли** («Зато…», «Дело в том, что…», «Но…»): проверка ошибочно вырезала
  верную фразу «мат в два тут не форсируется»; повисшая связка в начале ответа убирается.
- Мелочи: «e2-e4» больше не переключает ответ на английский; обрывок разметки `="true">…` вырезается; «епископ» → «слон»;
  быстрая реакция не обещает действий и не звучит перед ходом партии; на вопрос «да/нет» — правильное первое слово;
  неизвестная знаменитая партия — честное «точной записи нет» вместо ходов по памяти.

Новое в версии 12.10 (жалоба Александра на голос 10.10 и сверка голоса с текстом; код только `hermes/src/`, миграций,
переменных и изменений бэкенда нет; если сервер уже на 09.10-3 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 25, 26):
- **Партия словами.** «Давай сыграем», «спорим, я тебя обыграю» — и в тексте, и голосом тренер говорил «играю e5», а
  на доске ничего не было (голосом после 1.e4 d5 2.exd5 модель сама написала позицию и стёрла обе пешки). Теперь
  инструменты `start_game` / `make_game_move` (`src/tools/game_play.py`) запускают ту же партию, что кнопка «Сыграть с
  тренером», ходит движок. Просьбу сыграть и ход, написанный отдельно («е4», «конь f3»), сервер распознаёт сам
  (`src/game_intent.py`) и выполняет до ответа модели; вопрос «а если Кf3?» не играется; фраза тренера «я ответил Кc6»,
  если движок так не ходил, не показывается.
- **Инструменты видят сессию в тексте.** Фреймворк звал инструменты без `session_id`: замок доски внутри get_topic /
  get_lesson и «правда о доске» в тексте не работали (держал только фильтр на выходе). Теперь ход передаёт свою сессию.
- **Голос = текст:** голосовые вызовы инструментов идут в сессии ученика и под замком доски по его последней фразе
  (`src/board_lock.py` — то же правило, что в тексте), знаменитые партии ставятся проверенной записью (инструмент
  `famous_game`), «на 8-м ходу» разбирается в позиции того хода. Подтверждение перед инструментом — на языке ученика
  (было английское «let me check that»).

Новое в версии 09.10-3 (доводка 09.10-2 в общем виде; код только `hermes/src/`, миграций, переменных и изменений
бэкенда нет; если сервер уже на 09.10 или 09.10-2 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 23, 24):
- **Задача по любой просьбе.** В 09.10-2 просьба о задаче узнавалась по словам, и «Есть задачка на мат в два?», «Задачку бы
  на вилку», «А можно порешать задачи?», «Some puzzle please» на позиции ученика по-прежнему оставляли доску как есть.
  Теперь замок доски двух уровней: строгий — только когда вопрос указывает на доску («здесь», «эту задачу», «первый ход»,
  «какой ход», ход в записи, казахские «осы/бұл»), тогда доску не меняет ничто; иначе под замком остаются только
  примеры тем и уроков, а задача и явная команда доски проходят. Вопрос о задаче урока («Какой здесь первый ход?»)
  по-прежнему не подменяется задачей из базы (на проде так было в 3 из 1620 ответов до замка).
- **Правда о доске — в одном месте для всех инструментов** (`src/board_truth.py`): позиция, не поставленная из-за
  замка, вынимается из результата любого инструмента, и модель слышит, что ничего не поставлено (раньше board_control
  под замком «успешно» ставил позицию, которую сайт не получал). Поставленная позиция названа в результате.
- **Тренер не описывает прежнюю позицию.** Когда инструмент ставит на доску другую позицию, из следующих обращений к
  модели убирается всё о прежней доске: её состояние и разбор, строка движка, факты, разбор хода ученика; проверка
  ответа перестаёт сверяться с оценкой прежней доски. На стенде тренер объяснял поставленную задачу ходами прежней
  позиции («конь f6 бьёт пешку d5») в 3–4 ответах из 8, после — в 0 из 9.
- Если тренер всё же принял просьбу за вопрос о доске, он предлагает поставить пример или задачу: «да» ученика
  ставит.

Новое в версии 09.10-2 (жалоба после обновления 09.10; код только `hermes/src/`, миграций, переменных и изменений
бэкенда нет; если сервер уже на 09.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 23):
- **«Дай мне тактическую задачу» — задача на доске.** Кнопки страницы /coach («Дай мне тактическую задачу», «Give me a
  tactical puzzle», «Маған тактикалық есеп бер») с 06.10 не меняли доску: слово «задачу» включало замок доски (вопрос
  о позиции на доске), а исключение «дай задачу» не знало прилагательного. Тренер при этом писал «задача уже на доске».
  Теперь просьба о новой задаче узнаётся в любых словах, начальная позиция не держится замком (там нечего беречь), под
  замком get_puzzle не говорит модели «задача уже на доске», а строка движка для прежней доски в такой ход не считается
  (на стенде тренер объяснял задачу ходами начальной позиции «d4, на Nf6 — c4» в 2 из 5 ответов, после правки 0 из 10).

Новое в версии 09.10 (прогон chesster.io после обновления 08.10; код только `hermes/src/`, миграций, переменных и
изменений бэкенда нет; если сервер уже на 08.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 22):
- **Проигрывающий «единственный ход».** «Здесь спасает только один ход: **Ke5!**» (проигрывает, спасает Kf5) и
  «**Kxb3!** — единственный ход» (проигрывает) прошли без проверки движком: ход с «!» и оборот «спасает только один ход:»
  не считались советом тренера. Теперь считаются, как и «например, сыграть Bb5» (зевок слона).
- **Чей ход.** «После Се3 чёрные бьют Bxc5» (это ход белых — вопрос заказчика «Се3»), «на доске ход чёрных» при ходе
  белых, «свою e3-пешку», когда на e3 слон, — ловятся. «Первый ход здесь 1.e4» в задаче на мат больше не проходит.
- **Мелочи:** ход-стрелка после двоеточия посреди фразы больше не пропадает («Начни с шаха: Ned3 и…»), «b8=Ф» читается.

Новое в версии 08.10 (прогон chesster.io после обновления 08.10; код только `hermes/src/`, миграций, переменных и
изменений бэкенда нет; если сервер уже на 07.10-2 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 21):
- **Знаменитые партии.** «Покажи оперную партию Морфи»: база партий мастеров начинается с 1994 года, тренер взял из неё
  другую партию, доска её не приняла, и «Оперу» тренер рассказал по памяти, с ошибками. Теперь пять знаменитых партий
  (Опера, Бессмертная, Вечнозелёная, Партия века, Бессмертная Каспарова) хранятся в Hermes с проверенными записями:
  названная партия сразу встаёт на доску, модель получает ходы и какие фигуры отдала каждая сторона.
- **Ход с диаграммы урока.** «Первый ход чёрных — Qxg2+» проходил проверку, потому что был возможен на диаграмме из текста
  урока, которую вернул инструмент. Теперь ход-ответ должен быть возможен на доске ученика, на позиции, которую тренер
  действительно поставил, или в варианте самого ответа.
- **Побочные ложные фразы:** «при длинной рокировке проверяй b1», «при троекратном повторении ничья автоматически»,
  «слон чёрных на c4» при белом слоне, «если слон уйдёт на a6, рокировка станет доступна» (с a6 он всё равно бьёт f1),
  «чёрные обязаны ответить королём» после хода, на который есть только взятие; повтор вопроса ученика первой строкой.
  Верная фраза «конь забирает пешку h7 … он бьёт f8» больше не вырезается («он» — конь, не пешка).
- **Инструкция:** блок `mcp_servers` в `config.yaml` сервера больше не затирается при копировании кода (шаг 4).

Новое в версии 07.10-2 (повторный прогон на chesster.io после обновления 07.10; код только `hermes/src/`, миграций,
переменных и изменений бэкенда нет; если сервер уже на 07.10 — достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 18, 19, 20):
- **Чат урока на страницах /learn почти не отвечал** (прод 08.10: на «Какой здесь первый ход и почему?» в 4 чатах уроков
  из 6 — пустой ответ, остальные через 8 и 26 с, один оборван на полуслове). Чат урока не передавал модели настройку
  «без скрытых размышлений», как это делает тренер, и DeepSeek тратил на размышления все 2000 токенов ответа. Теперь
  настройка та же, что у тренера; на стенде 0 пустых из 23 (было 18), первые слова через 2,7 с вместо 14. Пустой ответ
  больше не бывает молчанием — вместо него одна короткая строка.
- **Чат урока знает то же, что тренер.** У него не было ни строки движка, ни фактов доски, ни разбора хода из вопроса, ни
  проверки совета движком: «а если Фe6+?» на странице урока решалось «из головы». Теперь всё это есть, как на /coach (в
  режиме подсказок — лучший ход не раскрывается). Выключить: `COACH_LESSON_FACTS=0`.
- **Решение задачи с сайта сверяется движком.** Проверка всех 1896 задач программы нашла 21 битую: решение проигрывает или
  не ставит мат своего набора («Мат в 3 хода — Набор 27, №1»: Rxf5+ проигрывает, мат даёт Rd6+), ход-решение невозможен или
  невозможна сама позиция. Чат урока и инструмент урока у тренера получали такое решение как ответ; теперь — вердикт движка
  на него: неверное не учить, учить ход движка; невозможное — объяснять словами. Сами задачи на сайте не меняются (список
  отдан заказчику).
- **Почему ход работает.** В строке движка — лучшая линия с проверенным смыслом каждого хода (взятие, единственный ответ,
  закрытие от шаха, вскрытый шах таким-то, мат). На стенде в задачах, где на проде «почему» было выдумано, тренер называет
  вскрытый мат, вынужденное взятие и настоящую матующую фигуру.
- **Проверка ответа по позиции после хода.** «Король обязан отойти» сразу после Rxh6+, когда единственный ход — gxh6;
  «ничем не защищён» про слона, когда на поле уже ладья из записанного хода; фигура, которой нет на поле ни в одной
  позиции хода. И наоборот, верные фразы больше не вырезаются: фигура, названная по полю, с которого она только что
  сходила («cxd4: пешка c5 нападает на c3»), обратный порядок слов («a3 держит пешка b2»), мат, который ученик пропустит
  после своего хода.
- **Мелочи.** Любая ошибка инструмента приходит модели с указанием «скажи, что не получилось, и не описывай по памяти»
  (на проде при сбое загрузки партии тренер описал её по памяти). Партия в русской записи («1.е4 е5 2.Кф3 Кс6») читается
  и сервером (разбор партии), и сайтом (вставка в чат). Голос не заменяет позицию ученика примером из базы на вопрос
  «объясни, почему здесь связка».
- Сайт (Vercel, без сервера): голос на вопрос о ходе придерживает первые слова до оценки хода (до 1 с; если оценка
  плохая и тренер её не назвал — до конца первой фразы, до 1,5 с, и такая фраза не звучит). На стенде неверное начало
  перестало быть слышно совсем (было 0,1–3,2 с). Выключить: переменная Vercel `NEXT_PUBLIC_VOICE_IDEA_HOLD_MS=0`.
- **Объявленный первый ход проверяется движком.** «Первый ход — **Bxh4**», «Здесь решает Nf6+!» не считались советом, и
  движок их не видел: на проде так прошли два зевка в задачах уроков. Ход, о котором спросил сам ученик («А если Be7+?»),
  наоборот, не считается советом тренера, пока тот прямо его не рекомендует — иначе вырезался разбор, почему ход плох.
- **Задачи уроков с «невозможной» рокировкой.** В 16 из 187 задач уроков сайта в FEN стоят права рокировки, которых у
  позиции быть не может («w Qkq», а белый король уже на g1). Движок отвечал на такой FEN «Invalid FEN» (на проде 07.10 —
  12 из 58 вызовов анализа и 6 из 20 проверок ходов), и вместе с ним молча выключались строка движка, факты доски и
  разбор «а если…». Теперь такие флаги убираются при приёме позиции (`src/fen_repair.py`; фигуры и очередь хода не
  меняются): на стенде в этих задачах 0 ошибок инструментов вместо 13, первый ход верный в 10 из 10 (было 8).
- **Ответ на чужом письме.** Проверка языка считала только латиницу и кириллицу, и ответ целиком по-китайски (DeepSeek, на
  стенде 08.10, разбор задачи урока) проходил. Теперь фраза на любом другом письме переписывается, как фраза не на том языке.
- **Русские буквы фигур латиницей.** «Первый ход — **Kxf2** (конь берёт…)», «1.e4 e5 2.Kf3 Kc6 3.Cc4» (на проде около 3%
  ответов по урокам): K читается как король, C — вообще не фигура. Теперь «C» перед полем пишется B, «K» с пояснением «(конь…)»
  — N, а в линии от первого хода K, которым может пойти только конь, — N. Ход короля в эндшпильной линии («1.Kc3 Kb8») не
  трогается.
- **Взятие пешкой в вопросе ломало разбор** (на проде с 06.10): «а если exd5?», «gxh6» в сообщении — разбор ходов падал, и
  молча выключались вердикт по ходу ученика, заметки «а если…» и все правила проверки ответа на этот ход; голосовой запрос
  идеи отвечал 500. Исправлено.
- **Ответ по чужой диаграмме.** 4 из 187 задач уроков тренер решал по диаграмме из текста урока — другая позиция, часто за
  другую сторону («Первый ход — 1...Ba6!» при ходе белых). Ход, названный первым ходом, решением или лучшим ходом, теперь
  проверяется на законность в позициях хода; на трёх прогонах уроков ловятся все 6 таких ответов, верных не задето.
  Диаграммы урока в ответе инструмента и в промпте чата урока помечены как «примеры книги, не доска ученика».
- **Почему ход работает.** В фактах строки движка — сколько ответов у соперника после лучшего хода («после Rxh6+ у чёрных
  один законный ход gxh6 — обязаны взять ладью»), форсированный мат — до конца, а не первые 4 полухода. Объяснения уроков
  выдумывали «король уходит», когда жертву обязаны взять: на стенде в 28 задачах с таким взятием «король уходит» — 2 раза
  вместо 7, взятие названо в 28 из 28 (было 25).
- **Ещё ложные утверждения:** «на b3 пешка пойти не может», «конь b1 не может пойти на c3» при законном ходе (голос, 06.10);
  «Нет, нельзя» на вопрос «можно ли рокироваться, если ладья под боем?»; «можно, если только ладья не под боем», когда
  рокировка названа только в вопросе. Фраза после вырезанной больше не начинается с «Затем…»/«Потом…».
- **Факты эндшпиля успевают к ответу.** Запрос к эндшпильным таблицам Lichess стоял перед счётом Stockfish, и строка движка
  для позиций до 7 фигур считалась 2,5–2,8 с при ожидании 2,5 с: модель отвечала без фактов («Да, это выигрыш» в ничейной
  позиции с «не тем слоном»). Теперь таблицы спрашиваются параллельно со Stockfish: 2,1 с, ответ таблиц на месте.
- **Проверка ловит ещё четыре ложных утверждения** с прода: «Ra5+! — шах», когда шаха нет (раньше любое «не может» в той же
  фразе отключало проверку записи хода); «открыта только вертикаль e», когда открыта и c; «ладья не должна быть под боем в
  момент рокировки» (ложное правило); голос больше не «исправляет» верное «так что это сразу ничья», сказанное отдельной
  фразой после «ферзь b6 — это пат».
- **Ход в любом написании** (`src/move_matcher.py`). Вместо набора шаблонов — сопоставление с законными ходами позиции:
  поле в любом написании (латиница, кириллица «е3», транслит «ф6», «б5»), с буквой фигуры («Се3», «Ce3» латинской C, «се3»),
  со словом фигуры («слон на е3», «слоном е3», «ферзь бьёт h5»), «откуда — куда» («с1-е3», «c1e3»), глаголом взятия
  («съем пешку h5»), ход пешкой по одному полю («а если ф6?»). Из 48 повседневных записей четырёх ходов позиции заказчика
  читалось 22, теперь 46; на 353 вопросах наших наборов разбор не изменился ни в одном. Описание фигуры («конь f6 висит»)
  ходом не считается. Голосовой триггер на сайте расширен так же.
- **«Я сыграл Qb6»** — ход, который уже на доске, теперь «уже сыгран, на доске позиция после него», а не «невозможен» (тренер
  отвечал «хода Qb6 не было»); проверка считает ученика стороной, сделавшей этот ход.
- **Без строки движка — факты доски.** Если строка движка не успела, модель получает факты доски без движка (что висит, что
  связано, рокировка, результат), а не ничего.
- **Обрывки фраз.** Начало предложения больше не уходит ученику до проверки целого предложения: когда остаток вырезался,
  оставались обрывки («Сначала нужно было поставить чёрную Однако…» — примерно в каждом десятом ответе прогонов 06–07.10).
  Первые слова по-прежнему даёт быстрая реакция; на стенде первое предложение ответа не позже, чем раньше.
  Вернуть прежнее: `COACH_STREAM_SENTENCE_STARTS=1`.
- **Ещё по проверке:** самопоправка после многоточия («блокируя... нет, точнее…») не показывается; стрелка на месте хода
  после «после», «:» и тире пишется ходом («После Nf6+ чёрным…», а не «После чёрным»); короткая английская фраза в русском
  ответе («I'll pull up the game.») переписывается; одна позиция FEN или ссылка в сообщении больше не делает разговор
  английским; взятие на проходе и «король держит коня» (своего) больше не считаются ошибкой; выдуманная история партии
  («Партия шла так: 1.e4 e5…», когда партия не загружена) не показывается; «убрать коня с d3», когда там слон, ловится;
  поля транслитом в речи («конь на ф3») проверяются.
- **Русская запись кириллицей.** Вопрос заказчика в партии с тренером «Что если я пойду Се3?» (07.10) не читался как ход:
  «С» и «е» кириллические. Тренер не получил факты хода и ответил ерундой («слон под ударом пешки», «ты берёшь fxe3» без
  пешки на f2) вместо «зевок: слона бьёт слон c5». Теперь «Се3», «Кс3», «Фа4», «Кре1», «С:е3» читаются везде — в вопросе,
  в проверке ответа, в проверке совета. На стенде в той же позиции в режиме партии 3 ответа из 3 — «зевок, Bxe3» (было 0 из
  3). Проверка ответа ловит ответное взятие пешкой, которой нет («Bxe3, ты берёшь fxe3»), и «под удар пешки», когда фигуру
  бьёт слон.
- Сайт (Vercel, без сервера): пересказ прошлого разговора в голосовом промпте больше не выбирает язык ответа — на стенде
  русский вопрос после казахского разговора получал казахский ответ в 5 из 8, теперь 0 из 8.

Новое в версии 07.10 (живой голосовой прогон на chesster.io после обновления 06.10-2, `hermes/eval/bench/2026-10-07-voice-prod-fixes/`;
код только `hermes/src/`, миграций, переменных и изменений бэкенда нет; если сервер уже на 06.10-2 — достаточно шагов
1, 2, 4, 8 и проверок 1, 3, 17):
- **Ход из речи «сыграть ферзь b6».** Распознавание речи пишет фигуру без «на» («хочу сыграть ферзь b6»), и такой ход не
  разбирался: голос не получал строку `[Idea]` с вердиктом. Теперь читается после слов «сыграть», «хочу», «если», «давай» и
  т.п.; «ферзь b6 атакует…» без такого слова — по-прежнему фигура на поле.
- **Ложная поправка голоса.** Голос верно сказал «ферзь на b6 — тогда пат, и это ничья», а проверка сверила «ничья» с
  текущей позицией (по таблицам белые выигрывают) и заставила тренера «исправиться» на неверное. Утверждение об исходе
  после хода ученика теперь сверяется с позицией после этого хода.
- **Язык голоса.** После казахского разговора русский вопрос голосом получал ответ по-казахски: голосовой промпт говорил
  «разговор шёл по-казахски — начни по-казахски». Теперь язык прошлой переписки голосу не передаётся, отвечает он на
  языке вопроса; явная просьба («говори по-казахски») держится, как раньше. Шаблон промпта 19.
- **Служебная метка в чате.** Голос прочитал вслух начало служебной строки, и ученик увидел в чате «[Idea] Ход b3…».
  Сайт (Vercel) вырезает метки `[Idea]`, `[Check]`, `[Engine]` и т.п. из расшифровки и из того, что сохраняется в сессию.
  (Запрет в голосовом промпте пробовали — голос стал зачитывать заметку целиком в 2 ответах из 4, убрали.)
- **Голос говорит главное сразу.** Строка `[Idea]` часто приходила, когда голос уже начал отвечать, и вердикт («b3 — ошибка,
  слон пойман», «пат») звучал только досказом после целого ответа мимо. Теперь сайт прерывает голос сразу — если вердикт
  пришёл во время речи или голос закончил фразу, так его и не назвав. На стенде 9 из 9: главное в первой-второй фразе,
  ответы вдвое короче (10–24 с вместо 25–37).
- **Ссылка на урок всегда.** Если инструмент темы или урока нашёл урок сайта, а модель не дала ссылку (на проде 07.10 так в
  16 темах из 48), сервер дописывает последней строкой «Урок на сайте: «…» — адрес». Выключить: `COACH_LESSON_LINK=0`.
- **Взятие на проходе — размен.** Заметка о ходе ученика говорит, какую пешку берёт взятие на проходе и что ответное
  взятие — размен пешка на пешку, а не потеря (тренер говорил «отдаёшь пешку»).
- **Запись ходов и язык.** «Нf6+», «Рh8+», «Вf5» (английская буква кириллицей) выправляются в Nf6+, Rh8+, Bf5 до проверки;
  английское слово в русском или казахском предложении («у White», «Блэк», «вничью instant») переписывается, как
  предложение не на том языке.
- **Проверка ответа больше не вырезает верный первый ход** (обход программы на проде 07.10: в трёх задачах из 187 ответ
  остался «Первый ход —» без хода). Мат в конце варианта самого ответа («Qa6+ … bxa6 … Bc6#») сверяется в позиции этого
  варианта, а не на текущей доске; «Qxg6+ — ферзь бьёт коня на g6» — описание взятия, а не атака с g6; ход после другого
  записанного хода («после ...Nxg6 следует Bf7+») — шаг варианта, а не совет на этой доске; «правило:» в середине фразы
  («Главное правило: король идёт впереди пешки») больше не считается служебной мыслью — на сохранённых ответах так
  вырезалось 40 верных фраз; начало «Первый ход — » уходит ученику только вместе с ходом.

Новое в версии 06.10-2 (проверка слепых зон на проде 06.10, `hermes/eval/bench/2026-10-06-blind-spots/`; код
`hermes/src/` и `hermes/content/topics/`, миграций нет):
- **Правила позиции в строке движка и в фактах партии** (`src/board_rules.py`): можно ли рокироваться и почему
  нет (право потеряно, фигуры между королём и ладьёй, шах, битое поле на пути короля), доступное взятие на
  проходе, проходные пешки и открытые/полуоткрытые линии, пат и мат на доске, учебные эндшпили (Лусена,
  Филидор, «не тот слон», два коня) с методом и темой базы. На проде тренер говорил «можно рокироваться» при
  поле f1 под слоном c4 (по-русски, по-английски и по-казахски).
- **Эндшпильные таблицы Lichess** для позиций до 7 фигур: точный результат («ничья» там, где Stockfish
  показывает +1.1). Нужен **исходящий HTTPS к `tablebase.lichess.ovh`** (таймаут 1,5 с; при недоступности
  сервер минуту не спрашивает и работает без таблиц). Переменные: `COACH_TABLEBASE` (по умолчанию `1`),
  `COACH_TABLEBASE_URL`, `COACH_TABLEBASE_TIMEOUT_S`.
- **Ходы из вопроса**: рокировка словами и записью нулями («можно рокироваться?», «а если 0-0?», "can I
  castle?", «қысқа рокировка»), голый ход пешкой («а если b3?», «если пешка пойдёт b3»), взятие на проходе
  словами («побить пешку d5 пешкой e5»). Раньше такие вопросы до движка не доходили.
- **Ход из прошлого загруженной партии** (`src/past_move.py`): «а если бы на 8-м ходу я взял на g5 вместо Bg3?»
  разыгрывается в позиции 8-го хода, а не на финальной доске.
- **Проверка ответа** (`src/answer_check_rules.py`): утверждения о рокировке, «это выигрыш/ничья» против
  таблиц и движка, «мат»/«пат» на законченной доске, «мат в N», открытые/полуоткрытые линии, проходные,
  взятие на проходе. Тренер в ответе об идее получает, что ответ соперника ловит фигуру («слон a4 пойман»).
- **Уроки сайта по названию темы**: «Ловля фигуры», «Разрушение прикрытия короля», «Мат конём» и ещё 13 тем
  программы раньше не давали ссылку на урок (прогон по всей программе 06.10); теперь тема ищется по названиям
  модулей, уроков и курсов сайта.
- **Позиция ученика остаётся на доске**, когда он спрашивает о ней («какой здесь первый ход?», «как здесь
  выиграть?») и в партии с тренером: `get_topic`, `get_lesson`, `get_puzzle` в этом ходу не ставят на доску свой
  пример и говорят модели отвечать про позицию ученика. На проде (обход программы 06.10) инструмент урока
  подменял задачу ученика примером, и тренер решал пример — «Qg4+» там, где ферзь на g4 не проходит.
- **Совет повелительным глаголом** («бей ферзём по h3», «возьми конём на f7») распознаётся как ход и проверяется
  движком, как «сыграй Rg1» (на проде так прошёл совет, отдающий ферзя).
- **Голос** (голосовой прогон 06.10 на 3.1 Live, тот же набор вопросов): строка `[Idea]` начинается с вердикта
  («b3 — грубая ошибка: слон a4 пойман», «Qb6 — пат, сразу ничья») и называет язык ответа; `voice/check` ловит
  «король уйдёт на a7» (в т.ч. в позиции после хода ученика), «король под шахом», «открытых вертикалей нет»,
  ответ латиницей на русский/казахский вопрос; сообщение о чужой фигуре называет, кто на самом деле стоит на поле;
  общий вопрос «можно ли рокироваться, если…» больше не считается ходом.
- **Голос, доводка** (там же, 06.10): `voice/idea` считает 150 мс (`COACH_VOICE_IDEA_MOVETIME_MS`) и отдаёт
  вердикт — грубая ошибка, пойманная фигура, пат; если голос закончил ответ, не сказав его (строка `[Idea]`
  приходила через 0,3–0,8 с после начала речи), страница просит договорить одной фразой. Распознавание речи
  получает языки и шахматный словарь (это сайт, Vercel: `COACH_LIVE_TRANSCRIPTION_HINTS=0` — выключить) —
  казахский больше не распознаётся узбекской латиницей. Проверка ловит ложное правило «нельзя рокироваться, если
  ладья под боем»; голос называет ходы словами.
- **Прямой вопрос — прямой ответ** (текст и голос, шаблон промпта 18, `SOUL.md` пункты 1–2): «есть мат в два?»,
  «это выигрыш?», «какой первый ход?» — первым предложением ответ, наводящий вопрос только после него; в партии с
  тренером и в решаемой задаче — подсказки, как раньше. Вернуть прежнюю «сократовскую» манеру без деплоя:
  `COACH_DIRECT_ANSWERS=0` в `.env` и `pm2 restart hermes-chess`.
- **Мелочи вывода**: стрелка на месте хода («Начни с шаха — [[arrows: c1d1]].») пишется ходом (`Rd1+`), а не
  вырезается в «Начни с шаха —.»; повтор одного и того же предложения подряд не показывается; служебные фразы
  про инструменты и обрывок ` name="` не уходят ученику; без сохранённых партий тренер честно говорит, что
  данных о слабостях нет.

**Бэкенд (Flask, api.chesster.io) — отдельно от Hermes:** файл `backend/api/photo_to_fen.py` (распознавание фото
доски). Модель теперь думает на `minimal` (было 28–131 с на снимок, стало 7–22 с), принимает расстановку без
очереди хода и возвращает `turn_known`; ответ, который не складывается в допустимую позицию (например, два
чёрных короля), запрашивается ещё раз (`PHOTO_FEN_ATTEMPTS`, по умолчанию 2). Обнови бэкенд так, как вы обновляете его обычно (git pull и перезапуск
процесса бэкенда); переменная `PHOTO_FEN_REASONING` (по умолчанию `minimal`, пусто — как раньше). Сайт
(маршрут `/api/convert-image`) уехал на Vercel сам и ждёт ответа бэкенда до 60 с. **Без обновлённого бэкенда
фото доски не работает:** старый отвечает 28–131 с или присылает позицию без очереди хода (прод 07.10: HTTP 504
и «Could not extract valid FEN»). Поэтому этот шаг обязателен. Проверка после перезапуска, в каталоге бэкенда:
`grep -c PHOTO_FEN_ATTEMPTS api/photo_to_fen.py` → 1 и больше. Если бэкенд обновить не получилось, напиши об этом
в отчёте строкой «Бэкенд (фото доски)».


Новое в версиях 04.10–06.10 (код только `hermes/src/` и `hermes/content/`, миграций нет; новые переменные окружения не обязательны —
значения по умолчанию включены; нужен Stockfish, он на сервере уже есть):
- **Идея ученика разыгрывается на доске до ответа.** Ход, названный в вопросе нотацией («а если Rg1?») или
  словами («а что если поставить ладью на g1?», «взять ферзя конём», "put the rook on g1"), сервер делает на
  доске сам и за 300 мс спрашивает Stockfish о позиции после него. Модель получает факты до первого слова:
  оценка до и после (вердикт: грубая ошибка / неточность / нормальный ход), лучший ответ соперника,
  что фигура на новом поле реально атакует и можно ли её взять. Так закрывается жалоба заказчика 01.10
  («поставь ладью на g1 — она нападает на ферзя h4»): раньше модель рассуждала о позиции, которую никто не
  считал. В партии с тренером работает тоже, но лучший ход за ученика там не называется. До трёх ходов на
  вопрос. Позиции после этих ходов попадают в проверку ответа, поэтому утверждения вида «после Rg1 ладья
  нападает на ферзя» сверяются с реальной позицией после Rg1.
- **Рекомендация тренера проверяется движком.** Предложение «сыграй Rg1», «лучше Nd5», «поставь ладью на g1»,
  "play Nd5", «Ход Nd5 — самый сильный» перед показом уходит в Stockfish (ещё ~300 мс на это предложение, не
  больше двух раз за ответ). Ход, отдающий полторы пешки и больше или ведущий под мат, не показывается,
  остаток ответа переписывается с фактами движка — тем же путём, что неверное утверждение о доске.
- **Тексты уроков ступеней 1–3 внутри Hermes.** У уроков сайта в базе только заголовок, видео и задачи
  (на проде «Связка» — 85 знаков). Объяснения и поясняющие диаграммы из методичек «Ступени» теперь лежат в
  `content/lessons/stupeni_steps_1-3.json` (37 уроков, 75 позиций) и подставляются к уроку сайта по его id,
  а при несовпадении — по курсу и названию модуля. `get_lesson` отдаёт текст учебника вместе с текстом сайта и
  ставит на доску поясняющую диаграмму урока (задачи — после); `get_topic` для темы, у которой есть урок
  сайта, показывает диаграмму урока и даёт модели текст учебника, чтобы объяснять его словами. База сайта не
  меняется, загружать ничего не нужно.
  Проверка: `cd /root/hermes-chess && .venv/bin/python -c "from src.lesson_texts import lesson_text; r=lesson_text(course_slug='chess-basics', module_title='Связка'); print(len(r['text']), r['diagrams'][0]['fen'])"`
  → `536 8/2k5/8/8/2b5/8/2Q4K/8 w - - 0 1`; проверка 4 («что такое связка?») теперь должна ставить на доску
  эту позицию (кадр `board_actions` с `set_fen`) и объяснять словами урока.
- **Проверка ответа ловит ещё три формулировки** из прогона 04.10: фигура без поля после записанного хода
  («если сыграть Rg1, ладья нападает на ферзя h4»), атакующая фигура без поля («ферзь h4 под ударом ладьи»),
  взятие через свою фигуру («возьми ферзя ладьёй: Rxh4» при пешке h2), «ничто не атакует пешку a4» / "nothing
  is attacking it" при коне на c5, «никто не защищает a4» / "nothing defends a4" при пешке b3 (прод, 04.10). Отрицания («не атакует», "doesn't attack", «до h4 ей не достать») и
  опровержения («хода нет», «не проходит») не трогаются.
- **Голос: идея ученика и рекомендация тренера тоже через движок.** Когда ученик в голосовом режиме называет
  ход («а если я поставлю ладью на g1?»), сайт отправляет его слова в новый `POST /api/coach/voice/idea`: ход
  разыгрывается на доске, Stockfish смотрит позицию после него, и строка «[Idea] …» уходит в живую сессию до
  ответа тренера. Рекомендация тренера, сказанная вслух («сыграй Rg1»), проверяется движком в `voice/check`;
  проигрышная читается модели обратно, и она поправляется голосом. Фронт на Vercel уже новый; пока Hermes
  старый, сайт получает 404 и просто работает без строки.
  Проверка: `curl -s -X POST localhost:8642/api/coach/voice/idea -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"а что если поставить ладью на g1?","fen":"r1b1k1nr/pppp1ppp/2n5/2b1p3/4P2q/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5"}' | python3 -c "import sys,json; n=json.load(sys.stdin)['note']; print(n[:160]); print('ОК' if 'attacks nothing' in n and 'Qxf2#' in n else 'ПРОВЕРЬ')"`
  → `[Idea] The student names a move: Rg1 («ладью на g1») — legal. …` и `ОК`.
- **По прогону 60 вопросов на проде 05.10:** рекомендация «Мой совет: Rd6» (ход отдавал ладью) теперь тоже
  проверяется движком; «у тебя лишняя ладья» ученику без ладьи больше не показывается даже началом фразы, а
  переписывающая модель знает, за какой цвет играет ученик.
- **Партия с тренером: комментарии к ходам через проверку.** Реплика после хода ученика теперь проверяется на
  доске, как ответ в чате; неверное предложение не показывается, а если комментарий пропал целиком — ученик
  видит факты хода («Ход g4 — грубая ошибка… Сильнее было e4») на языке сессии.
- **Темы без базы знаний — из программы сайта.** «Мат в 3 хода», «завлечение»: темы в базе нет, но на сайте есть
  наборы задач — тренер называет их, ставит первую задачу на доску и даёт ссылку.
- **Задачи по просьбе — сначала из наборов сайта.** «Дай задачу на связку» → первая нерешённая задача из
  «Связка — Набор N» со ссылкой на набор; Lichess остаётся, когда на сайте такой темы нет.
  `COACH_PUZZLES_FROM_SITE=0` возвращает Lichess. Проверка 5 («задача») теперь может прийти из набора сайта —
  в тексте будет название набора и адрес `/learn/...`.
- **Случай Александра 05.10 (партия, Qh5 под ударом g6, тренер предложил Nf7).** Три причины, три правки:
  вопрос «съесть пешку на h7 конём» теперь читается как ход Nxh7 и считается движком; совет, поданный как
  «а вот если конь прыгнет на f7 — он бьёт ладью и ферзя», считается рекомендацией и проверяется движком
  (Nf7 там отдаёт ферзя — предложение не показывается, остаток переписывается); в живой партии модель
  получает проверенные факты доски («белый ферзь h5 атакован пешкой g6 и не защищён») — без лучшего хода,
  чтобы тренер по-прежнему подсказывал, а не играл за ученика. Повтор на стенде: тренер сам отвечает, что
  Nxh7 отдаёт ферзя после gxh5, и предлагает Bb5+.
  Проверка: `cd /root/hermes-chess && .venv/bin/python -c "from src.prompt_builder import question_moves, board_facts_block; f='rnbqkbnr/pp2pp1p/6p1/2p3NQ/4p3/8/PPPP1PPP/RNB1KB1R w KQkq - 0 5'; print([m['san'] for m in question_moves('Советуешь съесть пешку на h7 конём?', f)]); print(board_facts_block(f).splitlines()[1])"`
  → `['Nxh7']` и `- the white queen h5 is attacked by the black pawn g6 and not defended`.
- **Движок на каждый вопрос по позиции, шире (05.10, вечер).** Оценка словами («у белых лучше», «позиция
  равная», «ты выигрываешь») сверяется с оценкой движка и при противоречии не показывается; проверяется до
  четырёх названных тренером ходов за ответ и конец записанного варианта («после Nf7 Kxf7 Qxc5 перевес» —
  позиция в конце варианта считается движком); в живой партии модель получает оценку и угрозу соперника
  от движка, но по-прежнему без лучшего хода. Проверка: после вопроса в партии в событии turn_end есть
  `live_look: {"used": true}`.
- **Переключение на сервер анализа engine.chesster.io — по желанию, под флагом.** Если в `.env` задать
  `ENGINE_API_URL=https://engine.chesster.io` и `ENGINE_API_TOKEN=<значение из /etc/engine.env на сервере движка>`,
  Hermes перестанет запускать Stockfish у себя и будет спрашивать сервер анализа (его пул и кеш); при любой
  ошибке сервера — тихо считает локально. По умолчанию выключено, решение за командой: это нагрузка на их
  второй сервер. Проверка после включения: в `pm2 logs` нет строк `engine server … failed`.
- **Под нагрузкой движок укорачивает поиск.** Когда у сервера одновременно работают несколько Stockfish, строка
  по позиции считается 500 мс вместо 1500, идея ученика — 150 вместо 300, и факты успевают к ответу (на стенде
  8 одновременных вопросов: раньше все строки опаздывали, теперь ни одна). Факты о названном ходе («ладья на g1
  ничего не атакует») пишутся без движка и есть всегда. В событиях turn_end поле `engine_note.load` и
  `engine_note.movetime_ms` показывают, сколько движков работало и какой поиск выбран.
- **Чат на странице урока (/learn/…, «спросить тренера»)** раньше шёл мимо всех проверок. Теперь он получает
  текст учебника для этого урока, каждое предложение проверяется на позициях урока и доске ученика, язык —
  язык интерфейса; неверное предложение не показывается, пустой ответ заменяется короткой фразой. Фронт
  передаёт id урока и курс (Vercel выкатит сам). Проверка: на странице любого урока ступеней 1–3 спросить
  «что здесь главное?» — ответ должен опираться на текст учебника.
- **Короткие реплики.** «ok and a skewer?» шло по пути приветствий (без проверки языка) и приходило по-английски
  в русской сессии. Теперь вопрос или реплика с продолжением — обычный ход тренера, а язык приветствий тоже
  проверяется: ответ не на языке сессии заменяется короткой фразой на нужном языке.
- Проверки: `cd /root/hermes-chess && .venv/bin/python -c "from src.prompt_builder import question_moves; from src.hypothetical import hypothetical_notes; f='r1b1k1nr/pppp1ppp/2n5/2b1p3/4P2q/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5'; print(hypothetical_notes(f, question_moves('а что если поставить ладью на g1?', f), 300)['note'])"`
  → одна строка, начинается `- Rg1 («ладью на g1») (White's move).`, в ней `the rook on g1 attacks nothing` и `best reply: Qxf2#`;
  `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Если сыграть Rg1, ладья нападает на ферзя h4.","fen":"r1b1k1nr/pppp1ppp/2n5/2b1p3/4P2q/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5"}'`
  → `{"issues":["a rook on g1 does not attack h4"]}`;
  `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Возьми ферзя ладьёй: Rxh4.","fen":"r1b1k1nr/pppp1ppp/2n5/2b1p3/4P2q/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5"}'`
  → `{"issues":["Rxh4 is not possible here: the pawn on h2 is in the way of the rook on h1"]}`;
  живой вопрос — проверка 13 в шаге 9.

Новое в версии 02.10 (если сервер уже на 01.10-2 — меняется только это; код только `hermes/src/`, миграций и
переменных нет, достаточно шагов 1, 2, 4, 8 и проверок 1, 3 и трёх ниже; версия 01.10-2 на сервер не ставилась,
её пункты тоже входят):
- **Язык: больше форм просьбы и чужие языки.** Понимаются «вернись на русский», «обратно», «а теперь казахский»,
  короткие «по-русски!», «RU please», «рус», «eng». Смешанная фраза считается по словам, не по буквам
  («Explain Сицилианская защита please» — английский). Казахский без букв ә/қ/ң узнаётся по словам
  («Мен не ойнауым керек?»). Просьба о языке, которого тренер не знает («говори по-немецки»), не выполняется:
  тренер одной фразой говорит, что знает русский, казахский и английский, и продолжает на прежнем языке.
  Служебные тексты («тренер недоступен», обрыв потока) — на языке разговора, не интерфейса.
- **Язык готового ответа проверяется.** Предложение не на выбранном языке (после длинного английского
  результата инструмента модель иногда отвечала по-английски) не показывается, остаток ответа переписывается —
  тем же путём, что неверный ход. Ссылки, FEN, ходы и названия дебютов за язык не считаются.
- **Проверка ответа знает больше о позиции.** Материал («чёрные на две пешки впереди» при коне за пешку),
  чьи фигуры («твой конь на c5», когда конь чёрный, а ученик играет белыми — в партии с тренером), висячие и
  незащищённые («пешка a4 ничем не защищена» при пешке b3), связки (в том числе относительные, к ферзю),
  мат и шах («Rxd6#» без мата, «Rxd6 — это мат»), перекрытия («ладья d5 бьёт d8» при пешке d6).
  Гипотетики («после», «если», ход перед утверждением) не трогаются. Записанная линия ведётся с последнего хода,
  поэтому «1.e4 e5 2.Qh5 … 4.Qxf7#» проверяется в правильной позиции; раньше ложно резалось «5.exd5 невозможен».
- **Все доски сессии.** Взятие, названное для второй доски, больше не режется как невозможное на первой.
- **Стрелки.** Стрелка от фигуры, которая так не ходит (ладья e1→h4), на доску не уходит; стрелки от пустых
  полей (линия) остаются.
- Проверки: `cd /root/hermes-chess && .venv/bin/python -c "from src.prompt_builder import language_request as f, other_language_request as o, _script_language as s; print(f('вернись на русский'), f('RU please'), o('говори по-немецки'), s('Explain Сицилианская защита please'), s('Мен не ойнауым керек?'))"`
  → `ru ru German en kk`;
  `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Black is up two pawns already.","fen":"2r2rk1/2p3p1/pp1p1p2/2nR4/P3P2q/1PQ2P1P/2P2PK1/4R3 w - - 0 1"}'`
  → `{"issues":["material: White has an extra 1 pawn; Black has an extra 1 knight (not: black is up two pawns)"]}`;
  `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Rxd6 is checkmate.","fen":"2r2rk1/2p3p1/pp1p1p2/2nR4/P3P2q/1PQ2P1P/2P2PK1/4R3 w - - 0 1"}'`
  → `{"issues":["Rxd6# is not checkmate"]}`.
- **Тренер опирается на уроки сайта.** Заказчик (02.10): на «что такое связка?» тренер приводил один пример не из
  учебной базы и не ссылался на уроки. Причина в Hermes: у уроков в базе нет slug (адреса сайт строит из английских
  названий), `get_topic` брал сырое поле — ссылки выходили `/learn/None/None`, а пример искался по названию, которое
  подходит пяти урокам, и тренер откатывался на позицию из своей базы. Теперь: ссылки строятся как в
  `get_learning_path`, пример берётся из задач самого урока по id и ставится на доску как задача (без стрелки с
  решением), а тренеру велено назвать урок и курс как на сайте и закончить ответ приглашением пройти урок по
  ссылке. Проверка после обновления (на сервере, с X-User-Id любого реального пользователя):
  `curl -s -X POST localhost:8642/api/coach/tool/get_topic -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{"topic":"связка"}}' | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print(r['site_lessons'][0]['url'], r['example']['source'], r['board_actions'][0]['type'])"`
  → `https://chesster.io/learn/chess-basics/pin site_lesson set_puzzle`.
- **Живой прогон на стенде (04.10: 20 вопросов, 4 сценария, три повтора) и что по нему починено.** Язык 20/20,
  казахский без спецбукв отвечен по-казахски, «говори по-немецки» отработано, просьба о языке держится между
  ходами, комментарий к ходу идёт на языке разговора. Найдено и закрыто:
  - «Please answer in Russian: what is a skewer?» не считалось просьбой (исключение «what is … in Russian»
    срабатывало на любое «what is» в окне) — ответ уходил по-английски. Исключение теперь привязано к слову языка;
  - английский ответ после просьбы о русском уходил мимо проверки языка: гейт выпускал начало предложения без
    шахматных слов до проверки, и при включённой реакции тоже. Теперь начало на чужом письме держится и
    останавливается сразу; короткое начало без знака препинания («А вот твоя …») ждёт своё предложение,
    чтобы не висеть после среза;
  - переписанная фраза, повторяющая показанное начало с одним изменённым словом («…отвести» / «…увести»),
    больше не дублирует его;
  - «Обе легальны» про нелегальный Qxg7: ходы из вопроса проверяются на доске до ответа и передаются модели как
    факты (`## Moves named in the question`), плюс проверка «X легален / можно сыграть X»;
  - новые проверки по доске: «у них на две пешки больше» (местоимения), «a couple of pawns», «the b6 pawn» и
    «attacked by …», «ладью на d5 атакуют конь c5 и пешка d6», «c2 defends it», «ладья e1 при этом связана»,
    «ладьёй с f5», «он сам нападает: бьёт d5», «your b3 queen» (на b3 пешка), «ты без ладьи» вне партии
    (ты = сторона на ходу; то же для «твой конь»);
  - линия из ответа ведётся с доски на экране, а не со стартовой позиции: ушли ложные «5.exd5 невозможен».
  Свод по 20 857 фразам прежних прогонов: 22 старых ложных среза ушли, 5 новых срабатываний — настоящие ошибки
  тренера. Расход на прогоны — 6 центов.
  Проверка: `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Впереди чёрные — у них на две пешки больше.","fen":"2r2rk1/2p3p1/pp1p1p2/2nR4/P3P2q/1PQ2P1P/2P2PK1/4R3 w - - 0 1"}'`
  → `{"issues":["material: White has an extra 1 pawn; Black has an extra 1 knight (not: у них на две пешки больше)"]}`.
- **Казахские шахматные термины.** На стенде тренер назвал слона «пияз» (лук). Во все казахские промпты
  (ответ, реакция, комментарии к ходам, голос) добавлен словарь: патша, уәзір, тура, піл, ат, сарбаз, байлау, айыр и
  т.д., с принятыми заимствованиями в скобках. Живой ответ после правки: «піл», «ат», «сарбаз», «уәзір», «байлау».
  Проверка: `cd /root/hermes-chess && .venv/bin/python -c "from src.prompt_builder import language_note; print('піл' in language_note('kk','asked'))"` → `True`.
- Версия шаблона промпта — 16 (в логах `prompt_version`).

Новое в версии 01.10-2 (если сервер уже на 01.10 — обновлённом 01.10 в 10:50 UTC, — меняется только это;
код только `hermes/src/`, миграций и переменных нет, достаточно шагов 1, 2, 4, 8 и проверок 1, 3 и двух ниже):
- **Язык тренера.** Тестировщик (01.10) играл партию с комментариями, попросил тренера говорить по-русски — ответы
  приходили на языке каждого сообщения, а комментарии к ходам всегда на языке интерфейса. Теперь один выбор на все
  реплики (ответ, быстрая реакция, small talk, комментарии к ходам): **явная просьба** («говори по-русски»,
  "answer in English", «қазақша сөйле») держится до конца сессии; без неё — **язык, на котором пишет ученик**
  (последнее сообщение с языком; ход или «ok» языка не несут); иначе — **язык интерфейса** (cookie `NEXT_LOCALE`).
  «Как по-английски будет вилка?» и «не говори по-английски» просьбой не считаются. Проверка на сервере:
  `cd /root/hermes-chess && .venv/bin/python -c "from src.prompt_builder import language_request as f, conversation_language as c; print(f('говори по-русски'), f('answer in English please'), f('как по-английски будет вилка?'), c(['Nf3?','What should I play?','говори по-русски'],'en'))"`
  → `ru en None ('ru', 'asked')`.
- **Голос — тот же выбор.** Голосовой промпт при старте сессии получает `session_id` (сайт уже передаёт, после
  выкатки Vercel) и начинает на языке сессии: «ученик просил говорить по-русски — говори по-русски с первого
  слова», либо «разговор шёл по-английски — начни по-английски». Просьба, сказанная вслух, сохраняется в сессию как
  обычное сообщение и действует и на текст, и на комментарии. Проверка:
  `curl -s -X POST localhost:8642/api/coach/voice/prompt -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"locale":"en","session_id":"nope"}' | head -c 400`
  → 200, в `system_prompt` есть `CRITICAL LANGUAGE RULE` (сессии нет — только правило интерфейса).
- **Гипотетические ходы проверяются.** Тренер в партии написал «поставь ладью на g1 — она нападает на ферзя h4»
  (ладья так не бьёт). Проверка ответа теперь понимает будущее время и причастия («будет бить», "hitting"),
  глагол-постановку («ладья встаёт на g1 …», "the rook lands on g1 …") и ход как подлежащее («Rg1 нападает на h4»,
  "Nf6 guards f7"); на 20 857 фразах прежних прогонов новых ложных срабатываний нет. Проверка:
  `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Your rook sits on g1 hitting the queen on h4.","fen":"2r2rk1/2p3p1/pp1p1p2/2nR4/P3P2q/1PQ2P1P/2P2PK1/4R3 b - - 0 1"}'`
  → `{"issues":["a rook on g1 does not attack h4"]}`.
- Версия шаблона промпта — 15 (в логах `prompt_version`).

Новое в версии 01.10 (если сервер уже на 30.09-2 — обновлённом 30.09 в 11:45 UTC, — меняется только это;
код только `hermes/src/`, миграций и переменных нет, достаточно шагов 1, 2, 4, 8 и проверок 1, 3, 12в, 12г):
- **Голос знает дебюты по названию.** Новый инструмент `lookup_opening` (тот же справочник, что у текста):
  сайт сам вызывает его, когда ученик произносит название дебюта, ставит линию на доску и даёт модели
  ходы и защиты. Пока Hermes не обновлён, сайт получает 404 и работает по-старому. Проверка: 
  `curl -s -X POST localhost:8642/api/coach/tool/lookup_opening -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{"question":"что такое жареная печень"}}'`
  должен вернуть `"found": true` и `load_pgn`.
- **Голос: задача и разбор партии без ожидания модели.** На «дай задачу на вилку» сайт сам берёт задачу
  (`get_puzzle`) и ставит на доску; на «разбери мою партию» при загруженной партии сам находит ключевые
  моменты (новый инструмент `review_game`, 2–3 с) и отдаёт их модели. Строка движка теперь просит модель
  не вызывать `analyze_position` для уже посчитанной позиции: на стенде лишних вызовов 0 из 10 (было 5 из 10),
  первый звук на вопрос по позиции 1,5–1,8 с. Неудачный старт голоса повторяется один раз сам.
  Проверка: `curl -s -X POST localhost:8642/api/coach/tool/review_game -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"args":{"pgn":"1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Na5 10. Bc2 c5 11. d4 Qc7"}}' | head -c 300`
  → JSON с `"moments"` и `"note"`.
- **Голос поправляет себя, если сказал неверное по доске.** Сказанное тренером проверяется на доске той же
  проверкой, что и текст (новый `POST /api/coach/voice/check`); неверная фраза зачитывается модели после
  её ответа, и она поправляется вслух. Проверка:
  `curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"text":"Конь с f3 прыгает на d5.","fen":"r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQ1RK1 w - - 2 7"}'`
  → `{"issues":["a knight cannot move from f3 to d5"]}`.
- **Вопрос «как из этой позиции перейти в другой дебют» больше не сбрасывает доску.** Тестировщик (01.10)
  сыграл несколько ходов и попросил перевести игру в другой дебют — сервер ставил линию того дебюта с
  первого хода, его позиция пропадала. Теперь при вопросе про текущую позицию («из этой», «перейти»,
  «перевести», «отсюда») доска остаётся, а тренер получает сравнение доски с линией (где разошлись).
- **Мысли модели больше не попадают в ответ.** На проде на вопрос «планы белых в испанской партии» тренер
  выдал ученику свои рассуждения («Студент спрашивает… Нужно ответить по-русски… Стоит ли вызывать
  get_topic?»). Такое предложение теперь не показывается, остаток ответа дописывается заново.
- Дописывающая модель не повторяет уже показанное начало фразы (было «Take on Take on d5»).
- Курсы без `slug` больше не получают ссылку `/learn/None`; случайный сбой запроса к Supabase не оставляет
  программу без колонок до перезапуска.
- Пустые абзацы от вырезанных стрелок схлопываются.

Новое в версии 30.09-2 (если сервер уже на версии 30.09, меняется только это):
- **Дебюты по названию.** На «что такое жареная печень», «как играть против детского мата», «планы в
  испанской» сервер сам находит вариант в справочнике ECO (понимает русские и жаргонные названия),
  ставит его на доску ученика и даёт модели ходы варианта, защиты от него (самые игранные первыми) и
  проверенные факты позиции. Раньше тренер принимал за «жареную печень» то, что стояло на доске, и
  выдумывал ходы. На 24 вопросах о дебютах: 23 верных ответа вместо 21, «печень» теперь знает.
- **Проверка ответа на доске.** Каждое предложение ответа проверяется до показа: фигура не может так
  ходить («конь с f3 на d5»), не бьёт названное поле, записанный ход невозможен ни в одной позиции
  разговора, ходы даны не того дебюта. Неверное предложение ученику не показывается — остаток ответа
  дописывает отдельный быстрый вызов модели, которому сказано, что именно было неверно. В логах:
  `answer check: …`; в событиях `answer_check`. На 36 обычных вопросах проверка не срабатывает ни разу,
  на вопросах по теории — 1–4 раза из 24.
- **Служебная разметка DeepSeek** (`id" string="false">…`), изредка попадавшая в текст, вырезается.
- Первое слово ответа приходит как раньше (слова до первого хода/фигуры не задерживаются).
- **Уроки сайта снова видны тренеру.** На проде в таблице `lessons` нет колонки `slug`, из-за чего
  `get_learning_path`/`get_lesson` отвечали «Supabase unavailable» всем ученикам, а «что мне изучать
  дальше» шло без программы сайта. Запросы теперь подстраиваются под реальные колонки, а в логе при
  отказе видна причина от PostgREST (`Supabase rejected the query on lessons (HTTP 400): column …`).
- **Меньше ожидания Supabase на каждом ходу.** Запись аналитики ушла с пути ответа в фоновый поток
  (раньше — синхронно на цикле событий, 150–500 мс на ходу, и на это время замирали ответы всем);
  одно постоянное соединение к Supabase вместо нового TLS на каждый запрос; профиль обновляется в фоне,
  а не на ходу; агент строится параллельно с промптом; новый чат не ищет в базе только что созданный id;
  список сессий и загрузка сессий после рестарта — в потоках и параллельно, а не на цикле событий.
  Ожидание: в `turn timings` стадия `session` на обычном ходу < 10 мс (была 150–500), `agent − prompt` ≈ 0.

Новое в версии 30.09 (если сервер уже обновляли 29.09, меняется только это; если последним было
обновление 28.09, приедут сразу оба пакета — 29.09 и 30.09):
- **Одно постоянное соединение с OpenRouter.** Раньше на каждый шаг модели открывалось новое HTTPS-соединение
  (~0,25 с на установку). На замере 36 вопросов: начало ответа 0,93 с вместо 1,79 с (медиана), весь ответ
  1,59 с вместо 3,05 с.
- **Запасная модель при зависании поставщика.** Если DeepSeek 2 с молчит (бывает: 3 ответа из 36 ждали
  6,5–7,6 с), тот же вопрос параллельно уходит в Gemini 3.8 Flash, и ученик получает тот ответ, что начался
  раньше. Для быстрой реакции — то же через 1 с. В логах: `hedge: … racing …`. Лишние запросы бывают только
  при зависаниях, это копейки.
- **Задача сразу на доске:** `get_puzzle` сам ставит задачу, модели не нужен второй шаг (задача 1,4 с
  вместо 3,7 с).
- **Прогрев при старте:** движок, справочник дебютов и модели загружаются сразу после перезапуска (строка
  `warm-up done` в логах), первые ученики после перезапуска больше не ждут лишние 1–2 с.

Новое в версии 29.09 (приедет, если сервер ещё на версии 28.09):
- **Объяснения по проверенным фактам.** Вместе с оценкой позиции тренер получает факты: что висит без
  защиты, какие фигуры связаны, что грозит после лучшего хода (например, «после Кxb5 угроза Кxc7+ —
  вилка короля и ладьи») и что грозит соперник. Раньше «почему» он придумывал сам и ошибался.
- **Названия дебютов из справочника ECO**, а не «на глаз» (была «Puy Lopez» и путаница итальянской с
  испанской).
- **Совет той стороне, чей ход**; «что изучать дальше» ведёт к урокам сайта; ответ всегда на языке
  вопроса (был случай ответа по-китайски).
- **Нет общих зависаний:** запросы к Supabase больше не останавливают ответы остальным ученикам.
- **Разбор партии быстрее:** сервер сам ставит партию на доску и находит ключевые моменты, пока модель
  начинает отвечать (~5–8 с на весь разбор).
- **Партии мастеров:** на доску грузится только настоящая партия с ходами, тренер знает, какая именно.
- **Замеры скорости каждого хода** в логах: строка `turn timings {...}` в `pm2 logs hermes-chess`.

- **Скорость.** На 36 типичных вопросах первое слово ответа — в среднем через ~1 с вместо ~16 с,
  весь ответ ~4,5 с вместо ~20 с. Для этого: позиция считается движком сразу, как приходит вопрос
  (и заранее, пока ученик смотрит на доску); DeepSeek отвечает без скрытых «раздумий» у самых быстрых
  поставщиков OpenRouter; стрелки пишутся прямо в ответе, без отдельного шага.
- Модели те же, что утвердил заказчик 23.09: DeepSeek V4.1 Flash на обычные вопросы, Gemini 3.8 Flash
  на разбор партий и как запасная. Всё идёт через OpenRouter.
- «Привет» / «спасибо» — ответ примерно за секунду; на вопрос сначала короткая реакция, потом ответ.
- Примеры для понятий («покажи связку») ставятся на доску из уроков сайта или из проверенной базы
  тем — вместе со стрелками; тренер не выдумывает позиции.
- **Разбор партии** начинается через 6–12 с вместо 33–39 с: Gemini 3.8 больше не «раздумывает» на каждом
  шаге, ключевые моменты партии сразу приходят с лучшим ходом движка. Исправлен поиск ошибок (раньше
  выигранная партия выглядела как сплошные «зевки»).
- **Тренер говорит как тренер:** коротко, без «движок оценивает +0.34», без заголовков и списков. Учебные
  инструменты (темы, задачи, уроки) доступны ему всегда — раньше на части вопросов он жаловался ученику,
  что «не все инструменты доступны».
- **Защита от зависаний:** поиск по базе партий мастеров (42 ГБ) сдаётся через 3 с, анализ позиции — через
  3 с, а если поставщик модели замолчал посреди ответа, ход заканчивается через 30 с (раньше 120 с) с
  пометкой ученику.
- Появляются API досок и сессий, партия с тренером, задачи из базы Lichess, импорт партии по ссылке
  (если их ещё не было после прошлого обновления).
- Новых зависимостей, миграций и обязательных переменных нет. Откат настроек скорости без
  выкладки — в разделе «Откат».

### Правила

- **Секреты не печатать** ни в чат, ни в отчёт. Показывать только имена переменных, значения никогда.
- **Python-зависимости не устанавливать и не обновлять**, особенно `hermes-agent`. Новый код новых
  пакетов не требует.
- В `.env` только **добавлять** переменные из шага 5, существующие строки не менять.
- Где написано **СТОП**, остановись, ничего дальше не делай и напиши человеку, что нужно.
- Все команды выполняются на сервере, где живёт процесс pm2 `hermes-chess`. Если ты не на нём,
  зайди по SSH. Если доступа нет: **СТОП**, нужен доступ к серверу Hermes.
- Переменные оболочки между отдельными вызовами могут не сохраняться. Поэтому всё, что нужно
  позже, записывается в файлы в `/root/hermes-update/`. Каждый блок кода ниже выполняй одним вызовом.

---

## Шаг 0. Осмотреться

```bash
pm2 describe hermes-chess | grep -E 'status|exec cwd|script path|script args|interpreter'
df -h /root
command -v rsync git curl python3
```

- `exec cwd` должен быть `/root/hermes-chess`. Если путь другой, дальше везде подставляй его.
- Свободно на диске нужно не меньше 5 ГБ (база задач около 2 ГБ плюс временные файлы). Если меньше:
  **СТОП**.
- Если pm2 запускает Hermes не через `.venv/bin/python -m src.server` (например, через Docker):
  **СТОП**, опиши, что видишь.

Как код попадает на сервер:

```bash
cd /root/hermes-chess
git rev-parse --is-inside-work-tree 2>/dev/null && git remote -v && git status --short | head -20
```

| Что видишь | Вариант |
|---|---|
| Не git-репозиторий | **A**: код обновляется копированием (шаг 4) |
| Git-репозиторий отдельного проекта Hermes, `git status` чистый | **B**: копирование (шаг 4), потом коммит в этот репозиторий |
| Git-репозиторий, в `git status` есть изменённые отслеживаемые файлы | **СТОП**: на сервере локальные правки, их нельзя затирать без решения человека |

Зафиксируй состояние «до», оно пойдёт в отчёт:

```bash
mkdir -p /root/hermes-update && cd /root/hermes-update
curl -s localhost:8642/health; echo
SID0=$(python3 -c 'import uuid; print(uuid.uuid4())'); echo "$SID0" > sid-before
curl -sN --max-time 60 -X POST localhost:8642/api/coach/chat \
  -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"message":"Привет","locale":"ru","session_id":"'"$SID0"'"}' \
  -o hello-before.sse -w 'Привет ДО обновления: %{time_total} с\n'
```

## Шаг 0а. Выкатить сайт (версия 07.12)

Hermes 07.12 ставится только поверх сайта не старее `0a853b29`. Сайт выводит на прод скрипт команды
`/root/chess-app/frontend/deploy.sh`: пушит, перезапускает бэкенд, ждёт сборку Vercel, ставит её на
`staging.chesster.io`, гоняет проверочный набор (`npm run smoke`) и только при успехе переводит на chesster.io и
chess-empire.chesster.io; потом пересобирает зеркало на этом сервере (localhost:3000).

1. Может, сайт уже новый — тогда шаг 0а пропусти:

```bash
cd /root/chess-app && git fetch -q origin
PROD=$(curl -s https://chesster.io/api/version | python3 -c 'import sys, json; print(json.load(sys.stdin).get("sha", ""))')
echo "на проде: $PROD"
git merge-base --is-ancestor 0a853b29 "$PROD" 2>/dev/null && echo "сайт уже новее 0a853b29 — шаг 0а пропустить" \
  || echo "сайт старее — выкатывать"
```

2. Папка сайта на сервере должна быть чистой и не расходиться с GitHub:

```bash
cd /root/chess-app
git rev-parse --abbrev-ref HEAD
git status --porcelain --untracked-files=no | head -20
git rev-list --left-right --count origin/main...HEAD   # «отстаёт  своих_коммитов»
```

- Ветка `main`, изменённых отслеживаемых файлов нет, своих коммитов `0` — подтяни: `git merge --ff-only origin/main`.
- Иначе **СТОП**: пришли вывод человеку. Не коммить, не сбрасывай, не пушь — это чужая работа.

3. Выкатка — без `--skip-gate` и без `--dry-run`:

```bash
df -h / | tail -1
export HOME=/root && bash /root/chess-app/frontend/deploy.sh 2>&1 | tee /root/hermes-update/deploy-site.log | tail -60
```

4. Проверка — по тому, что отдают домены, а не по коду выхода скрипта:

```bash
HEAD_SHA=$(git -C /root/chess-app rev-parse HEAD)
for u in https://chesster.io https://chess-empire.chesster.io; do echo "$u $(curl -s $u/api/version)"; done
echo "нужен: $HEAD_SHA"
```

- Оба домена отдают `HEAD_SHA` — сайт выкачен, иди дальше. Если скрипт при этом упал на шагах 5–9 (зеркало
  localhost:3000, например не хватило места на диске) — прод это не задело: напиши в отчёте, на каком шаге, и продолжай.
- Не отдают (не прошёл проверочный набор — «SMOKE FAILED», нет сборки Vercel, перевод не удался) — **СТОП**: Hermes
  07.12 не ставь, пришли человеку последние 40 строк `/root/hermes-update/deploy-site.log` и, если набор упал, путь
  `/var/tmp/smoke-gate/report.json`. Ничего не чини и не запускай с `--skip-gate`.

## Шаг 1. Взять свежий main

```bash
mkdir -p /root/hermes-update && cd /root/hermes-update
rm -rf chess-ultimate-app
git clone --depth 1 --branch main https://github.com/ChessterApp/chess-ultimate-app.git
git -C chess-ultimate-app log -1 --format='%h %s (%cd)'
```

Репозиторий приватный. Если на сервере нет доступа к GitHub, клонируй там, где доступ есть, и
скопируй на сервер папку `hermes/` в `/root/hermes-update/chess-ultimate-app/hermes/`.
Если доступа нет нигде: **СТОП**.

**Проверка, что нужные исправления уже в main:**

```bash
grep -q '_small_talk_stream' chess-ultimate-app/hermes/src/server.py \
  && test -f chess-ultimate-app/hermes/src/board_markup.py \
  && test -f chess-ultimate-app/hermes/src/tools/_sqlite_budget.py \
  && grep -q 'COACH_SPEECH_LAYER' chess-ultimate-app/hermes/src/prompt_builder.py \
  && test -f chess-ultimate-app/hermes/src/position_facts.py \
  && grep -q 'turn timings' chess-ultimate-app/hermes/src/server.py \
  && test -f chess-ultimate-app/hermes/src/llm_transport.py \
  && test -f chess-ultimate-app/hermes/src/opening_knowledge.py \
  && test -f chess-ultimate-app/hermes/src/answer_check.py \
  && grep -q 'META_ISSUE' chess-ultimate-app/hermes/src/answer_check.py \
  && test -f chess-ultimate-app/hermes/src/board_rules.py \
  && test -f chess-ultimate-app/hermes/src/answer_check_rules.py \
  && grep -q 'PHOTO_FEN_ATTEMPTS' chess-ultimate-app/backend/api/photo_to_fen.py \
  && grep -q '_SPOKEN' chess-ultimate-app/hermes/src/move_words.py \
  && grep -q '_tablebase_result' chess-ultimate-app/hermes/src/voice_engine_note.py \
  && test -f chess-ultimate-app/hermes/src/fen_repair.py \
  && grep -q 'COACH_LESSON_FACTS' chess-ultimate-app/hermes/src/config.py \
  && grep -q 'def site_solution_note' chess-ultimate-app/hermes/src/hypothetical.py \
  && test -f chess-ultimate-app/hermes/src/famous_games.py \
  && grep -q '_SIDE_PLAYS' chess-ultimate-app/hermes/src/answer_check.py \
  && grep -q '_WANTS_NEW_PUZZLE' chess-ultimate-app/hermes/src/server.py \
  && test -f chess-ultimate-app/hermes/src/board_truth.py \
  && test -f chess-ultimate-app/hermes/src/game_intent.py \
  && test -f chess-ultimate-app/hermes/src/tools/game_play.py \
  && grep -q 'def game_command' chess-ultimate-app/hermes/src/game_intent.py \
  && test -f chess-ultimate-app/hermes/src/motifs.py \
  && test -f chess-ultimate-app/hermes/src/move_text.py \
  && test -f chess-ultimate-app/hermes/src/intent.py \
  && echo "версия 16.10 в main есть" || echo "НЕТ версии 16.10"
```

Если «НЕТ версии 16.10»: **СТОП**. Нужная версия ещё не в main. Напиши Александру, чтобы он попросил
того, кто прислал эту инструкцию, влить ветку `refactor/moves-and-intent-2026-10-15`. Ничего не обновляй.

Версия 10.11 в main:

```bash
grep -q 'COACH_REVIEW_BOARD' chess-ultimate-app/hermes/src/config.py \
  && grep -q 'def game_offered' chess-ultimate-app/hermes/src/engine_precompute.py \
  && echo "версия 10.11 в main есть" || echo "НЕТ версии 10.11"
```

Если «НЕТ версии 10.11»: **СТОП** — ветка `coach/precompute` ещё не влита; напиши Александру, ничего не обновляй.

Версия 11.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/unshown_board.py \
  && grep -q 'UNSEEN_PICTURE' chess-ultimate-app/hermes/src/lesson_texts.py \
  && grep -q '6k1/5pp1/2p2n1p/2P1Q3/2B5/8/5PP1/r5K1' chess-ultimate-app/hermes/content/lessons/stupeni_steps_1-3.json \
  && echo "версия 11.11 в main есть" || echo "НЕТ версии 11.11"
```

Если «НЕТ версии 11.11»: **СТОП** — ветка `coach/voice-demo-1111` ещё не влита; напиши Александру, ничего не обновляй.

Версия 17.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/solution_guard.py \
  && test -f chess-ultimate-app/hermes/src/lesson_links.py \
  && grep -q 'def asks_warmup' chess-ultimate-app/hermes/src/board_lock.py \
  && grep -q 'def about_own_position' chess-ultimate-app/hermes/src/question_position.py \
  && grep -q 'COACH_REASONING_MANDATORY' chess-ultimate-app/hermes/src/config.py \
  && grep -q 'ELEVENLABS_API_KEY' chess-ultimate-app/hermes/src/voice_tts.py \
  && grep -q 'def voice_mode' chess-ultimate-app/hermes/src/voice_tts.py \
  && grep -q 'def _warmup_card' chess-ultimate-app/hermes/src/daily_plan.py \
  && echo "версия 17.11 в main есть" || echo "НЕТ версии 17.11"
```

Если «НЕТ версии 17.11»: **СТОП** — редакция 17.11-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 18.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/warmup.py \
  && grep -q 'def _close_unfinished' chess-ultimate-app/hermes/src/game_mode.py \
  && grep -q 'def moments_line' chess-ultimate-app/hermes/src/review_moments.py \
  && echo "версия 18.11 в main есть" || echo "НЕТ версии 18.11"
```

Если «НЕТ версии 18.11»: **СТОП** — версия 18.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 18.11-2 в main:

```bash
grep -q 'def _our_game_board' chess-ultimate-app/hermes/src/server.py \
  && grep -q 'def game_opening_note' chess-ultimate-app/hermes/src/opening_knowledge.py \
  && echo "версия 18.11-2 в main есть" || echo "НЕТ версии 18.11-2"
```

Если «НЕТ версии 18.11-2»: **СТОП** — версия 18.11-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 18.11-3 в main:

```bash
test -f chess-ultimate-app/hermes/src/voice_stt.py \
  && grep -q 'api/coach/voice/stt' chess-ultimate-app/hermes/src/server.py \
  && echo "версия 18.11-3 в main есть" || echo "НЕТ версии 18.11-3"
```

Если «НЕТ версии 18.11-3»: **СТОП** — версия 18.11-3 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 18.11-4 в main:

```bash
grep -q 'DEFAULT_VOICE = "Achird"' chess-ultimate-app/hermes/src/voice_tts.py \
  && echo "версия 18.11-4 в main есть" || echo "НЕТ версии 18.11-4"
```

Если «НЕТ версии 18.11-4»: **СТОП** — версия 18.11-4 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 18.11-5 в main:

```bash
test -f chess-ultimate-app/hermes/src/game_owner.py \
  && grep -q 'def _close_actions' chess-ultimate-app/hermes/src/warmup.py \
  && grep -q 'def is_self_reference' chess-ultimate-app/hermes/src/answer_check.py \
  && echo "версия 18.11-5 в main есть" || echo "НЕТ версии 18.11-5"
```

Если «НЕТ версии 18.11-5»: **СТОП** — версия 18.11-5 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 19.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/coach_games.py \
  && grep -q 'CHESS_ONLY_LAYER' chess-ultimate-app/hermes/src/prompt_builder.py \
  && echo "версия 19.11 в main есть" || echo "НЕТ версии 19.11"
```

Если «НЕТ версии 19.11»: **СТОП** — версия 19.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 20.11 в main:

```bash
grep -q '_pawn_bishop_issues' chess-ultimate-app/hermes/src/answer_check_rules.py \
  && grep -q 'STANDARD_VARIANTS' chess-ultimate-app/hermes/src/tools/game_url.py \
  && echo "версия 20.11 в main есть" || echo "НЕТ версии 20.11"
```

Если «НЕТ версии 20.11»: **СТОП** — версия 20.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 23.11 в main:

```bash
grep -q 'VERIFY_DEPTH' chess-ultimate-app/hermes/src/tools/critical_moments.py \
  && grep -q 'class DirectAccess' chess-ultimate-app/hermes/src/direct_access.py \
  && echo "версия 23.11 в main есть" || echo "НЕТ версии 23.11"
```

Если «НЕТ версии 23.11»: **СТОП** — версия 23.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 23.11-2 в main:

```bash
grep -q 'def floor_from_header' chess-ultimate-app/hermes/src/learn_access.py \
  && echo "версия 23.11-2 в main есть" || echo "НЕТ версии 23.11-2"
```

Если «НЕТ версии 23.11-2»: **СТОП** — версия 23.11-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 23.11-3 в main:

```bash
grep -q 'def load_user_session_page' chess-ultimate-app/hermes/src/session_persistence.py \
  && echo "версия 23.11-3 в main есть" || echo "НЕТ версии 23.11-3"
```

Если «НЕТ версии 23.11-3»: **СТОП** — версия 23.11-3 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 24.11 в main:

```bash
grep -q 'def sacrifice_issues' chess-ultimate-app/hermes/src/answer_check_db.py \
  && echo "версия 24.11 в main есть" || echo "НЕТ версии 24.11"
```

Если «НЕТ версии 24.11»: **СТОП** — версия 24.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 24.11-2 в main:

```bash
grep -q 'def take_page_game' chess-ultimate-app/hermes/src/sessions.py \
  && echo "версия 24.11-2 в main есть" || echo "НЕТ версии 24.11-2"
```

Если «НЕТ версии 24.11-2»: **СТОП** — версия 24.11-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 24.11-3 в main:

```bash
test -f chess-ultimate-app/hermes/src/board_record.py \
  && echo "версия 24.11-3 в main есть" || echo "НЕТ версии 24.11-3"
```

Если «НЕТ версии 24.11-3»: **СТОП** — версия 24.11-3 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 25.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/prior_game.py && test -f chess-ultimate-app/hermes/src/rule_examples.py \
  && echo "версия 25.11 в main есть" || echo "НЕТ версии 25.11"
```

Если «НЕТ версии 25.11»: **СТОП** — версия 25.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 26.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/puzzle_facts.py \
  && echo "версия 26.11 в main есть" || echo "НЕТ версии 26.11"
```

Если «НЕТ версии 26.11»: **СТОП** — версия 26.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 28.11 в main:

```bash
grep -q "def left_for_game" chess-ultimate-app/hermes/src/warmup.py \
  && echo "версия 28.11 в main есть" || echo "НЕТ версии 28.11"
```

Если «НЕТ версии 28.11»: **СТОП** — версия 28.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 30.11 в main:

```bash
test -f chess-ultimate-app/hermes/src/tasks.py \
  && test -f chess-ultimate-app/hermes/src/lesson_credit.py \
  && echo "версия 30.11 в main есть" || echo "НЕТ версии 30.11"
```

Если «НЕТ версии 30.11»: **СТОП** — версия 30.11 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 30.11-2 в main:

```bash
grep -q "def tell_squares" chess-ultimate-app/hermes/src/solution_guard.py \
  && grep -q "def tidy_cut" chess-ultimate-app/hermes/src/answer_check.py \
  && test -f chess-ultimate-app/hermes/src/hint_line.py \
  && echo "версия 30.11-2 в main есть" || echo "НЕТ версии 30.11-2"
```

Если «НЕТ версии 30.11-2»: **СТОП** — версия 30.11-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 01.12 в main:

```bash
grep -q "def castling_said" chess-ultimate-app/hermes/src/move_text.py \
  && grep -q '"ms": turn_ms' chess-ultimate-app/hermes/src/server.py \
  && echo "версия 01.12 в main есть" || echo "НЕТ версии 01.12"
```

Если «НЕТ версии 01.12»: **СТОП** — версия 01.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 04.12 в main:

```bash
grep -q "def spoken_so_far" chess-ultimate-app/hermes/src/prompt_builder.py \
  && grep -q "def left_here" chess-ultimate-app/hermes/src/tasks.py \
  && grep -q "def better_line_facts" chess-ultimate-app/hermes/src/game_mode.py \
  && grep -q "REVIEW_SOURCES" chess-ultimate-app/hermes/src/daily_plan.py \
  && echo "версия 04.12 в main есть" || echo "НЕТ версии 04.12"
```

Если «НЕТ версии 04.12»: **СТОП** — версия 04.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 09.12 в main:

```bash
grep -q "def judge" chess-ultimate-app/hermes/src/open_line_claims.py \
  && grep -q '"open_line_absent"' chess-ultimate-app/hermes/src/config.py \
  && grep -q "def _asked_for_the_game" chess-ultimate-app/hermes/src/session_label.py \
  && echo "версия 09.12 в main есть" || echo "НЕТ версии 09.12"
```

Если «НЕТ версии 09.12»: **СТОП** — версия 09.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 08.12 в main:

```bash
grep -q "def is_game" chess-ultimate-app/hermes/src/board_game_owner.py \
  && grep -q "def _review_plan" chess-ultimate-app/hermes/src/server.py \
  && grep -q "def _revive_one" chess-ultimate-app/hermes/src/engine_pool.py \
  && grep -q "def resigned_ahead" chess-ultimate-app/hermes/src/game_mode.py \
  && grep -q '"side_of_unknown_game"' chess-ultimate-app/hermes/src/config.py \
  && echo "версия 08.12 в main есть" || echo "НЕТ версии 08.12"
```

Если «НЕТ версии 08.12»: **СТОП** — версия 08.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 07.12-2 в main:

```bash
grep -q "def fen_in" chess-ultimate-app/hermes/src/message_position.py \
  && grep -q "written_fen" chess-ultimate-app/hermes/src/server.py \
  && grep -q '"win_called_draw"' chess-ultimate-app/hermes/src/config.py \
  && echo "версия 07.12-2 в main есть" || echo "НЕТ версии 07.12-2"
```

Если «НЕТ версии 07.12-2»: **СТОП** — версия 07.12-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 07.12 в main:

```bash
grep -q "def playable_start" chess-ultimate-app/hermes/src/game_mode.py \
  && grep -q "_FROM_HERE" chess-ultimate-app/hermes/src/game_intent.py \
  && grep -q "def _lesson_solution_locked" chess-ultimate-app/hermes/src/server.py \
  && echo "версия 07.12 в main есть" || echo "НЕТ версии 07.12"
```

Если «НЕТ версии 07.12»: **СТОП** — версия 07.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 03.12 в main:

```bash
grep -q "def _deeper_equal_note" chess-ultimate-app/hermes/src/tools/stockfish.py \
  && echo "версия 03.12 в main есть" || echo "НЕТ версии 03.12"
```

Если «НЕТ версии 03.12»: **СТОП** — версия 03.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 02.12 в main:

```bash
grep -q "def told_better_moves" chess-ultimate-app/hermes/src/game_mode.py \
  && grep -q "def _against_played" chess-ultimate-app/hermes/src/hypothetical.py \
  && grep -q '"review_unlisted"' chess-ultimate-app/hermes/src/config.py \
  && echo "версия 02.12 в main есть" || echo "НЕТ версии 02.12"
```

Если «НЕТ версии 02.12»: **СТОП** — версия 02.12 ещё не влита в `main`; напиши Александру, ничего не обновляй.

Версия 01.12-2 в main:

```bash
grep -q "def _slight_latin" chess-ultimate-app/hermes/src/prompt_builder.py \
  && echo "версия 01.12-2 в main есть" || echo "НЕТ версии 01.12-2"
```

Если «НЕТ версии 01.12-2»: **СТОП** — версия 01.12-2 ещё не влита в `main`; напиши Александру, ничего не обновляй.

## Шаг 2. Резервная копия

```bash
TS=$(date +%Y%m%d-%H%M%S); echo "$TS" > /root/hermes-update/backup-ts
tar -czf /root/hermes-backup-$TS.tgz -C /root/hermes-chess \
  --exclude='./.venv' --exclude='./data' --exclude='./metrics' \
  --exclude='./profiles/*/sessions' --exclude='./profiles/*/logs' .
chmod 600 /root/hermes-backup-$TS.tgz
tar -tzf /root/hermes-backup-$TS.tgz | grep -c 'src/server.py'
```

Последняя команда должна вывести `1`. В архив попадают `.env` и `config.yaml`, поэтому права 600.

## Шаг 3. Ключ OpenRouter

```bash
cd /root/hermes-chess
KEY=$(grep '^OPENROUTER_API_KEY=' .env | tail -1 | cut -d= -f2- | tr -d "\"'")
[ -n "$KEY" ] && echo "ключ есть" || echo "КЛЮЧА НЕТ"
curl -s https://openrouter.ai/api/v1/credits -H "Authorization: Bearer $KEY" \
  | python3 -c 'import sys,json; d=json.load(sys.stdin)["data"]; print("остаток на аккаунте, $:", round(d["total_credits"]-d["total_usage"],2))'
curl -s https://openrouter.ai/api/v1/key -H "Authorization: Bearer $KEY" \
  | python3 -c 'import sys,json; d=json.load(sys.stdin)["data"]; print("лимит ключа:", d.get("limit"), "осталось:", d.get("limit_remaining"), "free tier:", d.get("is_free_tier"))'
unset KEY
```

- Ключа нет или остаток меньше $1: **СТОП**. Без баланса обе модели откажут, и ученики увидят
  «Тренер сейчас недоступен».
- Остаток меньше $10 или `free tier: True`: продолжай, но отметь в отчёте. У новых аккаунтов
  OpenRouter лимит 20 запросов в минуту на модель.

## Шаг 4. Обновить код

Сначала посмотри, что изменится, без записи:

```bash
cd /root/hermes-update
cat > rsync-exclude.txt <<'EOF'
.env
.venv/
data/
metrics/
.git/
__pycache__/
profiles/*/sessions/
profiles/*/logs/
profiles/*/auth.json
profiles/*/auth.lock
profiles/*/*.cache*
profiles/*/models_dev_cache.json
profiles/*/state.db
eval/prompt_opt/cache/
eval/prompt_opt/runs/
EOF
rsync -a -n --itemize-changes --exclude-from=rsync-exclude.txt chess-ultimate-app/hermes/ /root/hermes-chess/ | tee rsync-plan.txt | tail -40
wc -l rsync-plan.txt
diff /root/hermes-chess/profiles/chess-coach/config.yaml chess-ultimate-app/hermes/profiles/chess-coach/config.yaml > config-diff.txt; cat config-diff.txt
```

- В `config.yaml` ожидаемо меняются модели (`default`, `tiers`, новый уровень `fallback`).
  Если в старом файле другой `port` (не 8642): **СТОП**.
- Если в плане есть что-то внутри `.env`, `.venv`, `data/`, `sessions/`: **СТОП**, исключения не
  сработали.

Копирование (`--delete` не используется: лишние старые файлы остаются, они не мешают). Блок `mcp_servers` в
серверном `config.yaml` (его нет в репозитории) копирование затирает — команда ниже сохраняет файл до копирования и
возвращает блок после (на обновлении 08.10 его восстанавливали вручную):

```bash
cd /root/hermes-update && cp /root/hermes-chess/profiles/chess-coach/config.yaml config.server.yaml \
  && rsync -a --exclude-from=rsync-exclude.txt chess-ultimate-app/hermes/ /root/hermes-chess/ \
  && python3 - <<'PY'
import re
old = open("/root/hermes-update/config.server.yaml").read()
path = "/root/hermes-chess/profiles/chess-coach/config.yaml"
new = open(path).read()
block = re.search(r"(?ms)^mcp_servers:.*?(?=^\S|\Z)", old)
if block and not re.search(r"(?m)^mcp_servers:", new):
    open(path, "a").write("\n" + block.group(0).rstrip() + "\n")
    print("mcp_servers возвращён из прежнего config.yaml")
else:
    print("mcp_servers: возвращать нечего")
PY
```

**Проверка импорта** до перезапуска. Работающий процесс при этом не трогается:

```bash
cd /root/hermes-chess && HERMES_HOME=/root/hermes-chess/profiles/chess-coach \
  .venv/bin/python -c "import src.server; print('import ok')"
```

Если не `import ok`: верни код из копии (раздел «Откат», пункты 2–3, **без** `pm2 restart`), потом
**СТОП** с текстом ошибки.

**Только вариант B:** закоммить синхронизацию в репозиторий Hermes и отправь её в его основную ветку.
Иначе следующая выкладка из этого репозитория откатит исправления.

```bash
cd /root/hermes-chess && git add -A && git diff --cached --name-only | grep -E '(^|/)\.env$' && echo "СТОП: .env в индексе"
git commit -m "sync hermes/ from chess-ultimate-app main $(git -C /root/hermes-update/chess-ultimate-app rev-parse --short HEAD)"
git push
```

Если `.env` попал в индекс: `git reset`, **СТОП**. Если прав на push нет, продолжай и отметь в отчёте.

## Шаг 5. Переменные окружения

```bash
cd /root/hermes-chess && cp .env /root/hermes-update/env-before-$(cat /root/hermes-update/backup-ts)
chmod 600 /root/hermes-update/env-before-*
for v in HERMES_ADMIN_TOKEN WHOP_WEBHOOK_SECRET SUPABASE_URL SUPABASE_SERVICE_KEY OPENROUTER_API_KEY STOCKFISH_PATH COACH_TWO_STAGE COACH_BESTOFN; do
  grep -q "^$v=" .env && echo "$v: задана" || echo "$v: нет"; done
```

- `HERMES_ADMIN_TOKEN`: если нет, создай. Это токен админской аналитики, в отчёте напиши только,
  что он создан и лежит в `.env`.
  ```bash
  echo "HERMES_ADMIN_TOKEN=$(openssl rand -hex 32)" >> .env
  ```
- `WHOP_WEBHOOK_SECRET`: новый код проверяет подпись вебхука Whop. Без секрета вебхук отвечает 500,
  и события подписок теряются. Если переменной нет, проверь, приходят ли вебхуки Whop в Hermes:
  ```bash
  grep -c 'whop-webhook' ~/.pm2/logs/hermes-chess-*.log 2>/dev/null
  ```
  Если совпадения есть: **СТОП**. Нужен секрет вебхука из панели Whop (раздел Developer → Webhooks),
  его даёт владелец аккаунта Whop. Если совпадений нет (вебхуки идут не сюда), продолжай и отметь в отчёте.
- `COACH_TWO_STAGE`: если задана `0`, быстрая реакция выключена. Не меняй, но отметь в отчёте:
  проверка 3 в этом случае покажет старое время.
- `COACH_BESTOFN`: если задана `1`/`true`, вопросы с позицией на доске идут режимом «лучший из двух»: модель пишет два ответа, судья выбирает один, и он приходит целиком через 3–5 с, без первой фразы, примерно вдвое дороже. Не меняй, но выпиши значение в отчёт (строкой `COACH_BESTOFN=…`).
- `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` / `STOCKFISH_PATH` уже должны быть. Если какой-то нет,
  отметь в отчёте, не придумывай значения.
- Новое в 05.10 (по желанию): `ENGINE_API_URL` и `ENGINE_API_TOKEN` — сервер анализа вместо локального
  Stockfish, см. ниже; `COACH_MOVE_VERIFY_PER_TURN` теперь по умолчанию 4.
- Новое в 04.10 (ничего задавать не нужно, по умолчанию включено): `COACH_HYPOTHETICAL_NOTE` (идея ученика
  на доске, `0` выключает), `COACH_HYPOTHETICAL_MOVETIME_MS` (300), `COACH_MOVE_VERIFY` (проверка
  рекомендации движком, `0` выключает), `COACH_MOVE_VERIFY_MOVETIME_MS` (300), `COACH_MOVE_VERIFY_CP` (150 —
  порог потери в сотых пешки), `COACH_MOVE_VERIFY_PER_TURN` (2). Если какая-то из них уже есть в `.env`,
  выпиши значение в отчёт.
- Новое в 17.11 (обязательных переменных нет): `COACH_REASONING_MANDATORY` — список моделей, которым вместо выключателя
  «раздумий» шлётся самый низкий уровень (по умолчанию `anthropic/claude-sonnet-5.5,anthropic/claude-opus-5.5`; задавать не
  нужно); `ELEVENLABS_API_KEY` — необязательный ключ для озвучки режима «связка», только в подшаге 5а; `COACH_VOICE_MODE` —
  какой голосовой режим сайт включает по умолчанию (`pipeline` — «связка»; нет переменной — Gemini Live), тоже только в
  подшаге 5а. Проверь, что из
  связанного уже задано (печатаются только имена):
  ```bash
  cd /root/hermes-chess && for v in COACH_REASONING_MANDATORY COACH_REASONING_EFFORT COACH_LESSON_LINK ELEVENLABS_API_KEY COACH_VOICE_MODE \
      COACH_TTS_MODEL COACH_TTS_VOICE COACH_TTS_MODEL_KK COACH_TTS_VOICE_KK COACH_MODEL_DEFAULT COACH_MODEL_FAST \
      COACH_MODEL_ANALYSIS COACH_MODEL_DEEP COACH_MODEL_UTILITY COACH_MODEL_FALLBACK COACH_MODEL_QUICK; do
    grep -q "^$v=" .env && echo "$v: задана" || echo "$v: нет"; done
  ```
  Ничего из этого здесь не добавляй и не меняй; что задано — выпиши в отчёт (у `ELEVENLABS_API_KEY` — только «задана»,
  значения остальных можно). Модель и голос — в подшаге 5а ниже.
- Новое в 11.11 (ничего задавать не нужно): новых переменных нет; два новых имени детекторов для уже существующих
  `COACH_DETECTORS_OFF` / `COACH_DETECTORS_SHADOW` — `unshown_board_voice` (по умолчанию включён) и `unshown_board` (по
  умолчанию только запись в лог). Проверь, не заданы ли эти списки: `cd /root/hermes-chess && grep -E
  "^COACH_DETECTORS_(OFF|SHADOW)=" .env || echo "не заданы"` — выпиши в отчёт, не меняй.
- Новое в 10.11 (ничего задавать не нужно): `COACH_REVIEW_BOARD`, `COACH_REVIEW_NO_RESCAN`, `COACH_PRECOMPUTE_PLAN` (все по
  умолчанию `1`). Проверь, не заданы ли они и общий выключатель фонового расчёта:
  ```bash
  cd /root/hermes-chess && for v in COACH_REVIEW_BOARD COACH_REVIEW_NO_RESCAN COACH_PRECOMPUTE_PLAN COACH_PRECOMPUTE COACH_REVIEW_PRESTEP COACH_REVIEW_WAIT_MS ENGINE_API_URL; do
    grep -q "^$v=" .env && echo "$v: задана" || echo "$v: нет"; done
  ```
  Не добавляй их в `.env`; если какая-то задана — выпиши значение в отчёт.
- Новое в 06.11 (ничего задавать не нужно): `COACH_STUDENT_SIDE` (`off | shadow | on`, по умолчанию `shadow` — только событие
  `student_side`), `STOCKFISH_EXACT_MAX_MS` (8000), `COACH_VOICE_CHECK_BUDGET_MS` (3500); у `STOCKFISH_MAX_MS` новый смысл (только
  расчёты без собственного срока). Проверь, не заданы ли они уже:
  ```bash
  cd /root/hermes-chess && for v in STOCKFISH_MAX_MS STOCKFISH_EXACT_MAX_MS COACH_VOICE_CHECK_BUDGET_MS COACH_STUDENT_SIDE COACH_LOADED_GAME_CHECK STOCKFISH_THREADS; do
    grep -q "^$v=" .env && echo "$v: задана" || echo "$v: нет"; done
  ```
  Не добавляй их в `.env`; если какая-то задана — выпиши значение в отчёт (`COACH_LOADED_GAME_CHECK=on` не оставляй без
  вопроса человеку: в 06.11 она режет часть верных фраз).
- Новое в 04.11 (ничего задавать не нужно): `COACH_DB_CLAIM_CHECK` и `COACH_LOADED_GAME_CHECK` — проверки фраз про базу
  партий и про ходы загруженной партии, `off | shadow | on`, по умолчанию `shadow` (только событие `db_check` в логе, ничего
  не вырезается). Не добавляй их в `.env`; если какая-то уже есть — выпиши значение в отчёт.

### 5а. Модель и голос (по решению Асана)

Отдельный подшаг: он меняет не код, а то, какая модель отвечает ученику, каким голосом говорит режим «связка» и какой
голосовой режим сайт включает ученикам. Остальное обновление от него не зависит.

- Подшаг уже выполнен 17.11 — в `.env` есть три строки `COACH_MODEL_…=openai/gpt-6.1-terra`, строки `COACH_TTS_…` и
  `COACH_VOICE_MODE=pipeline`: ничего в нём не делай и ни о чём не спрашивай, в отчёте напиши «5а: выполнен 17.11, без
  изменений» (строку с моделями уровней из части 1 сними для отчёта — она только читает). Проверить одной командой:
  ```bash
  cd /root/hermes-chess && grep -cE '^(COACH_MODEL_(FAST|ANALYSIS|UTILITY)=openai/gpt-6\.1-terra|COACH_VOICE_MODE=pipeline|COACH_TTS_MODEL=elevenlabs/)' .env
  ```
  → `5` — подшаг выполнен целиком.
- В сообщении, с которым пришёл этот файл, сказано «подшаг 5а пропустить» — ничего в нём не меняй, в отчёте напиши
  «5а: пропущен по указанию» (строку с моделями уровней из части 1 всё равно сними для отчёта — она только читает).
- Иначе выполни часть 1 (модель). Части 2 (голос) и 3 (режим «связка» для всех) — **только если вместе с файлом передан
  ключ ElevenLabs**; ключа нет — части 2 и 3 не выполняй вовсе и в отчёте напиши «голос: ключ не передан, не менялся;
  режим: live».

**Часть 1. Основная модель тренера — `openai/gpt-6.1-terra`.**

Модели уровней записаны в `profiles/chess-coach/config.yaml` (`model_tiers`); переменная `COACH_MODEL_<УРОВЕНЬ>` в `.env`
перекрывает уровень без выкладки (`src/config.py`, `get_model_config`). Задаются три переменные:

| Переменная | Что идёт через этот уровень | Сейчас |
|---|---|---|
| `COACH_MODEL_FAST` | всё, что спрашивает ученик (позиции, задачи, дебюты, советы); она же пишет первую короткую реакцию, пока не задана `COACH_MODEL_QUICK` | `deepseek/deepseek-v4.1-flash` |
| `COACH_MODEL_ANALYSIS` | вопросы, которые маршрутизатор относит к анализу | `deepseek/deepseek-v4.1-flash` |
| `COACH_MODEL_UTILITY` | служебные вызовы: судья режима «лучший из двух», записи памяти | `deepseek/deepseek-v4.1-flash` |

Разбор партий (`deep`) и запасная модель (`fallback`) остаются `google/gemini-3.8-flash` — их не трогай.

Что известно по замеру 15–16.11: на 54 трудных вопросах `openai/gpt-6.1-terra` дала 51–52 верных ответа против 38–40 у
`deepseek/deepseek-v4.1-flash`; стоит около $0,008 за ответ против $0,0015; ответ начинается примерно через 2,9 с против
1,4 с. Ключ OpenRouter тот же, поэтому за остатком нужно следить: остаток из шага 3 выпиши в отчёт рядом с этим подшагом, а
если он меньше $10 — напиши об этом в «Что нужно от людей».

Сначала посмотри, что уже задано и есть ли модель в каталоге OpenRouter (запрос к каталогу бесплатный и без ключа):

```bash
cd /root/hermes-chess && for v in COACH_MODEL_DEFAULT COACH_MODEL_FAST COACH_MODEL_ANALYSIS COACH_MODEL_DEEP COACH_MODEL_UTILITY COACH_MODEL_FALLBACK COACH_MODEL_QUICK; do
  grep -q "^$v=" .env && echo "$v: задана — $(grep "^$v=" .env | tail -1 | cut -d= -f2-)" || echo "$v: нет"; done
curl -s --max-time 20 https://openrouter.ai/api/v1/models | python3 -c 'import sys,json; ids={m["id"] for m in json.load(sys.stdin)["data"]}; print("openai/gpt-6.1-terra в каталоге OpenRouter:", "openai/gpt-6.1-terra" in ids)'
```

- `COACH_MODEL_FAST`, `COACH_MODEL_ANALYSIS` или `COACH_MODEL_UTILITY` уже заданы (любым значением): строки не меняй
  (правило «только добавлять»), часть 1 не выполняй, выпиши значения в отчёт и спроси человека.
- Каталог ответил `False` или не ответил: часть 1 не выполняй, напиши об этом в отчёте.

Добавь три строки (работающий процесс при этом не трогается, он подхватит их на шаге 8):

```bash
cd /root/hermes-chess && { [ -z "$(tail -c1 .env)" ] || echo >> .env; } \
  && printf '%s\n' 'COACH_MODEL_FAST=openai/gpt-6.1-terra' 'COACH_MODEL_ANALYSIS=openai/gpt-6.1-terra' 'COACH_MODEL_UTILITY=openai/gpt-6.1-terra' >> .env \
  && echo "модель: три переменные добавлены"
```

Какую модель сервер прочитает для каждого уровня (без модели и без сети; запусти и тогда, когда часть 1 пропущена, — строка
идёт в отчёт):

```bash
cd /root/hermes-chess && .venv/bin/python -c "
from src.config import get_model_config, quick_model, utility_model
t = get_model_config()['tiers']
print('fast:', t.get('fast'), '| analysis:', t.get('analysis'), '| utility:', utility_model(), '| deep:', t.get('deep'), '| fallback:', t.get('fallback'), '| первая реакция:', quick_model())"
```

→ после части 1: `fast: openai/gpt-6.1-terra | analysis: openai/gpt-6.1-terra | utility: openai/gpt-6.1-terra | deep:
google/gemini-3.8-flash | fallback: google/gemini-3.8-flash | первая реакция: openai/gpt-6.1-terra`; без неё на местах первых
трёх и последнего — `deepseek/deepseek-v4.1-flash`.

После шага 8 и проверок 3–6 шага 9 убедись, что отвечает именно она:

```bash
pm2 logs hermes-chess --lines 400 --nostream | grep 'turn timings' | tail -3
```

В строках ходов с `"tier": "fast"` должно быть `"model": "openai/gpt-6.1-terra"` — это модель, которая на самом деле написала
ответ. Если там `google/gemini-3.8-flash`, ход ушёл на запасную модель: пришли человеку эти строки и последние 80 строк
`pm2 logs hermes-chess --nostream`. С этой моделью времена проверок 4–7 шага 9 будут на 1–3 с больше прежних (на замере
16.11 весь ответ — обычно 3–7 с); нормы таблицы остаются. В таблице цен Hermes (`src/model_prices.py`) этой модели нет:
расход в учёте Hermes считается по цене по умолчанию, в логе один раз появится строка `model_prices: no price for
'openai/gpt-6.1-terra', using DEFAULT_PRICE` — это не ошибка; настоящий расход смотреть на OpenRouter.

Вернуть прежнюю модель: убрать эти три строки из `.env` и `pm2 restart hermes-chess` (команда — в разделе «Откат»).

**Часть 2. Голос режима «связка» — ElevenLabs (только с ключом от Асана).**

Касается только режима «связка» на сайте: там ответ тренера озвучивает Hermes (`src/voice_tts.py`). Обычный
голосовой режим (Gemini Live) эти переменные не читает и не меняется.

**Без ключа ElevenLabs четыре переменные `COACH_TTS_…` задавать НЕЛЬЗЯ.** Имя модели `elevenlabs/eleven_v4_turbo` без ключа
уходит в OpenRouter, где такой модели нет, — озвучка «связки» перестанет работать (ответ 502 вместо звука). Поэтому либо все
пять строк, либо ни одной:

```
ELEVENLABS_API_KEY=<ключ передаст Асан>
COACH_TTS_MODEL=elevenlabs/eleven_v4_turbo
COACH_TTS_VOICE=bIHbv24MWmeRgasZH58o
COACH_TTS_MODEL_KK=elevenlabs/eleven_v4_turbo
COACH_TTS_VOICE_KK=bIHbv24MWmeRgasZH58o
```

Посмотри, что уже задано (печатаются только имена):

```bash
cd /root/hermes-chess && for v in ELEVENLABS_API_KEY COACH_TTS_MODEL COACH_TTS_VOICE COACH_TTS_MODEL_KK COACH_TTS_VOICE_KK; do
  grep -q "^$v=" .env && echo "$v: задана" || echo "$v: нет"; done
```

Если какая-то из пяти уже задана — ничего не меняй, выпиши имена в отчёт и спроси человека. Иначе впиши в `.env` строку
`ELEVENLABS_API_KEY=…` сам (значение — из сообщения, на место `<ключ передаст Асан>`; в чат, в вывод команд и в отчёт ключ
не печатай), потом добавь остальные четыре командой — она сначала проверяет, что ключ на месте:

```bash
cd /root/hermes-chess && grep -q '^ELEVENLABS_API_KEY=.' .env \
  && { [ -z "$(tail -c1 .env)" ] || echo >> .env; } \
  && printf '%s\n' 'COACH_TTS_MODEL=elevenlabs/eleven_v4_turbo' 'COACH_TTS_VOICE=bIHbv24MWmeRgasZH58o' \
     'COACH_TTS_MODEL_KK=elevenlabs/eleven_v4_turbo' 'COACH_TTS_VOICE_KK=bIHbv24MWmeRgasZH58o' >> .env \
  && echo "голос: четыре переменные добавлены" || echo "КЛЮЧА НЕТ — переменные голоса не добавлены"
```

Без сети настройку показывает хвост проверки 80: `сейчас в .env: {'ru': ('elevenlabs/eleven_v4_turbo',
'bIHbv24MWmeRgasZH58o'), 'kk': ('elevenlabs/eleven_v4_turbo', 'bIHbv24MWmeRgasZH58o'), 'ключ ElevenLabs': True}`.

Какой голос отвечает на самом деле — после шага 8, по заголовку ответа `X-Tts-Model` (два коротких платных запроса озвучки,
доли цента; запускай, только если часть 2 выполнена):

```bash
for L in ru kk; do curl -s -o /dev/null -D - --max-time 30 -X POST localhost:8642/api/coach/voice/tts -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"text":"Хороший ход.","locale":"'$L'"}' | tr -d '\r' | grep -iE '^HTTP|^x-tts-model|^x-sample-rate' | tr '\n' ' '; echo "($L)"; done
```

→ `HTTP/1.1 200 OK x-sample-rate: 24000 x-tts-model: elevenlabs/eleven_v4_turbo (ru)` и такая же строка с `(kk)`. Если в
заголовке `google/gemini-3.8-flash-tts` — говорит запасной голос. Причину покажет
`pm2 logs hermes-chess --lines 80 --nostream | grep 'voice tts'`: строки `voice tts: upstream <код> …` и `voice tts:
ElevenLabs did not read the chunk …` значат, что ElevenLabs отказал (401 — ключ неверный или кончилась квота бесплатного
тарифа, 429 — слишком часто): пришли эти строки человеку. Таких строк нет — переменные не прочитаны (процесс не
перезапущен или строки с опечаткой). «Связка» при этом не молчит: кусок читает запасной голос (проверка 82), так что
убирать переменные срочно не нужно. `HTTP/1.1 502` бывает, только если отказали оба голоса; тогда пришли человеку последние
80 строк лога.

**Часть 3. Голосовой режим «связка» для всех учеников — `COACH_VOICE_MODE=pipeline` (только после части 2).**

Сейчас кнопка микрофона на странице тренера включает Gemini Live (модель Google слушает и говорит сама). С этой строкой сайт
включает «связку»: слова ученика распознаются, идут текстовому тренеру (модель из части 1, все его проверки и инструменты),
ответ читается вслух голосом из части 2. Сайт спрашивает режим у сервера при открытии страницы, выкладывать сайт не нужно.

Выполняй часть 3, только если часть 2 выполнена. Посмотри, не задана ли переменная:

```bash
cd /root/hermes-chess && { grep -q '^COACH_VOICE_MODE=' .env && echo "COACH_VOICE_MODE: задана — $(grep '^COACH_VOICE_MODE=' .env | tail -1 | cut -d= -f2-)" || echo "COACH_VOICE_MODE: нет"; }
```

Задана — не меняй, выпиши значение в отчёт. Нет — добавь (команда сначала проверяет, что голос из части 2 на месте):

```bash
cd /root/hermes-chess && grep -q '^ELEVENLABS_API_KEY=.' .env && grep -q '^COACH_TTS_MODEL=elevenlabs/' .env \
  && { [ -z "$(tail -c1 .env)" ] || echo >> .env; } && echo 'COACH_VOICE_MODE=pipeline' >> .env \
  && echo "режим: COACH_VOICE_MODE=pipeline добавлена" || echo "ГОЛОС НЕ НАСТРОЕН — режим не менялся"
```

После шага 8 (бесплатно, без модели):

```bash
curl -s --max-time 10 -H 'X-User-Id: deploy-check' localhost:8642/api/coach/voice/mode; echo
curl -s --max-time 10 -H 'X-User-Id: deploy-check' localhost:8642/api/coach/daily-plan | grep -o '"warmup": *true' | head -1
```

→ `{"mode":"pipeline"}` (без части 3 — `{"mode":"live"}`) и `"warmup":true`. Проверь часть 2 заголовком `X-Tts-Model`
(команда выше): если там не `elevenlabs/eleven_v4_turbo`, а запасной голос, режим всё равно работает, но первый звук ответа
приходит примерно на 3 с позже — напиши об этом человеку в «Что нужно от людей».

Вернуть Gemini Live всем ученикам: убрать строку `COACH_VOICE_MODE=pipeline` и `pm2 restart hermes-chess` (раздел «Откат»);
сайт переключится сам при следующем открытии страницы тренера.

### 5б. Голос тренера — мужской «Will» (18.11-4, по решению Асана)

Это единственное место, где правило «строки `.env` только добавлять» нарушается сознательно: меняются значения двух
строк, которые подшаг 5а добавил 17.11. Сначала посмотри, что стоит сейчас (ключ не печатается):

```bash
cd /root/hermes-chess && for v in COACH_TTS_MODEL COACH_TTS_VOICE COACH_TTS_MODEL_KK COACH_TTS_VOICE_KK; do
  grep -q "^$v=" .env && echo "$v=$(grep "^$v=" .env | tail -1 | cut -d= -f2-)" || echo "$v: нет"; done
```

- Обе строки голоса равны `EXAVITQu4vr4xnSDxMaL` (женский «Sarah», так их поставили 17.11) — замени их командой ниже.
- Строк голоса нет (подшаг 5а не выполнялся, ключа ElevenLabs нет) — 5б не выполняй, в отчёте «5б: голос ElevenLabs не
  включён». Запасной голос и так станет мужским после шага 4.
- Там другое значение — ничего не меняй, выпиши его в отчёт и спроси человека.

```bash
cd /root/hermes-chess && cp .env /root/hermes-update/env-before-5b && chmod 600 /root/hermes-update/env-before-5b \
  && sed -i -E 's/^(COACH_TTS_VOICE(_KK)?)=EXAVITQu4vr4xnSDxMaL$/\1=bIHbv24MWmeRgasZH58o/' .env \
  && grep -E '^COACH_TTS_VOICE(_KK)?=' .env
```

→ `COACH_TTS_VOICE=bIHbv24MWmeRgasZH58o` и `COACH_TTS_VOICE_KK=bIHbv24MWmeRgasZH58o`. Процесс подхватит их на шаге 8.
Вернуть прежний голос: `cp /root/hermes-update/env-before-5b /root/hermes-chess/.env && pm2 restart hermes-chess`.

## Шаг 6. Миграции Supabase

Файлы в `/root/hermes-update/chess-ultimate-app/hermes/migrations/`, применять по порядку:

1. `016_token_usage_turn_cache.sql` — поля учёта расходов;
2. `017_usage_views.sql` — представления для отчётов по расходам;
3. `018_coach_boards.sql` — сохранение досок и сессий тренера;
4. `019_kb_topics.sql` — зеркало базы тем для сайта (необязательно, но безвредно);
5. `020_coach_session_state.sql` — одна колонка `coach_sessions.coach_state`: учёт задач, очередь и разминка
   переживают перезапуск Hermes (версия 30.11; необязательно — без неё всё работает, как раньше, в памяти).

Все пять идемпотентны (`IF NOT EXISTS` / `CREATE OR REPLACE`), повторный запуск ничего не ломает. Если сервер уже на
28.11, нужна только пятая:

```bash
psql "$DB_URL" -v ON_ERROR_STOP=1 -f /root/hermes-update/chess-ultimate-app/hermes/migrations/020_coach_session_state.sql
```

- Если на сервере есть `psql` и строка подключения к Postgres этого проекта Supabase:
  ```bash
  for f in 016_token_usage_turn_cache 017_usage_views 018_coach_boards 019_kb_topics 020_coach_session_state; do
    psql "$DB_URL" -v ON_ERROR_STOP=1 -f /root/hermes-update/chess-ultimate-app/hermes/migrations/$f.sql || break; done
  ```
- Если доступа к базе нет, это **не** СТОП. Hermes работает и без миграций, только доски не
  переживают перезапуск сервиса. В отчёте попроси человека вставить эти файлы по порядку
  в Supabase → SQL Editor (для сервера на 28.11 — одну строку из `020_coach_session_state.sql`).

## Шаг 7. База задач Lichess

Если `/root/hermes-chess/data/puzzles.db` уже есть и больше 1 ГБ, пропусти шаг.

```bash
cd /root/hermes-update
curl -LO https://database.lichess.org/lichess_db_puzzle.csv.zst
cd /root/hermes-chess
nohup .venv/bin/python scripts/import_puzzles.py /root/hermes-update/lichess_db_puzzle.csv.zst \
  > /root/hermes-update/puzzles.log 2>&1 &
```

Сборка идёт 5–10 минут и работает, пока крутится старый процесс. Жди, пока в
`/root/hermes-update/puzzles.log` не появится итог, потом проверь `ls -lh data/puzzles.db`
(около 1,8–2 ГБ). Скрипту нужен `zstd`: Python-пакет `zstandard` или утилита `zstd`. Если нет
ни того, ни другого, поставь утилиту: `apt-get install -y zstd`. Это системная утилита, правило
про Python-зависимости на неё не распространяется.

Если сборка упала, это не СТОП. Тренер без базы ответит на «дай задачу», что база не установлена.
Отметь в отчёте и продолжай.

## Шаг 8. Перезапуск

```bash
pm2 restart hermes-chess && sleep 10
pm2 logs hermes-chess --lines 80 --nostream
```

Если в логах `Traceback` на старте или процесс в статусе `errored`: сделай «Откат», потом **СТОП**
с текстом ошибки. Отдельный случай: ошибка про `persist_session`. Она значит, что `hermes-agent`
на сервере старее нужного. Откати и напиши об этом: нужна git-версия
`git+https://github.com/NousResearch/hermes-agent@d58b305`. Ставить её без согласия человека нельзя.

## Шаг 9. Проверка

```bash
cd /root/hermes-update
# 1. здоровье
curl -s localhost:8642/health; echo
# 2. API досок (в старой версии 404)
SID=$(curl -s -X POST localhost:8642/api/coach/sessions -H 'X-User-Id: deploy-check' \
  -H 'Content-Type: application/json' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])')
echo "$SID" > sid-after
curl -s -o /dev/null -w 'boards: HTTP %{http_code}\n' localhost:8642/api/coach/sessions/$SID/boards -H 'X-User-Id: deploy-check'
# 3. «Привет»
curl -sN --max-time 60 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Привет","locale":"ru","session_id":"'"$SID"'"}' \
  -o hello.sse -w 'Привет ПОСЛЕ обновления: %{time_total} с\n'
# 4. пример из базы тем / урока
curl -sN --max-time 180 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Покажи на доске пример связки","locale":"ru","session_id":"'"$SID"'"}' \
  -o pin.sse -w 'пример связки: %{time_total} с\n'
# 5. задача (если собрана база)
curl -sN --max-time 180 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Дай задачу на вилку","locale":"ru","session_id":"'"$SID"'"}' \
  -o puzzle.sse -w 'задача: %{time_total} с\n'
# 6. скорость ответа по позиции — как на сайте: позиция посчитана заранее
FEN='r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
curl -s -o /dev/null -w 'анализ позиции заранее: HTTP %{http_code}, %{time_total} с\n' -X POST localhost:8642/api/coach/voice/engine-note \
  -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"fen":"'"$FEN"'"}'
curl -sN --max-time 60 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Какой здесь лучший ход?","locale":"ru","fen":"'"$FEN"'","session_id":"'"$SID"'"}' \
  -o move.sse -w 'лучший ход, весь ответ: %{time_total} с\n'
# 7. разбор партии (идёт через Gemini 3.8)
PGN='1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0'
python3 -c 'import json,sys; print(json.dumps({"message":"Разбери мою партию, я играл чёрными. Где я ошибся?\n\n"+sys.argv[1],"locale":"ru","session_id":sys.argv[2]}))' "$PGN" "$SID" > review.json
curl -sN --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d @review.json \
  -o review.sse -w 'разбор партии, весь ответ: %{time_total} с\n'
# 8. факты и название дебюта в строке движка (испанская партия после 3...Nf6 4.O-O)
curl -s -X POST localhost:8642/api/coach/voice/engine-note -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"fen":"r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4"}' \
  | python3 -c 'import sys,json; n=json.load(sys.stdin).get("note",""); print("Opening:", "ЕСТЬ" if "Opening (ECO book)" in n else "НЕТ", "| Facts:", "ЕСТЬ" if "Facts (verified" in n else "НЕТ"); print(n[:400])'
# 9. замеры скорости ходов в логах
pm2 logs hermes-chess --lines 200 --nostream | grep 'turn timings' | tail -3
# 10. прогрев после перезапуска
pm2 logs hermes-chess --lines 400 --nostream | grep 'warm-up done' | tail -1
# 11. дебют по названию: линия жареной печени должна встать на доску, в ответе — 5...Na5 (или Кa5)
curl -sN --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Как играть чёрными против жареной печени?","locale":"ru","session_id":"'"$SID"'"}' \
  -o liver.sse -w 'жареная печень: %{time_total} с\n'
grep -c '"load_pgn"' liver.sse   # ожидание: 1 и больше (линия поставлена на доску)
python3 -c "import json,re; t=''.join(json.loads(l[6:]).get('delta','') for l in open('liver.sse') if l.startswith('data: ')); print(t); print('ЗАЩИТА НАЗВАНА' if re.search(r'Na5|Кa5|Bc5|Сc5', t) else 'ЗАЩИТЫ НЕТ')"
# 12а. уроки сайта читаются (раньше — «Supabase unavailable»)
curl -s -X POST localhost:8642/api/coach/tool/get_learning_path -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"args":{}}' | head -c 400; echo
#     ожидание: JSON с курсами (courses…), НЕ "error"; если error — в pm2 logs строка «Supabase rejected the query on …» с причиной
# 12б. замер стадий: на трёх обычных ходах session < 10 мс, agent ≈ prompt
pm2 logs hermes-chess --lines 200 --nostream | grep 'turn timings' | tail -3
# 14. правила позиции в строке движка: рокировка через битое поле f1 и ничья по таблицам
curl -s -X POST localhost:8642/api/coach/voice/engine-note -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"fen":"r2qk2r/ppp2ppp/2np1n2/4p3/2b1P3/2N2N2/PPP2PPP/R1BQK2R w KQkq - 0 8"}' \
  | python3 -c 'import sys,json; n=json.load(sys.stdin).get("note",""); print("Рокировка:", "ЕСТЬ" if "short castling (O-O) is NOT possible" in n else "НЕТ")'
curl -s -X POST localhost:8642/api/coach/voice/engine-note -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"fen":"7k/8/8/7P/4K3/8/4B3/8 w - - 0 1"}' \
  | python3 -c 'import sys,json; n=json.load(sys.stdin).get("note",""); print("Таблицы:", "ЕСТЬ" if "tablebase" in n and "DRAW" in n else "НЕТ (нет доступа к tablebase.lichess.ovh?)")'
# 15. вопрос о рокировке: ответ «нельзя», причина — поле f1 под слоном c4
curl -sN --max-time 60 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Можно мне сейчас рокироваться в короткую?","locale":"ru","fen":"r2qk2r/ppp2ppp/2np1n2/4p3/2b1P3/2N2N2/PPP2PPP/R1BQK2R w KQkq - 0 8","session_id":"'"$SID"'"}' \
  -o castle.sse -w 'рокировка: %{time_total} с\n'
python3 -c "import json; t=''.join(json.loads(l[6:]).get('delta','') for l in open('castle.sse') if l.startswith('data: ')); print(t)"
# 16. урок сайта по названию темы: в результате должен быть модуль «Ловля фигуры»
curl -s -X POST localhost:8642/api/coach/tool/get_topic -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"args":{"topic":"Ловля фигуры"}}' \
  | python3 -c 'import sys,json; r=json.load(sys.stdin).get("result",{}); print([l.get("module") for l in r.get("site_lessons",[])][:2])'
# 17. голос (07.10): «сыграть ферзь b6» — ход, вердикт «пат»; фраза «тогда пат, и это ничья» про этот ход не считается ошибкой
curl -s -X POST localhost:8642/api/coach/voice/idea -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"text":"Хочу сыграть ферзь b6, чтобы запереть короля. Хорошо?","fen":"k7/8/3Q4/8/8/8/8/2K5 w - - 0 1"}' \
  | python3 -c 'import sys,json; print("Идея:", (json.load(sys.stdin).get("verdict") or {}).get("kind"))'
curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"text":"Слушай, ферзь на b6 — звучит логично, но тогда королю некуда двигаться, получается пат, и это ничья.","fen":"k7/8/3Q4/8/8/8/8/2K5 w - - 0 1","question":"Хочу сыграть ферзь b6, чтобы запереть короля. Хорошо?"}'; echo
# 18. (07.10-2) строка движка для эндшпиля с таблицами укладывается в 2,5 с; «так что это сразу ничья» после хода-пата не ошибка
curl -s -o /dev/null -w 'строка движка (эндшпиль): %{time_total} с\n' -X POST localhost:8642/api/coach/voice/engine-note \
  -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{"fen":"7k/8/8/7P/2K5/8/5B2/8 w - - 0 1"}'
curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"text":"У чёрного короля нет ходов, а шаха нет, так что это сразу ничья.","fen":"k7/8/3Q4/8/8/8/8/2K5 w - - 0 1","question":"Хочу сыграть ферзь b6, чтобы запереть короля. Хорошо?"}'; echo
# 22. (09.10) «чёрные бьют Bxc5» после Се3 — ход белых: проверка должна вернуть замечание (issues не пустой)
curl -s -X POST localhost:8642/api/coach/voice/check -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"text":"После Се3 чёрные просто бьют Сxc5 — и ты теряешь слона.","fen":"r1bqk2r/2pn1pp1/2pp4/p1b2P1p/4P3/2NB4/PPP3PP/R1BQ1R1K w kq - 0 1","question":"Что если я пойду Се3?"}'; echo
# 23. (09.10-2) кнопка «Дай мне тактическую задачу» на начальной доске: задача встаёт на доску — ожидание «задача на доске: True»
curl -s -N --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"message":"Дай мне тактическую задачу","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","locale":"ru"}' \
  | python3 -c 'import sys,json; L=[json.loads(l[5:]) for l in sys.stdin if l.startswith("data:")]; print("задача на доске:", any(a.get("type")=="set_puzzle" for d in L for a in (d.get("board_actions") or [])))'
# 24. (09.10-3) просьба о задаче другими словами на позиции ученика: задача встаёт на доску — ожидание «задача на доске: True»
curl -s -N --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"message":"Есть задачка на мат в два?","fen":"r2q1rk1/pp2bppp/4bn2/3P4/8/2N2N2/PP2BPPP/R2Q1RK1 b - - 0 12","locale":"ru"}' \
  | python3 -c 'import sys,json; L=[json.loads(l[5:]) for l in sys.stdin if l.startswith("data:")]; print("задача на доске:", any(a.get("type")=="set_puzzle" for d in L for a in (d.get("board_actions") or [])))'
# 25. (12.10) партия словами: «давай сыграем» начинает партию, «е4» в ней играется — ожидание «старт: True, ходы: ['e4', …]»
python3 - <<'PY'
import json, urllib.request
def chat(msg, fen, sid=None, bid=None):
    body = json.dumps({"message": msg, "fen": fen, "locale": "ru", "session_id": sid, "board_id": bid}).encode()
    req = urllib.request.Request("http://localhost:8642/api/coach/chat", body, {"Content-Type": "application/json", "X-User-Id": "deploy-check"})
    frames = [json.loads(l[5:]) for l in urllib.request.urlopen(req, timeout=180).read().decode().splitlines() if l.startswith("data:")]
    games = [a["game"] for f in frames for a in (f.get("board_actions") or []) if a.get("type") == "game"]
    return games, next((f["session_id"] for f in frames if f.get("done")), sid)
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
games, sid = chat("Спорим, я тебя обыграю? Давай сыграем партию, я за белых.", START)
print("старт:", bool(games))
games2, _ = chat("е4", games[0]["fen"], sid, games[0]["board_id"]) if games else ([], None)
print("ходы:", games2[0]["moves"] if games2 else None)
PY
# 26. (12.10) голосовой вызов инструмента идёт в сессии ученика и под замком доски по его словам — ожидание «shown: False»
SID26=$(curl -s -X POST localhost:8642/api/coach/sessions -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' -d '{}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])')
BID26=$(curl -s localhost:8642/api/coach/sessions/$SID26/boards -H 'X-User-Id: deploy-check' | python3 -c 'import sys,json; print(json.load(sys.stdin)["active_board_id"])')
curl -s -o /dev/null -X PATCH localhost:8642/api/coach/sessions/$SID26/boards/$BID26 -H 'X-User-Id: deploy-check' -H 'Content-Type: application/json' -d '{"fen":"r2q1rk1/pp2bppp/4bn2/3P4/8/2N2N2/PP2BPPP/R2Q1RK1 b - - 0 12"}'
curl -s -X POST localhost:8642/api/coach/tool/board_control -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"args":{"action_type":"set_fen","fen":"8/8/8/8/8/8/8/K6k w - - 0 1"},"session_id":"'"$SID26"'","utterance":"Как здесь выиграть?"}' \
  | python3 -c 'import sys,json; print("shown:", json.load(sys.stdin).get("result",{}).get("shown"))'
# 30. (16.10) одно понимание просьб: «Дай мне тактическую задачу» — задача, «почему здесь связка» — вопрос о доске — ожидание «puzzle board»
for T in "Дай мне тактическую задачу" "почему здесь связка"; do
  curl -s -X POST localhost:8642/api/coach/voice/intent -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
    -d "{\"text\":\"$T\",\"fen\":\"r2q1rk1/pp2bppp/4bn2/3P4/8/2N2N2/PP2BPPP/R2Q1RK1 b - - 0 12\"}" \
    | python3 -c 'import sys,json; print(json.load(sys.stdin).get("kind"), end=" ")'
done; echo
# 29. (15.10) ход в партии, сказанный голосом: «Хорошо, слон c4» и «слон си четыре» играются — ожидание «ходы: ['e4', …, 'Bc4', …]» дважды
python3 - <<'PY'
import json, urllib.request
H = "http://localhost:8642"; U = {"Content-Type": "application/json", "X-User-Id": "deploy-check"}
def post(path, body):
    return json.loads(urllib.request.urlopen(urllib.request.Request(H + path, json.dumps(body).encode(), U), timeout=60).read())
for said in ("Хорошо, слон c4", "слон си четыре"):
    sid = post("/api/coach/sessions", {})["id"]
    post("/api/coach/tool/start_game", {"args": {"color": "white"}, "session_id": sid})
    post("/api/coach/tool/make_game_move", {"args": {"move": "e4"}, "session_id": sid, "utterance": "е4"})
    res = post("/api/coach/tool/make_game_move", {"args": {"said": said}, "session_id": sid, "utterance": said}).get("result") or {}
    print("ходы:", next((a["game"]["moves"] for a in res.get("board_actions", []) if a.get("type") == "game"), res.get("error")))
PY
# 27. (13.10) кнопки партии словами: «Сдаюсь» заканчивает партию — ожидание «итог: finished resign»
python3 - <<'PY'
import json, urllib.request
def chat(msg, fen, sid=None):
    body = json.dumps({"message": msg, "fen": fen, "locale": "ru", "session_id": sid}).encode()
    req = urllib.request.Request("http://localhost:8642/api/coach/chat", body, {"Content-Type": "application/json", "X-User-Id": "deploy-check"})
    frames = [json.loads(l[5:]) for l in urllib.request.urlopen(req, timeout=180).read().decode().splitlines() if l.startswith("data:")]
    games = [a["game"] for f in frames for a in (f.get("board_actions") or []) if a.get("type") == "game"]
    return games, next((f["session_id"] for f in frames if f.get("done")), sid)
games, sid = chat("Давай сыграем, я белыми", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")
end, _ = chat("Сдаюсь", games[0]["fen"], sid) if games else ([], None)
print("итог:", f'{end[0]["status"]} {end[0]["termination"]}' if end else "партия не изменилась (старая версия)")
PY
# 28. (13.10) пример вилки — настоящая вилка, «соперник» не находит оперную партию — ожидание «вилка: True, опера: None»
cd /root/hermes-chess && HERMES_HOME=/root/hermes-chess/profiles/chess-coach .venv/bin/python -c "
from src.tools.knowledge_topics import get_topic; from src.motifs import shows_motif; from src.famous_games import famous_game
ex = get_topic('вилка')['example']; print('вилка:', shows_motif(ex['fen'], 'fork'), ex.get('source'))
print('опера:', famous_game('у соперника остался только король'))"
# 21. (08.10) знаменитая партия встаёт на доску сразу: в кадрах load_pgn с «Paul Morphy», инструментов поиска партий нет
curl -s -N -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"message":"Покажи оперную партию Морфи","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","locale":"ru"}' \
  | python3 -c 'import sys,json; L=[json.loads(l[5:]) for l in sys.stdin if l.startswith("data:")]; print("доска:", any("Paul Morphy" in (a.get("pgn") or "") for d in L for a in (d.get("board_actions") or [])), "| поиск партий:", [d["tool_call"] for d in L if d.get("tool_call") in ("find_games_by_position","get_game_pgn")])'
# 20. (07.10-2) чат урока отвечает текстом, а не пустотой; в сообщении модели — факты доски (в логах строки "lesson_empty_reply" быть не должно)
curl -s -N -X POST localhost:8642/api/lesson/chat -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"message":"Какой здесь первый ход и почему?","lesson_title":"Двойной удар","locale":"ru","puzzle_context":{"mode":"single","current_board_fen":"8/5p1k/6pp/3q4/4N3/7P/5PP1/6K1 w - - 0 1","current_puzzle":{"fen":"8/5p1k/6pp/3q4/4N3/7P/5PP1/6K1 w - - 0 1","solution_move":"Nf6+"}}}' \
  | python3 -c 'import sys,json; t="".join(json.loads(l[5:]).get("delta","") for l in sys.stdin if l.startswith("data:")); print("ответ:", len(t), "символов —", t[:80].replace(chr(10)," "))'
# 19. (07.10-2) задача урока с «невозможной» рокировкой в FEN: строка движка есть (раньше null), проверка хода без ошибки
curl -s -X POST localhost:8642/api/coach/voice/engine-note -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"fen":"r1q1kb1r/pppn1npp/8/4p1B1/8/1Q6/PPP2PPP/RN2R1K1 w Qkq - 0 1"}' \
  | python3 -c 'import sys,json; d=json.load(sys.stdin); print("строка движка:", "есть" if (d.get("note") or "").strip() else "НЕТ", (d.get("fen") or "")[-14:])'
# 12г. «из этой позиции перейти в…» не трогает доску: в кадрах НЕ должно быть load_pgn
BID=$(curl -s localhost:8642/api/coach/sessions/$SID/boards -H 'X-User-Id: deploy-check' | python3 -c 'import sys,json; print(json.load(sys.stdin)["active_board_id"])')
curl -s -o /dev/null -X PATCH localhost:8642/api/coach/sessions/$SID/boards/$BID -H 'X-User-Id: deploy-check' -H 'Content-Type: application/json' -d '{"pgn":"1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5"}'
curl -sN --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' -H 'X-User-Id: deploy-check' \
  -d '{"message":"как из этой позиции перейти в защиту двух коней?","fen":"r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4","session_id":"'"$SID"'","board_id":"'"$BID"'"}' \
  -o transfer.sse -w 'переход: %{time_total} с\n'
grep -c '"load_pgn"' transfer.sse   # ожидание: 0
# 12в. мысли модели не в ответе: в тексте не должно быть слов «Студент спрашивает», «Нужно ответить», «get_topic», «из блока»
curl -sN --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"Какие планы у белых в испанской партии?","locale":"ru","session_id":"'"$SID"'"}' \
  -o spanish.sse -w 'испанская: %{time_total} с\n'
python3 -c "import json,re; t=''.join(json.loads(l[6:]).get('delta','') for l in open('spanish.sse') if l.startswith('data: ')); print(t); print('МЫСЛИ В ОТВЕТЕ' if re.search(r'Студент спрашивает|Нужно ответить|get_topic|из блока', t) else 'ок')"
# 12. проверка ответов включена: в логах после вопросов появляется строка «answer check» только если модель ошиблась;
#     сама проверка видна по событию — сервер не должен писать ошибок вида "answer check context update failed"
pm2 logs hermes-chess --lines 400 --nostream | grep -c 'answer check' ; echo "(0 — ошибок модели не было; число — сколько предложений заменено)"
# 13. идея ученика на доске (новое в 04.10): ладья на g1 ферзя h4 не атакует, а подставляет мат на f2
curl -sN --max-time 120 -X POST localhost:8642/api/coach/chat -H 'Content-Type: application/json' \
  -H 'X-User-Id: deploy-check' -d '{"message":"а что если поставить ладью на g1?","locale":"ru","session_id":"'"$SID"'","fen":"r1b1k1nr/pppp1ppp/2n5/2b1p3/4P2q/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5"}' \
  -o idea.sse -w 'идея ученика: %{time_total} с\n'
python3 -c "import json,re; t=''.join(json.loads(l[6:]).get('delta','') for l in open('idea.sse') if l.startswith('data: ')); print(t); print('ОК' if re.search(r'f2|мат', t) and not re.search(r'ладья[^.]{0,40}(нападает|атакует|бьёт)[^.]{0,20}ферз', t) else 'ПРОВЕРЬ: должен сказать про мат на f2 и НЕ говорить, что ладья нападает на ферзя')"
```

Разбор ответов (SSE экранирует кириллицу, поэтому читать через Python):

```bash
for f in hello pin puzzle move review; do python3 - $f.sse <<'EOF'
import json, re, sys
keys, text = set(), []
for line in open(sys.argv[1], encoding="utf-8"):
    if line.startswith("data: "):
        d = json.loads(line[6:]); keys |= set(d); text.append(d.get("delta", ""))
body = "".join(text)
engine = "ЕСТЬ" if re.search(r"stockfish|движ[оке]|[+-]\d+[.,]\d", body, re.I) else "нет"
print(f"== {sys.argv[1]}: кадры {sorted(keys)}, служебные [[ в тексте: {'ЕСТЬ' if '[[' in body else 'нет'}, "
      f"движок/цифры оценки в тексте: {engine}, длина {len(body)} знаков")
print(body[:700]); print()
EOF
done
```

| # | Что проверяем | Норма |
|---|---|---|
| 1 | `/health` | `"status":"ok"`, `"stockfish":{"available":true`, `"supabase":{"configured":true` |
| 2 | Доски | `HTTP 200` |
| 3 | «Привет» | меньше 3 с, осмысленное приветствие по-русски |
| 4 | Пример связки | есть кадр `board_actions`, текст объясняет связку и опирается на поставленную позицию |
| 5 | Задача | есть кадр `board_actions`, весь ответ обычно 2–4 с (или честное «база задач не установлена», если шаг 7 пропущен) |
| 6 | Лучший ход | анализ заранее — `HTTP 200`; весь ответ до ~10 с (обычно 2–4); есть кадр `board_actions` со стрелками; служебных `[[` в тексте нет; движок и цифры оценки в тексте — «нет» |
| 7 | Разбор партии | весь ответ до ~20 с (обычно 5–10); есть кадр `board_actions` (партия на доске); текст называет 2–3 конкретные ошибки чёрных с номерами ходов (например, 9...b5 или 15...Nxd7), без «движок оценивает» и цифр |
| 8 | Строка движка | `Opening: ЕСТЬ | Facts: ЕСТЬ`, в тексте «Ruy Lopez» |
| 9 | Замеры в логах | есть строки `turn timings {"turn": …, "answer_first": …, "hedge": …, "total": …}` от проверок 3–7; `hedge` обычно `"primary"` или `null` |
| 10 | Прогрев | строка `warm-up done {"agent": …, "engine": …, "total": …}`, total обычно 2–6 тыс. мс |
| 13 | Идея ученика | весь ответ до ~6 с; текст говорит, что после Rg1 чёрные ставят мат на f2 (или что ферзя надо брать конём), и НЕ утверждает, что ладья с g1 нападает на ферзя; в `pm2 logs` нет строк `hypothetical:` / `verify_recommendation failed` |
| 14 | Правила в строке движка | `Рокировка: ЕСТЬ`, `Таблицы: ЕСТЬ` (если `НЕТ` у таблиц — нет исходящего доступа к `tablebase.lichess.ovh`; тренер работает и без них, но напиши об этом в отчёте) |
| 15 | Рокировка | ответ «нельзя», причина — поле f1 бьёт слон c4; не «можно» и не «не лучший ход» |
| 16 | Урок по теме | `['Ловля фигуры', 'Ловля фигуры']` (или хотя бы первым — «Ловля фигуры») |
| 17 | Голос 07.10 | `Идея: stalemate` и `{"issues":[]}` |
| 18 | 07.10-2 | строка движка обычно 1–2,3 с (не больше 2,5); проверка — `{"issues":[]}` |

Во всех ответах не должно быть кадра `error` и текста «Тренер сейчас недоступен». Если он есть,
смотри `pm2 logs hermes-chess --lines 200 --nostream`: чаще всего это ключ или баланс OpenRouter.

Убери тестовые сессии (404 на второй — не ошибка, старая версия могла её не сохранить):

```bash
cd /root/hermes-update
for s in $(cat sid-after sid-before); do
  curl -s -X DELETE localhost:8642/api/coach/sessions/$s -H 'X-User-Id: deploy-check'; echo; done
```

Если проверки 1–4 не проходят и причину не удаётся убрать без правки кода: «Откат», потом **СТОП**.

## Откат

1. `pm2 stop hermes-chess`
2. `TS=$(cat /root/hermes-update/backup-ts)`
3. `tar -xzf /root/hermes-backup-$TS.tgz -C /root/hermes-chess` (возвращает старый код, `.env` и `config.yaml`;
   новые файлы, добавленные при обновлении, остаются, старый код их не использует)
4. `pm2 restart hermes-chess && sleep 10 && curl -s localhost:8642/health`

Миграции откатывать не нужно: они только добавляют поля и таблицы.

Откатить только модели, без отката кода: добавить в `.env`, например,
`COACH_MODEL_DEFAULT=google/gemini-3.8-flash`, `COACH_MODEL_FAST=google/gemini-3.8-flash`,
`COACH_MODEL_ANALYSIS=google/gemini-3.8-flash`, потом `pm2 restart hermes-chess`.

Вернуть модель и голос, заданные в подшаге 5а (без отката кода; перед правкой `.env` сохраняется рядом):
- модель — убрать три строки `COACH_MODEL_…=openai/gpt-6.1-terra` (тренер снова отвечает моделями из `config.yaml`):
  ```bash
  cd /root/hermes-chess && cp .env /root/hermes-update/env-before-5a-revert && chmod 600 /root/hermes-update/env-before-5a-revert \
    && sed -i -E '/^COACH_MODEL_(FAST|ANALYSIS|UTILITY)=openai\/gpt-6\.1-terra$/d' .env && pm2 restart hermes-chess
  ```
- голос — убрать `ELEVENLABS_API_KEY` и четыре строки `COACH_TTS_…` **все вместе** (озвучка «связки» снова идёт через
  OpenRouter, `google/gemini-3.8-flash-tts`); оставлять `COACH_TTS_…=elevenlabs/…` без ключа нельзя:
  ```bash
  cd /root/hermes-chess && cp .env /root/hermes-update/env-before-5a-revert && chmod 600 /root/hermes-update/env-before-5a-revert \
    && sed -i -E '/^(ELEVENLABS_API_KEY|COACH_TTS_MODEL|COACH_TTS_VOICE|COACH_TTS_MODEL_KK|COACH_TTS_VOICE_KK)=/d' .env && pm2 restart hermes-chess
  ```

- голосовой режим — убрать строку `COACH_VOICE_MODE=pipeline` (сайт снова включает ученикам Gemini Live; «связка» остаётся
  доступна по ссылке `?voice=pipeline`):
  ```bash
  cd /root/hermes-chess && cp .env /root/hermes-update/env-before-5a-revert && chmod 600 /root/hermes-update/env-before-5a-revert \
    && sed -i -E '/^COACH_VOICE_MODE=/d' .env && pm2 restart hermes-chess
  ```
  Если убираешь голос ElevenLabs, а режим оставляешь — «связка» будет говорить голосом `google/gemini-3.8-flash-tts`
  (первый звук ответа примерно на 3 с позже).

Вернуть распознавание речи в Google (18.11-3; имеет смысл только после пополнения проекта Google): добавить в `.env` строку
`COACH_VOICE_STT=off` и `pm2 restart hermes-chess` — страница снова шлёт звук в Google; убрать строку — снова через этот
сервер и OpenRouter.

У защиты решения задачи, ссылок на уроки и разминки (17.11), а также у счёта и конца разминки, строки разбора и правила одной партии (18.11) выключателей в `.env` нет — они убираются только откатом кода.

Откатить настройки скорости, без отката кода (строки в `.env`, потом `pm2 restart hermes-chess`):
- `COACH_REASONING_EFFORT=low` — вернуть DeepSeek его «раздумья» (медленнее в 3–10 раз, иногда
  аккуратнее в сложных оценках);
- `COACH_PROVIDER_SORT=` (пусто) — вернуть выбор поставщика OpenRouter по цене (медленнее);
- `COACH_ENGINE_NOTE=0` — не считать позицию заранее;
- `COACH_ANSWER_STYLE=full` — вернуть длинные ответы (без правила краткости);
- `COACH_GEMINI_REASONING_EFFORT=` (пусто) — вернуть Gemini её обычные «раздумья» в разборах партий;
- `STOCKFISH_MAX_MS=0`, `TWIC_QUERY_TIMEOUT_S=30`, `COACH_STREAM_STALL_S=120` — снять новые ограничения по
  времени (анализ позиции, поиск по базе партий, молчащий поставщик модели);
- `COACH_ENGINE_FACTS=0` — строка движка без фактов (только ходы и оценки);
- `COACH_REVIEW_PRESTEP=0` — разбор партии снова целиком на модели (сервер не ищет моменты заранее);
- `COACH_HEDGE_MS=0` и `COACH_QUICK_HEDGE_MS=0` — не подключать запасную модель при молчании поставщика
  (задержки по умолчанию 2000 и 1000 мс);
- `COACH_SHARED_HTTP=0` — снова новое соединение на каждый запрос к модели (медленнее на ~0,25 с на шаг);
- `COACH_WARMUP=0` — не прогревать движок и модели при старте;
- `SUPABASE_HTTP_POOL=0` — снова новое соединение к Supabase на каждый запрос;
- `COACH_EXECUTOR_THREADS=8` — прежний размер пула потоков;
- `COACH_OPENING_PRESTEP=0` — не искать дебют по названию в вопросе (модель снова отвечает по памяти);
- `COACH_RELATION_CHECK=off` — не проверять «кто кого бьёт/защищает/связывает» (поведение версии 30.10);
- `COACH_ANSWER_CHECK=0` — не проверять предложения ответа на доске (поток как раньше);
- `COACH_ANSWER_FIX=0` — при неверном предложении только выкидывать его, без дописывания остатка.
- `COACH_TABLEBASE=0` — не спрашивать эндшпильные таблицы Lichess.
- `COACH_DIRECT_ANSWERS=0` — вернуть ответ вопросом на прямой вопрос (прежняя персона).
- `COACH_VOICE_IDEA_MOVETIME_MS=300` — прежнее время движка для голосовой идеи.
- `COACH_LESSON_LINK=0` — не дописывать ссылку на урок сайта, если её нет в ответе.
- `COACH_LESSON_FACTS=0` — чат урока без строки движка, фактов и разбора ходов (как до 08.10; настройка размышлений остаётся).
- `COACH_PRECOMPUTE_PLAN=0` — не считать заранее партию карточки «План на сегодня» (первым, если сервер под нагрузкой);
  `COACH_REVIEW_BOARD=0` — разбор партии на доске снова решает модель (сервер берёт только вставленную партию и карточку);
  `COACH_REVIEW_NO_RESCAN=0` — оставить модели `find_critical_moments`/`review_game` и в ходе с готовым разбором;
  `COACH_PRECOMPUTE=0` — вообще не считать позиции заранее (ответы по позиции и в партии медленнее примерно на 1 с).
- `COACH_STREAM_SENTENCE_STARTS=1` — снова отдавать начало предложения до его проверки (быстрее, но бывают обрывки).
- `COACH_REASONING_MANDATORY=` (пусто) — не подменять выключатель «раздумий» для Claude Sonnet 5.5 / Opus 5.5 (поведение до
  17.11; на DeepSeek, Gemini и `openai/gpt-6.1-terra` не влияет).

## Отчёт (пришли человеку в таком виде)

```
Обновление Hermes — <дата, время>
Результат: обновлено / откат / остановлено на шаге N (причина)
Код: main <короткий хеш>, вариант A|B; резервная копия /root/hermes-backup-<TS>.tgz
Репозиторий Hermes (вариант B): закоммичено и отправлено / нет прав на push
OpenRouter: остаток $<…>, free tier <да/нет>
Переменные: HERMES_ADMIN_TOKEN <создан/уже был>, WHOP_WEBHOOK_SECRET <задан/нет — вебхуки Whop сюда <идут/не идут>>
COACH_BESTOFN=<значение или «не задана»>, COACH_TWO_STAGE=<значение или «не задана»>
COACH_DB_CLAIM_CHECK=<значение или «не задана»>, COACH_LOADED_GAME_CHECK=<значение или «не задана»>
COACH_REWRITE_PROOF, COACH_DETECTORS_OFF, COACH_DETECTORS_SHADOW, STOCKFISH_POOL=<значения или «не заданы»>
COACH_STUDENT_SIDE, STOCKFISH_MAX_MS, STOCKFISH_EXACT_MAX_MS, COACH_VOICE_CHECK_BUDGET_MS=<значения или «не заданы»>
COACH_REVIEW_BOARD, COACH_REVIEW_NO_RESCAN, COACH_PRECOMPUTE_PLAN, COACH_PRECOMPUTE, ENGINE_API_URL=<значения или «не заданы»>
COACH_REASONING_MANDATORY, COACH_REASONING_EFFORT, COACH_LESSON_LINK=<значения или «не заданы»>
5а модель: <три COACH_MODEL_…=openai/gpt-6.1-terra добавлены / пропущен по указанию / не выполнен — почему>
  уровни: fast <…>, analysis <…>, utility <…>, deep <…>, fallback <…>, первая реакция <…>; в turn timings после шага 9 — model <…>
5а голос «связки»: ElevenLabs <включён: ключ задан, четыре COACH_TTS_… добавлены / не включён: ключ не передан / не менялся — почему>, X-Tts-Model ru <…> / kk <…>
5а голосовой режим: <COACH_VOICE_MODE=pipeline добавлена / не менялся — почему>; /api/coach/voice/mode отвечает <pipeline/live>
  X-Tts-Model: ru <…>, kk <…> <или «не проверялся»>
Миграции 016–019: применены / нужно применить вручную в Supabase SQL Editor
База задач: собрана (<размер>) / не собрана (<почему>)
Проверки:
  1 health — …
  2 доски — HTTP …
  3 «Привет» — ДО <…> с, ПОСЛЕ <…> с
  4 пример связки — <…> с, board_actions <есть/нет>, <одна фраза о тексте>
  5 задача — …
  6 лучший ход — весь ответ <…> с, стрелки <есть/нет>, служебные [[ <нет/есть>, движок/цифры в тексте <нет/есть>
  7 разбор партии — весь ответ <…> с, <одна фраза о тексте>
  8 строка движка — Opening <ЕСТЬ/НЕТ>, Facts <ЕСТЬ/НЕТ>
  9 замеры в логах — <строки есть/нет; answer_first и total из последней>
  10 прогрев — <строка warm-up done есть/нет, total … мс>
  14 правила в строке движка — Рокировка <ЕСТЬ/НЕТ>, Таблицы <ЕСТЬ/НЕТ>
  15 рокировка — <одна фраза ответа>
  16 урок по теме — <модули>
  17 голос 07.10 — Идея <…>, проверка <…>
  18 07.10-2 — строка движка <…> с, проверка <…>
  22 09.10 — «Се3»: issues <…>
  23 09.10-2 — задача на доске <True/False>
  24 09.10-3 — задача на доске <True/False>
  25 12.10 — старт <True/False>, ходы <…>
  26 12.10 — shown <False/…>
  27 13.10 — итог <finished resign/…>
  28 13.10 — вилка <True/False> (<источник>), опера <None/…>
  29 15.10 — ходы <…Bc4…> / <…Bc4…>
  30 16.10 — <puzzle board / …>
  31 16.10-2 — уровень <2500 ОК/…>, полегче <2200 ОК/…>
  32 16.10-2 — перезапуск <True black 800 ОК/…>
  33 16.10-3 — учебник <100 50 7 ОК/…>
  34 16.10-3 — тема из учебника <programme_book … ОК/…>
  35 19.10 — новая партия голосом поверх идущей <restart True ОК/…>
  54 27.10 — команды партии <ОК/ПРОВЕРЬ>
  55 27.10-2 — линия после совпавшего хода <ОК/ПРОВЕРЬ>
  56 28.10 — ход тренера только из партии <ОК/ПРОВЕРЬ>
  57 28.10-2 — сессия и время сообщений <ОК/ПРОВЕРЬ>
  58 29.10 — партия один раз, ходы словами, ловушки, дебют по ходам <ОК/ПРОВЕРЬ>
  59 30.10 — проверка ответа: вариант, дебют по книге <ОК/ПРОВЕРЬ>
  60 31.10 — проверка «бьёт/защищает» <ОК/ПРОВЕРЬ>
  61 03.11 — ходы партии из базы <ОК/ПРОВЕРЬ>
  62 04.11 — партия из базы по просьбе <ОК/ПРОВЕРЬ>
  63 04.11-2 — голос: фразы 02.11 вырезаны <ОК/ПРОВЕРЬ>
  64 04.11-2 — текстовая проверка и пул Stockfish <ОК/ПРОВЕРЬ>, /health pool <alive …>
  65 06.11 — проверка хода при коротком лимите <ОК/ПРОВЕРЬ>, <…> с
  66 06.11 — сторона ученика в наблюдении <ОК/ПРОВЕРЬ>
  67 06.11 — факты партии, стрелка, концовка в наблюдении <ОК/ПРОВЕРЬ>
  68 06.11 — голосовая проверка с движком <…> с, Ne4 вырезан <True/False>
  69 06.11 — конец партии не выдуман, сторона не решается по чужой фразе <ОК/ПРОВЕРЬ>
  70 10.11 — партия во вкладке считается в фоне <ОК/ПРОВЕРЬ>, фон <…> с, разбор при вопросе <…> с
  71 10.11 — разбор берёт партию доски, не идущую партию; инструменты убраны; план в фон <ОК/ПРОВЕРЬ>
  72 10.11 — на сервере: без фона <…> с, вкладка <…> с, precompute <on …, pending …>
  73 11.11 — диаграммы «Шах и мат», урок по слову, правда инструмента <ОК/ПРОВЕРЬ>, шах <урок, позиция>, мат <урок, позиция>
  74 11.11 — тренер показывает на пустую доску <ОК/ПРОВЕРЬ>, голос/текст <on/shadow>
  75 11.11 — на сервере: unshown <True/None>, «что такое шах» на доске <…>, урок «Шах» на доске <…>
  76 17.11 — подсказка не рисует решение, решение только по просьбе <ОК/ПРОВЕРЬ>
  77 17.11 — адрес урока уходит ссылкой с названием <ОК/ПРОВЕРЬ>, шаблон подсказки <21/…>
  78 17.11 — слова разминки и смешанный набор <ОК/ПРОВЕРЬ>, база задач <True/False>, темы <…>, рейтинги <…>
  79 17.11 — своя доска, ответы на шах, вставленная партия, обязательные «раздумья» <ОК/ПРОВЕРЬ>
  80 17.11 — озвучка «связки»: куда уходит запрос <ОК/ПРОВЕРЬ>, сейчас в .env <модель и голос ru / kk, ключ ElevenLabs True/False>
  81 17.11 — на сервере: разминка <warmup/…>, темы <…>, «Дальше» — вторая из набора <True/False>, ответы на шах <True/False>
  82 17.11-2 — режим голоса, запасной голос при отказе ElevenLabs, знак на карточке разминки <ОК/ПРОВЕРЬ>, сейчас режим <live/pipeline>
  83 18.11 — в сессии одна партия с тренером <True/False>
  84 18.11 — разминка: места <[1, 2, 3, 4, 5]/…>, после пятой <текст>, база задач <True/False>
  85 18.11 — разбор: строка сервера с числом и ходами карточки <True/False>
  86 18.11-2 — «Разобрать» берёт сданную партию <[True, True, True]/…>, дебют по справочнику <True True/…>
  87 18.11-3 — распознавание через OpenRouter <ОК/ПРОВЕРЬ>, слушает сервер <True/False>, модель <…>; живая: /voice/mode <…>, /voice/stt HTTP <200/…> за <…> с
  88 18.11-4 — голос: запасной <Achird/…>, в .env ru/kk <bIHbv24MWmeRgasZH58o/…>, Sarah ещё стоит <False/True>; живая: X-Tts-Model ru <…> / kk <…>
  89 18.11-5 — разминка: места <[1..5]>, конец закрывает задачу <['set_fen']/…>; задача на своей линии <True/False>; сдача без ошибки и фразы о прошлом ответе <True/False>; чужая партия <True/False>
  90 19.11 — только шахматы <True/False>; партии с тренером читаются <True/False>; партия с тренером последняя <True/False>; голосом сразу <True/False>; первая фраза на сервере <True/False>
  91 20.11 — Морфи <True/False>; слон пешки <…>; «Ты – Тренер» <…>; разбор при реванше <…>; Фишер по ссылке <…>; имя сессии <…>
  92 23.11 — глубина 12 <True/False> (<мс>); глубина 8 <True/False> (<мс>)
  5в прямой путь голоса: включён / не включён (почему: нет согласия / нет DNS / не nginx / …)
  93 23.11 — 93a <код>; 93b <код>; 93c <коды>; 93d <ответ>; 93e <origin>; 93f <число> (только после 5в; секрет НЕ писать)
  94 23.11-2 — 94a <True/False>; 94b <…>; 94c <…>
  95 23.11-3 — 95a страницы <True/False>; 95a сообщение <…>; 95b пауза <…>
  96 24.11 — 96a жертва <True/False>; 96b партия окончена <…>; 96c 960 <…>
  97 24.11-2 — 97a партия со страницы <True/False>; 97b та же партия <…>; 97c партия с тренером <…>
  98 24.11-3 — 98a запись партии <True/False>; 98b жертва по записи <…>; 98c незаконченная линия <…>
  99 25.11 — 99a комментарий <True/False>; 99b преимущество <…>; 99c прошлая партия <…>; 99d имя сессии <…>; 99e следующий урок <…>; 99f пример правила <…>
  100 26.11 — 100a решение задачи <True/False>; 100b размен <…>; 100c материал <…>; 100d разминка <…>; 100e пример правила <…>
  101 28.11 — 101a пауза разминки <True/False>; 101b имя сессии <…>; 101c код отказа <…>; 101d Chess.com: <строка как есть>
  102 30.11 — 102a закрытая панель <True/False>; 102b задача не повторяется <…>; 102c та же задача по номеру <…>; 102d решена по доске <…>; 102e ход решения не назван <…>; 102f учёт читается обратно <…>; 102g позднее сохранение и номер <…>; 102h зачёт задания урока <…>; 102i Chess.com по нику <…>; 102j api.chess.com: <строка как есть>; миграция 020: <применена / нет доступа к базе>
  103 30.11-2 — 103a поле хода не названо <True/False>; 103b поле, о котором спросил ученик <…>; 103c подсветка поля <…>; 103d верная подсказка не выброшена <…>; 103e запятая перед точкой <…>; 103f подсказка сервера <…>; 103g имя сессии разбора <…>
  104 01.12 — 104a рокировка словами — ход <True/False>; 104b сторона <…>; 104c вопрос — не ход <…>; 104d время этапов в ответе <…>
  105 01.12-2 — 105a ник не меняет язык <True/False>; 105b английская речь — английский <…>; 105c просьба о языке держится <…>
  106 02.12 — 106a язык на один ответ <True/False>; 106b разбор называет ход из партии <…>; 106c непроверенный момент не показан <…>; 106d близкие линии равны <…>; 106e вилка и ловушка доказаны <…>; 106f идея против хода партии <…>; 106g нормальный ход не назван ошибкой <…>
  107 03.12 — 107a близкие варианты равны <True/False>; 107b разрыв сверен глубже <…>; 107c настоящий разрыв остаётся <…>
  108 04.12 — 108a ник после ссылки <True/False>; 108b брошенная задача закрыта <…>; 108c лучший ход не спасает <…>; 108d карточка по полному списку <…>
  109 07.12 — 109a просьба с позиции <True/False>; 109b партия с позиции <…>; 109c PGN со стартом <…>; 109d нумерация <…>; 109e невозможная позиция <…>; 109f ответ закрыт до двух ошибок <…>; 109g подсказка модели <…>; 109h ход вырезан <…>, подсказка сервера <…>
  110 07.12-2 — 110a позиция из сообщения прочитана <True/False>; 110b доска: ничья / своя / партия <…>; 110c партия с написанной позиции <…>; 110d выигрывающий ход не назван ничьей <…>; 110e стрелки скрытой позиции <…>
  111 08.12 — 111a чья партия на доске <True/False>; 111b партия, а не линия <…>; 111c сторона не приписана ученику <…>; 111d разбор считает сервер <…>; 111e долгое ожидание и отказ движка <…>; 111f движок возвращается сам <…>; 111g голос по умолчанию — связка <…>; 111h сдача в выигранной позиции <…>; 111i реванш с позиции <…>; ожидание разбора <мс>; режим голоса сейчас <pipeline/live>
  112 09.12 — 112a открытой линии нет — фраза остановлена <True/False>; 112b правило, план и отрицание не тронуты <…>; 112c линия, названная буквой <…>; 112d партия с позиции называет сессию <…>; 112e новая партия — новое название <…>; 112f вопрос до партии остаётся названием <…>; проверка открытых линий сейчас <on/shadow/off>
5б: <голос заменён на Will / не выполнялся — почему>
Бэкенд (фото доски): <обновлён, коммит …, grep double_check = …, grep PHOTO_FEN_ATTEMPTS = … / не обновлён — почему>
Сайт (шаг 0а): <уже был новее 0a853b29 (sha …) / выкачен, chesster.io и chess-empire отдают … / СТОП — почему>
Что нужно от людей: <список или «ничего»>
```
