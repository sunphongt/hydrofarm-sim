import { useCallback, useEffect, useState } from "react";
import { api, fmtClock, speedText } from "./api.js";
import { hub, useHubState, useJsonTopic } from "./mqttHub.js";
import Login from "./pages/Login.jsx";
import Password from "./pages/Password.jsx";
import Farm from "./pages/Farm.jsx";
import Village from "./pages/Village.jsx";
import Leaderboard from "./pages/Leaderboard.jsx";
import MqttInfo from "./pages/MqttInfo.jsx";
import Admin from "./pages/Admin.jsx";

function useHashRoute() {
  const get = () => window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const f = () => setRoute(get());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return route;
}
export const go = (path) => { window.location.hash = "#/" + path; };

export default function App() {
  const [me, setMe] = useState(undefined);      // undefined = loading, null = logged out
  const route = useHashRoute();

  const load = useCallback(() => api("/me").then(setMe).catch(() => setMe(null)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (me?.mqtt) hub.connect(me.mqtt);
    else hub.disconnect();
  }, [me?.username, me?.mqtt?.password, me?.mqtt?.ws_url]);

  if (me === undefined) return <div className="splash">กำลังโหลด…</div>;
  if (!me) return <Login onLogin={setMe} />;
  if (me.must_change) return <Password me={me} forced onDone={load} />;

  const [page, arg] = route;
  const teacher = me.role === "teacher";
  let body;
  switch (page) {
    case "farm": body = <Farm me={me} username={arg || me.username} key={arg || me.username} />; break;
    case "village": body = <Village me={me} />; break;
    case "rank": body = <Leaderboard me={me} />; break;
    case "mqtt": body = <MqttInfo me={me} />; break;
    case "password": body = <Password me={me} onDone={() => { load(); go(""); }} />; break;
    case "admin": body = teacher ? <Admin me={me} /> : null; break;
    default: body = teacher ? <Village me={me} /> : <Farm me={me} username={me.username} key={me.username} />;
  }
  const logout = async () => { await api("/logout", { method: "POST" }).catch(() => {}); hub.disconnect(); setMe(null); go(""); };
  const active = (p) => (page === p || (!page && p === (teacher ? "village" : "farm")) ? "active" : "");

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#/">
          <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="18" r="11" fill="#66a34a" /><circle cx="16" cy="18" r="6" fill="#a8d07a" /><rect x="4" y="25" width="24" height="4" rx="2" fill="#f4f1ea" /></svg>
          <span>HydroFarm</span>
        </a>
        <nav>
          {!teacher && <a className={active("farm")} href="#/farm">ฟาร์มของฉัน</a>}
          <a className={active("village")} href="#/village">หมู่บ้าน</a>
          <a className={active("rank")} href="#/rank">อันดับ</a>
          <a className={active("mqtt")} href="#/mqtt">MQTT</a>
          {teacher && <a className={active("admin")} href="#/admin">อาจารย์</a>}
        </nav>
        <ClockBadge />
        <div className="who">
          <MqttDot />
          <span title={me.username}>{me.name || me.username}</span>
          <a href="#/password" className="small">เปลี่ยนรหัสผ่าน</a>
          <button className="link" onClick={logout}>ออกจากระบบ</button>
        </div>
      </header>
      <main>{body}</main>
      <footer>020133855 Embedded Systems and IoT for Agriculture · แปลงผักจำลอง ข้อมูลทุกค่าวิ่งผ่าน MQTT · build {__BUILD__}</footer>
    </div>
  );
}

function ClockBadge() {
  const c = useJsonTopic("hydro/_class/clock");
  return (
    <div className={"clock" + (c?.paused ? " paused" : "")} title="เวลาของห้องเรียน ทุกแปลงใช้นาฬิกาเดียวกัน">
      <b>{fmtClock(c)}</b>
      <span>{c ? (c.paused ? "หยุดเวลา" : speedText(c.speed)) : "…"}</span>
    </div>
  );
}

function MqttDot() {
  const [state, err] = useHubState().split("|");
  const text = { online: "MQTT เชื่อมต่อแล้ว", connecting: "กำลังเชื่อมต่อ MQTT", offline: "MQTT ไม่ได้เชื่อมต่อ", error: "MQTT ผิดพลาด: " + err }[state];
  return <span className={"dot-state " + state} title={text} aria-label={text} />;
}
