# Diseño del módulo Facturación ARCA

- **Estado:** programado; faltan la prueba en homologación y la revisión del contador
- **Fecha:** 2026-12-29
- **Maqueta:** [maqueta-facturacion.html](maqueta-facturacion.html) (datos inventados, no se conecta con ARCA)

## 1. Qué resuelve

Hoy el productor hace la factura en la página de ARCA y después la vuelve a cargar en AgroTech. Con el
módulo la emite desde la app, con los datos del envío, y queda registrada sola en IVA ventas y en el
libro diario.

**Emite:** facturas A y B, y las notas de crédito A y B para corregirlas. En pesos y por venta de productos.

**No hace en esta versión:**

- Factura C (monotributo y exentos), notas de débito, servicios, exportación y moneda extranjera.
- **Factura de Crédito Electrónica MiPyME.** La app avisa cuando corresponde y no emite la factura común (ver sección 6).
- Buscar los datos del cliente en ARCA: es otro servicio, con otra autorización.

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| FAC-1 | Como productor quiero emitir una factura a la fábrica desde la app. | ARCA devuelve el CAE y la factura muestra número, CAE y vencimiento. |
| FAC-2 | Como productor quiero facturar un envío sin volver a escribir los datos. | Cliente, producto y kilos de balanza vienen cargados; falta el precio. |
| FAC-3 | Como productor quiero que la app elija entre A y B. | Sale de la condición del cliente ante el IVA. |
| FAC-4 | Como productor quiero el PDF para mandarlo. | Tiene los datos obligatorios, el CAE y el QR, que abre la verificación de ARCA. |
| FAC-5 | Como productor quiero que se registre sola. | Aparece una sola vez en IVA ventas y en el diario. |
| FAC-6 | Como productor quiero corregir una factura. | Se emite una nota de crédito unida a la factura, por el total o por una parte. |
| FAC-7 | Como productor no quiero facturar dos veces si se corta internet. | La app consulta a ARCA antes de reintentar. |
| FAC-8 | Como productor quiero probar sin riesgo. | En modo prueba nada entra en IVA ni en el diario, y el PDF dice «Sin validez fiscal». |

## 3. Decisión principal: guardar primero, pedir el CAE después

Si la conexión se corta después de que ARCA autorizó, la app no se entera. Reenviar a ciegas da un error
de numeración o, con un número nuevo, **dos facturas por la misma venta**. El manual de ARCA indica
consultar el comprobante en ese caso.

```mermaid
stateDiagram-v2
  [*] --> pendiente: se guarda con su número
  pendiente --> autorizada: ARCA da el CAE, o ya la tenía
  pendiente --> rechazada: ARCA informa el motivo
  pendiente --> pendiente: ARCA no la tenía, se reintenta
  pendiente --> descartada: ARCA no la tenía, se abandona
```

1. Se pide a ARCA el último número autorizado y se suma uno.
2. Se guarda la factura con ese número, en estado `pendiente`, y recién ahí se pide el CAE.
3. Con el CAE, en una misma transacción, se marca `autorizada` y se inserta en `comprobantes`.
4. Sin respuesta, queda en «Para resolver» y el productor la consulta con un botón. Si ARCA ya la tenía, recupera el CAE
   después de comparar cliente, fecha e importe. Si no la tenía, ofrece reintentar o descartar.

- La base permite **una sola factura pendiente** por punto de venta y tipo.
- Una rechazada no ocupa número: se corrige y se vuelve a emitir.
- El diario no necesita cambios: ya arma el asiento a partir de `comprobantes`.

## 4. Certificado y seguridad

ARCA identifica a la app con un certificado digital. **La clave fiscal nunca se pide ni se guarda.**

| Paso | Quién | Dónde |
|------|-------|-------|
| 1. Generar la clave privada y el pedido de certificado | AgroTech | En el servidor |
| 2. Subir el pedido y descargar el certificado | Productor | ARCA, con su clave fiscal |
| 3. Asociar el certificado a «Facturación Electrónica» | Productor | ARCA, Administrador de Relaciones |
| 4. Dar de alta un punto de venta para web services | Productor o contador | ARCA |
| 5. Subir el certificado y probar la conexión | Productor | AgroTech |

- La clave privada se guarda cifrada (AES-256-GCM) y no sale en ninguna respuesta. La llave de cifrado es una variable de entorno de Render, no está en la base.
- Si se pierde esa llave, se generan certificados nuevos. Las facturas emitidas no se pierden.
- El permiso de ARCA dura 12 horas. Se guarda cifrado y se reutiliza, como pide la especificación.
- El certificado vence: la app avisa 30 días antes.
- Prueba y producción usan certificados, direcciones y numeración separados.
- Para pasar a producción hace falta haber emitido una factura de prueba y confirmarlo.

**Alternativa descartada:** un certificado único de AgroTech al que cada productor le delega el servicio.
Es más simple para el productor, pero AgroTech quedaría como responsable de facturar por terceros.

## 5. Reglas

| Tema | Regla |
|------|-------|
| Emisor | Solo responsable inscripto. Con monotributo o exento, la pantalla explica que falta la factura C. |
| Tipo | **A** si el cliente es responsable inscripto o monotributista; **B** si es exento o consumidor final. |
| Cliente | CUIT válido. El consumidor final puede ir sin identificar por debajo de $ 10.000.000. |
| Alícuota | Propone 10,5 % para fruta fresca. Se puede cambiar. |
| Fecha | Hasta 5 días antes o después de hoy, sin pasarse del mes ni ser anterior a la última factura del mismo tipo. |
| Mes cerrado | No se emite con fecha de un mes de IVA o de Contabilidad cerrado. Se controla antes de llamar a ARCA. |
| Importes | Se calculan en centavos enteros. El IVA se calcula sobre la suma de cada alícuota. |
| Corrección | Una factura con CAE no se edita ni se anula: se corrige con nota de crédito. |
| Nota de crédito | Las notas de una factura no pueden sumar más que ella. |
| Envío | Un envío facturado no se ofrece de nuevo, salvo que su factura se haya acreditado por completo. |

Los topes de dinero se guardan con su fecha de vigencia, porque ARCA los cambia.

## 6. Factura de Crédito Electrónica: el punto a decidir

Cuando una MiPyME le vende a una **empresa grande** por $ 5.549.862 o más, tiene que emitir una Factura de
Crédito Electrónica, no una común. A $ 320 el kilo más IVA, el tope se alcanza con unos 15.700 kg. **Una
venta normal de durazno a una conservera puede quedar alcanzada.**

La propuesta para esta versión es avisar y no emitir:

- En cada cliente se marca si ARCA lo tiene como empresa grande.
- Si la venta llega al tope, la app explica el motivo y manda a emitirla en ARCA. Después se carga en IVA como hasta ahora.
- Si el dato del cliente está mal, ARCA rechaza la factura (código 10192) y la app muestra lo mismo.

Agregarla exige además CBU, vencimiento de pago, aceptación del cliente y sus propias notas de crédito.
No entra en las 17 horas.

## 7. Tablas nuevas

Migración `017-facturacion.sql`. Todas con RLS.

| Tabla | Para qué | Campos principales |
|-------|----------|--------------------|
| `config_facturacion` | Datos del emisor | ambiente, domicilio, Ingresos Brutos, inicio de actividades |
| `conexiones_arca` | Una por ambiente | punto de venta, pedido, certificado, vencimiento, clave privada y permiso cifrados |
| `clientes_fiscales` | A quién se factura | CUIT o DNI, razón social, condición ante el IVA, domicilio, empresa grande |
| `facturas` | Cada pedido a ARCA | ambiente, estado, tipo, punto de venta, número, fecha, importes, copia de los datos (JSON), CAE, vencimiento, motivo, envío, factura corregida, comprobante |

- CUIT, razón social y condición del emisor ya están en `config_fiscal`: no se repiten.
- `compradores` es una agenda de contactos, sin CUIT. Por eso los clientes fiscales van aparte.
- La factura guarda una copia del emisor, del cliente y de los renglones. El PDF viejo no cambia si después cambia el domicilio.
- La API no deja editar ni anular desde IVA el comprobante de una factura con CAE.

## 8. API

| Método y ruta | Qué hace |
|---------------|----------|
| `GET, PUT /api/facturacion/config` | Datos del emisor y estado de la conexión |
| `PUT /api/facturacion/ambiente` | Pasa a prueba o a producción |
| `PUT /api/facturacion/conexion` | Punto de venta |
| `POST /api/facturacion/conexion/pedido` | Genera la clave y devuelve solo el pedido (CSR) |
| `PUT /api/facturacion/conexion/certificado` | Guarda el certificado, si corresponde a la clave y al CUIT |
| `POST /api/facturacion/conexion/probar` | Prueba la conexión y el punto de venta |
| `GET, POST /api/facturacion/clientes`, `PUT /api/facturacion/clientes/:id` | Clientes |
| `GET /api/facturas?periodo=` | Facturas del mes, pendientes y envíos sin facturar |
| `POST /api/facturas` | Emite una factura |
| `POST /api/facturas/:id/consultar`, `/reintentar` y `/descartar` | Resuelve una factura sin respuesta |
| `POST /api/facturas/:id/nota-de-credito` | Emite la nota de crédito |

Dependencia nueva: `node-forge`, para armar el pedido de certificado y firmar el acceso. El resto se hace
con lo que trae Node.

## 9. PDF y QR

- Original y duplicado, con el mismo armado que el remito.
- El QR lleva los datos que define ARCA y abre `https://www.arca.gob.ar/fe/qr/`.
- La factura B muestra los precios con IVA y el recuadro «Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)», con el IVA contenido.
- En modo prueba lleva la marca «Sin validez fiscal» y no lleva QR.

## 10. Tests

Los tests automáticos usan un ARCA simulado; nunca llaman al real.

- Aprobada: un CAE, un comprobante, un asiento, con los mismos importes.
- **Corte después de autorizar:** se recupera el CAE y no hay una segunda factura.
- Corte antes de autorizar: se reintenta con el mismo número.
- Dos emisiones al mismo tiempo: no repiten número.
- Rechazo: muestra el motivo y no entra en IVA.
- Tipo A o B según el cliente; fechas fuera de rango; mes cerrado; tope de crédito electrónica.
- Nota de crédito mayor que la factura: rechazada.
- La clave privada no aparece en ninguna respuesta ni en los registros.
- Un productor no ve las facturas ni el certificado de otro.
- **Prueba real, a mano:** una factura de homologación con CAE válido.

## 11. Plan (17 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| Probar que Render llega a los servidores de ARCA | 1 |
| Migración, clientes y datos del emisor | 2 |
| Certificado, cifrado y acceso | 4 |
| Emisión, reintentos y nota de crédito, con sus tests | 5 |
| Pantallas | 3 |
| PDF y QR | 1 |
| Prueba en homologación y correcciones | 1 |

**Cambio en el orden:** desde la computadora ya se comprobó que los servidores de ARCA responden, en prueba
y en producción. La misma prueba desde Render se hace al publicar el módulo, con el botón «Probar
ahora», que funciona aunque todavía no haya certificado.

**Lo que tiene que hacer el productor en ARCA:** sacar el certificado de prueba con su clave fiscal, en el
servicio WSASS. Sin eso se puede programar todo, pero no hacer la prueba real.

## 12. Para confirmar con el contador

1. ¿La conservera figura como **empresa grande**? ¿Corresponde Factura de Crédito Electrónica?
2. En la venta de durazno para industria, ¿factura el productor, o la fábrica emite la liquidación?
3. ¿Corresponde 10,5 % también cuando la fruta va a industria?
4. Si el precio se fija después de la entrega, ¿cuándo se emite la factura y cómo se hace el ajuste?
5. ¿La fábrica retiene IVA, Ganancias o Ingresos Brutos? ¿Alcanza con registrarlo al cobrar?
6. ¿Qué punto de venta conviene usar? Tiene que ser distinto del de «Comprobantes en línea».
7. ¿El tope de $ 10.000.000 para consumidor final y el recuadro de transparencia siguen vigentes?

## 13. Fuentes

- ARCA: [manual WSFEv1 v4.8](https://www.arca.gob.ar/ws/documentacion/manuales/manual-desarrollador-ARCA-COMPG.pdf), [acceso (WSAA)](https://www.arca.gob.ar/ws/documentacion/wsaa.asp), [certificados](https://www.arca.gob.ar/ws/documentacion/certificados.asp) y [QR](https://www.arca.gob.ar/fe/qr/documentos/QRespecificaciones.pdf).
- [Factura de Crédito Electrónica MiPyME](https://servicioscf.afip.gob.ar/facturadecreditoelectronica/default.asp): tope de $ 5.549.862 desde el 14/04/2026.
- [RG 5700/2025](https://www.boletinoficial.gob.ar/detalleAviso/primera/326743/20250610): identificación del consumidor final.
- [RG 5614/2024](https://www.argentina.gob.ar/normativa/nacional/norma-407183/texto): transparencia fiscal al consumidor.
- [Artículo 28 de la Ley de IVA](https://archivo.consejo.org.ar/Bib_elect/BD_Dic/documentos/art28_IVA.htm): alícuota de la fruta fresca.
