# 0010. El IVA se calcula desde los comprobantes, como estimación, y el mes se cierra

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

Los gastos guardan un solo importe, el total pagado. Para saber el IVA del mes hace falta el detalle de
cada factura: netos, alícuotas y percepciones. Además, una misma factura puede repartirse en varios
cuarteles. El contador presenta la declaración jurada y la app no puede reemplazarlo.

## Decisión

1. **El comprobante es una tabla aparte** de `gastos` e `ingresos`, que apuntan a él. Una factura
   repartida en tres cuarteles son tres gastos y un solo renglón en el libro.
2. **`gastos.monto` sigue siendo el total pagado.** La caja y el balance no cambian.
3. **Los dos saldos a favor van separados**: el técnico solo descuenta débito fiscal; el de libre
   disponibilidad nace de percepciones y retenciones.
4. **Las cuentas se hacen en centavos enteros** y en el servidor. El IVA del papel puede diferir hasta
   $ 1 del calculado, por redondeo.
5. **Un comprobante no se borra: se anula.** Si creó gastos, esos gastos se quitan; los que ya existían quedan.
6. **Un mes cerrado no se modifica** y guarda sus saldos. Se cierra en orden y solo se reabre el último.
7. **La IA completa el formulario, no guarda.**
8. **Es una estimación**: la app no se conecta con ARCA ni pide la clave fiscal.

## Consecuencias

- Falta validar con el contador las alícuotas, el pago anual y el formato de la planilla.
- El balance por cuartel sigue mostrando el costo con IVA. Mostrarlo neto del IVA computable queda como
  una decisión aparte.
- `iva.html` estrena el estilo nuevo con su propia hoja, `iva.css`. El resto de la app
  pasó después a ese estilo y la base común quedó en `tema.css`.
