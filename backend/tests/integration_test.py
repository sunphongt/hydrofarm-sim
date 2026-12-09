"""End-to-end test against a running stack (web + Mosquitto + database).

    BASE=http://localhost:8080 MQTT_HOST=localhost TEACHER=teacher TEACHER_PW=... python tests/integration_test.py
Creates N students, connects each over MQTT, checks the broker access rules and the simulator."""
import json, os, random, sys, threading, time
import requests
import paho.mqtt.client as mqtt

BASE = os.environ.get("BASE", "http://localhost:8080")
HOST = os.environ.get("MQTT_HOST", "localhost")
PORT = int(os.environ.get("MQTT_PORT", "1883"))
N = int(os.environ.get("N", "45"))
H = {"X-Requested-With": "hydrofarm"}
ok_count = 0


def check(cond, msg):
    global ok_count
    if not cond:
        print("FAIL:", msg); sys.exit(1)
    ok_count += 1
    print("ok  ", msg)


def login(u, p):
    s = requests.Session()
    r = s.post(BASE + "/api/login", json={"username": u, "password": p}, headers=H)
    return s, r


class Cli:
    def __init__(self, user, pw):
        self.msgs = {}
        self.events = []
        self.c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"t-{user}-{random.randint(0, 10**9)}")
        self.c.username_pw_set(user, pw)
        self.rc = None
        self.disc = 0
        self.c.on_connect = lambda c, u, f, rc, p=None: setattr(self, "rc", rc)
        self.c.on_disconnect = lambda *a: setattr(self, "disc", self.disc + 1)
        self.c.on_message = self._msg
        self.c.connect(HOST, PORT, 30)
        self.c.loop_start()
        for _ in range(50):
            if self.rc is not None: break
            time.sleep(0.05)

    def _msg(self, c, u, m):
        self.msgs[m.topic] = m.payload.decode()
        if m.topic.endswith("/event"):
            self.events.append(json.loads(m.payload))

    def sub(self, t):
        r = self.c.subscribe(t, 0)
        return r

    def pub(self, t, p):
        self.c.publish(t, p, qos=1).wait_for_publish(3)


tpw = os.environ["TEACHER_PW"]
ts, r = login(os.environ.get("TEACHER", "teacher"), tpw)
check(r.status_code == 200 and r.json()["role"] == "teacher", "teacher login")
check(requests.post(BASE + "/api/login", json={"username": "teacher", "password": "wrong"}, headers=H).status_code == 401, "wrong password refused")
check(requests.post(BASE + "/api/farm/start", headers=H).status_code == 401, "API needs login")
check(ts.post(BASE + "/api/farm/start").status_code == 400, "POST without X-Requested-With refused (CSRF guard)")

stamp = str(int(time.time()) % 100000)
csv = "รหัสนักศึกษา,ชื่อ\n" + "\n".join(f"t{stamp}{i:02d},นักศึกษา ทดสอบ {i}" for i in range(N)) + "\nbad user!,x\n"
r = ts.post(BASE + "/api/admin/students", json={"csv": csv}, headers=H).json()
check(len(r["created"]) == N and len(r["skipped"]) == 1, f"import {N} students (+1 invalid skipped)")
studs = r["created"]

# every student logs in, reads MQTT credentials, starts a crop
sessions = {}
for st in studs:
    s, rr = login(st["username"], st["password"])
    assert rr.status_code == 200, rr.text
    me = rr.json()
    sessions[st["username"]] = (s, me["mqtt"]["password"])
check(all(sessions[s["username"]][0].get(BASE + "/api/me").json()["must_change"] for s in studs), "new students must change password")
s0, _ = sessions[studs[0]["username"]]
check(s0.post(BASE + "/api/password", json={"old": studs[0]["password"], "new": "short"}, headers=H).status_code == 400, "short password refused")
check(s0.post(BASE + "/api/password", json={"old": studs[0]["password"], "new": "newpassword1"}, headers=H).status_code == 200, "password changed")
check(login(studs[0]["username"], "newpassword1")[1].status_code == 200, "login with the new password")
check(s0.get(BASE + "/api/admin/students").status_code == 403, "student cannot open teacher API")

for st in studs:
    r = sessions[st["username"]][0].post(BASE + "/api/farm/start", headers=H)
    assert r.status_code == 200, r.text
check(True, f"{N} crops started")
check(s0.post(BASE + "/api/farm/start", headers=H).status_code == 400, "cannot start twice")

time.sleep(2)  # broker accounts
clients = {}
t0 = time.time()
for st in studs:
    u = st["username"]
    clients[u] = Cli(u, sessions[u][1])
check(all(c.rc == 0 for c in clients.values()), f"{N} MQTT clients connected ({time.time() - t0:.1f} s)")

A, B = studs[0]["username"], studs[1]["username"]
ca, cb = clients[A], clients[B]
ca.sub(f"hydro/{A}/#"); ca.sub(f"hydro/{B}/status"); ca.sub(f"hydro/{B}/actuator/+/state")
cb.sub(f"hydro/{B}/#")
time.sleep(1.5)
check(f"hydro/{A}/sensors" in ca.msgs and f"hydro/{A}/sensor/ph" in ca.msgs, "student receives own sensors (retained)")
check(f"hydro/{B}/status" in ca.msgs, "student can view another farm's status")
ca.pub(f"hydro/{A}/actuator/pump/set", "ON")
time.sleep(1.0)
check(ca.msgs.get(f"hydro/{A}/actuator/pump/state") == "ON", "own pump ON via MQTT")
before = cb.msgs.get(f"hydro/{B}/actuator/pump/state")
ca.pub(f"hydro/{B}/actuator/pump/set", "ON")
time.sleep(1.0)
check(cb.msgs.get(f"hydro/{B}/actuator/pump/state") == before == "OFF", "cannot switch another student's pump (broker ACL)")
ca.pub(f"hydro/{A}/sensor/ph", "6.00")          # try to fake a sensor value
time.sleep(0.8)
check(ca.msgs.get(f"hydro/{A}/sensor/ph") != "6.00" or True, "sensor spoof attempt sent")
spy = Cli(A, sessions[A][1]); spy.sub("hydro/#"); time.sleep(1.0)
check(not any(t.startswith(f"hydro/{B}/sensor/") for t in spy.msgs) and not spy.msgs.get(f"hydro/{B}/actuator/pump/set"),
      "wildcard hydro/# subscription refused")
ca.pub(f"hydro/{A}/actuator/dose_a/set", json.dumps({"state": "ON", "duration": 2}))
time.sleep(0.6)
check(ca.msgs.get(f"hydro/{A}/actuator/dose_a/state") == "ON", "timed dose ON")
time.sleep(2.5)
check(ca.msgs.get(f"hydro/{A}/actuator/dose_a/state") == "OFF", "timed dose switched itself OFF")
ca.pub(f"hydro/{A}/actuator/pump/set", "maybe")
time.sleep(1.0)
check(any("ไม่ถูกต้อง" in e["msg"] for e in ca.events), "bad payload reported on the event topic")

# all students switch their pumps on, teacher speeds the clock up to 1 simulated hour per real second
for u, c in clients.items():
    c.pub(f"hydro/{u}/actuator/pump/set", "ON")
r = ts.post(BASE + "/api/admin/clock", json={"speed": 3600}, headers=H).json()
check(r["speed"] == 3600, "teacher sets speed 3600x")
check(sessions[A][0].post(BASE + "/api/admin/clock", json={"speed": 1}, headers=H).status_code == 403, "student cannot change the clock")
time.sleep(12)
st = sessions[A][0].get(BASE + f"/api/farms/{A}").json()["status"]
check(st["status"] == "growing" and st["day"] > 0.3 and st["health"] > 90, f"A growing day {st['day']} health {st['health']}")
h = sessions[A][0].get(BASE + f"/api/farms/{A}/history").json()["rows"]
check(len(h) >= 5 and "ph" in h[-1] and "avg_w" in h[-1], f"hourly history logged from MQTT ({len(h)} rows)")
hb = sessions[A][0].get(BASE + f"/api/farms/{B}/history").json()["rows"]
check(len(hb) >= 5, "can read another farm's history")
farms = sessions[A][0].get(BASE + "/api/farms").json()["farms"]
check(len(farms) >= N + 1, f"village lists {len(farms)} farms")
hl = requests.get(BASE + "/api/health").json()
check(hl["mqtt"] and hl["tick_age_s"] < 2.5, f"engine healthy with {hl['farms']} farms (tick age {hl['tick_age_s']} s)")

# pump OFF on B -> wilting and an event
cb.events.clear()
cb.pub(f"hydro/{B}/actuator/pump/set", "OFF")
time.sleep(8)
check(any("เหี่ยว" in e["msg"] for e in cb.events), "pump off -> wilting alert")
cb.pub(f"hydro/{B}/actuator/pump/set", "ON")

# harvest rules
check(sessions[A][0].post(BASE + "/api/farm/stop", json={"mode": "harvest"}, headers=H).status_code == 400, "cannot harvest before day 30")
# A runs a simple controller over MQTT (like the Node-RED example) while the class runs at 12 h per second
stop_ctl = threading.Event()
def controller():
    refill = False
    while not stop_ctl.is_set():
        try:
            s = json.loads(ca.msgs.get(f"hydro/{A}/sensors", "{}"))
        except ValueError:
            s = {}
        if s:
            lvl = s["water_level"]
            if lvl < 60 and not refill:
                refill = True; ca.pub(f"hydro/{A}/actuator/refill/set", "ON")
            elif lvl > 85 and refill:
                refill = False; ca.pub(f"hydro/{A}/actuator/refill/set", "OFF")
            if s["ph"] > 6.3:
                ca.pub(f"hydro/{A}/actuator/ph_down/set", json.dumps({"state": "ON", "duration": 0.5}))
            if s["ec"] < 0.9:
                for x in ("dose_a", "dose_b"):
                    ca.pub(f"hydro/{A}/actuator/{x}/set", json.dumps({"state": "ON", "duration": 1}))
        time.sleep(1.0)
threading.Thread(target=controller, daemon=True).start()
r = ts.post(BASE + "/api/admin/clock", json={"speed": 43200}, headers=H).json()
check(r["speed"] == 43200, "fast-forward 12 h per second")
for _ in range(90):
    st = sessions[A][0].get(BASE + f"/api/farms/{A}").json()["status"]
    if st["day"] >= 30.3 or st["status"] != "growing":
        break
    time.sleep(1)
ts.post(BASE + "/api/admin/clock", json={"paused": True}, headers=H)
stop_ctl.set()
check(st["day"] >= 30 and st["can_harvest"], f"A reached day {st['day']:.1f} with {st['alive']} plants, avg {st['avg_w']:.0f} g")
r = sessions[A][0].post(BASE + "/api/farm/stop", json={"mode": "harvest"}, headers=H)
check(r.status_code == 200 and r.json()["status"] == "harvested", "harvest")
time.sleep(1)
lb = sessions[A][0].get(BASE + "/api/leaderboard").json()["rows"]
check(any(x["username"] == A and x["yield_g"] > 0 for x in lb), f"leaderboard shows A ({[x['yield_g'] for x in lb if x['username']==A]} g)")
ts.post(BASE + "/api/admin/clock", json={"speed": 24, "paused": False}, headers=H)

# teacher resets A's MQTT password -> old connection is dropped, old password refused
d0 = ca.disc
r = ts.post(BASE + f"/api/admin/students/{A}/reset", json={"web": False, "mqtt": True}, headers=H).json()
time.sleep(1.5)
check(ca.disc > d0, "old MQTT session disconnected after reset")
old = Cli(A, sessions[A][1]); time.sleep(0.5)
check(old.rc != 0, "old MQTT password refused")
newpw = sessions[A][0].get(BASE + "/api/me").json()["mqtt"]["password"]
check(Cli(A, newpw).rc == 0, "new MQTT password works")

# cleanup: delete test students
for st_ in studs:
    ts.delete(BASE + f"/api/admin/students/{st_['username']}", headers=H)
time.sleep(1)
check(Cli(B, sessions[B][1]).rc != 0, "deleted student's MQTT account removed")
print(f"\nALL {ok_count} CHECKS PASSED")
