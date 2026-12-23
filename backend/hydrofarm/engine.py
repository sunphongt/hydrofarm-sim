"""Simulation engine: class clock, all farms, command handling, MQTT publishing and saving.

Runs as one background thread inside the single gunicorn worker.  All farm data are guarded by
``self.lock``; database writes go through a queue to a separate thread so the clock never waits
for the database.
"""
from __future__ import annotations

import json
import logging
import math
import queue
import random
import threading
import time

from sqlalchemy.exc import IntegrityError

from sqlalchemy import select

from . import config, db, topics as T
from .bus import Bus
from .sim.model import ACTUATORS, FAST_ACTUATORS, MAX_ON_REAL_S, Farm, environment, grade

log = logging.getLogger("hydrofarm.engine")
MAX_SPEED = 86400.0          # 1 simulated day per real second
MAX_STEP_H = 0.25

ON_WORDS = {"on", "1", "true", "open", "start", "เปิด"}
OFF_WORDS = {"off", "0", "false", "close", "stop", "ปิด"}


def parse_command(payload: str):
    """'ON' / 'OFF' / 1 / 0 / true / false, or JSON {"state": "ON", "duration": 5} (duration in real seconds).
    Returns (on: bool, duration_s: float | None) or None when the payload is not understood."""
    p = payload.strip()
    if p.startswith("{"):
        try:
            d = json.loads(p)
        except ValueError:
            return None
        st = d.get("state", d.get("on", d.get("value")))
        dur = d.get("duration", d.get("for"))
        res = parse_command(str(st).lower() if not isinstance(st, bool) else ("on" if st else "off"))
        if res is None:
            return None
        try:
            dur = float(dur) if dur is not None else None
        except (TypeError, ValueError):
            dur = None
        if dur is not None:
            dur = max(0.1, min(dur, 600.0))
        return res[0], dur if res[0] else None
    w = p.lower().strip('"')
    if w in ON_WORDS:
        return True, None
    if w in OFF_WORDS:
        return False, None
    return None


def clock_text(sim_h: float) -> str:
    hod = sim_h % 24
    return f"{int(hod):02d}:{int((hod % 1) * 60):02d}"


class Engine:
    def __init__(self):
        self.lock = threading.RLock()
        self.farms: dict[str, Farm] = {}
        self.uid: dict[str, int] = {}
        self.names: dict[str, str] = {}
        self.roles: dict[str, str] = {}
        self.mqtt_pw: dict[str, str] = {}
        self.sim_h = 8.0
        self.speed = config.DEFAULT_SPEED
        self.paused = False
        self.bus = Bus(self)
        self._dbq: queue.Queue = queue.Queue()
        self._rnd = random.Random()
        self._stop = threading.Event()
        self.started = False
        self.last_tick = 0.0

    # ------------------------------------------------------------ startup
    def load(self):
        clk = db.get_setting("clock", {})
        self.sim_h = float(clk.get("sim_h", 8.0))
        self.speed = float(clk.get("speed", config.DEFAULT_SPEED))
        self.paused = bool(clk.get("paused", False))
        with db.Session() as s:
            rows = {r.user_id: r.state for r in s.scalars(select(db.FarmRow))}
            for u in s.scalars(select(db.User)):
                self._register(u, rows.get(u.id))
        log.info("loaded %d farms, class time %.1f h, speed %.0fx", len(self.farms), self.sim_h, self.speed)

    def _register(self, u: db.User, state: dict | None = None):
        self.uid[u.username] = u.id
        self.names[u.username] = u.name
        self.roles[u.username] = u.role
        self.mqtt_pw[u.username] = u.mqtt_pw
        if state:
            try:
                self.farms[u.username] = Farm.from_dict(state)
                return
            except Exception:
                log.exception("could not restore farm of %s; starting empty", u.username)
        f = Farm(owner=u.username)
        f.tw = environment(self.sim_h)["air_temp"] - 1
        self.farms[u.username] = f

    def start(self):
        if self.started:
            return
        self.started = True
        self.load()
        threading.Thread(target=self._db_worker, name="hf-db", daemon=True).start()
        self.bus.start()
        threading.Thread(target=self._run, name="hf-engine", daemon=True).start()

    def stop(self):
        self._stop.set()
        self.save_all(sync=True)
        self.bus.stop()

    # ------------------------------------------------------------ users (called from the web app)
    def add_user(self, u: db.User):
        with self.lock:
            self._register(u)
        self.bus.ensure_user(u.username, u.mqtt_pw, u.role)
        self._publish_farm(u.username, full=True)

    def update_user(self, u: db.User, mqtt_changed: bool = False):
        with self.lock:
            self.names[u.username] = u.name
            self.mqtt_pw[u.username] = u.mqtt_pw
            self.roles[u.username] = u.role
        if mqtt_changed:
            self.bus.set_password(u.username, u.mqtt_pw)     # also disconnects the old sessions

    def on_connected(self):
        """Engine MQTT (re)connected: refresh every retained topic."""
        with self.lock:
            users = list(self.farms)
        for u in users:
            self._publish_farm(u, full=True)
        self.bus.pub(T.CLASS_CLOCK, self.clock(), retain=True)

    def remove_user(self, username: str):
        with self.lock:
            for d in (self.farms, self.uid, self.names, self.roles, self.mqtt_pw):
                d.pop(username, None)
        self.bus.delete_user(username)
        for topic in [T.status(username), T.sensors(username), T.actuators(username)] + \
                     [T.sensor(username, s) for s in ("ph", "ec", "water_temp", "water_level", "do", "flow",
                                                       "air_temp", "humidity", "light", "ppfd")] + \
                     [T.act_state(username, a) for a in ACTUATORS]:
            self.bus.pub(topic, b"", retain=True)        # clear retained messages

    def all_mqtt_accounts(self):
        with self.lock:
            return [(u, self.mqtt_pw[u], self.roles[u]) for u in self.farms]

    # ------------------------------------------------------------ crop lifecycle
    def start_crop(self, username: str) -> dict:
        with self.lock:
            f = self.farms[username]
            if f.status == "growing":
                raise ValueError("กำลังปลูกอยู่แล้ว ต้องหยุดหรือเก็บเกี่ยวก่อน")
            with db.Session() as s:
                crop = db.Crop(user_id=self.uid[username], started_h=self.sim_h)
                s.add(crop)
                s.commit()
                cid = crop.id
            f.start(cid, self.sim_h, environment(self.sim_h))
        self._event(username, "ok", "เริ่มปลูกผักสลัด 12 ต้น เตรียมสารละลายใหม่ EC 1.0 pH 6.0")
        self._publish_farm(username, full=True)
        self.save_farm(username)
        return self.farms[username].summary(self.sim_h)

    def stop_crop(self, username: str, mode: str = "harvest", by: str | None = None) -> dict:
        with self.lock:
            f = self.farms[username]
            if f.status != "growing":
                raise ValueError("ยังไม่ได้ปลูก")
            s = f.summary(self.sim_h)
            if mode == "harvest" and not s["can_harvest"]:
                raise ValueError("ยังเก็บเกี่ยวไม่ได้ ต้องถึงวันที่ 30 ของการปลูก")
            f.status = "harvested" if mode == "harvest" else "stopped"
            f.end_h = self.sim_h
            self._finish_crop(username, f, s)
        burn = f" (ตัดใบไหม้ทิ้ง {s['tipburn']:.0f} % จาก {s['total_w']:.0f} g)" if s["tipburn"] >= 0.5 else ""
        msg = (f"เก็บเกี่ยวได้ {s['sell_total_w']:.0f} g จาก {s['alive']} ต้น เกรด {grade(s['sell_avg_w'])}{burn}"
               if mode == "harvest" else "หยุดการปลูก" + (f" (โดย {by})" if by else ""))
        self._event(username, "ok" if mode == "harvest" else "warn", msg)
        self._publish_farm(username, full=True)
        self.save_farm(username)
        return self.farms[username].summary(self.sim_h)

    def _finish_crop(self, username, f: Farm, s: dict):
        status = f.status
        used = dict(s["used"])
        used["energy_kWh"] = round(used.pop("energy_Wh", 0) / 1000, 2)
        used["tipburn_pct"] = s["tipburn"]
        # results, grade and ranking use the weight that can be sold (fresh weight minus tipburn)
        self.db_job(("crop_end", f.crop_id, status, self.sim_h, s["day"], s["alive"],
                     s["sell_total_w"] if status == "harvested" else 0.0, s["sell_avg_w"],
                     grade(s["sell_avg_w"]) if status == "harvested" else "", used))

    # ------------------------------------------------------------ commands from MQTT
    def on_command(self, username: str, actuator: str, payload: str):
        if actuator not in ACTUATORS:
            self._event(username, "warn", f"ไม่รู้จักตัวกระตุ้น '{actuator}'")
            return
        cmd = parse_command(payload)
        with self.lock:
            f = self.farms.get(username)
            if f is None:
                return
            if cmd is None:
                self._event(username, "warn", f"คำสั่ง '{payload[:30]}' ของ {actuator} ไม่ถูกต้อง ใช้ ON หรือ OFF")
                return
            on, dur = cmd
            now = time.time()
            changed = f.act.get(actuator) != on
            f.act[actuator] = on
            if on:
                f.act_since.setdefault(actuator, now)
                if dur:
                    f.act_until[actuator] = now + dur
                else:
                    f.act_until.pop(actuator, None)
            else:
                f.act_since.pop(actuator, None)
                f.act_until.pop(actuator, None)
        if changed or dur:
            self._publish_actuators(username)

    # ------------------------------------------------------------ main loop
    def _run(self):
        last = time.time()
        next_pub = last
        next_save = last + config.SAVE_EVERY_S
        while not self._stop.is_set():
            time.sleep(max(0.0, 1.0 - (time.time() - last)))
            now = time.time()
            dt_real = min(now - last, 5.0)        # after a long stall do not jump the farms
            last = now
            self.last_tick = now
            try:
                self._tick(now, dt_real)
                if now >= next_pub:
                    # at least one sensor message per simulated hour, so the hourly history has no gaps
                    every = config.PUBLISH_EVERY_S if self.paused else min(config.PUBLISH_EVERY_S, 3600.0 / self.speed)
                    next_pub = now + max(0.9, every)
                    self._publish_all()
                if now >= next_save:
                    next_save = now + config.SAVE_EVERY_S
                    self.save_all()
            except Exception:
                log.exception("engine tick failed")

    def _tick(self, now: float, dt_real: float):
        events = []
        changed = set()
        with self.lock:
            # timed / safety switch-offs run even while the class is paused
            for u, f in self.farms.items():
                for a in list(f.act_until):
                    if now >= f.act_until[a]:
                        f.act[a] = False
                        f.act_until.pop(a, None)
                        f.act_since.pop(a, None)
                        changed.add(u)
                for a, lim in MAX_ON_REAL_S.items():
                    since = f.act_since.get(a)
                    if f.act.get(a) and since and now - since > lim:
                        f.act[a] = False
                        f.act_since.pop(a, None)
                        changed.add(u)
                        events.append((u, "bad", f"{a} ทำงานต่อเนื่องเกิน {lim} วินาที ตัวตัดในปั๊มหยุดให้"))
            if not self.paused:
                dt_h = self.speed * dt_real / 3600.0
                n = max(1, math.ceil(dt_h / MAX_STEP_H))   # fast-forward runs in steps of <= 15 simulated minutes
                for _ in range(n):
                    env = environment(self.sim_h)
                    for u, f in self.farms.items():
                        was = f.status
                        for lvl, msg in f.step(env, dt_h / n, dt_real / n, self.sim_h):
                            events.append((u, lvl, msg))
                        if was == "growing" and f.status == "dead":
                            self._finish_crop(u, f, f.summary(self.sim_h))
                            changed.add(u)
                    self.sim_h += dt_h / n
        for u in changed:
            self._publish_actuators(u)
        for u, lvl, msg in events:
            self._event(u, lvl, msg)

    # ------------------------------------------------------------ publishing
    def clock(self) -> dict:
        return {"sim_h": round(self.sim_h, 4), "day": int(self.sim_h // 24) + 1, "time": clock_text(self.sim_h),
                "speed": self.speed, "paused": self.paused}

    def status_of(self, u: str) -> dict:
        f = self.farms[u]
        s = f.summary(self.sim_h)
        s.update(name=self.names.get(u, ""), sim_h=round(self.sim_h, 3), time=clock_text(self.sim_h),
                 act={k: bool(v) for k, v in f.act.items()})
        return s

    def _publish_all(self):
        env = environment(self.sim_h)
        hour = int(self.sim_h)
        with self.lock:
            snap = [(u, f.sensors(env, self._rnd), self.status_of(u)) for u, f in self.farms.items()]
            clock = self.clock()
        self.bus.pub(T.CLASS_CLOCK, clock, retain=True)
        for u, sens, st in snap:
            # status first: the logger pairs each hourly sensor message with the latest status
            self.bus.pub(T.status(u), st, retain=True)
            for k, v in sens.items():
                self.bus.pub(T.sensor(u, k), str(v), retain=True)
            sens.update(t=round(self.sim_h, 3), hour=hour)
            self.bus.pub(T.sensors(u), sens, retain=True)

    def _publish_actuators(self, u):
        with self.lock:
            f = self.farms.get(u)
            if f is None:
                return
            st = {k: bool(v) for k, v in f.act.items()}
        for k, v in st.items():
            self.bus.pub(T.act_state(u, k), "ON" if v else "OFF", retain=True)
        self.bus.pub(T.actuators(u), st, retain=True)

    def _publish_farm(self, u, full=False):
        env = environment(self.sim_h)
        with self.lock:
            if u not in self.farms:
                return
            st = self.status_of(u)
            sens = self.farms[u].sensors(env, self._rnd)
        self.bus.pub(T.status(u), st, retain=True)
        sens.update(t=round(self.sim_h, 3), hour=int(self.sim_h))
        self.bus.pub(T.sensors(u), sens, retain=True)
        if full:
            self._publish_actuators(u)

    def _event(self, u, level, msg):
        with self.lock:
            f = self.farms.get(u)
            crop = f.crop_id if f else None
            sim_h = self.sim_h
        self.bus.pub(T.event(u), {"sim_h": round(sim_h, 3), "time": clock_text(sim_h), "level": level, "msg": msg}, qos=1)
        self.db_job(("event", u, crop, sim_h, level, msg))

    def set_clock(self, speed=None, paused=None):
        with self.lock:
            if speed is not None:
                self.speed = float(max(1.0, min(speed, MAX_SPEED)))
            if paused is not None:
                self.paused = bool(paused)
            c = self.clock()
        db.put_setting("clock", {"sim_h": self.sim_h, "speed": self.speed, "paused": self.paused})
        self.bus.pub(T.CLASS_CLOCK, c, retain=True)
        return c

    # ------------------------------------------------------------ persistence
    def save_farm(self, u):
        with self.lock:
            f = self.farms.get(u)
            if f is None:
                return
            self.db_job(("farm", self.uid[u], f.to_dict()))

    def save_all(self, sync=False):
        with self.lock:
            jobs = [("farm", self.uid[u], f.to_dict()) for u, f in self.farms.items()]
            jobs.append(("setting", "clock", {"sim_h": self.sim_h, "speed": self.speed, "paused": self.paused}))
        if sync:
            for j in jobs:
                self._do_job(j)
        else:
            self._dbq.put(("batch", jobs))

    def db_job(self, job):
        self._dbq.put(job)

    def flush_db(self, timeout=10.0):
        """Wait until everything queued so far has been written."""
        done = threading.Event()
        self._dbq.put(("flag", done))
        if not done.wait(timeout):
            raise RuntimeError("ฐานข้อมูลตอบช้า ลองใหม่อีกครั้ง")

    def _db_worker(self):
        while True:
            job = self._dbq.get()
            try:
                if job[0] == "flag":
                    job[1].set()
                elif job[0] == "batch":
                    for j in job[1]:
                        self._do_job(j)
                else:
                    self._do_job(job)
            except Exception:
                log.exception("db job %s failed", job[0])

    def _do_job(self, job):
        kind = job[0]
        with db.Session() as s:
            if kind == "farm":
                _, uid, state = job
                row = s.get(db.FarmRow, uid)
                if row:
                    row.state = state
                    row.updated_at = db.now()
                elif s.get(db.User, uid):
                    s.add(db.FarmRow(user_id=uid, state=state))
            elif kind == "setting":
                _, key, value = job
                row = s.get(db.Setting, key)
                if row:
                    row.value = value
                else:
                    s.add(db.Setting(key=key, value=value))
            elif kind == "event":
                _, u, crop, sim_h, level, msg = job
                uid = self.uid.get(u)
                if uid:
                    s.add(db.Event(user_id=uid, crop_id=crop, sim_h=sim_h, level=level, msg=msg[:300]))
            elif kind == "reading":
                _, u, crop, hour, data = job
                uid = self.uid.get(u)
                if uid and not s.scalar(select(db.Reading.id).where(db.Reading.user_id == uid, db.Reading.hour == hour)):
                    s.add(db.Reading(user_id=uid, crop_id=crop, hour=hour, data=data))
            elif kind == "crop_end":
                _, cid, status, end_h, day, alive, yield_g, avg_w, gr, used = job
                c = s.get(db.Crop, cid)
                if c:
                    c.status, c.ended_h, c.day, c.alive = status, end_h, day, alive
                    c.yield_g, c.avg_w, c.grade, c.used, c.ended_at = yield_g, avg_w, gr, used, db.now()
            try:
                s.commit()
            except IntegrityError:          # the student was deleted while the job waited in the queue
                s.rollback()

    def health(self) -> dict:
        return {"engine": self.started, "mqtt": self.bus.connected, "farms": len(self.farms),
                "tick_age_s": round(time.time() - self.last_tick, 1) if self.last_tick else None,
                "dynsec_errors": self.bus.dynsec_errors[-5:], **self.clock()}


ENGINE = Engine()
