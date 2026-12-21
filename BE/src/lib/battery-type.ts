import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/http";

// Field tipe baterai yang disertakan di response device (web & v1) dan endpoint /battery-types.
export const BATTERY_TYPE_SELECT = {
  id: true,
  code: true,
  name: true,
  chemistry: true,
  cellMinV: true,
  cellNominalV: true,
  cellMaxV: true,
  cellWarnLowV: true,
  cellWarnHighV: true,
  socCurve: true,
  isSystem: true,
} satisfies Prisma.BatteryTypeSelect;

export type BatteryTypeRow = Prisma.BatteryTypeGetPayload<{ select: typeof BATTERY_TYPE_SELECT }>;

// Bentuk v1: socCurve dihilangkan bila kosong (kontrak melarang nullable pada array/objek).
export function toBatteryTypeDto({ socCurve, ...rest }: BatteryTypeRow) {
  return { ...rest, ...(socCurve ? { socCurve: socCurve as [number, number][] } : {}) };
}

export async function assertBatteryTypeExists(id: string | null | undefined) {
  if (!id) return;
  const found = await prisma.batteryType.findUnique({ where: { id }, select: { id: true } });
  if (!found) {
    throw new ApiError(400, "VALIDATION_ERROR", "Tipe baterai tidak ditemukan", [{ path: "batteryTypeId", message: "Tipe baterai tidak ditemukan" }]);
  }
}
