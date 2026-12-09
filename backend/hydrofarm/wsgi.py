"""gunicorn entry point:  gunicorn -w 1 --threads 16 -b 0.0.0.0:$PORT hydrofarm.wsgi:app

Use exactly ONE worker: the simulation engine lives inside the worker process.
"""
import atexit
import logging

from . import config
from .app import create_app
from .engine import ENGINE

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
app = create_app()
if config.ON_RAILWAY and config.MQTT_ADMIN_PASSWORD == "change-me-admin":
    logging.getLogger("hydrofarm").error("MQTT_ADMIN_PASSWORD is not set; use the same value as the mosquitto service")
if config.ENGINE_ENABLED:
    ENGINE.start()
    atexit.register(ENGINE.stop)
