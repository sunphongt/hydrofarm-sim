import { useEffect, useState } from "react";
import { api } from "../api.js";

const n = (v, d = 1) => (v == null ? "–" : v.toFixed(d));

export default function Leaderboard({ me }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [round, setRound] = useState("");               // "" = the current round
  useEffect(() => {
    api("/leaderboard" + (round ? `?round=${round}` : "")).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message));
  }, [round]);
  const rows = data?.rows;
  const w = data?.rule.weights, ref = data?.rule.saving_ref;
  return (
    <div>
      <div className="page-head"><div><h1>อันดับผลผลิต</h1><p className="muted">เรียงตามคะแนนรวม 100 คะแนน ใช้รอบเก็บเกี่ยวที่ดีที่สุดของแต่ละคน</p></div>
        {data?.rounds.length > 1 && (
          <label className="round-pick">รอบแข่ง
            <select value={data.round.n} onChange={(e) => setRound(e.target.value)}>
              {[...data.rounds].reverse().map((r, i) => <option key={r.n} value={r.n}>{r.name}{i === 0 ? " (ปัจจุบัน)" : ""}</option>)}
            </select>
          </label>
        )}
      </div>
      {data && !data.round.current && <div className="notice warn">กำลังดูผลของ {data.round.name} ซึ่งปิดแล้ว คะแนนเป็นไปตามกติกาของรอบนั้น</div>}
      {err && <div className="notice bad">{err}</div>}
      {data && (
        <div className="card">
          <b>วิธีคิดคะแนน</b>
          <ul className="rank-rule">
            <li><b>น้ำหนักเฉลี่ยต่อวัน {w.growth}</b> – น้ำหนักที่ขายได้เฉลี่ยต่อต้น (หักใบไหม้แล้ว) ÷ จำนวนวันที่ปลูก ได้เต็มที่ {data.rule.growth_ref} g/วัน (เท่ากับ 120 g ในวันที่ 30)</li>
            <li><b>ต้นรอด {w.survival}</b> – จำนวนต้นที่รอดตอนเก็บเกี่ยว จาก 12 ต้น</li>
            <li><b>ความประหยัด {w.saving}</b> – น้ำ ไฟฟ้า และปุ๋ย A+B ที่ใช้ต่อผลผลิต 1 kg อย่างละ 1 ใน 3 ได้เต็มเมื่อใช้ไม่เกิน {ref.water} L, {ref.energy} kWh และ {ref.fert} mL ถ้าใช้เป็น 2 เท่าได้ครึ่งหนึ่ง (นับสารละลายตั้งต้นในถังด้วย)</li>
          </ul>
          <p className="muted small">ค่าไฟคิดจากไฟฟ้าที่ใช้ทั้งรอบปลูก × {data.rule.baht_per_kwh} บาท/kWh แสดงให้ดูเท่านั้น ไม่ได้คิดเป็นคะแนนเพิ่ม</p>
        </div>
      )}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>#</th><th>นักศึกษา</th><th className="num">คะแนนรวม</th><th className="num">น้ำหนัก/วัน</th><th className="num">ต้นรอด</th><th className="num">ประหยัด</th>
              <th className="num">ขายได้ (g)</th><th className="num">ใบไหม้ (%)</th><th>เกรด</th><th className="num">วัน</th><th className="num">น้ำ (L/kg)</th><th className="num">ไฟฟ้า (kWh/kg)</th><th className="num">ค่าไฟ (บาท)</th><th className="num">ปุ๋ย (mL/kg)</th><th className="num">รอบที่เก็บ</th></tr>
          </thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan="15" className="muted">ยังไม่มีใครเก็บเกี่ยว</td></tr>}
            {rows?.map((r, i) => (
              <tr key={r.id} className={r.username === me.username ? "mine" : ""}>
                <td>{i + 1}</td>
                <td><a href={`#/farm/${r.username}`}>{r.name || r.username}</a> <span className="muted small">{r.username}</span></td>
                <td className="num"><b>{n(r.score)}</b></td>
                <td className="num">{n(r.pts_growth)}</td>
                <td className="num">{n(r.pts_survival)}</td>
                <td className="num">{n(r.pts_saving)}</td>
                <td className="num">{n(r.yield_g, 0)}</td>
                <td className="num">{n(r.used?.tipburn_pct, 0)}</td>
                <td><span className={"grade g" + r.grade}>{r.grade}</span></td>
                <td className="num">{r.day}</td>
                <td className="num">{n(r.water_per_kg)}</td>
                <td className="num">{n(r.energy_per_kg)}</td>
                <td className="num">{n(r.energy_baht, 0)}</td>
                <td className="num">{n(r.fert_per_kg, 0)}</td>
                <td className="num">{r.rounds}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
