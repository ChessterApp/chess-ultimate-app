"""CORS preflight caching: app.py's configure_cors adds Access-Control-Max-Age
while keeping the origin whitelist and credentials behaviour."""

from flask import Flask, jsonify

from utils.cors import CORS_PREFLIGHT_MAX_AGE, configure_cors


def _client():
    app = Flask(__name__)
    configure_cors(app, ['https://chesster.io'])

    @app.route('/api/courses', methods=['GET'])
    def courses():
        return jsonify({'ok': True})

    return app.test_client()


def _preflight(client, origin):
    return client.options('/api/courses', headers={
        'Origin': origin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
    })


def test_preflight_carries_max_age():
    resp = _preflight(_client(), 'https://chesster.io')
    assert resp.headers['Access-Control-Max-Age'] == str(CORS_PREFLIGHT_MAX_AGE) == '86400'
    assert resp.headers['Access-Control-Allow-Origin'] == 'https://chesster.io'
    assert resp.headers['Access-Control-Allow-Credentials'] == 'true'


def test_unknown_origin_still_rejected():
    resp = _preflight(_client(), 'https://evil.example.com')
    assert 'Access-Control-Allow-Origin' not in resp.headers
