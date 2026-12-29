# Migración a la nube: diseño

Estado: **se prepara y se prueba todo gratis en la PC; los servicios pagos se contratan recién para la presentación** (marzo de 2027). No hay nada contratado.
Actividad 6 del formulario de la práctica (8 h): N8N en un servidor en la nube, API sin suspensión por inactividad, almacenamiento de archivos, backups automáticos y documentación de costos mensuales.

## Cómo está hoy

| Parte | Dónde está | Problema |
|---|---|---|
| Página | Render, sitio estático gratis | Ninguno |
| API | Render, plan gratis, en Oregon | Se duerme a los 15 minutos sin uso y tarda cerca de un minuto en despertar. Dormida no revisa cheques, clima ni certificaciones |
| Base de datos | Supabase, plan gratis, en San Pablo | Pesa 14 MB de 500 MB. El plan no hace backups |
| Documentos | Supabase Storage, plan gratis | Hasta 1 GB. No entran en el backup de la base |
| N8N (emails y WhatsApp) | La PC de Ariel, con Cloudflare Tunnel | Con la PC apagada o sin internet no sale ningún aviso |
| Backups | La PC de Ariel, los viernes | Solo si la PC está prendida, y quedan en esa misma PC |

El almacenamiento de archivos ya quedó resuelto con el módulo Documentos.

## Opciones

Precios de lista en dólares por mes, consultados el 29/12/2026. No incluyen los impuestos y percepciones de la tarjeta.

| | A. Recomendada | B. Con Supabase Pro | C. Todo en un servidor |
|---|---|---|---|
| API | Render pago: 7,00 | Render pago: 7,00 | En el servidor: 0 |
| N8N | Servidor de 2 GB: 12,00 | Servidor de 2 GB: 12,00 | El mismo servidor: 12,00 |
| Copia semanal del servidor | 2,40 | 2,40 | 2,40 |
| Base y documentos | Supabase gratis: 0 | Supabase Pro: 25,00 | Supabase gratis: 0 |
| Página | 0 | 0 | 0 |
| **Total por mes** | **21,40** | **46,40** | **14,40** |
| Backup de la base | Diario, hecho por nosotros | Diario, de Supabase (7 días) | Diario, hecho por nosotros |
| Contra | Hay que mantener un servidor chico | Se paga por 8 GB y la base usa 14 MB | Si el servidor se cae, se cae todo. Se pierde el deploy automático y la vuelta atrás de Render |

**Se recomienda la A.** Cumple lo que pide el formulario y se puede pasar a la B después sin rehacer nada. Conviene pasar a la B cuando haya productores usándola todos los días, o si la base o los documentos se acercan al límite gratuito.

### Por qué un servidor de 2 GB

- N8N usa hoy unos 450 MB de memoria. Con 1 GB quedaría justo.
- El módulo GPS necesita un servidor propio para Traccar, porque Render solo recibe tráfico web. La idea es usar este mismo; al llegar a ese módulo se mide si alcanza o hay que pasar a 4 GB (24,00).
- N8N Cloud cuesta 20 euros por mes pagando el año, con 2.500 ejecuciones, y no sirve para Traccar.

Proveedor propuesto: **DigitalOcean**. No tiene centros de datos en Sudamérica; para N8N no importa, porque los avisos no necesitan respuesta inmediata. Hetzner, en Estados Unidos, sale 17,99 euros por 2 GB. No se pudieron comprobar los precios de Vultr.

## Cómo queda (opción A)

```mermaid
flowchart LR
  P[Página<br>Render] --> A[API sin suspensión<br>Render]
  A --> B[(Base y documentos<br>Supabase)]
  A --> T[Cloudflare Tunnel]
  subgraph S[Servidor en la nube]
    N[N8N]
    K[Backup diario]
  end
  T --> N
  N --> W[Email y WhatsApp]
  B --> K
  K -. copia semanal .-> PC[PC de Ariel]
```

- **Direcciones:** no cambia ninguna. `n8n.redagrotech.com.ar` pasa a apuntar al servidor.
- **Servidor:** Ubuntu con Docker. Se entra solo con llave SSH, nunca con contraseña. N8N no abre puertos: sale por el túnel.
- **Versión de N8N:** fija, la misma que hoy (2.35.7). Actualizar es otro paso.
- **Claves:** se cargan en el servidor, en un archivo que solo lee el administrador. Nunca en el repositorio.
- **Pedidos entre la API y N8N:** llevan una llave compartida. La API la manda solo al N8N propio, nunca a una dirección que haya cargado un productor.

### Backups

1. Todas las madrugadas el servidor copia la base, los documentos nuevos y N8N. Guarda 30 días.
2. Una vez por semana restaura la última copia en una base descartable y cuenta las filas, como hace hoy `verificar-backup.sh`.
3. Si algo falla, o si el servidor se apagó y no avisa que salió bien, Healthchecks.io (gratis) manda un email.
4. El backup de los viernes en la PC sigue: es la segunda copia, en otro lugar.

Como máximo se puede perder un día de datos. Los backups tienen datos personales, así que **no se guardan en GitHub**: el repositorio es público.

### Avisos si algo se cae

Un monitor externo gratuito (UptimeRobot) revisa la API y N8N y manda un email. Tiene que ser externo: si se cae el servidor, el servidor no puede avisar.

## Pasos

| Paso | Horas | Quién | ¿Cuesta? |
|---|---|---|---|
| 1. Preparar y probar en la PC los archivos del servidor, los backups y la llave compartida (**hecho**, en `nube/`) | 3 | Claude y Ariel | No |
| 2. Pasar la API al plan pago en Render | 0,5 | Ariel (es un pago) | Sí |
| 3. Crear la cuenta y el servidor | 1 | Ariel, con guía | Sí |
| 4. Instalar N8N, copiar los flujos y cambiar el túnel | 1,5 | Los dos | No |
| 5. Probar: email, WhatsApp, recuperar contraseña, backup y restauración, con la PC apagada | 1 | Los dos | No |
| 6. Documentar costos, manual de recuperación y README | 1 | Los dos | No |
| **Total** | **8** | | |

En el paso 4 los avisos se cortan unos minutos: se detiene el N8N de la PC, se copia entero (con su clave de cifrado, sin la cual no se pueden leer las contraseñas guardadas) y se prende en el servidor. Nunca tienen que quedar los dos atendiendo a la vez.

**Vuelta atrás:** el N8N de la PC queda detenido pero intacto dos semanas. Si algo sale mal, se apunta el túnel de nuevo a la PC y se prende.

## Qué no incluye

- Mover la base de datos: se queda en Supabase.
- Cambiar la API de región. Está en Oregon y la base en San Pablo; un pedido con consulta tarda alrededor de medio segundo desde Tunuyán, que es aceptable. Render no permite cambiar la región de un servicio: habría que crear otro.
- Instalar Traccar: va en el módulo GPS.

## Para decidir

1. ¿Opción A, B o C? Lo que se prepara en la PC sirve para las tres.
2. ¿Qué día exacto se contrata? Depende de la fecha de presentación. Hay que dejar unos días para instalar y probar con la PC apagada.
3. ¿Quién paga y con qué tarjeta? Las cuentas quedan a nombre de Ariel.
4. ¿Sigue haciendo falta el flujo viejo «Todo en Uno (SMTP) v2»? Está activo en N8N junto con el «Todo Unificado».

## Fuentes

- Render: <https://render.com/pricing>, <https://render.com/docs/free>, <https://render.com/docs/regions>, <https://render.com/docs/web-services>
- Supabase: <https://supabase.com/pricing>, <https://supabase.com/docs/guides/platform/backups>
- DigitalOcean: <https://www.digitalocean.com/pricing/droplets>, <https://docs.digitalocean.com/platform/regional-availability/>
- Hetzner: <https://www.hetzner.com/cloud/regular-performance/>
- Healthchecks.io: <https://healthchecks.io/pricing/>
- N8N: <https://n8n.io/pricing>, <https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore.md>
