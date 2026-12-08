import { BASE, USERS, newPage, shot, focus, annotate, check, sql, compose, waitHealthy } from "./lib.mjs";

export const idOf = (serial) => sql(`SELECT id FROM "Device" WHERE "serialNumber"='${serial}'`);
const NEW_SERIAL = "BMS-UJI-003";

async function openAddModal(page) {
  await page.goto(`${BASE}/devices`);
  await page.getByText("Baterai Uji Terverifikasi").first().waitFor();
  await page.getByRole("button", { name: "+ Tambah Device" }).first().click();
  await page.getByText("Registrasi Device Baru").waitFor();
}
async function openDevice(page, serial) {
  await page.goto(`${BASE}/devices/${idOf(serial)}`);
  await page.getByText("Collaborators Access").waitFor();
}
async function invite(page, email) {
  await page.getByRole("button", { name: "+ Undang Anggota" }).click();
  await page.getByPlaceholder("user@example.com").fill(email);
  await page.getByRole("button", { name: "Kirim Undangan" }).click();
}
// Bagian histori dimuat belakangan dan menggeser kartu, jadi tunggu dulu lalu gulir ke paling bawah.
async function showCollaborators(page) {
  await page.waitForTimeout(3000);
  await page.getByText("Collaborators Access").evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(800);
  const box = await page.getByText("Collaborators Access").boundingBox();
  check(box && box.y > 70 && box.y < 800, "kartu kolaborator tidak terlihat di layar");
}
const collaborators = (serial) =>
  sql(`SELECT u.email FROM "DeviceCollaborator" c JOIN "User" u ON u.id=c."userId" JOIN "Device" d ON d.id=c."deviceId" WHERE d."serialNumber"='${serial}' ORDER BY 1`);
async function ensureNewDevice() {
  if (idOf(NEW_SERIAL)) return;
  sql(`INSERT INTO "Device" (id,"serialNumber",name,"ownerId") SELECT 'uji-dev-003','${NEW_SERIAL}','Perangkat Uji Baru',id FROM "User" WHERE email='${USERS.pemilik}'`);
}

export default {
  setup: async () => {
    sql(`DELETE FROM "Device" WHERE "serialNumber"='${NEW_SERIAL}'`);
    sql(`UPDATE "Device" SET verified=false WHERE "serialNumber"='BMS-UJI-002'`);
    compose(["restart", "backend"]);
    await waitHealthy();
  },
  cases: [
    ["B1", async () => {
      const page = await newPage({ as: "pemilik" });
      await page.goto(`${BASE}/devices`);
      await page.getByText("Baterai Uji Terverifikasi").first().waitFor();
      await page.getByText("Baterai Uji Belum Verifikasi").first().waitFor();
      await shot(page, "B1", { settle: 2000 });
    }],
    ["B2", async () => {
      const page = await newPage({ as: "pemilik" });
      await openAddModal(page);
      await page.getByPlaceholder("mis. GAMA-BMS-002").fill(NEW_SERIAL);
      await page.getByPlaceholder("mis. Powerbank Server Utama").fill("Perangkat Uji Baru");
      await shot(page, "B2-form");
      await page.getByRole("button", { name: "Daftarkan Device" }).click();
      await page.getByText("Device ditambahkan").waitFor();
      await shot(page, "B2", { settle: 600 });
      check(idOf(NEW_SERIAL), "perangkat tidak tersimpan");
    }],
    ["B3", async () => {
      const page = await newPage({ as: "pemilik" });
      await openAddModal(page);
      await page.getByPlaceholder("mis. GAMA-BMS-002").fill("BMS-UJI-001");
      await page.getByRole("button", { name: "Daftarkan Device" }).click();
      await page.getByText("Device ID sudah terdaftar").first().waitFor();
      await shot(page, "B3");
    }],
    ["B4", async () => {
      const page = await newPage({ as: "pemilik" });
      await openAddModal(page);
      await page.getByRole("button", { name: "Daftarkan Device" }).click();
      await page.getByText("Device ID / Serial Number wajib diisi.").waitFor();
      await shot(page, "B4");
    }],
    ["B5", async () => {
      const page = await newPage({ as: "admin" });
      await page.goto(`${BASE}/admin/devices`);
      const row = page.locator("div.rounded-xl", { hasText: "BMS-UJI-002" }).last();
      await row.getByRole("button", { name: "Approve" }).waitFor();
      await shot(page, "B5-sebelum");
      await row.getByRole("button", { name: "Approve" }).click();
      await page.getByText("Device disetujui").waitFor();
      await shot(page, "B5-dialog", { settle: 600 });
      await page.getByText("Device disetujui").waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Verified", exact: true }).click();
      await page.locator("div.rounded-xl", { hasText: "BMS-UJI-002" }).last().waitFor();
      await shot(page, "B5", { settle: 1000 });
      check(sql(`SELECT verified FROM "Device" WHERE "serialNumber"='BMS-UJI-002'`) === "t", "status verified tidak berubah");
      sql(`UPDATE "Device" SET verified=false WHERE "serialNumber"='BMS-UJI-002'`);
      return { note: "Perangkat berubah menjadi Verified (status dikembalikan ke belum terverifikasi setelah uji)." };
    }],
    ["B6", async () => {
      const page = await newPage({ as: "pemilik" });
      await openDevice(page, "BMS-UJI-001");
      const n = await page.getByRole("button", { name: /ubah|edit|rename/i }).count();
      check(n === 0, "ternyata ada tombol ubah; periksa manual");
      return { status: "Fitur tidak ada", note: "Dashboard tidak punya form ubah data perangkat (PATCH hanya ada di API v1 mobile). Tidak ada screenshot." };
    }],
    ["B7", async () => {
      await ensureNewDevice();
      sql(`DELETE FROM "DeviceCollaborator" WHERE "deviceId"='${idOf(NEW_SERIAL)}'`);
      const page = await newPage({ as: "pemilik" });
      await openDevice(page, NEW_SERIAL);
      await invite(page, USERS.kolaborator);
      await page.getByText("Kolaborator ditambahkan").waitFor();
      await page.getByText("Kolaborator ditambahkan").waitFor({ state: "hidden" });
      await showCollaborators(page);
      await shot(page, "B7");
      check(collaborators(NEW_SERIAL) === USERS.kolaborator, "kolaborator tidak tersimpan");
    }],
    ["B8", async () => {
      const page = await newPage({ as: "pemilik" });
      await openDevice(page, "BMS-UJI-001");
      await invite(page, "tidakada@uji.local");
      await page.getByText("User dengan email tersebut tidak ditemukan").first().waitFor();
      await shot(page, "B8");
    }],
    ["B9", async () => {
      const page = await newPage({ as: "kolaborator" });
      await openDevice(page, "BMS-UJI-001");
      check((await page.getByRole("button", { name: "+ Undang Anggota" }).count()) === 0, "kolaborator melihat tombol undang");
      check((await page.getByRole("button", { name: "Hapus" }).count()) === 0, "kolaborator melihat tombol hapus");
      await showCollaborators(page);
      await shot(page, "B9");
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTitle("Undang kolaborator").click();
      await page.getByPlaceholder("user@example.com").fill(USERS.tanpaakses);
      await page.getByRole("button", { name: "Kirim Undangan" }).click();
      await page.getByText("Hanya owner device yang bisa menambah collaborator").first().waitFor();
      await shot(page, "B9-ditolak");
      check(collaborators("BMS-UJI-001") === USERS.kolaborator, "kolaborator berhasil mengubah akses");
      return { note: "Tombol undang/hapus anggota tidak tampil dan server menolak. Temuan: ikon 'Undang kolaborator' di header tetap tampil untuk kolaborator (B9-ditolak.png). Ubah/hapus perangkat memang tidak ada di dashboard." };
    }],
    ["B10", async () => {
      await ensureNewDevice();
      sql(`INSERT INTO "DeviceCollaborator" (id,"deviceId","userId") SELECT 'uji-kol-003','${idOf(NEW_SERIAL)}',id FROM "User" WHERE email='${USERS.kolaborator}' ON CONFLICT DO NOTHING`);
      const page = await newPage({ as: "pemilik" });
      await openDevice(page, NEW_SERIAL);
      await page.getByRole("button", { name: "Hapus", exact: true }).click();
      await page.getByText("Hapus kolaborator ini?").waitFor();
      await shot(page, "B10-konfirmasi");
      await page.getByRole("button", { name: "Ya, hapus" }).click();
      await page.getByText("Kolaborator dihapus").first().waitFor();
      await page.getByText("Kolaborator dihapus").first().waitFor({ state: "hidden" });
      await showCollaborators(page);
      await shot(page, "B10");
      check(collaborators(NEW_SERIAL) === "", "kolaborator masih ada");
    }],
    ["B11", async () => {
      const page = await newPage({ as: "tanpaakses" });
      await page.goto(`${BASE}/devices/${idOf("BMS-UJI-001")}`);
      await page.getByText("Device tidak ditemukan").waitFor();
      await shot(page, "B11");
    }],
    ["B12", async () => {
      const page = await newPage({ as: "pemilik" });
      await openDevice(page, "BMS-UJI-001");
      check((await page.getByRole("button", { name: /hapus (device|perangkat)/i }).count()) === 0, "ternyata ada tombol hapus perangkat");
      await ensureNewDevice();
      const admin = await newPage({ as: "admin" });
      await admin.goto(`${BASE}/admin/devices`);
      await admin.locator("div.rounded-xl", { hasText: NEW_SERIAL }).last().getByRole("button", { name: "Tolak" }).click();
      await admin.getByText("Tolak device ini?").waitFor();
      await shot(admin, "B12-admin-tolak");
      await admin.getByRole("button", { name: "Batal" }).click();
      return { status: "Fitur tidak ada", note: "Pemilik tidak bisa menghapus perangkat dari dashboard. Yang ada hanya admin 'Tolak' untuk perangkat pending, dengan dialog konfirmasi (B12-admin-tolak.png, dibatalkan)." };
    }],
  ],
};
