# Diseño del módulo IVA

- **Estado:** aprobado y programado (ver [ADR 0010](../adr/0010-modulo-iva.md)); falta validarlo con el contador
- **Fecha:** 2026-12-29
- **Maqueta:** [maqueta-iva.html](maqueta-iva.html) (datos de ejemplo, no guarda nada)

## 1. Qué resuelve

Hoy AgroTech guarda cada gasto e ingreso con un solo monto, por cuartel. No sabe qué parte es IVA ni de
qué factura salió, así que el contador vuelve a cargar todo. El módulo guarda el comprobante, arma el
libro IVA del mes y calcula una posición estimada.

**No hace:** no presenta la declaración jurada, no pide la clave fiscal y no reemplaza al contador. La
emisión de facturas con ARCA es otro módulo.

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| IVA-1 | Como productor quiero cargar una factura de compra con su IVA, para no perder el crédito fiscal. | Admite varias alícuotas, valida CUIT y número, y rechaza un comprobante repetido. |
| IVA-2 | Como productor quiero que la IA lea los datos de la foto, para no tipearlos. | Completa el formulario y nada se guarda hasta que lo confirmo. |
| IVA-3 | Como productor quiero cargar mis facturas de venta. | Suman débito fiscal y quedan unidas a su ingreso. |
| IVA-4 | Como productor quiero ver la posición del mes. | Coincide con la que calcula el contador para el mismo mes. |
| IVA-5 | Como productor quiero ver qué gastos no tienen comprobante. | La lista muestra concepto, fecha y monto, y permite cargarlo desde ahí. |
| IVA-6 | Como contador quiero recibir los libros en una planilla. | Se abre en Excel, con comas decimales y un renglón por comprobante y alícuota. |
| IVA-7 | Como contador quiero que un mes revisado no cambie. | Un período cerrado rechaza altas, cambios y bajas. |

## 3. Cálculo de la posición

```
  Débito fiscal (IVA de las ventas)
- Crédito fiscal (IVA computable de las compras)
- Saldo técnico a favor del mes anterior
= Impuesto determinado   (si da negativo: saldo técnico a favor, pasa al mes siguiente)
- Percepciones y retenciones de IVA del mes
- Saldo de libre disponibilidad del mes anterior
= A pagar                (si da negativo: saldo de libre disponibilidad)
```

Los dos saldos a favor se guardan por separado, porque no se usan igual: el técnico solo descuenta
débito fiscal.

- Solo da crédito el comprobante que discrimina IVA (factura A y sus notas). Las B y C se registran sin crédito.
- Las notas de crédito restan del lado al que pertenecen.
- El IVA se redondea a dos decimales **por alícuota de cada comprobante**, y se admite corregirlo a mano
  hasta $ 1 para que coincida con el papel.
- La cuenta la hace la base con `NUMERIC`, no JavaScript con decimales flotantes.

**Ejemplo de la maqueta (diciembre de 2026):** débito 1.170.750 − crédito 882.600 − saldo técnico 145.000
= 143.150. Menos percepciones 61.800 y retenciones 40.000 = **41.350 a pagar**. Este caso va como test.

## 4. Datos

Migración `015-iva.sql`. Solo agrega: no cambia los montos ya cargados.

| Tabla | Para qué | Campos principales |
|-------|----------|--------------------|
| `config_fiscal` | Datos fiscales del productor | CUIT, razón social, condición frente al IVA, pago mensual o anual |
| `comprobantes` | Una fila por factura o nota | operación (compra o venta), tipo, punto de venta, número, fecha, período, CUIT y razón social, no gravado, exento, percepción de IVA, otros tributos, total |
| `comprobante_alicuotas` | Una fila por alícuota | neto, alícuota, IVA, IVA computable |
| `retenciones_iva` | Retenciones sufridas | fecha, período, CUIT del agente, certificado, importe |
| `periodos_iva` | Cierre mensual | período, estado, saldos iniciales y finales, fecha de cierre |

- `gastos.comprobante_id` e `ingresos.comprobante_id` (opcionales) unen los movimientos con su factura.
- **Una factura puede repartirse en varios cuarteles:** un comprobante, varios gastos. En el libro aparece una sola vez.
- Un comprobante no se repite: productor + operación + tipo + punto de venta + número + CUIT.
- Un comprobante cargado se **anula**, no se borra (igual que los envíos, ADR 0004).
- El `período` se guarda aparte de la fecha, porque una factura puede registrarse en un mes posterior.
- Todas las tablas nuevas llevan RLS.

### Monto con IVA o sin IVA

`gastos.monto` sigue siendo el total pagado, porque la caja se mueve por ese importe. Para un Responsable
Inscripto el IVA computable no es costo, así que el balance por cuartel queda hoy inflado. Propuesta: que
Balance muestre el costo **neto del IVA computable** cuando el gasto tenga comprobante, y aclare cuáles no lo tienen.

## 5. API

| Método y ruta | Qué hace |
|---------------|----------|
| `GET, PUT /api/iva/config` | Datos fiscales |
| `GET, POST /api/comprobantes` | Lista por período y operación; alta con su reparto por cuartel |
| `PUT /api/comprobantes/:id` | Corregir, con el período abierto (se manda completo) |
| `POST /api/comprobantes/:id/anular` | Anular |
| `POST /api/comprobantes/leer` | Lectura con IA; no guarda |
| `GET, POST /api/iva/retenciones`, `DELETE /api/iva/retenciones/:id` | Retenciones del mes |
| `GET /api/iva/posicion?periodo=2026-12` | Posición, resumen por alícuota y pendientes |
| `POST /api/iva/periodos/:periodo/cerrar` | Cierra y guarda los saldos |
| `POST /api/iva/periodos/:periodo/reabrir` | Reabre el último mes cerrado |

La lectura actual (`services/facturas.js`) devuelve ítems y montos. Hay que sumarle CUIT, tipo, número,
fecha, neto por alícuota y percepciones, sin romper lo que hoy usan Gastos y Stock.

## 6. Tests

- Posición: a pagar, saldo técnico, libre disponibilidad y arrastre entre meses.
- Varias alícuotas, factura C sin crédito y nota de crédito.
- CUIT inválido, comprobante repetido y total que no cierra.
- Factura repartida en tres cuarteles: una vez en el libro, tres gastos y mismo total.
- Período cerrado. Un productor no ve los comprobantes de otro.
- Lectura con IA simulada, sin llamar al servicio real.

## 7. Estilo nuevo

Objetivo: que parezca una herramienta de gestión y no una app promocional.

| Hoy | Propuesta |
|-----|-----------|
| Encabezado verde con degradado y curva | Título, período y acciones sobre fondo liso |
| Tarjetas de varios colores y sombras | Superficies blancas con líneas finas |
| Verde, azul, naranja y violeta a la vez | Un solo verde oscuro; el color queda para acciones y avisos |
| Títulos en mayúsculas con barra verde | Títulos en minúscula, con jerarquía por tamaño |
| Números sueltos en tarjetas | Tablas con números alineados a la derecha |
| Diez opciones en la barra del celular | Cuatro principales y «Más» |
| Inter | IBM Plex Sans, con cifras de ancho fijo |

Se conservan el modo oscuro, el celular como pantalla principal y todas las funciones.

**Cómo aplicarlo sin romper la app:** primero IVA, que es nueva; después Inicio, Gastos, Ingresos y
Balance; al final el resto. Las pantallas actuales tienen unos 590 renglones con estilos escritos adentro
del HTML, así que no alcanza con cambiar `styles.css`. Este rediseño **no está en las 100 horas** del formulario.

## 8. Plan (12 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| Migración, esquema y configuración fiscal | 2 |
| Cálculo de la posición y tests | 3 |
| API de comprobantes, retenciones y cierre | 3 |
| Pantallas y lectura con IA | 3 |
| Exportación y revisión con el contador | 1 |

## 9. Para confirmar con el contador

1. ¿La finca es **Responsable Inscripto**? Si es monotributo, este módulo no corresponde.
2. ¿Usan la **opción de pago anual** del IVA para actividad exclusivamente agropecuaria? Cambia cuándo se paga, no el libro mensual.
3. ¿La luz del pozo puede ir con la **alícuota reducida para riego**? ¿Qué hay que presentar?
4. ¿Quién emite el comprobante cuando se vende la fruta: la finca, o la fábrica con una liquidación?
5. ¿Qué alícuota usan para la fruta, los insumos y las labores?
6. ¿Una nota de crédito recibida resta crédito o suma débito en su liquidación?
7. ¿Le sirve una planilla, o necesita el archivo para importar en el Portal IVA de ARCA?

## 10. Normativa consultada (29/12/2026)

A validar con el contador; no todas las fuentes son normas vigentes consolidadas.

- [RG 5705/2025](https://www.argentina.gob.ar/normativa/nacional/norma-413494/texto): IVA Simple, formulario 2051.
- [RG 5707/2025](https://biblioteca.afip.gob.ar/dcp/REAG09005707_2025_05_30): cambios al Libro IVA Digital.
- [Especificaciones de importación de ARCA](https://arca.gob.ar/iva/iva-simple/especificaciones-especiales.asp).
- [IVA anual agropecuario](https://arca.gob.ar/actividadesAgropecuarias/herramientas-de-asistencia/iva-anual-agropecuario/procedimiento.asp) y [RG 1745](https://biblioteca.afip.gob.ar/dcp/REAG01001745_2004_09_24).
- [Ley de IVA, artículo 28](https://archivo.consejo.org.ar/Bib_elect/BD_Dic/documentos/art28_IVA.htm): alícuotas.
