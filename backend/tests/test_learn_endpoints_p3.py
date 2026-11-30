"""
Nav speed P3 — Learn endpoints on the shared course tree + optional SQL RPCs.

Golden: every response must be byte-identical to what the pre-P3 code returned
on the same fixture (tests/golden/learn_endpoints.json was captured from it),
on a cold and a warm cache, through the Python path and through the RPC path.
Query counts are asserted per endpoint (see NAV_SPEED_P3_REPORT.md).
"""

import json
import os

import pytest
from flask import Flask
from unittest.mock import patch

from tests.course_tree_fixture import FakeSupabase, RPCS, TABLES, USER

GOLDEN = json.load(open(os.path.join(os.path.dirname(__file__), 'golden', 'learn_endpoints.json')))
PROGRESS = '/api/courses/progress'
DERIVED = '/api/gamification/derived-profile'
RPC_PATHS = (PROGRESS, DERIVED)


@pytest.fixture
def client():
    from api.lessons import lessons_bp
    app = Flask(__name__)
    app.register_blueprint(lessons_bp)
    return app.test_client()


@pytest.fixture(autouse=True)
def auth():
    with patch('utils.auth._decode_clerk_token', return_value={'sub': USER}):
        yield


def make_fake(**kwargs):
    tables = dict(TABLES, organization_members=kwargs.pop('members', []), subscriptions=[])
    return FakeSupabase(tables=tables, **kwargs)


def get(client, fake, path):
    with patch('api.lessons.supabase', fake), \
            patch('utils.auth._membership_supabase', return_value=fake):
        return client.get(path, headers={'Authorization': 'Bearer t'})


@pytest.mark.parametrize('path', sorted(GOLDEN))
def test_python_path_matches_pre_p3_bytes_cold_and_warm(client, path):
    for _ in ('cold', 'warm'):
        resp = get(client, make_fake(), path)
        assert resp.status_code == GOLDEN[path]['status']
        assert resp.get_data(as_text=True) == GOLDEN[path]['body']


@pytest.mark.parametrize('path', RPC_PATHS)
def test_rpc_path_matches_pre_p3_bytes(client, monkeypatch, path):
    monkeypatch.setenv('LEARN_STATS_RPC', '1')
    fake = make_fake(rpcs=RPCS)
    resp = get(client, fake, path)
    assert resp.get_data(as_text=True) == GOLDEN[path]['body']
    # Cold or not, the whole answer is one round trip.
    assert fake.calls == [('rpc', fake.calls[0][1])]


@pytest.mark.parametrize('path', RPC_PATHS)
def test_rpc_flag_on_without_migration_falls_back_once(client, monkeypatch, path):
    monkeypatch.setenv('LEARN_STATS_RPC', '1')
    first = make_fake()  # no RPCs registered → PGRST202 "function not found"
    assert get(client, first, path).get_data(as_text=True) == GOLDEN[path]['body']
    assert first.count('rpc') == 1

    second = make_fake()
    assert get(client, second, path).get_data(as_text=True) == GOLDEN[path]['body']
    assert second.count('rpc') == 0  # remembered as missing


def test_rpc_transient_error_falls_back_and_retries_next_time(client, monkeypatch):
    monkeypatch.setenv('LEARN_STATS_RPC', '1')

    def boom(*_args, **_kwargs):
        raise RuntimeError('connection reset')

    fake = make_fake(rpcs={'learn_course_progress_counts': boom})
    assert get(client, fake, PROGRESS).get_data(as_text=True) == GOLDEN[PROGRESS]['body']
    fake = make_fake(rpcs=RPCS)
    get(client, fake, PROGRESS)
    assert fake.count('rpc') == 1


@pytest.mark.parametrize('path', RPC_PATHS)
def test_flag_off_never_calls_rpc(client, path):
    fake = make_fake(rpcs=RPCS)
    get(client, fake, path)
    assert fake.count('rpc') == 0


# ─── Query counts (pre-P3 → P3) ─────────────────────────────────────────────

def _counts(client, path):
    cold, warm = make_fake(), make_fake()
    get(client, cold, path)
    get(client, warm, path)
    return cold.calls, warm.calls


def test_courses_progress_warm_is_one_query(client):
    cold, warm = _counts(client, PROGRESS)
    assert len(cold) == 4        # tree (3 reads, run in parallel) + progress; was 4 sequential
    assert warm == [('table', 'user_progress')]  # was 3


def test_derived_profile_warm_is_one_query(client):
    cold, warm = _counts(client, DERIVED)
    assert len(cold) == 4        # was 7 sequential (2 per course)
    assert warm == [('table', 'user_progress')]  # was 2


def test_learn_course_warm_is_one_query(client):
    cold, warm = _counts(client, '/api/learn/tactics?locale=ru')
    assert sorted(cold) == sorted([
        ('table', 'courses'), ('table', 'modules'), ('table', 'lessons'),
        ('table', 'organization_members'), ('table', 'user_progress'),
    ])
    # Was 4 (membership, modules, lessons, progress); membership is cached now.
    assert warm == [('table', 'user_progress')]


def test_public_tree_endpoints_warm_are_zero_queries(client):
    for path in ('/api/courses?locale=ru', '/api/courses/c-1/modules?locale=ru'):
        _, warm = _counts(client, path)
        assert warm == []  # was 1 each


# ─── Safety ─────────────────────────────────────────────────────────────────

def test_restricted_member_still_denied_above_ceiling(client):
    frozen = [{'user_id': USER, 'external_student_id': 's-1', 'link_status': 'frozen',
               'access_expires_at': None, 'external_source': 'chess_empire', 'id': 1}]
    # Course 1 is 2/3 complete → ceiling is level 1; level 2 (tactics) is locked.
    resp = get(client, make_fake(members=frozen), '/api/learn/tactics?locale=ru')
    assert resp.status_code == 403
    assert resp.get_json() == {'error': 'MEMBERSHIP_RESTRICTED', 'scope': 'level'}
    resp = get(client, make_fake(members=frozen), '/api/learn/chess-basics?locale=en')
    assert resp.status_code == 200


def test_lesson_view_does_not_leak_into_the_shared_tree(client):
    resp = get(client, make_fake(), '/api/learn/chess-basics/squares?locale=en')
    assert resp.status_code == 200
    assert resp.get_json()['progress_status'] == 'completed'
    resp = get(client, make_fake(), '/api/learn/chess-basics?locale=en')
    assert resp.get_data(as_text=True) == GOLDEN['/api/learn/chess-basics?locale=en']['body']
