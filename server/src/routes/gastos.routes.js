const router = require('express').Router();
const db = require('../db');
const { notificarN8N } = require('../services/n8n');
const { loteEsDelProductor } = require('../services/lotes');
const { errorMonto, errorFecha, errorOpcion, errorTexto, validarFiltrosId } = require('../services/validar');

const { hoy } = require('../services/fechas');

const ESTADOS = ['pagado', 'programado'];
const MEDIOS = ['banco', 'efectivo'];
// El reparto quedaría distinto en Riego o en Combustible que en Gastos.
const errorRepartido = g =>
  g.factura_luz_id
    ? 'Es parte de una factura de luz repartida: para cambiarlo, borrá primero esa factura en Riego'
    : g.carga_combustible_id
      ? 'Es de una carga de combustible: corregila o borrala en Combustible'
      : null;
const errorMedio = medio => (medio ? errorOpcion(medio, MEDIOS, 'medioPago') : null);

router.use(validarFiltrosId('fincaId', 'loteId'));
const { iaLimiter } = require('../middleware/rateLimit');
const { extraerItemsFactura, Anthropic } = require('../services/facturas');
const { registrarEvento } = require('../services/historial');

router.get('/', async (req, res) => {
  const { loteId, estado, fincaId } = req.query;
  const condiciones = ['g.productor_id = $1'];
  const params = [req.productorId];
  let join = '';

  if (loteId) {
    params.push(loteId);
    condiciones.push(`g.lote_id = $${params.length}`);
  }
  if (estado) {
    params.push(estado);
    condiciones.push(`g.estado = $${params.length}`);
  }
  if (fincaId) {
    join = 'JOIN lotes l ON l.id = g.lote_id';
    params.push(fincaId);
    condiciones.push(`l.finca_id = $${params.length}`);
  }

  const { rows } = await db.query(
    `SELECT g.id, g.lote_id, g.concepto, g.monto, g.estado, g.fecha, g.medio_pago, g.pagado_en, g.creado_en, g.movimiento_stock_id, g.comprobante_id, g.factura_luz_id, g.carga_combustible_id FROM gastos g ${join}
     WHERE ${condiciones.join(' AND ')} ORDER BY g.creado_en DESC`,
    params
  );
  res.json(rows);
});

router.get('/programados', async (req, res) => {
  const { rows } = await db.query(
    `SELECT id, lote_id, concepto, monto, fecha FROM gastos
     WHERE productor_id = $1 AND estado = 'programado' ORDER BY fecha ASC`,
    [req.productorId]
  );
  res.json(rows);
});

router.post('/', async (req, res) => {
  const { loteId, concepto, monto, estado, fecha, medioPago } = req.body;
  if (!loteId || !concepto || !monto || !estado) {
    return res.status(400).json({ error: 'loteId, concepto, monto y estado son obligatorios' });
  }
  const errorEntrada =
    errorMonto(monto) ||
    errorTexto(concepto, 120, 'concepto') ||
    errorOpcion(estado, ESTADOS, 'estado') ||
    errorMedio(medioPago) ||
    errorFecha(fecha);
  if (errorEntrada) return res.status(400).json({ error: errorEntrada });
  if (estado === 'programado' && !fecha) {
    return res.status(400).json({ error: 'fecha es obligatoria para gastos programados' });
  }

  if (!(await loteEsDelProductor(loteId, req.productorId))) {
    return res.status(404).json({ error: 'Lote no encontrado' });
  }

  const { rows } = await db.query(
    `INSERT INTO gastos (productor_id, lote_id, concepto, monto, estado, fecha, medio_pago)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, lote_id, concepto, monto, estado, fecha, medio_pago`,
    [req.productorId, loteId, concepto, monto, estado, fecha || null, medioPago || null]
  );

  const gasto = rows[0];
  await registrarEvento(req.productorId, 'gasto_registrado', gasto);
  notificarN8N(req.productorId, 'gasto_registrado', gasto).catch(() => {});

  res.status(201).json(gasto);
});

// Editar: se pueden cambiar cuartel, concepto, monto, estado, fecha y cómo se pagó. Al pasar de programado a
// pagado se anota el día del pago, porque `fecha` es el vencimiento.
router.patch('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Gasto no encontrado' });

  const { rows: actual } = await db.query(
    'SELECT lote_id, concepto, monto, estado, fecha, medio_pago, pagado_en, factura_luz_id, carga_combustible_id FROM gastos WHERE id = $1 AND productor_id = $2',
    [id, req.productorId]
  );
  if (actual.length === 0) return res.status(404).json({ error: 'Gasto no encontrado' });
  const g = actual[0];

  const loteId = req.body.loteId !== undefined ? Number(req.body.loteId) : g.lote_id;
  const concepto = req.body.concepto !== undefined ? String(req.body.concepto).trim() : g.concepto;
  const monto = req.body.monto !== undefined ? Number(req.body.monto) : Number(g.monto);
  const estado = req.body.estado !== undefined ? req.body.estado : g.estado;
  const fecha = req.body.fecha !== undefined ? req.body.fecha || null : g.fecha;
  const medioPago = req.body.medioPago !== undefined ? req.body.medioPago || null : g.medio_pago;
  let pagadoEn = null;
  // Un gasto que nunca estuvo a pagar no lleva pagado_en: su fecha ya es la del pago.
  if (estado === 'pagado' && (g.estado === 'programado' || g.pagado_en)) {
    pagadoEn = req.body.pagadoEn || g.pagado_en || hoy();
  }

  if (errorRepartido(g) && (loteId !== g.lote_id || monto !== Number(g.monto))) {
    return res.status(409).json({ error: errorRepartido(g) });
  }
  if (!concepto) return res.status(400).json({ error: 'El concepto no puede quedar vacío' });
  if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: 'El monto debe ser mayor a 0' });
  if (!['pagado', 'programado'].includes(estado)) return res.status(400).json({ error: 'estado inválido' });
  const errorEntrada =
    errorTexto(concepto, 120, 'concepto') ||
    errorFecha(req.body.fecha) ||
    errorFecha(req.body.pagadoEn, 'pagadoEn') ||
    errorMedio(medioPago);
  if (errorEntrada) return res.status(400).json({ error: errorEntrada });
  if (estado === 'programado' && !fecha)
    return res.status(400).json({ error: 'fecha es obligatoria para gastos programados' });
  if (loteId !== g.lote_id && !(await loteEsDelProductor(loteId, req.productorId))) {
    return res.status(404).json({ error: 'Lote no encontrado' });
  }

  const { rows } = await db.query(
    `UPDATE gastos SET lote_id = $1, concepto = $2, monto = $3, estado = $4, fecha = $5,
            medio_pago = $6, pagado_en = $7
     WHERE id = $8 AND productor_id = $9
     RETURNING id, lote_id, concepto, monto, estado, fecha, medio_pago, pagado_en`,
    [loteId, concepto, monto, estado, fecha, medioPago, pagadoEn, id, req.productorId]
  );
  await registrarEvento(req.productorId, 'gasto_editado', rows[0]);
  res.json(rows[0]);
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Gasto no encontrado' });

  const { rows: actual } = await db.query(
    'SELECT factura_luz_id, carga_combustible_id FROM gastos WHERE id = $1 AND productor_id = $2',
    [id, req.productorId]
  );
  if (actual[0] && errorRepartido(actual[0])) return res.status(409).json({ error: errorRepartido(actual[0]) });
  const { rows } = await db.query(
    'DELETE FROM gastos WHERE id = $1 AND productor_id = $2 RETURNING id, lote_id, concepto, monto',
    [id, req.productorId]
  );
  if (rows.length === 0) return res.status(404).json({ error: 'Gasto no encontrado' });
  await registrarEvento(req.productorId, 'gasto_eliminado', rows[0]);
  res.json({ id });
});

router.post('/extraer-factura', iaLimiter, async (req, res) => {
  const { imagenBase64, mediaType } = req.body;
  if (!imagenBase64) return res.status(400).json({ error: 'imagenBase64 es obligatorio' });

  try {
    const items = await extraerItemsFactura(imagenBase64, mediaType);
    if (items.length === 0) {
      return res.status(422).json({ error: 'No se detectaron ítems en la factura' });
    }
    res.json({ items });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ error: 'Demasiadas solicitudes a la IA, probá de nuevo en un momento' });
    }
    if (err instanceof Anthropic.APIError) {
      return res.status(502).json({ error: 'No se pudo procesar la factura con la IA' });
    }
    throw err;
  }
});

module.exports = router;
