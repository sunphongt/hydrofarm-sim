"""MQTT connections of the web service.

Two broker accounts are used:
- the Dynamic Security *admin* (MQTT_ADMIN_USER) only manages accounts through
  $CONTROL/dynamic-security/v1.  Mosquitto disconnects any client whose roles change, so the
  admin never edits itself;
- the *engine* account (``hf-engine``, created by the admin, password derived from the admin
  password) carries all simulator traffic:
    receives  hydro/<user>/actuator/<name>/set            -> Engine.on_command
    publishes hydro/<user>/sensor/*, /sensors, /status, /actuator/*/state, /actuators, /event
    receives its own hydro/+/sensors and hydro/+/status back and stores one row per farm per
    simulated hour (the history page therefore shows what really went over MQTT).

Account sync uses only create* commands, which do nothing (and kick nobody) when the account
already exists.  setClientPassword, which does disconnect the client, is sent only when the
teacher resets a student's MQTT password.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import queue
import threading
import time

import paho.mqtt.client as mqtt

from . import config, topics as T

log = logging.getLogger("hydrofarm.bus")
ENGINE_USER = "hf-engine"


def engine_password() -> str:
    return hmac.new(config.MQTT_ADMIN_PASSWORD.encode(), b"hydrofarm-engine", hashlib.sha256).hexdigest()[:32]


def _client(name, user, pw):
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"{name}-{int(time.time() * 1000) % 10**8}",
                    protocol=mqtt.MQTTv311)
    c.username_pw_set(user, pw)
    c.reconnect_delay_set(1, 5)
    return c


class Bus:
    def __init__(self, engine):
        self.engine = engine
        self.connected = False            # engine client
        self.admin_connected = False
        self.dynsec_errors: list[str] = []
        self._last_status: dict[str, dict] = {}
        self._last_hour: dict[str, int] = {}
        self._jobs: queue.Queue = queue.Queue()
        self._warned = False

        self.adm = _client("hf-admin", config.MQTT_ADMIN_USER, config.MQTT_ADMIN_PASSWORD)
        self.adm.on_connect = self._adm_connect
        self.adm.on_disconnect = self._adm_disconnect
        self.adm.on_message = self._adm_message

        self.c = _client("hf-engine", ENGINE_USER, engine_password())
        self.c.on_connect = self._on_connect
        self.c.on_disconnect = self._on_disconnect
        self.c.on_message = self._on_message
        self.c.max_queued_messages_set(5000)

    # ------------------------------------------------------------ lifecycle
    def start(self):
        threading.Thread(target=self._job_worker, name="hf-dynsec", daemon=True).start()
        self.adm.connect_async(config.MQTT_HOST, config.MQTT_PORT, keepalive=30)
        self.adm.loop_start()
        self.c.connect_async(config.MQTT_HOST, config.MQTT_PORT, keepalive=30)
        self.c.loop_start()

    def stop(self):
        for c in (self.c, self.adm):
            c.loop_stop()
            c.disconnect()

    # ------------------------------------------------------------ admin client
    def _adm_connect(self, c, userdata, flags, rc, props=None):
        if rc != 0:
            log.error("MQTT admin login refused: %s (MQTT_ADMIN_USER / MQTT_ADMIN_PASSWORD must match the mosquitto service)", rc)
            return
        self.admin_connected = True
        c.subscribe(T.DYNSEC_RESP, 1)
        self._jobs.put(("all",))             # a restarted broker starts with only the admin account

    def _adm_disconnect(self, c, userdata, flags, rc, props=None):
        self.admin_connected = False

    def _adm_message(self, c, userdata, msg):
        try:
            for r in json.loads(msg.payload).get("responses", []):
                err = r.get("error")
                if err and "already exists" not in err:
                    m = f"{r.get('command')}: {err}"
                    log.warning("dynsec %s", m)
                    self.dynsec_errors = (self.dynsec_errors + [m])[-20:]
        except Exception:
            log.exception("bad dynsec response")

    def _dynsec(self, commands):
        if commands:
            self.adm.publish(T.DYNSEC, json.dumps({"commands": commands}), qos=1)

    def _job_worker(self):
        while True:
            job = self._jobs.get()
            try:
                if job[0] == "all":
                    self._sync_all()
                elif job[0] == "user":
                    self._dynsec(self._user_cmds(*job[1:4]))
                elif job[0] == "password":
                    self._dynsec([{"command": "setClientPassword", "username": job[1], "password": job[2]}])
                elif job[0] == "delete":
                    self._dynsec([{"command": "deleteClient", "username": job[1]},
                                  {"command": "deleteRole", "rolename": T.role_student(job[1])}])
            except Exception:
                log.exception("dynsec job failed")

    def _sync_all(self):
        self._dynsec([
            {"command": "createRole", "rolename": T.ROLE_ENGINE, "acls": T.ENGINE_ACLS},
            {"command": "createRole", "rolename": T.ROLE_VIEWER, "acls": T.VIEWER_ACLS},
            {"command": "createRole", "rolename": T.ROLE_TEACHER, "acls": T.TEACHER_ACLS},
            {"command": "createGroup", "groupname": T.GROUP_STUDENTS, "roles": [{"rolename": T.ROLE_VIEWER}]},
            {"command": "createClient", "username": ENGINE_USER, "password": engine_password(),
             "roles": [{"rolename": T.ROLE_ENGINE}]},
        ])
        users = self.engine.all_mqtt_accounts()
        for i in range(0, len(users), 10):
            cmds = []
            for u, pw, role in users[i:i + 10]:
                cmds += self._user_cmds(u, pw, role)
            self._dynsec(cmds)
            time.sleep(0.1)
        log.info("dynsec: %d accounts ensured", len(users))

    @staticmethod
    def _user_cmds(u, pw, role):
        if role == "teacher":
            return [{"command": "createClient", "username": u, "password": pw, "roles": [{"rolename": T.ROLE_TEACHER}]}]
        return [{"command": "createRole", "rolename": T.role_student(u), "acls": T.student_acls(u)},
                {"command": "createClient", "username": u, "password": pw,
                 "roles": [{"rolename": T.role_student(u)}], "groups": [{"groupname": T.GROUP_STUDENTS}]}]

    def ensure_user(self, u, pw, role):
        self._jobs.put(("user", u, pw, role))

    def set_password(self, u, pw):
        self._jobs.put(("password", u, pw))

    def delete_user(self, u):
        self._jobs.put(("delete", u))

    # ------------------------------------------------------------ engine client
    def _on_connect(self, c, userdata, flags, rc, props=None):
        if rc != 0:
            if not self._warned:
                log.info("engine MQTT login not accepted yet (%s); waiting for the account sync", rc)
                self._warned = True
            return
        self._warned = False
        self.connected = True
        log.info("engine MQTT connected to %s:%s", config.MQTT_HOST, config.MQTT_PORT)
        c.subscribe([(T.CMD_SUB, 1), (T.SENSORS_SUB, 0), (T.STATUS_SUB, 0)])
        self.engine.on_connected()

    def _on_disconnect(self, c, userdata, flags, rc, props=None):
        if self.connected:
            log.warning("engine MQTT disconnected (%s)", rc)
        self.connected = False

    def pub(self, topic, payload, retain=False, qos=0):
        if not isinstance(payload, (str, bytes)):
            payload = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        self.c.publish(topic, payload, qos=qos, retain=retain)

    def _on_message(self, c, userdata, msg):
        t = msg.topic
        try:
            parts = t.split("/")
            if len(parts) == 5 and parts[2] == "actuator" and parts[4] == "set":
                if msg.retain:
                    return                       # never replay an old retained command
                self.engine.on_command(parts[1], parts[3], msg.payload.decode("utf-8", "replace").strip())
            elif len(parts) == 3 and parts[2] == "status" and msg.payload:
                self._last_status[parts[1]] = json.loads(msg.payload)
            elif len(parts) == 3 and parts[2] == "sensors" and msg.payload:
                self._log_reading(parts[1], json.loads(msg.payload), msg.retain)
        except Exception:                        # one bad message must not stop the network thread
            log.exception("bad message on %s", t)

    def _log_reading(self, u, sens, retained):
        hour = int(sens.get("hour", -1))
        if hour < 0 or retained or self._last_hour.get(u) == hour:
            return
        first = u not in self._last_hour
        self._last_hour[u] = hour
        if first:
            return                               # start counting from the next full hour
        st = self._last_status.get(u, {})
        data = {k: v for k, v in sens.items() if k not in ("t", "hour")}
        for k in ("day", "avg_w", "health", "alive", "status"):
            if k in st:
                data[k] = st[k]
        data["act"] = st.get("act", {})
        self.engine.db_job(("reading", u, st.get("crop_id"), hour, data))
