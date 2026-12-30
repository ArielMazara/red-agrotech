// Riego por pozo: riegos con su costo, facturas de luz repartidas por cuartel y estado del pozo.
const router = require('express').Router();
const db = require('../db');
const { conBloqueo, fallar } = require('../services/iva');
const { registrarEvento } = require('../services/historial');
const { redondear } = require('../services/repartoGastos');
const { hoy, fechaCorta } = require('../services/fechas');
const { errorFecha, errorOpcion, esIdValido, validarIdParam } = require('../services/validar');
const riego = require('../services/riego');
const {
  leerFacturaDeLuz,
  leerFecha,
  leerNumero,
  leerPeriodo,
  leerPeriodoFacturado,
  leerPozo,
  leerRiego
} = require('../services/riegoDatos');

router.param('id', validarIdParam);

router.get('/', async (req, res) => {
  const periodo = req.query.desde || req.query.hasta ? leerPeriodo(req.query) : riego.temporada();
  res.json(await riego.resumen(req.productorId, periodo));
});

// ---------- Pozos ----------
async function exigirFincaYBomba(p, productorId, cliente) {
  const finca = await cliente.query('SELECT 1 FROM fincas WHERE id = $1 AND productor_id = $2', [
    p.fincaId,
    productorId
  ]);
  if (!finca.rows.length) fallar('Finca no encontrada', 404);
  if (!p.bienId) return;
  const bomba = await cliente.query('SELECT 1 FROM bienes WHERE id = $1 AND productor_id = $2', [
    p.bienId,
    productorId
  ]);
  if (!bomba.rows.length) fallar('Bomba no encontrada', 404);
}

const pozoCompleto = async (id, productorId) => (await riego.pozosDe(productorId)).find(p => p.id === id);

// Sin bomba elegida, se crea en Máquinas: ahí van su service, sus repuestos y sus avisos.
router.post('/pozos', async (req, res) => {
  const p = leerPozo(req.body);
  const id = await conBloqueo(req.productorId, async cliente => {
    await exigirFincaYBomba(p, req.productorId, cliente);
    if (!p.bienId) {
      const { rows } = await cliente.query(
        "INSERT INTO bienes (productor_id, finca_id, nombre, tipo) VALUES ($1, $2, $3, 'instalacion') RETURNING id",
        [req.productorId, p.fincaId, `Bomba de ${p.nombre}`]
      );
      p.bienId = rows[0].id;
    }
    const { rows } = await cliente.query(
      `INSERT INTO pozos (productor_id, finca_id, bien_id, nombre, kw, caudal, perforacion)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [req.productorId, p.fincaId, p.bienId, p.nombre, p.kw, p.caudal, p.perforacion]
    );
    return rows[0].id;
  });
  res.status(201).json(await pozoCompleto(id, req.productorId));
});

// Los kW y el caudal nuevos valen también para los riegos que todavía no tienen factura.
router.put('/pozos/:id', async (req, res) => {
  const id = Number(req.params.id);
  const p = leerPozo(req.body);
  await conBloqueo(req.productorId, async cliente => {
    await riego.pozoPropio(id, req.productorId, cliente);
    await exigirFincaYBomba(p, req.productorId, cliente);
    await cliente.query(
      `UPDATE pozos SET finca_id = $1, bien_id = $2, nombre = $3, kw = $4, caudal = $5, perforacion = $6 WHERE id = $7`,
      [p.fincaId, p.bienId, p.nombre, p.kw, p.caudal, p.perforacion, id]
    );
    await cliente.query(
      `UPDATE riegos r SET kw = $1, caudal = $2 WHERE pozo_id = $3 AND NOT EXISTS (
         SELECT 1 FROM facturas_luz f WHERE f.pozo_id = r.pozo_id AND fecha_local(r.inicio) BETWEEN f.desde AND f.hasta)`,
      [p.kw, p.caudal, id]
    );
  });
  res.json(await pozoCompleto(id, req.productorId));
});

router.delete('/pozos/:id', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    await riego.pozoPropio(id, req.productorId, cliente);
    const { rows } = await cliente.query(
      'SELECT 1 FROM riegos WHERE pozo_id = $1 UNION ALL SELECT 1 FROM facturas_luz WHERE pozo_id = $1 LIMIT 1',
      [id]
    );
    if (rows.length) fallar('El pozo tiene riegos o facturas: borralos primero', 409);
    await cliente.query('DELETE FROM pozos WHERE id = $1', [id]);
  });
  res.json({ id });
});

// Si ya había una tarifa desde esa fecha, la corrige.
router.post('/pozos/:id/tarifas', async (req, res) => {
  const pozo = await riego.pozoPropio(Number(req.params.id), req.productorId);
  const b = req.body;
  const desde = leerFecha(b.desde, 'desde');
  const alta = leerNumero(b.precioAlta, 'precioAlta', { opcional: false });
  const baja = leerNumero(b.precioBaja, 'precioBaja', { opcional: false });
  const [de, a] = [Number(b.altaDesde), Number(b.altaHasta)];
  if (!Number.isInteger(de) || !Number.isInteger(a) || de < 0 || a > 24 || de >= a) {
    fallar('El horario caro debe ir de una hora a otra posterior, entre 0 y 24');
  }
  await db.query(
    `INSERT INTO tarifas_riego (pozo_id, desde, precio_alta, precio_baja, alta_desde, alta_hasta)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (pozo_id, desde) DO UPDATE SET precio_alta = EXCLUDED.precio_alta,
       precio_baja = EXCLUDED.precio_baja, alta_desde = EXCLUDED.alta_desde, alta_hasta = EXCLUDED.alta_hasta`,
    [pozo.id, desde, alta, baja, de, a]
  );
  res.status(201).json(await pozoCompleto(pozo.id, req.productorId));
});

router.post('/pozos/:id/mediciones', async (req, res) => {
  const pozo = await riego.pozoPropio(Number(req.params.id), req.productorId);
  const b = req.body;
  const fecha = leerFecha(b.fecha, 'fecha');
  if (fecha > hoy()) fallar('La fecha no puede ser futura');
  const valores = [
    leerNumero(b.nivelParada, 'nivelParada', { max: 2000, cero: true }),
    leerNumero(b.nivelAndando, 'nivelAndando', { max: 2000, cero: true }),
    leerNumero(b.caudal, 'caudal', { max: 10000 }),
    leerNumero(b.amperes, 'amperes', { max: 10000 })
  ];
  if (valores.every(v => v === null)) fallar('Cargá al menos una medición');
  await db.query(
    `INSERT INTO mediciones_pozo (pozo_id, fecha, nivel_parada, nivel_andando, caudal, amperes)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [pozo.id, fecha, ...valores]
  );
  res.status(201).json(await pozoCompleto(pozo.id, req.productorId));
});

const borrarDelPozo = tabla => async (req, res) => {
  if (!esIdValido(req.params.fila)) fallar('No encontrado', 404);
  const pozo = await riego.pozoPropio(Number(req.params.id), req.productorId);
  const { rowCount } = await db.query(`DELETE FROM ${tabla} WHERE id = $1 AND pozo_id = $2`, [
    Number(req.params.fila),
    pozo.id
  ]);
  if (!rowCount) fallar('No encontrado', 404);
  res.json(await pozoCompleto(pozo.id, req.productorId));
};
router.delete('/pozos/:id/tarifas/:fila', borrarDelPozo('tarifas_riego'));
router.delete('/pozos/:id/mediciones/:fila', borrarDelPozo('mediciones_pozo'));

// ---------- Riegos ----------
async function exigirSinFactura(pozoId, inicio, cliente) {
  const { rows } = await cliente.query(
    'SELECT 1 FROM facturas_luz WHERE pozo_id = $1 AND $2::date BETWEEN desde AND hasta',
    [pozoId, riego.fechaLocal(inicio)]
  );
  if (rows.length) fallar('La luz de esa fecha ya está facturada: borrá primero esa factura en Riego', 409);
}

async function exigirSinSuperponer(r, id, cliente) {
  const { rows } = await cliente.query(
    `SELECT fin FROM riegos WHERE pozo_id = $1 AND id <> $2 AND inicio < COALESCE($4, 'infinity'::timestamptz)
       AND COALESCE(fin, 'infinity'::timestamptz) > $3 ORDER BY fin DESC NULLS FIRST LIMIT 1`,
    [r.pozoId, id, r.inicio, r.fin]
  );
  if (!rows.length) return;
  fallar(rows[0].fin ? 'Se superpone con otro riego de esa bomba' : 'Esa bomba ya tiene un riego en curso', 409);
}

// Los cuarteles del riego y, si terminó, su registro en el Cuaderno de campo.
async function guardarLotes(cliente, productorId, id, r, anteriores = []) {
  const { rows: lotes } = await cliente.query(
    'SELECT id, area FROM lotes WHERE id = ANY($1::int[]) AND productor_id = $2 AND (activo OR id = ANY($3::int[]))',
    [r.loteIds, productorId, anteriores.map(l => l.loteId)]
  );
  if (lotes.length !== r.loteIds.length) fallar('Cuartel no encontrado', 404);
  await cliente.query('DELETE FROM riego_lotes WHERE riego_id = $1', [id]);
  await cliente.query('DELETE FROM cuaderno_campo WHERE riego_id = $1', [id]);
  for (const l of lotes) {
    // Al corregir un riego viejo, la superficie sigue siendo la de ese momento.
    const antes = anteriores.find(a => a.loteId === l.id);
    await cliente.query('INSERT INTO riego_lotes (riego_id, lote_id, superficie) VALUES ($1, $2, $3)', [
      id,
      l.id,
      antes ? antes.superficie : l.area
    ]);
    if (!r.fin) continue;
    await cliente.query(
      `INSERT INTO cuaderno_campo (productor_id, lote_id, fecha, tipo, cantidad, unidad_cantidad, observaciones, riego_id)
       VALUES ($1, $2, $3, 'riego', $4, 'horas', $5, $6)`,
      [
        productorId,
        l.id,
        riego.fechaLocal(r.inicio),
        Math.max(0.01, redondear((r.fin - r.inicio) / 3600000)),
        r.notas,
        id
      ]
    );
  }
}

const riegoGuardado = async (id, productorId) => {
  const [r] = await riego.riegosDe(productorId, { id });
  if (!r) fallar('Riego no encontrado', 404);
  return r;
};

router.post('/riegos', async (req, res) => {
  const r = leerRiego(req.body);
  const id = await conBloqueo(req.productorId, async cliente => {
    const pozo = await riego.pozoPropio(r.pozoId, req.productorId, cliente);
    await exigirSinFactura(r.pozoId, r.inicio, cliente);
    await exigirSinSuperponer(r, 0, cliente);
    const { rows } = await cliente.query(
      `INSERT INTO riegos (productor_id, pozo_id, inicio, fin, lectura_inicial, lectura_final, kw, caudal, notas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [req.productorId, r.pozoId, r.inicio, r.fin, r.lecturaInicial, r.lecturaFinal, pozo.kw, pozo.caudal, r.notas]
    );
    await guardarLotes(cliente, req.productorId, rows[0].id, r);
    return rows[0].id;
  });
  res.status(201).json(await riegoGuardado(id, req.productorId));
});

// Termina o corrige un riego: se manda completo.
router.put('/riegos/:id', async (req, res) => {
  const id = Number(req.params.id);
  const r = leerRiego(req.body);
  await conBloqueo(req.productorId, async cliente => {
    const [actual] = await riego.riegosDe(req.productorId, { id }, cliente);
    if (!actual) fallar('Riego no encontrado', 404);
    if (actual.fin && !r.fin) fallar('Falta cuándo terminó');
    const pozo = await riego.pozoPropio(r.pozoId, req.productorId, cliente);
    await exigirSinFactura(actual.pozo_id, actual.inicio, cliente);
    await exigirSinFactura(r.pozoId, r.inicio, cliente);
    await exigirSinSuperponer(r, id, cliente);
    await cliente.query(
      `UPDATE riegos SET pozo_id = $1, inicio = $2, fin = $3, lectura_inicial = $4, lectura_final = $5, kw = $6,
              caudal = $7, notas = $8 WHERE id = $9`,
      [r.pozoId, r.inicio, r.fin, r.lecturaInicial, r.lecturaFinal, pozo.kw, pozo.caudal, r.notas, id]
    );
    await guardarLotes(cliente, req.productorId, id, r, actual.lotes);
  });
  res.json(await riegoGuardado(id, req.productorId));
});

router.delete('/riegos/:id', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    const [actual] = await riego.riegosDe(req.productorId, { id }, cliente);
    if (!actual) fallar('Riego no encontrado', 404);
    await exigirSinFactura(actual.pozo_id, actual.inicio, cliente);
    await cliente.query('DELETE FROM riegos WHERE id = $1', [id]);
  });
  res.json({ id });
});

// ---------- Factura de luz ----------
const leerTotal = valor => redondear(leerNumero(valor, 'total', { max: 1e11, opcional: false }));

// Cómo quedaría repartida: no guarda nada.
router.get('/reparto', async (req, res) => {
  const f = leerPeriodoFacturado(req.query);
  res.json(await riego.repartirFactura(req.productorId, { ...f, total: leerTotal(req.query.total) }));
});

function leerPago(b) {
  const estado = b.estadoPago || 'pagado';
  const error = errorOpcion(estado, ['pagado', 'programado'], 'estadoPago') || errorFecha(b.fechaPago, 'fechaPago');
  if (error) fallar(error);
  if (estado === 'programado' && !b.fechaPago) fallar('Falta la fecha de vencimiento');
  return { estado, fecha: b.fechaPago ? String(b.fechaPago).slice(0, 10) : hoy() };
}

// Con gastoIds se une a gastos que ya estaban cargados; sin ellos, crea un gasto por cuartel.
router.post('/facturas', async (req, res) => {
  const { productorId, body } = req;
  const f = leerFacturaDeLuz(body);
  const { gastoIds = [] } = body;
  if (!Array.isArray(gastoIds) || !gastoIds.every(esIdValido)) fallar('gastoIds debe ser una lista de números');
  const ids = [...new Set(gastoIds.map(Number))];
  const pago = ids.length ? null : leerPago(body);
  if (!ids.length) f.total = leerTotal(body.total);

  const id = await conBloqueo(productorId, async cliente => {
    if (ids.length) {
      const { rows } = await cliente.query(
        `SELECT monto::float, comprobante_id FROM gastos
         WHERE id = ANY($1::int[]) AND productor_id = $2 AND factura_luz_id IS NULL`,
        [ids, productorId]
      );
      if (rows.length !== ids.length) fallar('Un gasto no existe o ya es de otra factura de luz', 409);
      f.total = redondear(rows.reduce((s, g) => s + g.monto, 0));
      const comprobantes = [...new Set(rows.map(g => g.comprobante_id))];
      f.comprobanteId = comprobantes.length === 1 ? comprobantes[0] : null;
    }
    const { partes } = await riego.repartirFactura(productorId, f, cliente);
    const nueva = await riego.guardarFactura(cliente, productorId, { ...f, partes, creoGastos: !ids.length });
    if (ids.length) {
      await cliente.query('UPDATE gastos SET factura_luz_id = $1 WHERE id = ANY($2::int[])', [nueva, ids]);
      return nueva;
    }
    for (const p of partes) {
      const { rows } = await cliente.query(
        `INSERT INTO gastos (productor_id, lote_id, concepto, monto, estado, fecha, factura_luz_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, lote_id, concepto, monto, estado, fecha`,
        [
          productorId,
          p.loteId,
          `Luz del pozo, ${fechaCorta(f.desde)} al ${fechaCorta(f.hasta)}`,
          p.monto,
          pago.estado,
          pago.fecha,
          nueva
        ]
      );
      await registrarEvento(productorId, 'gasto_registrado', rows[0], cliente);
    }
    return nueva;
  });
  res.status(201).json((await riego.facturasDe(productorId, { id }))[0]);
});

router.delete('/facturas/:id', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    const { rows } = await cliente.query('SELECT creo_gastos FROM facturas_luz WHERE id = $1 AND productor_id = $2', [
      id,
      req.productorId
    ]);
    if (!rows[0]) fallar('Factura no encontrada', 404);
    if (rows[0].creo_gastos) {
      const enIva = await cliente.query(
        'SELECT 1 FROM gastos WHERE factura_luz_id = $1 AND comprobante_id IS NOT NULL LIMIT 1',
        [id]
      );
      if (enIva.rows.length) fallar('Sus gastos están unidos a un comprobante: anulalo primero en IVA', 409);
      await cliente.query('DELETE FROM gastos WHERE factura_luz_id = $1', [id]);
    }
    await cliente.query('DELETE FROM facturas_luz WHERE id = $1', [id]);
  });
  res.json({ id });
});

module.exports = router;
