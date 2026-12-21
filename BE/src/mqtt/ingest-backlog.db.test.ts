import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Reproduksi replay publisher setelah koneksi putus 25 menit. Butuh Postgres sekali-pakai (lihat ingest.db.test.ts).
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

const broadcast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ws", () => ({ broadcast }));

const d = safe ? describe : describe.skip;

d("ingestion: burst backlog 25 menit", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let ingest: typeof import("./ingest");
  let resolveRecordedAt: typeof import("./timestamp").resolveRecordedAt;
  let runtime: typeof import("@/lib/runtime-state").runtime;

  const COUNT = 150; // 25 menit pada interval 10 detik
  const now = Date.now();
  const at = (n: number) => now - (COUNT - n) * 10_000; // n = 1 (terlama) .. COUNT (= sekarang)

  // temperature membawa nomor urut pesan
  const job = (deviceId: string, n: number) => {
    const receivedAt = new Date(now);
    const cells = [{ index: 0, voltage: 3.3 }, { index: 1, voltage: 3.31 }];
    return {
      deviceId,
      payload: {
        timestamp: at(n),
        packs: [{ index: 0, temperature: n, balancerConnected: true, current: 1, power: 10, soc: undefined,
          remainingCapacity: undefined, capacity: undefined, balancing: undefined, cells }],
      },
      recordedAt: resolveRecordedAt(at(n), receivedAt).recordedAt,
      receivedAt,
    };
  };
  const waitIdle = () => vi.waitFor(() => expect(runtime().ingestQueueDepth).toBe(0), { timeout: 30_000, interval: 50 });
  const load = async (serialNumber: string) => {
    const dev = await prisma.device.findUniqueOrThrow({ where: { serialNumber }, include: { packs: true } });
    return { dev, history: await prisma.packHistory.count({ where: { deviceId: dev.id } }) };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/prisma"));
    ingest = await import("./ingest");
    ({ resolveRecordedAt } = await import("./timestamp"));
    ({ runtime } = await import("@/lib/runtime-state"));
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("semua pesan tersimpan, state terkini = yang paling baru, redelivery di-skip", async () => {
    const s = `TEST-BURST-${now}`;
    for (let n = 1; n <= COUNT; n++) ingest.enqueueIngest(job(s, n));
    await waitIdle();
    const first = await load(s);
    expect(first.history).toBe(COUNT);
    expect(first.dev.packs[0].temperature).toBe(COUNT);
    expect(runtime().counters["mqtt.dropped"] ?? 0).toBe(0);

    broadcast.mockClear();
    for (let n = 1; n <= 20; n++) ingest.enqueueIngest(job(s, n)); // redelivery QoS 1
    await waitIdle();
    const again = await load(s);
    expect(again.history).toBe(COUNT);
    expect(again.dev.packs[0].temperature).toBe(COUNT);
    expect(broadcast).not.toHaveBeenCalled();
  }, 60_000);

  it("backlog yang tiba SESUDAH data terbaru: masuk riwayat, tidak mengubah state dan tidak disiarkan", async () => {
    const s = `TEST-LATE-${now}`;
    broadcast.mockClear();
    ingest.enqueueIngest(job(s, COUNT));
    for (let n = 1; n < COUNT; n++) ingest.enqueueIngest(job(s, n));
    await waitIdle();
    const r = await load(s);
    expect(r.history).toBe(COUNT);
    expect(r.dev.packs[0].temperature).toBe(COUNT);
    expect(r.dev.packs[0].recordedAt?.getTime()).toBe(at(COUNT));
    expect(broadcast).toHaveBeenCalledTimes(1);
  }, 60_000);
});
