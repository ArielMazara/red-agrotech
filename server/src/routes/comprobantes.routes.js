// Comprobantes de compra y de venta del libro IVA. Se anulan, no se borran.
const router = require('express').Router();
const db = require('../db');
const { iaLimiter } = require('../middleware/rateLimit');
const { errorFecha, errorOpcion, esIdValido, validarIdParam } = require('../services/validar');
const { PERIODO, aPesos, conBloqueo, exigirAbierto, fallar } = require('../services/iva');
const { importe, leerComprobante, leerFactura, Anthropic } = require('../services/comprobantes');
const { guardarFactura } = require('../services/riego');
const { leerFacturaDeLuz } = require('../services/riegoDatos');
const { registrarEvento } = require('../services/historial');

router.param('id', validarIdParam);

const LISTA = `
  SELECT c.id, c.operacion, c.tipo, c.punto_venta, c.numero, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.periodo,
         c.cuit, c.razon_social, c.detalle, c.no_gravado::float, c.percepcion_iva::float, c.otros_tributos::float,
         c.total::float, c.anulado_en,
         (SELECT f.id FROM facturas f WHERE f.comprobante_id = c.id) AS factura_id,
         COALESCE((SELECT json_agg(json_build_object('alicuota', a.alicuota, 'neto', a.neto, 'iva', a.iva,
                                                     'ivaComputable', a.iva_computable) ORDER BY a.alicuota)
                   FROM comprobante_alicuotas a WHERE a.comprobante_id = c.id), '[]') AS alicuotas,
         (SELECT COUNT(*)::int FROM gastos g WHERE g.comprobante_id = c.id)
           + (SELECT COUNT(*)::int FROM ingresos i WHERE i.comprobante_id = c.id) AS movimientos
  FROM comprobantes c`;

// Lo que ya autorizó ARCA no se toca acá: se corrige con una nota de crédito.
const exigirSinCae = c => {
  if (c.factura_id) fallar('Tiene CAE de ARCA: corregila con una nota de crédito en Facturas', 409);
};

const buscar = async (id, productorId, cliente = db) =>
  (await cliente.query(`${LISTA} WHERE c.id = $1 AND c.productor_id = $2`, [id, productorId])).rows[0];

router.get('/', async (req, res) => {
  const { periodo, operacion } = req.query;
  if (!PERIODO.test(periodo || '')) return res.status(400).json({ error: 'periodo debe tener formato AAAA-MM' });
  const error = operacion ? errorOpcion(operacion, ['compra', 'venta'], 'operacion') : null;
  if (error) return res.status(400).json({ error });
  const { rows } = await db.query(
    `${LISTA} WHERE c.productor_id = $1 AND c.periodo = $2 AND ($3::text IS NULL OR c.operacion = $3)
     ORDER BY c.fecha, c.id`,
    [req.productorId, periodo, operacion || null]
  );
  res.json(rows);
});

// El reparto crea un gasto por cuartel y tiene que sumar el total del comprobante.
function leerReparto(body, c) {
  if (body.reparto === undefined) return null;
  if (!Array.isArray(body.reparto) || !body.reparto.length) fallar('reparto debe tener al menos un cuartel');
  if (c.operacion !== 'compra' || c.tipo.startsWith('NC')) fallar('Solo una compra se reparte en gastos por cuartel');
  const partes = body.reparto.map(p => {
    if (!p || !esIdValido(p.loteId)) fallar('Elegí el cuartel de cada parte del reparto');
    const monto = importe(p.monto, 'monto');
    if (monto <= 0) fallar('Cada parte del reparto debe ser mayor a 0');
    return { loteId: Number(p.loteId), monto };
  });
  const suma = partes.reduce((s, p) => s + p.monto, 0);
  if (suma !== c.total) {
    fallar(`El reparto suma ${aPesos(suma).toFixed(2)} y el comprobante ${aPesos(c.total).toFixed(2)}`);
  }
  const estado = body.estadoPago || 'pagado';
  const error = errorOpcion(estado, ['pagado', 'programado'], 'estadoPago') || errorFecha(body.fechaPago, 'fechaPago');
  if (error) fallar(error);
  if (estado === 'programado' && !body.fechaPago) fallar('fechaPago es obligatoria para un pago programado');
  return { partes, estado, fecha: body.fechaPago || c.fecha };
}

function leerIds(body, campo) {
  if (body[campo] === undefined) return [];
  if (!Array.isArray(body[campo]) || !body[campo].every(esIdValido)) fallar(`${campo} debe ser una lista de números`);
  return [...new Set(body[campo].map(Number))];
}

// Une movimientos que ya estaban cargados, para no duplicar la caja.
async function unir(cliente, tabla, ids, comprobanteId, productorId) {
  if (!ids.length) return;
  const { rowCount } = await cliente.query(
    `UPDATE ${tabla} SET comprobante_id = $1 WHERE id = ANY($2::int[]) AND productor_id = $3 AND comprobante_id IS NULL`,
    [comprobanteId, ids, productorId]
  );
  if (rowCount !== ids.length) fallar('Un movimiento no existe o ya tiene comprobante', 409);
}

const guardarAlicuotas = async (cliente, id, alicuotas) => {
  for (const a of alicuotas) {
    await cliente.query(
      `INSERT INTO comprobante_alicuotas (comprobante_id, alicuota, neto, iva, iva_computable)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, a.alicuota, aPesos(a.neto), aPesos(a.iva), aPesos(a.computable)]
    );
  }
};

const valores = c => [
  c.operacion,
  c.tipo,
  c.puntoVenta,
  c.numero,
  c.fecha,
  c.periodo,
  c.cuit,
  c.razonSocial,
  c.detalle,
  aPesos(c.noGravado),
  aPesos(c.percepcionIva),
  aPesos(c.otrosTributos),
  aPesos(c.total)
];

function traducirRepetido(err) {
  if (err.code === '23505' && err.constraint === 'idx_comprobantes_unico') {
    return Object.assign(new Error('Ese comprobante ya está cargado'), { status: 409 });
  }
  return err;
}

const evento = (cliente, productorId, tipo, c) =>
  registrarEvento(
    productorId,
    tipo,
    { id: c.id, concepto: `${c.razon_social}: ${c.detalle}`, monto: c.total },
    cliente
  );

router.post('/', async (req, res) => {
  const c = leerComprobante(req.body);
  const reparto = leerReparto(req.body, c);
  // Si es la luz de un pozo, el mismo reparto queda como costo real en Riego.
  const luz = req.body.riego === undefined ? null : leerFacturaDeLuz(req.body.riego);
  if (luz && !reparto) fallar('Para unir la luz a Riego, repartila entre los cuarteles');
  const gastoIds = leerIds(req.body, 'gastoIds');
  const ingresoIds = leerIds(req.body, 'ingresoIds');
  if (reparto && gastoIds.length) fallar('Elegí entre unir gastos ya cargados o crear gastos nuevos');
  if (c.operacion === 'venta' ? gastoIds.length : ingresoIds.length) {
    fallar('Una compra se une a gastos y una venta a ingresos');
  }

  const guardado = await conBloqueo(req.productorId, async cliente => {
    await exigirAbierto(req.productorId, c.periodo, cliente);
    if (reparto) {
      const ids = [...new Set(reparto.partes.map(p => p.loteId))];
      const { rows } = await cliente.query('SELECT id FROM lotes WHERE id = ANY($1::int[]) AND productor_id = $2', [
        ids,
        req.productorId
      ]);
      if (rows.length !== ids.length) fallar('Lote no encontrado', 404);
    }
    const { rows } = await cliente.query(
      `INSERT INTO comprobantes (operacion, tipo, punto_venta, numero, fecha, periodo, cuit, razon_social, detalle,
                                 no_gravado, percepcion_iva, otros_tributos, total, productor_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [...valores(c), req.productorId]
    );
    const { id } = rows[0];
    await guardarAlicuotas(cliente, id, c.alicuotas);
    await unir(cliente, 'gastos', gastoIds, id, req.productorId);
    await unir(cliente, 'ingresos', ingresoIds, id, req.productorId);
    const luzId = luz
      ? await guardarFactura(cliente, req.productorId, {
          ...luz,
          total: aPesos(c.total),
          comprobanteId: id,
          creoGastos: false,
          partes: reparto.partes.map(p => ({ loteId: p.loteId, monto: aPesos(p.monto) }))
        })
      : null;
    for (const p of reparto ? reparto.partes : []) {
      await cliente.query(
        `INSERT INTO gastos (productor_id, lote_id, concepto, monto, estado, fecha, comprobante_id, creado_por_comprobante,
                             factura_luz_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8)`,
        [req.productorId, p.loteId, c.detalle, aPesos(p.monto), reparto.estado, reparto.fecha, id, luzId]
      );
    }
    const nuevo = await buscar(id, req.productorId, cliente);
    await evento(cliente, req.productorId, 'comprobante_registrado', nuevo);
    return nuevo;
  }).catch(err => {
    throw traducirRepetido(err);
  });
  res.status(201).json(guardado);
});

// Lee la factura y devuelve los datos para completar el formulario: no guarda nada.
router.post('/leer', iaLimiter, async (req, res) => {
  const { archivoBase64, mediaType } = req.body;
  if (!archivoBase64 || typeof archivoBase64 !== 'string') fallar('archivoBase64 es obligatorio');
  try {
    res.json(await leerFactura(archivoBase64, mediaType));
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ error: 'Demasiadas solicitudes a la IA, probá de nuevo en un momento' });
    }
    if (err instanceof Anthropic.APIError) {
      return res.status(502).json({ error: 'No se pudo procesar la factura con la IA' });
    }
    throw err;
  }
});

// Corrige un comprobante: se manda completo, igual que en el alta. Los movimientos unidos no cambian.
router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const c = leerComprobante(req.body);
  const corregido = await conBloqueo(req.productorId, async cliente => {
    const actual = await buscar(id, req.productorId, cliente);
    if (!actual) fallar('Comprobante no encontrado', 404);
    if (actual.anulado_en) fallar('El comprobante está anulado', 409);
    exigirSinCae(actual);
    if (actual.operacion !== c.operacion) fallar('No se puede pasar de compra a venta: anulalo y cargalo de nuevo');
    await exigirAbierto(req.productorId, actual.periodo, cliente);
    await exigirAbierto(req.productorId, c.periodo, cliente);
    const { rows } = await cliente.query(
      'SELECT 1 FROM gastos WHERE comprobante_id = $1 AND creado_por_comprobante LIMIT 1',
      [id]
    );
    if (rows.length && (c.total !== Math.round(actual.total * 100) || c.tipo.startsWith('NC'))) {
      fallar('Este comprobante creó gastos por cuartel: para cambiar el total, anulalo y cargalo de nuevo', 409);
    }
    await cliente.query(
      `UPDATE comprobantes SET operacion = $1, tipo = $2, punto_venta = $3, numero = $4, fecha = $5, periodo = $6,
              cuit = $7, razon_social = $8, detalle = $9, no_gravado = $10, percepcion_iva = $11,
              otros_tributos = $12, total = $13
       WHERE id = $14 AND productor_id = $15`,
      [...valores(c), id, req.productorId]
    );
    await cliente.query('DELETE FROM comprobante_alicuotas WHERE comprobante_id = $1', [id]);
    await guardarAlicuotas(cliente, id, c.alicuotas);
    const nuevo = await buscar(id, req.productorId, cliente);
    await evento(cliente, req.productorId, 'comprobante_corregido', nuevo);
    return nuevo;
  }).catch(err => {
    throw traducirRepetido(err);
  });
  res.json(corregido);
});

// Anular: los gastos que creó el comprobante se quitan; los que ya existían quedan, sin comprobante.
router.post('/:id/anular', async (req, res) => {
  const id = Number(req.params.id);
  const anulado = await conBloqueo(req.productorId, async cliente => {
    const actual = await buscar(id, req.productorId, cliente);
    if (!actual) fallar('Comprobante no encontrado', 404);
    if (actual.anulado_en) fallar('El comprobante ya está anulado', 409);
    exigirSinCae(actual);
    await exigirAbierto(req.productorId, actual.periodo, cliente);
    await cliente.query('UPDATE comprobantes SET anulado_en = now() WHERE id = $1', [id]);
    // Sin el comprobante, el costo real de Riego vuelve a ser el estimado.
    await cliente.query(
      `DELETE FROM facturas_luz WHERE NOT creo_gastos
         AND id IN (SELECT factura_luz_id FROM gastos WHERE comprobante_id = $1)`,
      [id]
    );
    await cliente.query('DELETE FROM gastos WHERE comprobante_id = $1 AND creado_por_comprobante', [id]);
    await cliente.query('UPDATE gastos SET comprobante_id = NULL WHERE comprobante_id = $1', [id]);
    await cliente.query('UPDATE ingresos SET comprobante_id = NULL WHERE comprobante_id = $1', [id]);
    await evento(cliente, req.productorId, 'comprobante_anulado', actual);
    return buscar(id, req.productorId, cliente);
  });
  res.json(anulado);
});

module.exports = router;
