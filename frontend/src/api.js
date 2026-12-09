// Thin fetch wrapper. Every non-GET call carries X-Requested-With, which the backend requires (CSRF guard).
export async function api(path, { method = "GET", body } = {}) {
  const r = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Requested-With": "hydrofarm" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await r.json(); } catch { /* empty body */ }
  if (!r.ok) {
    const e = new Error(data.error || `HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

export const LABEL = {
  ph: "pH", ec: "EC", water_temp: "อุณหภูมิน้ำ", water_level: "ระดับน้ำ", do: "ออกซิเจนละลาย",
  flow: "อัตราไหล", air_temp: "อุณหภูมิอากาศ", humidity: "ความชื้นอากาศ", light: "ความสว่าง", ppfd: "PPFD",
  pump: "ปั๊มน้ำวน", refill: "ปั๊มเติมน้ำ", dose_a: "ปุ๋ย A", dose_b: "ปุ๋ย B", ph_down: "pH Down",
  ph_up: "pH Up", chiller: "เครื่องทำน้ำเย็น", light_act: "ไฟ LED",
};
export const UNIT = {
  ph: "", ec: "mS/cm", water_temp: "°C", water_level: "%", do: "mg/L", flow: "L/min",
  air_temp: "°C", humidity: "%RH", light: "lux", ppfd: "µmol/m²/s",
};
export const actLabel = (a) => (a === "light" ? LABEL.light_act : LABEL[a] || a);
export const fmtClock = (c) => (c ? `วันที่ ${c.day} · ${c.time}` : "–");
export function speedText(s) {
  if (!s) return "";
  if (s === 1) return "เวลาจริง";
  const realMinPerDay = 1440 / s;
  if (realMinPerDay >= 1) return `1 วัน = ${+(realMinPerDay / 60 >= 1 ? (realMinPerDay / 60).toFixed(2) : realMinPerDay.toFixed(1))} ${realMinPerDay >= 60 ? "ชม." : "นาที"}`;
  return `1 วัน = ${(86400 / s).toFixed(1)} วินาที`;
}
