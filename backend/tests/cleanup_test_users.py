"""Delete students whose username starts with 't' followed by digits (created by integration_test.py) and reset the clock."""
import os, re, requests
BASE = os.environ.get("BASE", "http://localhost:8080"); H = {"X-Requested-With": "hydrofarm"}
s = requests.Session()
s.post(BASE + "/api/login", json={"username": os.environ.get("TEACHER", "teacher"), "password": os.environ["TEACHER_PW"]}, headers=H)
n = 0
for u in s.get(BASE + "/api/admin/students").json()["users"]:
    if u["role"] == "student" and re.fullmatch(r"t\d+", u["username"]):
        s.delete(f"{BASE}/api/admin/students/{u['username']}", headers=H); n += 1
s.post(BASE + "/api/admin/clock", json={"speed": 24, "paused": False}, headers=H)
print("removed", n)
