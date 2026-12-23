# HydroFarm Sim · ฟาร์มผักสลัดไฮโดรโพนิกส์จำลองบน Railway

ระบบปลูกผักสลัด (กรีนโอ๊ค) แบบ NFT จำลองบนคลาวด์ สำหรับรายวิชา 020133855 Embedded Systems and IoT for Agriculture
นักศึกษาแต่ละคนมีแปลงของตัวเอง 12 ต้น เริ่มและหยุดการปลูกได้เอง ดูแปลงของเพื่อนในหมู่บ้านได้แต่สั่งงานไม่ได้
คล้ายเกมฟาร์มบน Facebook แต่ทุกอย่างวิ่งผ่าน MQTT

- เซนเซอร์ 10 ตัว **ส่งออกทาง MQTT เท่านั้น**: pH, EC, อุณหภูมิน้ำ, ระดับน้ำ, DO, อัตราไหล, อุณหภูมิอากาศ, ความชื้น, ความสว่าง, PPFD
- ตัวกระตุ้น 8 ตัว **รับคำสั่งทาง MQTT เท่านั้น**: ปั๊มน้ำวน, ปั๊มเติมน้ำ, ปุ๋ย A, ปุ๋ย B, pH down, pH up, เครื่องทำน้ำเย็น, ไฟ LED
- สั่งได้ทั้งจากปุ่มบนเว็บ, Node-RED และ ESP32 (ปุ่มบนเว็บ publish ด้วยบัญชี MQTT ของนักศึกษาเอง)
- broker กันสิทธิ์รายคน: publish ได้เฉพาะ `hydro/<รหัสตัวเอง>/actuator/+/set`
- เวลาเดินพร้อมกันทั้งห้อง ค่าเริ่มต้น 1 วันจำลอง = 1 ชั่วโมงจริง อาจารย์ปรับหรือหยุดได้
- ผักโตครบเก็บเกี่ยวที่วันที่ 30 เกรด A ≥ 120 g/ต้น, B ≥ 80, C ≥ 40, D ต่ำกว่านั้น
- ใบไหม้จากแสงเกิน: ถ้าแสงสะสมเกิน 20 mol/m²/วัน ติดกันตั้งแต่ 3 วัน น้ำหนักที่ขายได้ลดลงวันละ 0.1 % ต่อทุก 1 mol/m² ที่เกิน (สูงสุด 50 %) ใบที่ไหม้แล้วไม่หาย ใช้กับรอบที่เริ่มปลูกหลังติดตั้งรุ่นนี้
- อันดับผลผลิต: คะแนนเต็ม 100 = น้ำหนักเฉลี่ยต่อวัน 40 + ต้นรอด 20 + ความประหยัดน้ำ ไฟ และปุ๋ยต่อกิโลกรัมผลผลิต 40 ใช้รอบที่ดีที่สุดของแต่ละคน (ปรับได้ที่ `backend/hydrofarm/scoring.py`)
- ทดสอบแล้วกับนักศึกษา 45 คนเชื่อม MQTT พร้อมกัน

รายละเอียด topic และ payload อยู่ที่ [docs/MQTT_API.md](docs/MQTT_API.md)

![หน้าแปลงของนักศึกษา](docs/screenshot-farm.jpg)

![หมู่บ้าน ดูแปลงของเพื่อนได้แต่สั่งงานไม่ได้](docs/screenshot-village.jpg)

## โครงสร้าง

```
Railway project
├── web        Flask + gunicorn (1 worker) + หน้าเว็บ React   ← Dockerfile ที่ root
│               ├─ ตัวจำลอง (engine) เดินทุก 1 วินาที
│               ├─ บัญชี MQTT "hf-engine" รับคำสั่ง / ส่งค่าเซนเซอร์
│               └─ บัญชีผู้ดูแล broker สร้างบัญชีนักศึกษาผ่าน Dynamic Security
├── mosquitto  Eclipse Mosquitto 2.0 + Dynamic Security       ← mosquitto/Dockerfile
│               ├─ 1883  MQTT/TCP → TCP Proxy (Node-RED, ESP32) และ private network (web)
│               └─ 9001  WebSocket → โดเมน https (เบราว์เซอร์ใช้ wss://)
└── Postgres   ผู้ใช้ สถานะแปลง ประวัติรายชั่วโมง เหตุการณ์ ผลการปลูก
```

```
backend/hydrofarm/
  sim/model.py   แบบจำลองผักสลัด ถังสารละลาย และสภาพอากาศ
  engine.py      นาฬิกาห้องเรียน เดินทุกแปลง ตัดอุปกรณ์ตามเวลา บันทึกฐานข้อมูล
  bus.py         การเชื่อม MQTT ทั้งสองบัญชี และตัวบันทึกประวัติจากข้อความ MQTT จริง
  topics.py      ชื่อ topic และสิทธิ์ของแต่ละบทบาท
  app.py         REST API (login, แปลง, อาจารย์)
  examples/      Node-RED flow และ ESP32-C6 sketch ที่หน้าเว็บให้ดาวน์โหลด
frontend/src/    หน้าเว็บ React + mqtt.js
mosquitto/       Dockerfile, mosquitto.conf, entrypoint.sh
```

## Deploy ขึ้น Railway

ต้องมีบัญชี GitHub และ Railway (แผน Hobby ขึ้นไปจะรัน 3 บริการได้ต่อเนื่อง)

### 1. ส่งโค้ดขึ้น GitHub

```bash
cd hydrofarm-sim
git remote add origin https://github.com/<ชื่อบัญชี>/hydrofarm-sim.git
git push -u origin main
```

### 2. สร้างโปรเจกต์และฐานข้อมูล

1. Railway → **New Project** → **Deploy from GitHub repo** → เลือก `hydrofarm-sim`
   บริการแรกนี้คือหน้าเว็บ ตั้งชื่อบริการเป็น `web`
2. ในโปรเจกต์กด **+ Create** → **Database** → **PostgreSQL** (ชื่อบริการ `Postgres`)

### 3. เพิ่มบริการ mosquitto

1. **+ Create** → **GitHub Repo** → เลือก repo เดิมอีกครั้ง แล้วตั้งชื่อบริการเป็น `mosquitto` (ชื่อนี้ใช้อ้างอิงในตัวแปร)
2. Settings ของ mosquitto
   - **Root Directory**: `/mosquitto`
   - **Config-as-code / Railway Config File**: `/mosquitto/railway.json`
3. Variables ของ mosquitto

   ```
   MQTT_ADMIN_USER=hfadmin
   MQTT_ADMIN_PASSWORD=${{secret(32)}}
   ```
4. Settings → Networking ของ mosquitto
   - **Public Networking → Generate Domain** ใส่ port `9001` (WebSocket ให้เบราว์เซอร์)
   - **TCP Proxy** ใส่ port `1883` จะได้ host และ port เช่น `xxx.proxy.rlwy.net:12345` ไว้ให้ Node-RED และ ESP32

### 4. ตั้งตัวแปรของบริการ web

Variables → **Raw Editor** แล้ววางชุดนี้ (เปลี่ยน `ADMIN_PASSWORD` เป็นของตัวเอง)

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
SECRET_KEY=${{secret(48)}}
ADMIN_USERNAME=teacher
ADMIN_PASSWORD=CHANGE-ME
MQTT_HOST=${{mosquitto.RAILWAY_PRIVATE_DOMAIN}}
MQTT_PORT=1883
MQTT_ADMIN_USER=${{mosquitto.MQTT_ADMIN_USER}}
MQTT_ADMIN_PASSWORD=${{mosquitto.MQTT_ADMIN_PASSWORD}}
MQTT_WS_URL=wss://${{mosquitto.RAILWAY_PUBLIC_DOMAIN}}
MQTT_TCP_HOST=${{mosquitto.RAILWAY_TCP_PROXY_DOMAIN}}
MQTT_TCP_PORT=${{mosquitto.RAILWAY_TCP_PROXY_PORT}}
```

จากนั้น Settings → Networking → **Generate Domain** ให้ web แล้ว **Deploy** ทั้งสามบริการ

### 5. ตรวจระบบ

- เปิด `https://<โดเมนของ web>/api/health` ต้องเห็น `"mqtt": true` และ `"dynsec_errors": []`
- เข้าสู่ระบบด้วย `teacher` และ `ADMIN_PASSWORD` แล้วเปลี่ยนรหัสผ่าน
- จุดเขียวข้างชื่อมุมขวาบนแปลว่าเบราว์เซอร์เชื่อม MQTT ผ่าน wss ได้แล้ว

### ตัวแปรทั้งหมดของ web

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `DATABASE_URL` | sqlite ในเครื่อง | PostgreSQL ของ Railway |
| `SECRET_KEY` | สุ่มทุกครั้งที่เริ่ม | ใช้เซ็น cookie ถ้าไม่ตั้ง ทุกคนต้อง login ใหม่ทุกครั้งที่ deploy |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | `teacher`, (สุ่มและเขียนลง log) | บัญชีอาจารย์คนแรก สร้างครั้งเดียว |
| `MQTT_HOST`, `MQTT_PORT` | `localhost`, `1883` | broker ที่ web ใช้ |
| `MQTT_ADMIN_USER`, `MQTT_ADMIN_PASSWORD` | – | ต้องตรงกับบริการ mosquitto |
| `MQTT_WS_URL` | `ws://localhost:9001` | ที่อยู่ที่เบราว์เซอร์ใช้ |
| `MQTT_TCP_HOST`, `MQTT_TCP_PORT` | – | ที่อยู่ที่แสดงให้นักศึกษาใส่ใน Node-RED / ESP32 |
| `DEFAULT_SPEED` | `24` | ความเร็วเวลาเริ่มต้น (24 = 1 วันต่อ 1 ชั่วโมง) |
| `PUBLISH_EVERY_S` | `5` | รอบ publish ค่าเซนเซอร์ (วินาทีจริง) |
| `MAX_STUDENTS` | `200` | จำนวนบัญชีสูงสุด |
| `TOPIC_ROOT` | `hydro` | ราก topic |

## รันบนเครื่องตัวเอง

```bash
cp .env.example .env          # แก้ค่า CHANGE-ME
docker compose up --build
```

เปิด http://localhost:8080 แล้ว login ด้วย `teacher` / ค่า `ADMIN_PASSWORD`
MQTT อยู่ที่ `localhost:1883` และ WebSocket ที่ `ws://localhost:9001`

พัฒนาหน้าเว็บแบบ hot reload: รัน backend ที่พอร์ต 8080 แล้ว `cd frontend && npm install && npm run dev` (http://localhost:5173)

## การใช้งานในห้องเรียน

**อาจารย์** (เมนู "อาจารย์")
1. นำเข้า CSV `รหัสนักศึกษา,ชื่อ-สกุล` ระบบสร้างรหัสผ่านเว็บและบัญชี MQTT ให้ แล้วดาวน์โหลด CSV รหัสผ่านเริ่มต้นไปแจก (แสดงครั้งเดียว)
2. ปรับความเร็วเวลาหรือหยุดเวลาทั้งห้อง เช่น หยุดระหว่างอธิบาย แล้วเดินต่อ
3. เริ่มรอบแข่งใหม่ได้โดยไม่ต้องลบข้อมูล: หยุดทุกแปลง ล้างหน้าอันดับ และเก็บผลรอบเดิมพร้อมคะแนนตามกติกาขณะนั้นไว้ดูย้อนหลัง (คอลัมน์ `round` ใน CSV)
4. รีเซ็ตรหัสเว็บหรือรหัส MQTT รายคน หยุดแปลง ลบบัญชี และส่งออกผลการปลูกเป็น CSV

**นักศึกษา**
1. login ครั้งแรกต้องเปลี่ยนรหัสผ่าน
2. กด "เริ่มปลูกผักสลัด" ระบบลงต้นกล้า 12 ต้นและเตรียมสารละลาย EC 1.0 pH 6.0
3. ดูค่าที่หน้า **MQTT** แล้วต่อ Node-RED หรือ ESP32 มาควบคุมแปลง (ดาวน์โหลด flow และ sketch ตัวอย่างได้จากหน้าเดียวกัน)
4. เก็บเกี่ยวได้ตั้งแต่วันที่ 30 ถ้าปล่อยเกินวันที่ 45 ผักจะแทงช่อดอกและเสียน้ำหนัก

แปลงที่ไม่มีใครดูแลจะตายได้: ปั๊มดับนานทำให้รากแห้ง pH ลอยขึ้นจากการดูดธาตุอาหาร ถังน้ำพร่อง และน้ำร้อนเกินลด DO
ตัวอย่างจากการทดสอบ: เปิดปั๊มอย่างเดียวผักตายราววันที่ 33–35, คุมน้ำ pH EC ได้เกรด C, เพิ่มเครื่องทำน้ำเย็นและไฟ LED ได้เกรด A

## การทดสอบ

```bash
cd backend
pytest tests/test_model.py                                       # แบบจำลอง (ไม่ต้องมี broker)
TEACHER_PW=... BASE=http://localhost:8080 python tests/integration_test.py   # ทั้งระบบ 45 คน 39 รายการ
TEACHER_PW=... python tests/cleanup_test_users.py                # ลบบัญชีทดสอบ
```

การทดสอบรวมตรวจ: login, CSRF, นำเข้า 45 คน, MQTT 45 การเชื่อมต่อพร้อมกัน, สั่งปั๊มของตัวเองได้, สั่งของเพื่อนไม่ได้,
subscribe `hydro/#` ไม่ได้, คำสั่งแบบตั้งเวลา, บันทึกประวัติรายชั่วโมงจาก MQTT, ผักเหี่ยวเมื่อปั๊มดับ, เก็บเกี่ยวและตารางอันดับ,
รีเซ็ตรหัส MQTT แล้วการเชื่อมต่อเดิมหลุด และลบบัญชีแล้ว MQTT ใช้ไม่ได้

## ข้อจำกัดที่ควรรู้

- พอร์ต TCP Proxy ของ Railway **ไม่มี TLS** ใช้บัญชี MQTT ของรายวิชาเท่านั้น ห้ามใช้รหัสผ่านจริงอื่น และในไฟล์ที่แชร์ให้ใช้ `CHANGE-ME`
- บริการ web ต้องรัน **1 replica และ gunicorn 1 worker** เพราะตัวจำลองอยู่ใน process เดียว (ตั้งไว้แล้วใน Dockerfile และ railway.json)
- ทุกครั้งที่ mosquitto เริ่มใหม่ ไฟล์บัญชีจะถูกสร้างใหม่ แล้ว web สร้างบัญชีนักศึกษาให้อัตโนมัติภายในไม่กี่วินาที
- ปั๊มเติมน้ำและปั๊มโดสทำงานตามวินาทีจริง ความเร็วเกิน 3600× (1 วัน = 24 วินาที) จึงใช้สาธิตเท่านั้น ถังจะเติมไม่ทัน
- ประวัติรายชั่วโมงบันทึกจากข้อความ MQTT ที่ส่งออกจริง ถ้า broker ล่มช่วงหนึ่ง กราฟช่วงนั้นจะขาดหาย
- หน้าเว็บโหลดฟอนต์ IBM Plex Sans Thai จาก Google Fonts ถ้าเครือข่ายปิดไว้จะใช้ฟอนต์ไทยของเครื่องแทน
