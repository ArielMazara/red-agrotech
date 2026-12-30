const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const swaggerUi = require('swagger-ui-express');
require('express-async-errors');
const { requireAuth } = require('./middleware/auth');
const openapi = require('./docs/openapi');

const app = express();

// Detrás del proxy de Render: sin esto, el rate limit vería la misma IP para todos.
app.set('trust proxy', 1);

// La API solo devuelve JSON, pero el frontend (otro dominio) la consume por fetch.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// CORS_ORIGIN admite varios orígenes separados por coma; '*' (o vacío) lo deja abierto.
const origenesPermitidos = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);
app.use(cors({ origin: origenesPermitidos.includes('*') ? '*' : origenesPermitidos }));
// 15mb: una foto de factura en base64 (JSON) puede pesar varios MB; el
// límite por defecto de Express (100kb) la rechazaba siempre.
app.use(express.json({ limit: '15mb' }));

// La API sirve datos dinámicos por productor: ningún proxy/CDN intermedio
// debe cachear estas respuestas (vimos GET quedarse con datos viejos pese a
// que el navegador pedía la red directamente).
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  next();
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Documentación de la API (Swagger UI) y la especificación OpenAPI en JSON.
app.get('/api/docs/openapi.json', (req, res) => res.json(openapi));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'AgroTech API' }));

app.use('/api/auth', require('./routes/auth.routes'));

app.use('/api/cuenta', requireAuth, require('./routes/cuenta.routes'));
app.use('/api/fincas', requireAuth, require('./routes/fincas.routes'));
app.use('/api/lotes', requireAuth, require('./routes/lotes.routes'));
app.use('/api/gastos', requireAuth, require('./routes/gastos.routes'));
app.use('/api/ingresos', requireAuth, require('./routes/ingresos.routes'));
app.use('/api/cartera', requireAuth, require('./routes/cartera.routes'));
app.use('/api/inversiones', requireAuth, require('./routes/inversiones.routes'));
app.use('/api/resumen', requireAuth, require('./routes/resumen.routes'));
app.use('/api/config', requireAuth, require('./routes/config.routes'));
app.use('/api/red', requireAuth, require('./routes/red.routes'));
app.use('/api/historial', requireAuth, require('./routes/historial.routes'));
app.use('/api/envios', requireAuth, require('./routes/envios.routes'));
app.use('/api/remitos', requireAuth, require('./routes/remitos.routes'));
app.use('/api/compradores', requireAuth, require('./routes/compradores.routes'));
app.use('/api/vitrina', requireAuth, require('./routes/vitrina.routes'));
app.use('/api/insumos', requireAuth, require('./routes/insumos.routes'));
app.use('/api/cuaderno', requireAuth, require('./routes/cuaderno.routes'));
app.use('/api/certificaciones', requireAuth, require('./routes/certificaciones.routes'));
app.use('/api/cosecha', requireAuth, require('./routes/cosecha.routes'));
app.use('/api/stock', requireAuth, require('./routes/stock.routes'));
app.use('/api/clima', requireAuth, require('./routes/clima.routes'));
app.use('/api/bienes', requireAuth, require('./routes/bienes.routes'));
app.use('/api/bins', requireAuth, require('./routes/bins.routes'));
app.use('/api/comprobantes', requireAuth, require('./routes/comprobantes.routes'));
app.use('/api/iva', requireAuth, require('./routes/iva.routes'));
app.use('/api/contabilidad', requireAuth, require('./routes/contabilidad.routes'));
app.use('/api/facturacion', requireAuth, require('./routes/facturacion.routes'));
app.use('/api/facturas', requireAuth, require('./routes/facturas.routes'));
app.use('/api/documentos', requireAuth, require('./routes/documentos.routes'));
app.use('/api/riego', requireAuth, require('./routes/riego.routes'));
app.use('/api/combustible', requireAuth, require('./routes/combustible.routes'));
app.use('/api/gps', requireAuth, require('./routes/gps.routes'));
// Sin login: los puntos que manda el servidor de rastreo, con su clave.
app.use('/api/gps-posiciones', require('./routes/gpsPosiciones.routes'));
// Sin login: la vitrina pública que ven los compradores y el QR de las etiquetas.
app.use('/api/vitrina-publica', require('./routes/vitrinaPublica.routes'));

// Express reconoce el manejador de errores por sus 4 parámetros: `_next` tiene que estar aunque no se use.
app.use((err, req, res, _next) => {
  // AG001: la base rechazó un cambio en un mes contable cerrado (migración 016).
  const status = err.code === 'AG001' ? 409 : err.status || err.statusCode;
  // Un 4xx es un dato mal cargado, no una falla del servidor: no ensucia el log.
  if (!status || status >= 500) console.error(err);
  if (status) {
    return res.status(status).json({ error: err.message });
  }
  res.status(500).json({ error: 'Error interno del servidor' });
});

module.exports = app;
