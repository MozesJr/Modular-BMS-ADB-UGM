// Health score device 0–100 (komposit balance + suhu + freshness). Rumus transparan
// (ditampilkan di tooltip), bukan angka ajaib.
// Cap Kritis: cell di luar cellMinV/cellMaxV tipe baterai, atau delta di atas ambang imbalance kritis,
// membatasi skor ke CRITICAL_SCORE_CAP. Tetap berlaku saat offline, berdasarkan data terakhir yang diketahui: device
// yang putus saat kritis tidak boleh tampak lebih sehat daripada saat live (berbeda dari alarm telemetri).
// Warning tegangan (kuning) tidak memengaruhi skor.
import { deriveCellStats, clamp, type CellReading } from "@/lib/packMetrics";
import type { Freshness } from "@/lib/freshness";
import { ALERT_THRESHOLDS } from "@/lib/alertRules";
import { cellVoltageStatus, resolveBattery, type BatteryProfile } from "@/lib/battery-thresholds";

export const HEALTH_WEIGHTS = { balance: 0.4, temperature: 0.3, freshness: 0.3 } as const;

// Skor maksimum bila ada pelanggaran kritis (healthColor: < 50 = "Kritis").
export const CRITICAL_SCORE_CAP = 49;

export type HealthCapReason = "voltage" | "imbalance";

// Batas untuk sub-skor.
const BALANCE_ZERO_MV = 100; // delta >= 100 mV → skor balance 0
const TEMP_OK_MIN = 15;
const TEMP_OK_MAX = 35;
const TEMP_CRIT_LOW = 0;
const TEMP_CRIT_HIGH = 50;

export type HealthBreakdown = {
  score: number;
  balance: number;
  temperature: number | null;
  freshness: number;
  worstPackIndex: number | null;
  deltaMv: number | null;
  temp: number | null;
  // Pelanggaran kritis pada pack ini yang mengaktifkan cap; kosong bila tidak ada.
  capReasons: HealthCapReason[];
};

function balanceSubscore(deltaMv: number | null): number {
  if (deltaMv == null) return 100;
  return clamp(100 * (1 - deltaMv / BALANCE_ZERO_MV), 0, 100);
}

function temperatureSubscore(temp: number | null): number | null {
  if (temp == null) return null;
  if (temp >= TEMP_OK_MIN && temp <= TEMP_OK_MAX) return 100;
  if (temp < TEMP_OK_MIN) {
    return clamp(100 * ((temp - TEMP_CRIT_LOW) / (TEMP_OK_MIN - TEMP_CRIT_LOW)), 0, 100);
  }
  return clamp(100 * ((TEMP_CRIT_HIGH - temp) / (TEMP_CRIT_HIGH - TEMP_OK_MAX)), 0, 100);
}

function freshnessSubscore(f: Freshness): number {
  return f === "live" ? 100 : f === "stale" ? 50 : 0;
}

type PackForHealth = {
  index: number;
  temperature: number | null;
  cells: CellReading[];
};

// Skor device = pack terburuk (satu pack bermasalah menurunkan kesehatan sistem).
export function computeHealthScore(
  packs: PackForHealth[],
  freshness: Freshness,
  battery?: BatteryProfile | null,
): HealthBreakdown {
  const fresh = freshnessSubscore(freshness);
  const profile = resolveBattery(battery);

  if (packs.length === 0) {
    return {
      score: Math.round(fresh * HEALTH_WEIGHTS.freshness),
      balance: 0,
      temperature: null,
      freshness: fresh,
      worstPackIndex: null,
      deltaMv: null,
      temp: null,
      capReasons: [],
    };
  }

  let worst: HealthBreakdown | null = null;
  for (const pack of packs) {
    const stats = deriveCellStats(pack.cells);
    const bal = balanceSubscore(stats.deltaMv);
    const tempSub = temperatureSubscore(pack.temperature);
    // Bobot suhu di-redistribusi ke balance bila suhu tak tersedia.
    const score =
      tempSub == null
        ? Math.round(
            bal * (HEALTH_WEIGHTS.balance + HEALTH_WEIGHTS.temperature) + fresh * HEALTH_WEIGHTS.freshness,
          )
        : Math.round(
            bal * HEALTH_WEIGHTS.balance +
              tempSub * HEALTH_WEIGHTS.temperature +
              fresh * HEALTH_WEIGHTS.freshness,
          );

    const capReasons: HealthCapReason[] = [];
    const outOfRange = pack.cells.some((c) => {
      const status = cellVoltageStatus(c.voltage, profile);
      return status === "over" || status === "under";
    });
    if (outOfRange) capReasons.push("voltage");
    if (stats.deltaMv != null && stats.deltaMv > ALERT_THRESHOLDS.imbalanceCriticalMv) capReasons.push("imbalance");

    const candidate: HealthBreakdown = {
      score: clamp(score, 0, capReasons.length ? CRITICAL_SCORE_CAP : 100),
      balance: Math.round(bal),
      temperature: tempSub == null ? null : Math.round(tempSub),
      freshness: fresh,
      worstPackIndex: pack.index,
      deltaMv: stats.deltaMv,
      temp: pack.temperature,
      capReasons,
    };
    if (!worst || candidate.score < worst.score) worst = candidate;
  }

  return worst!;
}

export function healthColor(score: number): { text: string; ring: string; label: string } {
  if (score >= 80) return { text: "text-emerald-600 dark:text-emerald-400", ring: "#12b76a", label: "Sehat" };
  if (score >= 50) return { text: "text-amber-600 dark:text-amber-400", ring: "#f79009", label: "Perhatian" };
  return { text: "text-red-600 dark:text-red-400", ring: "#f04438", label: "Kritis" };
}

// Rumus untuk tooltip (transparan).
export function healthFormula(b: HealthBreakdown): string {
  const parts = [
    `balance ${b.balance} × 0.4`,
    b.temperature == null ? "suhu — (n/a, bobot ke balance)" : `suhu ${b.temperature} × 0.3`,
    `freshness ${b.freshness} × 0.3`,
  ];
  const rules =
    `Maks. ${CRITICAL_SCORE_CAP} bila ada cell di luar batas tegangan atau delta > ${ALERT_THRESHOLDS.imbalanceCriticalMv} mV (saat offline: dari data terakhir).`;
  const active = b.capReasons.map((r) => (r === "voltage" ? "tegangan cell di luar batas" : "imbalance kritis"));
  return `Skor ${b.score}/100 = ${parts.join(" + ")} (pack terburuk #${b.worstPackIndex ?? "—"}). ` +
    `Balance dari delta ${b.deltaMv ?? "—"} mV; suhu ${b.temp ?? "—"} °C. ${rules}` +
    (active.length ? ` Sedang dibatasi: ${active.join(" dan ")}.` : "");
}
