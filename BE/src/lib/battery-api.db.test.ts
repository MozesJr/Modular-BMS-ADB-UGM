import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Integrasi DB sekali-pakai: route handler dipanggil langsung dengan access token sungguhan.
// Hanya konteks request Next (headers() dan cookie Auth.js) yang di-mock.
const request = vi.hoisted(() => ({ authorization: null as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(request.authorization ? { authorization: request.authorization } : {}),
}));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const url = process.env.TEST_DATABASE_URL;
const safe = (() => {
  if (!url) return false;
  try {
    const u = new URL(url);
    return ["127.0.0.1", "localhost"].includes(u.hostname) && u.pathname.startsWith("/bms_test");
  } catch {
    return false;
  }
})();
if (url && !safe) throw new Error("TEST_DATABASE_URL ditolak: harus 127.0.0.1/localhost dan DB bernama bms_test*");

const d = safe ? describe : describe.skip;

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

d("API tipe baterai (DB nyata sekali-pakai)", () => {
  const tag = `${Date.now()}`;
  let prisma: typeof import("@/lib/prisma").prisma;
  let types: typeof import("@/app/api/battery-types/route");
  let typeById: typeof import("@/app/api/battery-types/[id]/route");
  let webDevices: typeof import("@/app/api/devices/route");
  let webDevice: typeof import("@/app/api/devices/[id]/route");
  let v1Devices: typeof import("@/app/api/v1/devices/route");
  let v1Device: typeof import("@/app/api/v1/devices/[id]/route");
  let v1Types: typeof import("@/app/api/v1/battery-types/route");
  let schemas: typeof import("@/contracts/schemas");
  let validation: typeof import("@/contracts/battery-type");
  const token: Record<string, string> = {};
  let deviceId = "";

  async function call(handler: Handler, as: string | null, method: string, body?: unknown, id = "") {
    request.authorization = as ? `Bearer ${token[as]}` : null;
    const req = new Request("http://test.local/x", { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const res = await handler(req, { params: Promise.resolve({ id }) });
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }

  const input = (over: Record<string, unknown> = {}) => ({
    code: `T${tag}`,
    name: "NMC tes",
    chemistry: "Li-ion",
    cellMinV: 3.0,
    cellNominalV: 3.6,
    cellMaxV: 4.2,
    cellWarnLowV: null,
    cellWarnHighV: null,
    socCurve: null,
    ...over,
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.JWT_ACCESS_SECRET = "test-access-secret-".padEnd(48, "x");
    process.env.NEXTAUTH_SECRET = "different-".padEnd(48, "y");
    ({ prisma } = await import("@/lib/prisma"));
    types = await import("@/app/api/battery-types/route");
    typeById = await import("@/app/api/battery-types/[id]/route");
    webDevices = await import("@/app/api/devices/route");
    webDevice = await import("@/app/api/devices/[id]/route");
    v1Devices = await import("@/app/api/v1/devices/route");
    v1Device = await import("@/app/api/v1/devices/[id]/route");
    v1Types = await import("@/app/api/v1/battery-types/route");
    schemas = await import("@/contracts/schemas");
    validation = await import("@/contracts/battery-type");
    const sessions = await import("@/lib/token-sessions");

    const users: Record<string, string> = {};
    for (const who of ["admin", "owner", "editor", "viewer", "stranger"]) {
      const u = await prisma.user.create({
        data: { email: `${who}-${tag}@battery.test`, passwordHash: "x", name: who, role: who === "admin" ? "ADMIN" : "USER" },
      });
      users[who] = u.id;
      token[who] = (await sessions.startSession(u)).accessToken;
    }
    const device = await prisma.device.create({
      data: {
        serialNumber: `BAT-${tag}`,
        ownerId: users.owner,
        collaborators: { create: [{ userId: users.editor, role: "editor" }, { userId: users.viewer, role: "viewer" }] },
      },
    });
    deviceId = device.id;
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("tipe bawaan hasil migration lolos validasi yang sama dengan input admin", async () => {
    const rows = await prisma.batteryType.findMany({ where: { isSystem: true } });
    expect(rows.map((r) => r.code).sort()).toEqual(["LIFEPO4", "LIION_HLY"]);
    for (const r of rows) expect(validation.UpdateBatteryTypeSchema.safeParse(r).error?.issues).toBeUndefined();
  });

  it("CRUD: hanya admin yang boleh menulis; semua user login boleh membaca", async () => {
    expect((await call(types.GET, null, "GET")).status).toBe(401);
    expect((await call(types.POST, "owner", "POST", input())).status).toBe(403);

    const created = await call(types.POST, "admin", "POST", input());
    expect(created.status).toBe(201);
    const id = created.json.id as string;

    const dup = await call(types.POST, "admin", "POST", input());
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("BATTERY_TYPE_CODE_TAKEN");

    const asUser = await call(types.GET, "viewer", "GET");
    expect(asUser.status).toBe(200);
    expect(asUser.json.every((t: any) => t.deviceCount === undefined)).toBe(true);
    const asAdmin = await call(types.GET, "admin", "GET");
    expect(asAdmin.json.find((t: any) => t.id === id).deviceCount).toBe(0);

    expect((await call(typeById.PUT, "owner", "PUT", input({ name: "x" }), id)).status).toBe(403);
    expect((await call(typeById.PUT, "admin", "PUT", input({ name: "Diubah" }), id)).json.name).toBe("Diubah");
    expect((await call(typeById.DELETE, "owner", "DELETE", undefined, id)).status).toBe(403);
    expect((await call(typeById.DELETE, "admin", "DELETE", undefined, id)).status).toBe(200);
    expect((await call(typeById.GET, "admin", "GET", undefined, id)).status).toBe(404);
  });

  it("validasi: 400 dengan path per field", async () => {
    const r = await call(types.POST, "admin", "POST", input({ code: `V${tag}`, cellWarnLowV: 2.0, socCurve: [[3.0, 0], [3.9, 100]] }));
    expect(r.status).toBe(400);
    expect(r.json.error.details.map((x: any) => x.path)).toEqual(expect.arrayContaining(["cellWarnLowV", "socCurve.1"]));
  });

  it("tipe sistem: boleh diedit, tidak boleh dihapus, code tidak boleh diubah", async () => {
    const hly = await prisma.batteryType.findUniqueOrThrow({ where: { code: "LIION_HLY" } });
    const body = {
      name: hly.name, chemistry: hly.chemistry, cellMinV: hly.cellMinV, cellNominalV: hly.cellNominalV, cellMaxV: hly.cellMaxV,
      cellWarnLowV: hly.cellWarnLowV, cellWarnHighV: hly.cellWarnHighV, socCurve: hly.socCurve,
    };
    const edited = await call(typeById.PUT, "admin", "PUT", { ...body, socCurve: [[3.0, 0], [3.8, 55], [4.2, 100]] }, hly.id);
    expect(edited.status).toBe(200);
    expect(edited.json.socCurve).toHaveLength(3);

    const recode = await call(typeById.PUT, "admin", "PUT", { ...body, code: "LAIN" }, hly.id);
    expect(recode.status).toBe(400);
    expect(recode.json.error.details[0].path).toBe("code");

    const del = await call(typeById.DELETE, "admin", "DELETE", undefined, hly.id);
    expect(del.status).toBe(409);
    expect(del.json.error.code).toBe("BATTERY_TYPE_SYSTEM");
    await call(typeById.PUT, "admin", "PUT", body, hly.id); // kembalikan kurva
  });

  it("hapus tipe yang masih dipakai -> 409 + jumlah device", async () => {
    const t = (await call(types.POST, "admin", "POST", input({ code: `U${tag}` }))).json;
    await prisma.device.update({ where: { id: deviceId }, data: { batteryTypeId: t.id } });
    const del = await call(typeById.DELETE, "admin", "DELETE", undefined, t.id);
    expect(del.status).toBe(409);
    expect(del.json.error.code).toBe("BATTERY_TYPE_IN_USE");
    expect(del.json.error.details).toEqual([{ path: "deviceCount", message: "1" }]);
    await prisma.device.update({ where: { id: deviceId }, data: { batteryTypeId: null } });
  });

  describe.each([
    ["web", () => webDevice.PATCH],
    ["v1", () => v1Device.PATCH],
  ])("PATCH device (%s)", (api, patch) => {
    it("owner boleh; editor & viewer 403; editor tetap boleh ubah nama", async () => {
      const body = { batteryTypeId: "bt_liion_hly", ratedCapacityAh: 30 };
      expect((await call(patch(), "editor", "PATCH", body, deviceId)).status).toBe(403);
      expect((await call(patch(), "viewer", "PATCH", body, deviceId)).status).toBe(403);
      expect((await call(patch(), "editor", "PATCH", { name: "ganti", ratedCapacityAh: 1 }, deviceId)).status).toBe(403);
      expect((await call(patch(), "viewer", "PATCH", { name: "ganti" }, deviceId)).status).toBe(403);
      expect((await call(patch(), "editor", "PATCH", { name: `nama-${api}` }, deviceId)).status).toBe(200);

      const ok = await call(patch(), "owner", "PATCH", body, deviceId);
      expect(ok.status).toBe(200);
      expect(ok.json.batteryType.code).toBe("LIION_HLY");
      expect(ok.json.ratedCapacityAh).toBe(30);
      expect(ok.json.name).toBe(`nama-${api}`);
    });

    it("batteryTypeId tidak ada -> 400; body kosong -> 400; null mengosongkan", async () => {
      const bad = await call(patch(), "owner", "PATCH", { batteryTypeId: "tidak-ada" }, deviceId);
      expect(bad.status).toBe(400);
      expect(bad.json.error.details[0].path).toBe("batteryTypeId");
      expect((await call(patch(), "owner", "PATCH", {}, deviceId)).status).toBe(400);
      const cleared = await call(patch(), "owner", "PATCH", { batteryTypeId: null }, deviceId);
      expect(cleared.status).toBe(200);
      expect(cleared.json.batteryType ?? null).toBeNull();
    });
  });

  it("admin bukan anggota: boleh lewat web, 404 di v1", async () => {
    const web = await call(webDevice.PATCH, "admin", "PATCH", { batteryTypeId: "bt_lifepo4" }, deviceId);
    expect(web.status).toBe(200);
    expect((await call(webDevice.PATCH, "admin", "PATCH", { name: "x" }, deviceId)).status).toBe(403);
    expect((await call(v1Device.PATCH, "admin", "PATCH", { batteryTypeId: "bt_lifepo4" }, deviceId)).status).toBe(404);
    expect((await call(webDevice.PATCH, "stranger", "PATCH", { batteryTypeId: "bt_lifepo4" }, deviceId)).status).toBe(403);
  });

  it("list & detail (web + v1) menyertakan batteryType lengkap; v1 menghilangkannya bila kosong", async () => {
    await prisma.device.update({ where: { id: deviceId }, data: { batteryTypeId: "bt_lifepo4" } });
    const wl = await call(webDevices.GET as Handler, "owner", "GET");
    const wd = await call(webDevice.GET, "owner", "GET", undefined, deviceId);
    const vl = await call(v1Devices.GET as Handler, "owner", "GET");
    const vd = await call(v1Device.GET, "owner", "GET", undefined, deviceId);
    for (const found of [wl.json.find((x: any) => x.id === deviceId), wd.json, vl.json.items.find((x: any) => x.id === deviceId), vd.json]) {
      expect(found.batteryType).toMatchObject({ code: "LIFEPO4", cellMaxV: 3.65 });
      expect(found.batteryType.socCurve.length).toBeGreaterThan(2);
    }
    expect(schemas.DeviceDetailSchema.safeParse(vd.json).error?.issues).toBeUndefined();

    await prisma.device.update({ where: { id: deviceId }, data: { batteryTypeId: null } });
    const empty = await call(v1Device.GET, "owner", "GET", undefined, deviceId);
    expect("batteryType" in empty.json).toBe(false);
    expect((await call(webDevice.GET, "owner", "GET", undefined, deviceId)).json.batteryType).toBeNull();
  });

  it("v1 GET /battery-types: wajib login, semua user, tanpa deviceCount", async () => {
    expect((await call(v1Types.GET as Handler, null, "GET")).status).toBe(401);
    const r = await call(v1Types.GET as Handler, "viewer", "GET");
    expect(r.status).toBe(200);
    expect(schemas.BatteryTypeListSchema.safeParse(r.json).error?.issues).toBeUndefined();
    expect(r.json.items.map((t: any) => t.code)).toEqual(expect.arrayContaining(["LIFEPO4", "LIION_HLY"]));
    expect(r.json.items.some((t: any) => "deviceCount" in t)).toBe(false);
  });

  it("klaim device boleh sekaligus memilih tipe", async () => {
    const r = await call(v1Devices.POST as Handler, "stranger", "POST", { serialNumber: `CLAIM-${tag}`, batteryTypeId: "bt_liion_hly" });
    expect(r.status).toBe(201);
    expect(r.json.batteryType.code).toBe("LIION_HLY");
    const w = await call(webDevices.POST as Handler, "stranger", "POST", { serialNumber: `CLAIMW-${tag}`, batteryTypeId: "salah" });
    expect(w.status).toBe(400);
  });
});
