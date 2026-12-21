// Hak ubah di UI, cermin aturan backend (PATCH /api/devices/[id]): nama = owner/editor; tipe baterai &
// kapasitas = owner atau admin. Backend tetap penentu akhir.
import type { Device } from "@/types/device";

export function deviceAccess(device: Pick<Device, "ownerId" | "collaborators">, user: { id?: string; role?: string } | null | undefined) {
  const isOwner = !!user?.id && device.ownerId === user.id;
  const isEditor = !!user?.id && device.collaborators.some((c) => c.user.id === user.id && c.role === "editor");
  const canChangeBattery = isOwner || user?.role === "ADMIN";
  const canRename = isOwner || isEditor;
  return { canRename, canChangeBattery, canOpenSettings: canRename || canChangeBattery };
}
