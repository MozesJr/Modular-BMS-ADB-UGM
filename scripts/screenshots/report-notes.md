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
