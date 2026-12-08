import { BASE, ROOT, newPage, shot, focus, annotate, textShot, check, sql, sleep, compose, waitHealthy, startPublisher } from "./lib.mjs";
import { idOf } from "./b-devices.mjs";

const UTAMA = "BMS-UJI-001";
const KEDUA = "BMS-UJI-002";
let pub;
const publish = async (opts) => {
  await pub?.stop();
  pub = await startPublisher({ device: UTAMA, interval: 2000, ...opts });
};

async function detail(as = "pemilik", serial = UTAMA) {
  const page = await newPage({ as });
  await page.goto(`${BASE}/devices/${idOf(serial)}`);
  await page.getByText("Battery Packs Overview").waitFor();
  await page.getByText("Pack #1").first().waitFor();
  await page.waitForTimeout(3500); // beberapa paket realtime masuk
  return page;
}
const packs = (page) => focus(page.getByText("Battery Packs Overview"), 90);
async function gridView(page) {
  for (const b of await page.getByRole("button", { name: "Grid", exact: true }).all()) await b.click();
}
const gridVoltages = (page) =>
  page.locator('div[title^="Cell "]').evaluateAll((els) => els.map((e) => Number(e.children[1].textContent)));
const card = (page, i = 0) => page.locator("div.space-y-5", { hasText: `Pack #${i + 1}` }).last();

export default {
  teardown: async () => { await pub?.stop(); pub = null; },
  cases: [
    ["C1", async () => {
      await publish({ mode: "normal" });
      const page = await newPage({ as: "pemilik" });
      await page.goto(BASE);
      await page.getByText("Baterai Uji Terverifikasi").first().waitFor();
      await shot(page, "C1", { settle: 4000 });
    }],
    ["C2", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      await gridView(page);
      await focus(page.getByText("Cell Balance"), 330);
      const before = await gridVoltages(page);
      await shot(page, "C2-sebelum");
      await pub.setMutate((p) => p.packs.forEach((k) => k.cells.forEach((c) => (c.voltage = Number((c.voltage + 0.05).toFixed(3))))));
      await page.waitForTimeout(3000);
      const after = await gridVoltages(page);
      await shot(page, "C2");
      check(after[0] - before[0] > 0.03, `nilai tidak berubah tanpa reload (${before[0]} -> ${after[0]})`);
      return { note: `Cell 1 berubah ${before[0].toFixed(3)} V -> ${after[0].toFixed(3)} V tanpa reload (C2-sebelum.png vs C2.png).` };
    }],
    ["C3", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      await page.getByText("Battery Packs Overview (2 Pack Active)").waitFor();
      await gridView(page);
      check((await gridVoltages(page)).length === 16, "jumlah cell tidak 16");
      await page.setViewportSize({ width: 1440, height: 900 });
      await focus(page.getByText("Cell Balance"), 420);
      await shot(page, "C3");
      return { note: "Perangkat -> 2 pack -> masing-masing 8 cell." };
    }],
    ["C4", async () => {
      await publish({ mode: "normal" });
      const one = await startPublisher({ device: KEDUA, mode: "1x4", interval: 2000 });
      try {
        const page = await detail("pemilik", KEDUA);
        await page.getByText("Battery Packs Overview (1 Pack Active)").waitFor();
        await gridView(page);
        check((await gridVoltages(page)).length === 4, "jumlah cell tidak 4");
        await packs(page);
        await shot(page, "C4");
        await focus(page.getByText("Cell Balance"), 420);
        await shot(page, "C4-cell");
        return { note: "Perangkat kedua mengirim 1 pack x 4 cell (BMS-UJI-001 tetap 2 x 8, lihat C3)." };
      } finally {
        await one.stop();
      }
    }],
    ["C5", async () => {
      const fixed = (p) => p.packs.forEach((k, i) => k.cells.forEach((c) => (c.voltage = Number((3.301 + i * 0.1 + (c.index - 1) * 0.003).toFixed(3)))));
      await publish({ mode: "normal", mutate: fixed });
      const page = await detail();
      await gridView(page);
      await page.waitForTimeout(2500);
      const sent = JSON.parse(pub.last).packs.flatMap((p) => p.cells.map((c) => c.voltage));
      const shown = await gridVoltages(page);
      await focus(page.getByText("Cell Balance"), 330);
      await annotate(page, JSON.parse(pub.last).packs.map((p) => `Payload pack ${p.index}: ${p.cells.map((c) => c.voltage.toFixed(3)).join("  ")}`).join("\n"));
      await shot(page, "C5");
      check(JSON.stringify(sent.map((v) => v.toFixed(3))) === JSON.stringify(shown.map((v) => v.toFixed(3))), `beda: kirim ${sent} tampil ${shown}`);
      return { note: "16 nilai tegangan di layar sama persis dengan payload yang dikirim (3 desimal)." };
    }],
    ["C6", async () => {
      await publish({ mode: "normal", mutate: (p) => { p.packs[0].temperature = 31.4; p.packs[1].temperature = 36.8; } });
      const page = await detail();
      await page.getByText("31.4°C").waitFor();
      await page.getByText("36.8°C").waitFor();
      await focus(page.getByText("31.4°C"), 450);
      await shot(page, "C6", { settle: 1500 });
      return { note: "Pack 1 = 31.4°C, Pack 2 = 36.8°C sesuai payload." };
    }],
    ["C7", async () => {
      const set = (current) => (p) => p.packs.forEach((k) => { k.current = current; k.power = Number((current * 26.4).toFixed(2)); });
      await publish({ mode: "normal", mutate: set(2.5) });
      const page = await detail();
      await page.getByText("Discharging").first().waitFor();
      await page.getByText("2.50A").first().waitFor();
      await packs(page);
      await shot(page, "C7-discharge", { settle: 1500 });
      await publish({ mode: "charging", mutate: set(-2.5) });
      await page.getByText("Charging", { exact: true }).first().waitFor();
      await page.waitForTimeout(2000);
      await shot(page, "C7", { settle: 1000 });
      return { note: "+2.5 A tampil 'Discharging', -2.5 A tampil 'Charging'; gauge arus/daya menampilkan besaran tanpa tanda (C7-discharge.png, C7.png)." };
    }],
    ["C8", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      await page.getByText("SoC (BMS)").first().waitFor();
      await page.getByText("SoC Estimasi (voltage-based)").first().waitFor();
      await packs(page);
      await shot(page, "C8", { settle: 1500 });
    }],
    ["C9", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      const { remainingCapacity, capacity } = JSON.parse(pub.last).packs[0];
      const text = `${remainingCapacity.toFixed(1)} / ${capacity.toFixed(1)} Ah`;
      await page.getByText(text).first().waitFor();
      await packs(page);
      await shot(page, "C9");
      return { note: `Sisa/total kapasitas tampil "${text}" sesuai payload.` };
    }],
    ["C10", async () => {
      await publish({ mode: "balancer-on" });
      const page = await detail();
      await page.getByText("Balancer: Terhubung").first().waitFor();
      await page.getByText("Balancing", { exact: true }).first().waitFor();
      await packs(page);
      await shot(page, "C10-on");
      await publish({ mode: "balancer-off" });
      await page.getByText("Balancer: Tidak terhubung").first().waitFor();
      await shot(page, "C10", { settle: 1500 });
      return { note: "C10-on.png: Terhubung + Balancing; C10.png: Tidak terhubung + Idle." };
    }],
    ["C11", async () => {
      await publish({ mode: "no-optional" });
      const page = await detail();
      await page.getByText("SoC · Estimasi (voltage-based)").first().waitFor();
      check((await page.getByText("SoC (BMS)", { exact: true }).count()) === 0, "label SoC BMS masih tampil");
      check((await page.getByText(/\/ 30\.0 Ah/).count()) === 0, "kapasitas masih tampil");
      check((await page.getByText(/^(Balancing|Idle)$/).and(page.locator("span.font-medium")).count()) === 0, "chip balancing masih tampil");
      await packs(page);
      await shot(page, "C11", { settle: 1500 });
      return { note: "Tanpa soc/kapasitas/balancing: tampil SoC estimasi, kapasitas dan chip balancing disembunyikan, tidak ada error." };
    }],
    ["C13", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      const since = new Date().toISOString();
      const bad = await startPublisher({ device: UTAMA, mode: "broken", interval: 1000 });
      await page.waitForTimeout(5000);
      await bad.stop();
      check(await page.getByText("Pack #1").first().isVisible(), "tampilan rusak");
      await page.getByText("Live", { exact: true }).first().waitFor();
      await packs(page);
      await shot(page, "C13");
      const log = compose(["logs", "--no-log-prefix", "--since", since, "backend"]).split("\n").filter((l) => l.includes("mqtt.invalid_payload"));
      check(log.length > 0, "tidak ada log mqtt.invalid_payload");
      await textShot("C13-log", "Log backend (docker compose logs backend) saat payload JSON rusak dikirim", log.join("\n"));
      const health = await (await fetch("http://localhost:4000/api/health")).json();
      return { note: `Dashboard tetap normal; backend mencatat mqtt.invalid_payload (reason=json), counter mqtt.invalid=${health.counters["mqtt.invalid"]} (C13-log.png).` };
    }],
    ["C14", async () => {
      await publish({ mode: "normal" });
      const page = await newPage({ as: "tanpaakses" });
      let updates = 0;
      page.on("websocket", (ws) => ws.on("framereceived", (f) => String(f.payload).includes("bms:update") && updates++));
      await page.goto(`${BASE}/devices`);
      await page.getByText("Belum ada device BMS terdaftar.").waitFor();
      await page.waitForTimeout(8000);
      await annotate(page, `Akun: tanpaakses@uji.local. Publisher BMS-UJI-001 aktif tiap 2 detik.\nPesan bms:update diterima WebSocket akun ini selama 8 detik: ${updates}`);
      await shot(page, "C14");
      check(updates === 0, `akun tanpa akses menerima ${updates} update`);
      return { note: "Daftar perangkat kosong dan WebSocket akun ini menerima 0 update." };
    }],
    ["C15", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      let frames = 0;
      page.on("websocket", (ws) => ws.on("framereceived", () => frames++));
      await page.reload();
      await page.getByText("Battery Packs Overview").waitFor();
      await page.waitForTimeout(4000);
      await page.context().setOffline(true);
      const atOffline = frames;
      await page.getByText("Stale", { exact: true }).first().waitFor({ timeout: 60_000 });
      const duringOffline = frames - atOffline;
      const indicator = await page.getByLabel(/Status koneksi|Realtime terputus/).getAttribute("aria-label");
      await shot(page, "C15-offline");
      await page.context().setOffline(false);
      await page.getByText("Live", { exact: true }).nth(1).waitFor({ timeout: 60_000 });
      await page.waitForTimeout(4000);
      await page.getByText(/last packet [0-5]s ago/).waitFor();
      await shot(page, "C15");
      check(duringOffline === 0 && frames > atOffline, `pesan selama offline ${duringOffline}, setelah online ${frames - atOffline}`);
      return { note: `Offline: data berhenti dan status perangkat jadi 'Stale' (C15-offline.png). Online lagi: data mengalir kembali tanpa reload (C15.png). Temuan: indikator header tetap '${indicator.replace("Status koneksi realtime: ", "")}' selama offline.` };
    }],
    ["C12", async () => {
      await publish({ mode: "normal" });
      const page = await detail();
      await pub.stop();
      pub = null;
      await page.getByText("Stale", { exact: true }).first().waitFor({ timeout: 60_000 });
      await packs(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, "C12-stale");
      await sleep(4 * 60_000);
      await page.mouse.click(5, 450); // aktivitas ringan agar sesi tidak idle
      await page.getByText("Offline", { exact: true }).first().waitFor({ timeout: 120_000 });
      await shot(page, "C12");
      return { note: "Publisher dihentikan: status 'Stale' setelah ~25 detik (C12-stale.png), 'Offline' setelah 5 menit (C12.png). Ditunggu sungguhan." };
    }],
  ],
};
