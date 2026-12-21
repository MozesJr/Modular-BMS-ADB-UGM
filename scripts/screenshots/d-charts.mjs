import { BASE, newPage, shot, focus, annotate, textShot, check, sql, startPublisher } from "./lib.mjs";
import { idOf } from "./b-devices.mjs";

const UTAMA = "BMS-UJI-001";
const TITLE = "BMS Analytics & Telemetry History";

async function history(serial = UTAMA, onResponse) {
  const page = await newPage({ as: "pemilik" });
  if (onResponse) page.on("response", onResponse);
  await page.goto(`${BASE}/devices/${idOf(serial)}`);
  await page.getByText(TITLE).waitFor();
  return page;
}
const ready = async (page) => {
  await page.getByText("Temperature Trend per Pack").waitFor();
  await page.locator(".apexcharts-series path").first().waitFor();
  await page.waitForTimeout(1500);
};
// Memilih rentang di date picker lalu menutupnya (rentang diterapkan saat picker ditutup).
async function pickRange(page, from, to) {
  const calendar = page.locator(".flatpickr-calendar.open");
  const label = (d) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Jakarta" });
  const day = (d) => calendar.locator(`.flatpickr-day[aria-label="${label(d)}"]:not(.prevMonthDay):not(.nextMonthDay)`);
  const goTo = async (d, arrow) => {
    for (let i = 0; i < 12 && (await day(d).count()) === 0; i++) await calendar.locator(arrow).click();
    await day(d).click();
  };
  await page.getByPlaceholder("Pilih tanggal").click();
  await goTo(from, ".flatpickr-prev-month");
  await goTo(to, ".flatpickr-next-month");
  await calendar.waitFor({ state: "hidden" });
}
const daysAgo = (n) => new Date(Date.now() - n * 86400_000);
const top = (page) => focus(page.getByText(TITLE), 100);
const voltageChart = (page) => page.locator(".apexcharts-canvas").first();

export default {
  cases: [
    ["D1", async () => {
      const pub = await startPublisher({ device: UTAMA, interval: 2000 });
      try {
        const page = await history();
        await page.getByText("Cell Balance").first().waitFor();
        await page.waitForTimeout(3000);
        await focus(page.getByText("Cell Balance"), 330);
        const bars = () => page.locator("svg rect > title").allTextContents();
        const before = await bars();
        await shot(page, "D1-sebelum");
        await pub.setMutate((p) => p.packs.forEach((k) => (k.cells[2].voltage = 3.36)));
        await page.waitForTimeout(3000);
        const after = await bars();
        await shot(page, "D1");
        check(JSON.stringify(before) !== JSON.stringify(after), "grafik cell tidak berubah");
        return { note: "Grafik realtime berupa diagram batang deviasi per cell (bukan garis waktu); batang cell 3 naik setelah tegangannya diubah (D1-sebelum.png vs D1.png)." };
      } finally {
        await pub.stop();
      }
    }],
    ["D2", async () => {
      const pub = await startPublisher({ device: UTAMA, interval: 2000 });
      try {
        const page = await history();
        await page.getByText("Discharging").first().waitFor();
        await page.waitForTimeout(3000);
        await focus(page.getByText("Total Pack Voltage"), 300);
        await shot(page, "D2", { settle: 1500 });
        return { note: "Suhu, arus, dan daya realtime ditampilkan sebagai gauge nilai terkini; tidak ada grafik garis realtime (tren waktu hanya ada di histori)." };
      } finally {
        await pub.stop();
      }
    }],
    ["D3", async () => {
      const page = await history();
      await ready(page);
      await page.getByText("Agregasi 2m/bucket").waitFor();
      await top(page);
      await shot(page, "D3");
      return { note: "Rentang bawaan 24 jam, agregasi 2 menit." };
    }],
    ["D4", async () => {
      const page = await history();
      await ready(page);
      for (const [label, bucket, name] of [["6 Jam", "30s", "D4-6jam"], ["24 Jam", "2m", "D4-24jam"], ["7 Hari", "15m", "D4"]]) {
        await page.getByRole("button", { name: label }).click();
        await page.getByText(`Agregasi ${bucket}/bucket`).waitFor();
        await ready(page);
        await top(page);
        await shot(page, name);
      }
      return { note: "Preset 6 Jam, 24 Jam, 7 Hari berfungsi (D4-6jam, D4-24jam, D4 = 7 hari). Preset 1 jam tidak ada." };
    }],
    ["D5", async () => {
      const responses = [];
      const page = await history(UTAMA, async (r) => {
        if (r.url().includes("/history?") && r.url().includes("cells=1")) responses.push({ url: r.url(), body: await r.json().catch(() => null) });
      });
      await ready(page);
      await top(page);
      await shot(page, "D5-sebelum", { settle: 1000 });
      await pickRange(page, daysAgo(5), daysAgo(4));
      await page.getByText("Agregasi 15m/bucket").waitFor();
      await ready(page);
      const { url, body } = responses.at(-1);
      const query = new URL(url).searchParams;
      const from = query.get("from");
      const to = query.get("to");
      check(from && to, `request tidak membawa from/to: ${url}`);
      const times = body.packs.flatMap((p) => p.buckets.map((b) => Date.parse(b.t)));
      check(times.length > 0 && Math.min(...times) >= Date.parse(from) && Math.max(...times) <= Date.parse(to), "ada data di luar rentang yang dipilih");
      const pack = body.packs[0];
      const [dbMin, dbMax] = sql(`SELECT min(voltage), max(voltage) FROM "CellHistory" WHERE "deviceId"='${idOf(UTAMA)}' AND "packIndex"=${pack.index} AND "recordedAt" >= '${from}'::timestamp AND "recordedAt" <= '${to}'::timestamp`).split("|").map(Number);
      check(Math.min(...pack.buckets.map((b) => b.cellMin).filter((v) => v != null)) === dbMin && Math.max(...pack.buckets.map((b) => b.cellMax).filter((v) => v != null)) === dbMax, "min/max grafik berbeda dari database");
      await top(page);
      await shot(page, "D5", { settle: 1000 });
      await page.getByRole("button", { name: "24 Jam" }).click();
      await page.getByText("Agregasi 2m/bucket").waitFor();
      check(new URL(responses.at(-1).url).searchParams.get("hours") === "24", "preset tidak kembali ke ?hours=24");
      return { note: "Memilih dua hari memuat ulang grafik dengan data rentang itu saja (min/max sama dengan database); tombol preset mengembalikan tampilan (D5-sebelum.png vs D5.png)." };
    }],
    ["D6", async () => {
      const page = await history();
      await ready(page);
      await pickRange(page, daysAgo(45), daysAgo(0));
      await page.getByText("Rentang maksimal 30 hari").waitFor();
      await top(page);
      await shot(page, "D6", { settle: 1000 });
      return { note: "Rentang lebih dari 30 hari ditolak dengan pesan 'Rentang maksimal 30 hari'. Tanggal akhir sebelum tanggal awal tidak bisa terbentuk (picker mengurutkan sendiri) dan tanggal masa depan dinonaktifkan." };
    }],
    ["D7", async () => {
      const page = await history();
      await ready(page);
      await pickRange(page, daysAgo(20), daysAgo(18));
      await page.getByText("Belum ada riwayat data pada rentang waktu ini.").waitFor();
      await top(page);
      await shot(page, "D7", { settle: 1000 });
      return { note: "Rentang kustom sebelum ada data (sekitar 3 minggu lalu) menampilkan pesan kosong." };
    }],
    ["D8", async () => {
      const page = await history();
      await ready(page);
      await page.getByRole("button", { name: "Pack #2", exact: true }).click();
      await page.getByText("Daya & Arus — Pack #2").waitFor();
      await top(page);
      await shot(page, "D8");
      return { note: "Filter pack mengubah grafik tegangan, statistik, serta daya & arus; grafik suhu dan SoC selalu menampilkan semua pack." };
    }],
    ["D9", async () => {
      const page = await history();
      await ready(page);
      await focus(page.getByText("Cell Voltage Envelope"), 120);
      await page.waitForTimeout(2000);
      await voltageChart(page).waitFor();
      const box = await voltageChart(page).boundingBox();
      // Tooltip hilang sendiri saat kursor diam, jadi potret segera setelah kursor digerakkan.
      await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.45);
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45, { steps: 4 });
      await shot(page, "D9", { settle: 0 });
      check((await voltageChart(page).locator(".apexcharts-tooltip.apexcharts-active").count()) === 1, "tooltip tidak tampil saat gambar diambil");
    }],
    ["D10", async () => {
      const page = await history();
      await ready(page);
      await page.getByRole("button", { name: "Per-cell" }).click();
      await page.locator(".apexcharts-legend-series", { hasText: "Cell 8" }).first().waitFor();
      await focus(page.getByText("Cell Voltage Envelope"), 120);
      await shot(page, "D10-sebelum", { settle: 1500 });
      for (const cell of ["Cell 1", "Cell 2", "Cell 3"]) {
        await page.locator(".apexcharts-legend-series", { hasText: cell }).first().click();
        await page.waitForTimeout(500);
      }
      const hidden = await voltageChart(page).locator('.apexcharts-legend-series[data\\:collapsed="true"]').count();
      await shot(page, "D10", { settle: 1500 });
      check(hidden === 3, `seri tersembunyi ${hidden}, harusnya 3`);
      return { note: "Klik legend menyembunyikan Cell 1-3 (D10-sebelum.png vs D10.png)." };
    }],
    ["D11", async () => {
      let data;
      const page = await history(UTAMA, async (r) => {
        if (r.url().includes("/history?hours=24") && r.url().includes("cells=1")) data = await r.json().catch(() => data);
      });
      await ready(page);
      check(data, "respons histori tidak tertangkap");
      const id = idOf(UTAMA);
      const pack = data.packs[0];
      const picks = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => pack.buckets.filter((b) => b.cellAvg != null)[Math.floor(f * (pack.buckets.length - 1))]);
      const rows = picks.map((b) => {
        const window = `"deviceId"='${id}' AND "packIndex"=${pack.index} AND "recordedAt" >= '${b.t}'::timestamp AND "recordedAt" < '${b.t}'::timestamp + interval '${data.bucketSeconds} seconds'`;
        const [avg, min, max] = sql(`SELECT avg(voltage), min(voltage), max(voltage) FROM "CellHistory" WHERE ${window}`).split("|").map(Number);
        const ok = Math.abs(avg - b.cellAvg) < 1e-9 && min === b.cellMin && max === b.cellMax;
        return { ok, line: `${b.t}  API avg=${b.cellAvg.toFixed(4)} min=${b.cellMin.toFixed(3)} max=${b.cellMax.toFixed(3)} | DB avg=${avg.toFixed(4)} min=${min.toFixed(3)} max=${max.toFixed(3)}  ${ok ? "SAMA" : "BEDA"}` };
      });
      // Angka di kartu statistik = bucket terakhir tiap cell.
      const lastMax = Math.max(...pack.cells.map((c) => c.points.at(-1).vAvg)).toFixed(3);
      const shownMax = (await page.getByText("Max Cell Voltage").locator("..").textContent()).replace("Max Cell Voltage", "").trim();
      check(shownMax === `${lastMax} V`, `kartu 'Max Cell Voltage' ${shownMax}, data histori ${lastMax} V`);
      await top(page);
      await shot(page, "D11");
      await textShot("D11-db", `Histori 24 jam pack ${pack.index}: data yang diterima grafik vs query langsung ke PostgreSQL`, rows.map((r) => r.line).join("\n"));
      check(rows.every((r) => r.ok), "ada bucket yang berbeda dengan DB");
      return { note: "5 bucket sampel (avg/min/max) sama persis antara data grafik dan query PostgreSQL (D11-db.png)." };
    }],
  ],
};
