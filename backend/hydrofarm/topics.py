"""MQTT topic names and broker access rules (Mosquitto Dynamic Security)."""
import re

from . import config

R = config.TOPIC_ROOT
CLASS_CLOCK = f"{R}/_class/clock"
CMD_SUB = f"{R}/+/actuator/+/set"
SENSORS_SUB = f"{R}/+/sensors"
STATUS_SUB = f"{R}/+/status"
DYNSEC = "$CONTROL/dynamic-security/v1"
DYNSEC_RESP = DYNSEC + "/response"

USERNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{1,39}$")


def sensor(u, name): return f"{R}/{u}/sensor/{name}"
def sensors(u): return f"{R}/{u}/sensors"
def status(u): return f"{R}/{u}/status"
def act_set(u, a): return f"{R}/{u}/actuator/{a}/set"
def act_state(u, a): return f"{R}/{u}/actuator/{a}/state"
def actuators(u): return f"{R}/{u}/actuators"
def event(u): return f"{R}/{u}/event"


def acl(kind, topic, allow=True, priority=0):
    return {"acltype": kind, "topic": topic, "allow": allow, "priority": priority}


ROLE_ENGINE = "hf-engine"
ROLE_VIEWER = "hf-viewer"
ROLE_TEACHER = "hf-teacher"
GROUP_STUDENTS = "hf-students"


def role_student(u): return f"hf-u-{u}"


ENGINE_ACLS = [acl("publishClientSend", f"{R}/#"), acl("subscribePattern", f"{R}/#")]
VIEWER_ACLS = [acl("subscribePattern", t) for t in (
    f"{R}/+/status", f"{R}/+/sensors", f"{R}/+/sensor/#", f"{R}/+/actuators",
    f"{R}/+/actuator/+/state", f"{R}/+/event", f"{R}/_class/#")]
TEACHER_ACLS = [acl("publishClientSend", CMD_SUB), acl("subscribePattern", f"{R}/#")]


def student_acls(u):
    return [acl("publishClientSend", f"{R}/{u}/actuator/+/set"), acl("subscribePattern", f"{R}/{u}/#")]
