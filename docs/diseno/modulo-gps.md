# Diseño del módulo Rastreo GPS

- **Estado:** aprobado y programado. Decisiones en el [ADR 0017](../adr/0017-gps.md)
- **Fecha:** 2026-12-30
- **Maqueta:** [maqueta-gps.html](maqueta-gps.html) (datos y mapa inventados, no guarda nada)
- **Formulario:** actividad 8, 15 horas

## 1. Qué resuelve

Saber dónde está cada vehículo, cuánto trabajó y en qué cuartel, y seguir un envío hasta la fábrica. También completa
Combustible, que hoy depende de anotar todo a mano.

**No hace en esta versión:**

- Sensores de nivel dentro de los tanques.
- Apagar el motor a distancia.
- Reemplazar el horómetro del tractor (ver punto 5).
- Mapa sin señal: el mapa necesita internet. Los puntos del celular sí se guardan y se mandan después.

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| GPS-1 | Como productor quiero ver dónde está cada vehículo. | El mapa muestra la última posición y hace cuánto llegó. Se actualiza solo. |
| GPS-2 | Como productor quiero ver el recorrido de un día. | Elijo vehículo y día, y veo la línea, los kilómetros y las horas en movimiento. |
| GPS-3 | Como productor quiero que me avise si un vehículo sale de la finca. | Llega un solo aviso por salida, y ninguno por un salto del GPS. |
| GPS-4 | Como productor quiero saber en qué cuartel trabajó. | Muestra el tiempo por cuartel y lo propone al anotar una carga de combustible. |
| GPS-5 | Como productor quiero seguir un envío hasta la fábrica. | Veo el recorrido desde que sale hasta que lo cierro, con hora y kilómetros. |
| GPS-6 | Como productor quiero detectar una carga que no coincide. | Combustible marca «cargó, pero no se movió». |
| GPS-7 | Como chofer quiero que se siga solo el viaje. | Fuera del envío, no se guarda nada de un celular de otra empresa. |

## 3. Cómo viaja un dato

```mermaid
flowchart LR
  C[Celular con la app Traccar] -->|por el túnel| T[Traccar]
  R[Rastreador magnético] -->|un puerto abierto| T
  T --> U[Puente: guarda en disco]
  U -->|con una clave| A[API de AgroTech]
  A --> B[(Supabase)]
  A --> N[N8N: avisos]
  P[Pantalla GPS] --> A
```

- **Traccar** es gratis y de código abierto. Entiende el idioma de cada rastreador y le pasa los puntos a AgroTech.
- **La pantalla consulta solo a AgroTech.** El panel de Traccar no queda abierto a internet.
- **El puente** (`nube/puente-gps.js`) guarda cada punto en disco y lo manda hasta que la API lo recibe. Se agregó al programar: Traccar
  6.18.1 falla al reintentar y pierde el punto.
- **Cada pedido del puente lleva una clave**, como ya se hace entre la API y N8N. Un equipo que no está cargado en AgroTech se ignora.
- El rastreador no usa web, así que no pasa por el túnel: necesita **un puerto abierto en el servidor**, solo el de ese modelo.

## 4. Primero el celular, después el rastreador

| | Celular con Traccar Client | Rastreador magnético |
|---|---|---|
| Costo | Gratis | El equipo y un chip con datos |
| Se puede probar | **Ahora, con tu PC** | Con el servidor contratado |
| Sin señal | Guarda los puntos y los manda después | Depende del modelo |
| Contra | Hay que tener el celular en el vehículo | Hay que recargarlo |

Se programa y se prueba todo con el celular. El rastreador después entra por el mismo camino, sin cambiar el módulo.

**Antes de comprar un rastreador, exigir por escrito que:**

1. **Permita cambiar el servidor** (dirección y puerto). Hay usuarios del foro de Traccar que compraron modelos TK905 4G
   atados al servidor del fabricante. Es el punto más importante.
2. Figure en la [lista de Traccar](https://www.traccar.org/devices/) con el modelo exacto. El TK905 figura como «clones», sin
   protocolo asegurado. Con protocolo indicado aparecen, por ejemplo, Jimi LL301 y LL303, y Queclink GL300, GL320MG y GL33CG.
3. Funcione con 4G en las bandas de la compañía del chip.
4. Se pueda devolver. Conviene **comprar uno solo, probarlo y recién después el resto**.

No se pudo confirmar qué modelos se venden hoy en Argentina con esas condiciones, ni su precio.

## 5. Horas y kilómetros

- **Kilómetros:** suma de los tramos entre puntos buenos. Un punto con más de 50 m de error no se usa: con el
  celular quieto, los que vienen de las antenas saltan y sumarían kilómetros que no hizo.
- **Horas en movimiento:** tiempo entre puntos mientras se mueve. Un hueco de más de 5 minutos figura como «sin señal» y no suma.
- **No son horas de motor.** Un rastreador magnético o un celular no saben si el motor está prendido con el tractor quieto. Por eso
  el horómetro sigue mandando en los tractores y las dos cifras se muestran con nombre distinto.

## 6. Límites de la finca y de los cuarteles

Hoy AgroTech tiene un punto por finca, no su contorno. Se marca una sola vez, de dos formas:

- **Tocando el mapa**, esquina por esquina.
- **Estando en el lugar**, con «Marcar donde estoy» en el celular. Sirve si en el mapa no se distinguen los cuarteles.

El cuartel es opcional: sin contorno, el módulo anda igual y no dice en qué cuartel trabajó.

## 7. Reglas

| Tema | Regla |
|------|-------|
| Salida de la finca | Dos puntos seguidos a más de 50 m del límite. Un aviso por salida; se rearma al volver. |
| Cuándo avisar | Por vehículo: siempre, solo fuera del horario de trabajo, o nunca. Por defecto, fuera de horario: si no, la camioneta avisaría todos los días. |
| Vehículo en un envío | No avisa la salida: ya se sabe que se va. |
| Puntos atrasados | Los que el celular mandó tarde completan el recorrido, pero no disparan avisos si tienen más de 15 minutos. |
| Puntos repetidos | Se guardan una sola vez. |
| Equipo sin señal | Después de 24 horas sin datos queda para revisar. Batería con menos de 20 %, también. |
| Equipo quieto | Un hueco en el que se movió menos de 300 m no cuenta como sin señal: muchos rastreadores se duermen estacionados. |
| Envío | Empieza con «Salió» y termina al marcarlo entregado. Se corta solo a las 24 horas. |
| Cuánto se guarda | Los puntos, 90 días. El resumen del día (km, horas, cuarteles) y el del envío quedan. |

Los 50 m, los 5 minutos y los demás números son iniciales, para ajustar con el uso.

**Espacio:** cuatro vehículos, un punto cada 30 segundos y 8 horas por día son unos 300.000 puntos en 90 días. Se estiman
cerca de 50 MB, de los 500 del plan gratis de Supabase.

## 8. Datos personales

La ubicación de un chofer es un dato personal (Ley 25.326).

- Se le informa antes qué se guarda, para qué y por cuánto tiempo. La pantalla trae un texto para mandarle.
- El celular se sigue solo con la app prendida. El de un transportista, solo durante su envío.
- Nada de esto aparece en la vitrina ni en la red de productores.
- Se incluye en la descarga y en el borrado de la cuenta.

## 9. Qué cambia en Combustible

- Al anotar una carga, propone los cuarteles donde anduvo desde la anterior.
- En camionetas y camiones sin lectura del tablero, usa los kilómetros del GPS si hay datos de todos los días del medio, y lo aclara.
- Marca «cargó, pero no se movió» si entre dos cargas hubo menos de 1 km con el equipo funcionando.

## 10. Mapa

- **Leaflet 1.9.4**, la última versión estable, guardada en la propia página. Es la única dependencia nueva.
- **Calles de OpenStreetMap**, gratis. Pide mostrar la autoría, no permite bajar el mapa para usarlo sin internet y no garantiza el servicio.
  Alcanza para la práctica; con muchos productores habría que contratar otro.
- **Satélite:** la foto Sentinel-2 de 2016 que publica EOX, gratis y sin clave, con licencia CC BY 4.0 y su autoría a la vista. Cada
  punto son 10 m: alcanza para reconocer la finca, no para afinar un cuartel. El servicio es para uso no comercial y sin garantía.
  Para vender la app hay que contratar otro. Esri se ve mucho mejor, pero pide cuenta y clave.

## 11. Tablas

Migración `021-gps.sql`, con RLS.

| Tabla | Campos principales |
|-------|--------------------|
| `equipos_gps` | vehículo (o nombre, si es de un transportista), tipo, código único, cuándo avisar, última posición, batería, si está afuera |
| `posiciones_gps` | equipo, momento, latitud, longitud, velocidad, precisión |
| `dias_gps` | equipo, día, km, minutos en movimiento, minutos sin señal |
| `dia_gps_lotes` | día, cuartel, minutos |

Además, `fincas.limite` y `lotes.limite` (lista de esquinas), y en `envios`: equipo, salida, llegada y km.

## 12. API

| Método y ruta | Qué hace |
|---------------|----------|
| `POST /api/gps-posiciones` | Recibe los puntos del puente. Solo con la clave |
| `GET /api/gps` | Equipos con su última posición, límites y lo que hay que revisar |
| `GET /api/gps/equipos/:id/recorrido?dia=` | Puntos y resumen de un día |
| `POST`, `PATCH`, `DELETE /api/gps/equipos` | Alta, cambios y baja de un equipo |
| `PUT /api/gps/fincas/:id/limite`, `PUT /api/gps/lotes/:id/limite` | Guarda un contorno |
| `POST /api/gps/envios/:id/salida`, `/llegada` | Empieza y termina el seguimiento de un envío |
| `GET /api/gps/uso?desde=&hasta=` | Km, horas y cuarteles por vehículo, con planilla |

## 13. Servidor

Traccar se suma a `nube/docker-compose.yml`, en el mismo servidor de 2 GB previsto para N8N. Medido en la PC, usa entre 200 y
280 MB, y el puente 10 MB: alcanza y no hace falta el de 4 GB.

Con la API apagada, los puntos esperan en el puente y llegan todos cuando vuelve. Se probó con Traccar de verdad.

## 14. Tests

- Clave mala, equipo desconocido, punto repetido, atrasado, impreciso o con fecha futura.
- Kilómetros y horas con huecos, quieto y cruzando la medianoche.
- Punto adentro, afuera y en el borde; cuartel con forma irregular.
- Salida: un solo aviso, salto de un punto, vuelta y nueva salida, horario, envío en curso.
- El equipo de un transportista no guarda nada fuera de su envío.
- Borrado a los 90 días sin perder el resumen.
- Un productor no ve ni toca lo de otro.

## 15. Plan (15 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| 1. Traccar en la PC, recibir los puntos y medir la memoria | 3 |
| 2. Tablas, límites, kilómetros, horas y cuarteles, con sus tests | 4 |
| 3. Pantalla con mapa, recorrido y marcado de límites | 4 |
| 4. Avisos y envíos | 2,5 |
| 5. Conexión con Combustible | 1,5 |

Después, una prueba real: una vuelta por la finca con tu celular, comparando los kilómetros con los de la camioneta.

## 16. Para confirmar

**Ariel:**

1. ¿Qué vehículos querés seguir y cuáles duermen fuera de la finca?
2. ¿Hay señal de celular en toda la finca y con qué compañía?
3. ¿Los envíos van en un camión tuyo o de un transportista?
4. ¿Cuál es el horario de trabajo, para no avisar de más?
5. ¿Ya compraste algún rastreador? Si es así, el modelo exacto.

**Choferes:** hay que avisarles antes de empezar.

## 17. Fuentes

- Traccar: [envío de posiciones](https://www.traccar.org/forward/), [configuración](https://www.traccar.org/configuration-file/), [Docker](https://www.traccar.org/docker/), [equipos compatibles](https://www.traccar.org/devices/) y [app del celular](https://www.traccar.org/client-configuration/).
- Foro de Traccar: [TK905 atado al fabricante](https://www.traccar.org/forums/topic/tk905-locked/).
- [Condiciones de uso del mapa de OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/), [Leaflet](https://leafletjs.com/install.html) [licencia de Sentinel-2 cloudless](https://eox.at/2025/03/sentinel-2-cloudless-2024/) y [precios de Esri](https://location.arcgis.com/pricing/).
