// Login berulang di konteks baru; berhasil bila isi dashboard benar-benar tampil (bukan halaman kosong).
//   node scripts/uji/login-8x.mjs [jumlah]
import { launch, shutdown, newPage, closeAll, login, waitHealthy, USERS } from "../screenshots/lib.mjs";

const total = Number(process.argv[2] ?? 8);
await waitHealthy();
await launch();
let ok = 0;
for (let i = 1; i <= total; i++) {
  const page = await newPage();
  try {
    await login(page, USERS.pemilik);
    await page.getByText("Fleet Overview").filter({ visible: true }).first().waitFor();
    await page.getByText("Pemilik Uji").first().waitFor();
    ok++;
    console.log(`login ${i}: berhasil`);
  } catch (err) {
    console.log(`login ${i}: GAGAL (${err.message.split("\n")[0]})`);
  }
  await closeAll();
}
await shutdown();
console.log(`${ok}/${total} berhasil`);
process.exit(ok === total ? 0 : 1);
