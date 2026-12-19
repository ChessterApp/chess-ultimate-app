"""Unit tests for the online/fast-game filter in scripts/mine_positional_exercises.py."""

import os
import sys

import pytest

sys.path.insert(
    0,
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"),
)

from mine_positional_exercises import classical, ko_tiebreak, slow_time_control  # noqa: E402


def row(event, site="Wijk aan Zee NED", welo=2700, belo=2700):
    return (1, "A", "B", welo, belo, event, site, 2025, 0, 0)


@pytest.mark.parametrize("event", [
    "Total Chess Pilot GpD",
    "Superbet Rapid 2024",
    "Tata Steel India Blitz",
    "Tata Steel India 2023",
    "Croatia GCT 2023",
    "Champions Chess Tour Finals",
    "Titled Tuesday 12th Mar",
    "Speed Chess Championship",
    "Armageddon Asia",
    "Bullet Chess Ch",
    "Esports World Cup 2025",
    "Gibraltar Masters TB",
    "78th ch-ITA TB 2018",
    "Corsican Circuit Final",
    "16th Corsica Masters KO",
    "Clock Simul Hamburg",
    "Global Chess League 2023",
    "Checkmate: USA vs India",
    "Online Olympiad 2021",
    "Lichess Titled Arena",
    "Chess.com Global Ch",
    "Freestyle Chess Weissenhaus",
    "Champions Showdown 960",
])
def test_fast_and_online_events_rejected(event):
    assert not classical(row(event))


def test_fast_site_rejected():
    assert not classical(row("Spring Classic", site="lichess.org INT"))
    assert not classical(row("Spring Classic", site="Chess.com"))


@pytest.mark.parametrize("event", [
    "77th Tata Steel GpA",
    "6th Norway Chess 2018",
    "Bundesliga 2025-26",
    "45th Olympiad 2024",
    "ch-RUS HL 2021",
    "13th World Teams Play-off",
    "8th Sharjah Masters B",
    "Saint Charbel Cup 4 2026",
])
def test_classical_events_kept(event):
    assert classical(row(event))


def test_low_elo_rejected():
    assert not classical(row("6th Norway Chess 2018", welo=2299))
    assert not classical(row("6th Norway Chess 2018", belo=None))


@pytest.mark.parametrize("tc", [None, "", "-", "?", "5400+30", "40/7200:3600", "40/5400+30:1800+30", "3600"])
def test_slow_or_unknown_time_control_kept(tc):
    assert slow_time_control(tc)


@pytest.mark.parametrize("tc", ["180", "180+2", "300", "900+10", "1500+10", "3599", "40/1800:900", "*60"])
def test_fast_time_control_rejected(tc):
    assert not slow_time_control(tc)


@pytest.mark.parametrize("event,rnd,tiebreak", [
    ("FIDE World Cup 2015", "2.6", True),     # game 6 of a match: tiebreak
    ("FIDE World Cup 2015", "2.2", False),    # classical game 2
    ("PGNiG TERMIKA POL Cup KO", "1.3", True),
    ("Vladimir Dvorkovich Mem 2014", "4.8", False),  # Swiss: round 4, board 8
    ("FIDE World Cup 2021", None, False),
])
def test_ko_tiebreak(event, rnd, tiebreak):
    assert ko_tiebreak(event, rnd) is tiebreak
