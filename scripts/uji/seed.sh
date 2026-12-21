#!/usr/bin/env bash
# Seed DB uji lokal + tulis docs/uji-blackbox/akun-uji.md (di-gitignore).
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . .uji-local/secrets.env; set +a
scripts/uji/compose.sh --profile tools run --rm -e UJI_PASSWORD -v "$PWD/scripts/uji/seed.mjs:/app/seed.mjs:ro" backend-migrate node seed.mjs
cat > docs/uji-blackbox/akun-uji.md <<EOT
# Akun uji (LOKAL saja, jangan di-commit)

| Peran | Email | Password |
|---|---|---|
| Pemilik | pemilik@uji.local | ${UJI_PASSWORD} |
| Kolaborator | kolaborator@uji.local | ${UJI_PASSWORD} |
| Tanpa akses | tanpaakses@uji.local | ${UJI_PASSWORD} |
| Admin | admin@uji.local | ${UJI_PASSWORD} |

Dashboard: http://localhost:3001 · Mailpit: http://localhost:8025
Perangkat: BMS-UJI-001 (terverifikasi, 1 kolaborator), BMS-UJI-002 (belum terverifikasi).
Skrip screenshot mengubah sebagian data (mis. password pada A13); jalankan scripts/uji/seed.sh untuk reset.
