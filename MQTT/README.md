# MQTT/ — Broker Mosquitto

Broker milik repo ini (bagian dari root `docker-compose.yml`). Kontrak topik/payload: [`docs/MQTT-CONTRACT.md`](../docs/MQTT-CONTRACT.md).

```
MQTT/
├── Dockerfile                    # eclipse-mosquitto:2.0.22 (di-pin), config + ACL di-bake (owner mosquitto, 0600), HEALTHCHECK
├── docker-compose.yml            # service "mosquitto" (container bms-mqtt), TANPA port publik
├── docker-compose.public.yml     # override OPSIONAL: publish 1883 ke internet (sementara, untuk ESP32)
├── config/
│   ├── mosquitto.conf            # listener, auth, batas, persistence, log
│   └── acl_file                  # ACL per device + backend
├── secrets/                      # (gitignored) password_file — dibuat oleh init-passwd.sh
└── scripts/
    ├── init-passwd.sh            # membuat password_file tanpa menulis password ke repo
    ├── add-device-user.sh        # menambah user per device (tahap berikutnya)
    └── verify-broker.sh          # uji auth/ACL/batas pada broker SEKALI-PAKAI
```

## 1. Pertama kali

```bash
MQTT/scripts/init-passwd.sh                          # user default: backend_service
MQTT/scripts/add-device-user.sh <device_id> --generate   # satu akun per device
```
Password diminta lewat prompt tersembunyi (atau env `MQTT_PASSWORD_BACKEND_SERVICE`), minimal 12
karakter, di-hash oleh `mosquitto_passwd` di container sementara. Password **tidak** ditulis ke repo, tidak muncul di argumen proses
host, dan tidak dicetak. Hasil: `MQTT/secrets/password_file` (di-gitignore).

Di VPS (Linux) jalankan skrip dengan `sudo` supaya file menjadi milik uid `mosquitto` (1883) mode `0600`; tanpa root, skrip memakai
`0644` (isinya hash PBKDF2-SHA512) dan Mosquitto akan mencatat peringatan *world readable*.

Isi password backend juga ke `BE/.env.production` (`MQTT_USERNAME=backend_service`, `MQTT_PASSWORD`, `MQTT_BROKER_URL=mqtt://bms-mqtt:1883`).

**Bila Anda sebelumnya punya `MQTT/config/password_file`:** pindahkan ke `MQTT/secrets/password_file` (lokasi mount berubah).
Bila `password_file` hilang, broker **gagal start** dengan pesan `Unable to open pwfile` (bukan diam-diam membuat direktori seperti sebelumnya).
Kalau ada direktori bernama `password_file` (sisa perilaku lama Docker), hapus dengan `rmdir`.

## 2. Menjalankan & akses

```bash
docker compose up -d mosquitto            # dari root repo; hanya bisa dijangkau service di network bms-network
docker compose ps                         # STATUS harus healthy
```

| Mode | Perintah | Siapa yang bisa terhubung |
|---|---|---|
| **Internal (default)** | `docker compose up -d` | hanya container di `bms-network` (backend → `bms-mqtt:1883`) |
| **Publik sementara** | `docker compose -f docker-compose.yml -f MQTT/docker-compose.public.yml up -d` | siapa pun yang tahu host:1883 **dan** kredensial (ESP32) |

**Keputusan proyek:** ESP32 mencapai broker lewat port publik **1883 + ACL, sementara**. Konsekuensi: **tanpa TLS** — username/password
dan payload terkirim cleartext. Perlindungan yang ada: `allow_anonymous false`, ACL peran, batas ukuran/koneksi, batas auto-provision
di backend. **Cloudflare Tunnel tidak bisa dipakai untuk ESP32** (perangkat tidak menjalankan `cloudflared`; TCP mentah tanpa agen adalah
produk berbayar). Rekaman DNS broker harus *DNS only*, bukan *proxied*.

### Firewall
Docker mem-publish port lewat aturan iptables sendiri sehingga `ufw allow/deny` **tidak** memblokir port yang di-publish Docker.
Untuk membatasi ke IP device yang statis, pakai rantai `DOCKER-USER`, mis.:
```bash
sudo iptables -I DOCKER-USER -p tcp --dport 1883 ! -s <IP-device> -j DROP
```
(persisten lewat `iptables-persistent`/`netfilter-persistent`). Bila IP device dinamis, lewati langkah ini dan andalkan ACL + batas.

## 3. ACL

| User | Boleh | Ditolak |
|---|---|---|
| `<device_id>` (satu per device) | **menulis** `bms/<device_id>/data` | membaca apa pun; menulis data device lain atau topik lain |
| `backend_service` | **membaca** `bms/+/data` | menulis; membaca topik lain |
| `esp32_device` (transisi) | **menulis** `bms/+/data`, selama masih ada di `password_file` | membaca apa pun |
| selain itu | — | semua (default deny; anonim ditolak) |

Catatan perilaku Mosquitto: subscribe ke topik **tanpa** hak baca tetap dijawab SUBACK "granted"; ACL `read` ditegakkan saat
**pengiriman**. Publish ke topik tanpa hak tulis dibuang (klien MQTT v5 QoS 1 menerima "Not authorized").

ACL di-bake ke image: **mengubah `config/acl_file` = build ulang image** (`docker compose up -d --build mosquitto`).

### Rotasi: dari akun bersama ke akun per device
Runbook ini dijalankan operator di VPS (folder repo) dan di tiap Raspi.

> **Password lama (`esp32_device`) tetap berlaku sampai langkah 4 selesai.** Merge dan deploy saja tidak mencabutnya,
> jadi selesaikan rotasi secepatnya.

Device tidak terputus selain saat service-nya direstart di langkah 3.

**Langkah 1 — pastikan broker yang aktif** (sesudah perubahan ini di-merge dan deploy selesai):
- [ ] `docker ps --format '{{.Names}}\t{{.Ports}}' | grep -iE 'mqtt|mosquitto'` menunjukkan `bms-mqtt` memegang port 1883.
      Bila yang melayani device adalah broker lain (mis. `bms_mosquitto` milik project lain), **berhenti**: ACL ini belum berlaku di sana.

**Langkah 2 — VPS: satu akun per device** (ulangi `add-device-user.sh` untuk tiap device):
- [ ] Buat akun dan muat ulang broker:
  ```bash
  sudo MQTT/scripts/add-device-user.sh <device_id> --generate
  sudo docker compose kill -s SIGHUP mosquitto
  sudo cat MQTT/provisioning/<device_id>.credentials
  ```

**Langkah 3 — tiap Raspi** (`NAMA` = service publisher):
- [ ] Siapkan `/etc/gama-bms.env` (contoh: `IoT/publisher.env.example`; `MQTT_USERNAME` = `DEVICE_ID`):
  ```bash
  sudo touch /etc/gama-bms.env && sudo chmod 600 /etc/gama-bms.env && sudo nano /etc/gama-bms.env
  ```
- [ ] `sudo systemctl edit NAMA`, tambahkan:
  ```ini
  [Service]
  EnvironmentFile=/etc/gama-bms.env
  ```
- [ ] `sudo systemctl restart NAMA && journalctl -u NAMA -f` — pastikan muncul `publish rc=0` **dan** dashboard menerima data.
      (`rc=0` saja tidak membuktikan ACL: broker juga menerima lalu membuang publish yang tidak diizinkan.)

**Langkah 4 — VPS: matikan akun lama** (hanya setelah **semua** device pindah):
- [ ] ```bash
  sudo docker run --rm -v "$PWD/MQTT/secrets:/work" eclipse-mosquitto:2.0.22 mosquitto_passwd -D /work/password_file esp32_device
  sudo chown 1883:1883 MQTT/secrets/password_file && sudo chmod 0600 MQTT/secrets/password_file
  sudo docker compose kill -s SIGHUP mosquitto
  ```
- [ ] Semua device masih mengirim data ke dashboard.
- [ ] Hapus file kredensial sementara: `sudo rm MQTT/provisioning/*.credentials`
- [ ] Sesudahnya (perubahan repo): hapus blok `esp32_device` di `config/acl_file`.

## 4. Batas (config/mosquitto.conf)

| Opsi | Nilai | Alasan |
|---|---|---|
| `message_size_limit` | 65536 | sama dengan batas payload di kontrak MQTT |
| `max_connections` | 200 | melindungi dari banjir koneksi |
| `max_queued_messages` / `max_inflight_messages` | 20000 / 20 | membatasi memori per sesi; cukup untuk menampung replay publisher setelah putus lama |
| `max_keepalive` | 300 | klien MQTT 3.1.1 yang meminta keepalive > 300 dtk **ditolak** (`identifier rejected`) — diverifikasi |
| `persistent_client_expiration` | 7d | membuang sesi persisten yang tidak kembali |
| `allow_zero_length_clientid` | false | klien wajib mengirim client-id (ESP32 memang selalu mengirim) |
| `log_type` | error, warning, notice | tanpa level `information` yang sangat verbose |

**Untuk firmware:** keepalive ≤ 300 detik (umum 15–60), client-id tidak kosong, payload ≤ 64 KiB.

## 5. Verifikasi

```bash
MQTT/scripts/verify-broker.sh      # broker SEKALI-PAKAI di network Docker sementara; tidak menyentuh broker produksi
```
Memeriksa 20 hal: pembuatan password_file (hash, bukan plaintext), healthcheck, anonim/password salah ditolak, publish sah lolos dan
sampai ke backend, publish ke topik terlarang ditolak, backend tidak bisa publish, esp32 tidak menerima pesan, `$SYS` tertutup,
payload 60 KB lolos dan 70 KB tidak diteruskan, keepalive, proses bukan root, log startup bersih.

## 6. Publisher Raspberry Pi

`IoT/main.py` membaca konfigurasi **hanya** dari environment dan berhenti bila `MQTT_BROKER_HOST`, `MQTT_USERNAME`, `MQTT_PASSWORD`,
atau `DEVICE_ID` kosong. Lihat `IoT/publisher.env.example`; `MQTT_USERNAME` = `DEVICE_ID`.

## 7. Troubleshooting

| Gejala | Penyebab / tindakan |
|---|---|
| Container restart-loop, log `Unable to open pwfile` | `MQTT/secrets/password_file` belum ada → `MQTT/scripts/init-passwd.sh` |
| Log `Warning: ... world readable permissions` | file dibuat non-root; di VPS: `sudo chown 1883:1883 MQTT/secrets/password_file && sudo chmod 0600 ...` |
| Klien ditolak `not authorised` | user/password salah (cek `MQTT_USERNAME/PASSWORD`) |
| Klien ditolak `identifier rejected` | client-id kosong atau keepalive > 300 |
| Data tidak masuk padahal publish "berhasil" | topik/ACL: device hanya boleh `bms/{username}/data`; cek counter `mqtt.invalid*` di `/api/health` backend |

## 8. Follow-up (belum dikerjakan)

- [ ] **TLS 8883 dan tutup port 1883.** Selama 1883 publik, username, password, dan payload lewat internet tanpa enkripsi.
- [ ] **Pesan yang terbit saat backend restart masih hilang.** Subscriber memakai client-id acak dengan sesi bersih. Perlu
      sesi persisten untuk `backend_service` (client-id tetap, `clean_session=false`, QoS 1); periksa juga
      `max_queued_messages` dan `persistent_client_expiration`.
