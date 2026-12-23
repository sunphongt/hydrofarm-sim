"""Flask web app: login, farm API, teacher admin, and the built React front end."""
from __future__ import annotations

import csv
import io
import json
import logging
import os
import secrets
import string
import time
from collections import defaultdict, deque
from functools import wraps

from flask import Flask, Response, abort, jsonify, request, send_from_directory, session
from sqlalchemy import desc, select
from werkzeug.security import check_password_hash, generate_password_hash

from . import config, db, topics as T
from .engine import ENGINE
from .scoring import BAHT_PER_KWH, GROWTH_REF, SAVING_REF, WEIGHTS, best_per_user, crop_score
from .sim.model import ACTUATORS, HARVEST_DAY, POWER_W, SENSORS, TARGET, grade

log = logging.getLogger("hydrofarm.app")
STATIC = os.path.join(os.path.dirname(__file__), "static")
EXAMPLES = os.path.join(os.path.dirname(__file__), "examples")
ALPHA = "abcdefghjkmnpqrstuvwxyz23456789"          # no 0/o/1/l/i


def gen_pw(n=8):
    return "".join(secrets.choice(ALPHA) for _ in range(n))


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config.update(SECRET_KEY=config.SECRET_KEY, SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
                      SESSION_COOKIE_SECURE=config.SECURE_COOKIES, PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 14,
                      JSON_AS_ASCII=False, MAX_CONTENT_LENGTH=1 * 1024 * 1024)
    app.json.ensure_ascii = False
    db.init_db()
    _ensure_teacher()

    fails: dict[str, deque] = defaultdict(deque)

    # ------------------------------------------------------------ helpers
    def me() -> db.User | None:
        uid = session.get("uid")
        if not uid:
            return None
        with db.Session() as s:
            return s.get(db.User, uid)

    def login_required(fn):
        @wraps(fn)
        def w(*a, **k):
            u = me()
            if u is None:
                return jsonify(error="กรุณาเข้าสู่ระบบ"), 401
            return fn(u, *a, **k)
        return w

    def teacher_required(fn):
        @wraps(fn)
        def w(*a, **k):
            u = me()
            if u is None:
                return jsonify(error="กรุณาเข้าสู่ระบบ"), 401
            if u.role != "teacher":
                return jsonify(error="สำหรับอาจารย์เท่านั้น"), 403
            return fn(u, *a, **k)
        return w

    @app.before_request
    def csrf_guard():
        # JSON API calls must carry a custom header, which a cross-site form cannot set
        if request.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
            if request.headers.get("X-Requested-With") != "hydrofarm":
                return jsonify(error="bad request"), 400

    def user_json(u: db.User, with_mqtt=False):
        d = {"username": u.username, "name": u.name, "role": u.role, "must_change": u.must_change}
        if with_mqtt:
            d["mqtt"] = {"username": u.username, "password": u.mqtt_pw, "ws_url": config.MQTT_WS_URL,
                         "tcp_host": config.MQTT_TCP_HOST, "tcp_port": config.MQTT_TCP_PORT,
                         "prefix": f"{T.R}/{u.username}"}
        return d

    def known(username) -> bool:
        return username in ENGINE.farms

    # ------------------------------------------------------------ public
    @app.get("/api/health")
    def health():
        return jsonify(status="ok", **ENGINE.health())

    @app.get("/api/config")
    def cfg():
        return jsonify(ws_url=config.MQTT_WS_URL, tcp_host=config.MQTT_TCP_HOST, tcp_port=config.MQTT_TCP_PORT,
                       topic_root=T.R, actuators=ACTUATORS, sensors=SENSORS, power_w=POWER_W,
                       targets={k: list(v) for k, v in TARGET.items()}, harvest_day=HARVEST_DAY,
                       clock=ENGINE.clock())

    # ------------------------------------------------------------ auth
    @app.post("/api/login")
    def login():
        d = request.get_json(silent=True) or {}
        username = str(d.get("username", "")).strip()
        pw = str(d.get("password", ""))
        key = f"{request.headers.get('X-Forwarded-For', request.remote_addr)}|{username.lower()}"
        q = fails[key]
        while q and q[0] < time.time() - 300:
            q.popleft()
        if len(q) >= 6:
            return jsonify(error="ใส่รหัสผ่านผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่"), 429
        with db.Session() as s:
            u = db.user_by_name(s, username)
            if u is None or not check_password_hash(u.pw_hash, pw):
                q.append(time.time())
                return jsonify(error="รหัสนักศึกษาหรือรหัสผ่านไม่ถูกต้อง"), 401
            u.last_login = db.now()
            s.commit()
            q.clear()
            session.clear()
            session.permanent = True
            session["uid"] = u.id
            return jsonify(user_json(u, with_mqtt=True))

    @app.post("/api/logout")
    def logout():
        session.clear()
        return jsonify(ok=True)

    @app.get("/api/me")
    @login_required
    def get_me(u):
        return jsonify(user_json(u, with_mqtt=True))

    @app.post("/api/password")
    @login_required
    def change_pw(u):
        d = request.get_json(silent=True) or {}
        old, new = str(d.get("old", "")), str(d.get("new", ""))
        if len(new) < 8:
            return jsonify(error="รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร"), 400
        with db.Session() as s:
            row = s.get(db.User, u.id)
            if not check_password_hash(row.pw_hash, old):
                return jsonify(error="รหัสผ่านเดิมไม่ถูกต้อง"), 400
            row.pw_hash = generate_password_hash(new)
            row.must_change = False
            s.commit()
        return jsonify(ok=True)

    # ------------------------------------------------------------ farms
    @app.get("/api/farms")
    @login_required
    def farms(u):
        with ENGINE.lock:
            out = [dict(username=k, **{x: ENGINE.status_of(k)[x] for x in
                                       ("name", "status", "stage", "day", "health", "alive", "avg_w", "total_w", "w", "wilt", "seed")},
                        role=ENGINE.roles.get(k)) for k in ENGINE.farms]
        out.sort(key=lambda r: (r["role"] != "student", r["username"]))
        return jsonify(farms=out, clock=ENGINE.clock(), me=u.username)

    @app.get("/api/farms/<username>")
    @login_required
    def farm(u, username):
        if not known(username):
            abort(404)
        with ENGINE.lock:
            st = ENGINE.status_of(username)
        return jsonify(username=username, owner=(username == u.username), status=st, clock=ENGINE.clock())

    @app.post("/api/farm/start")
    @login_required
    def farm_start(u):
        try:
            return jsonify(ENGINE.start_crop(u.username))
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.post("/api/farm/stop")
    @login_required
    def farm_stop(u):
        mode = (request.get_json(silent=True) or {}).get("mode", "harvest")
        try:
            return jsonify(ENGINE.stop_crop(u.username, "harvest" if mode == "harvest" else "abandon"))
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.get("/api/farms/<username>/history")
    @login_required
    def history(u, username):
        uid = ENGINE.uid.get(username)
        if uid is None:
            abort(404)
        crop = request.args.get("crop", "current")
        if crop == "current":
            crop = ENGINE.farms[username].crop_id
        with db.Session() as s:
            q = select(db.Reading.hour, db.Reading.data).where(db.Reading.user_id == uid)
            if crop:
                q = q.where(db.Reading.crop_id == int(crop))
            rows = s.execute(q.order_by(desc(db.Reading.hour)).limit(1200)).all()
        return jsonify(crop=crop, rows=[{"hour": h, **d} for h, d in reversed(rows)])

    @app.get("/api/farms/<username>/events")
    @login_required
    def events(u, username):
        uid = ENGINE.uid.get(username)
        if uid is None:
            abort(404)
        with db.Session() as s:
            rows = s.scalars(select(db.Event).where(db.Event.user_id == uid).order_by(desc(db.Event.id)).limit(40)).all()
        return jsonify(events=[{"sim_h": e.sim_h, "level": e.level, "msg": e.msg} for e in rows])

    @app.get("/api/farms/<username>/crops")
    @login_required
    def crops(u, username):
        uid = ENGINE.uid.get(username)
        if uid is None:
            abort(404)
        with db.Session() as s:
            rows = s.scalars(select(db.Crop).where(db.Crop.user_id == uid).order_by(desc(db.Crop.id)).limit(30)).all()
        return jsonify(crops=[_crop_json(c) for c in rows])

    @app.get("/api/leaderboard")
    @login_required
    def leaderboard(u):
        with db.Session() as s:
            rows = s.execute(select(db.Crop, db.User.username, db.User.name).join(db.User, db.User.id == db.Crop.user_id)
                             .where(db.Crop.status == "harvested")).all()
        scored = [dict(_crop_json(c), username=un, name=nm, **_score(c)) for c, un, nm in rows]
        return jsonify(rows=best_per_user(scored),
                       rule={"weights": WEIGHTS, "growth_ref": GROWTH_REF, "saving_ref": SAVING_REF,
                             "baht_per_kwh": BAHT_PER_KWH})

    # ------------------------------------------------------------ examples for students' own controllers
    @app.get("/api/examples/<kind>")
    @login_required
    def example(u, kind):
        files = {"node-red": ("node-red-flow.json", "application/json"), "esp32": ("esp32c6_hydrofarm.ino", "text/plain")}
        if kind not in files:
            abort(404)
        fn, mime = files[kind]
        with open(os.path.join(EXAMPLES, fn), encoding="utf-8") as fh:
            txt = fh.read()
        for k, v in {"{{USER}}": u.username, "{{ROOT}}": T.R, "{{HOST}}": config.MQTT_TCP_HOST,
                     "{{PORT}}": str(config.MQTT_TCP_PORT)}.items():
            txt = txt.replace(k, v)
        name = fn.replace(".", f"_{u.username}.", 1)
        return Response(txt, mimetype=mime + "; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})

    # ------------------------------------------------------------ teacher
    @app.get("/api/admin/students")
    @teacher_required
    def students(t):
        with db.Session() as s:
            rows = s.scalars(select(db.User).order_by(db.User.role, db.User.username)).all()
        return jsonify(users=[{"username": r.username, "name": r.name, "role": r.role, "must_change": r.must_change,
                               "last_login": r.last_login.isoformat() if r.last_login else None,
                               "status": ENGINE.farms[r.username].status if r.username in ENGINE.farms else None}
                              for r in rows], clock=ENGINE.clock())

    @app.post("/api/admin/students")
    @teacher_required
    def import_students(t):
        d = request.get_json(silent=True) or {}
        text = str(d.get("csv", ""))
        created, skipped = [], []
        with db.Session() as s:
            count = len(ENGINE.farms)
            for row in csv.reader(io.StringIO(text)):
                row = [c.strip() for c in row]
                if not row or not row[0] or row[0].lower() in ("username", "student_id", "รหัส", "รหัสนักศึกษา"):
                    continue
                un, name = row[0], (row[1] if len(row) > 1 else "")
                if not T.USERNAME_RE.match(un):
                    skipped.append({"username": un, "reason": "ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข - และ _ (2–40 ตัว)"})
                    continue
                if db.user_by_name(s, un):
                    skipped.append({"username": un, "reason": "มีอยู่แล้ว"})
                    continue
                if count >= config.MAX_STUDENTS:
                    skipped.append({"username": un, "reason": f"เกินจำนวนสูงสุด {config.MAX_STUDENTS} บัญชี"})
                    continue
                pw = row[2] if len(row) > 2 and len(row[2]) >= 8 else gen_pw()
                u = db.User(username=un, name=name[:120], role="student", pw_hash=generate_password_hash(pw),
                            must_change=True, mqtt_pw=gen_pw(12))
                s.add(u)
                s.flush()
                created.append((u, pw))
                count += 1
            s.commit()
        for u, _ in created:
            ENGINE.add_user(u)
        return jsonify(created=[{"username": u.username, "name": u.name, "password": pw} for u, pw in created],
                       skipped=skipped)

    @app.post("/api/admin/students/<username>/reset")
    @teacher_required
    def reset(t, username):
        d = request.get_json(silent=True) or {}
        with db.Session() as s:
            u = db.user_by_name(s, username)
            if u is None:
                abort(404)
            out = {"username": username}
            if d.get("web", True):
                pw = gen_pw()
                u.pw_hash, u.must_change = generate_password_hash(pw), True
                out["password"] = pw
            if d.get("mqtt"):
                u.mqtt_pw = gen_pw(12)
                out["mqtt_reset"] = True
            s.commit()
            ENGINE.update_user(u, mqtt_changed=bool(d.get("mqtt")))
        return jsonify(out)

    @app.delete("/api/admin/students/<username>")
    @teacher_required
    def delete_student(t, username):
        if username == t.username:
            return jsonify(error="ลบบัญชีของตัวเองไม่ได้"), 400
        with db.Session() as s:
            u = db.user_by_name(s, username)
            if u is None:
                abort(404)
            s.delete(u)
            s.commit()
        ENGINE.remove_user(username)
        return jsonify(ok=True)

    @app.post("/api/admin/farm/<username>/stop")
    @teacher_required
    def admin_stop(t, username):
        if not known(username):
            abort(404)
        try:
            return jsonify(ENGINE.stop_crop(username, "abandon", by="อาจารย์"))
        except ValueError as e:
            return jsonify(error=str(e)), 400

    @app.post("/api/admin/clock")
    @teacher_required
    def set_clock(t):
        d = request.get_json(silent=True) or {}
        return jsonify(ENGINE.set_clock(d.get("speed"), d.get("paused")))

    @app.get("/api/admin/export.csv")
    @teacher_required
    def export(t):
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["username", "name", "crop_id", "status", "day", "alive", "yield_g", "avg_w", "grade",
                    "water_L", "overflow_L", "a_mL", "b_mL", "acid_mL", "base_mL", "energy_kWh",
                    "score", "pts_growth", "pts_survival", "pts_saving", "tipburn_pct"])
        with db.Session() as s:
            for c, un, nm in s.execute(select(db.Crop, db.User.username, db.User.name)
                                       .join(db.User, db.User.id == db.Crop.user_id).order_by(db.User.username, db.Crop.id)):
                us = c.used or {}
                sc = _score(c) if c.status == "harvested" else {}
                w.writerow([un, nm, c.id, c.status, round(c.day, 1), c.alive, c.yield_g, c.avg_w, c.grade] +
                           [us.get(k, "") for k in ("water_L", "overflow_L", "a_mL", "b_mL", "acid_mL", "base_mL", "energy_kWh")] +
                           [sc.get(k, "") for k in ("score", "pts_growth", "pts_survival", "pts_saving")] +
                           [us.get("tipburn_pct", "")])
        return Response("﻿" + buf.getvalue(), mimetype="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="hydrofarm_results.csv"'})

    # ------------------------------------------------------------ front end
    @app.get("/")
    @app.get("/<path:path>")
    def spa(path=""):
        if path.startswith("api/"):
            abort(404)
        full = os.path.join(STATIC, path)
        if path and os.path.isfile(full):
            return send_from_directory(STATIC, path, max_age=60 * 60 * 24 * 7 if path.startswith("assets/") else 0)
        if not os.path.isfile(os.path.join(STATIC, "index.html")):
            return Response("Front end not built. Run `npm run build` in frontend/.", 503)
        return send_from_directory(STATIC, "index.html", max_age=0)

    @app.errorhandler(404)
    def nf(e):
        return jsonify(error="ไม่พบ"), 404

    return app


def _crop_json(c: db.Crop) -> dict:
    return {"id": c.id, "status": c.status, "day": round(c.day or 0, 1), "alive": c.alive, "yield_g": c.yield_g,
            "avg_w": c.avg_w, "grade": c.grade, "used": c.used or {}, "started_h": c.started_h, "ended_h": c.ended_h,
            "ended_at": c.ended_at.isoformat() if c.ended_at else None}


def _score(c: db.Crop) -> dict:
    return crop_score(c.day, c.alive, c.yield_g, c.avg_w, c.used)


def _ensure_teacher():
    with db.Session() as s:
        if s.scalar(select(db.User.id).where(db.User.role == "teacher")):
            return
        pw = config.ADMIN_PASSWORD
        if not pw:
            pw = gen_pw(12)
            log.warning("ADMIN_PASSWORD not set; first teacher account %s gets password %s (change it after login)",
                        config.ADMIN_USERNAME, pw)
        s.add(db.User(username=config.ADMIN_USERNAME, name="อาจารย์", role="teacher",
                      pw_hash=generate_password_hash(pw), must_change=not config.ADMIN_PASSWORD, mqtt_pw=gen_pw(12)))
        s.commit()
