// Menjalankan skenario uji black box dan menyimpan PNG + status.
//   node scripts/screenshots/run.mjs            semua grup (A B C D E)
//   node scripts/screenshots/run.mjs A C12      grup / ID tertentu
import fs from "node:fs";
import path from "node:path";
import { ROOT, OUT, launch, shutdown, closeAll, dumpFailure } from "./lib.mjs";
import auth from "./a-auth.mjs";
import devices from "./b-devices.mjs";
import realtime from "./c-realtime.mjs";
import charts from "./d-charts.mjs";
import profile from "./e-profile.mjs";

const RESULTS = process.env.UJI_OUT ? path.join(OUT, "results.json") : path.join(ROOT, ".uji-local/results.json");
const results = fs.existsSync(RESULTS) ? JSON.parse(fs.readFileSync(RESULTS, "utf8")) : {};
const wanted = process.argv.slice(2);
const selected = (id) => wanted.length === 0 || wanted.some((w) => id === w || (w.length === 1 && id.startsWith(w)));

fs.mkdirSync(OUT, { recursive: true });
await launch();
for (const suite of [auth, devices, realtime, charts, profile]) {
  const cases = suite.cases.filter(([id]) => selected(id));
  if (cases.length === 0) continue;
  await suite.setup?.();
  for (const [id, fn] of cases) {
    let result;
    try {
      result = (await fn()) ?? {};
      result = { status: "Berhasil", note: "", ...result };
    } catch (err) {
      await dumpFailure(path.join(ROOT, ".uji-local"), id);
      result = { status: "Gagal", note: `Pemeriksaan skrip gagal: ${String(err.message).split("\n").slice(0, 3).join(" ")}` };
    }
    await closeAll();
    results[id] = { ...result, at: new Date().toISOString() };
    fs.writeFileSync(RESULTS, JSON.stringify(results, null, 2));
    console.log(`${id.padEnd(4)} ${result.status.padEnd(16)} ${result.note}`);
  }
  await suite.teardown?.();
}
await shutdown();
process.exit(0);
