import { describe, expect, it } from "vitest";
import { CreateBatteryTypeSchema, UpdateBatteryTypeSchema } from "./battery-type";

const base = {
  code: "TEST_1",
  name: "Tes",
  chemistry: "Li-ion",
  cellMinV: 3.0,
  cellNominalV: 3.6,
  cellMaxV: 4.2,
  cellWarnLowV: 3.3,
  cellWarnHighV: 4.15,
  socCurve: [[3.0, 0], [3.6, 40], [4.2, 100]],
};

const paths = (input: unknown) => {
  const r = CreateBatteryTypeSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("validasi tipe baterai", () => {
  it("menerima data lengkap, dan tanpa warn/kurva", () => {
    expect(paths(base)).toEqual([]);
    const { cellWarnLowV: _a, cellWarnHighV: _b, socCurve: _c, ...minimal } = base;
    expect(paths(minimal)).toEqual([]);
  });

  it.each([
    ["min 0", { cellMinV: 0 }, "cellMinV"],
    ["max > 5", { cellMaxV: 5.1 }, "cellMaxV"],
    ["warnLow <= min", { cellWarnLowV: 3.0 }, "cellWarnLowV"],
    ["warnLow >= nominal", { cellWarnLowV: 3.6 }, "cellNominalV"],
    ["warnHigh <= nominal", { cellWarnHighV: 3.5 }, "cellWarnHighV"],
    ["warnHigh >= max", { cellWarnHighV: 4.2 }, "cellMaxV"],
    ["nominal >= max tanpa warn", { cellWarnHighV: null, cellNominalV: 4.3 }, "cellMaxV"],
  ])("urutan tegangan: %s ditolak pada field yang tepat", (_label, patch, path) => {
    expect(paths({ ...base, ...patch })).toContain(path);
  });

  it.each([
    ["satu titik", [[3.0, 0]], "socCurve"],
    ["tegangan tidak naik ketat", [[3.0, 0], [3.0, 50], [4.2, 100]], "socCurve.1"],
    ["SoC turun", [[3.0, 0], [3.5, 60], [3.8, 50], [4.2, 100]], "socCurve.2"],
    ["SoC awal bukan 0", [[3.0, 5], [4.2, 100]], "socCurve.0"],
    ["SoC akhir bukan 100", [[3.0, 0], [4.2, 90]], "socCurve.1"],
    ["ujung bawah jauh dari min", [[3.2, 0], [4.2, 100]], "socCurve.0"],
    ["ujung atas jauh dari max", [[3.0, 0], [4.0, 100]], "socCurve.1"],
  ])("kurva SoC: %s ditolak", (_label, socCurve, path) => {
    expect(paths({ ...base, socCurve })).toContain(path);
  });

  it("toleransi ujung kurva 0.05 V diterima; SoC datar diperbolehkan", () => {
    expect(paths({ ...base, socCurve: [[3.05, 0], [4.0, 100], [4.15, 100]] })).toEqual([]);
  });

  it("kode hanya huruf besar/angka/underscore", () => {
    for (const code of ["li-ion", "LI ION", "", "LIION-HLY"]) expect(paths({ ...base, code })).toContain("code");
  });

  it("PUT wajib menyertakan warn & socCurve (boleh null), code opsional", () => {
    const { code: _code, ...noCode } = base;
    expect(UpdateBatteryTypeSchema.safeParse(noCode).success).toBe(true);
    expect(UpdateBatteryTypeSchema.safeParse({ ...noCode, socCurve: null }).success).toBe(true);
    const { socCurve: _curve, ...noCurve } = noCode;
    expect(UpdateBatteryTypeSchema.safeParse(noCurve).success).toBe(false);
  });
});
