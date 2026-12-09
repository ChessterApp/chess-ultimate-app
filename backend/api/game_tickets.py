"""
Game start tickets — `POST /api/puzzles/start-ticket` (services/game_tickets.py).

Body: {"game": "puzzle_rush" | "tug_of_war"}. Puzzle Rush and Tug of War ask
for a ticket before every game. Signed-in callers send the Clerk bearer token;
a guest (no token) cannot be identified, so their ticket is always granted. A
token that is sent but invalid is a 401, never a silent guest ticket.
"""

from flask import Blueprint, jsonify, request

from services import game_tickets
from utils.auth import _caller_user_id

game_tickets_bp = Blueprint('game_tickets', __name__)


@game_tickets_bp.errorhandler(game_tickets.TicketError)
def _handle_ticket_error(e):
    return jsonify({'error': e.code, **e.payload}), e.status


@game_tickets_bp.route('/api/puzzles/start-ticket', methods=['POST'])
def start_ticket():
    game = (request.get_json(silent=True) or {}).get('game')
    if game not in game_tickets.GAMES:
        return jsonify({'error': 'invalid_game'}), 400
    if not request.headers.get('Authorization', '').startswith('Bearer '):
        return jsonify({'allowed': True, 'plan': 'guest', 'used': None, 'limit': None,
                        'remaining': None, 'resets_at': None})
    user_id = _caller_user_id()
    if not user_id:
        return jsonify({'error': 'invalid_token'}), 401
    return jsonify(game_tickets.claim_start(user_id, game))
