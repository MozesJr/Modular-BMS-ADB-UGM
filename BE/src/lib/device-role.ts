// Fungsi murni (tanpa dependency Next/Prisma) supaya mudah dites.
export type DeviceRole = "owner" | "editor" | "viewer";

export type DeviceMembership = {
  ownerId: string | null;
  collaborators: { userId: string; role: string }[];
};

export function roleOf(device: DeviceMembership, userId: string): DeviceRole | null {
  if (device.ownerId === userId) return "owner";
  const collab = device.collaborators.find((c) => c.userId === userId);
  if (!collab) return null;
  return collab.role === "editor" ? "editor" : "viewer";
}

// Ganti tipe baterai / kapasitas: owner atau ADMIN. Editor hanya boleh mengubah nama.
export function canChangeBattery(role: DeviceRole | null, userRole: string): boolean {
  return role === "owner" || userRole === "ADMIN";
}
