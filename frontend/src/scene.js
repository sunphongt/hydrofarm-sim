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
export function drawFarm(ctx, W, H, opts) {
  ctx.clearRect(0, 0, W, H);
  if (opts.compact) drawCompact(ctx, W, H, opts);
  else drawFull(ctx, W, H, opts);
}

function floor(ctx, W, H, floorY) {
  ctx.fillStyle = "#d9cdb4";
  ctx.fillRect(0, floorY, W, H - floorY);
  ctx.fillStyle = "rgba(0,0,0,0.06)";
  ctx.fillRect(0, floorY, W, 3);
}

function plantOpts(st, i, t) {
  const w = st.w[i];
  const dead = w < 0 || st.status === "dead";
  return {
    w, opts: {
      health: clamp((st.health ?? 100) / 100, 0, 1), wilt: dead ? 1 : clamp(st.wilt ?? 0, 0, 1),
      seed: (st.seed ?? 1) * 0.37 + i * 1.9, dead, t,
    },
  };
}

function rail(ctx, x0, x1, y, h, holes, pitch) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#fbfbf8"); g.addColorStop(1, "#c9ccc8");
  ctx.fillStyle = g;
  rr(ctx, x0, y, x1 - x0, h, 3); ctx.fill();
  ctx.fillStyle = "#2c2f33";
  for (let i = 0; i < holes; i++) {
    ctx.beginPath(); ctx.ellipse(x0 + pitch * (i + 0.5), y + 1.5, Math.min(pitch * 0.2, 9), 1.8, 0, 0, 7); ctx.fill();
  }
}

function film(ctx, x0, x1, y, t, dir, width) {
  ctx.strokeStyle = "rgba(70,150,210,0.75)"; ctx.lineWidth = width;
  ctx.setLineDash([6, 8]); ctx.lineDashOffset = -t * 30;
  ctx.beginPath();
  if (dir > 0) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); } else { ctx.moveTo(x1, y); ctx.lineTo(x0, y); }
  ctx.stroke();
  ctx.setLineDash([]);
}

// Village thumbnail: one rail of 12, no tank.
function drawCompact(ctx, W, H, { st, se, act = {}, hour = 12 }) {
  sky(ctx, W, H, hour, true);
  const floorY = H * 0.86;
  floor(ctx, W, H, floorY);
  const left = W * 0.05, right = W * 0.97, chY = H * 0.68, chH = 7, pitch = (right - left) / 12;
  ctx.strokeStyle = "#8b8f94"; ctx.lineWidth = 1.5;
  for (const x of [left + 10, right - 10]) { ctx.beginPath(); ctx.moveTo(x, chY + chH); ctx.lineTo(x, floorY); ctx.stroke(); }
  const maxLen = Math.min(pitch * 1.35, H * 0.55);
  if (st && st.status !== "idle" && st.w) {
    for (let i = 0; i < 12 && i < st.w.length; i++) {
      const { w, opts } = plantOpts(st, i, 0);
      drawLettuce(ctx, left + pitch * (i + 0.5), chY + 2, plantSize(w, maxLen), opts);
    }
  }
  rail(ctx, left, right, chY, chH, 12, pitch);
  if (act.pump && (se?.flow ?? 1) > 0) film(ctx, left + 4, right - 4, chY + chH - 2, 0, 1, 1);
}

// Farm page: two NFT rails of 6 on a rack, tank under the rack, dosing shelf over the tank.
function drawFull(ctx, W, H, { st, se, act = {}, hour = 12, t = 0 }) {
  const k = sky(ctx, W, H, hour, false);
  const floorY = H * 0.9;
  floor(ctx, W, H, floorY);

  const tx = W * 0.03, tw = W * 0.25, ty = H * 0.74, th = floorY - ty - 4;
  const left = W * 0.32, right = W * 0.94, chH = 12, pitch = (right - left) / 6;
  const y1 = H * 0.4, y2 = H * 0.69;
  const flowing = !!act.pump && (se?.flow ?? 1) > 0;

  // LED bar over both rails
  ctx.fillStyle = "#59606b";
  rr(ctx, left, 10, right - left, 7, 3); ctx.fill();
  if (act.light) {
    const g = ctx.createLinearGradient(0, 17, 0, y2);
    g.addColorStop(0, "rgba(236,110,220,0.22)"); g.addColorStop(1, "rgba(236,110,220,0)");
    ctx.fillStyle = g;
    ctx.fillRect(left, 17, right - left, y2 - 17);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i % 3 ? "rgba(255,90,140,0.95)" : "rgba(120,140,255,0.95)";
      ctx.fillRect(left + 6 + (i * (right - left - 12)) / 23 - 1.5, 15, 3, 2);
    }
  }

  // rack
  ctx.strokeStyle = "#8b8f94"; ctx.lineWidth = 3;
  for (const x of [left + 12, right - 12]) { ctx.beginPath(); ctx.moveTo(x, y1 + chH); ctx.lineTo(x, floorY); ctx.stroke(); }

  // plants: 0-5 on the upper rail, 6-11 on the lower rail
  const maxLen = Math.min(pitch * 0.95, (y2 - y1) * 0.6);
  const live = st && st.status !== "idle" && st.w;
  for (const [row, y] of [[0, y1], [1, y2]]) {
    if (live) {
      for (let j = 0; j < 6; j++) {
        const i = row * 6 + j;
        if (i >= st.w.length) continue;
        const { w, opts } = plantOpts(st, i, t);
        drawLettuce(ctx, left + pitch * (j + 0.5), y + 2, plantSize(w, maxLen), opts);
      }
    }
    rail(ctx, left, right, y, chH, 6, pitch);
  }

  // tank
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
    for (let i = 0; i < 3; i++) { const yy = ty + th - 8 - i * 6; ctx.beginPath(); ctx.moveTo(tx + 26, yy); ctx.lineTo(tx + tw - 8, yy); ctx.stroke(); }
  }
  ctx.restore();
  ctx.strokeStyle = "#7b858c"; ctx.lineWidth = 2;
  rr(ctx, tx, ty, tw, th, 6); ctx.stroke();
  ctx.strokeStyle = "rgba(200,60,40,0.6)"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;     // 40 % line
  ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.6); ctx.lineTo(tx + tw, ty + th * 0.6); ctx.stroke(); ctx.setLineDash([]);

  // NFT loop: pump -> riser -> upper rail (left to right) -> drop -> lower rail (right to left) -> return -> tank
  const px = tx + 14, py = ty + th - 10;
  const dropX = right - 6, outX = left + 6, retY = ty + 10, spoutX = tx + tw - 10;
  pipe(ctx, [[px, py], [px, y1 + 4], [left + 2, y1 + 4]], flowing, t, 46);
  pipe(ctx, [[dropX, y1 + chH - 1], [dropX, y2 + 4]], flowing, t, 46);
  pipe(ctx, [[outX, y2 + chH - 1], [outX, retY], [spoutX, retY]], flowing, t, 46);
  if (flowing) {
    film(ctx, left + 4, right - 4, y1 + chH - 2, t, 1, 2);
    film(ctx, left + 4, right - 4, y2 + chH - 2, t, -1, 2);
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
    for (let q = 0; q < 2; q++) {
      const ph = (t * 1.4 + q * 0.5) % 1;
      ctx.globalAlpha = 1 - ph;
      ctx.beginPath(); ctx.ellipse(spoutX, ySurf + 1, 2 + ph * 9, 1 + ph * 2.2, 0, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // pump
  ctx.fillStyle = act.pump ? "#2f7fbf" : "#7d8790";
  ctx.beginPath(); ctx.arc(px, py, 8, 0, 7); ctx.fill();
  if (act.pump) {
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
    const a = t * 8;
    ctx.beginPath(); ctx.moveTo(px + Math.cos(a) * 5.5, py + Math.sin(a) * 5.5); ctx.lineTo(px - Math.cos(a) * 5.5, py - Math.sin(a) * 5.5); ctx.stroke();
  }

  // dosing shelf over the tank, right of the riser: A, B, pH-, pH+, tap water
  const bottles = [["dose_a", "A", "#5d8f3a"], ["dose_b", "B", "#3f6fa3"], ["ph_down", "pH−", "#b8573c"], ["ph_up", "pH+", "#8a5aa8"], ["refill", "H₂O", "#4aa0d8"]];
  const sx0 = px + 12, sx1 = tx + tw, bw = (sx1 - sx0) / bottles.length;
  const bh = clamp(H * 0.09, 28, 80), by = ty - bh - 26, fs = clamp(bw * 0.34, 9, 22);
  ctx.fillStyle = "#8b8f94";
  ctx.fillRect(sx0 - 2, by + bh + 1, sx1 - sx0 + 2, 3);
  bottles.forEach(([key, lab, col], i) => {
    const bW = bw * 0.84, bx = sx0 + i * bw + (bw - bW) / 2;
    ctx.fillStyle = act[key] ? col : "rgba(120,125,130,0.5)";
    rr(ctx, bx + bW * 0.3, by - 6, bW * 0.4, 8, 2); ctx.fill();
    rr(ctx, bx, by, bW, bh, 6); ctx.fill();
    if (bW >= 22) {                                   // labels only where they fit (not on phones)
      ctx.fillStyle = "#fff"; ctx.font = `700 ${fs.toFixed(1)}px 'IBM Plex Sans Thai', sans-serif`; ctx.textAlign = "center";
      ctx.fillText(lab, bx + bW / 2, by + bh / 2 + fs / 3);
    }
    if (act[key]) {
      ctx.fillStyle = col;
      const fall = Math.max(10, wy - (by + bh + 6));
      for (let d = 0; d < 3; d++) {
        const yy = by + bh + 6 + ((t * 60 + (d * fall) / 3) % fall);
        ctx.beginPath(); ctx.arc(bx + bW / 2, yy, 2.4, 0, 7); ctx.fill();
      }
    }
  });
  ctx.textAlign = "right";
  ctx.fillStyle = "#1f2b26";
  ctx.font = `600 ${Math.round(clamp(H * 0.024, 12, 22))}px 'IBM Plex Mono', monospace`;
  ctx.fillText(`${Math.round(level * 100)}%`, tx + tw - 6, ty + th - 6);
  ctx.textAlign = "left";
}
