import { useEffect, useState } from "react";
import { api, speedText } from "../api.js";
import { useJsonTopic } from "../mqttHub.js";

const SPEEDS = [1, 24, 48, 96, 144, 360, 720, 1440, 3600, 86400];

export default function Admin() {
  const [users, setUsers] = useState([]);
  const [csv, setCsv] = useState("");
  const [created, setCreated] = useState(null);
  const [msg, setMsg] = useState(null);
  const clock = useJsonTopic("hydro/_class/clock");
  const [filter, setFilter] = useState("");

  const load = () => api("/admin/students").then((d) => setUsers(d.users)).catch((e) => setMsg({ bad: true, text: e.message }));
  const [round, setRound] = useState(null);
  const [roundName, setRoundName] = useState("");
  const loadRound = () => api("/leaderboard").then(setRound).catch(() => {});
  useEffect(() => { load(); loadRound(); }, []);

  const doImport = async () => {
    setMsg(null);
    try {
      const r = await api("/admin/students", { method: "POST", body: { csv } });
      setCreated(r.created);
      setMsg({ text: `เพิ่ม ${r.created.length} คน${r.skipped.length ? ` · ข้าม ${r.skipped.length} แถว: ${r.skipped.slice(0, 5).map((s) => `${s.username} (${s.reason})`).join(", ")}` : ""}` });
      setCsv(""); load();
    } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const onFile = (e) => { const f = e.target.files?.[0]; if (f) f.text().then(setCsv); };
  const reset = async (u, kind) => {
    const what = kind === "mqtt" ? "รหัส MQTT (Node-RED/ESP32 ที่เชื่อมอยู่จะหลุด)" : "รหัสผ่านเว็บ";
    if (!window.confirm(`รีเซ็ต${what} ของ ${u}?`)) return;
    try {
      const r = await api(`/admin/students/${u}/reset`, { method: "POST", body: { web: kind === "web", mqtt: kind === "mqtt" } });
      setMsg({ text: r.password ? `รหัสผ่านเว็บใหม่ของ ${u}: ${r.password} (ต้องเปลี่ยนเมื่อเข้าครั้งแรก)` : `รีเซ็ตรหัส MQTT ของ ${u} แล้ว นักศึกษาดูรหัสใหม่ได้ที่หน้า MQTT` });
    } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const del = async (u) => {
    if (!window.confirm(`ลบบัญชี ${u} และประวัติการปลูกทั้งหมด? ย้อนกลับไม่ได้`)) return;
    try { await api(`/admin/students/${u}`, { method: "DELETE" }); load(); } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const stopFarm = async (u) => {
    if (!window.confirm(`หยุดการปลูกของ ${u}?`)) return;
    try { await api(`/admin/farm/${u}/stop`, { method: "POST" }); load(); } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const growing = users.filter((u) => u.status === "growing").length;
  const newRound = async () => {
    if (!window.confirm(`เริ่มรอบแข่งใหม่?\n\n• แปลงที่กำลังปลูกอยู่จะถูกหยุดทั้งหมด (ตอนนี้ ${growing} แปลง) ย้อนกลับไม่ได้\n• หน้าอันดับจะว่าง และนับเฉพาะรอบที่ปลูกหลังจากนี้\n• ผลของ ${round?.round.name || "รอบเดิม"} ยังเก็บไว้ เลือกดูย้อนหลังได้`)) return;
    setMsg(null);
    try {
      const r = await api("/admin/round", { method: "POST", body: { name: roundName } });
      setMsg({ text: `เริ่ม ${r.name} แล้ว · หยุดแปลง ${r.stopped} แปลง · เก็บอันดับรอบเดิมไว้ ${r.kept} คน` });
      setRoundName(""); load(); loadRound();
    } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const undoRound = async () => {
    if (!window.confirm(`ยกเลิก ${round.round.name} แล้วกลับไปใช้อันดับของรอบก่อนหน้า?\n\nผลที่เก็บเกี่ยวในรอบนี้จะนับรวมกับรอบก่อนหน้า และคะแนนรอบก่อนหน้าจะคิดตามกติกาปัจจุบัน ส่วนแปลงที่หยุดไปแล้วไม่กลับมา`)) return;
    try { const r = await api("/admin/round", { method: "DELETE" }); setMsg({ text: `กลับไปใช้ ${r.name} แล้ว` }); loadRound(); } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const setClock = async (body) => {
    try { await api("/admin/clock", { method: "POST", body }); } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const downloadCreated = () => {
    const text = "username,name,password\n" + created.map((c) => `${c.username},"${(c.name || "").replace(/"/g, '""')}",${c.password}`).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" }));
    a.download = "hydrofarm_initial_passwords.csv";
    a.click();
  };
  const shown = users.filter((u) => !filter || u.username.includes(filter) || (u.name || "").includes(filter));

  return (
    <div className="admin">
      <div className="page-head"><div><h1>สำหรับอาจารย์</h1><p className="muted">จัดการนักศึกษา เวลาของห้องเรียน และส่งออกผล</p></div></div>
      {msg && <div className={"notice " + (msg.bad ? "bad" : "ok")} role="status">{msg.text}</div>}

      <div className="admin-grid">
        <div className="card">
          <h2>เวลาของห้องเรียน</h2>
          <p className="big">{clock ? `วันที่ ${clock.day} · ${clock.time}` : "–"} <span className="muted">{clock && (clock.paused ? "(หยุดอยู่)" : speedText(clock.speed))}</span></p>
          <div className="speed-btns">
            {SPEEDS.map((s) => (
              <button key={s} className={"ghost small" + (clock?.speed === s ? " active" : "")} onClick={() => setClock({ speed: s })}
                title={s > 3600 ? "สาธิตเท่านั้น ปั๊มเติมน้ำทำงานตามเวลาจริงจึงเติมไม่ทัน" : ""}>
                {s}×<small>{speedText(s)}</small>
              </button>
            ))}
          </div>
          <button className={clock?.paused ? "primary" : "ghost"} onClick={() => setClock({ paused: !clock?.paused })}>{clock?.paused ? "เดินเวลาต่อ" : "หยุดเวลาทั้งห้อง"}</button>
          <p className="muted small">ค่าเริ่มต้น 24× (1 วันจำลอง = 1 ชั่วโมงจริง) ผักโตครบ 30 วันใน 30 ชั่วโมง · ตัวโดสและปั๊มเติมน้ำทำงานตามวินาทีจริง ความเร็วเกิน 3600× ใช้สาธิตเท่านั้น</p>
          <a className="button" href="/api/admin/export.csv">ส่งออกผลการปลูก (CSV)</a>
        </div>

        <div className="card">
          <h2>นำเข้านักศึกษา (CSV)</h2>
          <p className="muted small">หนึ่งแถวต่อหนึ่งคน: <code>รหัสนักศึกษา,ชื่อ-สกุล</code> แถวหัวตารางจะถูกข้าม ระบบสร้างรหัสผ่านเว็บและ MQTT ให้</p>
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
          <textarea rows="6" value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"6501234567,สมชาย ใจดี\n6501234568,สมหญิง รักผัก"} />
          <button className="primary" disabled={!csv.trim()} onClick={doImport}>นำเข้า</button>
          {created?.length > 0 && (
            <div className="created">
              <p><b>รหัสผ่านเริ่มต้น</b> แสดงครั้งเดียว ดาวน์โหลดเก็บไว้แจกนักศึกษา</p>
              <button onClick={downloadCreated}>ดาวน์โหลด CSV รหัสผ่าน</button>
              <table><tbody>{created.slice(0, 10).map((c) => <tr key={c.username}><td>{c.username}</td><td>{c.name}</td><td><code>{c.password}</code></td></tr>)}</tbody></table>
              {created.length > 10 && <p className="muted small">และอีก {created.length - 10} คนในไฟล์ CSV</p>}
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>รอบแข่ง</h2>
        <p>ปัจจุบัน: <b>{round?.round.name || "–"}</b> <span className="muted small">{round && `เก็บเกี่ยวแล้ว ${round.rows.length} คน · กำลังปลูก ${growing} แปลง`}</span></p>
        <div className="round-new">
          <input value={roundName} maxLength={60} onChange={(e) => setRoundName(e.target.value)} placeholder={`ชื่อรอบใหม่ (ไม่ใส่ = รอบที่ ${(round?.round.n || 1) + 1})`} aria-label="ชื่อรอบใหม่" />
          <button className="primary" disabled={!round} onClick={newRound}>เริ่มรอบแข่งใหม่</button>
          {round?.rounds.length > 1 && <button className="ghost" onClick={undoRound}>ยกเลิกรอบล่าสุด</button>}
        </div>
        <p className="muted small">หยุดแปลงทุกแปลงและล้างหน้าอันดับ โดยไม่ลบบัญชี รหัสผ่าน หรือผลการปลูกเดิม คะแนนของรอบที่ปิดแล้วจะไม่เปลี่ยนแม้ปรับกติกาภายหลัง</p>
      </div>

      <div className="card table-wrap">
        <div className="page-head"><h2>บัญชีทั้งหมด ({users.length})</h2><input placeholder="ค้นหา" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="ค้นหานักศึกษา" /></div>
        <table>
          <thead><tr><th>รหัส</th><th>ชื่อ</th><th>สถานะแปลง</th><th>เข้าระบบล่าสุด</th><th></th></tr></thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.username}>
                <td><a href={`#/farm/${u.username}`}>{u.username}</a>{u.role === "teacher" && <span className="tag">อาจารย์</span>}</td>
                <td>{u.name}{u.must_change && <span className="tag warn">ยังไม่เปลี่ยนรหัส</span>}</td>
                <td>{{ growing: "กำลังปลูก", dead: "ผักตาย", harvested: "เก็บเกี่ยวแล้ว", stopped: "หยุดปลูก", idle: "ว่าง" }[u.status] || u.status}</td>
                <td className="small">{u.last_login ? new Date(u.last_login).toLocaleString("th-TH") : "–"}</td>
                <td className="row-btns">
                  <button className="ghost small" onClick={() => reset(u.username, "web")}>รีเซ็ตรหัสเว็บ</button>
                  <button className="ghost small" onClick={() => reset(u.username, "mqtt")}>รีเซ็ตรหัส MQTT</button>
                  {u.status === "growing" && <button className="ghost small" onClick={() => stopFarm(u.username)}>หยุดแปลง</button>}
                  {u.role !== "teacher" && <button className="ghost small danger" onClick={() => del(u.username)}>ลบ</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
