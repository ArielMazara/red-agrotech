#!/usr/bin/env bash
# Carga un respaldo de respaldar-n8n.sh en el N8N de nube/docker-compose.yml.
# Solo trabaja sobre un N8N vacío: nunca pisa uno que ya tenga datos.
#
# Uso:   ./nube/restaurar-n8n.sh ruta/al/n8n-AAAA-MM-DD_HHMMSS.tar.gz
set -euo pipefail

ARCHIVO="${1:-}"
if [ ! -s "$ARCHIVO" ]; then echo "Uso: $0 ruta/al/n8n-....tar.gz" >&2; exit 1; fi
ARCHIVO="$(realpath "$ARCHIVO")"
cd "$(dirname "${BASH_SOURCE[0]}")"

if [ -n "$(docker compose ps -q n8n)" ]; then
  echo "N8N está prendido. Apagalo primero: cd nube && docker compose down" >&2
  exit 1
fi
docker compose run --rm -T --no-deps --entrypoint sh n8n -c '
  cd /home/node/.n8n
  if [ -e database.sqlite ] || [ -e config ]; then
    echo "Este N8N ya tiene datos: no se tocó nada. Mirá «Recuperar N8N» en nube/README.md." >&2
    exit 1
  fi
  tar -xzf - && chmod 600 config
' < "$ARCHIVO"
echo "Listo. Prendelo con: cd nube && docker compose up -d"
