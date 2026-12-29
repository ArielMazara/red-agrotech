#!/usr/bin/env bash
# Respaldo diario del servidor: base, documentos y N8N. Una vez por semana además restaura
# el último backup de la base en una descartable, para comprobar que sirve.
#
# Uso:   ./nube/respaldo-diario.sh [--verificar]     (--verificar: comprobar hoy también)
#
# Lee de ~/.config/agrotech (todos con chmod 600):
#   db_url         la DATABASE_URL (Session Pooler, puerto 5432)
#   supabase.env   SUPABASE_URL y SUPABASE_SECRET_KEY
#   ping_url       opcional: dirección de Healthchecks.io. Si un día no recibe el aviso de que
#                  salió bien, manda un email. Sirve también si el servidor se apagó.
# shellcheck disable=SC2329  # las funciones se llaman a través de «paso»
set -uo pipefail
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$AQUI")"
CONFIG="${AGROTECH_CONFIG_DIR:-$HOME/.config/agrotech}"
export BACKUP_DIR="${BACKUP_DIR:-$HOME/agrotech-backups}"
export BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
export AGROTECH_DB_URL_FILE="$CONFIG/db_url"
CLAVES="$CONFIG/supabase.env"
MARCA="$BACKUP_DIR/.ultima-verificacion"
FALLAS=()

mkdir -p "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/.en-curso"
if ! flock -n 9; then echo "Ya hay un respaldo en curso." >&2; exit 1; fi

paso() {
  local nombre="$1"
  shift
  echo "== $nombre"
  # Si un paso falla se sigue con los demás: mejor dos respaldos de tres que ninguno.
  "$@" </dev/null || FALLAS+=("$nombre")
}

documentos() {
  if [ ! -s "$CLAVES" ]; then echo "Falta $CLAVES" >&2; return 1; fi
  docker run --rm --network host --user "$(id -u):$(id -g)" \
    -v "$REPO:/repo:ro" -v "$CLAVES:/claves/supabase.env:ro" -v "$BACKUP_DIR:/respaldos" \
    -e AGROTECH_SUPABASE_FILE=/claves/supabase.env -e BACKUP_DIR=/respaldos \
    node:22-alpine node /repo/scripts/backup-documentos.js
}

verificar() {
  local ultimo
  ultimo="$(find "$BACKUP_DIR" -maxdepth 1 -name 'agrotech-backup-*.sql' | sort | tail -1)"
  [ -n "$ultimo" ] || return 1
  "$REPO/scripts/verificar-backup.sh" "$ultimo" && touch "$MARCA"
}

paso "Base de datos" "$REPO/scripts/backup-db.sh"
paso "Documentos" documentos
paso "N8N" "$AQUI/respaldar-n8n.sh"
if [ "${1:-}" = "--verificar" ] || [ -z "$(find "$MARCA" -mtime -6 2>/dev/null)" ]; then
  paso "Restauración de prueba" verificar
fi

if [ "${#FALLAS[@]}" -eq 0 ]; then
  RESULTADO="Respaldo completo"
  ESTADO=0
else
  RESULTADO="FALLÓ: $(printf '%s, ' "${FALLAS[@]}" | sed 's/, $//')"
  ESTADO=1
fi
echo "$RESULTADO"

# El aviso lleva solo qué pasos fallaron: ni datos ni claves.
if [ -s "$CONFIG/ping_url" ]; then
  curl -fsS -m 10 --retry 5 -o /dev/null --data-raw "$RESULTADO" "$(tr -d '[:space:]' < "$CONFIG/ping_url")/$ESTADO" ||
    echo "No se pudo avisar a Healthchecks.io" >&2
fi
exit "$ESTADO"
