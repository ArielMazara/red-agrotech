# 0016. El gasto del combustible es la compra; la carga dice quién lo usó y dónde

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

Se sabía cuánto gasoil se compraba, pero no qué vehículo lo usaba, en qué cuartel ni si los litros coincidían con el
trabajo hecho. El formulario pide cruzarlo con el GPS, que todavía no está.

## Decisión

1. **Una carga del tanque no crea gastos.** Descuenta stock y muestra un costo. Si además creara un gasto, el
   gasoil se contaría dos veces. La carga en una estación sí crea el suyo, o se une a uno ya cargado.
2. **El gasto de la compra se puede repartir según el uso.** Pasa a cada cuartel según las cargas hechas desde esa
   compra hasta la siguiente. Se cambian los mismos gastos, así conservan el pago, el comprobante y los documentos.
3. **El consumo se mide de tanque lleno a tanque lleno**, con el horómetro o el cuentakilómetros. Las cargas
   parciales o sin lectura se suman a la siguiente.
4. **Cada vehículo se compara solo con sí mismo**, contra el valor del medio de sus 5 mediciones anteriores. El
   promedio se corre con un consumo raro y tapa el siguiente.
5. **El consumo y el costo no se guardan, se calculan.** Corregir una carga o el precio de una compra no deja
   números viejos.
6. **El tanque es un insumo de Stock y el vehículo una máquina de Campo.** Se reusan las compras, el stock mínimo, el
   ajuste por inventario y los avisos.
7. **Cada lectura guarda su origen**, tablero o GPS, para sumar el GPS sin cambiar las tablas.

## Consecuencias

- Sin lecturas no hay consumo, solo costo.
- El aviso dice que un consumo se salió de lo normal, no por qué.
- Con el mes contable cerrado, la compra ya no se puede repartir. El costo por uso se sigue viendo.
- Los límites (20 % de desvío, 3 % de faltante) son iniciales y hay que ajustarlos con el uso.
- Requiere la migración `020-combustible.sql`.
