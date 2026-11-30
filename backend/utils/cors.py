"""CORS setup shared by app.py and its tests."""

from flask_cors import CORS

# Browsers may reuse a preflight answer this long (Chrome caps it at 2 h,
# Firefox at 24 h), so an authenticated call stops costing two round trips.
CORS_PREFLIGHT_MAX_AGE = 86400


def configure_cors(app, origins):
    CORS(app, origins=origins, supports_credentials=True, max_age=CORS_PREFLIGHT_MAX_AGE)
