"""Competition rounds.  Starting a new round empties the leaderboard without deleting any crop.

Kept in the `settings` table under "rounds": a list of {n, name, after_id, at, final}, the last one being the
current round.  A crop belongs to the last round whose after_id is below the crop's id, so only crops planted after
the button was pressed count.  `final` is written when a round is closed: the ranking, the rule and every score as
they were then, so later changes to the rules never alter the result of an old round.
"""
from __future__ import annotations

from sqlalchemy import func, select

from . import db
from .engine import ENGINE
from .scoring import BAHT_PER_KWH, GROWTH_REF, SAVING_REF, WEIGHTS, best_per_user, crop_score

KEY = "rounds"
SCORE_KEYS = ("score", "pts_growth", "pts_survival", "pts_saving")


def crop_json(c: db.Crop) -> dict:
    return {"id": c.id, "status": c.status, "day": round(c.day or 0, 1), "alive": c.alive, "yield_g": c.yield_g,
            "avg_w": c.avg_w, "grade": c.grade, "used": c.used or {}, "started_h": c.started_h, "ended_h": c.ended_h,
            "ended_at": c.ended_at.isoformat() if c.ended_at else None}


def rule() -> dict:
    return {"weights": WEIGHTS, "growth_ref": GROWTH_REF, "saving_ref": SAVING_REF, "baht_per_kwh": BAHT_PER_KWH}


def load() -> list[dict]:
    return (db.get_setting(KEY) or {}).get("list") or [{"n": 1, "name": "รอบที่ 1", "after_id": 0, "at": None, "final": None}]


def round_of(rounds: list[dict], crop_id: int) -> dict:
    return next(r for r in reversed(rounds) if crop_id > r["after_id"] or r is rounds[0])


def _scored(after_id: int) -> list[dict]:
    with db.Session() as s:
        rows = s.execute(select(db.Crop, db.User.username, db.User.name).join(db.User, db.User.id == db.Crop.user_id)
                         .where(db.Crop.status == "harvested", db.Crop.id > after_id)).all()
    return [dict(crop_json(c), username=un, name=nm, **crop_score(c.day, c.alive, c.yield_g, c.avg_w, c.used))
            for c, un, nm in rows]


def leaderboard(n: int | None = None) -> dict | None:
    """Ranking of round n (default: the current one); None if there is no such round."""
    rounds = load()
    r = rounds[-1] if n is None else next((x for x in rounds if x["n"] == n), None)
    if r is None:
        return None
    if r["final"]:
        rows = [x for x in r["final"]["rows"] if x["username"] in ENGINE.uid]      # deleted students disappear
        rl = r["final"]["rule"]
    else:
        rows, rl = best_per_user(_scored(r["after_id"])), rule()
    return {"rows": rows, "rule": rl, "round": {"n": r["n"], "name": r["name"], "at": r["at"], "current": r is rounds[-1]},
            "rounds": [{"n": x["n"], "name": x["name"], "at": x["at"]} for x in rounds]}


def start_new(name: str = "") -> dict:
    """Stop every growing farm, freeze the current ranking and open a new round."""
    with ENGINE.lock:                                    # nobody can plant between the stop and the cut-off
        growing = [u for u, f in ENGINE.farms.items() if f.status == "growing"]
        for u in growing:
            ENGINE.stop_crop(u, "abandon", by="อาจารย์เริ่มรอบแข่งใหม่")
        with db.Session() as s:
            last_id = s.scalar(select(func.max(db.Crop.id))) or 0
    ENGINE.flush_db()                                    # harvests still in the write queue belong to the old round
    rounds = load()
    old = rounds[-1]
    scored = _scored(old["after_id"])
    scored = [x for x in scored if x["id"] <= last_id]
    old["final"] = {"rows": best_per_user(scored), "rule": rule(),
                    "scores": {str(x["id"]): {k: x[k] for k in SCORE_KEYS} for x in scored}}
    n = old["n"] + 1
    rounds.append({"n": n, "name": name.strip()[:60] or f"รอบที่ {n}", "after_id": last_id,
                   "at": db.now().isoformat(), "final": None})
    db.put_setting(KEY, {"list": rounds})
    return {"n": n, "name": rounds[-1]["name"], "stopped": len(growing), "kept": len(old["final"]["rows"])}


def undo_last() -> dict | None:
    """Drop the newest round; its crops count in the previous round again.  None if only the first round exists."""
    rounds = load()
    if len(rounds) < 2:
        return None
    rounds.pop()
    rounds[-1]["final"] = None
    db.put_setting(KEY, {"list": rounds})
    return {"n": rounds[-1]["n"], "name": rounds[-1]["name"]}
