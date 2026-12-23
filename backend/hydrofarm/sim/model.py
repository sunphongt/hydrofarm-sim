"""Hydroponic lettuce farm model (one NFT rail, 12 plants, one 40 L tank).

Time units
- Slow processes (plant growth, water and nutrient uptake, pH drift, heat, oxygen,
  root drying) run on *simulated* hours ``dt_h``.
- Fast actions that a student triggers for a few seconds (dosing pumps, refill valve)
  run on *real* seconds ``dt_real`` so that a 3-second dose is a 3-second dose
  whatever the class speed is.

The model is deliberately simple and explainable in class; every constant lives at the
top of this file.  Default targets follow the ESAGRI course (pH 5.5-6.5,
EC 0.8-1.2 mS/cm, dosing pumps 100 mL/min, 40 L tank, A+B at 5 mL/L each -> 1.2 mS/cm).
"""
from __future__ import annotations

import math
import random
import zlib
from dataclasses import dataclass, field, asdict

# ---------------------------------------------------------------- constants
N_PLANTS = 12
TANK_L = 40.0
START_VOL_L = 36.0
START_EC = 1.0            # mS/cm
START_PH = 6.0
W0_G = 3.0                # transplant fresh weight per plant (g)
WMAX_G = 180.0            # asymptotic fresh weight (g)
R_MAX_PER_DAY = 0.165     # logistic growth rate under ideal conditions -> ~150 g at day 35
HARVEST_DAY = 30          # harvest allowed from this crop day
BOLT_DAY = 45             # after this the lettuce bolts and loses health

PUMP_FLOW_LPM = 6.0       # rail circulation flow when the pump runs
PUMP_MIN_LEVEL = 10.0     # % ; below this the pump runs dry (no flow)
DOSE_ML_PER_S = 100.0 / 60.0      # dosing pumps, per real second
REFILL_L_PER_S = 2.0 / 60.0       # refill valve, per real second
EC_PER_ML_PER_L = 0.12            # each mL/L of A (or B) adds 0.12 mS/cm (5+5 mL/L -> 1.2)
PH_K = 3.0                        # pH change per mL/L of pH-down / pH-up
FERT_ACID = 0.02                  # pH drop per mL/L of fertiliser concentrate
TAP_PH = 7.2
NUTRIENT_PER_G = 0.035            # EC*L of nutrients taken up per g of fresh-weight growth
TANK_EVAP_L_PER_DAY = 0.3
CHILLER_C_PER_H = 1.5
# Tipburn from too much light.  Full sun alone gives at most ~15 mol/m²/d, so it only comes from the LED.
# (Real tipburn also depends on calcium, air flow and humidity; this keeps only the light part.)
DLI_LIMIT = 20.0                  # mol/m²/d ; a calendar day above this is an "over-light" day
TIPBURN_AFTER_DAYS = 3            # damage starts at the end of the 3rd over-light day in a row
TIPBURN_PER_MOL = 0.1             # % of the fresh weight lost per day for each mol/m²/d above the limit
TIPBURN_MAX = 50.0                # %
LED_PPFD = 220.0                  # µmol/m²/s added by the grow light
SUN_PEAK_PPFD = 550.0             # under the translucent roof on a clear day

TARGET = {"ph": (5.5, 6.5), "ec": (0.8, 1.2), "water_temp": (20.0, 22.2), "do": (6.0, 99.0),
          "water_level": (40.0, 100.0)}
POWER_W = {"pump": 12, "refill": 6, "dose_a": 12, "dose_b": 12, "ph_down": 12, "ph_up": 12,
           "chiller": 100, "light": 60}
ACTUATORS = list(POWER_W)
SENSORS = ["ph", "ec", "water_temp", "water_level", "do", "flow", "air_temp", "humidity", "light", "ppfd"]
FAST_ACTUATORS = {"refill", "dose_a", "dose_b", "ph_down", "ph_up"}
MAX_ON_REAL_S = {"dose_a": 300, "dose_b": 300, "ph_down": 300, "ph_up": 300}   # pump motor cut-out


def clamp(v, a, b):
    return a if v < a else b if v > b else v


def relax(value, target, dt, tau):
    """Exact first-order step of value towards target with time constant tau."""
    return target + (value - target) * math.exp(-dt / tau) if tau > 0 else target


# ---------------------------------------------------------------- weather (shared by the class)
_WEATHER: dict[int, tuple[float, float, float]] = {}


def weather(day: int, seed: int = 2026) -> tuple[float, float, float]:
    """(mean air temperature °C, daily amplitude °C, cloud factor 0..1) of class day `day`."""
    if day not in _WEATHER:
        r = random.Random(seed * 1009 + day)
        cloudy = r.random() < 0.3
        _WEATHER[day] = (r.uniform(27.0, 31.0), r.uniform(3.5, 5.0),
                         r.uniform(0.35, 0.6) if cloudy else r.uniform(0.8, 1.0))
        if len(_WEATHER) > 400:
            _WEATHER.pop(next(iter(_WEATHER)))
    return _WEATHER[day]


def environment(sim_h: float) -> dict:
    """Air temperature, humidity and sunlight at class time sim_h (hours since the class epoch)."""
    day = int(sim_h // 24)
    hod = sim_h - day * 24
    m0, a0, c0 = weather(day)
    m1, a1, c1 = weather(day + 1)
    k = hod / 24.0
    mean, amp = m0 + (m1 - m0) * k, a0 + (a1 - a0) * k
    t_air = mean + amp * math.sin(2 * math.pi * (hod - 9) / 24)        # warmest at 15:00
    rh = clamp(78 - 2.4 * (t_air - mean), 40, 95)
    sun = SUN_PEAK_PPFD * c0 * max(0.0, math.sin(math.pi * (hod - 6) / 12)) if 6 < hod < 18 else 0.0
    return {"air_temp": t_air, "humidity": rh, "sun_ppfd": sun, "hour": hod, "day": day}


# ---------------------------------------------------------------- growth factors (0..1)
def f_ph(ph):
    if 5.5 <= ph <= 6.5:
        return 1.0
    d = 5.5 - ph if ph < 5.5 else ph - 6.5
    return clamp(1 - d * 0.7, 0.0, 1.0) if d <= 1 else clamp(0.3 - (d - 1) * 0.6, 0.0, 0.3)


def f_ec(ec):
    if 0.8 <= ec <= 1.2:
        return 1.0
    if ec < 0.8:
        return clamp(0.15 + 0.85 * (ec / 0.8) ** 1.5, 0.0, 1.0)
    if ec <= 1.8:
        return 1.0 - (ec - 1.2) * 0.25                 # 0.85 at 1.8
    return clamp(0.85 - (ec - 1.8) * 0.45, 0.0, 0.85)  # 0.31 at 3.0


def f_temp(t):
    """Root-zone temperature. Best 18-24 °C; Thai rooftop tanks at 28-30 °C still grow, only slower."""
    if 18 <= t <= 24:
        return 1.0
    if t < 18:
        return clamp(1 - (18 - t) * 0.07, 0.2, 1.0)
    if t <= 28:
        return 1 - (t - 24) * 0.0375                    # 0.85 at 28
    if t <= 32:
        return 0.85 - (t - 28) * 0.075                  # 0.55 at 32
    return clamp(0.55 - (t - 32) * 0.12, 0.0, 0.55)


def f_do(do):
    if do >= 6:
        return 1.0
    if do >= 4:
        return 0.8 + (do - 4) * 0.1
    if do >= 2:
        return 0.3 + (do - 2) * 0.25
    return clamp(do * 0.15, 0.0, 0.3)


def f_root(m):
    return clamp(m / 0.6, 0.0, 1.0)


def f_balance(a, b):
    tot = a + b
    if tot <= 1e-9:
        return 1.0
    return clamp(1 - 2.5 * abs(a / tot - 0.5), 0.4, 1.0)


def f_light(dli):
    return clamp(dli / 15.0, 0.0, 1.0) ** 0.6


def do_sat(t):
    """Oxygen saturation of fresh water (mg/L) at t °C."""
    t = clamp(t, 0.0, 40.0)
    return 14.62 - 0.3898 * t + 0.006969 * t * t - 0.00005897 * t ** 3


# ---------------------------------------------------------------- state
@dataclass
class Farm:
    owner: str
    status: str = "idle"            # idle | growing | dead | harvested | stopped
    crop_id: int | None = None
    start_h: float = 0.0            # class hour when this crop was planted
    end_h: float | None = None      # class hour when it died / was harvested / stopped
    vol: float = START_VOL_L
    a: float = START_EC * START_VOL_L / 2   # nutrient A in EC*L
    b: float = START_EC * START_VOL_L / 2
    ph: float = START_PH
    tw: float = 26.0
    do: float = 7.5
    m: float = 1.0                  # root moisture in the NFT channel 0..1
    dli: float = 12.0               # running daily light integral estimate (mol/m²/d)
    health: float = 100.0
    w: list = field(default_factory=lambda: [0.0] * N_PLANTS)
    vigor: list = field(default_factory=lambda: [1.0] * N_PLANTS)
    thr: list = field(default_factory=lambda: [20.0] * N_PLANTS)
    alive: list = field(default_factory=lambda: [False] * N_PLANTS)
    act: dict = field(default_factory=lambda: {k: False for k in ACTUATORS})
    act_until: dict = field(default_factory=dict)        # actuator -> real-time deadline (epoch s)
    act_since: dict = field(default_factory=dict)        # actuator -> real-time switched on
    used: dict = field(default_factory=lambda: {"water_L": 0.0, "overflow_L": 0.0, "a_mL": 0.0, "b_mL": 0.0,
                                                 "acid_mL": 0.0, "base_mL": 0.0, "energy_Wh": 0.0})
    flags: dict = field(default_factory=dict)            # one-shot alert latches
    light_day: int = -1             # class day that dli_today belongs to
    dli_today: float = 0.0          # light received since 00:00 (mol/m²)
    dli_last: float = 0.0           # total of the previous day
    over_days: int = 0              # over-light days in a row
    tipburn: float = 0.0            # % of the fresh weight that cannot be sold; never heals
    tipburn_on: bool = False        # False for crops planted before this rule existed
    seed: int = 1
    factors: dict = field(default_factory=dict)          # last growth factors (for the UI)

    # ---------- crop lifecycle
    def start(self, crop_id: int, sim_h: float, env: dict | None = None):
        r = random.Random(zlib.crc32(f"{self.owner}:{crop_id}".encode()))
        self.status, self.crop_id, self.start_h, self.end_h = "growing", crop_id, sim_h, None
        self.vol, self.ph, self.health, self.m = START_VOL_L, START_PH, 100.0, 1.0
        self.a = self.b = START_EC * START_VOL_L / 2
        self.tw = (env or environment(sim_h))["air_temp"] - 1.0
        self.do = do_sat(self.tw)
        self.w = [W0_G * r.uniform(0.85, 1.15) for _ in range(N_PLANTS)]
        self.vigor = [r.uniform(0.92, 1.08) for _ in range(N_PLANTS)]
        self.thr = [r.uniform(5, 40) for _ in range(N_PLANTS)]
        self.alive = [True] * N_PLANTS
        self.used = {k: 0.0 for k in self.used}
        self.flags = {}
        self.light_day, self.dli_today, self.dli_last = -1, 0.0, 0.0
        self.over_days, self.tipburn, self.tipburn_on = 0, 0.0, True
        self.seed = r.randint(1, 10_000)

    def day(self, sim_h: float) -> float:
        if self.status == "idle":
            return 0.0
        end = sim_h if self.status == "growing" or self.end_h is None else self.end_h
        return max(0.0, end - self.start_h) / 24.0

    def biomass_frac(self) -> float:
        n = sum(self.alive)
        return 0.0 if n == 0 else sum(w for w, al in zip(self.w, self.alive) if al) / (N_PLANTS * 150.0)

    @property
    def ec(self) -> float:
        return (self.a + self.b) / max(self.vol, 0.1)

    @property
    def level(self) -> float:
        return 100.0 * self.vol / TANK_L

    def circulating(self) -> bool:
        return self.act.get("pump", False) and self.level > PUMP_MIN_LEVEL

    # ---------- one step
    def step(self, env: dict, dt_h: float, dt_real: float, sim_h: float) -> list[tuple[str, str]]:
        """Advance the farm. Returns a list of (level, message) events produced in this step."""
        ev: list[tuple[str, str]] = []
        act = self.act
        growing = self.status == "growing"
        plants = growing and any(self.alive)

        # pump dry-running alert
        if act.get("pump") and self.level <= PUMP_MIN_LEVEL:
            if not self.flags.get("dry"):
                self.flags["dry"] = True
                ev.append(("bad", "ระดับน้ำต่ำกว่า 10 % ปั๊มดูดอากาศ ไม่มีน้ำไหลในราง"))
        elif self.flags.get("dry"):
            self.flags["dry"] = False

        # refill valve (tap water), with overflow
        if act.get("refill"):
            q = REFILL_L_PER_S * dt_real
            old = self.vol
            self.vol += q
            self.used["water_L"] += q
            self.ph = (self.ph * old + TAP_PH * q) / self.vol
            self.tw = (self.tw * old + (env["air_temp"] - 2) * q) / self.vol
            if self.vol > TANK_L:
                over = self.vol - TANK_L
                k = TANK_L / self.vol
                self.a *= k
                self.b *= k
                self.vol = TANK_L
                self.used["overflow_L"] += over
                if not self.flags.get("overflow"):
                    self.flags["overflow"] = True
                    ev.append(("warn", "ถังเต็มแล้ว น้ำล้นทิ้งพร้อมปุ๋ย"))
        if self.level < 99.5:
            self.flags["overflow"] = False

        # dosing pumps
        v = max(self.vol, 1.0)
        for name, key in (("dose_a", "a_mL"), ("dose_b", "b_mL")):
            if act.get(name):
                ml = DOSE_ML_PER_S * dt_real
                self.used[key] += ml
                if name == "dose_a":
                    self.a += ml * EC_PER_ML_PER_L
                else:
                    self.b += ml * EC_PER_ML_PER_L
                self.ph -= FERT_ACID * ml / v
        if act.get("ph_down"):
            ml = DOSE_ML_PER_S * dt_real
            self.used["acid_mL"] += ml
            self.ph -= PH_K * ml / v
        if act.get("ph_up"):
            ml = DOSE_ML_PER_S * dt_real
            self.used["base_mL"] += ml
            self.ph += PH_K * ml / v
        self.ph = clamp(self.ph, 3.0, 9.5)

        # water temperature
        self.tw = relax(self.tw, env["air_temp"], dt_h, 6.0)
        if act.get("chiller"):
            self.tw = max(15.0, self.tw - CHILLER_C_PER_H * dt_h)

        # root moisture in the channel
        frac = self.biomass_frac()
        if self.circulating():
            self.m = relax(self.m, 1.0, dt_h, 0.08)
        else:
            self.m = relax(self.m, 0.0, dt_h, 2.0 - 1.0 * min(frac, 1.0))

        # dissolved oxygen
        if self.circulating():
            self.do = relax(self.do, do_sat(self.tw), dt_h, 0.5)
        else:
            self.do = relax(self.do, do_sat(self.tw), dt_h, 12.0)    # slow surface exchange only
        if plants:
            self.do -= (0.05 + 0.45 * frac) * 1.07 ** (self.tw - 20) * dt_h
        self.do = clamp(self.do, 0.0, do_sat(self.tw))

        # light
        ppfd = env["sun_ppfd"] + (LED_PPFD if act.get("light") else 0.0)
        self.dli = relax(self.dli, ppfd * 0.0864, dt_h, 24.0)

        # tank evaporation
        self.vol = max(0.0, self.vol - TANK_EVAP_L_PER_DAY / 24 * dt_h)

        # energy (simulated time)
        self.used["energy_Wh"] += sum(POWER_W[k] for k, on in act.items() if on) * dt_h

        if growing:
            ev += self._grow(env, dt_h, sim_h, ppfd)
        return ev

    def _light_day(self, env, dt_h, ppfd):
        """Add up the light of each calendar day; several over-light days in a row burn the leaf tips."""
        ev = []
        if env["day"] != self.light_day:
            if self.light_day >= 0:
                self.dli_last = self.dli_today
                self.over_days = self.over_days + 1 if self.dli_last > DLI_LIMIT else 0
                if self.tipburn_on and self.over_days >= TIPBURN_AFTER_DAYS:
                    if self.tipburn == 0:
                        ev.append(("bad", f"ปลายใบเริ่มไหม้ แสงเกิน {DLI_LIMIT:.0f} mol/m² ติดกัน {self.over_days} วัน "
                                          "น้ำหนักที่ขายได้จะลดลงทุกวันจนกว่าจะลดเวลาเปิดไฟ LED"))
                    self.tipburn = min(TIPBURN_MAX, self.tipburn + TIPBURN_PER_MOL * (self.dli_last - DLI_LIMIT))
            self.light_day, self.dli_today = env["day"], 0.0
            self.flags["dli"] = False
        self.dli_today += ppfd * 0.0036 * dt_h
        if self.tipburn_on and self.dli_today > DLI_LIMIT and not self.flags.get("dli"):
            self.flags["dli"] = True
            n = self.over_days + 1
            then = (f"เกินติดกัน {TIPBURN_AFTER_DAYS} วัน ปลายใบจะไหม้" if n < TIPBURN_AFTER_DAYS
                    else f"ใบไหม้แล้ว {self.tipburn:.0f} % และจะเพิ่มขึ้นอีกเมื่อสิ้นวัน")
            ev.append(("warn", f"แสงสะสมวันนี้เกิน {DLI_LIMIT:.0f} mol/m² แล้ว (ติดกันเป็นวันที่ {n}) ควรปิดไฟ LED {then}"))
        return ev

    def _grow(self, env, dt_h, sim_h, ppfd):
        ev = self._light_day(env, dt_h, ppfd)
        fac = {"light": f_light(self.dli), "ph": f_ph(self.ph), "ec": f_ec(self.ec), "temp": f_temp(self.tw),
               "do": f_do(self.do), "root": f_root(self.m), "balance": f_balance(self.a, self.b)}
        self.factors = fac
        f = 1.0
        for v in fac.values():
            f *= v
        hm = (self.health / 100.0) ** 0.5
        day = self.day(sim_h)

        # growth
        r = R_MAX_PER_DAY / 24.0 * f * hm
        dw_tot = 0.0
        for i in range(N_PLANTS):
            if self.alive[i]:
                w = self.w[i]
                dw = r * self.vigor[i] * w * (1 - w / WMAX_G) * dt_h
                self.w[i] = w + dw
                dw_tot += dw

        # nutrient uptake (A and B equally, limited by what is there)
        need = NUTRIENT_PER_G * dw_tot / 2
        self.a = max(0.0, self.a - need)
        self.b = max(0.0, self.b - need)

        # water uptake (transpiration) - only wet roots drink
        n_eff = sum(self.alive)
        if n_eff:
            mean_w = sum(w for w, al in zip(self.w, self.alive) if al) / n_eff
            vpd = clamp((1 + 0.04 * (env["air_temp"] - 25)) * (1 - env["humidity"] / 100) / 0.3, 0.5, 2.0)
            dayf = 0.4 + 1.2 * min(1.0, env["sun_ppfd"] / 400)
            lph = n_eff * (0.02 + 0.25 * mean_w / 150) / 24 * vpd * dayf * max(self.m, 0.1)
            self.vol = max(0.0, self.vol - lph * dt_h)

        # pH drift up with nitrate uptake
        gnorm = clamp((dw_tot / max(dt_h, 1e-9)) * 24 / (N_PLANTS * 6.0), 0.0, 1.5)
        self.ph = clamp(self.ph + (0.03 + 0.22 * gnorm) / 24 * dt_h, 3.0, 9.5)

        # health
        worst = min(v for k, v in fac.items() if k != "light")
        if day > BOLT_DAY:
            self.health -= 1.0 * dt_h
        if worst < 0.35:
            self.health -= (0.35 - worst) / 0.35 * 3.0 * dt_h
        elif worst > 0.7:
            self.health += 0.6 * dt_h
        self.health = clamp(self.health, 0.0, 100.0)

        # alerts (latched until the condition clears)
        conds = {
            "wilt": (self.m < 0.4, "bad", "รากในรางเริ่มแห้ง ผักเหี่ยว ต้องเปิดปั๊ม"),
            "ph": (not 5.5 <= self.ph <= 6.5, "warn", f"pH {self.ph:.2f} อยู่นอกช่วง 5.5–6.5"),
            "ec": (not 0.8 <= self.ec <= 1.2, "warn", f"EC {self.ec:.2f} mS/cm อยู่นอกช่วง 0.8–1.2"),
            "do": (self.do < 4, "warn", f"ออกซิเจนละลายน้ำต่ำ {self.do:.1f} mg/L"),
            "low": (self.level < 30, "warn", f"ระดับน้ำเหลือ {self.level:.0f} %"),
            "balance": (fac["balance"] < 0.8, "warn", "ปุ๋ย A กับ B ไม่สมดุล"),
            "harvest": (day >= HARVEST_DAY, "ok", "ผักพร้อมเก็บเกี่ยวแล้ว"),
            "bolt": (day > BOLT_DAY, "bad", "เลยเวลาเก็บเกี่ยว ผักเริ่มแทงช่อดอกและขม"),
        }
        for key, (cond, lvl, msg) in conds.items():
            if cond and not self.flags.get(key):
                self.flags[key] = True
                ev.append((lvl, msg))
            elif not cond and key not in ("harvest", "bolt"):
                self.flags[key] = False

        # plant deaths
        for i in range(N_PLANTS):
            if self.alive[i] and self.health < self.thr[i]:
                self.alive[i] = False
                ev.append(("bad", f"ผักต้นที่ {i + 1} ตายแล้ว"))
        if not any(self.alive):
            self.status, self.end_h = "dead", sim_h
            ev.append(("bad", "ผักตายทั้งรางแล้ว กดเริ่มปลูกใหม่ได้"))
        return ev

    # ---------- views
    def sensors(self, env: dict, rnd: random.Random | None = None) -> dict:
        r = rnd or random
        g = lambda s: r.gauss(0, s)
        circ = self.circulating()
        ppfd = env["sun_ppfd"] + (LED_PPFD if self.act.get("light") else 0.0)
        ec25 = self.ec
        return {
            "ph": round(self.ph + g(0.015), 2),
            "ec": round(max(0.0, ec25 + g(0.005)), 3),
            "water_temp": round(self.tw + g(0.05), 1),
            "water_level": round(clamp(self.level + g(0.2), 0, 100), 1),
            "do": round(max(0.0, self.do + g(0.05)), 2),
            "flow": round(max(0.0, PUMP_FLOW_LPM + g(0.08)), 2) if circ else 0.0,
            "air_temp": round(env["air_temp"] + g(0.1), 1),
            "humidity": round(clamp(env["humidity"] + g(0.5), 0, 100), 1),
            "light": int(max(0, env["sun_ppfd"] * 54 + (LED_PPFD * 70 if self.act.get("light") else 0) + g(30))),
            "ppfd": int(round(ppfd)),
        }

    def summary(self, sim_h: float) -> dict:
        alive = [w for w, al in zip(self.w, self.alive) if al]
        d = self.day(sim_h)
        sell = 1 - self.tipburn / 100
        if self.status != "growing":
            stage = {"idle": "ว่าง", "dead": "ผักตาย", "harvested": "เก็บเกี่ยวแล้ว", "stopped": "หยุดปลูก"}.get(self.status, self.status)
        elif d < 7:
            stage = "ต้นกล้า"
        elif d < 20:
            stage = "เติบโต"
        elif d < HARVEST_DAY:
            stage = "ใกล้เก็บเกี่ยว"
        elif d <= BOLT_DAY:
            stage = "พร้อมเก็บเกี่ยว"
        else:
            stage = "เลยเวลาเก็บเกี่ยว"
        return {
            "status": self.status, "stage": stage, "crop_id": self.crop_id,
            "day": round(d, 2), "health": round(self.health, 1),
            "alive": sum(self.alive), "plants": N_PLANTS,
            "avg_w": round(sum(alive) / len(alive), 1) if alive else 0.0,
            "total_w": round(sum(alive), 1),
            "sell_avg_w": round(sell * sum(alive) / len(alive), 1) if alive else 0.0,
            "sell_total_w": round(sell * sum(alive), 1),
            "tipburn": round(self.tipburn, 1), "dli_today": round(self.dli_today, 2), "dli_last": round(self.dli_last, 1),
            "over_days": self.over_days,
            "w": [round(w, 1) if al else -round(w, 1) for w, al in zip(self.w, self.alive)],
            "wilt": round(1 - f_root(self.m), 2), "can_harvest": self.status == "growing" and d >= HARVEST_DAY,
            "factors": {k: round(v, 2) for k, v in self.factors.items()} if self.status == "growing" else {},
            "used": {k: round(v, 2) for k, v in self.used.items()},
            "seed": self.seed,
        }

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict) -> "Farm":
        f = cls(owner=d["owner"])
        for k, v in d.items():
            if hasattr(f, k):
                setattr(f, k, v)
        for k in ACTUATORS:            # new actuators added later default to off
            f.act.setdefault(k, False)
        return f


def grade(avg_w: float) -> str:
    return "A" if avg_w >= 120 else "B" if avg_w >= 80 else "C" if avg_w >= 40 else "D"
