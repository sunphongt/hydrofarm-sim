"""Unit tests of the crop model and command parser (no database or broker needed):  pytest tests/test_model.py"""
from hydrofarm.engine import parse_command
from hydrofarm.sim.model import Farm, environment, grade, HARVEST_DAY, N_PLANTS


def new_farm(owner="s1"):
    f = Farm(owner=owner)
    f.start(1, 8.0, environment(8.0))
    f.act["pump"] = True
    return f


def run(f, hours, h0=8.0, dt_h=0.25, speed=24, controller=None):
    """Step the farm; dt_real follows the class speed so fast actuators behave as in the engine."""
    h = h0
    dt_real = dt_h * 3600 / speed
    until = {}
    real = 0.0
    while h < h0 + hours and f.status == "growing":
        if controller:
            controller(f, h, real, until)
        for a, t in list(until.items()):
            if real >= t:
                f.act[a] = False
                until.pop(a)
        f.step(environment(h), dt_h, dt_real, h)
        h += dt_h
        real += dt_real
    return h


def good_controller(f, h, real, until):
    if f.level < 60:
        f.act["refill"] = True
    elif f.level > 85:
        f.act["refill"] = False
    if f.ph > 6.3 and "ph_down" not in until:
        f.act["ph_down"] = True
        until["ph_down"] = real + 0.5
    if f.ec < 0.9 and "dose_a" not in until:
        f.act["dose_a"] = f.act["dose_b"] = True
        until["dose_a"] = until["dose_b"] = real + 1
    f.act["chiller"] = f.tw > (21 if f.act.get("chiller") else 22)
    f.act["light"] = 6 <= h % 24 < 22


def test_start_state():
    f = new_farm()
    s = f.summary(8.0)
    assert s["status"] == "growing" and s["alive"] == N_PLANTS and s["day"] == 0
    assert abs(f.ec - 1.0) < 0.01 and abs(f.ph - 6.0) < 0.01


def test_same_owner_and_crop_give_same_plants():
    assert new_farm("a").w == new_farm("a").w
    assert new_farm("a").w != new_farm("b").w


def test_good_control_reaches_grade_a():
    f = new_farm()
    run(f, 24 * (HARVEST_DAY + 0.5), dt_h=0.1, speed=360, controller=good_controller)
    s = f.summary(8.0 + 24 * (HARVEST_DAY + 0.5))
    assert s["can_harvest"] and s["alive"] == N_PLANTS
    assert grade(s["avg_w"]) == "A", s["avg_w"]


def test_pump_off_kills_the_crop():
    f = new_farm()
    f.act["pump"] = False
    run(f, 24 * 5)
    assert f.status == "dead" and f.summary(0)["day"] > 0      # day of death is kept


def test_dosing_and_ph_down_act_in_real_seconds():
    f = new_farm()
    ec0, ph0 = f.ec, f.ph
    f.act.update(dose_a=True, dose_b=True)
    f.step(environment(8.0), 0.01, 10.0, 8.0)                      # 10 real seconds
    assert f.ec > ec0 + 0.05
    f.act.update(dose_a=False, dose_b=False, ph_down=True)
    f.step(environment(8.0), 0.01, 2.0, 8.0)
    assert f.ph < ph0 - 0.05


def test_save_and_restore():
    f = new_farm()
    run(f, 48)
    g = Farm.from_dict(f.to_dict())
    assert g.summary(56.0) == f.summary(56.0)


def test_parse_command():
    assert parse_command("ON") == (True, None)
    assert parse_command("off") == (False, None)
    assert parse_command("1") == (True, None)
    assert parse_command('{"state":"ON","duration":2}') == (True, 2.0)
    assert parse_command('{"state":"ON","duration":99999}') == (True, 600.0)
    assert parse_command('{"state":"OFF","duration":5}') == (False, None)
    assert parse_command("maybe") is None
    assert parse_command("{bad json") is None
