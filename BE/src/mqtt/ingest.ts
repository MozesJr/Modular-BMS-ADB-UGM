import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { broadcast } from "@/lib/ws";
import { log } from "@/lib/logger";
import { incr, runtime } from "@/lib/runtime-state";
import { KeyedQueue } from "@/lib/keyed-queue";
import type { BmsDevicePayload } from "@/mqtt/schema";
import { getProvisionLimiter } from "@/mqtt/provision-limit";

// Pipeline ingestion: antrean bounded per device -> satu transaksi batch per pesan.
// Query per pesan KONSTAN (±5) berapa pun jumlah pack/cell (sebelumnya 1 + packs×(1+cells)).

export interface IngestJob {
  deviceId: string; // = Device.serialNumber
  payload: BmsDevicePayload;
  recordedAt: Date; // waktu efektif (lihat mqtt/timestamp.ts)
  receivedAt: Date; // waktu server menerima pesan
}

const intEnv = (name: string, fallback: number) => {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

// ---------- persistence ----------

// Diformat sebagai literal timestamp UTC; kolom Prisma bertipe TIMESTAMP(3) tanpa zona waktu.
const ts = (d: Date) => Prisma.sql`${d.toISOString()}::timestamp`;
const NOW_UTC = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

// Dilempar bila serial belum dikenal dan kuota auto-provision per jam sudah habis (pesan dibuang).
export class ProvisionLimitedError extends Error {
  constructor(readonly serialNumber: string) {
    super("auto-provision limit reached");
  }
}

async function ensureDevice(serialNumber: string) {
  const existing = await prisma.device.findUnique({
    where: { serialNumber },
    select: { id: true, serialNumber: true },
  });
  if (existing) return existing;
  if (!getProvisionLimiter().tryAcquire()) throw new ProvisionLimitedError(serialNumber);
  try {
    return await prisma.device.create({
      data: { serialNumber },
      select: { id: true, serialNumber: true },
    });
  } catch (err) {
    // Balapan pembuatan device (mis. proses lain): baris sudah ada, ambil saja.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return prisma.device.findUniqueOrThrow({
        where: { serialNumber },
        select: { id: true, serialNumber: true },
      });
    }
    throw err;
  }
}

export interface PersistResult {
  device: { id: string; serialNumber: string };
  packsUpdated: number;
  updatedPackIndexes: number[];
  packsStale: number; // state terbaru tidak ditimpa karena pesan lebih lama
  historyDuplicates: number;
}

export async function persistSnapshot(job: IngestJob): Promise<PersistResult> {
  const { payload, recordedAt, receivedAt } = job;
  const device = await ensureDevice(job.deviceId);

  return prisma.$transaction(
    async (tx) => {
      // 0) Device.lastSeen = waktu server menerima paket ini — sumber freshness FE (live/stale/offline,
      // lihat FE/src/lib/freshness.ts). Guard staleness sama seperti Pack.recordedAt di bawah, supaya
      // pesan yang datang terlambat/kacau urutan tidak memundurkan lastSeen.
      await tx.$executeRaw(Prisma.sql`
        UPDATE "Device" SET "lastSeen" = ${ts(receivedAt)}
        WHERE "id" = ${device.id} AND ("lastSeen" IS NULL OR "lastSeen" <= ${ts(receivedAt)})`);

      // 1) State terbaru per pack. Hanya menimpa bila pesan ini tidak lebih lama dari yang tersimpan.
      const packValues = payload.packs.map(
        (p) =>
          Prisma.sql`(${randomUUID()}, ${p.index}, ${device.id}, ${p.temperature}, ${p.balancerConnected}, ${
            p.current ?? null
          }, ${p.power ?? null}, ${p.soc ?? null}::double precision, ${p.remainingCapacity ?? null}::double precision, ${
            p.capacity ?? null
          }::double precision, ${p.balancing ?? null}::boolean, ${ts(recordedAt)}, ${ts(receivedAt)}, ${NOW_UTC})`,
      );
      const updatedPacks = await tx.$queryRaw<{ id: string; index: number }[]>(Prisma.sql`
        INSERT INTO "Pack" ("id","index","deviceId","temperature","balancerConnected","current","power","soc","remainingCapacity","capacity","balancing","recordedAt","receivedAt","updatedAt")
        VALUES ${Prisma.join(packValues)}
        ON CONFLICT ("deviceId","index") DO UPDATE SET
          "temperature" = EXCLUDED."temperature",
          "balancerConnected" = EXCLUDED."balancerConnected",
          "current" = EXCLUDED."current",
          "power" = EXCLUDED."power",
          "soc" = EXCLUDED."soc",
          "remainingCapacity" = EXCLUDED."remainingCapacity",
          "capacity" = EXCLUDED."capacity",
          "balancing" = EXCLUDED."balancing",
          "recordedAt" = EXCLUDED."recordedAt",
          "receivedAt" = EXCLUDED."receivedAt",
          "updatedAt" = EXCLUDED."updatedAt"
        WHERE "Pack"."recordedAt" IS NULL OR "Pack"."recordedAt" <= EXCLUDED."recordedAt"
        RETURNING "id","index"`);

      // 2) State terbaru per cell — hanya untuk pack yang benar-benar diperbarui di langkah 1.
      const packIdByIndex = new Map(updatedPacks.map((r) => [r.index, r.id]));
      const cellValues: Prisma.Sql[] = [];
      for (const pack of payload.packs) {
        const packId = packIdByIndex.get(pack.index);
        if (!packId) continue;
        for (const cell of pack.cells) {
          cellValues.push(Prisma.sql`(${randomUUID()}, ${cell.index}, ${packId}, ${cell.voltage}, ${NOW_UTC})`);
        }
      }
      if (cellValues.length > 0) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "Cell" ("id","index","packId","voltage","updatedAt")
          VALUES ${Prisma.join(cellValues)}
          ON CONFLICT ("packId","index") DO UPDATE SET
            "voltage" = EXCLUDED."voltage",
            "updatedAt" = EXCLUDED."updatedAt"`);
      }

      // 3) History: selalu disimpan; duplikat (unique) dilewati -> idempoten terhadap redelivery.
      const packHistory: Prisma.PackHistoryCreateManyInput[] = [];
      const cellHistory: Prisma.CellHistoryCreateManyInput[] = [];
      for (const pack of payload.packs) {
        packHistory.push({
          deviceId: device.id,
          packIndex: pack.index,
          temperature: pack.temperature,
          balancerConnected: pack.balancerConnected,
          current: pack.current ?? null,
          power: pack.power ?? null,
          soc: pack.soc ?? null,
          remainingCapacity: pack.remainingCapacity ?? null,
          capacity: pack.capacity ?? null,
          balancing: pack.balancing ?? null,
          recordedAt,
          receivedAt,
        });
        for (const cell of pack.cells) {
          cellHistory.push({
            deviceId: device.id,
            packIndex: pack.index,
            cellIndex: cell.index,
            voltage: cell.voltage,
            recordedAt,
          });
        }
      }
      const insertedPacks = await tx.packHistory.createMany({ data: packHistory, skipDuplicates: true });
      const insertedCells = await tx.cellHistory.createMany({ data: cellHistory, skipDuplicates: true });

      return {
        device,
        packsUpdated: updatedPacks.length,
        updatedPackIndexes: updatedPacks.map((p) => p.index),
        packsStale: payload.packs.length - updatedPacks.length,
        historyDuplicates:
          packHistory.length - insertedPacks.count + (cellHistory.length - insertedCells.count),
      };
    },
    { maxWait: 5_000, timeout: 15_000 },
  );
}

function isRetryable(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return err.code === "P2002" || err.code === "P2034"; // unique race / write conflict / deadlock
  }
  return err instanceof Error && /deadlock detected/i.test(err.message);
}

export async function persistWithRetry(job: IngestJob, attempts = 3): Promise<PersistResult> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await persistSnapshot(job);
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || i === attempts) break;
      incr("ingest.retried");
      await new Promise((r) => setTimeout(r, 50 * i));
    }
  }
  throw lastErr;
}

// ---------- antrean ----------

// Log "provision limited" dibatasi 1 per 30 detik (counter tetap akurat) agar banjir serial ngawur tidak membanjiri log.
let lastProvisionLogAt = 0;
function shouldLogProvisionLimited(): boolean {
  const now = Date.now();
  if (now - lastProvisionLogAt < 30_000) return false;
  lastProvisionLogAt = now;
  return true;
}

// Pesan lama yang tergeser dari antrean penuh: dicatat maks 1 per 30 detik (counter mqtt.dropped tetap akurat).
let lastDropLogAt = 0;

let queue: KeyedQueue<IngestJob> | null = null;

function getQueue(): KeyedQueue<IngestJob> {
  if (queue) return queue;
  queue = new KeyedQueue<IngestJob>({
    concurrency: intEnv("INGEST_CONCURRENCY", 4),
    maxPerKey: intEnv("INGEST_MAX_PER_DEVICE", 10_000), // 24 jam pada interval publish 10 dtk
    maxTotal: intEnv("INGEST_MAX_TOTAL", 20_000),
    worker: async (_key, job) => {
      const result = await persistWithRetry(job);
      incr("mqtt.stored");
      if (result.packsStale > 0) incr("ingest.stale_latest_skipped", result.packsStale);
      if (result.historyDuplicates > 0) incr("ingest.history_duplicates", result.historyDuplicates);

      // Broadcast HANYA dari objek hasil parse yang sudah tersimpan, dan hanya pack yang state terkininya berubah:
      // pesan lama (replay) masuk riwayat saja supaya dashboard tidak mundur ke data lama.
      const updated = new Set(result.updatedPackIndexes);
      const packs = job.payload.packs.filter((p) => updated.has(p.index));
      if (packs.length === 0) return;
      broadcast("bms:update", {
        id: result.device.id,
        serialNumber: result.device.serialNumber,
        timestamp: job.recordedAt.getTime(),
        receivedAt: job.receivedAt.getTime(),
        packs,
      });
    },
    onError: (key, err) => {
      if (err instanceof ProvisionLimitedError) {
        incr("mqtt.provision_limited");
        if (shouldLogProvisionLimited()) {
          log.warn("mqtt.provision_limited", { deviceId: key, maxPerHour: getProvisionLimiter().maxPerHour });
        }
        return;
      }
      incr("mqtt.failed");
      log.error("ingest.persist_failed", { deviceId: key, err });
    },
    onSettled: () => {
      runtime().ingestQueueDepth = queue?.size ?? 0;
    },
  });
  return queue;
}

export function enqueueIngest(job: IngestJob) {
  const q = getQueue();
  const result = q.enqueue(job.deviceId, job);
  runtime().ingestQueueDepth = q.size;
  if (result === "queued_dropped_oldest") {
    incr("mqtt.dropped");
    if (Date.now() - lastDropLogAt >= 30_000) {
      lastDropLogAt = Date.now();
      log.warn("ingest.dropped", { deviceId: job.deviceId, reason: result });
    }
  }
  if (result === "rejected_full" || result === "rejected_closed") {
    incr("mqtt.dropped");
    log.warn("ingest.dropped", { deviceId: job.deviceId, reason: result });
  }
  return result;
}

// Dipanggil saat shutdown: berhenti menerima, tunggu yang sedang berjalan. Mengembalikan sisa.
export async function drainIngest(timeoutMs: number): Promise<number> {
  return getQueue().drain(timeoutMs);
}
