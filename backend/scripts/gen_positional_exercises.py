"""Write the positional-card exercise set the /cards Prove-it session plays.

Reads Stockfish verdicts (verify_positional_exercises.py, depth-20 re-check of
the stage-1 survivors) and writes
frontend/src/components/pattern-cards/positional-exercises.ts:
per card the tap/move prompts and up to SET_SIZE exercises — the clearest move
exercises first (one per game, up to MOVES; move-only cards up to SET_SIZE),
then up to TAPS tap exercises spread over different answers and games.
Only the cards found in the verdicts are (re)written: every other card block
already in the file is kept byte for byte. A card with fewer than MIN_SET
exercises is left out (not wired).

Move exercises that give check or capture with a pawn are skipped (a tactic,
or a pawn trade mid-exchange, not the card's idea), and gaps above TACTICAL_GAP rank after the rest: a huge gap usually
means the move wins material rather than improves a piece.

Usage (from backend/):
    # stage 1 input: one candidate per game, at most SAMPLE_MOVES move + SAMPLE_TAPS tap per card
    venv/bin/python scripts/gen_positional_exercises.py candidates.jsonl --sample stage1.jsonl
    # pick the stage-1 survivors to re-check at depth 20
    venv/bin/python scripts/gen_positional_exercises.py pass1.jsonl --recheck stage2.jsonl
    # write the frontend file from the depth-20 verdicts + the stage-1 tap verdicts
    venv/bin/python scripts/gen_positional_exercises.py pass1-taps.jsonl verified2.jsonl
"""

import argparse
import collections
import json
import os
import random
import re
import sys

import chess

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mine_positional_exercises import FAST, KO, game_round, ko_tiebreak  # noqa: E402
from positional_detectors import DETECTORS, ISOLATED_PAWN, OPEN_FILE, OUTPOST, is_idea_move, tap_answer  # noqa: E402

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BACKEND, '..', 'frontend', 'src', 'components', 'pattern-cards', 'positional-exercises.ts')

SET_SIZE = 20
MOVES = 12
TAPS = SET_SIZE - MOVES
MIN_SET = 10
RECHECK = 30
RECHECK_MOVE_ONLY = 34
SAMPLE_MOVES = 300
SAMPLE_TAPS = 40
TACTICAL_GAP = 3.0

PROMPTS = {
    OUTPOST: {
        'tap': {'en': 'Tap the outpost', 'ru': 'Нажмите на форпост', 'kk': 'Форпостты басыңыз'},
        'move': {'en': 'Put a piece on the outpost', 'ru': 'Поставьте фигуру на форпост',
                 'kk': 'Фигураны форпостқа қойыңыз'},
    },
    OPEN_FILE: {
        'tap': {'en': 'Tap any square on the open file', 'ru': 'Нажмите на любое поле открытой вертикали',
                'kk': 'Ашық сызықтың кез келген шаршысын басыңыз'},
        'move': {'en': 'Take the open file with a rook', 'ru': 'Займите открытую вертикаль ладьёй',
                 'kk': 'Ашық сызықты турамен иеленіңіз'},
    },
    ISOLATED_PAWN: {
        'tap': {'en': 'Tap the isolated pawn', 'ru': 'Нажмите на изолированную пешку', 'kk': 'Оқшау пешканы басыңыз'},
        'move': {'en': 'Attack, block or win the isolated pawn',
                 'ru': 'Атакуйте, блокируйте или выиграйте изолированную пешку',
                 'kk': 'Оқшау пешкаға шабуыл жасаңыз, бөгеңіз не ұтып алыңыз'},
    },
    # Batch 1: pawn structure and weaknesses.
    'A2·1': {
        'tap': {'en': 'Tap the pawn that is an island on its own', 'ru': 'Нажмите на пешку, которая сама себе остров',
                'kk': 'Жеке арал болып тұрған пешканы басыңыз'},
        'move': {'en': 'Attack or win the lone pawn', 'ru': 'Атакуйте или выиграйте одинокую пешку',
                 'kk': 'Жалғыз пешкаға шабуыл жасаңыз не ұтып алыңыз'},
    },
    'A2·2': {
        'tap': {'en': 'Tap the head of the pawn chain', 'ru': 'Нажмите на голову пешечной цепи',
                'kk': 'Пешка тізбегінің басын басыңыз'},
        'move': {'en': 'Play on the wing your pawn chain points to', 'ru': 'Играйте на фланге, куда смотрит ваша цепь',
                 'kk': 'Тізбегіңіз қараған қапталда ойнаңыз'},
    },
    'A2·3': {
        'move': {'en': 'Push a pawn of your queenside majority', 'ru': 'Двиньте пешку большинства на ферзевом фланге',
                 'kk': 'Уәзір қапталындағы басымдық пешкасын жүргізіңіз'},
    },
    'A2·4': {
        'tap': {'en': 'Tap the head of the pawn chain', 'ru': 'Нажмите на голову пешечной цепи',
                'kk': 'Пешка тізбегінің басын басыңыз'},
        'move': {'en': 'Play on the wing your pawn chain points to', 'ru': 'Играйте на фланге, куда смотрит ваша цепь',
                 'kk': 'Тізбегіңіз қараған қапталда ойнаңыз'},
    },
    'A2·5': {
        'move': {'en': 'Push a pawn of your kingside majority', 'ru': 'Двиньте пешку большинства на королевском фланге',
                 'kk': 'Патша қапталындағы басымдық пешкасын жүргізіңіз'},
    },
    'A3·1': {
        'tap': {'en': 'Tap the file with the doubled pawns', 'ru': 'Нажмите на вертикаль со сдвоенными пешками',
                'kk': 'Қосарланған пешкалар тұрған сызықты басыңыз'},
        'move': {'en': 'Push a pawn where your majority is real', 'ru': 'Двиньте пешку там, где ваше большинство настоящее',
                 'kk': 'Басымдығыңыз нақты болған жерде пешканы жүргізіңіз'},
    },
    'A3·2': {
        'tap': {'en': 'Tap the file with the doubled pawns', 'ru': 'Нажмите на вертикаль со сдвоенными пешками',
                'kk': 'Қосарланған пешкалар тұрған сызықты басыңыз'},
        'move': {'en': 'Block, attack or win the doubled pawns', 'ru': 'Блокируйте, атакуйте или выиграйте сдвоенные пешки',
                 'kk': 'Қосарланған пешкаларды бөгеңіз, шабуыл жасаңыз не ұтып алыңыз'},
    },
    'A3·3': {
        'tap': {'en': 'Tap the backward pawn', 'ru': 'Нажмите на отсталую пешку', 'kk': 'Артта қалған пешканы басыңыз'},
        'move': {'en': 'Take the hole or attack the backward pawn', 'ru': 'Займите поле перед отсталой пешкой или атакуйте её',
                 'kk': 'Артта қалған пешканың алдындағы шаршыны алыңыз не оған шабуыл жасаңыз'},
    },
    'A3·5': {
        'move': {'en': 'Attack or win a hanging pawn', 'ru': 'Атакуйте или выиграйте висячую пешку',
                 'kk': 'Ілулі пешкаға шабуыл жасаңыз не ұтып алыңыз'},
    },
    'A3·6': {
        'move': {'en': 'Trap the queen that came for your pawns', 'ru': 'Поймайте ферзя, пришедшего за вашими пешками',
                 'kk': 'Пешкаларыңызға келген уәзірді қамап тастаңыз'},
    },
    'A3·7': {
        'tap': {'en': 'Tap the wedge pawn', 'ru': 'Нажмите на пешку-клин', 'kk': 'Сына пешканы басыңыз'},
        'move': {'en': 'Drive in the wedge or aim at its mating square', 'ru': 'Вбейте клин или нацельтесь на матовое поле',
                 'kk': 'Сынаны қағыңыз не мат шаршысын нысанаға алыңыз'},
    },
    # Batch 2: centre, space, squares and lines.
    'B1·1': {
        'move': {'en': 'The centre is locked: push a pawn on a wing', 'ru': 'Центр закрыт: двиньте пешку на фланге',
                 'kk': 'Орталық жабық: қапталдағы пешканы жылжытыңыз'},
    },
    'B1·2': {
        'move': {'en': 'Push your centre on, or strike at theirs with a pawn',
                 'ru': 'Двиньте свой центр вперёд или ударьте пешкой по чужому',
                 'kk': 'Орталығыңызды алға жүргізіңіз не қарсыластың орталығын пешкамен соғыңыз'},
    },
    'B1·3': {
        'move': {'en': 'Take a central file with a heavy piece', 'ru': 'Займите центральную вертикаль тяжёлой фигурой',
                 'kk': 'Орталық сызықты ауыр фигурамен иеленіңіз'},
    },
    'B1·4': {
        'move': {'en': 'Aim one more piece at the centre', 'ru': 'Нацельте на центр ещё одну фигуру',
                 'kk': 'Орталыққа тағы бір фигураны бағыттаңыз'},
    },
    'B1·5': {
        'move': {'en': 'Put a piece in the centre', 'ru': 'Поставьте фигуру в центр', 'kk': 'Фигураны орталыққа қойыңыз'},
    },
    'B2·1': {
        'move': {'en': 'Use your kingside space', 'ru': 'Используйте пространство на королевском фланге',
                 'kk': 'Патша қапталындағы кеңістікті пайдаланыңыз'},
    },
    'B2·2': {
        'move': {'en': 'Use your space in the centre', 'ru': 'Используйте пространство в центре',
                 'kk': 'Орталықтағы кеңістікті пайдаланыңыз'},
    },
    'B2·3': {
        'move': {'en': 'Use your queenside space', 'ru': 'Используйте пространство на ферзевом фланге',
                 'kk': 'Уәзір қапталындағы кеңістікті пайдаланыңыз'},
    },
    'B3·1': {
        'tap': {'en': 'Tap the weak square', 'ru': 'Нажмите на слабое поле', 'kk': 'Әлсіз шаршыны басыңыз'},
        'move': {'en': 'Put a piece on the weak square', 'ru': 'Поставьте фигуру на слабое поле',
                 'kk': 'Фигураны әлсіз шаршыға қойыңыз'},
    },
    'B3·3': {
        'tap': {'en': 'Tap the promotion square', 'ru': 'Нажмите на поле превращения', 'kk': 'Айналу шаршысын басыңыз'},
        'move': {'en': 'Cover the promotion square', 'ru': 'Возьмите под контроль поле превращения',
                 'kk': 'Айналу шаршысын бақылауға алыңыз'},
    },
    'B3·4': {
        'tap': {'en': 'Tap the square that blocks the passed pawn', 'ru': 'Нажмите на поле блокады проходной пешки',
                'kk': 'Өтпелі пешканы бөгейтін шаршыны басыңыз'},
        'move': {'en': 'Blockade the passed pawn', 'ru': 'Заблокируйте проходную пешку', 'kk': 'Өтпелі пешканы бөгеңіз'},
    },
    'B3·5': {
        'move': {'en': 'Take over the squares their bishop can\'t guard',
                 'ru': 'Захватите поля, которые не защитит их слон',
                 'kk': 'Қарсылас пілі қорғай алмайтын шаршыларды басып алыңыз'},
    },
    'B3·6': {
        'tap': {'en': 'Tap the key square', 'ru': 'Нажмите на ключевое поле', 'kk': 'Негізгі шаршыны басыңыз'},
        'move': {'en': 'Take control of the key square', 'ru': 'Возьмите под контроль ключевое поле',
                 'kk': 'Негізгі шаршыны бақылауға алыңыз'},
    },
    'B4·1': {
        'tap': {'en': 'Tap any square on the half-open file with a rook',
                'ru': 'Нажмите на любое поле полуоткрытой вертикали с ладьёй',
                'kk': 'Турасы бар жартылай ашық сызықтың кез келген шаршысын басыңыз'},
        'move': {'en': 'Put a rook on a half-open file', 'ru': 'Поставьте ладью на полуоткрытую вертикаль',
                 'kk': 'Тураны жартылай ашық сызыққа қойыңыз'},
    },
    'B4·2': {
        'move': {'en': 'Cut the king off along a rank', 'ru': 'Отрежьте короля по горизонтали',
                 'kk': 'Патшаны көлденең бойымен кесіп тастаңыз'},
    },
    'B4·4': {
        'move': {'en': 'Line up queen and bishop on the long diagonal', 'ru': 'Выстройте ферзя и слона на длинной диагонали',
                 'kk': 'Уәзір мен пілді ұзын диагональға қатар қойыңыз'},
    },
    # Batch 3: minor pieces, rooks and queen, king.
    'C2·1': {
        'tap': {'en': 'Tap the strong knight', 'ru': 'Нажмите на сильного коня',
                'kk': 'Мықты атты басыңыз'},
        'move': {'en': 'Put a knight where no pawn can chase it', 'ru': 'Поставьте коня туда, откуда его не прогонит пешка',
                 'kk': 'Атты пешка қуа алмайтын жерге қойыңыз'},
    },
    'C2·2': {
        'tap': {'en': 'Tap the knight in trouble', 'ru': 'Нажмите на коня, попавшего в беду',
                'kk': 'Қиын жағдайдағы атты басыңыз'},
        'move': {'en': 'Go after the stranded knight', 'ru': 'Атакуйте застрявшего коня',
                 'kk': 'Тұрып қалған атқа шабуыл жасаңыз'},
    },
    'C2·3': {
        'tap': {'en': 'Tap the strong bishop', 'ru': 'Нажмите на сильного слона',
                'kk': 'Күшті пілді басыңыз'},
        'move': {'en': 'Put your bishop on a strong post', 'ru': 'Поставьте слона на сильный пост',
                 'kk': 'Пілді мықты орынға қойыңыз'},
    },
    'C2·4': {
        'move': {'en': 'Make your bishop count against the knight', 'ru': 'Используйте силу слона против коня',
                 'kk': 'Атқа қарсы пілдің күшін пайдаланыңыз'},
    },
    'C2·5': {
        'tap': {'en': 'Tap the worse bishop', 'ru': 'Нажмите на худшего слона',
                'kk': 'Нашар пілді басыңыз'},
        'move': {'en': "Attack a pawn on your bishop's colour", 'ru': 'Атакуйте пешку на цвете вашего слона',
                 'kk': 'Піліңіздің түсіндегі пешкаға шабуыл жасаңыз'},
    },
    'C2·6': {
        'tap': {'en': 'Tap the bad bishop', 'ru': 'Нажмите на плохого слона',
                'kk': 'Жаман пілді басыңыз'},
        'move': {'en': 'Hit the pawn chain that walls the bishop in', 'ru': 'Ударьте по цепи, которая запирает слона',
                 'kk': 'Пілді қамап тұрған тізбекті соғыңыз'},
    },
    'C2·7': {
        'move': {'en': 'Use the bishop pair: hit a new target', 'ru': 'Используйте двух слонов: атакуйте новую цель',
                 'kk': 'Екі пілді пайдаланыңыз: жаңа нысанаға шабуыл жасаңыз'},
    },
    'C2·8': {
        'move': {'en': 'Put your knight on a post no pawn can reach', 'ru': 'Поставьте коня на пост, недоступный пешкам',
                 'kk': 'Атты пешка жете алмайтын орынға қойыңыз'},
    },
    'C2·9': {
        'move': {'en': 'Hold up the passed pawn with king or bishop', 'ru': 'Задержите проходную королём или слоном',
                 'kk': 'Өтпелі пешканы патшамен не пілмен тоқтатыңыз'},
    },
    'C3·1': {
        'tap': {'en': 'Tap the rook that pins a piece', 'ru': 'Нажмите на ладью, которая связывает фигуру',
                'kk': 'Фигураны байлап тұрған тураны басыңыз'},
        'move': {'en': 'Pin a piece with your rook', 'ru': 'Свяжите фигуру ладьёй',
                 'kk': 'Турамен фигураны байлаңыз'},
    },
    'C3·2': {
        'tap': {'en': 'Tap the boxed-in rook', 'ru': 'Нажмите на запертую ладью',
                'kk': 'Қамалған тураны басыңыз'},
        'move': {'en': 'Attack the boxed-in rook', 'ru': 'Атакуйте запертую ладью',
                 'kk': 'Қамалған тураға шабуыл жасаңыз'},
    },
    'C3·3': {
        'move': {'en': 'Connect your rooks', 'ru': 'Свяжите ладьи',
                 'kk': 'Тураларыңызды байланыстырыңыз'},
    },
    'C3·4': {
        'tap': {'en': 'Tap the passed pawn', 'ru': 'Нажмите на проходную пешку',
                'kk': 'Өтпелі пешканы басыңыз'},
        'move': {'en': 'Put a rook behind the passed pawn', 'ru': 'Поставьте ладью позади проходной',
                 'kk': 'Тураны өтпелі пешканың артына қойыңыз'},
    },
    'C3·5': {
        'tap': {'en': 'Tap the piece that cuts the rooks apart', 'ru': 'Нажмите на фигуру, которая разделяет ладьи',
                'kk': 'Тураларды бөліп тұрған фигураны басыңыз'},
        'move': {'en': "Attack the rook its partner can't defend", 'ru': 'Атакуйте ладью, которую не защитит вторая',
                 'kk': 'Серігі қорғай алмайтын тураға шабуыл жасаңыз'},
    },
    'C3·6': {
        'tap': {'en': 'Tap the strong queen', 'ru': 'Нажмите на сильного ферзя',
                'kk': 'Күшті уәзірді басыңыз'},
        'move': {'en': 'Centralise your queen', 'ru': 'Централизуйте ферзя',
                 'kk': 'Уәзірді орталыққа шығарыңыз'},
    },
    'C3·7': {
        'tap': {'en': 'Tap the rook on the seventh rank', 'ru': 'Нажмите на ладью на седьмой горизонтали',
                'kk': 'Жетінші қатардағы тураны басыңыз'},
        'move': {'en': 'Put a rook on the seventh rank', 'ru': 'Поставьте ладью на седьмую горизонталь',
                 'kk': 'Тураны жетінші қатарға қойыңыз'},
    },
    'C3·8': {
        'tap': {'en': 'Tap the boxed-in queen', 'ru': 'Нажмите на запертого ферзя',
                'kk': 'Қамалған уәзірді басыңыз'},
        'move': {'en': 'Press on the wing of the stuck queen', 'ru': 'Играйте на фланге запертого ферзя',
                 'kk': 'Қамалған уәзір тұрған қапталда ойнаңыз'},
    },
    'C4·1': {
        'tap': {'en': 'Tap the active king', 'ru': 'Нажмите на активного короля',
                'kk': 'Белсенді патшаны басыңыз'},
        'move': {'en': 'March your king towards the enemy pawns', 'ru': 'Ведите короля к пешкам соперника',
                 'kk': 'Патшаны қарсылас пешкаларына қарай жүргізіңіз'},
    },
    'C4·2': {
        'move': {'en': 'Hit the pawns in front of the king', 'ru': 'Атакуйте пешки перед королём',
                 'kk': 'Патшаның алдындағы пешкаларға шабуыл жасаңыз'},
    },
    'C4·3': {
        'move': {'en': 'Open the centre against the uncastled king', 'ru': 'Вскройте центр против нерокированного короля',
                 'kk': 'Рокировка жасамаған патшаға қарсы орталықты ашыңыз'},
    },
    'C4·4': {
        'move': {'en': 'Storm the enemy king with a pawn', 'ru': 'Двиньте пешку на штурм короля',
                 'kk': 'Пешкамен қарсылас патшасына шабуыл жасаңыз'},
    },
    # Batch 4: attack, plans, maneuvers.
    'D1·1': {
        'move': {'en': 'Bring one more attacker to the king', 'ru': 'Добавьте ещё одного атакующего к королю',
                 'kk': 'Патшаға тағы бір шабуылдаушы әкеліңіз'},
    },
    'D1·2': {
        'move': {'en': 'Open the game while you lead in development', 'ru': 'Вскройте игру, пока вы впереди в развитии',
                 'kk': 'Дамуда алда тұрғанда ойынды ашыңыз'},
    },
    'D1·3': {
        'move': {'en': 'Strike in the centre with a pawn', 'ru': 'Ударьте пешкой в центре',
                 'kk': 'Орталықта пешкамен соққы беріңіз'},
    },
    'D1·4': {
        'move': {'en': 'Attack on the queenside with a pawn', 'ru': 'Атакуйте пешкой на ферзевом фланге',
                 'kk': 'Уәзір қапталында пешкамен шабуыл жасаңыз'},
    },
    'F1·2': {
        'move': {'en': 'Start the minority attack', 'ru': 'Начните атаку меньшинства',
                 'kk': 'Азшылық шабуылын бастаңыз'},
    },
    'F1·3': {
        'move': {'en': 'Find the pawn break', 'ru': 'Найдите пешечный подрыв',
                 'kk': 'Пешка соққысын табыңыз'},
    },
    'F1·4': {
        'move': {'en': 'Roll a pawn at the enemy king', 'ru': 'Двиньте пешку в штурм на короля',
                 'kk': 'Пешканы қарсылас патшасына қарай жылжытыңыз'},
    },
    'F1·5': {
        'move': {'en': 'Trap the bishop with a pawn', 'ru': 'Поймайте слона пешкой',
                 'kk': 'Пілді пешкамен қамаңыз'},
    },
    'G1·1': {
        'move': {'en': 'Send the knight on its way to a strong square', 'ru': 'Направьте коня к сильному полю',
                 'kk': 'Атты мықты шаршыға бағыттаңыз'},
    },
    'G1·2': {
        'move': {'en': 'Fianchetto your bishop', 'ru': 'Поставьте слона в фианкетто',
                 'kk': 'Пілді фианкеттоға қойыңыз'},
    },
    'H1·1': {
        'move': {'en': 'Swing the rook over to the king', 'ru': 'Перебросьте ладью к королю',
                 'kk': 'Тураны патшаға қарай ауыстырыңыз'},
    },
    'H1·5': {
        'move': {'en': 'Lift the rook up its file', 'ru': 'Поднимите ладью по вертикали',
                 'kk': 'Тураны сызық бойымен көтеріңіз'},
    },
    'I1·3': {
        'move': {'en': 'Make luft for your king', 'ru': 'Сделайте форточку для короля',
                 'kk': 'Патшаға желдеткіш жасаңыз'},
    },
}


def piece_play(v: dict) -> bool:
    """Not a check, not a pawn capture (sound-rule cards: no accepted move is)."""
    board = chess.Board(v['fen'])
    for uci in v['verdict'].get('accept') or [v['verdict']['best']]:
        move = chess.Move.from_uci(uci)
        if board.gives_check(move) or board.is_capture(move) and board.piece_type_at(move.from_square) == chess.PAWN:
            return False
    return True


def still_valid(v: dict) -> bool:
    """A verdict still holds under today's rules: not a fast/online event or a
    knock-out tiebreak game, and
    (new cards) the current detector still gives the same answer."""
    s = v['source']
    if FAST.search(s['event'] or ''):
        return False
    if KO.search(s['event'] or '') and ko_tiebreak(s['event'], s['round'] if 'round' in s else game_round(s['game_id'])):
        return False
    if v['card'] not in DETECTORS:
        return True
    board = chess.Board(v['fen'])
    if v['type'] == 'tap':
        return tap_answer(v['card'], board) == v['answer']
    return is_idea_move(v['card'], board, chess.Move.from_uci(v['answer']))


def move_only(card: str) -> bool:
    return card in DETECTORS and DETECTORS[card].tap is None


def clarity(verdict: dict) -> tuple:
    """Sort key, clearest first: the widest gap, gaps above TACTICAL_GAP last;
    sound-rule verdicts: the answer closest to Stockfish's best, then the fewest accepted moves."""
    if 'accept' in verdict:
        return verdict['ideas'][0][1], len(verdict['accept'])
    return verdict['gap'] > TACTICAL_GAP, -verdict['gap']


def clearest_moves(verified: list[dict], card: str, limit: int) -> list[dict]:
    """Passed move exercises for `card`, one per game, clearest first."""
    ok = [v for v in verified if v['card'] == card and v['type'] == 'move' and v['verdict']['ok'] and piece_play(v)]
    games = set()
    out = []
    for v in sorted(ok, key=lambda v: clarity(v['verdict'])):
        if v['source']['game_id'] not in games and len(out) < limit:
            games.add(v['source']['game_id'])
            out.append(v)
    return out


def pick(verified: list[dict]) -> dict[str, list[dict]]:
    by_card = collections.defaultdict(lambda: {'tap': [], 'move': []})
    for v in verified:
        if v['verdict']['ok']:
            by_card[v['card']][v['type']].append(v)
    out = {}
    order = list(DETECTORS)
    for card in sorted(dict.fromkeys(v['card'] for v in verified), key=lambda c: order.index(c) if c in order else -1):
        moves = clearest_moves(verified, card, SET_SIZE if move_only(card) else MOVES)
        games = {v['source']['game_id'] for v in moves}
        # Round-robin over answers so the taps don't all ask for the same square/file.
        by_answer = collections.defaultdict(list)
        for v in sorted(by_card[card]['tap'], key=lambda v: (abs(v['verdict']['eval']), v['fen'])):
            if v['source']['game_id'] not in games:
                by_answer[v['answer']].append(v)
        taps = []
        want = min(TAPS, SET_SIZE - len(moves)) if card in DETECTORS else SET_SIZE - len(moves)
        queues = sorted(by_answer.values(), key=len, reverse=True)
        while len(taps) < want and any(queues):
            for q in queues:
                if q and len(taps) < want:
                    v = q.pop(0)
                    if v['source']['game_id'] not in games:
                        games.add(v['source']['game_id'])
                        taps.append(v)
        out[card] = taps + moves
    return out


def sample(candidates: list[dict], seed: int = 61) -> list[dict]:
    """Stage-1 input: per card one candidate per game and type, capped."""
    rng = random.Random(seed)
    out = []
    by_card = collections.defaultdict(list)
    for c in candidates:
        by_card[c['card'], c['type']].append(c)
    for (card, kind), cs in by_card.items():
        rng.shuffle(cs)
        games, picked = set(), []
        for c in cs:
            if c['source']['game_id'] not in games and len(picked) < (SAMPLE_TAPS if kind == 'tap' else SAMPLE_MOVES):
                games.add(c['source']['game_id'])
                picked.append(c)
        out += picked
    return out


def ts(value) -> str:
    return json.dumps(value, ensure_ascii=False).replace("'", "\\'")


def exercise_ts(card: str, n: int, v: dict) -> str:
    s = v['source']
    item = {
        'id': f"{card}/{v['type'][0]}{n}",
        'fen': v['fen'],
        'type': v['type'],
        'answer': v['answer'],
        'source': {'white': s['white'], 'black': s['black'], 'event': s['event'], 'year': s['year']},
        'gap': v['verdict'].get('gap') if v['type'] == 'move' else None,
    }
    if v['type'] == 'move' and 'accept' in v['verdict']:
        item['accept'] = [m for m in v['verdict']['accept'] if m != v['answer']]
        item['loss'] = v['verdict']['ideas'][0][1]
    return f'      {ts(item)},'


HEADER = '''/**
 * Static Prove-it exercises for positional cards (no Lichess theme trains them).
 *
 * GENERATED by backend/scripts/gen_positional_exercises.py from TWIC master
 * games (mine_positional_exercises.py, detectors in positional_detectors.py)
 * checked by Stockfish (verify_positional_exercises.py). Do not edit by hand.
 */
import type { ExerciseSpec } from './prove';

export const POSITIONAL_SPECS: Record<string, ExerciseSpec> = {
'''
BLOCK = re.compile(r"^  '([^']+)': \{\n.*?^  \},\n", re.M | re.S)


def card_block(card: str, exercises: list[dict]) -> str:
    counters = collections.Counter()
    out = [f"  '{card}': {{\n    prompts: {ts(PROMPTS[card])},\n    exercises: [\n"]
    for v in exercises:
        counters[v['type']] += 1
        out.append(exercise_ts(card, counters[v['type']], v) + '\n')
    out.append('    ],\n  },\n')
    return ''.join(out)


def render(sets: dict[str, list[dict]], existing: str = '') -> str:
    """The file with every card in `sets` (re)written; cards under MIN_SET are dropped,
    every other block in `existing` is kept as it is."""
    blocks = {m.group(1): m.group(0) for m in BLOCK.finditer(existing)}
    for card, exercises in sets.items():
        if len(exercises) >= MIN_SET:
            blocks[card] = card_block(card, exercises)
        else:
            blocks.pop(card, None)
    return HEADER + ''.join(blocks.values()) + '};\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('verdicts', nargs='+', help='verdict JSONL files (tap + move)')
    ap.add_argument('--recheck', metavar='OUT', help='write the RECHECK clearest move survivors per card to OUT')
    ap.add_argument('--sample', metavar='OUT', help='write the stage-1 sample of raw candidates to OUT')
    args = ap.parse_args()
    verified = []
    for path in args.verdicts:
        with open(path) as f:
            verified += [json.loads(line) for line in f]
    if args.sample:
        with open(args.sample, 'w') as f:
            for c in sample(verified):
                f.write(json.dumps(c, ensure_ascii=False) + '\n')
        return
    verified = [v for v in verified if still_valid(v)]
    if args.recheck:
        with open(args.recheck, 'w') as f:
            for card in dict.fromkeys(v['card'] for v in verified):
                n = RECHECK_MOVE_ONLY if move_only(card) else RECHECK
                for v in clearest_moves(verified, card, n):
                    f.write(json.dumps({k: v[k] for k in v if k != 'verdict'}, ensure_ascii=False) + '\n')
        return
    sets = pick(verified)
    existing = open(OUT).read() if os.path.exists(OUT) else ''
    with open(OUT, 'w') as f:
        f.write(render(sets, existing))
    for card, exercises in sets.items():
        c = collections.Counter(v['type'] for v in exercises)
        wired = 'wired' if len(exercises) >= MIN_SET else f'NOT wired (< {MIN_SET})'
        print(f"{card}: {len(exercises)} exercises ({c['tap']} tap, {c['move']} move) — {wired}")


if __name__ == '__main__':
    main()
