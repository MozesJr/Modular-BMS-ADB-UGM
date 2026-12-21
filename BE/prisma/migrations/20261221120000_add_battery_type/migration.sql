-- Tipe baterai per device. Additive: tidak ada DROP/RESET, kolom baru di Device nullable.
-- Tipe bawaan di-insert di sini (bukan lewat script seed) karena deploy hanya menjalankan `prisma migrate deploy`.

-- CreateTable
CREATE TABLE "BatteryType" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "chemistry" TEXT NOT NULL,
    "cellMinV" DOUBLE PRECISION NOT NULL,
    "cellNominalV" DOUBLE PRECISION NOT NULL,
    "cellMaxV" DOUBLE PRECISION NOT NULL,
    "cellWarnLowV" DOUBLE PRECISION,
    "cellWarnHighV" DOUBLE PRECISION,
    "socCurve" JSONB,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatteryType_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "batteryTypeId" TEXT,
ADD COLUMN     "ratedCapacityAh" DOUBLE PRECISION;

-- CreateIndex
CREATE UNIQUE INDEX "BatteryType_code_key" ON "BatteryType"("code");

-- CreateIndex
CREATE INDEX "Device_batteryTypeId_idx" ON "Device"("batteryTypeId");

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_batteryTypeId_fkey" FOREIGN KEY ("batteryTypeId") REFERENCES "BatteryType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tipe bawaan. Kurva LiFePO4 = tabel yang selama ini dipakai FE (+ titik 3.65 V = 100% agar kurva berakhir di cellMaxV); kurva Li-ion = OCV generik, belum dikalibrasi ke sel HLY.
INSERT INTO "BatteryType" ("id", "code", "name", "chemistry", "cellMinV", "cellNominalV", "cellMaxV", "cellWarnLowV", "cellWarnHighV", "socCurve", "isSystem", "updatedAt")
VALUES
  ('bt_lifepo4', 'LIFEPO4', 'LiFePO4', 'LiFePO4', 2.50, 3.20, 3.65, 3.00, 3.55,
   '[[2.50,0],[2.90,5],[3.10,10],[3.20,20],[3.25,30],[3.28,40],[3.30,50],[3.32,60],[3.33,70],[3.34,80],[3.35,90],[3.40,99],[3.45,100],[3.65,100]]'::jsonb,
   true, CURRENT_TIMESTAMP),
  ('bt_liion_hly', 'LIION_HLY', 'Li-ion HLY', 'Li-ion', 3.00, 3.60, 4.20, 3.30, 4.15,
   '[[3.00,0],[3.30,5],[3.50,10],[3.60,20],[3.68,30],[3.73,40],[3.79,50],[3.85,60],[3.92,70],[3.98,80],[4.08,90],[4.20,100]]'::jsonb,
   true, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

-- Backfill: hanya device yang belum punya tipe. Device yang dibuat SETELAH migration ini tetap NULL.
UPDATE "Device"
SET "batteryTypeId" = (SELECT "id" FROM "BatteryType" WHERE "code" = 'LIFEPO4')
WHERE "batteryTypeId" IS NULL;
