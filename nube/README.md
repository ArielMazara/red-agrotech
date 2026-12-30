# AgroTech en la nube: servidor de N8N, rastreo GPS y respaldos

Todo esto se prueba gratis en la PC. El servidor se contrata recién para la presentación.
El porqué de cada decisión y los costos están en [el diseño](../docs/diseno/modulo-nube.md).

| Archivo | Para qué |
|---|---|
| `docker-compose.yml` | N8N, Traccar, el puente GPS y el túnel de Cloudflare |
| `traccar.xml` | Configuración de Traccar, sin claves |
| `puente-gps.js` | Pasa los puntos del GPS a AgroTech sin perderlos si la API no responde |
| `respaldo-diario.sh` | Base, documentos y N8N; una vez por semana prueba restaurar la base |
| `instalar-respaldo-diario.sh` | Lo programa todas las madrugadas a las 3:30 |
| `respaldar-n8n.sh` | Respalda N8N sin detenerlo |
| `restaurar-n8n.sh` | Carga ese respaldo en un N8N vacío |

Los respaldos quedan en `~/agrotech-backups` y se guardan 30 días. **Son secretos:** tienen datos personales y la clave que abre las contraseñas de N8N. Nunca van a GitHub.

## Preparar el servidor

Ubuntu LTS con 2 GB de memoria. Al crearlo, elegir acceso con llave SSH, no con contraseña.

1. Como administrador: instalar Docker y Git, crear un usuario para AgroTech y dejar entrar solo SSH.

   ```bash
   apt update && apt install -y docker.io docker-compose-v2 git curl unattended-upgrades
   adduser --disabled-password --gecos "" agrotech
   usermod -aG docker agrotech
   install -d -m 700 -o agrotech -g agrotech /home/agrotech/.ssh
   install -m 600 -o agrotech -g agrotech ~/.ssh/authorized_keys /home/agrotech/.ssh/authorized_keys
   ufw allow OpenSSH && ufw --force enable
   ```

   El usuario `agrotech` puede usar Docker, y eso equivale a ser administrador: se cuida igual.

2. Salir y volver a entrar con `ssh agrotech@SERVIDOR`. Bajar el proyecto:

   ```bash
   git clone https://github.com/ArielMazara/red-agrotech.git && cd red-agrotech
   ```

3. Cargar las claves. Se escriben con `nano`, así no quedan en el historial de la terminal:

   ```bash
   mkdir -p ~/.config/agrotech && chmod 700 ~/.config/agrotech
   nano ~/.config/agrotech/db_url          # DATABASE_URL (Session Pooler, puerto 5432)
   nano ~/.config/agrotech/supabase.env    # SUPABASE_URL=... y SUPABASE_SECRET_KEY=...
   nano ~/.config/agrotech/ping_url        # opcional: dirección de Healthchecks.io
   cp nube/.env.example nube/.env && nano nube/.env
   chmod 600 ~/.config/agrotech/* nube/.env
   ```

## Mudar N8N desde la PC

Los avisos se cortan unos minutos. **Nunca tienen que atender los dos N8N a la vez.**

1. En la PC, en la carpeta del proyecto. `n8n-docker-n8n-1` es el contenedor de la PC:

   ```bash
   ./nube/respaldar-n8n.sh n8n-docker-n8n-1
   docker stop n8n-docker-n8n-1
   scp ~/agrotech-backups/n8n/n8n-FECHA.tar.gz agrotech@SERVIDOR:
   ```

2. En el servidor:

   ```bash
   ./nube/restaurar-n8n.sh ~/n8n-FECHA.tar.gz
   cd nube && docker compose up -d
   ```

3. En Cloudflare: crear un túnel nuevo, cargar su token en `nube/.env` y hacer que `n8n.redagrotech.com.ar` use ese túnel, con el servicio `http://n8n:5678`. El registro DNS actual apunta al túnel de la PC: hay que reemplazarlo.
4. Probar un email, un WhatsApp y «Recuperar contraseña» **con la PC apagada**.

**Volver atrás:** apagar el del servidor (`docker compose down`), apuntar el DNS al túnel de la PC y prender el de la PC (`docker start n8n-docker-n8n-1`). No borrar el N8N de la PC hasta que pasen dos semanas sin problemas.

## Rastreo GPS

El celular manda sus puntos a Traccar por el túnel. Traccar los pasa al puente, y el puente a la API.

1. Generar una clave con `openssl rand -hex 32`. Cargarla como `GPS_CLAVE` en Render y en `nube/.env`: tiene que ser la misma.
2. En Render, cargar también `GPS_SERVIDOR=https://gps.redagrotech.com.ar`.
3. En el túnel de Cloudflare, agregar `gps.redagrotech.com.ar` con el servicio `http://traccar:5055`.
4. En `nube/.env`, activar `COMPOSE_PROFILES=gps`. Después, `cd nube && docker compose up -d`.
5. En AgroTech, en GPS → Agregar equipo, sale lo que hay que cargar en la app Traccar Client del celular.

**Probarlo en la PC**, sin prender un segundo N8N: `docker compose up -d --no-deps puente traccar`.

**Rastreadores:** no usan web, así que no pasan por el túnel. Hay que abrir en `docker-compose.yml` el puerto de su modelo y
configurarle por SMS la dirección IP del servidor. Docker abre ese puerto aunque `ufw` no lo tenga: abrir solo el necesario.

**Si no llegan puntos:** `docker compose logs puente traccar`. «La API respondió 401» quiere decir que las claves no coinciden.
Los puntos esperan en el volumen `gps-datos` y se mandan solos cuando la API vuelve.

## Respaldos

```bash
./nube/respaldo-diario.sh --verificar     # probarlo ahora, con restauración incluida
./nube/instalar-respaldo-diario.sh        # programarlo
```

**Aviso si falla:** crear un control en [Healthchecks.io](https://healthchecks.io) (gratis hasta 20) con período de 1 día y 2 horas de margen, y guardar su dirección en `ping_url`. Manda un email si un paso falla y también si el aviso no llega, por ejemplo porque el servidor se apagó. Recibe solo el nombre de los pasos que fallaron.

**Segunda copia:** una vez por mes, desde la PC:

```bash
rsync -av agrotech@SERVIDOR:agrotech-backups/ ~/agrotech-backups/servidor/
```

## Si algo se rompe

### Recuperar la base

1. Elegir el último `agrotech-backup-*.sql` y comprobarlo: `./scripts/verificar-backup.sh ARCHIVO`.
2. Restaurarlo en un proyecto **nuevo** de Supabase, nunca encima del actual: `psql "$DATABASE_URL_NUEVA" < ARCHIVO`.
3. Revisar en Supabase que las tablas tengan la seguridad por filas (RLS) activada: el backup la incluye.
4. Cambiar `DATABASE_URL` en Render y en `~/.config/agrotech/db_url`.

### Recuperar N8N

En un servidor nuevo alcanza con `restaurar-n8n.sh`. Si el N8N actual está dañado, primero se respalda como esté y se guarda aparte. Después:

```bash
cd nube
docker compose down
docker volume ls | grep n8n-data      # confirmar el nombre antes de borrar
docker volume rm agrotech-nube_n8n-data
cd .. && ./nube/restaurar-n8n.sh ARCHIVO
cd nube && docker compose up -d
```

### Recuperar los documentos

Están en `~/agrotech-backups/documentos`, con las mismas carpetas que el espacio `documentos` de Supabase: se suben ahí con la misma ruta. Los que se borraron en la app siguen en la copia.

## Actualizar N8N

Respaldar, cambiar la versión en `docker-compose.yml` y correr `docker compose pull && docker compose up -d`. Para volver a la versión anterior hay que restaurar el respaldo, porque N8N actualiza su base al arrancar.
