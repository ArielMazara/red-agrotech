#!/usr/bin/env bash
# Respalda N8N completo (flujos, credenciales y clave de cifrado) sin detenerlo.
#
# Uso:   ./nube/respaldar-n8n.sh [contenedor]
# Sin contenedor usa el de nube/docker-compose.yml. Guarda en ~/agrotech-backups/n8n
# (o en $BACKUP_DIR/n8n). Con BACKUP_RETENTION_DAYS borra los de más de N días.
#
# El archivo tiene la clave que abre las contraseñas de Gmail y WhatsApp: es secreto.
set -euo pipefail
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESTINO="${BACKUP_DIR:-$HOME/agrotech-backups}/n8n"
CONTENEDOR="${1:-$(docker compose -f "$AQUI/docker-compose.yml" ps -q n8n)}"
if [ -z "$CONTENEDOR" ]; then echo "N8N no está prendido: no hay qué respaldar." >&2; exit 1; fi

mkdir -p "$DESTINO"
ARCHIVO="$DESTINO/n8n-$(date +%F_%H%M%S).tar.gz"
trap 'rm -f "${ARCHIVO:?}.parcial"' EXIT

# VACUUM INTO saca una copia coherente de la base aunque N8N esté escribiendo; copiar el archivo no.
docker exec -i "$CONTENEDOR" sh -s > "$ARCHIVO.parcial" <<'DENTRO'
set -e
umask 077
T="$(mktemp -d)"
trap 'rm -rf "${T:?}"' EXIT
cd /home/node/.n8n
test -s config || { echo "Falta la clave de cifrado de N8N" >&2; exit 1; }
COPIA="$T/database.sqlite" node --no-warnings -e '
  const { DatabaseSync } = require("node:sqlite");
  const { COPIA } = process.env;
  new DatabaseSync("database.sqlite", { readOnly: true }).prepare("VACUUM INTO ?").run(COPIA);
  const [r] = new DatabaseSync(COPIA, { readOnly: true }).prepare("PRAGMA integrity_check").all();
  if (r.integrity_check !== "ok") throw new Error("La copia de la base de N8N está dañada");
' >&2
cp config "$T/"
for carpeta in nodes storage; do [ ! -d "$carpeta" ] || cp -r "$carpeta" "$T/"; done
tar -czf - -C "$T" .
DENTRO

LISTA="$(tar -tzf "$ARCHIVO.parcial")"
for necesario in ./config ./database.sqlite; do
  grep -qxF "$necesario" <<<"$LISTA" || { echo "Al respaldo le falta $necesario" >&2; exit 1; }
done
mv "$ARCHIVO.parcial" "$ARCHIVO"
echo "Listo: $ARCHIVO ($(du -h "$ARCHIVO" | cut -f1))"

if [ -n "${BACKUP_RETENTION_DAYS:-}" ]; then
  find "${DESTINO:?}" -maxdepth 1 -name 'n8n-*.tar.gz' -mtime +"$BACKUP_RETENTION_DAYS" -delete
fi
