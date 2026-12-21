"use client";
import { useState } from "react";
import Badge from "@/components/ui/badge/Badge";
import Button from "@/components/ui/button/Button";
import Input from "@/components/form/input/InputField";
import Label from "@/components/form/Label";
import { Modal } from "@/components/ui/modal";
import SocCurvePreview from "@/components/admin/SocCurvePreview";
import { useBatteryTypes } from "@/hooks/useBatteryTypes";
import { api, ApiError } from "@/lib/api";
import { alertConfirm, alertError, alertSuccess } from "@/lib/alerts";
import type { BatteryType } from "@/types/device";

const TEXT_FIELDS = [
  ["code", "Kode (huruf besar/angka/_)"],
  ["name", "Nama"],
  ["chemistry", "Chemistry"],
] as const;
const VOLT_FIELDS = [
  ["cellMinV", "Minimum (V)"],
  ["cellNominalV", "Nominal (V)"],
  ["cellMaxV", "Maksimum (V)"],
  ["cellWarnLowV", "Warn bawah (V, opsional)"],
  ["cellWarnHighV", "Warn atas (V, opsional)"],
] as const;

type FieldName = (typeof TEXT_FIELDS)[number][0] | (typeof VOLT_FIELDS)[number][0];
type Form = Record<FieldName, string> & { curve: { v: string; soc: string }[] };

function toForm(t: BatteryType | null): Form {
  const num = (v: number | null | undefined) => (v == null ? "" : String(v));
  return {
    code: t?.code ?? "",
    name: t?.name ?? "",
    chemistry: t?.chemistry ?? "",
    cellMinV: num(t?.cellMinV),
    cellNominalV: num(t?.cellNominalV),
    cellMaxV: num(t?.cellMaxV),
    cellWarnLowV: num(t?.cellWarnLowV),
    cellWarnHighV: num(t?.cellWarnHighV),
    curve: (t?.socCurve ?? []).map(([v, soc]) => ({ v: String(v), soc: String(soc) })),
  };
}

// Kosong -> undefined (server: "wajib"); bukan angka -> NaN -> JSON null (server: "harus angka").
const numberOrMissing = (s: string) => (s.trim() === "" ? undefined : Number(s));

function toBody(form: Form) {
  return {
    code: form.code.trim(),
    name: form.name,
    chemistry: form.chemistry,
    cellMinV: numberOrMissing(form.cellMinV),
    cellNominalV: numberOrMissing(form.cellNominalV),
    cellMaxV: numberOrMissing(form.cellMaxV),
    cellWarnLowV: numberOrMissing(form.cellWarnLowV) ?? null,
    cellWarnHighV: numberOrMissing(form.cellWarnHighV) ?? null,
    socCurve: form.curve.length ? form.curve.map((p) => [numberOrMissing(p.v) ?? null, numberOrMissing(p.soc) ?? null]) : null,
  };
}

const errorClass = "mt-1 text-xs text-error-600 dark:text-error-400";

function TypeForm({ type, onClose, onSaved }: { type: BatteryType | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<Form>(() => toForm(type));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const set = (name: FieldName, value: string) => setForm((f) => ({ ...f, [name]: value }));
  const setPoint = (i: number, key: "v" | "soc", value: string) =>
    setForm((f) => ({ ...f, curve: f.curve.map((p, j) => (j === i ? { ...p, [key]: value } : p)) }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    setIsSaving(true);
    try {
      if (type) await api.put(`/battery-types/${type.id}`, toBody(form));
      else await api.post("/battery-types", toBody(form));
      await onSaved();
      onClose();
      alertSuccess("Tipe baterai disimpan");
    } catch (err) {
      if (!(err instanceof ApiError)) return setFormError("Gagal menyimpan.");
      const next: Record<string, string> = {};
      for (const d of err.details ?? []) {
        // "socCurve.2.0" -> baris "socCurve.2"
        const key = d.path.split(".").slice(0, 2).join(".");
        next[key] = next[key] ? `${next[key]}; ${d.message}` : d.message;
      }
      if (err.code === "BATTERY_TYPE_CODE_TAKEN") next.code = err.message;
      setErrors(next);
      setFormError(err.message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex max-h-[85vh] flex-col">
      {/* Judul di luar area gulir supaya tombol tutup modal tidak menimpa isi form */}
      <h4 className="px-6 pb-6 pt-6 text-xl font-semibold text-gray-800 dark:text-white/90">{type ? `Edit ${type.name}` : "Tambah Tipe Baterai"}</h4>
      <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto px-6 pb-6" noValidate>
        {formError && <div className="rounded-lg bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-error-400">{formError}</div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {TEXT_FIELDS.map(([key, label]) => (
            <div key={key}>
              <Label>{label}</Label>
              <Input type="text" name={key} value={form[key]} onChange={(e) => set(key, e.target.value)} disabled={key === "code" && !!type?.isSystem} error={!!errors[key]} />
              {errors[key] && <p className={errorClass}>{errors[key]}</p>}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {VOLT_FIELDS.map(([key, label]) => (
            <div key={key}>
              <Label>{label}</Label>
              <Input type="number" name={key} step={0.01} value={form[key]} onChange={(e) => set(key, e.target.value)} error={!!errors[key]} />
              {errors[key] && <p className={errorClass}>{errors[key]}</p>}
            </div>
          ))}
        </div>

        <div>
          <Label>Kurva SoC (opsional, per cell)</Label>
          <p className="mb-2 text-xs text-gray-400">
            Tegangan naik, SoC dari 0 sampai 100; titik pertama ≈ minimum, terakhir ≈ maksimum. Tanpa kurva, SoC diperkirakan linier (sangat kasar).
          </p>
          {errors.socCurve && <p className={errorClass}>{errors.socCurve}</p>}
          <div className="space-y-2">
            {form.curve.map((p, i) => (
              <div key={i}>
                <div className="flex items-center gap-2">
                  <input aria-label={`Tegangan titik ${i + 1}`} type="number" step="0.01" placeholder="Tegangan (V)" value={p.v} onChange={(e) => setPoint(i, "v", e.target.value)} className="h-9 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm dark:border-gray-700 dark:text-white/90" />
                  <input aria-label={`SoC titik ${i + 1}`} type="number" step="1" placeholder="SoC (%)" value={p.soc} onChange={(e) => setPoint(i, "soc", e.target.value)} className="h-9 w-full rounded-lg border border-gray-300 bg-transparent px-3 text-sm dark:border-gray-700 dark:text-white/90" />
                  <button type="button" onClick={() => setForm((f) => ({ ...f, curve: f.curve.filter((_, j) => j !== i) }))} className="shrink-0 text-xs font-medium text-error-600">
                    Hapus
                  </button>
                </div>
                {errors[`socCurve.${i}`] && <p className={errorClass}>{errors[`socCurve.${i}`]}</p>}
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setForm((f) => ({ ...f, curve: [...f.curve, { v: "", soc: "" }] }))} className="mt-2 text-xs font-medium text-brand-500">
            + Tambah titik
          </button>
        </div>
        <SocCurvePreview points={form.curve.map((p) => [numberOrMissing(p.v) ?? NaN, numberOrMissing(p.soc) ?? NaN] as const)} />

        <div className="flex items-center justify-end gap-3">
          <Button size="sm" variant="outline" type="button" onClick={onClose}>Batal</Button>
          <Button type="submit" size="sm" disabled={isSaving}>{isSaving ? "Menyimpan..." : "Simpan"}</Button>
        </div>
      </form>
    </div>
  );
}

export default function BatteryTypeManagement() {
  const { types, isLoading, error, reload } = useBatteryTypes();
  // undefined = tertutup, null = tambah baru.
  const [editing, setEditing] = useState<BatteryType | null | undefined>(undefined);

  async function handleDelete(type: BatteryType) {
    const ok = await alertConfirm({ title: "Hapus tipe baterai ini?", text: `"${type.name}" akan dihapus permanen.`, confirmText: "Ya, hapus", danger: true });
    if (!ok) return;
    try {
      await api.delete(`/battery-types/${type.id}`);
      await reload();
      alertSuccess("Tipe dihapus");
    } catch (err) {
      alertError("Gagal menghapus", err instanceof ApiError ? err.message : undefined);
    }
  }

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03] lg:p-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">Tipe Baterai</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">Ambang tegangan per cell dan kurva SoC yang dipakai tiap device.</p>
        </div>
        <Button size="sm" onClick={() => setEditing(null)}>+ Tambah Tipe</Button>
      </div>

      {error && <div className="rounded-lg bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-error-400">{error}</div>}
      {isLoading && types.length === 0 && <p className="text-sm text-gray-500">Memuat...</p>}

      {types.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-gray-500 dark:border-gray-800 dark:text-gray-400">
                {["Nama", "Chemistry", "Min / Nominal / Max (V)", "Warn (V)", "Device"].map((h) => (
                  <th key={h} className="py-3 pr-4 font-medium">{h}</th>
                ))}
                <th className="py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id} className="border-b border-gray-100 dark:border-gray-800">
                  <td className="py-3 pr-4 text-gray-800 dark:text-white/90">
                    <span className="mr-2">{t.name}</span>
                    {t.isSystem && <Badge color="info" size="sm">Bawaan</Badge>}
                    <span className="block font-mono text-xs text-gray-400">{t.code}</span>
                  </td>
                  <td className="py-3 pr-4 text-gray-600 dark:text-gray-400">{t.chemistry}</td>
                  <td className="py-3 pr-4 tabular-nums text-gray-600 dark:text-gray-400">{t.cellMinV} / {t.cellNominalV} / {t.cellMaxV}</td>
                  <td className="py-3 pr-4 tabular-nums text-gray-600 dark:text-gray-400">{t.cellWarnLowV ?? "—"} / {t.cellWarnHighV ?? "—"}</td>
                  <td className="py-3 pr-4 tabular-nums text-gray-600 dark:text-gray-400">{t.deviceCount ?? "—"}</td>
                  <td className="space-x-3 py-3 text-right">
                    <button onClick={() => setEditing(t)} className="text-xs font-medium text-brand-500 hover:text-brand-600">Edit</button>
                    {!t.isSystem && (
                      <button onClick={() => handleDelete(t)} className="text-xs font-medium text-error-600 hover:text-error-700">Hapus</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={editing !== undefined} onClose={() => setEditing(undefined)} className="m-4 max-w-[720px]">
        {editing !== undefined && <TypeForm key={editing?.id ?? "new"} type={editing} onClose={() => setEditing(undefined)} onSaved={reload} />}
      </Modal>
    </div>
  );
}
