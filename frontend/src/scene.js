// Canvas drawing of the hydroponic farm: NFT channel with 12 green-oak lettuces, nutrient tank,
// pump, dosing bottles, chiller and LED bar.  Lettuce shape adapted from the course's viz scene.
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%,${a})`;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function leafEdge(s, wid, frill, seed) {
  const base = Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(s, 1.4))), 0.55);
  return 0.5 * wid * base * (1 + frill * 0.13 * Math.sin(s * 34 + seed) * Math.min(1, s * 3));
}
function leafPath(ctx, len, wid, frill, seed) {
  const n = 20;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) { const s = i / n, x = leafEdge(s, wid, frill, seed); i ? ctx.lineTo(x, -len * s) : ctx.moveTo(x, 0); }
  for (let i = n; i >= 0; i--) { const s = i / n; ctx.lineTo(-leafEdge(s, wid, frill, seed + 3.1), -len * s); }
  ctx.closePath();
}

/* Green-oak lettuce rosette. size: leaf length (px); health 0..1; wilt 0..1; dead: brown and flat */
export function drawLettuce(ctx, cx, baseY, size, { health = 1, wilt = 0, seed = 1, dead = false, t = 0 } = {}) {
  if (size < 1.5) return;
  const N = size < 10 ? 5 : size < 22 ? 7 : 10;
  if (dead) { wilt = 1; health = 0; }
  const leaves = [];
  for (let i = 0; i < N; i++) {
    const a = N > 1 ? i / (N - 1) : 1;
    let th = lerp(1.15, 0.28, a) + wilt * 0.55 * (1 - a * 0.5) + Math.sin(t * 1.3 + i * 1.7 + seed * 2.3) * (dead ? 0 : 0.03);
    th = Math.min(th, 1.55);
    const ph = i * 2.39996 + seed * 1.13;
    const px = Math.sin(th) * Math.cos(ph), py = -Math.cos(th), z = Math.sin(th) * Math.sin(ph);
    const len = size * lerp(1, 0.62, a) * Math.hypot(px, py) * (1 - wilt * 0.12);
    const wid = size * lerp(1, 0.6, a) * 0.66 * (0.75 + 0.25 * Math.abs(Math.cos(ph)));
    const shade = (z + 1) / 2, yel = 1 - health;
    let h = lerp(106, 58, yel), sat = lerp(52, 66, yel), l = lerp(36, 58, yel) - (1 - shade) * 9;
    if (dead) { h = 32; sat = 38; l = 34 - (1 - shade) * 6; }
    leaves.push({ z, bx: cx + px * 3, by: baseY - 1, ang: Math.atan2(px, -py), len, wid, h, sat, l, seed: i * 1.37 + seed * 5.3 });
  }
  leaves.sort((p, q) => p.z - q.z);
  for (const L of leaves) {
    ctx.save();
    ctx.translate(L.bx, L.by);
    ctx.rotate(L.ang);
    const g = ctx.createLinearGradient(0, 0, 0, -L.len);
    g.addColorStop(0, hsl(L.h + 8, L.sat * 0.6, Math.min(88, L.l + 28)));
    g.addColorStop(0.35, hsl(L.h, L.sat, L.l + 4));
    g.addColorStop(1, hsl(L.h, L.sat, L.l));
    leafPath(ctx, L.len, L.wid, dead ? 0.4 : 1, L.seed);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = hsl(L.h, L.sat, L.l - 10, 0.55);
    ctx.lineWidth = 0.7;
    ctx.stroke();
    if (L.len > 8) {
      ctx.strokeStyle = hsl(dead ? 32 : 104, 45, 32 + (1 - health) * 18, 0.6);
      ctx.lineWidth = Math.max(0.5, L.len * 0.02);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L.len * 0.85); ctx.stroke();
    }
    ctx.restore();
  }
}

// leaf length in px for a plant of w grams; maxLen is the size of a 180 g head
export const plantSize = (w, maxLen) => maxLen * Math.cbrt(clamp(Math.abs(w), 0, 220) / 180);

function sky(ctx, W, H, hour, compact) {
  const day = clamp(Math.sin(((hour - 6) / 12) * Math.PI), -1, 1);          // >0 between 06:00 and 18:00
  const k = Math.max(compact ? 0.35 : 0.12, clamp((day + 0.15) / 1.15, 0, 1));
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `rgb(${lerp(24, 196, k) | 0},${lerp(32, 222, k) | 0},${lerp(58, 236, k) | 0})`);
  g.addColorStop(1, `rgb(${lerp(44, 244, k) | 0},${lerp(52, 238, k) | 0},${lerp(70, 222, k) | 0})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // sun or moon on an arc
  const isDay = hour >= 6 && hour < 18;
  const p = isDay ? (hour - 6) / 12 : ((hour + 6) % 24) / 12;
  const x = lerp(W * 0.08, W * 0.92, p), y = H * 0.36 - Math.sin(p * Math.PI) * H * 0.26;
  ctx.fillStyle = isDay ? "rgba(255,206,92,0.95)" : "rgba(236,236,220,0.9)";
  ctx.beginPath(); ctx.arc(x, y, (isDay ? 13 : 9) * (compact ? 0.5 : 1), 0, 7); ctx.fill();
  if (isDay && !compact) { ctx.fillStyle = "rgba(255,214,110,0.18)"; ctx.beginPath(); ctx.arc(x, y, 26, 0, 7); ctx.fill(); }
  // greenhouse frame
  ctx.strokeStyle = k > 0.5 ? "rgba(90,110,100,0.25)" : "rgba(200,210,220,0.12)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo((W * i) / 6, 0); ctx.lineTo((W * i) / 6, H * 0.6); ctx.stroke(); }
  return k;
}

// A pipe along a polyline; when on, light dashes travel in the direction of the points.
function pipe(ctx, pts, on, t, speed) {
  const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.strokeStyle = on ? "#3f86c2" : "#9aa2a8"; ctx.lineWidth = 5;
  path(); ctx.stroke();
  if (on) {
    ctx.strokeStyle = "rgba(225,242,255,0.95)"; ctx.lineWidth = 2;
    ctx.setLineDash([5, 7]); ctx.lineDashOffset = -t * speed;
    path(); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.lineCap = "butt";
}

/* Draw one farm.  st = status JSON (hydro/<u>/status), se = sensors JSON, act = actuator states. */
export function drawFarm(ctx, W, H, { st, se, act = {}, hour = 12, t = 0, compact = false }) {
  ctx.clearRect(0, 0, W, H);
  const k = sky(ctx, W, H, hour, compact);
  const floorY = H * (compact ? 0.86 : 0.8);
  ctx.fillStyle = "#d9cdb4";
  ctx.fillRect(0, floorY, W, H - floorY);
  ctx.fillStyle = "rgba(0,0,0,0.06)";
  ctx.fillRect(0, floorY, W, 3);

  const growing = st?.status === "growing";
  const ws = st?.w || [];
  const n = 12;
  const left = compact ? W * 0.05 : W * 0.24, right = W * 0.97;
  const chY = compact ? H * 0.68 : H * 0.5;
  const chH = compact ? 7 : 12;
  const pitch = (right - left) / n;

  // LED bar
  if (!compact) {
    ctx.fillStyle = "#59606b";
    rr(ctx, left, 10, right - left, 7, 3); ctx.fill();
    if (act.light) {
      const g = ctx.createLinearGradient(0, 17, 0, chY);
      g.addColorStop(0, "rgba(236,110,220,0.22)"); g.addColorStop(1, "rgba(236,110,220,0)");
      ctx.fillStyle = g;
      ctx.fillRect(left, 17, right - left, chY - 17);
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = i % 3 ? "rgba(255,90,140,0.95)" : "rgba(120,140,255,0.95)";
        ctx.fillRect(left + 6 + (i * (right - left - 12)) / 23 - 1.5, 15, 3, 2);
      }
    }
  }

  // channel stand
  ctx.strokeStyle = "#8b8f94"; ctx.lineWidth = compact ? 1.5 : 3;
  for (const x of [left + 10, right - 10]) { ctx.beginPath(); ctx.moveTo(x, chY + chH); ctx.lineTo(x, floorY); ctx.stroke(); }

  // plants (behind the channel lip)
  const maxLen = Math.min(pitch * (compact ? 1.35 : 1.0), H * (compact ? 0.55 : 0.4));
  for (let i = 0; i < n; i++) {
    const w = ws[i];
    if (w === undefined || !st || st.status === "idle") continue;
    const dead = w < 0 || st.status === "dead";
    const cx = left + pitch * (i + 0.5);
    drawLettuce(ctx, cx, chY + 2, plantSize(w, maxLen), {
      health: clamp((st.health ?? 100) / 100, 0, 1), wilt: dead ? 1 : clamp(st.wilt ?? 0, 0, 1),
      seed: (st.seed ?? 1) * 0.37 + i * 1.9, dead, t: compact ? 0 : t,
    });
  }
  // channel
  const cg = ctx.createLinearGradient(0, chY, 0, chY + chH);
  cg.addColorStop(0, "#fbfbf8"); cg.addColorStop(1, "#c9ccc8");
  ctx.fillStyle = cg;
  rr(ctx, left, chY, right - left, chH, 3); ctx.fill();
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = "#2c2f33";
    ctx.beginPath(); ctx.ellipse(left + pitch * (i + 0.5), chY + 1.5, Math.min(pitch * 0.2, 7), 1.6, 0, 0, 7); ctx.fill();
  }
  // water film moving in the channel
  const flowing = !!act.pump && (se?.flow ?? 1) > 0;
  if (flowing) {
    ctx.strokeStyle = "rgba(70,150,210,0.75)"; ctx.lineWidth = compact ? 1 : 2;
    ctx.setLineDash([6, 8]); ctx.lineDashOffset = -t * 30;
    ctx.beginPath(); ctx.moveTo(left + 4, chY + chH - 2); ctx.lineTo(right - 4, chY + chH - 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (compact) return;

  // tank
  const tx = W * 0.03, tw = W * 0.17, ty = H * 0.56, th = floorY - ty - 4;
  const level = clamp(se?.water_level ?? 0, 0, 100) / 100;
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  rr(ctx, tx, ty, tw, th, 6); ctx.fill();
  const ec = clamp(se?.ec ?? 1, 0, 3);
  ctx.fillStyle = `hsla(${lerp(200, 150, clamp(ec / 2, 0, 1))},55%,${lerp(62, 48, clamp(ec / 2, 0, 1))}%,0.85)`;
  const wy = ty + th * (1 - level);
  ctx.save(); rr(ctx, tx, ty, tw, th, 6); ctx.clip();
  ctx.beginPath(); ctx.moveTo(tx, wy);
  for (let x = 0; x <= tw; x += 4) ctx.lineTo(tx + x, wy + Math.sin(x * 0.15 + t * 2) * 1.5);
  ctx.lineTo(tx + tw, ty + th); ctx.lineTo(tx, ty + th); ctx.closePath(); ctx.fill();
  if (act.chiller) {
    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) { const yy = ty + th - 8 - i * 6; ctx.beginPath(); ctx.moveTo(tx + 8, yy); ctx.lineTo(tx + tw - 8, yy); ctx.stroke(); }
  }
  ctx.restore();
  ctx.strokeStyle = "#7b858c"; ctx.lineWidth = 2;
  rr(ctx, tx, ty, tw, th, 6); ctx.stroke();
  // level marks: 40 % warning line
  ctx.strokeStyle = "rgba(200,60,40,0.6)"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.6); ctx.lineTo(tx + tw, ty + th * 0.6); ctx.stroke(); ctx.setLineDash([]);

  // NFT loop: pump -> riser -> channel inlet (left) ... channel outlet (right) -> return line -> tank
  const px = tx + tw * 0.75, py = ty + th - 10;
  const outX = right - 6, retY = ty + 10, spoutX = tx + tw - 8;
  pipe(ctx, [[px, py], [px, chY + 4], [left + 2, chY + 4]], flowing, t, 46);
  pipe(ctx, [[outX, chY + chH - 1], [outX, retY], [spoutX, retY]], flowing, t, 46);
  // channel outlet cap
  ctx.fillStyle = "#c9ccc8";
  rr(ctx, outX - 5, chY + chH - 3, 10, 6, 2); ctx.fill();
  if (flowing) {
    // stream falling from the return spout onto the water surface, with ripples
    const yTop = retY + 3, ySurf = Math.max(yTop + 2, wy);
    ctx.save(); rr(ctx, tx, ty, tw, th, 6); ctx.clip();
    if (ySurf - yTop > 3) {
      ctx.strokeStyle = "rgba(90,165,225,0.55)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(spoutX, yTop); ctx.lineTo(spoutX, ySurf); ctx.stroke();
      ctx.strokeStyle = "rgba(235,246,255,0.95)"; ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]); ctx.lineDashOffset = -t * 60;
      ctx.beginPath(); ctx.moveTo(spoutX, yTop); ctx.lineTo(spoutX, ySurf); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1;
    for (let k = 0; k < 2; k++) {
      const ph = (t * 1.4 + k * 0.5) % 1;
      ctx.globalAlpha = 1 - ph;
      ctx.beginPath(); ctx.ellipse(spoutX, ySurf + 1, 2 + ph * 9, 1 + ph * 2.2, 0, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // pump body
  ctx.fillStyle = act.pump ? "#2f7fbf" : "#7d8790";
  ctx.beginPath(); ctx.arc(tx + tw * 0.75, ty + th - 10, 7, 0, 7); ctx.fill();
  if (act.pump) {
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
    const a = t * 8;
    ctx.beginPath(); ctx.moveTo(tx + tw * 0.75 + Math.cos(a) * 5, ty + th - 10 + Math.sin(a) * 5);
    ctx.lineTo(tx + tw * 0.75 - Math.cos(a) * 5, ty + th - 10 - Math.sin(a) * 5); ctx.stroke();
  }
  // dosing bottles above the tank
  const bottles = [["dose_a", "A", "#5d8f3a"], ["dose_b", "B", "#3f6fa3"], ["ph_down", "−", "#b8573c"], ["ph_up", "+", "#8a5aa8"], ["refill", "H₂O", "#4aa0d8"]];
  const bw = tw / bottles.length;
  bottles.forEach(([key, lab, col], i) => {
    const bx = tx + i * bw + bw * 0.18, by = ty - 34, bW = bw * 0.64;
    ctx.fillStyle = act[key] ? col : "rgba(120,125,130,0.45)";
    rr(ctx, bx, by, bW, 22, 3); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "600 9px 'IBM Plex Sans Thai', sans-serif"; ctx.textAlign = "center";
    ctx.fillText(lab, bx + bW / 2, by + 14);
    if (act[key]) {
      ctx.fillStyle = col;
      for (let d = 0; d < 2; d++) { const yy = by + 24 + ((t * 30 + d * 6) % 10); ctx.beginPath(); ctx.arc(bx + bW / 2, yy, 1.6, 0, 7); ctx.fill(); }
    }
  });
  ctx.textAlign = "left";
  ctx.fillStyle = k > 0.5 ? "#33413a" : "#e6e9e4";
  ctx.font = "600 11px 'IBM Plex Mono', monospace";
  ctx.fillText(`${Math.round(level * 100)}%`, tx + 4, ty + th - 4 - (level > 0.12 ? 0 : 0));
}
