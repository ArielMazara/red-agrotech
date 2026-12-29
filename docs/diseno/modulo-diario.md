# Diseño del módulo Contabilidad: plan de cuentas y libro diario

- **Estado:** programado; falta la revisión del contador
- **Fecha:** 2026-12-29
- **Maqueta:** [maqueta-diario.html](maqueta-diario.html) (datos inventados, no guarda nada)

## 1. Qué resuelve

AgroTech ya sabe qué se compró, se vendió y se cobró, pero no con criterio contable. El módulo arma los
asientos solo, a partir de lo que ya se carga, para que el contador **revise en lugar de cargar**.

**No hace:** no es un libro rubricado, no presenta balances, no ajusta por inflación, no calcula
amortizaciones y no liquida Ganancias. Es un registro de gestión para el productor y su contador.

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| CON-1 | Como productor quiero que cada movimiento genere su asiento sin hacer nada. | Todo gasto, ingreso, cobro de cheque, comprobante e inversión aparece en el diario y el debe es igual al haber. |
| CON-2 | Como contador quiero cambiar el plan de cuentas. | Puedo agregar y renombrar cuentas; una cuenta con movimientos se desactiva, no se borra. |
| CON-3 | Como productor quiero que cada gasto vaya a la cuenta correcta. | La app la elige por palabras del concepto; lo que no reconoce queda en «Gastos a clasificar» y se corrige con un toque. |
| CON-4 | Como contador quiero cargar asientos de ajuste. | No se guarda si no balancea. |
| CON-5 | Como contador quiero ver el mayor de una cuenta. | Muestra saldo anterior, movimientos y saldo final. |
| CON-6 | Como contador quiero el balance de sumas y saldos. | Los totales del debe y del haber coinciden, y los saldos deudores y acreedores también. |
| CON-7 | Como contador quiero que un mes revisado no cambie. | Un mes cerrado rechaza cambios; se corrige con un asiento de ajuste en un mes abierto. |
| CON-8 | Como productor quiero mandarle todo al contador. | Diario, mayor y sumas y saldos salen en PDF. |

## 3. Decisión principal: los asientos se calculan, y se guardan al cerrar

Hoy los gastos y los ingresos se escriben desde seis rutas: gastos, ingresos, comprobantes, stock,
cosecha y máquinas. Además se editan y se borran.

| Opción | A favor | En contra |
|--------|---------|-----------|
| Guardar el asiento cada vez que se escribe un movimiento | El diario es una tabla más | Hay que tocar las seis rutas, y cada edición o borrado; si falta una, el diario queda mal sin aviso |
| **Calcularlos al abrir el mes y guardarlos al cerrarlo** (propuesta) | Siempre coincide con los movimientos; las rutas no aprenden contabilidad; sirve para lo ya cargado | El número de asiento es provisorio hasta el cierre |

- **Mes abierto:** un servicio lee los movimientos del mes y arma los asientos. Los manuales sí se guardan.
- **Mes cerrado:** se guardan los asientos con su número definitivo y desde ahí se leen de la tabla.
- Se cierra en orden y solo se reabre el último, igual que IVA. Si IVA está activo, ese mes de IVA tiene que estar cerrado antes.

## 4. Qué asiento genera cada movimiento

| Movimiento | Debe | Haber |
|------------|------|-------|
| Factura A de compra | Cuenta del gasto (neto y no gravado) + IVA crédito fiscal + Percepciones + Impuestos y tasas | Banco si se pagó en el día; si no, Proveedores |
| Factura B o C de compra, o IVA no computable | Cuenta del gasto, por el total | Igual que arriba |
| Gasto sin comprobante | Cuenta del gasto | Banco o Caja; Proveedores si está programado |
| Pago de un gasto programado | Proveedores | Banco o Caja |
| Factura de venta | Deudores por ventas | Venta de fruta + IVA débito fiscal |
| Ingreso unido a una factura | Caja, Banco o Cheques en cartera | Deudores por ventas |
| Ingreso sin factura | Caja, Banco o Cheques en cartera | Venta de fruta |
| Cheque descontado | Banco (neto) + Gastos financieros | Lo que corresponda por el total |
| Cheque cobrado | Banco | Cheques en cartera |
| Retención de IVA sufrida | Percepciones y retenciones de IVA | Deudores por ventas |
| Compra y venta de inversiones | Inversiones / Banco | Banco / Inversiones, y la diferencia a Resultado de inversiones |
| Cierre del mes de IVA | IVA débito fiscal + saldos a favor nuevos | IVA crédito, percepciones, saldos a favor anteriores e IVA a pagar |
| Nota de crédito | El asiento de su factura, invertido | |

- **Una factura repartida en varios cuarteles es un solo asiento**; el cuartel queda como dato de cada renglón.
- Un comprobante sin gasto unido queda en Proveedores o Deudores hasta que se una.
- Se suma en centavos enteros, como en IVA ([ADR 0010](../adr/0010-modulo-iva.md)).

**Ejemplo de la maqueta (diciembre de 2026):** diez asientos. La liquidación de IVA es débito 525.000 =
crédito 378.000 + saldo técnico 100.000 + a pagar 47.000. Este caso va como test.

## 5. Datos que hoy faltan

Los movimientos no guardan todo lo que pide un asiento. Se agregan columnas opcionales:

| Falta | Por qué importa | Propuesta |
|-------|-----------------|-----------|
| Cómo se pagó un gasto | No se sabe si salió de Caja o de Banco | `gastos.medio_pago`; si está vacío, usa la cuenta habitual que elija el productor |
| Cuándo se pagó un gasto programado | `fecha` es el vencimiento | `gastos.pagado_en`, que se completa al marcarlo pagado |
| Cuándo se cobró un cheque | Solo se guarda que está cobrado | `cheques_cartera.cobrado_en` |
| Fecha de un ingreso | Solo está el momento en que se cargó | `ingresos.fecha`; si está vacía, usa la de carga |
| Cuenta del gasto | El concepto es texto libre | `gastos.cuenta_id`; si está vacía, usa las reglas por palabras |

**Los ingresos marcados como rechazados** no tienen fecha de rechazo. Para no inventar un asiento, se
muestran en la lista «Para revisar» y el contador decide el ajuste.

## 6. Tablas nuevas

Migración `016-contabilidad.sql`. Solo agrega; no cambia montos. Todas con RLS.

| Tabla | Para qué | Campos principales |
|-------|----------|--------------------|
| `cuentas` | Plan de cuentas | código, nombre, tipo (activo, pasivo, patrimonio, ingreso, egreso), activa, función fija |
| `reglas_cuenta` | Qué palabra va a qué cuenta | palabra, cuenta |
| `asientos` | Manuales, y todos los del mes al cerrarlo | número, fecha, período, detalle, origen |
| `lineas_asiento` | Renglones | asiento, cuenta, cuartel, debe, haber |
| `periodos_contables` | Meses cerrados | período, fecha de cierre |
| `config_contable` | Inicio | primer mes, cuenta habitual de pago |

- Las cuentas que usa la app (Caja, Banco, Proveedores, IVA…) tienen una **función fija**: se renombran, pero no se borran.
- La base exige que cada renglón tenga debe o haber, no los dos; el balanceo se verifica en la misma transacción que guarda.

## 7. Plan de cuentas inicial

| Grupo | Cuentas |
|-------|---------|
| 1 Activo | Caja · Banco · Cheques en cartera · Deudores por ventas · IVA crédito fiscal · Percepciones y retenciones de IVA · IVA saldo técnico a favor · IVA de libre disponibilidad · Inversiones · Maquinaria y rodados |
| 2 Pasivo | Proveedores · IVA débito fiscal · IVA a pagar |
| 3 Patrimonio | Capital · Retiros del titular |
| 4 Ingresos | Venta de fruta · Otros ingresos · Resultado de inversiones |
| 5 Egresos | Insumos · Combustibles · Mano de obra · Energía y riego · Repuestos y mantenimiento · Fletes · Impuestos y tasas · Gastos financieros · Gastos a clasificar |

## 8. API

| Método y ruta | Qué hace |
|---------------|----------|
| `GET, PUT /api/contabilidad/config` | Primer mes y cuenta habitual de pago |
| `GET, POST /api/contabilidad/cuentas`, `PATCH /api/contabilidad/cuentas/:id` | Plan de cuentas |
| `GET, POST /api/contabilidad/reglas`, `DELETE /api/contabilidad/reglas/:id` | Palabras que asignan cuenta |
| `GET /api/contabilidad/diario?periodo=` | Asientos del mes y lista para revisar |
| `POST /api/contabilidad/asientos`, `PUT` y `DELETE /api/contabilidad/asientos/:id` | Asientos manuales, con el mes abierto |
| `GET /api/contabilidad/mayor?cuenta=&desde=&hasta=` | Mayor de una cuenta |
| `POST /api/contabilidad/clasificar` | Cuenta de un gasto, ingreso o factura; si se pide, la recuerda por palabra |
| `GET /api/contabilidad/sumas-y-saldos?periodo=` | Balance de comprobación |
| `POST /api/contabilidad/periodos/:periodo/cerrar` y `/reabrir` | Cierre mensual |

Editar o borrar un gasto, ingreso o cheque de un mes contable cerrado responde 409, con la explicación.
Lo controla la base con disparadores, así vale para todas las rutas (ver [ADR 0012](../adr/0012-contabilidad.md)).

## 9. Tests

- Un test por cada renglón de la tabla de la sección 4, con sus importes.
- Todo asiento balancea, incluso con centavos y con varias alícuotas.
- Factura repartida en tres cuarteles: un asiento y mismo total.
- Sumas y saldos cierra, y el saldo de cada mayor coincide con su renglón.
- Asiento manual desbalanceado: rechazado. Mes cerrado: rechaza cambios desde las seis rutas.
- Un productor no ve las cuentas ni los asientos de otro.

## 10. Plan (15 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| Migración, plan de cuentas y reglas | 3 |
| Servicio que arma los asientos, con sus tests | 5 |
| API, asientos manuales y cierre | 3 |
| Pantallas | 3 |
| PDF y revisión con el contador | 1 |

## 11. Para confirmar con el contador

1. ¿Le sirve este plan de cuentas, o usa uno propio que convenga copiar?
2. ¿Qué **saldos iniciales** cargamos (caja, banco, cheques, deudas, capital) y desde qué mes?
3. ¿Los insumos van al gasto cuando se compran, o al stock y al gasto cuando se usan? La propuesta es lo primero.
4. ¿La compra de un tractor va a Maquinaria y rodados? La app no calcula la amortización.
5. ¿El ejercicio cierra el 31 de diciembre o al terminar la campaña?
6. ¿La finca está obligada a llevar contabilidad? Si lo está, este módulo no reemplaza los libros rubricados.
7. ¿Alcanza con el PDF, o necesita también una planilla para importar en su sistema?
