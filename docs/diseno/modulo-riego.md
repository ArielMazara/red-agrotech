# Diseño del módulo Riego por pozo

- **Estado:** aprobado y programado; las decisiones están en el [ADR 0015](../adr/0015-riego.md)
- **Fecha:** 2026-12-29
- **Maqueta:** [maqueta-riego.html](maqueta-riego.html) (datos inventados, no guarda nada)
- **Formulario:** actividad 7, 8 horas

## 1. Qué resuelve

Hoy se sabe cuánto vino de luz, pero no cuánto costó regar cada cuartel ni cuánto se pagó de más por regar
en el horario caro. Con el módulo se registra cada riego y la factura se reparte según lo que regó cada uno.

**No hace en esta versión:**

- Prender o apagar la bomba, ni leer el medidor solo.
- Decir cuándo o cuánto hay que regar.
- Turnos de Irrigación: la finca riega solo con pozo.
- Registrar sin señal.

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| RIE-1 | Como productor quiero anotar un riego desde el celular. | Toco «Empezar riego», elijo los cuarteles, y al terminar toco «Terminar». También se puede cargar uno pasado. |
| RIE-2 | Como productor quiero saber cuánto costó cada riego. | Muestra horas, kWh, costo y m³. |
| RIE-3 | Como productor quiero saber cuánto pago por regar en horario caro. | Separa las horas caras y dice cuánto se ahorraba en horario barato. |
| RIE-4 | Como productor quiero el costo por cuartel y por hectárea de la temporada. | La tabla lo muestra y se descarga. |
| RIE-5 | Como productor quiero que la factura de luz se reparta sola. | Crea un gasto por cuartel que suma exacto el total. |
| RIE-6 | Como productor no quiero anotar dos veces. | El riego aparece solo en el Cuaderno y sirve de evidencia para la certificación. |
| RIE-7 | Como productor quiero que me avise cuando toca el service de la bomba. | Avisa por fecha o por horas de bombeo. |
| RIE-8 | Como productor quiero ver si el pozo o la bomba andan peor. | Guarda niveles, caudal y consumo, y marca los cambios. |

## 3. Decisión principal: de dónde sale el costo

Hay dos números, y no se mezclan:

| | Costo estimado | Costo real |
|---|---|---|
| Cuándo | Al terminar cada riego | Cuando llega la factura |
| Cómo | kWh por el precio de cada horario | La factura, repartida según el costo estimado de cada cuartel |
| Dónde se ve | Solo en Riego, con la palabra «estimado» | En Riego, Gastos, Balance y Contabilidad |

**El riego no crea gastos; los crea la factura.** Si cada riego sumara un gasto, la luz se contaría dos veces.

El estimado queda por debajo de la factura, porque no incluye impuestos ni cargos fijos. Al cargar la factura, esa diferencia se reparte con el resto.

### Los kWh

1. **Con el medidor** (recomendado): lectura al empezar y al terminar.
2. **Sin lectura:** horas por los kW que toma la bomba. No es la potencia de la chapa. Se mide una vez: la app pide
   dos lecturas del medidor con una hora de diferencia.

## 4. La tarifa eléctrica

Cuadro del EPRE vigente desde el 1/12/2026 (Resolución 248/2026), riego agrícola en baja tensión hasta 300 kW, «Tarifa de Referencia»:

| Horario | Precio por kWh |
|---------|----------------|
| Alta, de 14 a 23 | $ 501,94 |
| Baja, de 23 a 14 | $ 197,19 |

- **La hora cara cuesta 2,5 veces la barata.** Con una bomba de 15 kW, regar de 20 a 2 cuesta $ 31.461; de 23 a 5, $ 17.747.
- El régimen tarifario dice que la distribuidora factura la Tarifa de Referencia a los regantes con compensación
  provincial. **Hay que comprobar con una factura que la finca la tenga.**
- Los horarios cambiaron: el texto del régimen tarifario todavía menciona otros. Los precios también se
  actualizan (en septiembre eran $ 464,46 y $ 182,47). Por eso **horarios y precios se cargan con fecha de vigencia**:
  cada riego usa los de su día y los anteriores no cambian.
- AgroTech no baja los precios de internet: el cuadro es un PDF y su formato cambia. Se copian de la factura.

## 5. Reglas

| Tema | Regla |
|------|-------|
| Varios cuarteles a la vez | El riego se reparte por hectárea entre los que se regaron. |
| Cruza la medianoche o cambia de horario | Se parte por minutos en caro y barato. |
| Con lectura del medidor | El total es el del medidor; se separa en caro y barato según las horas. |
| Una bomba, un riego | No se puede empezar otro si hay uno en curso, ni cargar dos que se superpongan. |
| Olvidé terminarlo | A las 24 horas la pantalla lo marca y pide la hora real. |
| Medidor | La lectura final no puede ser menor que la inicial. |
| Factura | Tiene período, kWh y total. No se superpone con otra del mismo pozo. |
| Un riego anterior a la primera tarifa | Usa la primera cargada. |
| Cambian los kW o el caudal | Vale también para los riegos sin factura. Los facturados no cambian. |
| Falta la superficie de un cuartel | Ese riego se reparte en partes iguales. |
| Riegos de la factura | Los que empezaron dentro del período. Después no se modifican: primero hay que borrar la factura. |
| Falta anotar riegos | Si la factura trae más de 10 % de kWh que lo registrado, lo avisa antes de repartir. |
| Sin riegos en el período | Se reparte por hectárea, como hoy. |
| Mes cerrado | No se puede cargar ni borrar una factura que toque un mes cerrado en Contabilidad. |
| m³ y milímetros | Solo si se cargó el caudal: horas × caudal. 10 m³ por hectárea son 1 mm. |

## 6. La factura de luz

- **Si se registra en IVA:** en el formulario de compra aparece «Repartir según el riego», que completa los importes por
  cuartel. IVA ya admite ese reparto: no cambian el libro ni los asientos.
- **Si no lleva IVA:** se carga en Riego y crea los gastos «Luz del pozo».
- **Si ya estaba cargada:** se elige de la lista y sirve para el costo real. No se crea otro gasto.

En los tres casos la cuenta contable es «Energía y riego», que ya existe.

## 7. Bomba y pozo

La bomba se guarda en **Campo → Máquinas**, que ya tiene historial de services, repuestos, gastos y avisos por N8N. Se agrega:

- service **cada tantas horas de bombeo**, además de cada tantos meses. Avisa al llegar al 90 %;
- **mediciones del pozo:** nivel del agua con la bomba parada y andando, caudal y amperes;
- una marca si el consumo por hora sube más de 15 % contra el promedio de los 10 riegos anteriores con lectura (hacen falta al menos 5). Puede ser desgaste o que
  bajó el agua: la app avisa, no diagnostica.

El 90 %, el 15 % y los 10 riegos son valores iniciales, para ajustar con el uso. Cada cuántas horas va el service lo dice el fabricante o el bombista; la app no lo propone.

**Irrigación:** el Departamento General de Irrigación está avanzando con la medición del agua subterránea y Tunuyán Superior figura entre
las zonas prioritarias. El módulo muestra los m³ por temporada, que son **estimados**: no reemplazan a un caudalímetro ni a una declaración.

## 8. Tablas nuevas

Migración `019-riego.sql`, con RLS.

| Tabla | Campos principales |
|-------|--------------------|
| `pozos` | productor, finca, nombre, bomba (en Máquinas), kW que toma, caudal, número de perforación |
| `tarifas_riego` | pozo, vigente desde, precio alta, precio baja, hora en que empieza y termina la alta |
| `riegos` | pozo, inicio, fin (vacío: en curso), lectura inicial y final, kW y caudal de ese momento, notas |
| `riego_lotes` | riego, cuartel, superficie de ese momento |
| `facturas_luz` | pozo, desde, hasta, kWh, total, comprobante de IVA (si tiene) |
| `factura_luz_lotes` | factura, cuartel, cuánto le tocó |
| `mediciones_pozo` | pozo, fecha, nivel parada, nivel andando, caudal, amperes |

Además, `bienes.service_cada_horas`, `gastos.factura_luz_id` y `cuaderno_campo.riego_id`. El costo
estimado no se guarda: se calcula con el riego y la tarifa. El reparto de la factura sí, porque ya creó gastos.

## 9. API

| Método y ruta | Qué hace |
|---------------|----------|
| `GET /api/riego?desde=&hasta=` | Riegos, costo por cuartel, m³, avance del service y avisos |
| `POST`, `PUT`, `DELETE /api/riego/riegos` | Empieza, termina, carga, corrige o borra un riego |
| `POST`, `PUT /api/riego/pozos` | Datos del pozo y de la bomba |
| `POST`, `DELETE /api/riego/pozos/:id/tarifas` | Precios y horarios con su vigencia |
| `POST`, `DELETE /api/riego/pozos/:id/mediciones` | Niveles, caudal y amperes |
| `GET /api/riego/reparto` | Cuánto le toca a cada cuartel de un total y un período |
| `POST`, `DELETE /api/riego/facturas` | Carga o borra una factura con sus gastos |

Sin dependencias nuevas ni servicios pagos.

## 10. Pantallas

- **Riego** (`riego.html`), en el menú de Finca: el botón para empezar o terminar, los riegos, el costo por cuartel y lo pendiente.
- **Datos del pozo:** bomba, tarifa y mediciones.
- **IVA:** «Repartir según el riego».
- **Cuaderno y Máquinas:** muestran lo que viene de Riego, sin cargarlo de nuevo.

## 11. Tests

- Horas caras y baratas: todo caro, todo barato, cruza las 23, cruza la medianoche, más de un día.
- Cambio de precio: cada riego usa el de su fecha.
- El reparto suma exacto el total, también con centavos y con cuarteles sin superficie.
- Superposición, riego en curso y lectura menor: rechazados.
- La factura crea los gastos, los borra y respeta los meses cerrados. No se duplica si ya estaba en IVA.
- Aviso por horas de bombeo: una sola vez por service.
- Un productor no ve ni toca lo de otro.

## 12. Plan (8 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| Migración, cálculo de horarios y costos, con sus tests | 2,5 |
| Pantalla de Riego y registro desde el celular | 2,5 |
| Factura, reparto y botón en IVA | 1,5 |
| Service por horas, mediciones, aviso y Cuaderno | 1,5 |

## 13. Para confirmar

**Ariel:**

1. ¿Cuántos pozos hay? ¿Qué bomba tienen y qué potencia dice la chapa?
2. ¿El medidor está cerca y se puede leer en cada riego?
3. ¿Se riega un cuartel por vez o varios juntos?
4. ¿La factura de luz es solo del pozo o incluye la casa? ¿Dice «riego agrícola» y separa alta y baja?
5. ¿La temporada va de julio a junio? La maqueta usa esas fechas.
6. ¿Conoce el caudal del pozo?

**Contador:** ¿la percepción y los otros cargos de la factura van al costo del riego? El módulo reparte el total. ¿Qué alícuota de IVA corresponde?

## 14. Fuentes

- EPRE Mendoza: [cuadro tarifario de diciembre de 2026](https://epremendoza.gob.ar/2019/informesT/cuadrosT-Vigentes/CT%20Res%20248-2026.pdf), [de septiembre](https://epremendoza.gob.ar/2019/informesT/cuadrosT-Vigentes/CT%20Res%20189-2026.pdf) y [régimen tarifario](https://epremendoza.gob.ar/2019/resoluciones-anexos/Regimen_Tarifario.pdf), capítulo 3.
- Gobierno de Mendoza: [telemetría para pozos](https://www.mendoza.gov.ar/prensa/irrigacion-habilita-el-registro-de-prestadores-de-telemetria-para-pozos-de-agua-subterranea/).
- Diario UNO: [medición del agua subterránea en 2026](https://www.diariouno.com.ar/economia/sergio-marinelli-irrigacion-en-2026-vamos-medir-el-consumo-agua-subterranea-caudalimetros-n1505413).
