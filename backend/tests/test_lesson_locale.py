"""
Lesson locale — the site's `locale` param decides the language; Accept-Language
is only a fallback when the param is missing or unknown.
"""

import pytest
from flask import Flask

from api.lessons import get_locale, localize

app = Flask(__name__)


@pytest.mark.parametrize('query, headers, expected', [
    ('?locale=en', {'Accept-Language': 'ru-RU,ru;q=0.9'}, 'en'),
    ('?locale=kz', {}, 'kk'),
    ('?locale=kk', {}, 'kk'),
    ('?locale=ru', {}, 'ru'),
    ('?locale=KZ', {'Accept-Language': 'ru-RU,ru;q=0.9'}, 'kk'),
    ('', {'Accept-Language': 'ru-RU,ru;q=0.9'}, 'ru'),
    ('?locale=xx', {'Accept-Language': 'ru-RU,ru;q=0.9'}, 'ru'),
    ('', {}, 'en'),
])
def test_get_locale(query, headers, expected):
    with app.test_request_context(f'/api/courses{query}', headers=headers):
        assert get_locale() == expected


def test_localize_kk_missing_title_keeps_base_title():
    row = {'title': 'Knight Fork', 'title_kk': None, 'description': 'Base', 'description_kk': 'Аша'}
    out = localize(row, 'kk')
    assert out['title'] == 'Knight Fork'
    assert out['description'] == 'Аша'
