# Changelog

Todos los cambios importantes de AgroTech quedan anotados acá.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa
[versionado semántico](https://semver.org/lang/es/): `MAYOR.MENOR.PARCHE`.

- **MAYOR**: cambios que rompen algo (por ejemplo, la base o la API cambian de forma incompatible).
- **MENOR**: funciones nuevas que no rompen lo anterior.
- **PARCHE**: arreglos.

## [Sin publicar] — camino a v3.0.0

Lo que se construye para la práctica profesional (febrero 2027): envíos de materia prima con DTV-e
y remito R, simulador "¿vendo la fruta o la elaboro?" y vitrina pública con QR por lote.

### Agregado

- Módulo GPS (`gps.html`, `/api/gps`): última posición y recorrido de cada vehículo con el celular del chofer o un
  rastreador, límites de la finca y los cuarteles, aviso si sale fuera de horario, seguimiento de envíos y planilla de
  uso. En Combustible propone los kilómetros y los cuarteles, y marca una carga sin movimiento. Traccar y un puente que
  no pierde puntos se suman a `nube/`. Requiere `server/migrations/021-gps.sql`, `GPS_CLAVE` y `GPS_SERVIDOR`, y volver a
  importar el flujo de N8N.
- Módulo Combustible (`combustible.html`, `/api/combustible`): cargas desde el tanque de la finca o en estación,
  consumo por hora o cada 100 km de cada vehículo, costo por cuartel, medición del tanque y reparto del gasto de la
  compra según el uso. Avisa por N8N si un consumo se sale de lo normal: hay que volver a importar el flujo.
  Requiere `server/migrations/020-combustible.sql`.
- Módulo Riego por pozo (`riego.html`, `/api/riego`): riegos con horas, kWh, m³ y costo estimado por horario de la
  luz; costo por cuartel y por hectárea; factura de luz repartida según lo que regó cada cuartel, también desde
  IVA; precio de la luz con vigencia, mediciones del pozo y service de la bomba por horas, con aviso de N8N. Cada
  riego queda en el Cuaderno de campo. Requiere `server/migrations/019-riego.sql`.
- Carpeta `nube/`: N8N con Cloudflare Tunnel para un servidor, respaldo diario de base, documentos y N8N con
  restauración de prueba semanal, y manual de recuperación. Todavía no está contratado.
- Clave compartida entre la API y N8N (`N8N_CLAVE_WEBHOOK`): los webhooks aceptan solo los pedidos de la API.
- Módulo Documentos (`documentos.html`, `/api/documentos`): fotos y PDF de facturas, remitos, DTV-e,
  certificados, contratos y extractos, unidos a su compra, gasto, ingreso, envío o certificación. Búsqueda,
  vista previa, compras del mes sin archivo y ZIP mensual para el contador. La foto que lee la IA en IVA
  queda adjunta. Requiere `server/migrations/018-documentos.sql`, el espacio privado `documentos` en
  Supabase Storage y las variables `SUPABASE_URL` y `SUPABASE_SECRET_KEY`.
- Módulo Contabilidad (`contabilidad.html`, `/api/contabilidad`): plan de cuentas, libro diario que se
  arma solo con gastos, ingresos, facturas, cheques e inversiones, asientos manuales, mayor, sumas y
  saldos, cierre mensual y PDF para el contador. Un mes cerrado no admite cambios desde ninguna
  pantalla. Los gastos guardan cómo y cuándo se pagaron, y los ingresos su fecha (el formulario la
  pedía, pero no se guardaba). Requiere `server/migrations/016-contabilidad.sql`.
- Módulo IVA (`iva.html`, `/api/iva`, `/api/comprobantes`): comprobantes de compra y venta con varias
  alícuotas, lectura de la factura con IA (foto o PDF) que se revisa antes de guardar, reparto en
  gastos por cuartel o unión con gastos ya cargados, retenciones, posición mensual estimada con sus
  dos saldos a favor, cierre de período y planilla para el contador. Un comprobante no se borra: se
  anula. Requiere `server/migrations/015-iva.sql`.
- Envíos de materia prima (`envios.html`, `/api/envios`): cargar el envío (cuartel, kg, bins,
  fábrica o bodega, transportista, chofer y patentes), ficha para emitir el DTV-e en ARCA, registro
  del número y vencimiento del DTV-e y llegada con los kg del ticket de balanza. Un envío nunca se
  borra: se anula. Validación de CUIT y de patentes viejas y Mercosur. Requiere la migración
  `server/migrations/002-envios.sql`.
- Remito R por autoimpresor (`/api/remitos`): se activa al cargar el CAI de autoimpresor; se emite
  desde un envío con DTV-e, con numeración correlativa, controles de CAI y rango, y PDF con original
  y duplicado. Nunca se borra: se anula. Requiere `server/migrations/003-remitos.sql`.
- Ventas del producto elaborado (`ventas.html`): simulador "¿vendo la fruta o la elaboro?" con la
  plantilla de durazno en mitades x 820 g, agenda de compradores y vitrina pública con QR por lote
  (`vitrina.html`), cuyas consultas entran en la agenda. Requiere
  `server/migrations/004-comercial.sql`.
- Workflow de N8N: mensaje de WhatsApp y email para las consultas de la vitrina.
- Precios de insumos para el simulador: lectura de cotizaciones de proveedores (foto o PDF) con IA,
  revisión antes de guardar, lista propia con proveedor y fecha, y aviso de precios de más de 30
  días. Requiere `server/migrations/005-precios-insumos.sql`.
- Cuaderno de campo (`campo.html`): aplicaciones con carencia y reingreso, fertilización, riego,
  labores, cosecha y análisis de laboratorio (suelo, agua, foliar y residuos, con pH, conductividad,
  materia orgánica, resultado y enlace al informe; requiere `server/migrations/007-analisis.sql`)
  por cuartel, aviso de carencia en envíos y PDF para el auditor.
- Certificaciones (BPA, GlobalG.A.P., orgánica y otras) con checklist editable desde plantillas
  orientativas, evidencia del cuaderno, % de cumplimiento, avisos por N8N a 60 y 30 días y
  certificaciones vigentes en la vitrina. Requiere `server/migrations/006-campo.sql`.
- Cosecha a destajo (pestaña Cosecha de Campo): cosecheros de la temporada, tarja del día por
  cuartel por tacho, bin, kilo o jornal, liquidación por período con pago que se carga como gasto
  por cuartel, planilla PDF para firmar y kilos cosechados por cuartel y por hectárea. Es control
  interno: no reemplaza RENATRE ni el recibo de sueldo. Requiere `server/migrations/008-cosecha.sql`.
- Stock de insumos (pestaña Stock de Campo): compras (que pueden guardar el precio en la lista del
  simulador), usos, ajustes por inventario y stock mínimo con aviso por N8N (evento `stock_bajo`).
  Las aplicaciones y fertilizaciones del cuaderno descuentan solas. Requiere
  `server/migrations/009-stock.sql`.
- Clima por finca (Inicio): ubicación por nombre del lugar o GPS, pronóstico de 7 días de
  Open-Meteo y aviso de helada (umbral propio) o granizo por N8N (evento `alerta_clima`). Requiere
  `server/migrations/010-clima.sql`.
- Workflow de N8N: mensajes de WhatsApp y email para `stock_bajo` y `alerta_clima` (hay que
  reimportarlo).
- Compras del stock unidas a Gastos: la compra arma su gasto (repartido entre los cuarteles por
  hectárea o en uno) o se une a uno ya cargado, así el gasoil o un repuesto no se cargan dos veces.
  Las compras viejas se pueden unir a su gasto desde los movimientos. Al escanear una factura en
  Gastos, cada renglón se puede sumar al stock (la IA trae la cantidad y la unidad si figuran).
  Repuestos con "para qué máquina" y lo comprado por máquina. Requiere
  `server/migrations/011-stock-gastos.sql`.
- Maquinaria y bienes de uso (pestaña Máquinas de Campo): tractores, implementos, vehículos,
  herramientas con cantidad (escaleras, bins) e instalaciones; service por fecha con historial y
  costo que puede ir a Gastos, vencimiento del seguro y de la patente/VTV, avisos por N8N (evento
  `aviso_maquinaria`) y lo gastado en repuestos por máquina. Sin amortización. Los repuestos del
  stock y el equipo del cuaderno se eligen de la lista. Requiere `server/migrations/012-maquinaria.sql`.
- Bins en comodato (sección de Envíos): los bins de cada fábrica (descripción, marca y color), las
  entregas de vacíos, los que vuelven llenos con cada envío (sin cargarlos de nuevo; el envío reconoce
  la fábrica por CUIT o nombre), los retiros de vacíos, rotos y conteos, con el saldo en la finca y
  aviso si un envío lleva más de los que hay. El remito describe los bins. Requiere
  `server/migrations/013-bins.sql`.

### Cambiado

- Repositorio ordenado: el frontend pasó a `web/`, con el JavaScript y los estilos fuera de los HTML, y
  los workflows de N8N a `n8n/`. Las funciones repetidas quedaron en un solo lugar y los textos se
  protegen también dentro de los atributos. Las direcciones de las pantallas no cambian. Ver el
  [ADR 0011](docs/adr/0011-estructura-del-repositorio.md).
- Estilo nuevo en toda la app: menú lateral agrupado en la computadora, barra de cinco accesos en el
  celular con el resto en Más, letra más grande, un solo color de marca y sin degradés. La base común
  está en `tema.css`.
- Inicio muestra una tabla con ingresos, gastos y margen por cuartel en lugar del gráfico de flujo de
  caja, que solo tenía datos en el primer mes.
- Menú: Campo reemplaza a N8N, que pasó a Más. Versión de la app en Más: 2.1.0.
- Se quitaron las plantillas de issue y de PR.
- Seguridad: Row Level Security en todas las tablas y sin permisos para los roles anon y
  authenticated de Supabase, que por su API REST podían leer y modificar los datos (aviso
  `rls_disabled_in_public`). El backend no cambia. Requiere `server/migrations/014-rls.sql`.
- Clima: si Open-Meteo no responde (en Render limitaba las IPs compartidas y la tarjeta mostraba
  "el servicio no respondió"), el pronóstico se pide a MET Norway; la tarjeta dice de qué servicio
  salió y el motivo del error queda en el log del servidor.
- Service Worker: el CSS y el JS propios se piden primero a la red (antes salían primero de la
  caché). Un `api.js` guardado durante un deploy quedaba viejo y la pantalla nueva fallaba con
  "... is not a function". Sin conexión se sigue usando la copia guardada.

## [2.1.0] — entrega de Metodología de Sistemas II (2026-11-02)

### Agregado

- Base profesional del proyecto (fase 0 del plan v3):
  - ESLint + Prettier para backend y frontend, con `npm run lint` en la raíz del proyecto.
  - Documentación de la API con Swagger en `/api/docs` (OpenAPI 3, los 45 endpoints) y un test que
    falla si una ruta nueva queda sin documentar.
  - `docker-compose.yml`: Postgres, API, frontend y N8N con un solo comando.
  - El CI corre lint y tests en cada PR.
  - `CHANGELOG.md`, `CONTRIBUTING.md` y README v2.1 con el equipo y capturas.
  - Registro de decisiones de arquitectura (ADR): PostgreSQL, Vite y no React, y remito preimpreso
    y autoimpresor.
- Verificación del email al registrarse.
- Cambiar la contraseña desde la app.
- Descargar todos mis datos y eliminar la cuenta.
- Backups de la base: scripts de backup y verificación, y backup semanal automático con systemd.
- Editar y borrar gastos e ingresos; archivar y restaurar cuarteles.
- Detección de plagas en fotos de plantas con IA, desde la Red de Productores.
- Marcar cheques de la cartera como cobrados.
- Aviso de "Sin conexión" cuando no se pueden cargar los datos.
- Alerta por email cuando falla un workflow de N8N.
- Diseño para computadora: menú lateral, Inicio y Balance en grilla, login en dos paneles e íconos
  de línea en toda la interfaz (sin emojis).
- 84 tests de la API (jest + supertest) contra un Postgres real, corriendo en GitHub Actions.

### Cambiado

- Seguridad de la API: rate limit en login, registro, recuperación y endpoints de IA; helmet; CORS
  configurable por variable de entorno.
- Se quitó Dependabot: las dependencias se revisan a mano con `npm audit` antes de cada entrega.

### Arreglado

- La Red de Productores mostraba siempre "12 productores conectados", un número escrito fijo en la
  pantalla. Ahora muestra los productores reales de la red y de tu zona (`GET /api/red/resumen`).
- Validación de tipos, montos, fechas, textos largos e ids en todas las rutas: un dato inválido
  ahora responde 400 en vez de 500.
- El escaneo de facturas fallaba siempre por el límite de tamaño del JSON.
- WhatsApp ya no falla en silencio cuando N8N no puede enviar el mensaje.
- Se actualizaron dependencias para cerrar 3 vulnerabilidades de producción.

## [2.0.0] — 2026-09-17

Primera versión en la nube: los datos pasan de `localStorage` a una base propia.

### Agregado

- Backend Express + PostgreSQL con login por productor (JWT). Deploy en Render y Supabase.
- Varias fincas por productor y cuarteles con detalle agronómico (riego, malla antigranizo, terreno).
- Avisos por WhatsApp (WasenderAPI) y email vía N8N para todos los eventos financieros.
- Red de Productores: alertas y trueques con aviso a la zona; contactar una oferta por WhatsApp.
- Recuperación de contraseña por email.
- Escaneo de facturas con IA (Claude) que genera un gasto por cada ítem.
- Compra y venta de Obligaciones Negociables.
- Listados de gastos e ingresos en CSV y PDF.
- N8N habilitado por defecto para los productores nuevos.

### Arreglado

- La API fuerza `Cache-Control: no-store` y el service worker ya no cachea sus respuestas.
- Fechas y montos sin formato en los emails de N8N.
- Los emails de cada evento llegan al productor dueño, no al administrador.
- Importar backup siempre fallaba.

## [1.0.0]

MVP original: aplicación web (PWA) con los datos guardados en el navegador (`localStorage`).

Las versiones 2.1.0 y anteriores se hicieron en el
[repositorio del equipo](https://github.com/HotCode2025/Codigo-Critico-Cuarto-Semestre).
