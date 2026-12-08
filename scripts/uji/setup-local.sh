#!/usr/bin/env bash
# Membuat env, password broker, dan sertifikat SMTP KHUSUS LOKAL di .uji-local/ (di-gitignore).
# Aman diulang: file yang sudah ada tidak ditimpa.
set -euo pipefail
cd "$(dirname "$0")/../.."
L=.uji-local
mkdir -p "$L/mqtt" "$L/tls"
rand() { openssl rand -hex "${1:-16}"; }

if [ ! -f "$L/secrets.env" ]; then
  {
    echo "PG_PASSWORD=$(rand)"
    echo "NEXTAUTH_SECRET=$(rand 32)"
    echo "JWT_ACCESS_SECRET=$(rand 32)"
    echo "MQTT_BACKEND_PASSWORD=$(rand)"
    echo "MQTT_DEVICE_PASSWORD=$(rand)"
    echo "UJI_PASSWORD=Uji-$(rand 6)"
  } > "$L/secrets.env"
  chmod 600 "$L/secrets.env"
fi
set -a; . "$L/secrets.env"; set +a

cat > "$L/backend.env.test" <<EOT
DATABASE_URL=postgresql://bms_uji:${PG_PASSWORD}@postgres-uji:5432/bms_uji?schema=public&connection_limit=10
PORT=4000
NEXTAUTH_SECRET=${NEXTAUTH_SECRET}
NEXTAUTH_URL=http://localhost:4000
JWT_ACCESS_SECRET=${JWT_ACCESS_SECRET}
APP_URL=http://localhost:3001
WS_ALLOWED_ORIGINS=http://localhost:3001
WS_MAX_CONN_PER_USER=20
MQTT_BROKER_URL=mqtt://bms-mqtt:1883
MQTT_USERNAME=backend_service
MQTT_PASSWORD=${MQTT_BACKEND_PASSWORD}
GMAIL_USER=noreply@uji.local
GMAIL_APP_PASSWORD=bukan-kredensial-asli
NODE_EXTRA_CA_CERTS=/uji-tls/ca.crt
EOT

cat > "$L/frontend.env.test" <<EOT
BACKEND_URL=http://backend:4000
NEXTAUTH_SECRET=${NEXTAUTH_SECRET}
NEXTAUTH_URL=http://localhost:3001
AUTH_TRUST_HOST=true
EOT

if [ ! -f "$L/mqtt/password_file" ]; then
  docker run --rm -v "$PWD/$L/mqtt:/out" -e B="$MQTT_BACKEND_PASSWORD" -e D="$MQTT_DEVICE_PASSWORD" eclipse-mosquitto:2.0.22 sh -c \
    'mosquitto_passwd -b -c /out/password_file backend_service "$B" && mosquitto_passwd -b /out/password_file esp32_device "$D" && chmod 0644 /out/password_file'
fi

# CA lokal + sertifikat Mailpit yang mengaku smtp.gmail.com (hanya dipercaya container backend uji).
if [ ! -f "$L/tls/smtp.crt" ]; then
  T="$L/tls"
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=BMS Uji CA" -keyout "$T/ca.key" -out "$T/ca.crt" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=smtp.gmail.com" -keyout "$T/smtp.key" -out "$T/smtp.csr" 2>/dev/null
  printf 'subjectAltName=DNS:smtp.gmail.com\nextendedKeyUsage=serverAuth\n' > "$T/ext.cnf"
  openssl x509 -req -in "$T/smtp.csr" -CA "$T/ca.crt" -CAkey "$T/ca.key" -CAcreateserial -days 30 -extfile "$T/ext.cnf" -out "$T/smtp.crt" 2>/dev/null
  chmod 0644 "$T"/*.crt "$T"/smtp.key
fi
echo "Siap: $L/"
