import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { useJsonTopic, useSubscription } from "../mqttHub.js";
import FarmCanvas from "../FarmCanvas.jsx";

const ORDER = { growing: 0, harvested: 1, dead: 2, stopped: 3, idle: 4 };

export default function Village({ me }) {
  const [farms, setFarms] = useState({});
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("id");
  const clock = useJsonTopic("hydro/_class/clock");
  useEffect(() => {
    api("/farms").then((d) => setFarms(Object.fromEntries(d.farms.filter((f) => f.role !== "teacher").map((f) => [f.username, f])))).catch(() => {});
  }, []);
  // live updates for every farm; the viewer role allows hydro/+/status
  useSubscription("hydro/+/status", (t, s) => {
    const u = t.split("/")[1];
    try {
      const st = JSON.parse(s);
      setFarms((old) => (old[u] ? { ...old, [u]: { ...old[u], ...st } } : old));
    } catch { /* ignore */ }
  });
  const list = useMemo(() => {
    let l = Object.values(farms);
    if (q) l = l.filter((f) => f.username.includes(q) || (f.name || "").includes(q));
    if (sort === "w") l.sort((a, b) => b.avg_w - a.avg_w);
    else if (sort === "status") l.sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || a.username.localeCompare(b.username));
    else l.sort((a, b) => a.username.localeCompare(b.username));
    return l;
  }, [farms, q, sort]);
  const counts = Object.values(farms).reduce((c, f) => ({ ...c, [f.status]: (c[f.status] || 0) + 1 }), {});
  const hour = clock ? clock.sim_h % 24 : 12;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>หมู่บ้านไฮโดรโพนิกส์</h1>
          <p className="muted">ทั้งหมด {list.length} แปลง · กำลังปลูก {counts.growing || 0} · เก็บเกี่ยวแล้ว {counts.harvested || 0} · ตาย {counts.dead || 0} · ว่าง {counts.idle || 0}</p>
        </div>
        <div className="filters">
          <input placeholder="ค้นหารหัสหรือชื่อ" value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นหา" />
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="เรียงลำดับ">
            <option value="id">เรียงตามรหัส</option><option value="w">น้ำหนักมากสุด</option><option value="status">ตามสถานะ</option>
          </select>
        </div>
      </div>
      <div className="village">
        {list.map((f) => (
          <a key={f.username} className={"plot " + f.status + (f.username === me.username ? " mine" : "")} href={`#/farm/${f.username}`}>
            <FarmCanvas st={f} hour={hour} compact height={96} />
            <div className="plot-info">
              <b>{f.name || f.username}</b>
              <span className="muted small">{f.username}{f.username === me.username ? " · ของฉัน" : ""}</span>
              <span className="plot-stage">{f.stage}{f.status === "growing" ? ` · ว.${Math.floor(f.day)}` : ""}</span>
              <span className="small">{f.status === "idle" ? "–" : `${f.alive}/12 ต้น · ${Math.round(f.avg_w)} g · ${Math.round(f.health)}%`}</span>
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}
