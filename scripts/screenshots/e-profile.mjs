import { BASE, newPage, shot, annotate, check, sql, startPublisher } from "./lib.mjs";
import { idOf } from "./b-devices.mjs";

async function profile() {
  const page = await newPage({ as: "pemilik" });
  await page.goto(`${BASE}/profile`);
  await page.getByText("Personal Information").first().waitFor();
  await page.getByText("pemilik@uji.local").first().waitFor();
  return page;
}
const noPasswordFeature = async () => {
  const page = await profile();
  check((await page.locator('input[type="password"]').count()) === 0 && (await page.getByText(/password/i).count()) === 0, "ternyata ada fitur password; periksa manual");
  return { status: "Fitur tidak ada", note: "Halaman profil tidak punya fitur ubah password (satu-satunya jalur ganti password: reset lewat email). Tidak ada screenshot." };
};

export default {
  cases: [
    ["E1", async () => {
      const page = await profile();
      await shot(page, "E1", { settle: 1500 });
      return { note: "Nama, email, dan peran sesuai akun. Kartu Address masih berisi data contoh bawaan template." };
    }],
    ["E2", async () => {
      const name = () => sql(`SELECT name FROM "User" WHERE email='pemilik@uji.local'`);
      const page = await profile();
      try {
        await page.getByRole("button", { name: "Edit" }).first().click();
        await page.getByText("Edit Personal Information").waitFor();
        await page.locator('input[name="name"]').fill("Nama Diubah Uji");
        await shot(page, "E2-form");
        await page.getByRole("button", { name: "Save Changes" }).click();
        await page.getByText("Edit Personal Information").waitFor({ state: "hidden" });
        await page.locator("header").getByText("Nama Diubah Uji").waitFor();
        check(name() === "Nama Diubah Uji", "nama di database tidak berubah");
        await shot(page, "E2", { settle: 1000 });
        await page.reload();
        await page.locator("header").getByText("Nama Diubah Uji").waitFor();
      } finally {
        sql(`UPDATE "User" SET name='Pemilik Uji' WHERE email='pemilik@uji.local'`);
      }
      return { note: "Nama tersimpan di database dan langsung tampil di header serta kartu profil tanpa muat ulang; tetap setelah muat ulang. Email dikunci (tidak bisa diubah)." };
    }],
    ["E3", noPasswordFeature],
    ["E4", noPasswordFeature],
    ["E5", noPasswordFeature],
    ["E6", async () => {
      const page = await newPage({ as: "admin" });
      await page.goto(BASE);
      const nav = page.locator("aside");
      await nav.getByRole("link", { name: "My Devices" }).click();
      await page.waitForURL(/\/devices$/);
      await page.getByText("My BMS Devices").waitFor();
      await shot(page, "E6-devices");
      await nav.getByRole("button", { name: "Admin" }).click();
      await nav.getByRole("link", { name: "Manajemen User" }).click();
      await page.waitForURL(/\/admin\/users/);
      await page.getByText("kolaborator@uji.local").first().waitFor();
      await shot(page, "E6", { settle: 1500 });
      await nav.getByRole("link", { name: "Dashboard" }).click();
      await page.waitForURL((u) => u.pathname === "/");
      return { note: "Dashboard, My Devices, dan submenu Admin berpindah halaman dengan benar (akun admin)." };
    }],
    ["E7", async () => {
      const page = await newPage({ as: "pemilik" });
      await page.goto(BASE);
      await page.getByText("Baterai Uji Terverifikasi").first().waitFor();
      const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
      const toggle = page.locator("header button:has(svg.dark\\:hidden)");
      if (await dark()) await toggle.click();
      await shot(page, "E7-terang", { settle: 2000 });
      await toggle.click();
      check(await dark(), "mode gelap tidak aktif");
      await shot(page, "E7", { settle: 1500 });
      await page.reload();
      await page.getByText("Baterai Uji Terverifikasi").first().waitFor();
      check(await dark(), "pilihan tema tidak tersimpan");
      return { note: "Beralih terang -> gelap dan tetap tersimpan setelah muat ulang (E7-terang.png, E7.png)." };
    }],
    ["E8", async () => {
      const pub = await startPublisher({ interval: 2000 });
      try {
        const page = await newPage({ as: "pemilik", mobile: true });
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        await page.goto(BASE);
        await page.getByText("Baterai Uji Terverifikasi").first().waitFor();
        await shot(page, "E8-dashboard", { settle: 3000 });
        const broken = await page.locator("header img").evaluateAll((imgs) => imgs.filter((i) => i.offsetParent && i.naturalWidth === 0).map((i) => i.getAttribute("src")));
        check(broken.length === 0, `gambar header rusak: ${broken.join(", ")}`);
        const o1 = await overflow();
        await page.goto(`${BASE}/devices/${idOf("BMS-UJI-001")}`);
        await page.getByText("Battery Packs Overview").waitFor();
        await shot(page, "E8", { settle: 3000 });
        const o2 = await overflow();
        await page.getByRole("button", { name: "Toggle Sidebar" }).click();
        await page.locator("aside").getByRole("link", { name: "My Devices" }).waitFor();
        await shot(page, "E8-menu");
        // Judul menu harus berada di bawah header, tidak tertutup.
        const title = await page.locator("aside").getByText("GAMA BMS").boundingBox();
        const header = await page.locator("header").boundingBox();
        check(title && title.y >= header.y + header.height, `judul menu tertutup header (judul y=${title?.y}, bawah header=${header.y + header.height})`);
        check(o1 <= 0 && o2 <= 0, `halaman bisa digeser horizontal (dashboard ${o1}px, detail ${o2}px)`);
        return { note: "Viewport mobile (iPhone 13, 390 px): tanpa scroll horizontal halaman, menu sidebar bisa dibuka. Logo header tampil." };
      } finally {
        await pub.stop();
      }
    }],
  ],
};
