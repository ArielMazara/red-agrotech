# 0012. Los asientos se calculan desde los movimientos y se guardan al cerrar el mes

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

Los gastos, ingresos, cheques e inversiones se escriben desde muchas rutas (gastos, ingresos,
comprobantes, stock, cosecha, máquinas, cartera) y además se editan y se borran. Si cada una tuviera que
guardar su asiento, alcanzaría con olvidarse de una para que el libro diario quede mal sin aviso. El
contador necesita que un mes ya revisado no cambie más.

## Decisión

1. **Con el mes abierto, los asientos se calculan** cada vez que se piden. Solo se guardan los manuales.
   El número es provisorio.
2. **Al cerrar el mes se guardan todos**, numerados y corridos con los del mes anterior. Desde ahí se leen
   de la tabla. Se cierra en orden y solo se reabre el último.
3. **La base protege el mes cerrado.** Un disparador en `gastos`, `ingresos`, `cheques_cartera` e
   `inversiones` rechaza todo cambio que altere un asiento ya guardado, venga de donde venga. La API
   responde 409. Los comprobantes, las retenciones y el IVA se controlan en su servicio.
4. **Cada asiento guarda `origen` y `origen_id`**, no una clave foránea por tipo de movimiento: serían
   siete columnas casi siempre vacías, y un asiento cerrado tiene que sobrevivir a su movimiento.
5. **La cuenta de un gasto** es la elegida a mano o, si no, la de la palabra más larga que coincida con
   el concepto. Lo que no coincide va a «Gastos a clasificar» e impide cerrar.
6. **Un gasto a pagar es una deuda desde que se carga** (Proveedores) y se cancela el día del pago.
7. Se suma en centavos enteros, y un asiento que no balancea no se arma ni se guarda.

## Consecuencias

- Sirve para lo ya cargado: basta con elegir el primer mes.
- Cambiar una regla de palabras cambia los asientos de los meses abiertos, nunca los cerrados.
- El Balance por cuartel no cambia: sigue mostrando la plata que entró y salió.
- No es un libro rubricado, no ajusta por inflación ni calcula amortizaciones.
- Falta validar con el contador el plan de cuentas y las preguntas de
  [`modulo-diario.md`](../diseno/modulo-diario.md).
