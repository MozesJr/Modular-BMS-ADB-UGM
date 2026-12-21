// BE/src/app/api/devices/[id]/route.ts
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, roleOf } from "@/lib/authz";
import { err, parseJson, route } from "@/lib/http";
import { canChangeBattery } from "@/lib/device-role";
import { assertBatteryTypeExists, BATTERY_TYPE_SELECT } from "@/lib/battery-type";
import { batteryTypeIdField, ratedCapacityField } from "@/contracts/battery-type";
import { deviceNameSchema } from "@/contracts/common";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireAuth();
  const { id } = await params;

  const device = await prisma.device.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      batteryType: { select: BATTERY_TYPE_SELECT },
      packs: {
        orderBy: { index: "asc" },
        include: { cells: { orderBy: { index: "asc" } } },
      },
      collaborators: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
    },
  });

  if (!device) throw err.notFound("Device tidak ditemukan", "DEVICE_NOT_FOUND");
  if (!roleOf(device, session.user.id)) throw err.forbidden();

  return NextResponse.json(device);
});

const patchBody = z
  .object({
    name: deviceNameSchema.min(1, "Nama tidak boleh kosong").optional(),
    batteryTypeId: batteryTypeIdField.nullable().optional(), // null = kembali "belum diatur"
    ratedCapacityAh: ratedCapacityField.nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "Tidak ada field yang diubah");

// PATCH: nama -> owner/editor; tipe baterai & kapasitas -> owner atau ADMIN (walau bukan anggota).
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireAuth();
  const { id } = await params;

  const device = await prisma.device.findUnique({
    where: { id },
    select: { ownerId: true, collaborators: { select: { userId: true, role: true } } },
  });
  if (!device) throw err.notFound("Device tidak ditemukan", "DEVICE_NOT_FOUND");
  const role = roleOf(device, session.user.id);
  if (!role && session.user.role !== "ADMIN") throw err.forbidden();

  const { name, batteryTypeId, ratedCapacityAh } = await parseJson(req, patchBody);
  if (name !== undefined && role !== "owner" && role !== "editor") throw err.forbidden("Peran Anda tidak cukup untuk mengubah nama");
  if ((batteryTypeId !== undefined || ratedCapacityAh !== undefined) && !canChangeBattery(role, session.user.role)) {
    throw err.forbidden("Hanya owner atau admin yang boleh mengubah tipe baterai");
  }
  await assertBatteryTypeExists(batteryTypeId);

  const updated = await prisma.device.update({
    where: { id },
    data: { name, batteryTypeId, ratedCapacityAh },
    select: { id: true, name: true, batteryTypeId: true, ratedCapacityAh: true, batteryType: { select: BATTERY_TYPE_SELECT } },
  });
  return NextResponse.json(updated);
});
