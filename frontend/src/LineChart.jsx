import { useMemo, useRef, useState } from "react";

// Single-series line chart (one measure per chart, no dual axes) with an optional target band
// and a crosshair tooltip.  x = simulated hour.
export default function LineChart({ rows, field, label, unit = "", band, digits = 1, height = 150 }) {
  const [hover, setHover] = useState(null);
  const box = useRef(null);
  const W = 440, H = height, P = { l: 40, r: 10, t: 10, b: 22 };
  const pts = useMemo(() => rows.filter((r) => typeof r[field] === "number").map((r) => [r.hour, r[field]]), [rows, field]);
  if (pts.length < 2) return <div className="chart empty"><div className="chart-title">{label}</div><p>รอข้อมูลรายชั่วโมงจาก MQTT…</p></div>;

  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (band) { y0 = Math.min(y0, band[0]); y1 = Math.max(y1, Math.min(band[1], y1 + (y1 - y0) * 0.5 + 0.01)); }
  if (y1 - y0 < 1e-6) { y0 -= 1; y1 += 1; }
  const pad = (y1 - y0) * 0.08; y0 -= pad; y1 += pad;
  const x0 = xs[0], x1 = xs[xs.length - 1] || x0 + 1;
  const sx = (x) => P.l + ((x - x0) / (x1 - x0 || 1)) * (W - P.l - P.r);
  const sy = (y) => P.t + (1 - (y - y0) / (y1 - y0)) * (H - P.t - P.b);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join("");
  const ticks = [y0 + pad, (y0 + y1) / 2, y1 - pad];
  const days = [];
  for (let h = Math.ceil(x0 / 24) * 24; h <= x1; h += 24 * Math.max(1, Math.ceil((x1 - x0) / 24 / 6))) days.push(h);

  const onMove = (e) => {
    const r = box.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const hx = x0 + ((x - P.l) / (W - P.l - P.r)) * (x1 - x0);
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i][0] - hx) < Math.abs(pts[best][0] - hx)) best = i;
    setHover(best);
  };
  const hp = hover !== null ? pts[hover] : null;
  return (
    <div className="chart">
      <div className="chart-title">{label} {unit && <span className="muted">({unit})</span>}</div>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {band && <rect x={P.l} width={W - P.l - P.r} y={sy(Math.min(band[1], y1))} height={Math.max(0, sy(Math.max(band[0], y0)) - sy(Math.min(band[1], y1)))} className="band" />}
        {ticks.map((t, i) => (
          <g key={i}><line x1={P.l} x2={W - P.r} y1={sy(t)} y2={sy(t)} className="grid" />
            <text x={P.l - 6} y={sy(t) + 4} textAnchor="end" className="tick">{t.toFixed(digits)}</text></g>
        ))}
        {days.map((h) => <text key={h} x={sx(h)} y={H - 6} textAnchor="middle" className="tick">ว.{Math.floor(h / 24) + 1}</text>)}
        <path d={d} className="line" />
        {hp && (
          <g>
            <line x1={sx(hp[0])} x2={sx(hp[0])} y1={P.t} y2={H - P.b} className="cross" />
            <circle cx={sx(hp[0])} cy={sy(hp[1])} r="4" className="dot" />
          </g>
        )}
      </svg>
      {hp && (
        <div className="tip" style={{ left: `${(sx(hp[0]) / W) * 100}%` }}>
          <b>{hp[1].toFixed(digits)} {unit}</b><br />วันที่ {Math.floor(hp[0] / 24) + 1} {String(hp[0] % 24).padStart(2, "0")}:00
        </div>
      )}
    </div>
  );
}
