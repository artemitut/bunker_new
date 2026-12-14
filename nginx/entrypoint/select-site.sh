#!/bin/sh
# Вибір конфігурації сайту: HTTPS, якщо є сертифікати в /etc/nginx/ssl, інакше HTTP.
set -eu

CERT=/etc/nginx/ssl/fullchain.pem
KEY=/etc/nginx/ssl/privkey.pem
ACTIVE_DIR=/etc/nginx/active

mkdir -p "$ACTIVE_DIR"

if [ -s "$CERT" ] && [ -s "$KEY" ]; then
  echo "[select-site] SSL certificates found: enabling HTTPS with HTTP -> HTTPS redirect"
  cp /etc/nginx/sites/https.conf "$ACTIVE_DIR/site.conf"
else
  echo "[select-site] No SSL certificates in /etc/nginx/ssl: serving HTTP only"
  cp /etc/nginx/sites/http.conf "$ACTIVE_DIR/site.conf"
fi

exec /docker-entrypoint.sh nginx -g 'daemon off;'
