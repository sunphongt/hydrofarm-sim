/*
  HydroFarm Sim - ESP32-C6 example controller for farm "{{USER}}"

  Board : ESP32C6 Dev Module (arduino-esp32 core 3.x), USB CDC On Boot: Enabled
  Lib   : PubSubClient (Nick O'Leary) from Library Manager

  What it does
  - subscribes to this farm's water level, pH and pump state over MQTT
  - refill valve ON below 60 %, OFF at 90 % (hysteresis)
  - on-board RGB LED (GPIO8): green = pH 5.5-6.5, red = outside, blue = not connected
  - BOOT button (GPIO9) toggles the rail pump

  Use a lab/test Wi-Fi network. Keep CHANGE-ME in any file you share or submit.
  Plain MQTT on port {{PORT}} is not encrypted; this broker account is for the course only.
*/
#include <WiFi.h>
#include <PubSubClient.h>

const char* WIFI_SSID = "CHANGE-ME";
const char* WIFI_PASS = "CHANGE-ME";
const char* MQTT_HOST = "{{HOST}}";
const uint16_t MQTT_PORT = {{PORT}};
const char* MQTT_USER = "{{USER}}";
const char* MQTT_PASS = "CHANGE-ME";          // MQTT password shown on the web page "MQTT"
const String PREFIX = "{{ROOT}}/{{USER}}";

const int PIN_BOOT = 9;                        // BOOT button, active LOW
const uint32_t DEBOUNCE_MS = 50;

WiFiClient net;
PubSubClient mqtt(net);

float waterLevel = -1;
float ph = -1;
bool pumpOn = false;
bool refillOn = false;

void setLed(uint8_t r, uint8_t g, uint8_t b) { rgbLedWrite(RGB_BUILTIN, r, g, b); }

void publishCmd(const char* actuator, const char* value) {
  String t = PREFIX + "/actuator/" + actuator + "/set";
  mqtt.publish(t.c_str(), value);
  Serial.printf("-> %s = %s\n", t.c_str(), value);
}

void onMessage(char* topic, byte* payload, unsigned int len) {
  String t(topic);
  String v;
  for (unsigned int i = 0; i < len; i++) v += (char)payload[i];
  if (t.endsWith("/sensor/water_level")) {
    waterLevel = v.toFloat();
    if (!refillOn && waterLevel < 60) { refillOn = true; publishCmd("refill", "ON"); }
    else if (refillOn && waterLevel >= 90) { refillOn = false; publishCmd("refill", "OFF"); }
  } else if (t.endsWith("/sensor/ph")) {
    ph = v.toFloat();
    if (ph >= 5.5 && ph <= 6.5) setLed(0, 40, 0); else setLed(60, 0, 0);
  } else if (t.endsWith("/actuator/pump/state")) {
    pumpOn = (v == "ON");
  } else if (t.endsWith("/actuator/refill/state")) {
    refillOn = (v == "ON");
  }
}

void connectWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) { delay(300); Serial.print("."); }
  Serial.printf(" ok %s\n", WiFi.localIP().toString().c_str());
}

void connectMqtt() {
  while (!mqtt.connected()) {
    setLed(0, 0, 40);
    String id = "esp32c6-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    Serial.print("MQTT ");
    if (mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASS)) {
      Serial.println("connected");
      mqtt.subscribe((PREFIX + "/sensor/water_level").c_str());
      mqtt.subscribe((PREFIX + "/sensor/ph").c_str());
      mqtt.subscribe((PREFIX + "/actuator/pump/state").c_str());
      mqtt.subscribe((PREFIX + "/actuator/refill/state").c_str());
    } else {
      Serial.printf("failed rc=%d, retry in 3 s\n", mqtt.state());   // rc 5 = wrong user/password
      delay(3000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  setLed(0, 0, 40);
  connectWifi();
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(1024);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWifi();
  if (!mqtt.connected()) connectMqtt();
  mqtt.loop();

  // BOOT button: toggle the pump on each debounced press (HIGH -> LOW edge)
  static int stable = HIGH, lastRead = HIGH;
  static uint32_t changedAt = 0;
  int r = digitalRead(PIN_BOOT);
  if (r != lastRead) { lastRead = r; changedAt = millis(); }
  if (millis() - changedAt >= DEBOUNCE_MS && r != stable) {
    stable = r;
    if (stable == LOW) publishCmd("pump", pumpOn ? "OFF" : "ON");
  }
}
