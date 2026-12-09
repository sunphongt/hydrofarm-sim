import { useState } from "react";

export default function MqttInfo({ me }) {
  const m = me.mqtt || {};
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState("");
  const P = m.prefix || `hydro/${me.username}`;
  const copy = (k, v) => navigator.clipboard?.writeText(String(v)).then(() => { setCopied(k); setTimeout(() => setCopied(""), 1500); });
  const Row = ({ k, label, v, secret }) => (
    <tr>
      <th>{label}</th>
      <td><code>{secret && !show ? "••••••••••••" : v || "– (ยังไม่ได้ตั้งค่าบนเซิร์ฟเวอร์)"}</code></td>
      <td className="row-btns">
        {secret && <button className="ghost small" onClick={() => setShow(!show)}>{show ? "ซ่อน" : "แสดง"}</button>}
        {v && <button className="ghost small" onClick={() => copy(k, v)}>{copied === k ? "คัดลอกแล้ว" : "คัดลอก"}</button>}
      </td>
    </tr>
  );
  return (
    <div className="mqtt-page">
      <div className="page-head"><div><h1>เชื่อมต่อ MQTT</h1>
        <p className="muted">ใช้ค่าชุดนี้ใน Node-RED, MQTTX หรือ ESP32 · เซนเซอร์ทุกตัวส่งออกทาง MQTT และตัวกระตุ้นทุกตัวรับคำสั่งทาง MQTT เท่านั้น</p></div></div>

      <div className="card">
        <h2>บัญชี MQTT ของคุณ</h2>
        <table className="kv"><tbody>
          <Row k="host" label="Host (TCP)" v={m.tcp_host} />
          <Row k="port" label="Port (TCP)" v={m.tcp_port} />
          <Row k="user" label="Username" v={m.username} />
          <Row k="pw" label="Password" v={m.password} secret />
          <Row k="ws" label="WebSocket (เว็บ)" v={m.ws_url} />
          <Row k="prefix" label="Topic ของคุณ" v={P + "/…"} />
        </tbody></table>
        <div className="notice warn">รหัสผ่าน MQTT นี้เป็นบัญชีทดสอบของรายวิชาเท่านั้น ห้ามนำรหัสผ่าน Wi-Fi หรือรหัสผ่านจริงอื่นไปใส่ในโค้ดที่แชร์หรือส่งงาน ในไฟล์ตัวอย่างให้ใช้ CHANGE-ME แล้วแทนค่าบนเครื่องตัวเอง หากรหัสหลุดให้อาจารย์รีเซ็ตรหัส MQTT</div>
        <p className="muted small">พอร์ต TCP ของ Railway ไม่เข้ารหัส (ไม่มี TLS) ใช้กับงานทดลองในห้องเรียนเท่านั้น</p>
      </div>

      <div className="card">
        <h2>Topic</h2>
        <table className="topics">
          <thead><tr><th>Topic</th><th>ทิศทาง</th><th>ข้อมูล</th></tr></thead>
          <tbody>
            <tr><td><code>{P}/sensor/&lt;ชื่อ&gt;</code></td><td>รับ (retained)</td><td>ตัวเลขข้อความ เช่น <code>5.92</code> · ph, ec, water_temp, water_level, do, flow, air_temp, humidity, light, ppfd</td></tr>
            <tr><td><code>{P}/sensors</code></td><td>รับ (retained)</td><td>JSON รวมทุกเซนเซอร์ + <code>t</code> (ชั่วโมงจำลอง) ทุก 5 วินาที</td></tr>
            <tr><td><code>{P}/actuator/&lt;ชื่อ&gt;/set</code></td><td><b>ส่ง</b></td><td><code>ON</code> / <code>OFF</code> หรือ <code>{`{"state":"ON","duration":2}`}</code> (วินาทีจริง 0.1–600)</td></tr>
            <tr><td><code>{P}/actuator/&lt;ชื่อ&gt;/state</code></td><td>รับ (retained)</td><td><code>ON</code> / <code>OFF</code> สถานะจริงหลังรับคำสั่ง</td></tr>
            <tr><td><code>{P}/actuators</code></td><td>รับ (retained)</td><td>JSON สถานะตัวกระตุ้นทั้ง 8 ตัว</td></tr>
            <tr><td><code>{P}/status</code></td><td>รับ (retained)</td><td>JSON วันปลูก น้ำหนักแต่ละต้น สุขภาพ ปัจจัยการเติบโต</td></tr>
            <tr><td><code>{P}/event</code></td><td>รับ</td><td>JSON ข้อความแจ้งเตือน (ok / warn / bad)</td></tr>
            <tr><td><code>hydro/_class/clock</code></td><td>รับ (retained)</td><td>JSON เวลาของห้องเรียน วัน ชั่วโมง ความเร็ว</td></tr>
            <tr><td><code>hydro/+/status</code></td><td>รับ</td><td>ดูแปลงของเพื่อนได้ แต่ส่งคำสั่งไปแปลงของเพื่อนไม่ได้ (broker ปฏิเสธ)</td></tr>
          </tbody>
        </table>
        <h3>ชื่อตัวกระตุ้น</h3>
        <p><code>pump</code> ปั๊มน้ำวน 12 W · <code>refill</code> ปั๊มเติมน้ำ 2 L/นาทีจริง · <code>dose_a</code> <code>dose_b</code> ปุ๋ย A/B 100 mL/นาทีจริง · <code>ph_down</code> <code>ph_up</code> กรด/ด่าง 100 mL/นาทีจริง · <code>chiller</code> ทำน้ำเย็น 100 W · <code>light</code> ไฟ LED 60 W</p>
        <p className="muted small">ปั๊มโดสตัดเองเมื่อเปิดต่อเนื่องเกิน 300 วินาทีจริง · ปั๊มน้ำวนหยุดเมื่อระดับน้ำต่ำกว่า 10 %</p>
      </div>

      <div className="card">
        <h2>ไฟล์ตัวอย่าง</h2>
        <p>ไฟล์ใส่รหัสนักศึกษาและ host ให้แล้ว แต่ <b>ไม่มีรหัสผ่าน</b> ต้องใส่เองบนเครื่อง</p>
        <div className="row-btns">
          <a className="button" href="/api/examples/node-red">ดาวน์โหลด Node-RED flow (.json)</a>
          <a className="button" href="/api/examples/esp32">ดาวน์โหลด ESP32-C6 (.ino)</a>
        </div>
        <p className="muted small">Node-RED: Menu → Import → เลือกไฟล์ → ดับเบิลคลิก broker node แล้วใส่ Password · ESP32: แก้ WIFI_SSID, WIFI_PASS, MQTT_PASS ที่เป็น CHANGE-ME</p>
      </div>
    </div>
  );
}
