// Sumber tunggal derivasi statistik cell/pack (min, max, avg, delta, SoC estimasi).
// SEMUA tempat (gauge PackCard, analytics history, kartu fleet, digital twin) wajib pakai
// fungsi ini supaya angka tidak beda-beda (mis. delta 95 mV di gauge vs 100 mV di analytics).
// Ambang tegangan & kurva SoC per tipe baterai ada di lib/battery-thresholds.ts.
import { resolveBattery, socFromCellVoltage, type BatteryProfile } from "@/lib/battery-thresholds";

// SoC dianggap tidak andal (arus signifikan) di atas ambang ini — tegangan terbebani menyimpang
// dari OCV rest.
export const SOC_LOAD_THRESHOLD_A = 0.2;

export type CellReading = { index: number; voltage: number };

export type CellStats = {
  count: number;
  // Cell diurutkan numerik berdasarkan index (fix bug urutan 21,22,23,24,1,2...).
  sortedCells: CellReading[];
  packVoltage: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  // Delta selalu dalam milivolt, dibulatkan konsisten di satu tempat.
  deltaMv: number | null;
  minIndex: number | null;
  maxIndex: number | null;
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Derivasi dari satu snapshot cell (bukan deret waktu). Analytics pun memakai snapshot
// terbaru dari history lewat fungsi yang sama agar konsisten dengan gauge live.
export function deriveCellStats(cells: readonly CellReading[]): CellStats {
  const sortedCells = [...cells].sort((a, b) => a.index - b.index);
  const count = sortedCells.length;
  const packVoltage = sortedCells.reduce((sum, c) => sum + c.voltage, 0);

  if (count === 0) {
    return {
      count: 0,
      sortedCells,
      packVoltage: 0,
      min: null,
      max: null,
      avg: null,
      deltaMv: null,
      minIndex: null,
      maxIndex: null,
    };
  }

  let min = sortedCells[0].voltage;
  let max = sortedCells[0].voltage;
  let minIndex = sortedCells[0].index;
  let maxIndex = sortedCells[0].index;
  for (const cell of sortedCells) {
    if (cell.voltage < min) {
      min = cell.voltage;
      minIndex = cell.index;
    }
    if (cell.voltage > max) {
      max = cell.voltage;
      maxIndex = cell.index;
    }
  }
  const avg = packVoltage / count;
  // Dibulatkan ke integer mV di sumber tunggal ini.
  const deltaMv = Math.round((max - min) * 1000);

  return { count, sortedCells, packVoltage, min, max, avg, deltaMv, minIndex, maxIndex };
}

// Estimasi SoC pack (0–100) dari rata-rata tegangan cell via kurva tipe baterai. Null jika tak ada cell.
export function estimateSocPercent(packVoltage: number, cellCount: number, battery?: BatteryProfile | null): number | null {
  if (cellCount <= 0) return null;
  const avgCellV = packVoltage / cellCount;
  return clamp(socFromCellVoltage(avgCellV, resolveBattery(battery)), 0, 100);
}

// SoC andal hanya saat arus mendekati nol (rest). Di atas ambang, tandai "tidak andal".
export function isSocReliable(current: number | null | undefined): boolean {
  if (current == null) return true; // device lama tak kirim arus — anggap tak terbebani
  return Math.abs(current) <= SOC_LOAD_THRESHOLD_A;
}

// SoC dari coulomb counter BMS (nullable). NaN / di luar 0–100 / null / undefined = tidak ada (BUKAN 0).
export function bmsSocPercent(soc: number | null | undefined): number | null {
  if (soc == null || !Number.isFinite(soc) || soc < 0 || soc > 100) return null;
  return soc;
}

export type PackSoc = {
  /** SoC BMS (coulomb counter), null bila tidak dikirim. */
  bms: number | null;
  /** SoC estimasi voltage-based (selalu dihitung bila ada cell). */
  estimate: number | null;
  /** Nilai utama untuk tampilan: BMS bila ada, selain itu estimasi (perilaku lama). */
  primary: number | null;
  source: "bms" | "estimate" | null;
};

export function resolvePackSoc(
  bmsSoc: number | null | undefined,
  packVoltage: number,
  cellCount: number,
  battery?: BatteryProfile | null,
): PackSoc {
  const bms = bmsSocPercent(bmsSoc);
  const estimate = estimateSocPercent(packVoltage, cellCount, battery);
  if (bms != null) return { bms, estimate, primary: bms, source: "bms" };
  return { bms: null, estimate, primary: estimate, source: estimate != null ? "estimate" : null };
}

// "20.7 / 30.0 Ah". Null bila keduanya tidak ada; sisi yang hilang ditulis "—" (bukan 0).
export function formatCapacityAh(remaining: number | null | undefined, capacity: number | null | undefined): string | null {
  const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v >= 0;
  if (!ok(remaining) && !ok(capacity)) return null;
  return `${ok(remaining) ? remaining.toFixed(1) : "—"} / ${ok(capacity) ? capacity.toFixed(1) : "—"} Ah`;
}

export type BalancerState = "balancing" | "idle" | "unknown";

// balancerConnected = terhubung; balancing = sedang aktif. "Active" TIDAK boleh tampil bila balancing=false.
// balancing null/undefined (perangkat lama) -> "unknown": FE hanya menampilkan status koneksi.
export function balancerState(balancing: boolean | null | undefined): BalancerState {
  if (balancing == null) return "unknown";
  return balancing ? "balancing" : "idle";
}

// Deviasi tiap cell dari rata-rata pack, dalam mV. Dipakai diverging bar & digital twin.
export function cellDeviationsMv(
  cells: readonly CellReading[],
): { index: number; voltage: number; deviationMv: number }[] {
  const { avg, sortedCells } = deriveCellStats(cells);
  if (avg == null) return [];
  return sortedCells.map((c) => ({
    index: c.index,
    voltage: c.voltage,
    deviationMv: Math.round((c.voltage - avg) * 1000),
  }));
}

// Skala warna divergen deviasi (mV): biru = di bawah mean, merah = di atas mean, netral ~0.
// Lightness ikut berubah (bukan hue saja) demi aksesibilitas. Dipakai twin & mini cell-strip.
export function deviationColor(devMv: number, maxDev = 50): string {
  const t = Math.max(-1, Math.min(1, devMv / maxDev));
  const mag = Math.abs(t);
  const hue = t >= 0 ? 8 : 212; // merah vs biru
  const sat = 18 + mag * 62; // 18%..80%
  const light = 80 - mag * 34; // 80%..46%
  return `hsl(${hue} ${sat}% ${light}%)`;
}

// Arah arus: current negatif = charging (kontrak sensor ACS712). |I| ~ 0 dianggap idle.
export const CURRENT_IDLE_THRESHOLD_A = 0.05;

export type CurrentDirection = "charging" | "discharging" | "idle";

export function currentDirection(current: number | null | undefined): CurrentDirection {
  if (current == null) return "idle";
  if (Math.abs(current) < CURRENT_IDLE_THRESHOLD_A) return "idle";
  return current < 0 ? "charging" : "discharging";
}
