# HydroFarm Sim · MQTT API

ข้อมูลเซนเซอร์ทุกค่าส่งออกทาง MQTT และตัวกระตุ้นทุกตัวรับคำสั่งทาง MQTT เท่านั้น
ปุ่มบนหน้าเว็บก็ publish ผ่าน MQTT ด้วยบัญชีของนักศึกษาคนนั้นเช่นกัน

`<u>` คือรหัสนักศึกษา (username) และ topic root เริ่มต้นคือ `hydro`

## การเชื่อมต่อ

| ใช้กับ | ที่อยู่ | หมายเหตุ |
|---|---|---|
| Node-RED, MQTTX, ESP32 | `<TCP proxy host>:<port>` เช่น `xxx.proxy.rlwy.net:12345` | MQTT 3.1.1/5 แบบ TCP **ไม่เข้ารหัส** |
| เบราว์เซอร์ (หน้าเว็บ) | `wss://<mosquitto domain>` | MQTT over WebSocket ผ่าน HTTPS |
| บริการ web ภายใน Railway | `mosquitto.railway.internal:1883` | private network |

- Username คือรหัสนักศึกษา Password ดูได้ที่หน้า **MQTT** บนเว็บ (คนละรหัสกับรหัสผ่านเว็บ)
- ระบบไม่รับการเชื่อมต่อแบบไม่ระบุตัวตน (anonymous)
- เมื่ออาจารย์รีเซ็ตรหัส MQTT การเชื่อมต่อเดิมของนักศึกษาคนนั้นจะถูกตัดทันที

## Topic ที่ส่งออก (simulator → นักศึกษา)

| Topic | Retained | Payload |
|---|---|---|
| `hydro/<u>/sensor/<name>` | ใช่ | ตัวเลขเป็นข้อความ เช่น `5.92` |
| `hydro/<u>/sensors` | ใช่ | JSON รวม 10 ค่า + `t` (ชั่วโมงจำลอง) + `hour` |
| `hydro/<u>/actuator/<name>/state` | ใช่ | `ON` หรือ `OFF` |
| `hydro/<u>/actuators` | ใช่ | JSON `{"pump":true,"refill":false,...}` |
| `hydro/<u>/status` | ใช่ | JSON สถานะแปลง (ด้านล่าง) |
| `hydro/<u>/event` | ไม่ | JSON `{"sim_h":..,"time":"14:05","level":"ok|warn|bad","msg":"..."}` |
| `hydro/_class/clock` | ใช่ | JSON `{"sim_h":..,"day":3,"time":"14:05","speed":24,"paused":false}` |

ค่าเซนเซอร์ publish ทุก 5 วินาทีจริง (และอย่างน้อยหนึ่งครั้งต่อชั่วโมงจำลองเมื่อเร่งเวลา)

### เซนเซอร์

| name | หน่วย | ช่วงเป้าหมาย | ความหมาย |
|---|---|---|---|
| `ph` | – | 5.5–6.5 | pH ของสารละลาย |
| `ec` | mS/cm | 0.8–1.2 | ค่าการนำไฟฟ้า (ปริมาณธาตุอาหาร) |
| `water_temp` | °C | 20–22.2 | อุณหภูมิสารละลาย |
| `water_level` | % | ≥ 40 | ระดับน้ำในถัง 40 L |
| `do` | mg/L | ≥ 6 | ออกซิเจนละลายน้ำ |
| `flow` | L/min | – | อัตราไหลในราง (0 เมื่อปั๊มดับ) |
| `air_temp` | °C | – | อุณหภูมิอากาศ (ร้อนสุดราว 15:00) |
| `humidity` | %RH | – | ความชื้นสัมพัทธ์ |
| `light` | lux | – | ความสว่าง (แดด + LED) |
| `ppfd` | µmol/m²/s | – | แสงสำหรับพืช (DLI เป้าหมายราว 15 mol/m²/วัน) |

### status (JSON)

```json
{"status":"growing","stage":"เติบโต","crop_id":12,"day":11.5,"health":100.0,
 "alive":12,"plants":12,"avg_w":14.2,"total_w":170.4,
 "sell_avg_w":14.2,"sell_total_w":170.4,"tipburn":0.0,
 "dli_today":8.42,"dli_last":15.6,"over_days":0,
 "w":[13.1,15.0,-4.2, ...], "wilt":0.0, "can_harvest":false,
 "factors":{"light":0.76,"ph":0.83,"ec":1.0,"temp":1.0,"do":1.0,"root":1.0,"balance":1.0},
 "used":{"water_L":0,"a_mL":0,"b_mL":0,"acid_mL":1.7,"base_mL":0,"energy_Wh":19974},
 "name":"...","time":"11:47","act":{...}}
```

- `w` เป็นน้ำหนักสดของแต่ละต้น (กรัม) ค่าติดลบหมายถึงต้นนั้นตายแล้ว
- `dli_today` คือแสงสะสมตั้งแต่ 00:00 ของวันนี้ (mol/m²) `dli_last` คือยอดของเมื่อวาน ใช้ตัดสินใจเปิดปิดไฟ LED ได้
- `over_days` คือจำนวนวันที่แสงเกิน 20 mol/m² ติดกัน ครบ 3 วันปลายใบเริ่มไหม้ `tipburn` คือเปอร์เซ็นต์น้ำหนักที่ขายไม่ได้
- `sell_avg_w` และ `sell_total_w` คือน้ำหนักหลังหักใบไหม้ ใช้คิดเกรดและอันดับ
- `factors` คือตัวคูณการเติบโต 0–1 แต่ละปัจจัย ค่าที่ต่ำที่สุดคือสิ่งที่ฉุดผักอยู่
- `status` เป็นได้ `idle`, `growing`, `dead`, `harvested`, `stopped`

## Topic ที่รับคำสั่ง (นักศึกษา → simulator)

`hydro/<u>/actuator/<name>/set`

| Payload | ผล |
|---|---|
| `ON`, `1`, `true`, `เปิด` | เปิดค้าง |
| `OFF`, `0`, `false`, `ปิด` | ปิด |
| `{"state":"ON","duration":2}` | เปิด 2 วินาทีจริงแล้วปิดเอง (0.1–600 วินาที) |

คำสั่งที่อ่านไม่ออกจะได้ข้อความเตือนทาง `hydro/<u>/event` และคำสั่งแบบ retained จะถูกเพิกเฉย

### ตัวกระตุ้น

| name | ทำอะไร | อัตรา / กำลัง |
|---|---|---|
| `pump` | ปั๊มน้ำวนในราง NFT ปิดนาน รากแห้งและผักเหี่ยว | 6 L/min, 12 W, หยุดเองเมื่อน้ำต่ำกว่า 10 % |
| `refill` | เติมน้ำประปา (pH 7.2) ลงถัง | 2 L ต่อนาทีจริง, 6 W |
| `dose_a`, `dose_b` | ปั๊มปุ๋ย A และ B (ควรเติมเท่ากัน) | 100 mL ต่อนาทีจริง, ตัดเองเมื่อเปิดเกิน 300 วินาที |
| `ph_down`, `ph_up` | ปั๊มกรด / ด่าง | 100 mL ต่อนาทีจริง, ตัดเองเมื่อเปิดเกิน 300 วินาที |
| `chiller` | ทำน้ำเย็น | ลด ~1.5 °C ต่อชั่วโมงจำลอง, 100 W |
| `light` | ไฟ LED ปลูกพืช | +220 µmol/m²/s, 60 W |

ปั๊มเติมน้ำและปั๊มโดสทำงานตามวินาทีจริง ส่วนการเติบโต การระเหย และอุณหภูมิเดินตามเวลาจำลอง

## สิทธิ์ใน broker (Mosquitto Dynamic Security)

| บัญชี | publish | subscribe |
|---|---|---|
| นักศึกษา `<u>` | `hydro/<u>/actuator/+/set` เท่านั้น | `hydro/<u>/#` และของทุกแปลง: `+/status`, `+/sensors`, `+/sensor/#`, `+/actuators`, `+/actuator/+/state`, `+/event`, `_class/#` |
| อาจารย์ | `hydro/+/actuator/+/set` | `hydro/#` |
| hf-engine (ตัวจำลอง) | `hydro/#` | `hydro/#` |

นักศึกษาจึงดูแปลงของเพื่อนได้ แต่ส่งคำสั่งไปแปลงของเพื่อนหรือปลอมค่าเซนเซอร์ไม่ได้ broker จะทิ้งข้อความนั้นโดยไม่แจ้ง
การ subscribe `hydro/#` ทั้งก้อนจะถูกปฏิเสธ ให้ subscribe เป็นรูปแบบข้างบนแทน

## ตัวอย่าง

```bash
# ดูค่าเซนเซอร์ทั้งหมดของตัวเอง
mosquitto_sub -h HOST -p PORT -u 6501234567 -P 'CHANGE-ME' -t 'hydro/6501234567/sensors' -v
# เปิดปั๊ม
mosquitto_pub -h HOST -p PORT -u 6501234567 -P 'CHANGE-ME' -t 'hydro/6501234567/actuator/pump/set' -m ON
# เติมปุ๋ย A 3 วินาที
mosquitto_pub -h HOST -p PORT -u 6501234567 -P 'CHANGE-ME' -t 'hydro/6501234567/actuator/dose_a/set' -m '{"state":"ON","duration":3}'
```
