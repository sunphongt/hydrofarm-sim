import { useState } from "react";
import { api } from "../api.js";

export default function Password({ forced, onDone }) {
  const [o, setO] = useState("");
  const [n, setN] = useState("");
  const [n2, setN2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (n !== n2) return setErr("รหัสผ่านใหม่สองช่องไม่ตรงกัน");
    setBusy(true); setErr("");
    try { await api("/password", { method: "POST", body: { old: o, new: n } }); onDone(); }
    catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <div className="login-wrap">
      <form className="login card" onSubmit={submit}>
        <h1>{forced ? "ตั้งรหัสผ่านใหม่" : "เปลี่ยนรหัสผ่าน"}</h1>
        {forced && <p className="muted">เข้าสู่ระบบครั้งแรก ต้องเปลี่ยนรหัสผ่านที่อาจารย์ให้มาก่อน</p>}
        <label>รหัสผ่านเดิม<input type="password" value={o} onChange={(e) => setO(e.target.value)} autoComplete="current-password" required /></label>
        <label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)<input type="password" value={n} onChange={(e) => setN(e.target.value)} autoComplete="new-password" minLength={8} required /></label>
        <label>ยืนยันรหัสผ่านใหม่<input type="password" value={n2} onChange={(e) => setN2(e.target.value)} autoComplete="new-password" minLength={8} required /></label>
        {err && <div className="notice bad" role="alert">{err}</div>}
        <button className="primary" disabled={busy}>บันทึก</button>
        <p className="muted small">รหัสผ่านเว็บแยกจากรหัสผ่าน MQTT การเปลี่ยนตรงนี้ไม่กระทบ Node-RED หรือ ESP32 ที่เชื่อมอยู่</p>
      </form>
    </div>
  );
}
