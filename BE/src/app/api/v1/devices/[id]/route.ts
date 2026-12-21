import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { err, parseJson, parseQuery, route } from "@/lib/http";
import { requireDeviceAccess } from "@/lib/device-access";
import { canChangeBattery } from "@/lib/device-role";
import { assertBatteryTypeExists } from "@/lib/battery-type";
import { loadDeviceDetail } from "@/lib/device-queries";
import { jsonWithEtag } from "@/lib/etag";
import { invalidateDevice } from "@/lib/ws-hub";
import { DeleteDeviceQuerySchema, UpdateDeviceRequestSchema } from "@/contracts/schemas";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/v1/devices/:id — snapshot lengkap (pack, cell, ringkasan, collaborator). Non-anggota -> 404.
export const GET = route<Ctx>(async (req, { params }) => {
  const { user } = await requireAuth();
  const { id } = await params;
  const { role } = await requireDeviceAccess(id, user.id, "view");
  return jsonWithEtag(req, await loadDeviceDetail(id, role));
});

// PATCH /api/v1/devices/:id — nama (owner/editor); tipe baterai & kapasitas (owner, atau ADMIN yang anggota device).
export const PATCH = route<Ctx>(async (req, { params }) => {
  const { user } = await requireAuth();
  const { id } = await params;
  const isAdmin = user.role === "ADMIN";
  const { role } = await requireDeviceAccess(id, user.id, isAdmin ? "view" : "edit");
  const { name, batteryTypeId, ratedCapacityAh } = await parseJson(req, UpdateDeviceRequestSchema);
  if (name !== undefined && role === "viewer") throw err.forbidden("Peran Anda tidak cukup untuk melakukan ini");
  if ((batteryTypeId !== undefined || ratedCapacityAh !== undefined) && !canChangeBattery(role, user.role)) {
    throw err.forbidden("Hanya owner atau admin yang boleh mengubah tipe baterai");
  }
  await assertBatteryTypeExists(batteryTypeId);
  await prisma.device.update({ where: { id }, data: { name, batteryTypeId, ratedCapacityAh } });
  return NextResponse.json(await loadDeviceDetail(id, role));
});

// DELETE /api/v1/devices/:id?mode=unclaim|delete — hanya owner.
//   unclaim (default): lepas kepemilikan. Data tetap; owner dan nama dikosongkan, verified kembali false, SEMUA collaborator dilepas.
//   delete: hapus device + seluruh riwayatnya (wajib ?confirmSerial=<serialNumber>). Perangkat yang masih mengirim data akan
//           muncul lagi sebagai device baru tanpa owner (auto-provision).
export const DELETE = route<Ctx>(async (req, { params }) => {
  const { user } = await requireAuth();
  const { id } = await params;
  const { device } = await requireDeviceAccess(id, user.id, "owner");
  const { mode, confirmSerial } = parseQuery(req, DeleteDeviceQuerySchema);

  if (mode === "delete") {
    if (confirmSerial !== device.serialNumber) {
      throw err.badRequest("Konfirmasi salah: kirim ?confirmSerial=<serialNumber device> untuk menghapus permanen", [
        { path: "confirmSerial", message: "harus sama dengan serialNumber device" },
      ]);
    }
    await prisma.device.delete({ where: { id } });
  } else {
    await prisma.$transaction([
      prisma.deviceCollaborator.deleteMany({ where: { deviceId: id } }),
      prisma.device.update({ where: { id }, data: { ownerId: null, name: null, verified: false } }),
    ]);
  }
  invalidateDevice(id); // device dihapus / dilepas: owner dan collaborator berhenti menerima update
  return new Response(null, { status: 204 });
});
