import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { computeHealthScore, healthColor, healthFormula, CRITICAL_SCORE_CAP } from "@/lib/healthScore";
import { LIFEPO4_FALLBACK, type BatteryProfile } from "@/lib/battery-thresholds";
import { staleNotice } from "@/lib/freshness";
import HealthRing from "@/components/devices/HealthRing";

const HLY: BatteryProfile = { ...LIFEPO4_FALLBACK, name: "Li-ion HLY", cellMinV: 3.0, cellNominalV: 3.6, cellMaxV: 4.2, cellWarnLowV: 3.3, cellWarnHighV: 4.15 };
const pack = (voltages: number[], index = 1) => ({ index, temperature: 25, cells: voltages.map((voltage, i) => ({ index: i + 1, voltage })) });
const score = (voltages: number[], freshness: "live" | "stale" | "offline" = "live", battery: BatteryProfile | null = null) =>
  computeHealthScore([pack(voltages)], freshness, battery);

describe("health score: cap Kritis", () => {
  it("normal: tidak di-cap", () => {
    expect(score([3.3, 3.31])).toMatchObject({ score: 96, capReasons: [] });
  });
  it("cell over-voltage -> maks 49", () => {
    const h = score([3.66, 3.66]);
    expect(h).toMatchObject({ score: CRITICAL_SCORE_CAP, capReasons: ["voltage"] });
    expect(healthColor(h.score).label).toBe("Kritis");
  });
  it("cell under-voltage -> maks 49", () => {
    expect(score([2.49, 2.49])).toMatchObject({ score: 49, capReasons: ["voltage"] });
  });
  it("mengikuti tipe baterai: 3.86 V kritis di LiFePO4, normal di Li-ion HLY", () => {
    expect(score([3.86, 3.86]).score).toBe(49);
    expect(score([3.86, 3.86], "live", HLY)).toMatchObject({ score: 100, capReasons: [] });
  });
  it("imbalance kritis (> 50 mV) -> maks 49; tepat 50 mV tidak", () => {
    expect(score([3.2, 3.251])).toMatchObject({ score: 49, capReasons: ["imbalance"] });
    expect(score([3.2, 3.25])).toMatchObject({ score: 80, capReasons: [] });
  });
  it("kombinasi keduanya; skor yang sudah di bawah 49 tidak dinaikkan", () => {
    expect(score([3.3, 3.884])).toMatchObject({ score: 49, capReasons: ["voltage", "imbalance"] });
    const hot = computeHealthScore([{ ...pack([3.3, 3.884]), temperature: 60 }], "live");
    expect(hot.score).toBe(30);
  });
  it("offline + sel OV: cap tetap diterapkan dari data terakhir", () => {
    expect(score([3.66, 3.66], "offline")).toMatchObject({ score: 49, capReasons: ["voltage"] });
    expect(score([3.3, 3.884], "offline")).toMatchObject({ score: 30, capReasons: ["voltage", "imbalance"] });
  });
  it("offline tidak pernah tampak lebih sehat daripada live", () => {
    for (const v of [[3.3, 3.3], [3.66, 3.66], [2.49, 2.49], [3.2, 3.251], [3.3, 3.884]]) {
      expect(score(v, "offline").score).toBeLessThanOrEqual(score(v, "live").score);
    }
  });
  it("offline tanpa pelanggaran: perilaku lama", () => {
    expect(score([3.3, 3.3], "offline")).toMatchObject({ score: 70, capReasons: [] });
  });
  it("stale: cap tetap diterapkan", () => {
    expect(score([3.66, 3.66], "stale")).toMatchObject({ score: 49, capReasons: ["voltage"] });
  });
  it("warning tegangan saja tidak memengaruhi skor", () => {
    expect(score([3.6, 3.6])).toEqual(score([3.3, 3.3]));
  });
  it("satu pack melanggar menentukan skor device", () => {
    const h = computeHealthScore([pack([3.3, 3.3], 1), pack([3.66, 3.66], 2)], "live");
    expect(h).toMatchObject({ score: 49, worstPackIndex: 2 });
  });
  it("tooltip menyebut kedua aturan dan alasan yang aktif", () => {
    expect(healthFormula(score([3.3, 3.3]))).toContain("Maks. 49 bila ada cell di luar batas tegangan atau delta > 50 mV");
    expect(healthFormula(score([3.3, 3.3]))).not.toContain("Sedang dibatasi");
    expect(healthFormula(score([3.3, 3.884]))).toContain("Sedang dibatasi: tegangan cell di luar batas dan imbalance kritis.");
  });
});

describe("keterangan data tidak terkini", () => {
  it("staleNotice", () => {
    expect([staleNotice("live"), staleNotice("stale"), staleNotice("offline")]).toEqual([null, "Data basi", "Offline"]);
  });
  it("HealthRing menampilkannya di detail", () => {
    const html = (f: "live" | "stale" | "offline") => renderToStaticMarkup(<HealthRing breakdown={score([3.3, 3.3], f)} />);
    expect(html("offline")).toContain(">Offline</div>");
    expect(html("stale")).toContain(">Data basi</div>");
    expect(html("live")).not.toMatch(/>(Offline|Data basi)<\/div>/);
  });
});
