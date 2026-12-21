import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { route } from "@/lib/http";
import { jsonWithEtag } from "@/lib/etag";
import { BATTERY_TYPE_SELECT, toBatteryTypeDto } from "@/lib/battery-type";

// GET /api/v1/battery-types — daftar tipe baterai (read-only, semua user login) untuk pilihan di aplikasi mobile.
export const GET = route(async (req) => {
  await requireAuth();
  const rows = await prisma.batteryType.findMany({ select: BATTERY_TYPE_SELECT, orderBy: [{ isSystem: "desc" }, { name: "asc" }] });
  return jsonWithEtag(req, { items: rows.map(toBatteryTypeDto) });
});
