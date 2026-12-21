// Publisher dummy untuk uji black box. HANYA ke broker lokal (127.0.0.1).
// Pemakaian:
//   node scripts/sim/publisher.mjs <mode> [--device BMS-UJI-001] [--interval 3000]
// Mode: normal | 1x4 | charging | no-optional | balancer-on | balancer-off | broken | stop
//   stop = hentikan publisher yang sedang jalan untuk device itu (uji offline).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mqtt from "mqtt";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MODES = ["normal", "1x4", "charging", "no-optional", "balancer-on", "balancer-off", "broken"];

export function localSecrets() {
  const text = fs.readFileSync(path.join(ROOT, ".uji-local/secrets.env"), "utf8");
  return Object.fromEntries(text.trim().split("\n").map((l) => l.split("=")));
}

const r = (v, d = 3) => Number(v.toFixed(d));
const wobble = (amp) => (Math.random() - 0.5) * 2 * amp;

// Format sama dengan BE/src/mqtt/schema.ts (BmsDevicePayloadSchema).
export function buildPayload(mode, tick = 0) {
  const packCount = mode === "1x4" ? 1 : 2;
  const cellCount = mode === "1x4" ? 4 : 8;
  const packs = [];
  for (let p = 1; p <= packCount; p++) {
    const charging = mode === "charging";
    const current = r((charging ? -2.6 : 2.4) + (p - 1) * 0.3 + wobble(0.15), 2);
    const cells = Array.from({ length: cellCount }, (_, i) => ({
      index: i + 1,
      voltage: r(3.3 + (p - 1) * 0.01 + i * 0.002 + wobble(0.001) + (tick % 2) * 0.001),
    }));
    const packV = cells.reduce((s, c) => s + c.voltage, 0);
    const pack = {
      index: p,
      temperature: r(29.5 + p + wobble(0.3), 1),
      balancerConnected: mode !== "balancer-off",
      current,
      power: r(packV * current, 2),
      soc: charging ? 72 : 68 - p,
      remainingCapacity: r(((charging ? 72 : 68 - p) * 30) / 100, 1),
      capacity: 30,
      balancing: mode === "balancer-on" || mode === "normal",
      cells,
    };
    if (mode === "balancer-off") pack.balancing = false;
    if (mode === "no-optional") {
      delete pack.soc;
      delete pack.remainingCapacity;
      delete pack.capacity;
      delete pack.balancing;
    }
    packs.push(pack);
  }
  return { timestamp: Date.now(), packs };
}

const withMutation = (payload, mutate) => (mutate?.(payload), payload);

export async function startPublisher({ device = "BMS-UJI-001", mode = "normal", interval = 3000, quiet = true, mutate } = {}) {
  if (!MODES.includes(mode)) throw new Error(`mode tidak dikenal: ${mode}`);
  const client = await mqtt.connectAsync("mqtt://127.0.0.1:11883", {
    username: "esp32_device",
    password: localSecrets().MQTT_DEVICE_PASSWORD,
  });
  const state = { mode, tick: 0, last: null, mutate };
  const publish = async () => {
    const body = state.mode === "broken" ? '{"timestamp": 1, "packs": [ {"index": 1, "cells": ' : JSON.stringify(withMutation(buildPayload(state.mode, state.tick++), state.mutate));
    state.last = body;
    await client.publishAsync(`bms/${device}/data`, body, { qos: 1 });
    if (!quiet) console.log(`[sim] ${state.mode} -> bms/${device}/data (${body.length} B)`);
  };
  await publish();
  const timer = setInterval(() => publish().catch((e) => console.error(e.message)), interval);
  return {
    get last() { return state.last; },
    setMode: async (m) => { state.mode = m; await publish(); },
    setMutate: async (fn) => { state.mutate = fn; await publish(); },
    stop: async () => { clearInterval(timer); await client.endAsync(); },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const mode = args[0] ?? "normal";
  const device = opt("--device", "BMS-UJI-001");
  const pidFile = path.join(ROOT, `.uji-local/sim-${device}.pid`);
  const killRunning = () => {
    try { process.kill(Number(fs.readFileSync(pidFile, "utf8")), "SIGTERM"); return true; } catch { return false; }
  };
  if (mode === "stop") {
    console.log(killRunning() ? `publisher ${device} dihentikan` : `tidak ada publisher ${device} yang jalan`);
    fs.rmSync(pidFile, { force: true });
  } else {
    killRunning();
    const pub = await startPublisher({ device, mode, interval: Number(opt("--interval", 3000)), quiet: false });
    fs.writeFileSync(pidFile, String(process.pid));
    const bye = async () => { await pub.stop(); process.exit(0); };
    process.on("SIGINT", bye);
    process.on("SIGTERM", bye);
  }
}
