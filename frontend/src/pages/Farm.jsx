import { useCallback, useEffect, useState } from "react";
import { api, actLabel, LABEL, UNIT } from "../api.js";
import { hub, useHubState, useJsonTopic, useSubscription } from "../mqttHub.js";
import FarmCanvas from "../FarmCanvas.jsx";
import LineChart from "../LineChart.jsx";
import ProjectorView from "../ProjectorView.jsx";

const TARGET = { ph: [5.5, 6.5], ec: [0.8, 1.2], water_temp: [20, 22.2], do: [6, 99], water_level: [40, 100] };
const DIGITS = { ph: 2, ec: 2, water_temp: 1, water_level: 0, do: 1, flow: 1, air_temp: 1, humidity: 0, light: 0, ppfd: 0 };
const SWITCHES = ["pump", "refill", "chiller", "light"];
const DOSERS = ["dose_a", "dose_b", "ph_down", "ph_up"];
const FACTOR = { light: "แสง", ph: "pH", ec: "ธาตุอาหาร", temp: "อุณหภูมิน้ำ", do: "ออกซิเจน", root: "น้ำถึงราก", balance: "สมดุล A:B" };
const GRADE = (w) => (w >= 120 ? "A" : w >= 80 ? "B" : w >= 40 ? "C" : "D");

export default function Farm({ me, username }) {
  const own = username === me.username;
  const canControl = own || me.role === "teacher";
  const base = `hydro/${username}`;
  const st = useJsonTopic(`${base}/status`);
  const se = useJsonTopic(`${base}/sensors`);
  const act = useJsonTopic(`${base}/actuators`) || st?.act || {};
  const clock = useJsonTopic("hydro/_class/clock");
  const [hubState] = useHubState().split("|");
  const [events, setEvents] = useState([]);
  const [hist, setHist] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState({});
  const [dur, setDur] = useState(2);
  const [proj, setProj] = useState(false);

  const loadHist = useCallback(() => api(`/farms/${username}/history`).then((d) => setHist(d.rows)).catch(() => {}), [username]);
  useEffect(() => {
    api(`/farms/${username}/events`).then((d) => setEvents(d.events)).catch((e) => setMsg({ bad: true, text: e.message }));
    loadHist();
    const id = setInterval(loadHist, 20000);
    return () => clearInterval(id);
  }, [username, loadHist]);

  useSubscription(`${base}/event`, (_t, s) => {
    try {
      const e = JSON.parse(s);
      setEvents((old) => (old.some((o) => o.sim_h === e.sim_h && o.msg === e.msg) ? old : [e, ...old].slice(0, 200)));
    } catch { /* ignore */ }
  });
  useEffect(() => { setPending({}); }, [act && JSON.stringify(act)]);

  const send = async (a, payload) => {
    setMsg(null);
    setPending((p) => ({ ...p, [a]: true }));
    try {
      await hub.publish(`${base}/actuator/${a}/set`, payload);
    } catch (e) {
      setPending((p) => ({ ...p, [a]: false }));
      setMsg({ bad: true, text: `ส่งคำสั่งไม่สำเร็จ: ${e.message}` });
    }
    setTimeout(() => setPending((p) => ({ ...p, [a]: false })), 4000);
  };

  const crop = async (path, body, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setMsg(null);
    try {
      await api(path, { method: "POST", body });
      setHist([]); setTimeout(loadHist, 1500);
    } catch (e) { setMsg({ bad: true, text: e.message }); }
    setBusy(false);
  };

  const status = st?.status || "idle";
  const growing = status === "growing";
  const hour = clock ? clock.sim_h % 24 : 12;

  return (
    <div className="farm-page">
      <section className="farm-head">
        <div>
          <h1>{own ? "ฟาร์มของฉัน" : `ฟาร์มของ ${st?.name || username}`}</h1>
          <p className="muted">{username}{!canControl && " · ดูได้อย่างเดียว สั่งงานไม่ได้"}</p>
        </div>
        <div className="head-stats">
          <Stat label="สถานะ" value={st?.stage || "–"} tone={status === "dead" ? "bad" : growing ? "ok" : ""} />
          <Stat label="วันที่ปลูก" value={st ? st.day.toFixed(1) : "–"} />
          <Stat label="ผักรอด" value={st ? `${st.alive}/${st.plants}` : "–"} />
          <Stat label="น้ำหนักเฉลี่ย" value={st ? `${st.avg_w.toFixed(0)} g` : "–"} sub={st && (st.can_harvest || st.status === "harvested") ? `เกรด ${GRADE(st.sell_avg_w ?? st.avg_w)}` : ""} />
          <Stat label="สุขภาพ" value={st ? `${st.health.toFixed(0)}%` : "–"} tone={st && st.health < 50 ? "bad" : ""} />
        </div>
        <div className="crop-btns">
          <button className="ghost" onClick={() => setProj(true)} title="เต็มจอสำหรับฉายโปรเจกเตอร์">⛶ Projector View</button>
        </div>
        {own && (
          <div className="crop-btns">
            {!growing && <button className="primary" disabled={busy} onClick={() => crop("/farm/start")}>เริ่มปลูกผักสลัด</button>}
            {growing && st?.can_harvest && <button className="primary" disabled={busy} onClick={() => crop("/farm/stop", { mode: "harvest" })}>เก็บเกี่ยว</button>}
            {growing && <button className="ghost danger" disabled={busy} onClick={() => crop("/farm/stop", { mode: "abandon" }, "หยุดปลูกรอบนี้? ผักทั้งหมดจะถูกทิ้งและไม่ได้คะแนน")}>หยุดปลูก</button>}
          </div>
        )}
      </section>

      {proj && <ProjectorView username={username} st={st} se={se} act={act} clock={clock} onClose={() => setProj(false)} />}
      {msg && <div className={"notice " + (msg.bad ? "bad" : "ok")} role="status">{msg.text}</div>}
      {hubState !== "online" && <div className="notice warn">MQTT ยังไม่เชื่อมต่อ ค่าบนหน้านี้จะไม่อัปเดตและสั่งงานไม่ได้</div>}

      <div className="farm-grid">
        <div className="col">
        <div className="card scene-card">
          <FarmCanvas st={st} se={se} act={act} hour={hour} animate height={600} />
          {status === "idle" && <div className="scene-note">{own ? "แปลงว่าง กด ‘เริ่มปลูกผักสลัด’ เพื่อลงต้นกล้า 12 ต้น" : "แปลงว่าง"}</div>}
          {growing && st?.factors && <Factors f={st.factors} />}
          {growing && typeof st?.dli_today === "number" && <DayLight st={st} />}
        </div>
        <div className="card events">
          <h2>เหตุการณ์ <span className="muted small">hydro/{username}/event</span></h2>
          <ul>
            {events.length === 0 && <li className="muted">ยังไม่มีเหตุการณ์</li>}
            {events.slice(0, 60).map((e, i) => (
              <li key={i} className={e.level}><time>ว.{Math.floor(e.sim_h / 24) + 1} {e.time || hh(e.sim_h)}</time>{e.msg}</li>
            ))}
          </ul>
        </div>
        </div>
        <div className="col">

        <div className="card">
          <h2>เซนเซอร์ <span className="muted small">hydro/{username}/sensor/…</span></h2>
          <div className="sensors">
            {Object.keys(DIGITS).map((k) => {
              const v = se?.[k];
              const t = TARGET[k];
              const off = t && typeof v === "number" && (v < t[0] || v > t[1]);
              return (
                <div key={k} className={"sensor" + (off ? " off" : "")}>
                  <span className="s-label">{LABEL[k]}</span>
                  <span className="s-val">{typeof v === "number" ? v.toFixed(DIGITS[k]) : "–"}<small> {UNIT[k]}</small></span>
                  {t && <span className="s-target">{off ? "⚠ " : ""}เป้า {t[1] > 90 && k === "do" ? `≥ ${t[0]}` : k === "water_level" ? `≥ ${t[0]}` : `${t[0]}–${t[1]}`}</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <h2>ตัวกระตุ้น <span className="muted small">publish → …/actuator/&lt;ชื่อ&gt;/set</span></h2>
          <div className="acts">
            {SWITCHES.map((a) => (
              <div key={a} className={"act" + (act[a] ? " on" : "")}>
                <span>{actLabel(a)}<small>{a}</small></span>
                {canControl ? (
                  <button className={"toggle" + (act[a] ? " on" : "")} role="switch" aria-checked={!!act[a]} disabled={pending[a]}
                    onClick={() => send(a, act[a] ? "OFF" : "ON")}>{pending[a] ? "…" : act[a] ? "ON" : "OFF"}</button>
                ) : <b className="state">{act[a] ? "ON" : "OFF"}</b>}
              </div>
            ))}
          </div>
          <h3>ปั๊มโดส <span className="muted small">เปิดตามเวลาจริงที่กำหนด แล้วปิดเอง</span></h3>
          {canControl && (
            <label className="dur">เปิดนาน
              <select value={dur} onChange={(e) => setDur(+e.target.value)}>
                {[0.5, 1, 2, 5, 10, 30].map((d) => <option key={d} value={d}>{d} วินาที</option>)}
              </select>
              <span className="muted small">≈ {(dur * 100 / 60).toFixed(1)} mL</span>
            </label>
          )}
          <div className="acts">
            {DOSERS.map((a) => (
              <div key={a} className={"act" + (act[a] ? " on" : "")}>
                <span>{actLabel(a)}<small>{a}</small></span>
                {canControl ? (
                  act[a] ? <button className="toggle on" onClick={() => send(a, "OFF")}>หยุด</button>
                    : <button className="toggle" disabled={pending[a]} onClick={() => send(a, JSON.stringify({ state: "ON", duration: dur }))}>{pending[a] ? "…" : `เติม ${dur} s`}</button>
                ) : <b className="state">{act[a] ? "ON" : "OFF"}</b>}
              </div>
            ))}
          </div>
          {st?.used && <Used u={st.used} />}
        </div>
        </div>

      </div>

      <section className="card charts">
        <h2>ประวัติรายชั่วโมง <span className="muted small">บันทึกจากข้อความ MQTT ที่ส่งออกจริง</span></h2>
        <div className="chart-grid">
          <LineChart rows={hist} field="avg_w" label="น้ำหนักเฉลี่ยต่อต้น" unit="g" digits={0} />
          <LineChart rows={hist} field="ph" label="pH" band={TARGET.ph} digits={2} />
          <LineChart rows={hist} field="ec" label="EC" unit="mS/cm" band={TARGET.ec} digits={2} />
          <LineChart rows={hist} field="water_temp" label="อุณหภูมิน้ำ" unit="°C" band={TARGET.water_temp} />
          <LineChart rows={hist} field="water_level" label="ระดับน้ำ" unit="%" band={TARGET.water_level} digits={0} />
          <LineChart rows={hist} field="health" label="สุขภาพผัก" unit="%" digits={0} />
        </div>
      </section>
    </div>
  );
}

const hh = (h) => `${String(Math.floor(h % 24)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;

function Stat({ label, value, sub, tone = "" }) {
  return <div className={"stat " + tone}><span>{label}</span><b>{value}</b>{sub && <small>{sub}</small>}</div>;
}

const FACTOR_HINT = {
  light: "แสงสะสมต่อวัน ≥ 15 mol/m²/วัน (เปิดไฟ LED ช่วยได้)", ph: "pH 5.5–6.5", ec: "EC 0.8–1.2 mS/cm",
  temp: "น้ำ 18–24 °C (28 °C = 0.85)", do: "ออกซิเจนละลาย ≥ 6 mg/L", root: "ปั๊มน้ำวนเปิด รากได้น้ำ",
  balance: "เติมปุ๋ย A และ B เท่ากัน",
};

function Factors({ f }) {
  const keys = Object.keys(FACTOR);
  const rate = keys.reduce((p, k) => p * (f[k] ?? 0), 1);
  const worst = keys.reduce((a, k) => ((f[k] ?? 0) < (f[a] ?? 0) ? k : a), keys[0]);
  return (
    <div className="factors-box">
      <div className="factors-head">
        <h3>ปัจจัยการเติบโต <span className="muted small">1.00 = ดีที่สุด · 0 = ผักหยุดโต</span></h3>
        <p className="small">
          ผักโตได้ <b>{Math.round(rate * 100)}%</b> ของอัตราสูงสุด (ผลคูณของทุกค่า)
          {rate < 0.995 && <> · ตัวที่ฉุดมากที่สุด: <b>{FACTOR[worst]}</b></>}
        </p>
      </div>
    <div className="factors" aria-label="ปัจจัยการเติบโต 1.00 = ดีที่สุด">
      {Object.entries(FACTOR).map(([k, lab]) => {
        const v = f[k] ?? 0;
        return (
          <div key={k} className="factor" title={`${lab} ${v.toFixed(2)} · ได้ 1.00 เมื่อ ${FACTOR_HINT[k]}`}>
            <span>{lab}</span>
            <div className="bar"><i style={{ width: `${Math.min(100, v * 100)}%` }} className={v < 0.5 ? "bad" : v < 0.8 ? "warn" : ""} /></div>
            <b>{v.toFixed(2)}</b>
          </div>
        );
      })}
    </div>
      <p className="factors-foot small muted">ค่าใดต่ำกว่า 0.35 (ยกเว้นแสง) สุขภาพผักจะลดลง · วางเมาส์บนแถบเพื่อดูช่วงที่ได้ 1.00</p>
    </div>
  );
}

// Light received since 00:00 against the target (15) and the tipburn limit (20 mol/m²/day).
function DayLight({ st }) {
  const v = st.dli_today, over = v > 20, burnt = st.tipburn > 0;
  return (
    <div className="factors-box">
      <div className="factors-head">
        <h3>แสงสะสมวันนี้ <span className="muted small">พอที่ 15 · เกิน 20 mol/m² ติดกัน 3 วัน ปลายใบไหม้</span></h3>
      </div>
      <div className="daylight">
        <div className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, v / 30 * 100)}%` }} className={over ? "bad" : v > 15 ? "warn" : ""} /><u style={{ left: "50%" }} /><u style={{ left: "66.7%" }} /></div>
        <b>{v.toFixed(1)}</b>
      </div>
      <p className="factors-foot small muted">
        เมื่อวาน {st.dli_last.toFixed(1)} mol/m²{st.over_days > 0 && <> · เกินติดกันมาแล้ว <b>{st.over_days}</b> วัน</>}
      </p>
      {burnt && <p className="burn small">ใบไหม้ <b>{st.tipburn.toFixed(1)}%</b> ขายได้ <b>{st.sell_avg_w.toFixed(1)} g/ต้น</b> จากน้ำหนักสด {st.avg_w.toFixed(1)} g</p>}
    </div>
  );
}

function Used({ u }) {
  const items = [["น้ำที่เติม", u.water_L, "L"], ["ปุ๋ย A", u.a_mL, "mL"], ["ปุ๋ย B", u.b_mL, "mL"], ["กรด", u.acid_mL, "mL"], ["ด่าง", u.base_mL, "mL"], ["ไฟฟ้า", (u.energy_Wh || 0) / 1000, "kWh"]];
  return (
    <div className="used">
      <h3>ทรัพยากรที่ใช้ในรอบนี้</h3>
      <dl>{items.map(([l, v, un]) => <div key={l}><dt>{l}</dt><dd>{(v || 0).toFixed(un === "kWh" ? 2 : 1)} {un}</dd></div>)}</dl>
    </div>
  );
}
