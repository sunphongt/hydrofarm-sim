// One MQTT-over-WebSocket connection per browser tab, logged in with the student's own broker
// account.  The broker's access rules (not this code) decide what the student may publish:
// only hydro/<own id>/actuator/<name>/set.
import mqtt from "mqtt";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

function matches(filter, topic) {
  const f = filter.split("/"), t = topic.split("/");
  for (let i = 0; i < f.length; i++) {
    if (f[i] === "#") return true;
    if (i >= t.length) return false;
    if (f[i] !== "+" && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

class Hub {
  client = null;
  state = "offline";           // offline | connecting | online | error
  error = "";
  subs = new Map();            // filter -> Set(handler)
  cache = new Map();           // topic -> last payload (string); lets late subscribers see retained values
  listeners = new Set();

  connect(m) {
    if (this.client) this.client.end(true);
    if (!m?.ws_url) { this.setState("error", "ยังไม่ได้ตั้งค่า MQTT_WS_URL บนเซิร์ฟเวอร์"); return; }
    this.setState("connecting");
    const c = mqtt.connect(m.ws_url, {
      username: m.username, password: m.password,
      clientId: `web-${m.username}-${Math.random().toString(16).slice(2, 8)}`,
      reconnectPeriod: 3000, connectTimeout: 10000, clean: true, protocolVersion: 4,
    });
    this.client = c;
    c.on("connect", () => {
      this.setState("online");
      const filters = [...this.subs.keys()];
      if (filters.length) c.subscribe(filters, { qos: 0 });
    });
    c.on("reconnect", () => this.setState("connecting"));
    c.on("close", () => { if (this.state === "online") this.setState("connecting"); });
    c.on("error", (e) => this.setState("error", e.message));
    c.on("message", (topic, buf) => {
      const s = buf.toString();
      this.cache.set(topic, s);
      for (const [f, hs] of this.subs) if (matches(f, topic)) hs.forEach((h) => h(topic, s));
    });
  }

  disconnect() {
    this.client?.end(true);
    this.client = null;
    this.cache.clear();
    this.setState("offline");
  }

  setState(s, err = "") {
    this.state = s;
    this.error = err;
    this.listeners.forEach((l) => l());
  }

  subscribe(filter, handler) {
    let hs = this.subs.get(filter);
    if (!hs) {
      hs = new Set();
      this.subs.set(filter, hs);
      if (this.client?.connected) this.client.subscribe(filter, { qos: 0 });
    }
    hs.add(handler);
    for (const [t, s] of this.cache) if (matches(filter, t)) handler(t, s);
    return () => {
      hs.delete(handler);
      if (!hs.size) {
        this.subs.delete(filter);
        this.client?.connected && this.client.unsubscribe(filter);
      }
    };
  }

  publish(topic, payload) {
    return new Promise((res, rej) => {
      if (!this.client?.connected) return rej(new Error("ยังไม่ได้เชื่อมต่อ MQTT"));
      this.client.publish(topic, payload, { qos: 1 }, (e) => (e ? rej(e) : res()));
    });
  }
}

export const hub = new Hub();

export function useHubState() {
  return useSyncExternalStore(
    (cb) => { hub.listeners.add(cb); return () => hub.listeners.delete(cb); },
    () => hub.state + "|" + hub.error,
  );
}

// Latest JSON payload of one topic (or null).
export function useJsonTopic(topic) {
  const [val, setVal] = useState(null);
  useEffect(() => {
    setVal(null);
    if (!topic) return;
    return hub.subscribe(topic, (_t, s) => {
      try { setVal(s ? JSON.parse(s) : null); } catch { /* ignore malformed */ }
    });
  }, [topic]);
  return val;
}

// Calls handler(topic, payloadString) for every message matching filter.
export function useSubscription(filter, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => (filter ? hub.subscribe(filter, (t, s) => ref.current(t, s)) : undefined), [filter]);
}
