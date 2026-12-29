# Diseño del módulo Documentos

- **Estado:** programado; probado con el almacenamiento real; falta la cámara del celular y la revisión del contador
- **Fecha:** 2026-12-29
- **Maqueta:** [maqueta-documentos.html](maqueta-documentos.html) (datos inventados, no sube nada)

## 1. Qué resuelve

Hoy los comprobantes quedan en papel o perdidos en el celular. Con el módulo, la foto o el PDF queda
guardado junto al movimiento al que corresponde y se encuentra por fecha, CUIT o tipo.

**Guarda:** facturas, remitos, DTV-e, certificados, contratos, extractos y otros. Fotos (JPG, PNG, WebP) y PDF.

**No hace en esta versión:**

- Guardar las facturas que emite AgroTech ni el remito autoimpresor: la app ya los genera cuando se piden.
- Leer el texto adentro de los archivos para buscarlos.
- Subir sin señal.
- Un usuario propio para el contador (ver sección 6).

## 2. Historias de usuario

| ID | Historia | Se acepta cuando |
|----|----------|------------------|
| DOC-1 | Como productor quiero sacarle una foto a la factura y guardarla. | La foto se achica en el celular, se sube y aparece en la lista. |
| DOC-2 | Como productor quiero que quede unida a su movimiento. | Se ve desde el comprobante, el gasto, el ingreso, el envío o la certificación. |
| DOC-3 | Como productor no quiero cargar dos veces la foto que ya leyó la IA. | Al confirmar el comprobante en IVA, la foto queda adjunta. |
| DOC-4 | Como productor quiero encontrar un papel cuando me lo piden. | Se busca por texto, CUIT, tipo y mes. |
| DOC-5 | Como productor quiero verlo sin descargarlo. | Se abre en la app, también en el celular. |
| DOC-6 | Como productor quiero saber qué me falta. | La pantalla lista los comprobantes del mes sin archivo. |
| DOC-7 | Como productor quiero pasarle el mes al contador. | Se descarga un ZIP con los archivos ordenados y un índice. |
| DOC-8 | Como productor quiero que nadie más los vea. | Otro productor recibe 404, y sin sesión no hay dirección pública. |

## 3. Decisión principal: dónde se guardan

**Supabase Storage, en un espacio privado.** La base guarda solo la referencia.

| Opción | A favor | En contra |
|--------|---------|-----------|
| **Supabase Storage** | Ya se usa Supabase: sin cuenta nueva. 1 GB gratis | El espacio gratis es chico |
| Cloudflare R2 | 10 GB gratis y sin cobro por descarga | Otra cuenta y otro servicio que mantener |
| Dentro de PostgreSQL | Nada nuevo | Agranda la base y sus copias |
| Google Drive | El productor ya lo conoce | Pide permisos sobre su cuenta y los archivos se pueden mover o borrar por afuera |

Con fotos achicadas a unos 500 KB (estimación), 1 GB alcanza para unas 2.000. El código que habla con el
almacenamiento va en un solo archivo, `almacenamiento.js`: si hay que mudarse, se cambia ahí.

## 4. Cómo viaja un archivo

```mermaid
sequenceDiagram
  participant C as Celular
  participant A as API
  participant S as Almacenamiento privado
  participant B as Base
  C->>C: achica la foto
  C->>A: sube el archivo, con su sesión
  A->>A: revisa tipo real, tamaño y espacio
  A->>S: lo guarda con un nombre al azar
  A->>B: guarda la referencia
  C->>A: quiero verlo
  A->>C: enlace que vence a los 5 minutos
  C->>S: lo abre con ese enlace
```

- La subida pasa por la API para poder revisar el archivo. La descarga va directa, así Render no carga con ella.
- Primero se guarda el archivo y después la fila. Si la fila falla, se borra el archivo.
- La llave del almacenamiento está solo en Render. Nunca llega al navegador.

## 5. Reglas

| Tema | Regla |
|------|-------|
| Tipo de archivo | Se mira el contenido, no el nombre. Un archivo disfrazado de PDF se rechaza. |
| Tamaño | Hasta 10 MB por archivo. |
| Espacio | 300 MB por productor, para que una cuenta no ocupe todo. Avisa al 80 %. |
| Vínculo | Cada documento se une a un movimiento o a ninguno. Un movimiento puede tener varios. |
| Factura repartida | Se une al comprobante, y se ve también desde sus gastos o ingresos. |
| Repetido | El mismo archivo dos veces: avisa y muestra el que ya está. |
| Datos | Si se une a un movimiento, propone su fecha, CUIT y nombre. Se pueden corregir. |
| Borrar | Pide confirmación y es definitivo. No se puede si el movimiento es de un mes cerrado en IVA o Contabilidad. |
| Mes | El del comprobante en el libro IVA; si no tiene comprobante, el de su fecha. |
| Se borra el movimiento | El documento queda, sin vincular. |
| Se borra la cuenta | Se borran también todos sus archivos. |

## 6. Qué recibe el contador

La documentación de la práctica dice que «el contador los ve con su acceso», pero AgroTech **no tiene
usuarios de contador**: cada cuenta es de un productor. Crear ese acceso exige invitaciones, permisos de
solo lectura y revisar todas las rutas. No entra en 7 horas.

**Decisión:** un botón «Descargar mes» que arma un ZIP para mandarle, con:

- los archivos en carpetas (compras y gastos, ventas e ingresos, envíos, otros), nombrados con fecha, proveedor y número;
- un índice en planilla: fecha, tipo, CUIT, nombre, importe y archivo;
- la lista de comprobantes a los que les falta el archivo.

El acceso propio del contador puede sumarse más adelante como mejora aparte.

## 7. Tabla nueva

Migración `018-documentos.sql`, con RLS.

| Tabla | Campos principales |
|-------|--------------------|
| `documentos` | productor, tipo, fecha, CUIT, nombre (de quién es), detalle, nombre del archivo, formato, tamaño, huella SHA-256, ruta interna, y el vínculo: comprobante, gasto, ingreso, envío o certificación |

- El vínculo son cinco columnas con clave foránea y un control de que se use una sola. Así la base impide
  apuntar a un movimiento que no existe.
- La huella es única por productor: de ahí sale el aviso de repetido.
- `certificaciones` y `requisitos_certificacion` ya tienen un enlace escrito a mano (`documento_url`). Se conserva.

## 8. API

| Método y ruta | Qué hace |
|---------------|----------|
| `GET /api/documentos?periodo=&vinculo=` | Los del mes o de un movimiento, el espacio usado y las compras del mes sin archivo. El texto y el tipo se filtran en la pantalla |
| `GET /api/documentos/movimientos` | Los últimos movimientos, para elegir a cuál corresponde |
| `POST /api/documentos` | Sube un archivo con sus datos |
| `PUT /api/documentos/:id` | Corrige los datos o el vínculo |
| `GET /api/documentos/:id/enlace` | Enlace de 5 minutos para verlo o descargarlo |
| `DELETE /api/documentos/:id` | Lo borra |

No hacen falta dependencias nuevas en la API. El ZIP se arma en el navegador con JSZip, cargado desde la
misma CDN que las otras librerías.

**Configuración:** dos variables en Render, `SUPABASE_URL` y `SUPABASE_SECRET_KEY`. La segunda da acceso a
todo el proyecto de Supabase: se carga a mano y no se comparte.

## 9. Pantallas

- **Documentos** (`documentos.html`), en el menú después de Contabilidad: lista con búsqueda, lo que falta y el espacio usado.
- **Botón «Documentos»** en comprobantes de IVA, gastos, ingresos, envíos y certificaciones.
- **IVA:** al leer una factura con IA, la foto queda adjunta al guardar.

## 10. Copias de seguridad

**El respaldo actual no incluye los archivos**: copia la base, y Supabase aclara que sus copias de la base
tampoco los traen. Este módulo suma `scripts/backup-documentos.js`, que los descarga a la misma carpeta de respaldos. Hacerlo
automático y en la nube es parte del módulo siguiente, la migración.

## 11. Tests

Con un almacenamiento simulado; nunca usan el real.

- Sube, lista, busca, abre y borra, con cada tipo de archivo.
- Un archivo disfrazado, vacío, de más de 10 MB o que pasa el límite de espacio: rechazado, sin dejar restos.
- Falla la base después de subir: el archivo se borra.
- Repetido: devuelve el que ya estaba.
- Un productor no ve, abre, corrige ni borra lo de otro, ni lo vincula a un movimiento ajeno.
- Mes cerrado: no se borra ni se cambia el vínculo.
- Borrar la cuenta borra sus archivos.
- La llave del almacenamiento no aparece en ninguna respuesta.

## 12. Plan (7 horas, como dice el formulario)

| Paso | Horas |
|------|-------|
| Migración, almacenamiento y reglas, con sus tests | 2,5 |
| Pantalla, subida y vista previa | 2 |
| Botón en los movimientos y foto de la IA | 1,5 |
| ZIP del mes y copia de los archivos | 1 |

**Lo que tiene que hacer Ariel:** crear en Supabase el espacio privado `documentos` y cargar las dos
variables en Render.

## 13. Para confirmar con el contador

1. ¿Le sirve el ZIP mensual con ese orden y ese índice?
2. ¿Qué papeles hay que guardar igual en original? ARCA pide conservar la documentación un mínimo de 10
   años. **La foto en AgroTech es una copia de trabajo y no reemplaza al papel.**
3. ¿Qué extractos y contratos necesita ver?

## 14. Fuentes

- Supabase: [espacios privados](https://supabase.com/docs/guides/storage/buckets/fundamentals), [límites de archivo](https://supabase.com/docs/guides/storage/uploads/file-limits), [precio](https://supabase.com/docs/guides/storage/management/pricing), [copias de seguridad](https://supabase.com/docs/guides/platform/backups) y [llaves](https://supabase.com/docs/guides/api/api-keys).
- Cloudflare: [precio de R2](https://developers.cloudflare.com/r2/pricing/).
- ARCA: [obligaciones del contribuyente](https://www.afip.gob.ar/genericos/derechosObligaciones/tus-obligaciones.asp).
