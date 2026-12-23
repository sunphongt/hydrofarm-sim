import { useEffect, useRef } from "react";
import { LABEL, UNIT, actLabel, speedText } from "./api.js";
import FarmCanvas from "./FarmCanvas.jsx";

const SHOW = ["ph", "ec", "water_temp", "water_level", "do", "air_temp", "ppfd"];
const DIGITS = { ph: 2, ec: 2, water_temp: 1, water_level: 0, do: 1, air_temp: 1, ppfd: 0 };
const TARGET = { ph: [5.5, 6.5], ec: [0.8, 1.2], water_temp: [20, 22.2], do: [6, 99], water_level: [40, 100] };
const ACTS = ["pump", "refill", "dose_a", "dose_b", "ph_down", "ph_up", "chiller", "light"];

// Full-screen view for a classroom projector: the farm scene as large as the screen allows,
// big sensor numbers and actuator states underneath.  Esc or the close button leaves it.
export default function ProjectorView({ username, st, se, act = {}, clock, onClose }) {
  const box = useRef(null);
  // The parent re-renders on every MQTT message and passes a new onClose each time.  Keep the latest one in a
  // ref so the effect below runs once: re-running it would leave full screen and close the view by itself.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = box.current;
    el.requestFullscreen?.().catch(() => {});            // falls back to a fixed overlay when refused
    const onFs = () => { if (!document.fullscreenElement) close.current(); };
    const onKey = (e) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const hour = clock ? clock.sim_h % 24 : 12;
  return (
    <div className="projector" ref={box} role="dialog" aria-label="Projector View">
      <header className="pj-head">
        <div className="pj-who">
          <b>{st?.name || username}</b>
          <span>{username}</span>
        </div>
        <div className="pj-stats">
          <Big label="สถานะ" value={st?.stage || "–"} />
          <Big label="วันที่ปลูก" value={st ? st.day.toFixed(1) : "–"} />
          <Big label="ผักรอด" value={st ? `${st.alive}/${st.plants}` : "–"} />
          <Big label="น้ำหนักเฉลี่ย" value={st ? `${st.avg_w.toFixed(0)} g` : "–"} />
          <Big label="สุขภาพ" value={st ? `${st.health.toFixed(0)}%` : "–"} />
        </div>
        <div className="pj-clock">
          <b>{clock ? `วันที่ ${clock.day} · ${clock.time}` : "–"}</b>
          <span>{clock ? (clock.paused ? "หยุดเวลา" : speedText(clock.speed)) : ""}</span>
        </div>
        <button className="pj-close" onClick={onClose} aria-label="ออกจาก Projector View">✕ ออก (Esc)</button>
      </header>
      <div className="pj-scene">
        <FarmCanvas st={st} se={se} act={act} hour={hour} animate fill />
      </div>
      <footer className="pj-foot">
        <div className="pj-sensors">
          {SHOW.map((k) => {
            const v = se?.[k], t = TARGET[k];
            const off = t && typeof v === "number" && (v < t[0] || v > t[1]);
            return (
              <div key={k} className={"pj-sensor" + (off ? " off" : "")}>
                <span>{LABEL[k]}</span>
                <b>{typeof v === "number" ? v.toFixed(DIGITS[k]) : "–"}<small> {UNIT[k]}</small></b>
              </div>
            );
          })}
        </div>
        <div className="pj-acts">
          {ACTS.map((a) => <span key={a} className={"pj-act" + (act[a] ? " on" : "")}>{actLabel(a)} {act[a] ? "ON" : "OFF"}</span>)}
        </div>
      </footer>
    </div>
  );
}

function Big({ label, value }) {
  return <div className="pj-big"><span>{label}</span><b>{value}</b></div>;
}
