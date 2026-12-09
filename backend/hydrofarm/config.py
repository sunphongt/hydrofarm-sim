"""Settings read from environment variables (Railway service variables in production)."""
import os
import secrets


def _db_url() -> str:
    url = os.environ.get("DATABASE_URL", "sqlite:///hydrofarm.db")
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _db_url()
SECRET_KEY = os.environ.get("SECRET_KEY") or secrets.token_hex(32)   # set it on Railway, or sessions reset on redeploy
ON_RAILWAY = bool(os.environ.get("RAILWAY_ENVIRONMENT") or os.environ.get("RAILWAY_ENVIRONMENT_NAME"))
SECURE_COOKIES = os.environ.get("SECURE_COOKIES", "1" if ON_RAILWAY else "0") == "1"

# MQTT broker as the web service sees it (private network on Railway)
MQTT_HOST = os.environ.get("MQTT_HOST", "localhost")
MQTT_PORT = int(os.environ.get("MQTT_PORT", "1883"))
MQTT_ADMIN_USER = os.environ.get("MQTT_ADMIN_USER", "hfadmin")
MQTT_ADMIN_PASSWORD = os.environ.get("MQTT_ADMIN_PASSWORD", "change-me-admin")

# MQTT broker as browsers and students' devices see it (shown on the "MQTT" page)
MQTT_WS_URL = os.environ.get("MQTT_WS_URL", "ws://localhost:9001")
MQTT_TCP_HOST = os.environ.get("MQTT_TCP_HOST", "localhost")
MQTT_TCP_PORT = int(os.environ.get("MQTT_TCP_PORT", "1883"))

# first teacher account (created once if missing)
ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "teacher")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")

TOPIC_ROOT = os.environ.get("TOPIC_ROOT", "hydro")
DEFAULT_SPEED = float(os.environ.get("DEFAULT_SPEED", "24"))      # simulated seconds per real second (1 day = 1 h)
PUBLISH_EVERY_S = float(os.environ.get("PUBLISH_EVERY_S", "5"))
SAVE_EVERY_S = float(os.environ.get("SAVE_EVERY_S", "30"))
MAX_STUDENTS = int(os.environ.get("MAX_STUDENTS", "200"))
ENGINE_ENABLED = os.environ.get("ENGINE_ENABLED", "1") == "1"
