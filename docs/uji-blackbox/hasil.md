# Hasil Uji Fungsional Black Box — Dashboard GAMA BMS

Dijalankan di stack **lokal** (bukan gamabms.tech).

- Run awal: 8 Desember 2026 pukul 22.47 WIB, commit `8d9b150`.
- Uji ulang setelah perbaikan (A12–A14, D5–D7, E2, E8): terakhir 9 Desember 2026 pukul 01.06 WIB, branch `fix/uji-blackbox`. Screenshot skenario lain berasal dari run awal.
- Regresi: seluruh 60 skenario dijalankan lagi pada commit `ff79a14` tanpa menimpa screenshot, hasilnya 54 Berhasil, 0 Gagal, 6 Fitur tidak ada (uji login 8 dari 8 berhasil).

**Ringkasan:** 54 Berhasil, 0 Gagal, 6 Fitur tidak ada (dari 60 skenario).

| ID | Skenario | Status | Catatan | Screenshot |
|---|---|---|---|---|
| A1 | Registrasi akun baru | Berhasil | Akun dibuat dan langsung masuk dashboard (A1-form.png = isian). | [A1-form](screenshots/A1-form.png) [A1](screenshots/A1.png) |
| A2 | Registrasi email sudah terdaftar | Fitur tidak ada | Tidak ada pesan 'email sudah terdaftar' (respons registrasi sengaja netral). Yang terjadi: diarahkan ke Sign In tanpa pesan, akun tidak terduplikasi. | [A2](screenshots/A2.png) |
| A3 | Login valid | Berhasil |  | [A3](screenshots/A3.png) |
| A4 | Login password salah | Berhasil |  | [A4](screenshots/A4.png) |
| A5 | Login email tidak terdaftar | Berhasil | Pesan sama dengan password salah (tidak membocorkan keberadaan akun). | [A5](screenshots/A5.png) |
| A6 | Login field kosong | Berhasil |  | [A6](screenshots/A6.png) |
| A7 | Format email tidak valid | Berhasil | Form ditahan validasi bawaan browser ("Please include an '@' in the email address. 'emailtanpaformat' is missing an '@'."). Balon pesannya terlihat di gambar. | [A7](screenshots/A7.png) |
| A8 | Akses dashboard tanpa login | Berhasil | Dialihkan ke halaman Sign In. | [A8](screenshots/A8.png) |
| A9 | Logout | Berhasil |  | [A9-menu](screenshots/A9-menu.png) [A9](screenshots/A9.png) |
| A10 | Akses setelah logout (Back) | Berhasil | Setelah Back, URL /signin; data perangkat tidak tampil. | [A10](screenshots/A10.png) |
| A11 | Auto logout 30 menit | Berhasil | Diuji dengan override env lokal SESSION_IDLE_MINUTES=3 (peringatan 30 dtk; angka < 2 menit tidak dipakai karena klien men-throttle aktivitas per 60 dtk), bukan menunggu 30 menit. Mekanisme server dan klien sama; hanya angkanya yang dipendekkan. Default aplikasi 30 menit. | [A11-peringatan](screenshots/A11-peringatan.png) [A11](screenshots/A11.png) |
| A12 | Lupa password | Berhasil | Email ditangkap Mailpit lokal (A12-email.png); tidak ada email asli terkirim. | [A12-email](screenshots/A12-email.png) [A12](screenshots/A12.png) |
| A13 | Reset password | Berhasil | Password berubah: password baru bisa login (A13-login.png), password lama ditolak. | [A13-form](screenshots/A13-form.png) [A13-login](screenshots/A13-login.png) [A13](screenshots/A13.png) |
| A14 | Tautan reset tidak valid | Berhasil | Ditolak dengan pesan: tautan sudah dipakai (A14.png), kedaluwarsa (A14-kedaluwarsa.png, masa berlaku dimundurkan lewat SQL), token salah, dan tanpa token. Password tidak berubah. | [A14-kedaluwarsa](screenshots/A14-kedaluwarsa.png) [A14-tanpa-token](screenshots/A14-tanpa-token.png) [A14-token-salah](screenshots/A14-token-salah.png) [A14](screenshots/A14.png) |
| B1 | Daftar perangkat | Berhasil |  | [B1](screenshots/B1.png) |
| B2 | Tambah perangkat | Berhasil |  | [B2-form](screenshots/B2-form.png) [B2](screenshots/B2.png) |
| B3 | Device ID duplikat | Berhasil |  | [B3](screenshots/B3.png) |
| B4 | Form perangkat kosong | Berhasil |  | [B4](screenshots/B4.png) |
| B5 | Verifikasi perangkat oleh admin | Berhasil | Perangkat berubah menjadi Verified (status dikembalikan ke belum terverifikasi setelah uji). | [B5-dialog](screenshots/B5-dialog.png) [B5-sebelum](screenshots/B5-sebelum.png) [B5](screenshots/B5.png) |
| B6 | Ubah data perangkat | Fitur tidak ada | Dashboard tidak punya form ubah data perangkat (PATCH hanya ada di API v1 mobile). Tidak ada screenshot. | - |
| B7 | Tambah kolaborator | Berhasil |  | [B7](screenshots/B7.png) |
| B8 | Kolaborator email tidak terdaftar | Berhasil |  | [B8](screenshots/B8.png) |
| B9 | Hak akses kolaborator | Berhasil | Tombol undang/hapus anggota tidak tampil dan server menolak. Temuan: ikon 'Undang kolaborator' di header tetap tampil untuk kolaborator (B9-ditolak.png). Ubah/hapus perangkat memang tidak ada di dashboard. | [B9-ditolak](screenshots/B9-ditolak.png) [B9](screenshots/B9.png) |
| B10 | Hapus kolaborator | Berhasil |  | [B10-konfirmasi](screenshots/B10-konfirmasi.png) [B10](screenshots/B10.png) |
| B11 | Akses perangkat tanpa hak | Berhasil |  | [B11](screenshots/B11.png) |
| B12 | Hapus perangkat (konfirmasi) | Fitur tidak ada | Pemilik tidak bisa menghapus perangkat dari dashboard. Yang ada hanya admin 'Tolak' untuk perangkat pending, dengan dialog konfirmasi (B12-admin-tolak.png, dibatalkan). | [B12-admin-tolak](screenshots/B12-admin-tolak.png) |
| C1 | Ringkasan perangkat | Berhasil |  | [C1](screenshots/C1.png) |
| C2 | Update data realtime | Berhasil | Cell 1 berubah 3.300 V -> 3.350 V tanpa reload (C2-sebelum.png vs C2.png). | [C2-sebelum](screenshots/C2-sebelum.png) [C2](screenshots/C2.png) |
| C3 | Hierarki pack-cell | Berhasil | Perangkat -> 2 pack -> masing-masing 8 cell. | [C3](screenshots/C3.png) |
| C4 | Jumlah pack/cell dinamis | Berhasil | Perangkat kedua mengirim 1 pack x 4 cell (BMS-UJI-001 tetap 2 x 8, lihat C3). | [C4-cell](screenshots/C4-cell.png) [C4](screenshots/C4.png) |
| C5 | Tegangan cell sesuai payload | Berhasil | 16 nilai tegangan di layar sama persis dengan payload yang dikirim (3 desimal). | [C5](screenshots/C5.png) |
| C6 | Suhu pack | Berhasil | Pack 1 = 31.4°C, Pack 2 = 36.8°C sesuai payload. | [C6](screenshots/C6.png) |
| C7 | Arus & daya (charge/discharge) | Berhasil | +2.5 A tampil 'Discharging', -2.5 A tampil 'Charging'; gauge arus/daya menampilkan besaran tanpa tanda (C7-discharge.png, C7.png). | [C7-discharge](screenshots/C7-discharge.png) [C7](screenshots/C7.png) |
| C8 | SoC JK-BMS + estimasi | Berhasil |  | [C8](screenshots/C8.png) |
| C9 | Kapasitas | Berhasil | Sisa/total kapasitas tampil "20.1 / 30.0 Ah" sesuai payload. | [C9](screenshots/C9.png) |
| C10 | Status balancer | Berhasil | C10-on.png: Terhubung + Balancing; C10.png: Tidak terhubung + Idle. | [C10-on](screenshots/C10-on.png) [C10](screenshots/C10.png) |
| C11 | Field opsional kosong | Berhasil | Tanpa soc/kapasitas/balancing: tampil SoC estimasi, kapasitas dan chip balancing disembunyikan, tidak ada error. | [C11](screenshots/C11.png) |
| C12 | Perangkat offline | Berhasil | Publisher dihentikan: status 'Stale' setelah ~25 detik (C12-stale.png), 'Offline' setelah 5 menit (C12.png). Ditunggu sungguhan. | [C12-stale](screenshots/C12-stale.png) [C12](screenshots/C12.png) |
| C13 | Payload rusak | Berhasil | Dashboard tetap normal; backend mencatat mqtt.invalid_payload (reason=json), counter mqtt.invalid=6 (C13-log.png). | [C13-log](screenshots/C13-log.png) [C13](screenshots/C13.png) |
| C14 | Isolasi data antar pengguna | Berhasil | Daftar perangkat kosong dan WebSocket akun ini menerima 0 update. | [C14](screenshots/C14.png) |
| C15 | Koneksi ulang realtime | Berhasil | Offline: data berhenti dan status perangkat jadi 'Stale' (C15-offline.png). Online lagi: data mengalir kembali tanpa reload (C15.png). Temuan: indikator header tetap 'Live' selama offline. | [C15-offline](screenshots/C15-offline.png) [C15](screenshots/C15.png) |
| D1 | Grafik realtime tegangan cell | Berhasil | Grafik realtime berupa diagram batang deviasi per cell (bukan garis waktu); batang cell 3 naik setelah tegangannya diubah (D1-sebelum.png vs D1.png). | [D1-sebelum](screenshots/D1-sebelum.png) [D1](screenshots/D1.png) |
| D2 | Grafik realtime suhu/arus/daya | Berhasil | Suhu, arus, dan daya realtime ditampilkan sebagai gauge nilai terkini; tidak ada grafik garis realtime (tren waktu hanya ada di histori). | [D2](screenshots/D2.png) |
| D3 | Grafik histori bawaan | Berhasil | Rentang bawaan 24 jam, agregasi 2 menit. | [D3](screenshots/D3.png) |
| D4 | Preset rentang waktu | Berhasil | Preset 6 Jam, 24 Jam, 7 Hari berfungsi (D4-6jam, D4-24jam, D4 = 7 hari). Preset 1 jam tidak ada. | [D4-24jam](screenshots/D4-24jam.png) [D4-6jam](screenshots/D4-6jam.png) [D4](screenshots/D4.png) |
| D5 | Rentang tanggal kustom | Berhasil | Memilih dua hari memuat ulang grafik dengan data rentang itu saja (min/max sama dengan database); tombol preset mengembalikan tampilan (D5-sebelum.png vs D5.png). | [D5-sebelum](screenshots/D5-sebelum.png) [D5](screenshots/D5.png) |
| D6 | Batas maksimal rentang tanggal 30 hari | Berhasil | Rentang lebih dari 30 hari ditolak dengan pesan 'Rentang maksimal 30 hari'. Tanggal akhir sebelum tanggal awal tidak bisa terbentuk (picker mengurutkan sendiri) dan tanggal masa depan dinonaktifkan. | [D6](screenshots/D6.png) |
| D7 | Rentang tanpa data | Berhasil | Rentang kustom sebelum ada data (sekitar 3 minggu lalu) menampilkan pesan kosong. | [D7](screenshots/D7.png) |
| D8 | Filter pack | Berhasil | Filter pack mengubah grafik tegangan, statistik, serta daya & arus; grafik suhu dan SoC selalu menampilkan semua pack. | [D8](screenshots/D8.png) |
| D9 | Tooltip | Berhasil |  | [D9](screenshots/D9.png) |
| D10 | Legend show/hide | Berhasil | Klik legend menyembunyikan Cell 1-3 (D10-sebelum.png vs D10.png). | [D10-sebelum](screenshots/D10-sebelum.png) [D10](screenshots/D10.png) |
| D11 | Histori sesuai DB | Berhasil | 5 bucket sampel (avg/min/max) sama persis antara data grafik dan query PostgreSQL (D11-db.png). | [D11-db](screenshots/D11-db.png) [D11](screenshots/D11.png) |
| E1 | Lihat profil | Berhasil | Nama, email, dan peran sesuai akun. Kartu Address masih berisi data contoh bawaan template. | [E1](screenshots/E1.png) |
| E2 | Ubah profil | Berhasil | Nama tersimpan di database dan langsung tampil di header serta kartu profil tanpa muat ulang; tetap setelah muat ulang. Email dikunci (tidak bisa diubah). | [E2-form](screenshots/E2-form.png) [E2](screenshots/E2.png) |
| E3 | Ubah password | Fitur tidak ada | Halaman profil tidak punya fitur ubah password (satu-satunya jalur ganti password: reset lewat email). Tidak ada screenshot. | - |
| E4 | Ubah password, password lama salah | Fitur tidak ada | Halaman profil tidak punya fitur ubah password (satu-satunya jalur ganti password: reset lewat email). Tidak ada screenshot. | - |
| E5 | Konfirmasi password tidak cocok | Fitur tidak ada | Halaman profil tidak punya fitur ubah password (satu-satunya jalur ganti password: reset lewat email). Tidak ada screenshot. | - |
| E6 | Navigasi sidebar | Berhasil | Dashboard, My Devices, dan submenu Admin berpindah halaman dengan benar (akun admin). | [E6-devices](screenshots/E6-devices.png) [E6](screenshots/E6.png) |
| E7 | Mode gelap/terang | Berhasil | Beralih terang -> gelap dan tetap tersimpan setelah muat ulang (E7-terang.png, E7.png). | [E7-terang](screenshots/E7-terang.png) [E7](screenshots/E7.png) |
| E8 | Tampilan responsif mobile | Berhasil | Viewport mobile (iPhone 13, 390 px): tanpa scroll horizontal halaman, menu sidebar bisa dibuka. Logo header tampil. | [E8-dashboard](screenshots/E8-dashboard.png) [E8-menu](screenshots/E8-menu.png) [E8](screenshots/E8.png) |

## Perbaikan pada branch `fix/uji-blackbox`

Belum di-push dan belum di-deploy.

- **A13, A14:** tombol "Reset Password" kini mengirim form; token yang ditolak disertai tautan minta link baru.
- **D5 (juga D6, D7):** rentang tanggal kustom dikirim ke API histori, maksimal 30 hari.
- **E2:** "Save Changes" menyimpan nama lewat `PATCH /api/me` dan header langsung berubah. Email dikunci.
- **E8:** nama file logo disamakan dengan yang dipanggil kode, ukurannya dibatasi 40 px, dan menu sidebar mobile tidak lagi tertutup header.
- **Build:** Next dikunci ke 16.3.5 dan `FE/Dockerfile` memakai `npm ci` dari lockfile. Login 8 dari 8 berhasil pada image hasil Dockerfile itu.

## Temuan: gambar tidak dijawab server frontend (sudah diperbaiki)

- **Gejala:** foto avatar di header tampil sebagai lingkaran abu-abu; `/_next/image` untuk varian itu tidak pernah dijawab sampai container frontend di-restart. File aslinya tetap bisa diambil.
- **Kapan:** pertama teramati 9 Desember 2026 sekitar pukul 00.40 WIB, saat screenshot diambil ulang setelah image frontend dibangun ulang (halaman dibuka lalu ditutup berturut-turut).
- **Reproduksi:** pada server yang baru di-restart dan cache gambar kosong, satu request yang dibatalkan klien setelah 10 ms membuat varian itu macet (4 dari 4 percobaan; 2 ms: 1 dari 4; 25 dan 50 ms: 0 dari 4).
- **Dugaan penyebab:** Next 16.3.5 mengambil gambar internal memakai socket milik klien (`socket: _req.socket` di `image-optimizer.js`), sehingga respons internal tidak pernah selesai bila klien pergi. Disimpulkan dari kode, belum dilaporkan atau dikonfirmasi ke Next.
- **Perbaikan:** optimisasi gambar dimatikan (`images.unoptimized`) dan dua logo diperkecil ke 512 px. Setelahnya 480 request yang dibatalkan tidak membuat gambar macet.

## Temuan yang masih terbuka

1. Ikon "Undang kolaborator" tampil juga untuk kolaborator; server tetap menolak (B9).
2. Indikator realtime di header tetap "Live" saat jaringan klien putus (C15).
3. Teks halaman Verifikasi Device menyebut perangkat harus disetujui sebelum bisa menerima data MQTT, tetapi backend menerima data perangkat yang belum terverifikasi (terlihat pada C4).
4. Dialog konfirmasi admin menampilkan ID internal database, bukan nomor seri atau nama perangkat (B5-dialog, B12-admin-tolak).
5. Tooltip grafik histori hilang sendiri kurang dari satu detik saat kursor diam (D9). Diamati di Chromium otomatis; penyebabnya belum diselidiki.
6. Grafik histori dashboard hanya membaca data mentah. Bila retensi sudah menghapus data lebih tua dari 30 hari, rentang kustom setua itu tampil kosong walaupun agregatnya masih ada.
7. Daftar "Riwayat (rentang terpilih)" di Alarm & Event tidak mengikuti rentang yang dipilih di grafik histori.

## Cara uji khusus

- Kotak bergaris putus berlabel "Anotasi skrip uji" pada gambar bukan bagian aplikasi.
- **A11:** batas idle dipendekkan lewat env lokal (`SESSION_IDLE_MINUTES=3`, peringatan 30 detik).
- **A12–A14:** `smtp.gmail.com` di network Docker uji diarahkan ke Mailpit dengan sertifikat CA lokal. Kode aplikasi tidak diubah.
- **C13, D11:** gambar `C13-log` dan `D11-db` adalah teks log/query yang dirender, bukan tampilan aplikasi.

## Menjalankan ulang

```bash
scripts/uji/setup-local.sh
```

```bash
scripts/uji/compose.sh --profile tools build
```

```bash
scripts/uji/compose.sh up -d postgres-uji
```

```bash
scripts/uji/compose.sh --profile tools run --rm backend-migrate
```

```bash
scripts/uji/compose.sh up -d
```

```bash
scripts/uji/seed.sh
```

```bash
cd scripts && npm install && npx playwright install chromium && cd ..
```

```bash
node scripts/screenshots/run.mjs
```

```bash
COMMIT=$(git rev-parse --short HEAD) node scripts/screenshots/report.mjs
```

Publisher manual (mode: `normal`, `1x4`, `charging`, `no-optional`, `balancer-on`, `balancer-off`, `broken`, `stop`):

```bash
node scripts/sim/publisher.mjs normal --device BMS-UJI-001
```

Uji login berulang (restart backend dulu; batas aplikasi 10 login per akun per 15 menit):

```bash
node scripts/uji/login-8x.mjs
```

Regresi tanpa menimpa screenshot di `docs/`:

```bash
UJI_OUT=.uji-local/regresi node scripts/screenshots/run.mjs
```

Mematikan stack uji beserta datanya:

```bash
scripts/uji/compose.sh down -v
```
