"""Unit tests of the ranking score:  pytest tests/test_scoring.py"""
from hydrofarm.scoring import WEIGHTS, best_per_user, crop_score


def test_weights():
    assert WEIGHTS == {"growth": 40, "survival": 20, "saving": 40}


def test_worked_example():
    # 126.9 g on day 30, 12 plants, 23.6 L, 307 mL, 66.2 kWh -> 40 + 20 + 40/3*(1 + 1 + 40/43.47)
    r = crop_score(30, 12, 1522.8, 126.9, {"water_L": 23.6, "a_mL": 153.5, "b_mL": 153.5, "energy_kWh": 66.2})
    assert (r["pts_growth"], r["pts_survival"], r["pts_saving"], r["score"]) == (40, 20, 38.9, 98.9)


def test_electricity_cost():
    assert crop_score(30, 12, 1500, 125, {"energy_kWh": 66.2})["energy_baht"] == 264.8      # 4 baht/kWh
    assert crop_score(30, 12, 1500, 125, {})["energy_baht"] == 0


def test_perfect_crop_is_100_and_empty_crop_is_0():
    assert crop_score(30, 12, 1800, 150, {"energy_kWh": 5})["score"] == 100
    assert crop_score(30, 0, 0, 0, {})["score"] == 0
    assert crop_score(0, 0, 0, 0, None)["score"] == 0


def test_neglected_crop_gets_little_for_saving():
    assert crop_score(30, 2, 60, 30, {"energy_kWh": 1})["pts_saving"] < 16      # electricity alone is full, water and fertiliser near 0


def test_best_crop_per_student():
    rows = [{"id": i, "username": u, "score": s, "yield_g": y} for i, u, s, y in
            [(1, "a", 50, 9), (2, "a", 80, 5), (3, "b", 80, 7), (4, "c", 10, 1)]]
    out = best_per_user(rows)
    assert [(r["username"], r["id"], r["rounds"]) for r in out] == [("b", 3, 1), ("a", 2, 2), ("c", 4, 1)]
