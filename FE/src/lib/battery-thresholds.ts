// Sumber tunggal ambang tegangan cell, nominal, dan estimasi SoC — berasal dari tipe baterai device.
// Device tanpa tipe (batteryType null) memakai fallback LiFePO4 (perilaku sebelum ada tipe baterai).
//
// TODO: ambang imbalance (20/50 mV, lihat ALERT_THRESHOLDS di lib/alertRules.ts) kandidat dipindah ke BatteryType,
// bersama severity warning terpisah (saat ini warning imbalance masih ikut dihitung sebagai alarm aktif).
import type { BatteryType } from "@/types/device";

export type SocPoint = readonly [number, number]; // [tegangan cell (V), SoC (%)]

export type BatteryProfile = Pick<
  BatteryType,
  "name" | "chemistry" | "cellMinV" | "cellNominalV" | "cellMaxV" | "cellWarnLowV" | "cellWarnHighV" | "socCurve"
>;

// Harus sama dengan tipe bawaan LIFEPO4 di migration backend.
export const LIFEPO4_FALLBACK: BatteryProfile = {
  name: "LiFePO4",
  chemistry: "LiFePO4",
  cellMinV: 2.5,
  cellNominalV: 3.2,
  cellMaxV: 3.65,
  cellWarnLowV: 3.0,
  cellWarnHighV: 3.55,
  socCurve: [
    [2.5, 0], [2.9, 5], [3.1, 10], [3.2, 20], [3.25, 30], [3.28, 40], [3.3, 50],
    [3.32, 60], [3.33, 70], [3.34, 80], [3.35, 90], [3.4, 99], [3.45, 100], [3.65, 100],
  ],
};

export function resolveBattery(type: BatteryProfile | null | undefined): BatteryProfile {
  return type ?? LIFEPO4_FALLBACK;
}

// min < warnLow < nominal < warnHigh < max (warn boleh null).
export function isValidVoltageOrder(t: BatteryProfile): boolean {
  const chain = [t.cellMinV, t.cellWarnLowV, t.cellNominalV, t.cellWarnHighV, t.cellMaxV].filter((v): v is number => v != null);
  return chain[0] > 0 && chain.every((v, i) => i === 0 || chain[i - 1] < v);
}

// "over"/"under" = kritis (alarm); "warn-*" = peringatan kuning, bukan alarm.
export type CellVoltageStatus = "over" | "under" | "warn-high" | "warn-low" | "ok";

export function cellVoltageStatus(voltage: number, t: BatteryProfile): CellVoltageStatus {
  if (voltage > t.cellMaxV) return "over";
  if (voltage < t.cellMinV) return "under";
  if (t.cellWarnHighV != null && voltage > t.cellWarnHighV) return "warn-high";
  if (t.cellWarnLowV != null && voltage < t.cellWarnLowV) return "warn-low";
  return "ok";
}

// Interpolasi linier pada kurva SoC. Tipe tanpa kurva: linier antara cellMinV dan cellMaxV (sangat kasar).
export function socFromCellVoltage(voltage: number, t: BatteryProfile): number {
  const table: readonly SocPoint[] =
    t.socCurve && t.socCurve.length >= 2 ? t.socCurve : [[t.cellMinV, 0], [t.cellMaxV, 100]];
  if (voltage <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [v0, s0] = table[i - 1];
    const [v1, s1] = table[i];
    if (voltage <= v1) return s0 + ((voltage - v0) / (v1 - v0)) * (s1 - s0);
  }
  return table[table.length - 1][1];
}

export function nominalPackVoltage(t: BatteryProfile, cellCount: number): number | null {
  return cellCount > 0 ? cellCount * t.cellNominalV : null;
}
