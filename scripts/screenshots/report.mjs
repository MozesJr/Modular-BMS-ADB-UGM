// Membuat docs/uji-blackbox/hasil.md dari hasil run terakhir (.uji-local/results.json).
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../sim/publisher.mjs";

const NAMES = {
  A1: "Registrasi akun baru", A2: "Registrasi email sudah terdaftar", A3: "Login valid", A4: "Login password salah", A5: "Login email tidak terdaftar", A6: "Login field kosong", A7: "Format email tidak valid", A8: "Akses dashboard tanpa login", A9: "Logout", A10: "Akses setelah logout (Back)", A11: "Auto logout 30 menit", A12: "Lupa password", A13: "Reset password", A14: "Tautan reset tidak valid",
  B1: "Daftar perangkat", B2: "Tambah perangkat", B3: "Device ID duplikat", B4: "Form perangkat kosong", B5: "Verifikasi perangkat oleh admin", B6: "Ubah data perangkat", B7: "Tambah kolaborator", B8: "Kolaborator email tidak terdaftar", B9: "Hak akses kolaborator", B10: "Hapus kolaborator", B11: "Akses perangkat tanpa hak", B12: "Hapus perangkat (konfirmasi)",
  C1: "Ringkasan perangkat", C2: "Update data realtime", C3: "Hierarki pack-cell", C4: "Jumlah pack/cell dinamis", C5: "Tegangan cell sesuai payload", C6: "Suhu pack", C7: "Arus & daya (charge/discharge)", C8: "SoC JK-BMS + estimasi", C9: "Kapasitas", C10: "Status balancer", C11: "Field opsional kosong", C12: "Perangkat offline", C13: "Payload rusak", C14: "Isolasi data antar pengguna", C15: "Koneksi ulang realtime",
  D1: "Grafik realtime tegangan cell", D2: "Grafik realtime suhu/arus/daya", D3: "Grafik histori bawaan", D4: "Preset rentang waktu", D5: "Rentang tanggal kustom", D6: "Batas maksimal rentang tanggal 30 hari", D7: "Rentang tanpa data", D8: "Filter pack", D9: "Tooltip", D10: "Legend show/hide", D11: "Histori sesuai DB",
  E1: "Lihat profil", E2: "Ubah profil", E3: "Ubah password", E4: "Ubah password, password lama salah", E5: "Konfirmasi password tidak cocok", E6: "Navigasi sidebar", E7: "Mode gelap/terang", E8: "Tampilan responsif mobile",
};

const results = JSON.parse(fs.readFileSync(path.join(ROOT, ".uji-local/results.json"), "utf8"));
const shots = fs.readdirSync(path.join(ROOT, "docs/uji-blackbox/screenshots"));
const count = (s) => Object.keys(NAMES).filter((id) => results[id]?.status === s).length;
const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(results.A1.at));

const retested = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(results.E8.at));

const rows = Object.entries(NAMES).map(([id, name]) => {
  const r = results[id] ?? { status: "Belum dijalankan", note: "" };
  const files = shots.filter((f) => f === `${id}.png` || f.startsWith(`${id}-`)).sort();
  const links = files.map((f) => `[${f.replace(".png", "")}](screenshots/${f})`).join(" ");
  return `| ${id} | ${name} | ${r.status} | ${r.note.replace(/\|/g, "\\|")} | ${links || "-"} |`;
});

const extra = fs.readFileSync(path.join(ROOT, "scripts/screenshots/report-notes.md"), "utf8");
fs.writeFileSync(
  path.join(ROOT, "docs/uji-blackbox/hasil.md"),
  `# Hasil Uji Fungsional Black Box — Dashboard GAMA BMS

Dijalankan di stack **lokal** (bukan gamabms.tech).

- Run awal: ${date} WIB, commit \`8d9b150\`.
- Uji ulang setelah perbaikan (A12–A14, D5–D7, E2, E8): terakhir ${retested} WIB, branch \`fix/uji-blackbox\`. Screenshot skenario lain berasal dari run awal.
- Regresi: seluruh 60 skenario dijalankan lagi pada commit \`${process.env.COMMIT ?? "?"}\` tanpa menimpa screenshot, hasilnya ${process.env.REGRESI ?? "?"}.

**Ringkasan:** ${count("Berhasil")} Berhasil, ${count("Gagal")} Gagal, ${count("Fitur tidak ada")} Fitur tidak ada (dari ${Object.keys(NAMES).length} skenario).

| ID | Skenario | Status | Catatan | Screenshot |
|---|---|---|---|---|
${rows.join("\n")}

${extra}`,
);
console.log("docs/uji-blackbox/hasil.md ditulis");
