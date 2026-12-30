# Diseño del módulo Control de combustible

- **Estado:** aprobado y programado. Decisiones en el [ADR 0016](../adr/0016-combustible.md)
- **Fecha:** 2026-12-29
- **Maqueta:** [maqueta-combustible.html](maqueta-combustible.html) (datos inventados, no guarda nada)
- **Formulario:** actividad 9, 7 horas (parte de control)

## 1. Qué resuelve

Hoy se sabe cuánto gasoil se compró, pero no qué vehículo lo usó, en qué cuartel ni si los litros
coinciden con el trabajo hecho. El módulo registra cada carga y calcula el consumo de cada vehículo.

**No hace en esta versión:**

- La pantalla del chofer con la foto de la bomba: es la parte de Agustina.
- Leer el tanque con un sensor.
- Decir por qué subió un consumo: avisa, no diagnostica.
- Usar el GPS: ese módulo todavía no existe (ver punto 4).

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| COM-1 | Como productor quiero anotar una carga desde el celular. | Elijo el vehículo, pongo litros y horómetro o kilómetros, y se descuenta del tanque. |
| COM-2 | Como productor quiero saber cuánto consume cada vehículo. | Muestra litros por hora, o cada 100 km, y lo habitual de ese vehículo. |
| COM-3 | Como productor quiero que me avise si un consumo se sale de lo normal. | Lo marca en la pantalla y avisa una vez por N8N. |
| COM-4 | Como productor quiero el costo por vehículo y por cuartel. | Las tablas suman lo mismo que las cargas y se descargan. |
| COM-5 | Como productor no quiero que el gasoil se cuente dos veces. | Una carga del tanque no crea gastos. |
| COM-6 | Como productor quiero saber si falta gasoil en el tanque. | Compara lo que debería haber con lo que medí. |

## 3. Decisión principal: el gasto es la compra

| | Compra para el tanque | Carga desde el tanque | Carga en estación de servicio |
|---|---|---|---|
| Sale plata | Sí | No | Sí |
| Crea gasto | Sí, como hoy desde Stock | **No** | Sí, o se une a uno ya cargado |
| Stock del tanque | Suma | Descuenta | No cambia |
| Costo por vehículo y cuartel | No | Litros por el precio de la última compra | Lo que se pagó |

Si cada carga del tanque sumara un gasto, el gasoil se contaría dos veces.

**El gasto repartido por cuartel** que pide el formulario sale de la compra. Hoy se reparte por hectárea. Con
«Repartir según el uso», sus gastos pasan a cada cuartel según las cargas del tanque hechas desde esa compra. El total y la
cuenta contable (5.02 Combustibles) no cambian.

- Se puede repetir mientras el mes de la compra esté abierto en Contabilidad. Con el mes cerrado, los gastos quedan
  como estaban y el costo por uso se ve en Combustible.
- El gasto no se divide por vehículo. Ese costo se ve en Combustible.

## 4. De dónde salen las horas y los kilómetros

El formulario dice que se cruzan con el GPS, pero **el módulo GPS todavía no está hecho**. Por eso el control funciona en dos etapas:

1. **Ahora:** se anota el horómetro del tractor o el cuentakilómetros en cada carga.
2. **Con el GPS:** completa los datos solo, dice en qué cuartel trabajó el vehículo y agrega el control «cargó, pero no se movió».

Cada lectura guarda su origen (tablero o GPS), así no hay que cambiar las tablas después.

**Un límite para tener en cuenta:** Traccar calcula las horas de motor con la señal de encendido o con lo que informa el equipo. Un rastreador
magnético a batería no está conectado al encendido: puede dar kilómetros y horas en movimiento, no las horas con
el motor prendido y quieto. En los tractores, **el horómetro sigue haciendo falta**. Hay que confirmarlo con el rastreador que se compre.

## 5. Cómo se calcula el consumo

Se mide de tanque lleno a tanque lleno: lo que se carga para volver a llenar es lo que se gastó.

> 38 litros para llenar, después de 8 horas: 38 ÷ 8 = **4,75 litros por hora**.

- Una carga que no llena el tanque se suma a la siguiente que sí lo llena.
- La primera carga con tanque lleno solo marca el punto de partida.
- En vehículos: litros ÷ kilómetros × 100.
- **No se comparan vehículos entre sí:** cada uno se compara con su propio consumo.

## 6. Reglas

| Tema | Regla |
|------|-------|
| Consumo fuera de lo normal | Más de 20 % arriba o abajo de lo habitual, que es el valor del medio de las 5 mediciones anteriores. Hacen falta al menos 3. No se usa el promedio porque un consumo raro lo corre y tapa el siguiente. |
| Más litros de los que entran | Si supera la capacidad del tanque del vehículo, se guarda y queda para revisar. |
| Horómetro o kilómetros | No puede ser menor que el de la carga anterior ni mayor que el de la siguiente. |
| Se cambió el horómetro | Se marca «Empieza de nuevo» y esa carga vuelve a ser el punto de partida. |
| Sin lectura | Se acepta. Cuenta para el costo y sus litros se suman a la próxima medición. |
| Cuarteles | Se eligen los trabajados desde la carga anterior y se reparte por hectárea entre ellos. Si no se elige ninguno, entre todos los de la finca. |
| Precio | El de la última compra con precio hasta esa fecha. No se guarda: si se corrige la compra, se corrigen sus cargas. |
| El tanque no alcanza | Se guarda y avisa: puede faltar cargar una compra. |
| Medición del tanque | Es el ajuste por inventario que ya tiene Stock. Si falta más de 3 % de lo cargado desde la medición anterior, lo marca. Si aparece una carga sin anotar, se agrega y se mide de nuevo. |
| Corregir o borrar | Se hace desde Combustible y el tanque se corrige solo. Desde Stock no se puede. Para pasar una carga del tanque a una estación, se borra y se anota otra vez. |
| Carga en estación con el mes cerrado | No se carga ni se borra. |
| Reparto de una compra | Usa las cargas del tanque desde esa compra hasta la siguiente. Si sus gastos se pagaron de formas distintas, no los toca. |
| Aviso por N8N | Uno por carga, y solo si es de los últimos 30 días. |

El 20 %, el 3 % y las cantidades de mediciones son valores iniciales, para ajustar con el uso.

## 7. Qué usa de lo que ya existe

- **Tanque:** es un insumo de Stock con categoría «combustible» y unidad litros. Ya tiene compras, precio, stock mínimo y aviso.
- **Vehículos:** los de Campo → Máquinas. Se agrega si se mide en horas o en kilómetros y la capacidad del tanque.
- **Aviso:** evento nuevo `consumo_combustible`. Hay que agregarlo al flujo de N8N.

## 8. Límite con la parte de Agustina

Las dos partes usan la misma tabla, `cargas_combustible`. Este módulo crea la tabla, las reglas y el control.

| Este módulo | Carga del chofer |
|-------------|------------------|
| Carga a mano del productor | Foto de la bomba y lectura con IA |
| Consumo, costos y avisos | Acceso limitado de chofer |
| Corrección y revisión | Uso sin señal |

La carga del chofer entra por la misma función, así descuenta el tanque una sola vez. Su foto se guarda con el módulo Documentos.
**Hay que acordar con Agustina** si el chofer también anota el horómetro: su formulario dice que solo confirma el vehículo, y sin ese dato no hay consumo del tractor.

## 9. Tablas

Migración `020-combustible.sql`, con RLS.

| Tabla | Campos principales |
|-------|--------------------|
| `cargas_combustible` | vehículo, fecha, litros, tanque (insumo) o importe de la estación, lectura, origen de la lectura, tanque lleno, empieza de nuevo, quién la cargó, aviso enviado, notas |
| `carga_combustible_lotes` | carga, cuartel, superficie de ese momento |

Además, `bienes.mide_uso` (horas o km), `bienes.capacidad_tanque`, `insumos.capacidad`, `movimientos_stock.carga_id` y `gastos.carga_combustible_id`. El consumo no se guarda: se calcula, así una corrección no deja números viejos.

## 10. API

| Método y ruta | Qué hace |
|---------------|----------|
| `GET /api/combustible?desde=&hasta=` | Tanques, cargas, consumo por vehículo, costo por cuartel y compras, con su reparto actual y según el uso |
| `POST`, `PUT`, `DELETE /api/combustible/cargas` | Anota, corrige o borra una carga |
| `POST /api/combustible/compras/:id/reparto` | Aplica el reparto según el uso |

Las horas o km y la capacidad de cada vehículo se guardan con `PATCH /api/bienes/:id`, y la capacidad del tanque con
`PATCH /api/stock/insumos/:id`.

Sin dependencias nuevas ni servicios pagos.

## 11. Pantallas

- **Combustible** (`combustible.html`), en el menú de Finca: tanque, vehículos, costo por cuartel, cargas y pendientes.
- **Stock y Gastos:** muestran lo que viene de Combustible, sin cargarlo de nuevo.

## 12. Tests

- Consumo: tanque lleno, cargas parciales, sin lectura, horómetro cambiado, kilómetros.
- Desvío: un consumo raro no cambia lo habitual, arriba, abajo, justo en el límite y con menos de 3 mediciones. Un solo aviso por carga.
- La carga del tanque descuenta stock y no crea gastos; la de estación crea uno solo.
- Corregir o borrar deja bien el tanque.
- El reparto suma exacto, no cambia el total ni la cuenta y respeta los meses cerrados.
- Un productor no ve ni toca lo de otro.

## 13. Plan (7 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| Migración, cargas y cálculo del consumo, con sus tests | 2,5 |
| Pantalla y carga desde el celular | 2 |
| Costo por cuartel y reparto de la compra | 1,5 |
| Avisos y control del tanque | 1 |

La conexión con el GPS se hace dentro de la actividad 8, cuando exista ese módulo.

## 14. Para confirmar

**Ariel:**

1. ¿Qué vehículos cargan gasoil y cuáles tienen el horómetro o el cuentakilómetros funcionando?
2. ¿El tanque de la finca tiene contador? ¿Cuántos litros entran y cómo se mide lo que queda?
3. ¿Se llena el tanque del tractor en cada carga o se cargan bidones?
4. ¿También se carga en estaciones de servicio?
5. ¿Hay motores de gasoil que no son vehículos, como un grupo electrógeno?

**Agustina:** ¿el chofer puede anotar el horómetro, o sacarle una foto?

**Contador:** ¿corresponde computar parte del impuesto a los combustibles como pago a cuenta de Ganancias? El módulo no lo calcula, pero guarda los litros.

## 15. Fuentes

- Traccar: [horas de motor en los reportes](https://www.traccar.org/forums/topic/engine-hours-in-traccar-reports-api/) y [de dónde sale ese valor](https://www.traccar.org/forums/topic/enginehours-apireportssummary-from-where-does-this-value-come-from/).
- Medición a tanque lleno y por qué no comparar tractores entre sí: [consumo de combustible en tractores](https://core.ac.uk/download/148665611.pdf).
