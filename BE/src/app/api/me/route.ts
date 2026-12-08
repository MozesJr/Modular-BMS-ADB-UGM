import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { parseJson, route } from "@/lib/http";
import { nameSchema } from "@/contracts/common";

const profileBody = z.object({ name: nameSchema.min(1, "Nama wajib diisi") });

// PATCH /api/me — ubah profil sendiri (web). Hanya nama; email dipakai untuk login dan tidak diubah di sini.
export const PATCH = route(async (req) => {
  const { user } = await requireAuth();
  const { name } = await parseJson(req, profileBody);
  await prisma.user.update({ where: { id: user.id }, data: { name } });
  return NextResponse.json({ name });
});
