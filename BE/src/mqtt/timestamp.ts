// Semantik waktu (lihat docs/MQTT-CONTRACT.md §3): jam device TIDAK dipercaya penuh.
//  - Lebih lama sampai MAX_BACKLOG_AGE_MS: diterima apa adanya. Publisher menahan pesan saat koneksi putus dan
//    mengirimnya sekaligus setelah tersambung; mengecapnya dengan waktu server membuat lubang di riwayat.
//  - Lebih lama dari itu (jam belum sinkron, millis() sejak boot, tahun 1970) atau di masa depan lebih dari
//    MAX_FUTURE_SKEW_MS: dipakai waktu server.
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
export const MAX_BACKLOG_AGE_MS = 24 * 60 * 60 * 1000;

export type ResolvedTime = {
  recordedAt: Date;
  source: "device" | "server";
};

export function resolveRecordedAt(deviceTimestampMs: number, receivedAt: Date): ResolvedTime {
  const age = receivedAt.getTime() - deviceTimestampMs; // negatif = jam device di depan server
  if (age > MAX_BACKLOG_AGE_MS || age < -MAX_FUTURE_SKEW_MS) return { recordedAt: receivedAt, source: "server" };
  return { recordedAt: new Date(deviceTimestampMs), source: "device" };
}
