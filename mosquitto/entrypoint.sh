#!/bin/sh
# Starts Mosquitto with a fresh Dynamic Security file on every boot.
# The web service owns the account list: each time it (re)connects it re-creates every
# role, group and client, so nothing is lost when this file is regenerated.  Regenerating
# also means the admin password always equals MQTT_ADMIN_PASSWORD.
set -e
DATA=/mosquitto/data
: "${MQTT_ADMIN_USER:?Set MQTT_ADMIN_USER on the mosquitto service}"
: "${MQTT_ADMIN_PASSWORD:?Set MQTT_ADMIN_PASSWORD on the mosquitto service}"
mkdir -p "$DATA"
rm -f "$DATA/dynamic-security.json"
mosquitto_ctrl dynsec init "$DATA/dynamic-security.json" "$MQTT_ADMIN_USER" "$MQTT_ADMIN_PASSWORD" >/dev/null
chown -R mosquitto:mosquitto "$DATA" 2>/dev/null || true
chmod 700 "$DATA" 2>/dev/null || true
chmod 600 "$DATA/dynamic-security.json" 2>/dev/null || true
echo "dynamic security initialised for admin user $MQTT_ADMIN_USER"
exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
