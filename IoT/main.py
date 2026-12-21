#!/usr/bin/env python3
"""
Raspberry Pi -> MQTT publisher for JK-BMS.

Reads real data from one or more JK-BMS units over UART (jkbms.py) and publishes
it to bms/{DEVICE_ID}/data using the SAME payload contract as the simulator:

{
  "timestamp": <ms>,
  "packs": [
    {
      "index": 1,
      "temperature": 27.0,
      "balancerConnected": true,
      "current": 1.23,          # + = discharge, - = charge
      "power": 15.6,
      "soc": 69,                # % from BMS coulomb counter (optional)
      "remainingCapacity": 20.7,# Ah = capacity * soc / 100 (optional)
      "capacity": 30.0,         # Ah, BMS capacity setting (optional)
      "balancing": false,       # balancer actively balancing now (optional)
      "cells": [{"index": 1, "voltage": 3.301}, ...]
    }
  ]
}

1 JK-BMS = 1 pack. Multiple packs = multiple serial ports (SERIAL_PORTS, comma-separated).
"""

import json
import logging
import os
import sys
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

import paho.mqtt.client as mqtt
import serial

from jkbms import JKBMS
from tft_ui import TFT_ENABLED, TFTUI

try:
    from rpi_ws281x import Color, PixelStrip, ws

    LED_LIB_AVAILABLE = True
except ImportError:
    LED_LIB_AVAILABLE = False


# ------------------------------------------------------------------ config

# Wajib diisi lewat environment (lihat publisher.env.example). Sengaja tanpa nilai default:
# repo ini publik, jadi alamat broker dan kredensial tidak boleh ada di kode.
def _require_env(*names: str) -> List[str]:
    values = [os.environ.get(n, "").strip() for n in names]
    missing = [n for n, v in zip(names, values) if not v]
    if missing:
        sys.exit(
            f"Environment wajib belum diisi: {', '.join(missing)}. "
            "Publisher berhenti. Lihat IoT/publisher.env.example."
        )
    return values


BROKER, USERNAME, PASSWORD, DEVICE_ID = _require_env(
    "MQTT_BROKER_HOST", "MQTT_USERNAME", "MQTT_PASSWORD", "DEVICE_ID"
)
PORT = int(os.environ.get("MQTT_BROKER_PORT", "1883"))
INTERVAL = int(
    os.environ.get("PUBLISH_INTERVAL", "10")
)  # seconds between MQTT publishes

SERIAL_PORTS = [
    p.strip()
    for p in os.environ.get("SERIAL_PORTS", "/dev/serial0").split(",")
    if p.strip()
]
BAUDRATE = int(os.environ.get("BMS_BAUDRATE", "115200"))
REQUEST_INTERVAL = float(os.environ.get("BMS_REQUEST_INTERVAL", "2"))
STALE_AFTER = float(
    os.environ.get("BMS_STALE_AFTER", str(max(3 * REQUEST_INTERVAL, 15)))
)
BMS_DEBUG = os.environ.get("BMS_DEBUG", "0") == "1"

# Konfigurasi LED RGB WS2812B pada GPIO 21
LED_PIN = int(os.environ.get("LED_GPIO_PIN", "21"))
LED_COUNT = int(os.environ.get("LED_COUNT", "1"))
LED_BRIGHTNESS = int(os.environ.get("LED_BRIGHTNESS", "128"))  # 0 - 255
CURRENT_DEADBAND = float(os.environ.get("CURRENT_DEADBAND", "0.2"))  # Ampere

# Ambang batas evaluasi status BMS (default cocok untuk LiFePO4 / Li-ion umum)
CELL_CRIT_MIN_V = float(os.environ.get("CELL_CRIT_MIN_V", "2.50"))
CELL_CRIT_MAX_V = float(os.environ.get("CELL_CRIT_MAX_V", "4.25"))
CELL_WARN_DELTA_V = float(os.environ.get("CELL_WARN_DELTA_V", "0.100"))  # 100 mV
TEMP_WARN_HIGH_C = float(os.environ.get("TEMP_WARN_HIGH_C", "45.0"))
TEMP_WARN_LOW_C = float(os.environ.get("TEMP_WARN_LOW_C", "0.0"))
TEMP_CRIT_HIGH_C = float(os.environ.get("TEMP_CRIT_HIGH_C", "65.0"))
SOC_WARN_LOW = int(os.environ.get("SOC_WARN_LOW", "20"))

TOPIC = f"bms/{DEVICE_ID}/data"

logging.basicConfig(
    level=logging.DEBUG if BMS_DEBUG else logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
log = logging.getLogger("publisher")

# ------------------------------------------------------------------ helpers


def _extract_active_flags(raw: Any) -> List[str]:
    """Ekstrak nama flag/alarm yang benar-benar aktif dari dict, list, str, atau int bitmask."""
    if not raw:
        return []
    if isinstance(raw, dict):
        return [str(k) for k, v in raw.items() if bool(v)]
    if isinstance(raw, (list, tuple, set)):
        return [str(item) for item in raw if item]
    if isinstance(raw, int):
        return [f"BITMASK_0x{raw:X}"] if raw != 0 else []
    if isinstance(raw, str):
        val = raw.strip()
        return [val] if val and val.lower() not in {"none", "ok", "normal", "0"} else []
    return []


def _collect_snapshot_flags(snap: Dict[str, Any]) -> Tuple[List[str], List[str]]:
    """Kumpulkan flag critical (termasuk protection) dan warning dari jkbms.py."""
    crit_keys = (
        "critical_fault",
        "critical_faults",
        "fault",
        "faults",
        "errors",
        "error",
        "protection",
        "protections",
        "alarms",
        "alarm",
        "alarm_flags",
    )
    warn_keys = ("warning", "warnings")

    criticals: List[str] = []
    warnings: List[str] = []

    for k in crit_keys:
        criticals.extend(_extract_active_flags(snap.get(k)))
    for k in warn_keys:
        warnings.extend(_extract_active_flags(snap.get(k)))

    return criticals, warnings


def _get_max_temp(snap: Dict[str, Any]) -> Optional[float]:
    """Ambil suhu tertinggi dari sensor baterai/box/MOSFET yang tersedia."""
    temps = []
    for key in ("battery_temp", "battery_temp_1", "battery_temp_2", "box_temp", "mos_temp"):
        val = snap.get(key)
        if isinstance(val, (int, float)):
            temps.append(float(val))
    return max(temps) if temps else None


# ------------------------------------------------------------------ RGB LED


class StatusLED:
    """Kontrol LED RGB WS2812B pada GPIO 21 dengan 5 urutan prioritas status BMS."""

    # Urutan prioritas (1 = tertinggi, 5 = terendah) sesuai 5 stage siklus
    PRIO_CRITICAL = 1     # Merah berkedip cepat
    PRIO_WARNING = 2      # Kuning berkedip
    PRIO_CHARGING = 3     # Biru
    PRIO_DISCHARGING = 4  # Ungu
    PRIO_BALANCING = 5    # Cyan (default saat tidak charging/discharging)

    # Konfigurasi tampilan tiap state: (Nama, (R, G, B), interval_kedip_detik) -> 0 = solid
    STATE_CONFIG: Dict[int, Tuple[str, Tuple[int, int, int], float]] = {
        PRIO_CRITICAL: ("CRITICAL", (255, 0, 0), 0.15),
        PRIO_WARNING: ("WARNING", (255, 180, 0), 0.50),
        PRIO_CHARGING: ("CHARGING", (0, 0, 255), 0.0),
        PRIO_DISCHARGING: ("DISCHARGING", (180, 0, 255), 0.0),
        PRIO_BALANCING: ("BALANCING", (0, 255, 255), 0.0),
    }

    def __init__(self, pin: int = 21, count: int = 1, brightness: int = 128):
        self.strip = None
        self._current_prio = self.PRIO_CRITICAL
        self._last_reason = ""
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._wake_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

        if not LED_LIB_AVAILABLE:
            log.warning("Library rpi_ws281x tidak ditemukan; LED RGB dinonaktifkan")
            return

        try:
            self.strip = PixelStrip(
                num=count,
                pin=pin,
                freq_hz=800000,
                dma=10,
                invert=False,
                brightness=brightness,
                channel=0,
                strip_type=ws.WS2811_STRIP_GRB,
            )
            self.strip.begin()
            self._thread = threading.Thread(target=self._worker, daemon=True)
            self._thread.start()
            log.info("StatusLED aktif di GPIO %d (%d LED)", pin, count)
        except Exception as exc:
            log.warning("Gagal inisialisasi LED di GPIO %d: %s", pin, exc)
            self.strip = None

    def _write_color(self, r: int, g: int, b: int):
        if not self.strip:
            return
        color = Color(r, g, b)
        for i in range(self.strip.numPixels()):
            self.strip.setPixelColor(i, color)
        self.strip.show()

    def _worker(self):
        """Loop background untuk merender warna solid maupun kedip secara presisi."""
        last_solid_prio = None
        blink_on = False

        while not self._stop_event.is_set():
            with self._lock:
                prio = self._current_prio

            _, (r, g, b), blink_interval = self.STATE_CONFIG[prio]

            if blink_interval > 0:
                blink_on = not blink_on
                if blink_on:
                    self._write_color(r, g, b)
                else:
                    self._write_color(0, 0, 0)
                last_solid_prio = None
                self._wake_event.wait(blink_interval)
                self._wake_event.clear()
            else:
                if prio != last_solid_prio:
                    self._write_color(r, g, b)
                    last_solid_prio = prio
                self._wake_event.wait(0.2)
                self._wake_event.clear()

    def set_priority_state(self, prio: int, reason: str = ""):
        with self._lock:
            if self._current_prio != prio or (reason and reason != self._last_reason):
                self._current_prio = prio
                self._last_reason = reason
                name = self.STATE_CONFIG[prio][0]
                suffix = f" ({reason})" if reason else ""
                log.info("LED Status -> [%d] %s%s", prio, name, suffix)
                self._wake_event.set()

    def _evaluate_single_snapshot(self, snap: Dict[str, Any]) -> Tuple[int, str]:
        """Menentukan prioritas LED (5 state) & alasan berdasarkan data asli JK-BMS."""
        cell_map = snap.get("cell_voltages") or {}
        cells = [float(v) for v in cell_map.values() if isinstance(v, (int, float))]
        min_v = min(cells) if cells else None
        max_v = max(cells) if cells else None
        delta_v = (max_v - min_v) if (min_v is not None and max_v is not None) else 0.0

        temp = _get_max_temp(snap)
        soc = snap.get("soc")
        current = float(snap.get("current") or 0.0)
        bal_current = float(snap.get("balance_current") or 0.0)
        balancing = bool(snap.get("balancing")) or abs(bal_current) > 0.01

        criticals, warnings = _collect_snapshot_flags(snap)

        # --- 1. Critical / Protection (Merah berkedip cepat) ---
        if criticals:
            return self.PRIO_CRITICAL, f"fault={','.join(criticals)}"
        if not cells:
            return self.PRIO_CRITICAL, "no_cell_data"
        if min_v is not None and min_v < CELL_CRIT_MIN_V:
            return self.PRIO_CRITICAL, f"min_cell={min_v:.3f}V"
        if max_v is not None and max_v > CELL_CRIT_MAX_V:
            return self.PRIO_CRITICAL, f"max_cell={max_v:.3f}V"
        if temp is not None and temp >= TEMP_CRIT_HIGH_C:
            return self.PRIO_CRITICAL, f"temp={temp:.1f}C"

        # --- 2. Warning (Kuning berkedip) ---
        if warnings:
            return self.PRIO_WARNING, f"warning={','.join(warnings)}"
        if soc is not None and soc <= SOC_WARN_LOW:
            return self.PRIO_WARNING, f"low_soc={soc}%"
        if delta_v >= CELL_WARN_DELTA_V:
            return self.PRIO_WARNING, f"delta_v={delta_v * 1000:.0f}mV"
        if temp is not None and (temp >= TEMP_WARN_HIGH_C or temp <= TEMP_WARN_LOW_C):
            return self.PRIO_WARNING, f"temp_warn={temp:.1f}C"

        # --- 3. Charging (Biru) ---
        if current < -CURRENT_DEADBAND:
            return self.PRIO_CHARGING, f"I={current:+.2f}A"

        # --- 4. Discharging (Ungu) ---
        if current > CURRENT_DEADBAND:
            return self.PRIO_DISCHARGING, f"I={current:+.2f}A"

        # --- 5. Balancing / Standby (Cyan) ---
        bal_tag = "active" if balancing else "standby"
        return self.PRIO_BALANCING, f"{bal_tag},delta={delta_v * 1000:.0f}mV"

    def update_from_snapshots(self, snapshots: List[Dict[str, Any]]):
        """Ambil prioritas tertinggi (angka terkecil) dari seluruh pack yang aktif."""
        if not snapshots:
            self.set_priority_state(self.PRIO_CRITICAL, "no_fresh_bms_data")
            return

        evaluated = [self._evaluate_single_snapshot(snap) for snap in snapshots]
        highest_prio, reason = min(evaluated, key=lambda item: item[0])
        self.set_priority_state(highest_prio, reason)

    def shutdown(self):
        """Matikan thread animasi dan matikan LED saat program berhenti."""
        self._stop_event.set()
        self._wake_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.0)
        self._write_color(0, 0, 0)


# ------------------------------------------------------------------ BMS side


class PackReader:
    """Wraps one JK-BMS on one serial port, with auto-reconnect."""

    RECONNECT_DELAY = 5.0

    def __init__(self, index: int, port: str):
        self.index = index
        self.port = port
        self.bms = JKBMS(
            port=port,
            baudrate=BAUDRATE,
            request_interval=REQUEST_INTERVAL,
            debug=BMS_DEBUG,
        )
        self.connected = False
        self.next_retry = 0.0
        self.latest: Optional[Dict[str, Any]] = None

    def _connect(self):
        try:
            self.bms.connect()
            self.connected = True
            log.info("Pack %d connected on %s", self.index, self.port)
        except (serial.SerialException, OSError) as exc:
            self.connected = False
            self.next_retry = time.monotonic() + self.RECONNECT_DELAY
            log.warning(
                "Pack %d: cannot open %s (%s); retry in %.0fs",
                self.index,
                self.port,
                exc,
                self.RECONNECT_DELAY,
            )

    def poll(self) -> bool:
        """Baca data dari UART. Mengembalikan True jika mendapat snapshot baru."""
        if not self.connected:
            if time.monotonic() >= self.next_retry:
                self._connect()
            return False
        try:
            snap = self.bms.read()
            if snap:
                self.latest = snap
                return True
        except (serial.SerialException, OSError) as exc:
            log.warning(
                "Pack %d: serial error on %s (%s); reconnecting",
                self.index,
                self.port,
                exc,
            )
            self.bms.close()
            self.connected = False
            self.next_retry = time.monotonic() + self.RECONNECT_DELAY
        return False

    def fresh_snapshot(self) -> Optional[Dict[str, Any]]:
        if not self.latest or not self.latest.get("valid"):
            return None
        if time.time() - (self.latest.get("timestamp") or 0) > STALE_AFTER:
            return None
        return self.latest

    def close(self):
        self.bms.close()


def to_pack_payload(index: int, snap: Dict[str, Any]) -> Dict[str, Any]:
    """Map a JK-BMS snapshot to the dashboard pack contract."""
    cells = [
        {"index": int(no), "voltage": round(v, 3)}
        for no, v in sorted(snap["cell_voltages"].items())
    ]
    current = snap.get("current") or 0.0
    pack_v = snap.get("voltage") or sum(c["voltage"] for c in cells)
    temp = snap.get("battery_temp")
    if temp is None:
        temp = snap.get("box_temp")

    soc = snap.get("soc")
    capacity = snap.get("capacity_ah") or snap.get("actual_capacity_ah")
    remaining = (
        round(capacity * soc / 100, 1)
        if capacity is not None and soc is not None
        else None
    )

    bal_current = float(snap.get("balance_current") or 0.0)
    balancing = bool(snap.get("balancing")) or abs(bal_current) > 0.01

    return {
        "index": index,
        "temperature": round(temp, 1) if temp is not None else None,
        "balancerConnected": True,
        "current": round(current, 2),
        "power": round(pack_v * current, 2),
        "soc": soc,
        "remainingCapacity": remaining,
        "capacity": float(capacity) if capacity is not None else None,
        "balancing": balancing,
        "cells": cells,
    }


# ------------------------------------------------------------------ MQTT side


def on_connect(client, userdata, flags, rc, *args):
    if rc == 0:
        log.info("[MQTT] Connected to %s:%d", BROKER, PORT)
    else:
        log.error("[MQTT] Connect failed rc=%s", rc)


def on_disconnect(client, userdata, *args):
    log.warning("[MQTT] Disconnected; paho will auto-reconnect")


def make_client() -> mqtt.Client:
    try:
        client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION1, client_id=f"bms-raspi-{DEVICE_ID}"
        )
    except AttributeError:
        client = mqtt.Client(client_id=f"bms-raspi-{DEVICE_ID}")
    client.username_pw_set(USERNAME, PASSWORD)
    client.on_connect = on_connect
    client.on_disconnect = on_disconnect
    client.reconnect_delay_set(min_delay=1, max_delay=30)
    return client


# ------------------------------------------------------------------ main loop


def main():
    led = StatusLED(pin=LED_PIN, count=LED_COUNT, brightness=LED_BRIGHTNESS)
    led.set_priority_state(StatusLED.PRIO_CRITICAL, "startup_waiting_bms")

    readers: List[PackReader] = [
        PackReader(i + 1, port) for i, port in enumerate(SERIAL_PORTS)
    ]

    # UI layar TFT + touch jalan di thread sendiri (halaman, swipe, screensaver)
    ui = TFTUI() if TFT_ENABLED else None
    if ui and ui.ok:
        ui.start()
    else:
        ui = None

    client = make_client()
    log.info(
        "[MQTT] %s:%d as %s -> %s (%d pack: %s)",
        BROKER,
        PORT,
        USERNAME,
        TOPIC,
        len(readers),
        ", ".join(SERIAL_PORTS),
    )

    # connect_async + loop_start: tidak crash kalau broker belum bisa dijangkau saat boot
    client.connect_async(BROKER, PORT, keepalive=60)
    client.loop_start()

    last_publish = 0.0
    try:
        while True:
            got_new_data = False
            for r in readers:
                if r.poll():
                    got_new_data = True

            # Update LED secara real-time setiap ada frame baru atau status koneksi berubah
            if not any(r.connected for r in readers):
                led.set_priority_state(StatusLED.PRIO_CRITICAL, "serial_disconnected")
            elif got_new_data:
                live_snaps = [
                    s for s in (r.fresh_snapshot() for r in readers) if s is not None
                ]
                led.update_from_snapshots(live_snaps)

            now = time.monotonic()
            if now - last_publish < INTERVAL:
                time.sleep(0.05)
                continue
            last_publish = now

            fresh_snaps = []
            packs = []
            for r in readers:
                snap = r.fresh_snapshot()
                if snap is None:
                    log.warning(
                        "Pack %d (%s): no fresh data, skipped this cycle",
                        r.index,
                        r.port,
                    )
                    continue
                fresh_snaps.append(snap)
                packs.append(to_pack_payload(r.index, snap))

            # Pastikan LED juga ter-update jika seluruh snapshot sudah stale
            led.update_from_snapshots(fresh_snaps)

            if not packs:
                log.warning("No pack data available; nothing published")
                if ui:
                    ui.set_error("No Pack Connected")
                continue

            if ui:
                active_alerts = []
                for s in fresh_snaps:
                    crit, _ = _collect_snapshot_flags(s)
                    active_alerts.extend(crit)
                if active_alerts:
                    ui.set_error(active_alerts[0])
                ui.set_packs(packs)

            payload = {"timestamp": int(time.time() * 1000), "packs": packs}
            msg = json.dumps(payload)
            info = client.publish(TOPIC, msg, qos=1)

            summary = " | ".join(
                f"P{pk['index']} {len(pk['cells'])}S SOC={pk['soc']}% I={pk['current']:+.2f}A T={pk['temperature']}°C "
                f"Δ={(max(c['voltage'] for c in pk['cells']) - min(c['voltage'] for c in pk['cells'])) * 1000:.0f}mV"
                for pk in packs
                if pk["cells"]
            )
            log.info("publish rc=%s %dB %s", info.rc, len(msg), summary)

    except KeyboardInterrupt:
        log.info("[SYSTEM] Stopping...")
    finally:
        led.shutdown()
        if ui:
            ui.stop()
        client.loop_stop()
        client.disconnect()
        for r in readers:
            r.close()


if __name__ == "__main__":
    main()