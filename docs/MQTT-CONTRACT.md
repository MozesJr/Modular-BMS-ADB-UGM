# Kontrak MQTT — Modular Universal BMS

Kontrak antara **firmware ESP32** dan **backend** (`BE/src/mqtt/`). Sumber kebenaran mesin-baca: skema zod di
[`BE/src/mqtt/schema.ts`](../BE/src/mqtt/schema.ts). JSON Schema hasil generate: [`mqtt-payload.schema.json`](./mqtt-payload.schema.json)
(`cd BE && npm run mqtt:schema`).

> **Aturan perubahan:** setiap perubahan pada dokumen atau skema ini adalah perubahan kontrak. Wajib: update dokumen +
> beri tahu tim firmware + cek dampak ke backend (`BE/`), web (`FE/`) dan aplikasi mobile (`mobile/`).

## 1. Topik

| Topik | Arah | QoS | Retained | Status |
|---|---|---|---|---|
| `bms/{device_id}/data` | device → broker → backend | 1 | tidak | **Aktif** |
| `bms/{device_id}/status` | device → broker → backend | 1 | **ya** (LWT `offline`) | **Rencana (B6)** — belum aktif; lihat §6 |

- `device_id` = `Device.serialNumber` di database. Regex: `^[A-Za-z0-9._-]{1,64}$` (tanpa `/`, `+`, `#`, spasi).
- Backend subscribe `bms/+/data` (QoS 1). Topik lain diabaikan.

## 2. Payload `bms/{device_id}/data`

JSON UTF-8, **maksimum 65.536 byte**. Field tak dikenal dibuang (tidak ditolak).

```json
{
  "timestamp": 1790000000000,
  "packs": [
    {
      "index": 0,
      "temperature": 27.5,
      "balancerConnected": true,
      "current": -1.25,
      "power": -67.3,
      "soc": 69,
      "remainingCapacity": 20.7,
      "capacity": 30.0,
      "balancing": false,
      "cells": [
        { "index": 0, "voltage": 3.31 },
        { "index": 1, "voltage": 3.32 }
      ]
    }
  ]
}
```

Contoh dari publisher JK-BMS (Raspberry Pi) — probe suhu NTC belum terpasang, jadi `temperature` bernilai `null`:

```json
{
  "timestamp": 1762243821485,
  "packs": [{
    "index": 1,
    "temperature": null,
    "balancerConnected": true,
    "current": 0.0,
    "power": 0.0,
    "soc": 69,
    "remainingCapacity": 20.7,
    "capacity": 30.0,
    "balancing": false,
    "cells": [{ "index": 1, "voltage": 3.294 }]
  }]
}
```

| Field | Tipe | Wajib | Satuan / aturan | Rentang diterima |
|---|---|:-:|---|---|
| `timestamp` | integer | ya | Unix epoch **milidetik** dari jam device (lihat §3) | 0 … 2^53−1 |
| `packs` | array | ya | 1 … 16 pack; `packs[].index` unik | — |
| `packs[].index` | integer | ya | indeks pack, mulai 0 | 0 … 63 |
| `packs[].temperature` | number \| null | tidak | **°C** (DS18B20). `null`/dihilangkan = tidak ada pembacaan. Nilai di luar rentang = **sensor fault** (diubah jadi `null`, pesan tetap diterima) | −60 … 150 |
| `packs[].balancerConnected` | boolean | ya | status active balancer EK-C8S5A | — |
| `packs[].current` | number | tidak | **A**; **negatif = charging, positif = discharging** (ACS712-05B). Boleh dihilangkan/`null` | −1000 … 1000 |
| `packs[].power` | number | tidak | **W** = tegangan pack × arus. Boleh dihilangkan/`null` | ±1.000.000 |
| `packs[].soc` | number \| null | tidak | **%** — State of Charge dari **coulomb counter BMS** (JK-BMS). Dihilangkan/`null` = perangkat tidak mengirim | 0 … 100 |
| `packs[].remainingCapacity` | number \| null | tidak | **Ah** — sisa kapasitas menurut BMS. Dihilangkan/`null` = tidak dikirim | 0 … 100.000 |
| `packs[].capacity` | number \| null | tidak | **Ah** — kapasitas total (setting BMS). Dihilangkan/`null` = tidak dikirim | 0 … 100.000 |
| `packs[].balancing` | boolean \| null | tidak | `true` = balancer **sedang aktif balancing saat ini**. Berbeda dari `balancerConnected` (hanya "terhubung"). Dihilangkan/`null` = tidak dikirim | — |
| `packs[].cells` | array | ya | 1 … 64 cell; `cells[].index` unik per pack | — |
| `packs[].cells[].index` | integer | ya | indeks cell, mulai 0 | 0 … 255 |
| `packs[].cells[].voltage` | number | ya | **V** (hasil kalibrasi voltage divider) | 0 … 10 |

**Field BMS opsional (`soc`, `remainingCapacity`, `capacity`, `balancing`).** Semuanya *optional* dan *nullable*: ESP32 lama dan
simulator yang tidak mengirimnya tetap valid. `null` diperlakukan sama dengan "tidak ada" — disimpan `NULL` di database dan
ditampilkan sebagai "tidak tersedia", **bukan 0** (SoC 0 % adalah nilai nyata yang berbeda). Nilai di luar rentang pada tabel
(mis. `soc: 101`, `capacity: -1`) atau tipe salah (mis. `soc: "69"`, `balancing: "yes"`) membuat **seluruh pesan ditolak**
(`mqtt.invalid.schema`), sama seperti field lain. Hubungan antarfield (mis. `remainingCapacity ≤ capacity`) tidak divalidasi.
Tidak ada SoH di payload.

Catatan semantik:
* `soc` berasal dari BMS (coulomb counter). UI menampilkannya sebagai **SoC (BMS)** dan tetap menampilkan estimasi voltage
  (kurva OCV LiFePO4, kurang akurat) hanya sebagai pembanding bila `soc` ada. Bila `soc` tidak ada, UI memakai estimasi saja.
* `balancerConnected` (wajib) = balancer terpasang/terhubung. `balancing` (opsional) = sedang menyeimbangkan sekarang. UI tidak
  boleh menampilkan "aktif" bila `balancing = false`.
* Pesan berikutnya yang tidak membawa field ini menimpa state terbaru menjadi `NULL` (tidak mempertahankan nilai lama yang basi).

**`temperature` boleh `null`.** Pada publisher JK-BMS (Raspberry Pi) probe suhu NTC bisa belum terpasang sehingga `temperature` dikirim
`null`. Ini kondisi normal, bukan error: pesan diterima, disimpan `NULL`, tidak menaikkan counter `mqtt.sensor_fault`. UI menampilkan
"N/A" dan aturan alarm suhu tidak aktif untuk `null`.

**Sensor suhu terputus / rusak (M0).** DS18B20 yang terlepas biasanya melapor −127 °C (dan 85 °C saat baru reset). Firmware boleh
mengirim nilai apa adanya *atau* mengirim `null`/menghilangkan field `temperature`. Backend memperlakukannya begini:

| Nilai `temperature` | Hasil |
|---|---|
| `null` atau field tidak ada | disimpan `NULL`, dianggap "tidak ada pembacaan" (bukan fault) |
| dalam [−60, 150] | disimpan apa adanya (termasuk 85 °C — nilai valid, tak bisa dibedakan dari pembacaan nyata) |
| di luar [−60, 150] (mis. −127) | **sensor fault**: disimpan `NULL`, counter `mqtt.sensor_fault` naik, log `mqtt.sensor_fault` (dibatasi 1/10 dtk/device) |
| bukan angka (mis. `"hot"`) | seluruh pesan **ditolak** (`mqtt.invalid.schema`) |

Tegangan cell, `balancerConnected`, arus, dan daya pada pesan yang sama **tetap disimpan**. FE/mobile menampilkan `null` sebagai
"sensor error" / "–".

## 3. Timestamp (semantik waktu)

Keputusan: **jam device tidak dipercaya penuh** (belum dipastikan firmware sinkron NTP/RTC).

1. Backend mencatat `receivedAt` = waktu server saat pesan diterima (UTC).
2. `recordedAt` (waktu yang dipakai untuk grafik/urutan):
   - jika `timestamp` paling lama **24 jam** di belakang dan paling jauh **5 menit** di depan `receivedAt` → `recordedAt = timestamp` (jam device). Ini mencakup pesan yang ditahan publisher selama koneksi putus;
   - selain itu (jam belum sinkron, `millis()` sejak boot, tahun 1970, jauh di masa depan) → `recordedAt = receivedAt`.
   - **Konsekuensi:** device yang jamnya tertinggal (< 24 jam) tercatat di waktu lampau. Device wajib sinkron NTP.
3. Semua API mengekspos waktu sebagai ISO-8601 UTC. `receivedAt` selalu tersedia; selisih `receivedAt − recordedAt` menunjukkan
   data buffer/jam menyimpang.

**Dampak firmware:** disarankan sinkron NTP saat boot dan mengirim `timestamp` = `time(NULL) * 1000`. Bila tidak bisa, kirim
`timestamp` apa adanya; backend menangani.

## 4. Perilaku backend (idempotensi, urutan, batas)

| Topik | Perilaku |
|---|---|
| Sensor fault | Suhu di luar rentang menjadi `null` + counter `mqtt.sensor_fault`; pesan tidak ditolak (lihat §2). |
| Validasi | Payload divalidasi zod. Yang gagal **dibuang** (tidak disimpan, tidak di-broadcast), dihitung di counter `mqtt.invalid*` dan dicatat sebagai log JSON `mqtt.invalid_payload` (dibatasi 1 log/10 dtk per device+alasan; isi payload tidak dicatat). |
| Auto-provision | Serial baru otomatis dibuat sebagai `Device` tanpa owner (`verified=false`), diklaim lewat aplikasi/web. **Dibatasi** `PROVISION_MAX_PER_HOUR` device baru per jam (default 20; `0` = auto-provision mati, hanya serial yang sudah didaftarkan yang diterima). Kelebihannya dibuang, counter `mqtt.provision_limited`, log `mqtt.provision_limited` (maks 1/30 dtk). Device yang sudah ada tidak terpengaruh. |
| Idempotensi | Riwayat unik per `(deviceId, packIndex, recordedAt)` (+ `cellIndex` untuk cell). Pesan duplikat (mis. redelivery QoS 1) diabaikan. **Batasan:** bila jam device di luar rentang §3 dan `recordedAt` diganti waktu server, redelivery mendapat `receivedAt` berbeda sehingga *bisa* tersimpan ganda. Mitigasi jangka panjang: field `seq` monotonik dari firmware (belum di kontrak). |
| Urutan | State "terbaru" (`Pack`/`Cell`) **tidak ditimpa** oleh pesan dengan `recordedAt` lebih lama dari yang sudah tersimpan, dan pesan itu **tidak di-broadcast** lewat WebSocket. Riwayat tetap menyimpan semuanya. |
| Backpressure | Antrean bounded per device (`INGEST_MAX_PER_DEVICE`, default 10000; total `INGEST_MAX_TOTAL`, 20000); bila penuh, pesan paling lama dibuang, dihitung `mqtt.dropped`, dan dicatat `ingest.dropped`. |
| Laju yang disarankan | ≥ 1 pesan/detik per device masih aman; default simulator 1 pesan/60 detik. |

## 5. Autentikasi, otorisasi & jaringan broker

Detail operasional: [`MQTT/README.md`](../MQTT/README.md). Ringkasan yang mempengaruhi firmware:

| Aspek | Aturan |
|---|---|
| Akses | Wajib username+password (`allow_anonymous false`). Satu akun per device, username = `device_id`. |
| ACL | device: **hanya menulis** `bms/<device_id>/data` miliknya, tidak boleh membaca. `backend_service`: hanya membaca `bms/+/data`. Selain itu ditolak. Akun bersama lama `esp32_device` berlaku sementara sampai dihapus (`MQTT/README.md` §Rotasi). |
| Client-id | **Wajib tidak kosong** (klien MQTT v5 tanpa `-i` mengirim id kosong dan ditolak). |
| Keepalive | **≤ 300 detik** (MQTT 3.1.1 dengan nilai lebih besar ditolak). Umum 15–60 dtk. |
| Ukuran pesan | ≤ 65.536 byte (broker membuang yang lebih besar; sama dengan batas backend). |
| Jaringan | Broker hanya di network internal Docker secara default. **Keputusan proyek:** ESP32 memakai **port publik 1883 + ACL, sementara** (override `MQTT/docker-compose.public.yml`), **tanpa TLS** (kredensial dan payload cleartext). Cloudflare Tunnel tidak bisa untuk ESP32. |
| Auto-provision | Dibatasi backend (`PROVISION_MAX_PER_HOUR`, lihat §4). |

**Rotasi ke akun per device:** ikuti runbook langkah 1–4 di [`MQTT/README.md`](../MQTT/README.md). Password akun lama tetap berlaku sampai langkah 4.

**Follow-up (belum aktif):**
- TLS 8883 dengan domain DNS-only, lalu tutup port 1883.
- Pesan yang terbit saat backend restart: sesi persisten untuk `backend_service` (`clean_session=false`).
- Topik `status` (§6) perlu baris ACL tambahan saat diaktifkan.

## 6. Rencana perubahan kontrak (belum aktif)

| Perubahan | Dampak |
|---|---|
| Topik `bms/{id}/status` retained + LWT `offline` (payload `{"state":"online"\|"offline"}`) | **firmware + mqtt + backend + mobile/FE** (indikator online/offline akurat) |
| Field opsional `seq` (integer naik monoton per boot) | firmware + backend (dedupe andal saat jam menyimpang) |
| Kredensial per device (ACL `%u`) lalu TLS 8883 | firmware (NVS + `WiFiClientSecure`) + mqtt + backend |

## 7. Ringkasan dampak perubahan pada Fase A

| Perubahan | Firmware | Backend | FE/Mobile |
|---|---|---|---|
| Payload invalid kini ditolak (ukuran, tipe, duplikat index, rentang selain suhu) | **Cek**: pesan yang dulu lolos bisa ditolak | ya | — |
| `temperature` boleh `null`; suhu di luar rentang → `null` (bukan tolak pesan) — **M0** | Boleh kirim `null` saat sensor terlepas; tidak wajib | ya | FE/mobile: tampilkan "sensor error"/"–" bila `null` (API: `temperature: number \| null`) |
| Semantik `timestamp` (§3) | Disarankan NTP | ya | Waktu ISO-8601 UTC dari API |
| Field opsional `soc`, `remainingCapacity`, `capacity`, `balancing` (coulomb counter BMS); `temperature` null untuk probe belum terpasang | Opsional — tidak wajib; publisher JK-BMS mengirimnya | ya (kolom nullable baru + migrasi `add_pack_soc_capacity_balancing`) | FE: "SoC (BMS)" + estimasi sebagai pembanding, kapasitas Ah, badge Balancing/Idle, suhu "N/A". API v1: `socPercent`, `remainingCapacityAh`, `capacityAh`, `balancing`; riwayat metric `soc` (%) |
| Batas 64 KiB / 16 pack / 64 cell | **Cek** | ya | — |
| ACL peran + client-id wajib + keepalive ≤ 300 dtk + batas auto-provision — **Fase M** | **Cek**: client-id tidak kosong, keepalive ≤ 300, publish hanya ke `bms/{id}/data\|status` | ya (`PROVISION_MAX_PER_HOUR`) | — |
