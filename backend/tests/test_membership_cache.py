"""Nav speed P3: cross-request membership cache behind require_active_membership
(allowed, denied never cached so a thaw is immediate, expiry after TTL, user
isolation, invalidation, failures not cached) and the backend write paths that
invalidate it."""

from unittest.mock import patch

import pytest
from flask import Flask, jsonify

from utils import auth as auth_mod
from utils.auth import (
    MEMBERSHIP_CACHE_TTL_SECONDS,
    invalidate_membership_cache,
    require_active_membership,
)


def member(user_id, link_status):
    return {'user_id': user_id, 'external_student_id': 's-1', 'link_status': link_status,
            'access_expires_at': None, 'external_source': 'chess_empire'}


class Members:
    """Fake Supabase over a mutable membership table; counts lookups."""

    def __init__(self):
        self.rows = {}
        self.lookups = 0
        self.fail = False

    def table(self, name):
        db = self

        class Query:
            def __init__(self):
                self.user = None

            def select(self, *_a, **_k):
                return self

            def eq(self, col, value):
                if col in ('user_id', 'clerk_user_id'):
                    self.user = value
                return self

            def in_(self, *_a, **_k):
                return self

            def order(self, *_a, **_k):
                return self

            def limit(self, *_a, **_k):
                return self

            def execute(self):
                if name == 'organization_members':
                    db.lookups += 1
                    if db.fail:
                        raise RuntimeError('supabase down')
                    rows = [db.rows[self.user]] if self.user in db.rows else []
                else:
                    rows = []
                return type('R', (), {'data': rows})()

        return Query()


@pytest.fixture
def db():
    members = Members()
    with patch('utils.auth._membership_supabase', return_value=members):
        yield members


@pytest.fixture
def client():
    app = Flask(__name__)

    @app.route('/guarded')
    @require_active_membership
    def guarded():
        return jsonify({'ok': True})

    return app.test_client()


def call(client, user_id):
    with patch('utils.auth._decode_clerk_token', return_value={'sub': user_id}):
        return client.get('/guarded', headers={'Authorization': 'Bearer t'}).status_code


def test_allowed_member_is_looked_up_once_across_requests(client, db):
    db.rows['u1'] = member('u1', 'verified')
    assert [call(client, 'u1') for _ in range(3)] == [200, 200, 200]
    assert db.lookups == 1


def test_denied_member_stays_denied_and_is_never_cached(client, db):
    db.rows['u1'] = member('u1', 'frozen')
    assert [call(client, 'u1') for _ in range(2)] == [403, 403]
    assert db.lookups == 2


def test_thawed_member_is_allowed_on_the_very_next_request(client, db):
    # No clock change and no invalidate call: whichever worker or path thawed
    # the student, the next request already sees Active.
    db.rows['u1'] = member('u1', 'frozen')
    assert call(client, 'u1') == 403
    db.rows['u1'] = member('u1', 'verified')
    assert call(client, 'u1') == 200


def test_frozen_after_ttl_is_denied(client, db):
    db.rows['u1'] = member('u1', 'verified')
    assert call(client, 'u1') == 200
    db.rows['u1'] = member('u1', 'frozen')
    assert call(client, 'u1') == 200  # within the TTL
    later = auth_mod.time.monotonic() + MEMBERSHIP_CACHE_TTL_SECONDS + 1
    with patch.object(auth_mod.time, 'monotonic', return_value=later):
        assert call(client, 'u1') == 403


def test_users_never_share_an_answer(client, db):
    db.rows['u1'] = member('u1', 'verified')
    db.rows['u2'] = member('u2', 'frozen')
    assert (call(client, 'u1'), call(client, 'u2'), call(client, 'u1')) == (200, 403, 200)


def test_invalidate_one_user(client, db):
    db.rows['u1'] = member('u1', 'verified')
    db.rows['u2'] = member('u2', 'verified')
    call(client, 'u1')
    call(client, 'u2')
    db.rows['u1'] = member('u1', 'frozen')
    invalidate_membership_cache('u1')
    assert call(client, 'u1') == 403
    call(client, 'u2')
    assert db.lookups == 3


def test_failed_lookup_fails_open_and_is_not_cached(client, db):
    db.rows['u1'] = member('u1', 'frozen')
    db.fail = True
    assert call(client, 'u1') == 200
    db.fail = False
    assert call(client, 'u1') == 403


def test_clerk_member_deleted_webhook_invalidates_that_user():
    from unittest.mock import MagicMock
    from routes import webhooks
    with patch.object(webhooks, '_get_supabase', return_value=MagicMock()), \
            patch.object(webhooks, '_resolve_org_id', return_value='org-1'), \
            patch.object(webhooks, 'invalidate_membership_cache') as invalidate:
        webhooks._handle_member_deleted({
            'organization': {'id': 'org_clerk', 'slug': 'demo'},
            'public_user_data': {'user_id': 'u1'},
        })
    invalidate.assert_called_once_with('u1')


def test_admin_remove_member_invalidates_that_user():
    from unittest.mock import MagicMock
    from routes import admin
    app = Flask(__name__)
    app.register_blueprint(admin.admin_bp)
    supabase = MagicMock()
    supabase.table.return_value.select.return_value.eq.return_value.eq.return_value \
        .single.return_value.execute.return_value.data = {'role': 'student'}
    with patch.object(admin, '_require_admin', return_value=None), \
            patch.object(admin, '_get_supabase', return_value=supabase), \
            patch.object(admin, '_get_clerk_org_id', return_value=None), \
            patch.object(admin, 'invalidate_membership_cache') as invalidate:
        app.test_client().delete('/api/admin/organizations/org-1/members/u1')
    invalidate.assert_called_once_with('u1')
