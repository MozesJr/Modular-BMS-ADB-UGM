import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireAuth } from "@/lib/authz";
import { err, parseJson, route } from "@/lib/http";
import { BATTERY_TYPE_SELECT } from "@/lib/battery-type";
import { CreateBatteryTypeSchema } from "@/contracts/battery-type";

// GET: semua user login (untuk dropdown pilihan). deviceCount hanya untuk admin.
export const GET = route(async () => {
  const session = await requireAuth();
  const isAdmin = session.user.role === "ADMIN";
  const rows = await prisma.batteryType.findMany({
    select: { ...BATTERY_TYPE_SELECT, _count: { select: { devices: true } } },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
  });
  return NextResponse.json(rows.map(({ _count, ...t }) => (isAdmin ? { ...t, deviceCount: _count.devices } : t)));
});

export const POST = route(async (req) => {
  await requireAdmin();
  const { socCurve, ...data } = await parseJson(req, CreateBatteryTypeSchema);
  const taken = await prisma.batteryType.findUnique({ where: { code: data.code }, select: { id: true } });
  if (taken) throw err.conflict("Kode tipe baterai sudah dipakai", "BATTERY_TYPE_CODE_TAKEN");
  const created = await prisma.batteryType.create({
    data: { ...data, socCurve: socCurve ?? Prisma.DbNull },
    select: BATTERY_TYPE_SELECT,
  });
  return NextResponse.json(created, { status: 201 });
});
