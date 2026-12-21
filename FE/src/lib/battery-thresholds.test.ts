import { describe, expect, it } from "vitest";
import {
  LIFEPO4_FALLBACK, cellVoltageStatus, isValidVoltageOrder, nominalPackVoltage, resolveBattery, socFromCellVoltage, type BatteryProfile,
} from "@/lib/battery-thresholds";
import { evaluateHistoryEpisodes, evaluateSnapshot, evaluateVoltageWarnings } from "@/lib/alertRules";
import { estimateSocPercent } from "@/lib/packMetrics";
import { deviceSummary } from "@/lib/deviceSummary";
import type { Device } from "@/types/device";

const HLY: BatteryProfile = {
  name: "Li-ion HLY", chemistry: "Li-ion", cellMinV: 3.0, cellNominalV: 3.6, cellMaxV: 4.2, cellWarnLowV: 3.3, cellWarnHighV: 4.15,
  socCurve: [[3.0, 0], [3.3, 5], [3.5, 10], [3.6, 20], [3.68, 30], [3.73, 40], [3.79, 50], [3.85, 60], [3.92, 70], [3.98, 80], [4.08, 90], [4.2, 100]],
};

const pack = (voltages: number[]) => ({ index: 1, temperature: 25, cells: voltages.map((voltage, i) => ({ index: i + 1, voltage })) });
const cells20 = Array(20).fill(3.86) as number[];

describe("battery-thresholds", () => {
  it("fallback LiFePO4 bila tipe kosong", () => {
    expect(resolveBattery(null)).toBe(LIFEPO4_FALLBACK);
    expect(resolveBattery(undefined)).toBe(LIFEPO4_FALLBACK);
    expect(resolveBattery(HLY)).toBe(HLY);
  });

  it("urutan min < warnLow < nominal < warnHigh < max", () => {
    expect(isValidVoltageOrder(LIFEPO4_FALLBACK)).toBe(true);
    expect(isValidVoltageOrder(HLY)).toBe(true);
    expect(isValidVoltageOrder({ ...HLY, cellWarnLowV: null, cellWarnHighV: null })).toBe(true);
    expect(isValidVoltageOrder({ ...HLY, cellWarnLowV: 3.0 })).toBe(false);
    expect(isValidVoltageOrder({ ...HLY, cellWarnHighV: 3.6 })).toBe(false);
    expect(isValidVoltageOrder({ ...HLY, cellNominalV: 4.3 })).toBe(false);
  });

  it("3.86 V: over-voltage untuk LiFePO4, normal untuk Li-ion HLY", () => {
    expect(cellVoltageStatus(3.86, LIFEPO4_FALLBACK)).toBe("over");
    expect(cellVoltageStatus(3.86, HLY)).toBe("ok");
    expect(evaluateSnapshot([pack(cells20)], "live")).toHaveLength(20);
    expect(evaluateSnapshot([pack(cells20)], "live", HLY)).toEqual([]);
  });

  it("batas: tepat di ambang belum melanggar", () => {
    expect(cellVoltageStatus(4.2, HLY)).toBe("warn-high");
    expect(cellVoltageStatus(4.15, HLY)).toBe("ok");
    expect(cellVoltageStatus(4.21, HLY)).toBe("over");
    expect(cellVoltageStatus(3.2, HLY)).toBe("warn-low");
    expect(cellVoltageStatus(2.99, HLY)).toBe("under");
  });

  it("warning tegangan terpisah dari alarm, satu per pack per arah", () => {
    const packs = [pack([4.18, 4.17, 4.16])];
    expect(evaluateSnapshot(packs, "live", HLY)).toEqual([]);
    const warnings = evaluateVoltageWarnings(packs, "live", HLY);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ rule: "high_voltage_warning", severity: "warning", value: 4.18 });
    expect(warnings[0].message).toContain("3 cell");
    expect(evaluateVoltageWarnings(packs, "offline", HLY)).toEqual([]);
  });

  it("warning tegangan tidak mengubah jumlah alarm maupun health score", () => {
    const device = (voltage: number) =>
      ({ lastSeen: new Date(0).toISOString(), batteryType: HLY, packs: [{ ...pack([voltage, voltage]), soc: null, power: null, updatedAt: new Date(0).toISOString() }] }) as unknown as Device;
    const normal = deviceSummary(device(3.9), 0);
    const warned = deviceSummary(device(4.18), 0);
    expect(warned.voltageWarnings).toHaveLength(1);
    expect(warned.realAlarms).toEqual(normal.realAlarms);
    expect(warned.health.score).toBe(normal.health.score);
  });

  it("history mengikuti tipe baterai", () => {
    const history = [{ index: 1, buckets: [{ t: "2026-01-01T00:00:00Z", cellMin: 3.85, cellMax: 3.86, deltaMv: 10, tempAvg: 25 }] }];
    expect(evaluateHistoryEpisodes(history).map((e) => e.rule)).toEqual(["over_voltage"]);
    expect(evaluateHistoryEpisodes(history, HLY)).toEqual([]);
  });

  it("SoC dari kurva tipe", () => {
    expect(socFromCellVoltage(3.86, LIFEPO4_FALLBACK)).toBe(100);
    expect(socFromCellVoltage(3.86, HLY)).toBeCloseTo(61.4, 1);
    expect(socFromCellVoltage(2.0, HLY)).toBe(0);
    expect(socFromCellVoltage(4.5, HLY)).toBe(100);
    expect(estimateSocPercent(20 * 3.86, 20, HLY)).toBeCloseTo(61.4, 1);
  });

  it("tanpa kurva: linier min..max", () => {
    expect(socFromCellVoltage(3.6, { ...HLY, socCurve: null })).toBeCloseTo(50, 5);
  });

  it("nominal = cellNominalV x jumlah sel", () => {
    expect(nominalPackVoltage(HLY, 20)).toBeCloseTo(72, 5);
    expect(nominalPackVoltage(LIFEPO4_FALLBACK, 20)).toBeCloseTo(64, 5);
    expect(nominalPackVoltage(HLY, 0)).toBeNull();
  });
});
