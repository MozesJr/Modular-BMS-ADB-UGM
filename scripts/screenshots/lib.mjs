// Alat bantu skrip screenshot uji black box. Hanya boleh bicara dengan stack LOKAL.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium, devices } from "playwright";
import { ROOT, localSecrets, startPublisher } from "../sim/publisher.mjs";

export { startPublisher, ROOT };
export const BASE = "http://localhost:3001";
export const MAILPIT = "http://localhost:8025";
// UJI_OUT: folder lain untuk uji regresi tanpa menimpa bukti di docs/.
export const OUT = process.env.UJI_OUT ? path.resolve(ROOT, process.env.UJI_OUT) : path.join(ROOT, "docs/uji-blackbox/screenshots");
export const PASSWORD = localSecrets().UJI_PASSWORD;
export const USERS = {
  pemilik: "pemilik@uji.local",
  kolaborator: "kolaborator@uji.local",
  tanpaakses: "tanpaakses@uji.local",
  admin: "admin@uji.local",
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function check(cond, message) {
  if (!cond) throw new Error(message);
}
export const sql = (query) =>
  execFileSync("docker", ["exec", "bms-uji-postgres", "psql", "-U", "bms_uji", "-d", "bms_uji", "-At", "-F", "|", "-c", query], { encoding: "utf8" }).trim();
export const compose = (args, env = {}) =>
  execFileSync(path.join(ROOT, "scripts/uji/compose.sh"), args, { encoding: "utf8", env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
export async function waitHealthy() {
  for (let i = 0; i < 60; i++) {
    try {
      const h = await (await fetch("http://localhost:4000/api/health")).json();
      if (h.status === "ok" && h.mqtt.connected) return;
    } catch {}
    await sleep(1000);
  }
  throw new Error("backend tidak sehat");
}

let browser;
const contexts = new Set();
const states = new Map();

export async function launch() {
  // Semua host selain localhost dibuat tidak bisa di-resolve: tidak mungkin menyentuh produksi.
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] });
}
export async function shutdown() {
  await browser?.close();
}

export async function newPage({ as, mobile = false } = {}) {
  const context = await browser.newContext({
    ...(mobile ? { ...devices["iPhone 13"], defaultBrowserType: undefined } : { viewport: { width: 1440, height: 900 } }),
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    ...(as ? { storageState: await sessionOf(as) } : {}),
  });
  context.setDefaultTimeout(15_000);
  contexts.add(context);
  return context.newPage();
}
export async function closeAll() {
  for (const c of contexts) await c.close().catch(() => {});
  contexts.clear();
}

export async function login(page, email, password = PASSWORD) {
  await page.goto(`${BASE}/signin`);
  await page.getByPlaceholder("info@gmail.com").fill(email);
  await page.getByPlaceholder("Enter your password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function sessionOf(who) {
  const cached = states.get(who);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.state;
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page, USERS[who]);
  await page.waitForURL((u) => !u.pathname.startsWith("/signin"));
  const state = await context.storageState();
  await context.close();
  states.set(who, { state, at: Date.now() });
  return state;
}
export async function dumpFailure(dir, id) {
  let i = 0;
  for (const c of contexts)
    for (const p of c.pages()) await p.screenshot({ path: path.join(dir, `FAIL-${id}-${i++}.png`) }).catch(() => {});
}
export const forgetSession = (who) => states.delete(who);

export async function shot(page, name, opts = {}) {
  await page.waitForTimeout(opts.settle ?? 800);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
}
// Gulir sehingga elemen berada tepat di bawah header.
export async function focus(locator, offset = 100) {
  await locator.first().waitFor();
  await locator.first().evaluate((el, off) => {
    el.scrollIntoView({ block: "start" });
    window.scrollBy(0, -off);
  }, offset);
  await locator.page().waitForTimeout(500);
}
// Kotak anotasi yang jelas-jelas BUKAN bagian aplikasi (mis. untuk pesan bawaan browser yang tidak ikut terekam).
export async function annotate(page, text) {
  await page.evaluate((t) => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:16px;bottom:16px;max-width:640px;z-index:2147483647;background:#fffbe6;color:#111;border:2px dashed #b45309;border-radius:8px;padding:10px 14px;font:13px/1.5 monospace;white-space:pre-wrap";
    box.textContent = `[Anotasi skrip uji, bukan bagian aplikasi]\n${t}`;
    document.body.appendChild(box);
  }, text);
}
// Teks (log backend / hasil query) dirender jadi gambar.
export async function textShot(name, title, body) {
  const page = await newPage();
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  await page.setContent(`<body style="margin:0;padding:32px;background:#0f172a;color:#e2e8f0;font:14px/1.6 ui-monospace,Menlo,monospace">
    <h2 style="font:600 18px system-ui;color:#fff;margin:0 0 16px">${esc(title)}</h2><pre style="white-space:pre-wrap;word-break:break-all;margin:0">${esc(body)}</pre></body>`);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
}
export const exists = (p) => fs.existsSync(p);
