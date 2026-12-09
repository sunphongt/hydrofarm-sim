import { useState } from "react";
import { api } from "../api.js";

export default function Login({ onLogin }) {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try { onLogin(await api("/login", { method: "POST", body: { username: u.trim(), password: p } })); }
    catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <div className="login-wrap">
      <form className="login card" onSubmit={submit}>
        <div className="login-art" aria-hidden="true">
          <svg viewBox="0 0 220 70" width="220" height="70">
            <rect x="10" y="44" width="200" height="10" rx="4" fill="#f4f1ea" stroke="#c9ccc8" />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <g key={i} transform={`translate(${28 + i * 33},44)`}>
                <ellipse cx="0" cy="-8" rx={8 + i} ry={7 + i * 0.6} fill={i % 2 ? "#6fae4c" : "#5c9a3e"} />
                <ellipse cx="-4" cy="-12" rx={5 + i * 0.6} ry={5} fill="#8cc463" />
              </g>
            ))}
          </svg>
        </div>
        <h1>HydroFarm</h1>
        <p className="muted">ฟาร์มผักสลัดไฮโดรโพนิกส์จำลองบนคลาวด์ ควบคุมทุกอย่างผ่าน MQTT</p>
        <label>รหัสนักศึกษา<input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoFocus required /></label>
        <label>รหัสผ่าน<input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required /></label>
        {err && <div className="notice bad" role="alert">{err}</div>}
        <button className="primary" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
        <p className="muted small">ลืมรหัสผ่าน ให้อาจารย์ผู้สอนรีเซ็ตให้</p>
      </form>
    </div>
  );
}
