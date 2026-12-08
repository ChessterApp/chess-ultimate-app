"""08.12: a process the engine pool lost comes back on its own.

Stand 08.12, the engine slowed to the production server's pace on a busy machine: the review's scan answered «Stockfish
is not available» at once, eight calls of eight, then never again. A process that did not answer in time was killed,
its replacement did not start in time either (``_replace_one``) and was dropped — for good: the pool ran on what was
left, and with nothing left it refused every search for DOWN_RETRY_S and came back only when a search asked.
"""
import os
import stat
import sys
import time

import pytest

from src import engine_pool

FAKE = os.path.join(os.path.dirname(__file__), "..", "support", "fake_uci.py")
FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"


@pytest.fixture
def fake(tmp_path, monkeypatch):
    exe = tmp_path / "fake-stockfish"
    exe.write_text(f"#!/bin/sh\nexec {sys.executable} {os.path.abspath(FAKE)} \"$@\"\n")
    exe.chmod(exe.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("FAKE_UCI_LOG", str(tmp_path / "uci.log"))
    monkeypatch.setattr(engine_pool, "REVIVE_EVERY_S", 0.1)
    pools = []

    def make(size=2, mode="normal"):
        monkeypatch.setenv("FAKE_UCI_MODE", mode)
        pool = engine_pool.EnginePool(str(exe), size=size, hash_mb=32, recycle=5000)
        pools.append(pool)
        return pool

    yield make
    for p in pools:
        p.close()


def _until(cond, seconds=10.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.05)
    return cond()


@pytest.mark.unit
def test_a_process_whose_restart_failed_is_started_again(fake, monkeypatch):
    pool = fake(size=2, mode="deaf")
    assert pool.start() and pool.status()["processes"] == 2
    monkeypatch.setattr(engine_pool, "START_TIMEOUT_S", 0.4)
    monkeypatch.setenv("FAKE_UCI_MODE", "mute")                         # the replacement does not start in time
    assert "error" in pool.search(FEN, go="movetime 50", multipv=1, timeout=0.2)
    assert _until(lambda: pool.status()["processes"] == 1)              # one lost, as before
    monkeypatch.setenv("FAKE_UCI_MODE", "normal")                       # the host has CPU again
    monkeypatch.setattr(engine_pool, "START_TIMEOUT_S", 10.0)
    assert _until(lambda: pool.status()["processes"] == 2 and pool.status()["revived"] == 1)
    assert pool.status()["down"] is None


@pytest.mark.unit
def test_a_pool_with_no_process_left_comes_back_without_a_search_asking(fake, monkeypatch):
    pool = fake(size=2, mode="deaf")
    assert pool.start()
    monkeypatch.setattr(engine_pool, "START_TIMEOUT_S", 0.4)
    monkeypatch.setattr(engine_pool, "REVIVE_EVERY_S", 30.0)            # no round yet: the state as it was before 08.12
    monkeypatch.setenv("FAKE_UCI_MODE", "mute")
    import threading

    lost = [threading.Thread(target=pool.search, args=(FEN,), kwargs={"go": "movetime 50", "multipv": 1, "timeout": 0.2})
            for _ in range(2)]
    for t in lost:
        t.start()
    for t in lost:
        t.join()
    assert _until(lambda: pool.status()["processes"] == 0)
    assert pool.status()["down"] and "could not restart" in pool.status()["down"]
    t0 = time.monotonic()
    refused = pool.search(FEN, go="depth 3", multipv=1)                 # refused at once, not made to wait for a start
    assert "error" in refused and time.monotonic() - t0 < 0.5
    monkeypatch.setenv("FAKE_UCI_MODE", "normal")
    monkeypatch.setattr(engine_pool, "START_TIMEOUT_S", 10.0)
    assert pool._revive_one() and pool._revive_one()                    # what the maintenance does, one a round
    assert pool.status()["processes"] == 2 and pool.status()["down"] is None and pool.status()["revived"] == 2
    assert "output" in pool.search(FEN, go="depth 3", multipv=1)        # long before DOWN_RETRY_S
    assert pool._revive_one() is False and pool.status()["processes"] == 2   # never above its size


@pytest.mark.unit
def test_a_pool_that_could_not_start_is_brought_up_by_the_maintenance(fake, monkeypatch):
    monkeypatch.setattr(engine_pool, "START_TIMEOUT_S", 0.4)
    pool = fake(size=2, mode="mute")
    assert pool.start() is False and "could not start" in pool.status()["down"]
    assert "error" in pool.search(FEN, go="depth 3", multipv=1)
    monkeypatch.setenv("FAKE_UCI_MODE", "normal")
    monkeypatch.setattr(engine_pool, "START_TIMEOUT_S", 10.0)
    assert _until(lambda: pool.status()["processes"] == 2)
    assert pool.status()["down"] is None and "output" in pool.search(FEN, go="depth 3", multipv=1)


@pytest.mark.unit
def test_a_missing_binary_is_not_started_in_rounds(tmp_path, monkeypatch):
    monkeypatch.setattr(engine_pool, "REVIVE_EVERY_S", 0.05)
    pool = engine_pool.EnginePool(str(tmp_path / "no-such-engine"), size=2, hash_mb=32, recycle=5000)
    try:
        assert pool.start() is False and "not found" in pool.status()["down"]
        time.sleep(0.4)
        assert pool.status()["processes"] == 0 and pool.status()["revived"] == 0 and pool._no_binary
    finally:
        pool.close()


@pytest.mark.unit
def test_a_closed_pool_stays_closed(fake):
    pool = fake(size=2)
    assert pool.start()
    pool.close()
    time.sleep(0.4)
    assert pool.status()["processes"] == 0 and pool._revive_one() is False
