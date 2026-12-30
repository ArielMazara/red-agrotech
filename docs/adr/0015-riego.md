# 0015. El riego da un costo estimado; el gasto lo crea la factura de luz repartida

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

La finca riega con pozo y la luz es uno de sus gastos. La factura llega entera: no dice cuánto costó regar cada
cuartel ni cuánto se pagó de más por regar en el horario caro.

## Decisión

1. **Un riego no crea gastos.** Muestra un costo estimado, con los kWh y el precio de cada horario. Si además
   creara un gasto, la luz se contaría dos veces.
2. **La factura se reparte según lo que costó regar cada cuartel** en su período, no por hectárea. Sin riegos
   anotados se reparte por hectárea y se avisa.
3. **El reparto queda guardado.** Corregir una tarifa o los kW no cambia una factura que ya creó gastos. Sus
   riegos y sus gastos no se modifican hasta borrarla.
4. **La factura se carga una sola vez.** Desde IVA, el mismo comprobante alimenta el libro, los gastos y Riego.
   Un gasto que ya estaba se une, sin duplicarlo.
5. **Precios y horarios se cargan a mano, con fecha de vigencia.** El cuadro del EPRE es un PDF y cambia de
   formato; el productor tiene el dato en su factura.
6. **La bomba es una máquina más.** Usa el service, los repuestos y los avisos que ya había; se agregó el service
   por horas de bombeo.
7. **El riego se escribe solo en el Cuaderno**, y se corrige desde Riego.

## Consecuencias

- El estimado no incluye impuestos ni cargos fijos: queda por debajo de la factura.
- Hay una sola franja cara por día. Si la tarifa pasa a tener dos, hay que ampliar la tabla.
- Los m³ salen de horas por caudal: no reemplazan a un caudalímetro.
- Requiere la migración `019-riego.sql`.
