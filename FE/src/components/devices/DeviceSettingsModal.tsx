"use client";
import { useState } from "react";
import { useSession } from "next-auth/react";
import { Modal } from "@/components/ui/modal";
import Button from "@/components/ui/button/Button";
import Label from "@/components/form/Label";
import Input from "@/components/form/input/InputField";
import BatteryFields from "@/components/devices/BatteryFields";
import { useBatteryTypes } from "@/hooks/useBatteryTypes";
import { api, ApiError } from "@/lib/api";
import { alertConfirm, alertError, alertSuccess } from "@/lib/alerts";
import { deviceAccess } from "@/lib/deviceAccess";
import type { Device } from "@/types/device";

function SettingsForm({ device, onClose, onSaved }: { device: Device; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const { data: session } = useSession();
  const { canRename, canChangeBattery } = deviceAccess(device, session?.user);
  const { types, error: typesError } = useBatteryTypes();

  const [name, setName] = useState(device.name ?? "");
  const [typeId, setTypeId] = useState(device.batteryType?.id ?? "");
  const [capacity, setCapacity] = useState(device.ratedCapacityAh?.toString() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const patch: { name?: string; batteryTypeId?: string | null; ratedCapacityAh?: number | null } = {};
    if (canRename && name.trim() !== (device.name ?? "")) patch.name = name.trim();
    const typeChanged = typeId !== (device.batteryType?.id ?? "");
    if (canChangeBattery) {
      if (typeChanged) patch.batteryTypeId = typeId || null;
      const ah = capacity.trim() === "" ? null : Number(capacity);
      if (ah !== null && !(ah > 0)) return setError("Kapasitas harus lebih dari 0.");
      if (ah !== (device.ratedCapacityAh ?? null)) patch.ratedCapacityAh = ah;
    }
    if (Object.keys(patch).length === 0) return onClose();

    if (typeChanged && canChangeBattery) {
      const ok = await alertConfirm({
        title: "Ganti tipe baterai?",
        text: "Ambang alarm dan SoC estimasi akan dihitung ulang memakai tipe baru.",
        confirmText: "Ya, ganti",
      });
      if (!ok) return;
    }

    setIsSaving(true);
    try {
      await api.patch(`/devices/${device.id}`, patch);
      await onSaved();
      onClose();
      alertSuccess("Pengaturan disimpan");
    } catch (err) {
      const message = err instanceof ApiError ? (err.details?.map((d) => d.message).join(", ") ?? err.message) : "Gagal menyimpan pengaturan.";
      setError(message);
      alertError("Gagal menyimpan", message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="p-6">
      <h4 className="mb-1 text-xl font-semibold text-gray-800 dark:text-white/90">Pengaturan Device</h4>
      <p className="mb-6 font-mono text-xs text-gray-500">{device.serialNumber}</p>
      <form onSubmit={handleSubmit} className="space-y-4">
        {(error || typesError) && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error ?? typesError}</div>}
        <div>
          <Label>Nama</Label>
          <Input type="text" value={name} onChange={(e) => setName(e.target.value)} disabled={!canRename} />
        </div>
        <BatteryFields
          types={types}
          typeId={typeId}
          capacity={capacity}
          onTypeChange={setTypeId}
          onCapacityChange={setCapacity}
          disabled={!canChangeBattery}
          disabledReason="Hanya owner atau admin yang boleh mengubah tipe baterai dan kapasitas."
        />
        <div className="flex items-center justify-end gap-3 pt-2">
          <Button size="sm" variant="outline" onClick={onClose} type="button">Batal</Button>
          <Button type="submit" size="sm" disabled={isSaving}>{isSaving ? "Menyimpan..." : "Simpan"}</Button>
        </div>
      </form>
    </div>
  );
}

// device = null -> modal tertutup. Form dipasang ulang tiap dibuka sehingga selalu mulai dari nilai terbaru.
export default function DeviceSettingsModal({ device, onClose, onSaved }: { device: Device | null; onClose: () => void; onSaved: () => void | Promise<void> }) {
  return (
    <Modal isOpen={device != null} onClose={onClose} className="max-w-[500px] m-4">
      {device && <SettingsForm key={device.id} device={device} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}
