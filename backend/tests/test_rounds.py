"""Competition rounds, with a throw-away SQLite database and no broker:  pytest tests/test_rounds.py"""
import os
import tempfile

os.environ["DATABASE_URL"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(), "t.db")

import pytest                                                    # noqa: E402

from hydrofarm import db, rounds, scoring                        # noqa: E402
from hydrofarm.engine import ENGINE                              # noqa: E402


@pytest.fixture()
def crops(monkeypatch):
    db.Base.metadata.drop_all(db.engine)
    db.Base.metadata.create_all(db.engine)
    monkeypatch.setattr(ENGINE, "farms", {})
    monkeypatch.setattr(ENGINE, "flush_db", lambda: None)
    with db.Session() as s:
        for i, u in enumerate(("a", "b"), 1):
            s.add(db.User(id=i, username=u, name=u, role="student", pw_hash="x", mqtt_pw="x"))
        s.commit()
    monkeypatch.setattr(ENGINE, "uid", {"a": 1, "b": 2})

    def add(uid, avg, kwh=20.0):
        with db.Session() as s:
            c = db.Crop(user_id=uid, started_h=0, status="harvested", day=30, alive=12, yield_g=12 * avg, avg_w=avg,
                        grade="A", used={"energy_kWh": kwh})
            s.add(c)
            s.commit()
            return c.id
    return add


def test_new_round_empties_the_ranking_and_keeps_the_old_one(crops, monkeypatch):
    first = crops(1, 100, kwh=60.0)
    crops(2, 80)
    before = rounds.leaderboard()
    assert [r["username"] for r in before["rows"]] == ["a", "b"] and before["round"]["current"]

    out = rounds.start_new("กติกาใหม่")
    assert (out["n"], out["name"], out["kept"]) == (2, "กติกาใหม่", 2)
    assert rounds.leaderboard()["rows"] == []

    monkeypatch.setitem(scoring.SAVING_REF, "energy", 10.0)      # the rule changes later
    crops(2, 110, kwh=60.0)
    assert [r["username"] for r in rounds.leaderboard()["rows"]] == ["b"]
    old = rounds.leaderboard(1)
    assert old["rows"] == before["rows"] and old["rule"]["saving_ref"]["energy"] == 40.0
    assert rounds.round_of(rounds.load(), first)["n"] == 1 and rounds.round_of(rounds.load(), 3)["n"] == 2
    assert rounds.leaderboard(9) is None


def test_undo_merges_back(crops):
    assert rounds.undo_last() is None
    crops(1, 100)
    assert rounds.start_new()["name"] == "รอบที่ 2"
    crops(2, 110)
    assert rounds.undo_last()["n"] == 1
    assert {r["username"] for r in rounds.leaderboard()["rows"]} == {"a", "b"}


def test_deleted_student_leaves_the_old_ranking(crops, monkeypatch):
    crops(1, 100)
    crops(2, 80)
    rounds.start_new()
    monkeypatch.setattr(ENGINE, "uid", {"a": 1})
    assert [r["username"] for r in rounds.leaderboard(1)["rows"]] == ["a"]
