"""The game review's own requests to the coach: the move-quality labels in the language of the answer (10.12).

The site's «Обзор игры» (frontend/src/hooks/useReviewCoach.ts — the team's feature; the app ports it line for line)
asks the analysis endpoint to explain a move or to recap a game with one tagged block: «<review_move_explain> …
Review classified this move as: excellent … Use ONLY this label ("excellent") — do not translate it into another
system … Write in Russian». Tester, 10.12: «Ход 47…Фb1 получил оценку «excellent»: ферзь нападает на слона f1…» —
while the screen above the answer calls the same move «Превосходный». The request names the label only in English
and forbids renaming it, so the model kept the English word inside a Russian sentence.

The labels are the screen's vocabulary, and the screen shows them in the student's language
(frontend/messages/{ru,kz,en}.json → review.classifications). This server carries the same names and tells the
model, beside the request, how the student sees each label: the one word to use. Nothing else of the request is
touched — the label itself stays the one the review gave.
"""

from __future__ import annotations

import re
from typing import Optional

# review.classifications of the site's messages, word for word (the Kazakh file is kz.json).
LABELS = {
    "ru": {"brilliant": "Блестящий", "great": "Отличный", "best": "Лучший", "excellent": "Превосходный",
           "good": "Хороший", "book": "Теория", "inaccuracy": "Неточность", "mistake": "Ошибка", "miss": "Промах",
           "blunder": "Зевок", "forced": "Вынужденный"},
    "kk": {"brilliant": "Керемет", "great": "Тамаша", "best": "Үздік", "excellent": "Өте жақсы", "good": "Жақсы",
           "book": "Дебют теориясы", "inaccuracy": "Дәлсіздік", "mistake": "Қате", "miss": "Өткізіп алу",
           "blunder": "Дөрекі қате", "forced": "Мәжбүрлі"},
}
LANGUAGE = {"ru": "Russian", "kk": "Kazakh"}
TAGS = ("review_move_explain", "game_recap")

_BLOCK = re.compile(r"^\s*<(?P<tag>[a-z][a-z_]{2,40})>\s.*</(?P=tag)>\s*$", re.DOTALL)
_LOCALE = re.compile(r"<locale>[^<]*\((?P<code>[a-z]{2})\)[^<]*</locale>")
_CLASSIFIED = re.compile(r"Review classified this move as:\s*(?P<label>[a-z]+)")


def answer_language(query: Optional[str]) -> Optional[str]:
    """"ru" | "kk" for a review request that asks its answer in one of them; None otherwise (English needs no
    names: the labels are English words)."""
    found = _BLOCK.match(query or "")
    if not found or found.group("tag") not in TAGS:
        return None
    code = _LOCALE.search(query)
    code = code.group("code") if code else ""
    return "kk" if code in ("kk", "kz") else "ru" if code == "ru" else None


def labels_note(query: Optional[str]) -> str:
    """The note that goes to the model beside a review request: how the student sees the labels. "" when *query*
    is not such a request or asks for English."""
    lang = answer_language(query)
    if not lang:
        return ""
    names = LABELS[lang]
    listed = ", ".join(f"{label} — «{name.lower()}»" for label, name in names.items())
    own = _CLASSIFIED.search(query or "")
    own = own.group("label") if own and own.group("label") in names else None
    lead = (f"The label of this move, «{own}», is shown to the student as «{names[own]}». " if own else "")
    return (f"[Review labels, as the student's screen shows them in {LANGUAGE[lang]}: {listed}. {lead}"
            f"The classification stays the one the review gave, but NAME it only by its {LANGUAGE[lang]} word — "
            f"never write the English label (not «{own or 'excellent'}», not in quotes, not in brackets): the whole "
            f"answer is in {LANGUAGE[lang]}. The words of the list are labels: do not praise or blame the move with "
            f"the word of ANOTHER label.]")
