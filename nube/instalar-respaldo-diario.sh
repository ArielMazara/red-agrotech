#!/usr/bin/env bash
# Programa nube/respaldo-diario.sh todas las madrugadas a las 3:30 (hora de Mendoza).
# Es para el servidor. En la PC sigue el de los viernes: scripts/instalar-backup-semanal.sh
#
# Uso:   ./nube/instalar-respaldo-diario.sh [--ver | --desinstalar]
set -euo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNIDADES="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
CONFIG="$HOME/.config/agrotech"
NOMBRE=agrotech-respaldo-diario

servicio() {
  cat <<UNIT
[Unit]
Description=Respaldo diario de AgroTech (base, documentos y N8N)

[Service]
Type=oneshot
ExecStart="$AQUI/respaldo-diario.sh"
TimeoutStartSec=1h
UNIT
}

temporizador() {
  cat <<UNIT
[Unit]
Description=Respaldo diario de AgroTech

[Timer]
OnCalendar=*-*-* 03:30:00 America/Argentina/Mendoza
Persistent=true

[Install]
WantedBy=timers.target
UNIT
}

case "${1:-}" in
  --ver) servicio; echo; temporizador; exit 0 ;;
  --desinstalar)
    systemctl --user disable --now "$NOMBRE.timer" 2>/dev/null || true
    rm -f "${UNIDADES:?}/${NOMBRE:?}.service" "${UNIDADES:?}/${NOMBRE:?}.timer"
    systemctl --user daemon-reload
    echo "Desinstalado. Los respaldos guardados no se tocaron."
    exit 0 ;;
  "") ;;
  *) echo "Opción desconocida: $1" >&2; exit 1 ;;
esac

for archivo in db_url supabase.env; do
  if [ ! -s "$CONFIG/$archivo" ]; then echo "Falta $CONFIG/$archivo. Mirá nube/README.md" >&2; exit 1; fi
  if [ "$(stat -c %a "$CONFIG/$archivo")" != 600 ]; then echo "Corré: chmod 600 $CONFIG/$archivo" >&2; exit 1; fi
done

mkdir -p "$UNIDADES"
servicio > "$UNIDADES/$NOMBRE.service"
temporizador > "$UNIDADES/$NOMBRE.timer"
systemctl --user daemon-reload
systemctl --user enable --now "$NOMBRE.timer"
# Sin esto, el temporizador se detiene al cerrar la sesión SSH.
loginctl enable-linger "$USER"
systemctl --user list-timers "$NOMBRE.timer" --no-pager | head -2
echo "Probalo ahora: systemctl --user start $NOMBRE && journalctl --user -u $NOMBRE -n 40 --no-pager"
