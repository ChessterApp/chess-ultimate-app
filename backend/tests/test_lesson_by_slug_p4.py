"""
Nav speed P4 — GET /api/learn/<course>/<lesson>: the lesson's own progress and
its prerequisite's progress are one `user_progress` read (was two in series),
run alongside the membership/ceiling check.

Golden: tests/golden/lesson_by_slug.json was captured from the pre-P4 code on
this fixture (`CAPTURE_GOLDEN=1` rewrites it); every response must stay
byte-identical, including the 403 "Lesson locked" bodies.
"""

import json
import os

import pytest
from flask import Flask
from unittest.mock import patch

from tests.course_tree_fixture import FakeSupabase, TABLES, USER

GOLDEN_PATH = os.path.join(os.path.dirname(__file__), 'golden', 'lesson_by_slug.json')

# Prerequisites layered onto the shared fixture: completed, in-progress, never
# started, and none.
REQUIRES = {'l-1a2': 'l-1a1', 'l-1b1': 'l-2a2', 'l-2a1': 'l-1b1', 'l-2a2': 'l-1a1'}
LESSONS = [dict(lesson, requires_lesson_id=REQUIRES.get(lesson['id'])) for lesson in TABLES['lessons']]

PATHS = [
    '/api/learn/chess-basics/squares?locale=en',     # completed, no prerequisite
    '/api/learn/chess-basics/files?locale=ru',       # prerequisite completed
    '/api/learn/chess-basics/the-king?locale=en',    # prerequisite never started → locked
    '/api/learn/tactics/knight-fork?locale=en',      # prerequisite in progress → locked
    '/api/learn/tactics/queen-fork?locale=ru',       # no own progress, prerequisite completed
    '/api/learn/tactics/nope?locale=en',             # 404
]


@pytest.fixture
def client():
    from api.lessons import lessons_bp
    app = Flask(__name__)
    app.register_blueprint(lessons_bp)
    return app.test_client()


@pytest.fixture(autouse=True)
def fresh_caches():
    from services.course_tree import invalidate_course_tree
    from utils.auth import invalidate_membership_cache
    invalidate_course_tree()
    invalidate_membership_cache()
    with patch('utils.auth._decode_clerk_token', return_value={'sub': USER}):
        yield
    invalidate_course_tree()
    invalidate_membership_cache()


def make_fake():
    return FakeSupabase(tables=dict(TABLES, lessons=LESSONS, organization_members=[], subscriptions=[]))


def get(client, fake, path):
    with patch('api.lessons.supabase', fake), \
            patch('utils.auth._membership_supabase', return_value=fake):
        return client.get(path, headers={'Authorization': 'Bearer t'})


def capture(client):
    out = {}
    for path in PATHS:
        resp = get(client, make_fake(), path)
        out[path] = {'status': resp.status_code, 'body': resp.get_data(as_text=True)}
    return out


def test_responses_match_pre_p4_bytes(client):
    got = capture(client)
    if os.environ.get('CAPTURE_GOLDEN'):
        with open(GOLDEN_PATH, 'w') as f:
            json.dump(got, f, ensure_ascii=False, indent=1, sort_keys=True)
    with open(GOLDEN_PATH) as f:
        golden = json.load(f)
    assert got == golden


def test_one_progress_read_for_lesson_and_prerequisite(client):
    get(client, make_fake(), PATHS[0])  # warm the tree + membership cache
    for path in PATHS[1:4]:
        warm = make_fake()
        get(client, warm, path)
        assert [c for c in warm.calls if c == ('table', 'user_progress')] == [('table', 'user_progress')], path


def test_restricted_member_still_denied_above_ceiling(client):
    frozen = [{'user_id': USER, 'external_student_id': 's-1', 'link_status': 'frozen',
               'access_expires_at': None, 'external_source': 'chess_empire', 'id': 1}]
    fake = FakeSupabase(tables=dict(TABLES, lessons=LESSONS, organization_members=frozen, subscriptions=[]))
    resp = get(client, fake, '/api/learn/tactics/queen-fork?locale=en')
    assert resp.status_code == 403
    assert resp.get_json() == {'error': 'MEMBERSHIP_RESTRICTED', 'scope': 'level'}
