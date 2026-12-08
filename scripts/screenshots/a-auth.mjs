import { BASE, MAILPIT, USERS, PASSWORD, newPage, login, shot, annotate, check, sql, sleep, compose, waitHealthy, forgetSession } from "./lib.mjs";

const NEW_EMAIL = "baru@uji.local";
const NEW_PASSWORD = `${PASSWORD}-baru`;
let resetLink = null;

async function signUp(page, email, password) {
  await page.goto(`${BASE}/signup`);
  await page.getByPlaceholder("Enter your first name").fill("Akun");
  await page.getByPlaceholder("Enter your last name").fill("Baru");
  await page.getByPlaceholder("Enter your email").fill(email);
  await page.getByPlaceholder("Enter your password").fill(password);
  await page.locator('input[type="checkbox"]').check();
}
const onDashboard = (page) => page.waitForURL((u) => u.pathname === "/");
async function signOutViaMenu(page) {
  await page.locator("button.dropdown-toggle").filter({ has: page.getByRole("img", { name: "User" }) }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/signin/);
}
async function requestResetLink() {
  const res = await fetch(`${BASE}/api/auth/forgot-password`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: NEW_EMAIL }) });
  check(res.ok, `forgot-password HTTP ${res.status}`);
  return latestResetMail().then((m) => m.link);
}
async function latestResetMail() {
  let msg;
  for (let i = 0; i < 20 && !msg; i++) {
    await sleep(500);
    msg = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()).messages?.[0];
  }
  check(msg, "email reset tidak sampai di Mailpit");
  const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
  const link = full.Text.match(/http:\/\/localhost:3001\/reset-password\?token=[0-9a-f]+/)?.[0];
  check(link, "tautan reset tidak ditemukan di email");
  return { id: msg.ID, link };
}
async function submitReset(page, link, password) {
  await page.goto(link);
  await page.getByPlaceholder("Enter your new password").fill(password);
  await page.getByPlaceholder("Confirm your new password").fill(password);
  await page.getByRole("button", { name: "Reset Password" }).click();
}
async function expectText(page, text) {
  await page.getByText(text).first().waitFor();
}

export default {
  setup: async () => {
    sql(`DELETE FROM "User" WHERE email='${NEW_EMAIL}'`);
    compose(["restart", "backend"]); // reset pembatas laju (in-memory)
    await waitHealthy();
  },
  cases: [
    ["A1", async () => {
      const page = await newPage();
      await signUp(page, NEW_EMAIL, PASSWORD);
      await shot(page, "A1-form");
      await page.getByRole("button", { name: "Sign Up" }).click();
      await onDashboard(page);
      await page.getByText("Akun Baru").first().waitFor();
      check(sql(`SELECT count(*) FROM "User" WHERE email='${NEW_EMAIL}'`) === "1", "akun tidak tersimpan");
      await shot(page, "A1", { settle: 2000 });
      return { note: "Akun dibuat dan langsung masuk dashboard (A1-form.png = isian)." };
    }],
    ["A2", async () => {
      const page = await newPage();
      await signUp(page, USERS.pemilik, `${PASSWORD}-lain`);
      await page.getByRole("button", { name: "Sign Up" }).click();
      await page.waitForURL(/\/signin/);
      check(sql(`SELECT count(*) FROM "User" WHERE email='${USERS.pemilik}'`) === "1", "akun terduplikasi");
      await shot(page, "A2", { settle: 1500 });
      return { status: "Fitur tidak ada", note: "Tidak ada pesan 'email sudah terdaftar' (respons registrasi sengaja netral). Yang terjadi: diarahkan ke Sign In tanpa pesan, akun tidak terduplikasi." };
    }],
    ["A3", async () => {
      const page = await newPage();
      await login(page, USERS.pemilik);
      await onDashboard(page);
      await page.getByText("Pemilik Uji").first().waitFor();
      await shot(page, "A3", { settle: 2000 });
    }],
    ["A4", async () => {
      const page = await newPage();
      await login(page, USERS.pemilik, "password-salah-123");
      await expectText(page, "Email atau password salah.");
      await shot(page, "A4");
    }],
    ["A5", async () => {
      const page = await newPage();
      await login(page, "tidakada@uji.local", "password-apapun-123");
      await expectText(page, "Email atau password salah.");
      await shot(page, "A5");
      return { note: "Pesan sama dengan password salah (tidak membocorkan keberadaan akun)." };
    }],
    ["A6", async () => {
      const page = await newPage();
      await page.goto(`${BASE}/signin`);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expectText(page, "Email dan password wajib diisi.");
      await shot(page, "A6");
    }],
    ["A7", async () => {
      const page = await newPage();
      await login(page, "emailtanpaformat", "password-apapun-123");
      const message = await page.getByPlaceholder("info@gmail.com").evaluate((el) => el.validationMessage);
      check(message && page.url().includes("/signin"), "form dengan email tidak valid tidak ditahan");
      await shot(page, "A7");
      return { note: `Form ditahan validasi bawaan browser ("${message}"). Balon pesannya terlihat di gambar.` };
    }],
    ["A8", async () => {
      const page = await newPage();
      await page.goto(`${BASE}/devices`);
      await page.waitForURL(/\/signin/);
      await annotate(page, `Dibuka: ${BASE}/devices (tanpa login)\nURL akhir: ${page.url()}`);
      await shot(page, "A8");
      return { note: "Dialihkan ke halaman Sign In." };
    }],
    ["A9", async () => {
      const page = await newPage();
      await login(page, USERS.pemilik);
      await onDashboard(page);
      await page.getByText("Pemilik Uji").first().waitFor();
      await page.waitForTimeout(1500);
      await page.locator("button.dropdown-toggle").filter({ has: page.getByRole("img", { name: "User" }) }).click();
      await page.getByRole("button", { name: "Sign out" }).waitFor();
      await shot(page, "A9-menu");
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.waitForURL(/\/signin/);
      await shot(page, "A9", { settle: 1500 });
    }],
    ["A10", async () => {
      const page = await newPage();
      await login(page, USERS.pemilik);
      await onDashboard(page);
      await page.goto(`${BASE}/devices`);
      await expectText(page, "My BMS Devices");
      await signOutViaMenu(page);
      await page.goBack();
      await page.waitForTimeout(3000);
      const url = page.url();
      const leaked = await page.getByText("Baterai Uji Terverifikasi").first().isVisible().catch(() => false);
      await annotate(page, `Setelah logout lalu tombol Back.\nURL akhir: ${url}\nData perangkat terlihat: ${leaked ? "YA" : "tidak"}`);
      await shot(page, "A10");
      check(!leaked, `data perangkat masih tampil setelah Back (URL ${url})`);
      return { note: `Setelah Back, URL ${new URL(url).pathname}; data perangkat tidak tampil.` };
    }],
    ["A11", async () => {
      compose(["up", "-d", "backend"], { SESSION_IDLE_MINUTES: "3", SESSION_IDLE_WARNING_SECONDS: "30" });
      await waitHealthy();
      try {
        const page = await newPage();
        await login(page, USERS.pemilik);
        await onDashboard(page);
        await page.getByText("Sesi akan berakhir").waitFor({ timeout: 240_000 });
        await shot(page, "A11-peringatan");
        await page.waitForURL(/\/signin/, { timeout: 60_000 });
        await expectText(page, "Sesi berakhir karena tidak ada aktivitas.");
        await shot(page, "A11");
        return { note: "Diuji dengan override env lokal SESSION_IDLE_MINUTES=3 (peringatan 30 dtk; angka < 2 menit tidak dipakai karena klien men-throttle aktivitas per 60 dtk), bukan menunggu 30 menit. Mekanisme server dan klien sama; hanya angkanya yang dipendekkan. Default aplikasi 30 menit." };
      } finally {
        compose(["up", "-d", "backend"]);
        await waitHealthy();
        forgetSession("pemilik");
      }
    }],
    ["A12", async () => {
      if (sql(`SELECT count(*) FROM "User" WHERE email='${NEW_EMAIL}'`) === "0") {
        await fetch(`${BASE}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Akun Baru", email: NEW_EMAIL, password: PASSWORD }) });
      }
      await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
      const page = await newPage();
      await page.goto(`${BASE}/forgot-password`);
      await page.getByPlaceholder("info@gmail.com").fill(NEW_EMAIL);
      await page.getByRole("button", { name: "Kirim Link Reset" }).click();
      await expectText(page, "link reset password sudah dikirim");
      await shot(page, "A12");
      const mail = await latestResetMail();
      resetLink = mail.link;
      await page.goto(`${MAILPIT}/view/${mail.id}`);
      await page.getByText("Reset Password - Modular Universal BMS").first().waitFor();
      await shot(page, "A12-email", { settle: 1500 });
      return { note: "Email ditangkap Mailpit lokal (A12-email.png); tidak ada email asli terkirim." };
    }],
    ["A13", async () => {
      check(resetLink, "jalankan A12 dulu (butuh tautan reset)");
      const hash = () => sql(`SELECT "passwordHash" FROM "User" WHERE email='${NEW_EMAIL}'`);
      const before = hash();
      const page = await newPage();
      await page.goto(resetLink);
      await page.getByPlaceholder("Enter your new password").fill(NEW_PASSWORD);
      await page.getByPlaceholder("Confirm your new password").fill(NEW_PASSWORD);
      await shot(page, "A13-form");
      await page.getByRole("button", { name: "Reset Password" }).click();
      await expectText(page, "Password berhasil direset");
      await shot(page, "A13", { settle: 300 });
      check(hash() !== before, "password di database tidak berubah");
      await page.waitForURL(/\/signin/);
      const old = await newPage();
      await login(old, NEW_EMAIL, PASSWORD);
      await expectText(old, "Email atau password salah.");
      await login(page, NEW_EMAIL, NEW_PASSWORD);
      await onDashboard(page);
      await page.getByText("Akun Baru").first().waitFor();
      await shot(page, "A13-login", { settle: 2000 });
      return { note: "Password berubah: password baru bisa login (A13-login.png), password lama ditolak." };
    }],
    ["A14", async () => {
      check(resetLink, "jalankan A12 dan A13 dulu (butuh tautan yang sudah dipakai)");
      const message = "Token tidak valid atau sudah kedaluwarsa";
      const hash = () => sql(`SELECT "passwordHash" FROM "User" WHERE email='${NEW_EMAIL}'`);
      const before = hash();
      const rejected = async (link, name) => {
        const page = await newPage();
        await submitReset(page, link, `${NEW_PASSWORD}-lagi`);
        await expectText(page, message);
        await shot(page, name);
      };
      await rejected(resetLink, "A14");
      await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
      const expired = await requestResetLink();
      sql(`UPDATE "PasswordResetToken" SET "expiresAt"=(now() at time zone 'utc') - interval '1 minute' WHERE "usedAt" IS NULL AND "userId"=(SELECT id FROM "User" WHERE email='${NEW_EMAIL}')`);
      await rejected(expired, "A14-kedaluwarsa");
      await rejected(`${BASE}/reset-password?token=${"0".repeat(64)}`, "A14-token-salah");
      const bare = await newPage();
      await bare.goto(`${BASE}/reset-password`);
      await expectText(bare, "Link reset password tidak valid atau sudah kedaluwarsa.");
      await shot(bare, "A14-tanpa-token");
      check(hash() === before, "password berubah lewat tautan yang seharusnya ditolak");
      return { note: "Ditolak dengan pesan: tautan sudah dipakai (A14.png), kedaluwarsa (A14-kedaluwarsa.png, masa berlaku dimundurkan lewat SQL), token salah, dan tanpa token. Password tidak berubah." };
    }],
  ],
};
