import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireAuth } from "@/lib/authz";
import { ApiError, err, parseJson, route } from "@/lib/http";
import { BATTERY_TYPE_SELECT } from "@/lib/battery-type";
import { UpdateBatteryTypeSchema } from "@/contracts/battery-type";

type Ctx = { params: Promise<{ id: string }> };

const notFound = () => err.notFound("Tipe baterai tidak ditemukan", "BATTERY_TYPE_NOT_FOUND");

export const GET = route<Ctx>(async (_req, { params }) => {
  await requireAuth();
  const { id } = await params;
  const type = await prisma.batteryType.findUnique({ where: { id }, select: BATTERY_TYPE_SELECT });
  if (!type) throw notFound();
  return NextResponse.json(type);
});

// Tipe sistem boleh diubah (mis. kalibrasi kurva), kecuali `code`-nya.
export const PUT = route<Ctx>(async (req, { params }) => {
  await requireAdmin();
  const { id } = await params;
  const { socCurve, code, ...data } = await parseJson(req, UpdateBatteryTypeSchema);

  const current = await prisma.batteryType.findUnique({ where: { id }, select: { code: true, isSystem: true } });
  if (!current) throw notFound();
  if (code !== undefined && code !== current.code) {
    if (current.isSystem) {
      throw err.badRequest("Kode tipe bawaan tidak boleh diubah", [{ path: "code", message: "Kode tipe bawaan tidak boleh diubah" }]);
    }
    const taken = await prisma.batteryType.findUnique({ where: { code }, select: { id: true } });
    if (taken) throw err.conflict("Kode tipe baterai sudah dipakai", "BATTERY_TYPE_CODE_TAKEN");
  }

  const updated = await prisma.batteryType.update({
    where: { id },
    data: { ...data, code, socCurve: socCurve ?? Prisma.DbNull },
    select: BATTERY_TYPE_SELECT,
  });
  return NextResponse.json(updated);
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  await requireAdmin();
  const { id } = await params;
  const type = await prisma.batteryType.findUnique({
    where: { id },
    select: { isSystem: true, _count: { select: { devices: true } } },
  });
  if (!type) throw notFound();
  if (type.isSystem) throw err.conflict("Tipe bawaan tidak bisa dihapus", "BATTERY_TYPE_SYSTEM");
  const count = type._count.devices;
  if (count > 0) {
    throw new ApiError(409, "BATTERY_TYPE_IN_USE", `Tipe baterai masih dipakai ${count} device`, [{ path: "deviceCount", message: String(count) }]);
  }
  await prisma.batteryType.delete({ where: { id } });
  return NextResponse.json({ message: "Tipe baterai dihapus" });
});
