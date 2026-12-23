"""Ranking score of a harvested crop (0-100), used by the leaderboard and the teacher's CSV export.

    score = 40 growth + 20 survival + 40 saving

- growth   : mean fresh weight per surviving plant per day; full marks at 4 g/day (120 g on day 30 = grade A)
- survival : plants alive at harvest / 12
- saving   : water, electricity and fertiliser used *per kg harvested*, one third each. Full marks at or below the
             reference; twice the reference gives half marks. Dividing by the harvest means that saving by neglecting
             the crop does not pay. The solution the tank starts with counts as used.

Change the weights or references here; past crops are re-scored automatically because nothing is stored.
"""
from __future__ import annotations

from .sim.model import EC_PER_ML_PER_L, N_PLANTS, START_EC, START_VOL_L

WEIGHTS = {"growth": 40.0, "survival": 20.0, "saving": 40.0}
GROWTH_REF = 4.0                                             # g per plant per day
SAVING_REF = {"water": 40.0, "energy": 40.0, "fert": 400.0}  # L, kWh, mL (A+B) per kg harvested
BAHT_PER_KWH = 4.0                                           # electricity price, shown only; not part of the score
START_FERT_ML = START_EC * START_VOL_L / EC_PER_ML_PER_L     # A+B already in the starting solution (300 mL)


def crop_score(day: float, alive: int, yield_g: float, avg_w: float, used: dict | None) -> dict:
    """Score and its parts for one harvested crop."""
    u = used or {}
    kg = (yield_g or 0.0) / 1000.0
    total = {"water": START_VOL_L + u.get("water_L", 0.0), "energy": u.get("energy_kWh", 0.0),
             "fert": START_FERT_ML + u.get("a_mL", 0.0) + u.get("b_mL", 0.0)}
    per_kg = {k: v / kg if kg > 0 else None for k, v in total.items()}
    part = {k: 0.0 if v is None else 1.0 if v <= SAVING_REF[k] else SAVING_REF[k] / v for k, v in per_kg.items()}
    per_day = (avg_w or 0.0) / day if day and day > 0 else 0.0
    pts = {"growth": WEIGHTS["growth"] * min(1.0, per_day / GROWTH_REF),
           "survival": WEIGHTS["survival"] * (alive or 0) / N_PLANTS,
           "saving": WEIGHTS["saving"] * sum(part.values()) / len(part)}
    return {"score": round(sum(pts.values()), 1), "g_per_day": round(per_day, 2),
            "energy_baht": round(total["energy"] * BAHT_PER_KWH, 2),
            **{f"pts_{k}": round(v, 1) for k, v in pts.items()},
            **{f"{k}_per_kg": None if v is None else round(v, 1) for k, v in per_kg.items()}}


def best_per_user(rows: list[dict]) -> list[dict]:
    """Keep each student's best crop, best score first (ties: heavier harvest, then the earlier crop)."""
    best: dict[str, dict] = {}
    rounds: dict[str, int] = {}
    for r in sorted(rows, key=lambda r: (-r["score"], -(r["yield_g"] or 0), r["id"])):
        rounds[r["username"]] = rounds.get(r["username"], 0) + 1
        best.setdefault(r["username"], r)
    return [dict(r, rounds=rounds[u]) for u, r in best.items()]
