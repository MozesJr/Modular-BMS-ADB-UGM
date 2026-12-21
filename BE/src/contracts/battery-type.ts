import { z } from "zod";

// Validasi input tipe baterai (CRUD admin) dan field baterai pada device. Pesan per field, bahasa Indonesia.

export const MAX_CELL_V = 5;
// Selisih maksimum antara ujung kurva SoC dengan cellMinV / cellMaxV.
export const CURVE_END_TOLERANCE_V = 0.05;

const volt = (label: string) =>
  z.number({ error: `${label} wajib berupa angka` }).gt(0, `${label} harus lebih dari 0`).max(MAX_CELL_V, `${label} maksimal ${MAX_CELL_V} V`);

const socPoint = z.tuple([z.number({ error: "Tegangan kurva harus angka" }), z.number({ error: "SoC kurva harus angka" })], {
  error: "Tiap titik kurva berbentuk [tegangan, SoC]",
});

const fields = {
  code: z
    .string({ error: "Kode wajib diisi" })
    .trim()
    .max(40, "Kode maksimal 40 karakter")
    .regex(/^[A-Z0-9_]+$/, "Kode hanya huruf besar, angka, dan underscore"),
  name: z.string({ error: "Nama wajib diisi" }).trim().min(1, "Nama wajib diisi").max(100, "Nama maksimal 100 karakter"),
  chemistry: z.string({ error: "Chemistry wajib diisi" }).trim().min(1, "Chemistry wajib diisi").max(50, "Chemistry maksimal 50 karakter"),
  cellMinV: volt("Tegangan minimum"),
  cellNominalV: volt("Tegangan nominal"),
  cellMaxV: volt("Tegangan maksimum"),
  cellWarnLowV: volt("Batas warning bawah").nullable(),
  cellWarnHighV: volt("Batas warning atas").nullable(),
  socCurve: z.array(socPoint).min(2, "Kurva SoC minimal 2 titik").max(100, "Kurva SoC maksimal 100 titik").nullable(),
};

export type ThresholdInput = {
  cellMinV: number;
  cellNominalV: number;
  cellMaxV: number;
  cellWarnLowV?: number | null;
  cellWarnHighV?: number | null;
  socCurve?: [number, number][] | null;
};

// min < warnLow < nominal < warnHigh < max (warn opsional), lalu aturan kurva SoC.
function checkThresholds(v: ThresholdInput, ctx: z.RefinementCtx) {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const chain = (
    [
      ["cellMinV", v.cellMinV],
      ["cellWarnLowV", v.cellWarnLowV],
      ["cellNominalV", v.cellNominalV],
      ["cellWarnHighV", v.cellWarnHighV],
      ["cellMaxV", v.cellMaxV],
    ] as const
  ).filter((x): x is [(typeof x)[0], number] => x[1] != null);
  for (let i = 1; i < chain.length; i++) {
    const [prevName, prev] = chain[i - 1];
    const [name, value] = chain[i];
    if (!(prev < value)) issue([name], `${name} (${value}) harus lebih besar dari ${prevName} (${prev})`);
  }

  const curve = v.socCurve;
  if (!curve) return;
  for (let i = 1; i < curve.length; i++) {
    if (!(curve[i][0] > curve[i - 1][0])) issue(["socCurve", i], "Tegangan pada kurva harus naik");
    if (curve[i][1] < curve[i - 1][1]) issue(["socCurve", i], "SoC pada kurva tidak boleh turun");
  }
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (first[1] !== 0) issue(["socCurve", 0], "SoC titik pertama harus 0");
  if (last[1] !== 100) issue(["socCurve", curve.length - 1], "SoC titik terakhir harus 100");
  // +1e-9: selisih tepat 0.05 tidak boleh gagal karena pembulatan floating point.
  if (Math.abs(first[0] - v.cellMinV) > CURVE_END_TOLERANCE_V + 1e-9)
    issue(["socCurve", 0], `Tegangan titik pertama harus ≈ cellMinV (${v.cellMinV} V)`);
  if (Math.abs(last[0] - v.cellMaxV) > CURVE_END_TOLERANCE_V + 1e-9)
    issue(["socCurve", curve.length - 1], `Tegangan titik terakhir harus ≈ cellMaxV (${v.cellMaxV} V)`);
}

export const CreateBatteryTypeSchema = z
  .object({
    ...fields,
    cellWarnLowV: fields.cellWarnLowV.optional(),
    cellWarnHighV: fields.cellWarnHighV.optional(),
    socCurve: fields.socCurve.optional(),
  })
  .superRefine(checkThresholds);

// PUT = penggantian penuh. warn & socCurve WAJIB dikirim (boleh null) supaya kurva hasil kalibrasi tidak terhapus
// hanya karena klien lupa menyertakannya. code opsional (tidak dikirim = tetap).
export const UpdateBatteryTypeSchema = z.object({ ...fields, code: fields.code.optional() }).superRefine(checkThresholds);

export const batteryTypeIdField = z.string().min(1, "batteryTypeId tidak valid").max(64, "batteryTypeId tidak valid");
export const ratedCapacityField = z
  .number({ error: "Kapasitas harus angka" })
  .gt(0, "Kapasitas harus lebih dari 0")
  .max(100000, "Kapasitas terlalu besar");
