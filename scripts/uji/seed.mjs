// Seed uji black box (LOKAL). Dijalankan di dalam container migrator oleh scripts/uji/seed.sh.
// Idempoten: menghapus seluruh isi DB uji lalu mengisi ulang.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.DATABASE_URL ?? "";
if (!url.includes("@postgres-uji:5432/bms_uji")) throw new Error("Menolak seed: DATABASE_URL bukan DB uji lokal");

const prisma = new PrismaClient();
const password = process.env.UJI_PASSWORD;
const passwordHash = await bcrypt.hash(password, 12);

await prisma.device.deleteMany();
await prisma.user.deleteMany();

const mk = (email, name, role = "USER") => prisma.user.create({ data: { email, name, role, passwordHash } });
const pemilik = await mk("pemilik@uji.local", "Pemilik Uji");
const kolaborator = await mk("kolaborator@uji.local", "Kolaborator Uji");
await mk("tanpaakses@uji.local", "Tanpa Akses Uji");
await mk("admin@uji.local", "Admin Uji", "ADMIN");

const utama = await prisma.device.create({
  data: { serialNumber: "BMS-UJI-001", name: "Baterai Uji Terverifikasi", ownerId: pemilik.id, verified: true,
    collaborators: { create: { userId: kolaborator.id, role: "viewer" } } },
});
await prisma.device.create({
  data: { serialNumber: "BMS-UJI-002", name: "Baterai Uji Belum Verifikasi", ownerId: pemilik.id, verified: false },
});

// Histori 7 hari, 1 sampel/menit, 2 pack x 8 cell (siklus charge/discharge harian).
const series = `generate_series(date_trunc('minute', now() AT TIME ZONE 'UTC') - interval '7 days',
                                date_trunc('minute', now() AT TIME ZONE 'UTC') - interval '1 minute', interval '1 minute') AS g(t)
                CROSS JOIN generate_series(1,2) AS p(pack)`;
const phase = `(2*pi()*extract(epoch FROM t)/86400.0 + p.pack*0.4)`;
await prisma.$executeRawUnsafe(`
  INSERT INTO "PackHistory" ("id","deviceId","packIndex","temperature","balancerConnected","current","power","soc","remainingCapacity","capacity","balancing","recordedAt","receivedAt")
  SELECT gen_random_uuid()::text, '${utama.id}', p.pack,
         round((29 + 3*sin(${phase}) + p.pack*0.5 + random()*0.4)::numeric,1), true,
         round((2.5*cos(${phase}) + random()*0.3 - 0.15)::numeric,2),
         round(((2.5*cos(${phase}))*26.6)::numeric,2),
         round((60 - 25*sin(${phase}))::numeric), round(((60 - 25*sin(${phase}))*0.3)::numeric,1), 30,
         random() < 0.2, t, t
  FROM ${series}`);
await prisma.$executeRawUnsafe(`
  INSERT INTO "CellHistory" ("id","deviceId","packIndex","cellIndex","voltage","recordedAt")
  SELECT gen_random_uuid()::text, '${utama.id}', p.pack, c.cell,
         round((3.32 - 0.05*sin(${phase}) + (c.cell-4)*0.002 + random()*0.004)::numeric,3), t
  FROM ${series} CROSS JOIN generate_series(1,8) AS c(cell)`);

console.log(JSON.stringify({
  users: await prisma.user.count(), devices: await prisma.device.count(),
  packHistory: await prisma.packHistory.count(), cellHistory: await prisma.cellHistory.count(),
}));
await prisma.$disconnect();
