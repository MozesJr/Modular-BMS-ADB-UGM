#!/usr/bin/env bash
# docker compose untuk stack uji lokal: scripts/uji/compose.sh up -d --build
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . .uji-local/secrets.env; set +a
exec docker compose -p bms-uji -f docker-compose.yml -f docker-compose.uji.yml "$@"
