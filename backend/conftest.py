"""
Root conftest.py — ensures backend/ is on sys.path for all tests.

This replaces the per-file sys.path.insert() hack in each test module.
"""

import os
import sys

# Add backend directory to sys.path so imports like `from api.X import Y` work
backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)


import pytest


@pytest.fixture(autouse=True)
def _reset_process_caches():
    """Process-level caches (course tree, membership) must not leak between
    tests. Only touches modules a test has already imported."""
    yield
    tree = sys.modules.get('services.course_tree')
    if tree is not None:
        tree.invalidate_course_tree()
    auth = sys.modules.get('utils.auth')
    if auth is not None and hasattr(auth, 'invalidate_membership_cache'):
        auth.invalidate_membership_cache()
    lessons = sys.modules.get('api.lessons')
    if lessons is not None:
        lessons._missing_rpcs.clear()
