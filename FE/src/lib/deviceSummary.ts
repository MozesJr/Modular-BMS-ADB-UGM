// Ringkasan device (dipakai kartu Dashboard/My Devices, Fleet Pulse, Cell Wall, Needs Attention,
// Health Distribution, Live Event Feed) — SATU implementasi lewat getFreshness + resolveLastSeenMs
// + util derivasi/health/alarm bersama, supaya angka tidak beda-beda antar komponen.
import type { Device } from "@/types/device";
import { getFreshness, resolveLastSeenMs, hasNeverReportedData, type FreshnessResult } from "@/lib/freshness";
import { deriveCellStats, resolvePackSoc } from "@/lib/packMetrics";
import { computeHealthScore, type HealthBreakdown } from "@/lib/healthScore";
import { evaluateSnapshot, evaluateVoltageWarnings, type Alarm } from "@/lib/alertRules";

export type DeviceSummary = {
  freshness: FreshnessResult & { status: ReturnType<typeof getFreshness>["status"] };
  lastSeenMs: number | null;
  // true hanya bila device belum PERNAH kirim data sama sekali (beda dari sekadar offline).
  neverReported: boolean;
  packs: Device["packs"];
  snaps: { index: number; temperature: number | null; cells: { index: number; voltage: number }[] }[];
  health: HealthBreakdown;
  alarms: Alarm[];
  // Alarm nyata (bukan pseudo-alarm "offline") — dipakai KPI/badge supaya offline tidak
  // ikut terhitung sebagai "alarm aktif".
  realAlarms: Alarm[];
  // Peringatan kuning; tidak termasuk alarms/realAlarms.
  voltageWarnings: Alarm[];
  soc: number | null;
  // Asal angka `soc`: "bms" bila SEMUA pack punya SoC BMS; "estimate" bila hanya estimasi voltage; "mixed" bila campuran.
  socSource: "bms" | "estimate" | "mixed" | null;
  totalPower: number;
  cellCount: number;
  worstDelta: number;
};

export function deviceSummary(device: Device, nowMs: number): DeviceSummary {
  const lastSeenMs = resolveLastSeenMs(device);
  const freshness = getFreshness(lastSeenMs, nowMs);
  const neverReported = hasNeverReportedData(device);
  const packs = [...device.packs].sort((a, b) => a.index - b.index);
  const snaps = packs.map((p) => ({
    index: p.index,
    temperature: p.temperature,
    cells: p.cells.map((c) => ({ index: c.index, voltage: c.voltage })),
  }));
  const health = computeHealthScore(snaps, freshness.status, device.batteryType);
  const alarms = evaluateSnapshot(snaps, freshness.status, device.batteryType);
  const voltageWarnings = evaluateVoltageWarnings(snaps, freshness.status, device.batteryType);
  const realAlarms = alarms.filter((a) => a.rule !== "offline");

  // SoC device = rata-rata SoC per pack; per pack pakai SoC BMS bila ada, selain itu estimasi voltage (perilaku lama).
  const resolved = packs
    .map((p) => {
      const s = deriveCellStats(p.cells);
      return resolvePackSoc(p.soc, s.packVoltage, s.count, device.batteryType);
    })
    .filter((r) => r.primary != null);
  const soc = resolved.length ? resolved.reduce((a, r) => a + (r.primary as number), 0) / resolved.length : null;
  const bmsCount = resolved.filter((r) => r.source === "bms").length;
  const socSource: DeviceSummary["socSource"] =
    resolved.length === 0 ? null : bmsCount === resolved.length ? "bms" : bmsCount === 0 ? "estimate" : "mixed";

  // Total daya live (jumlah power pack; null diabaikan).
  const totalPower = packs.reduce((sum, p) => sum + (p.power ?? 0), 0);
  const cellCount = packs.reduce((sum, p) => sum + p.cells.length, 0);
  // Delta terburuk antar pack.
  const worstDelta = packs.reduce((mx, p) => {
    const d = deriveCellStats(p.cells).deltaMv;
    return d != null && d > mx ? d : mx;
  }, 0);

  return { freshness, lastSeenMs, neverReported, packs, snaps, health, alarms, realAlarms, voltageWarnings, soc, socSource, totalPower, cellCount, worstDelta };
}
