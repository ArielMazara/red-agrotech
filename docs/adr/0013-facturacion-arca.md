# 0013. La factura se guarda antes de pedir el CAE, y cada productor usa su propio certificado

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

Emitir una factura depende de un servicio de ARCA que puede cortarse a mitad de camino. Si se corta
después de autorizar y la app reenvía a ciegas, quedan dos facturas por la misma venta. Además, para
conectarse hace falta un certificado que permite facturar en nombre del productor.

## Decisión

1. **Primero se guarda, después se pide el CAE.** La factura queda `pendiente` con su número. Sin una
   respuesta clara sigue pendiente: se consulta ese número en ARCA y recién si no está se puede
   reintentar o descartar. Se la reconoce por cliente, fecha e importe.
2. **Una sola pendiente** por punto de venta y tipo, asegurada con un índice único en la base. Con una
   pendiente, el mes de IVA no se cierra.
3. **Una factura con CAE no se edita ni se anula**: se corrige con una nota de crédito. Entra en
   `comprobantes` en la misma transacción que la marca autorizada, y de ahí sale el asiento.
4. **Cada productor tiene su certificado.** AgroTech genera la clave privada y la guarda cifrada con
   AES-256-GCM, atada a ese productor y a ese modo. La llave está en `ARCA_CLAVE_CIFRADO`, fuera de la
   base. La clave fiscal nunca se pide.
5. **Prueba y producción van separadas**: certificado, punto de venta y numeración. Lo de prueba no entra
   en IVA ni en Contabilidad.
6. **La factura guarda una copia** del emisor, el cliente y los renglones, en un campo JSON. Así un PDF
   viejo no cambia, y no hace falta una tabla de renglones que nadie consulta por separado.
7. **`node-forge`** arma el pedido de certificado y firma el acceso: Node no trae ninguna de las dos cosas.

## Consecuencias

- Si se pierde `ARCA_CLAVE_CIFRADO` hay que generar certificados nuevos. Las facturas no se pierden.
- El servidor de producción de ARCA ofrece un intercambio de claves débil que Node rechaza. Se excluye ese
  método solo en esas conexiones; el certificado del servidor se sigue verificando.
- No se emiten facturas C, notas de débito ni Facturas de Crédito Electrónicas: la app avisa cuando
  corresponden estas últimas.
- Falta una factura de homologación con un certificado real y la revisión del contador. Las preguntas están
  en [`modulo-facturacion.md`](../diseno/modulo-facturacion.md).
