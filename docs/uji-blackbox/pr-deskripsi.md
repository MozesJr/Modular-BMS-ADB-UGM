## fix: perbaikan hasil uji black box dashboard

### Perbaikan per commit

| Commit | Isi |
|---|---|
| `fdc11d4` | Reset password: tombol mengirim form; token ditolak disertai tautan minta link baru. |
| `8ff4015` | Histori: rentang tanggal kustom dikirim sebagai `from`/`to` ke `/api/devices/:id/history`, maksimal 30 hari. |
| `c6742f2` | Profil: `PATCH /api/me` baru; nama tersimpan dan langsung tampil di header. Email dikunci. |
| `644c5b5` | Logo: nama file disamakan dengan yang dipanggil kode (Linux membedakan huruf besar-kecil). |
| `4216241` | Build FE: Next dikunci 16.3.5, `FE/Dockerfile` memakai `npm ci` dari lockfile. |
| `ab9fef7` | Logo header mobile dikecilkan; sidebar terlipat memakai logo putih. |
| `78ca2c9` | Logo header mobile 40 px agar tinggi header tidak bertambah. |
| `9c5f80f` | Menu sidebar mobile tidak lagi tertutup header. |
| `ff79a14` | Gambar tidak lagi macet di `/_next/image` bila request dibatalkan: optimisasi gambar dimatikan, logo diperkecil ke 512 px. |
| commit terakhir | `test:` skrip uji black box lokal, laporan, dan screenshot. |

### Hasil uji (60 skenario, stack lokal)

| Berhasil | Gagal | Fitur tidak ada |
|---|---|---|
| 54 | 0 | 6 (A2, B6, B12, E3, E4, E5) |

- Sebelum perbaikan, A13, A14, D5, dan E2 gagal.
- D6 kini menguji batas maksimal rentang tanggal 30 hari.
- Regresi 60 skenario dan uji login 8 kali dijalankan pada `ff79a14`.
- Tes unit backend: 212 lulus, 41 dilewati (butuh database). Tes unit frontend: 74 lulus.

Rincian dan temuan yang masih terbuka: `docs/uji-blackbox/hasil.md`.

### Catatan deploy

- Build ulang **frontend dan backend**.
- **Tidak ada migrasi database.**
- Next dikunci ke **16.3.5** dan image FE dipasang dengan **`npm ci`**. Tanpa ini build mengambil 16.5.1, yang membuat halaman sering kosong setelah login.
