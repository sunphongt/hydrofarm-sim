import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function Leaderboard({ me }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api("/leaderboard").then((d) => setRows(d.rows)).catch((e) => setErr(e.message)); }, []);
  return (
    <div>
      <div className="page-head"><div><h1>อันดับผลผลิต</h1><p className="muted">รอบที่เก็บเกี่ยวแล้ว เรียงตามน้ำหนักผลผลิตรวม · เกรด A ≥ 120 g/ต้น, B ≥ 80, C ≥ 40</p></div></div>
      {err && <div className="notice bad">{err}</div>}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>#</th><th>นักศึกษา</th><th className="num">ผลผลิตรวม (g)</th><th className="num">เฉลี่ย/ต้น</th><th>เกรด</th><th className="num">ต้นรอด</th><th className="num">วัน</th><th className="num">น้ำ (L)</th><th className="num">ไฟฟ้า (kWh)</th></tr></thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan="9" className="muted">ยังไม่มีใครเก็บเกี่ยว</td></tr>}
            {rows?.map((r, i) => (
              <tr key={r.id} className={r.username === me.username ? "mine" : ""}>
                <td>{i + 1}</td>
                <td><a href={`#/farm/${r.username}`}>{r.name || r.username}</a> <span className="muted small">{r.username}</span></td>
                <td className="num">{(r.yield_g || 0).toFixed(0)}</td>
                <td className="num">{(r.avg_w || 0).toFixed(1)}</td>
                <td><span className={"grade g" + r.grade}>{r.grade}</span></td>
                <td className="num">{r.alive}</td>
                <td className="num">{r.day}</td>
                <td className="num">{(r.used?.water_L ?? 0).toFixed(1)}</td>
                <td className="num">{(r.used?.energy_kWh ?? 0).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
