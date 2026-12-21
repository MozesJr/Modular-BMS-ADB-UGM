"use client";
import Label from "@/components/form/Label";
import Input from "@/components/form/input/InputField";
import type { BatteryType } from "@/types/device";

export const selectClass =
  "h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 text-sm text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-60";

// Dropdown tipe baterai + kapasitas (Ah). Dipakai modal klaim dan modal pengaturan device.
export default function BatteryFields({
  types,
  typeId,
  capacity,
  onTypeChange,
  onCapacityChange,
  disabled = false,
  disabledReason,
}: {
  types: BatteryType[];
  typeId: string; // "" = belum diatur
  capacity: string;
  onTypeChange: (id: string) => void;
  onCapacityChange: (value: string) => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <div className="space-y-4" title={disabled ? disabledReason : undefined}>
      <div>
        <Label>Tipe Baterai</Label>
        <select aria-label="Tipe baterai" value={typeId} onChange={(e) => onTypeChange(e.target.value)} disabled={disabled} className={selectClass}>
          <option value="" className="dark:bg-gray-900">— Belum diatur —</option>
          {types.map((t) => (
            <option key={t.id} value={t.id} className="dark:bg-gray-900">
              {t.name} ({t.cellMinV}–{t.cellMaxV} V, nominal {t.cellNominalV} V)
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label>Kapasitas (Ah, opsional)</Label>
        <Input type="number" placeholder="mis. 30" value={capacity} onChange={(e) => onCapacityChange(e.target.value)} disabled={disabled} />
      </div>
      {disabled && disabledReason && <p className="text-xs text-gray-400">{disabledReason}</p>}
    </div>
  );
}
