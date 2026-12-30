// Control de combustible: cargas de cada vehículo, consumo, costo y reparto de la compra según el uso.
const router = require('express').Router();
const combustible = require('../services/combustible');
const { conBloqueo, exigirContableAbierto, fallar } = require('../services/iva');
const { hoy } = require('../services/fechas');
const { registrarEvento } = require('../services/historial');
const { leerFecha, leerId, leerNumero, leerPago, leerPeriodo, leerTexto, vacio } = require('../services/leer');
const { redondear, repartir } = require('../services/repartoGastos');
const { avisarStockBajoSinFallar } = require('../services/stock');
const { esIdValido, validarIdParam } = require('../services/validar');

router.param('id', validarIdParam);

router.get('/', async (req, res) => {
  const periodo = req.query.desde || req.query.hasta ? leerPeriodo(req.query) : combustible.mesActual();
  res.json(await combustible.resumen(req.productorId, periodo));
});

const leerIds = (valor, campo) => {
  if (vacio(valor)) return [];
  if (!Array.isArray(valor) || !valor.every(esIdValido)) fallar(`${campo} debe ser una lista de números`);
  return [...new Set(valor.map(Number))];
};

function leerCarga(b) {
  const fecha = leerFecha(b.fecha, 'fecha');
  if (fecha > hoy()) fallar('La fecha no puede ser futura');
  const insumoId = vacio(b.insumoId) ? null : leerId(b.insumoId, 'El tanque no es válido');
  const gastoIds = leerIds(b.gastoIds, 'gastoIds');
  const carga = {
    bienId: leerId(b.bienId, 'Elegí el vehículo'),
    fecha,
    litros: leerNumero(b.litros, 'litros', { max: 1e5, opcional: false }),
    insumoId,
    lectura: leerNumero(b.lectura, 'lectura', { max: 1e9, cero: true }),
    origenLectura: b.origenLectura === 'gps' ? 'gps' : 'tablero',
    lleno: b.lleno !== false,
    reinicia: b.reinicia === true,
    loteIds: leerIds(b.loteIds, 'loteIds'),
    notas: leerTexto(b.notas, 300, 'notas'),
    gastoIds
  };
  if (carga.reinicia && carga.lectura === null) fallar('Falta la lectura del horómetro nuevo');
  if (insumoId && gastoIds.length) fallar('Una carga del tanque no lleva gasto: el gasto es la compra');
  carga.importe =
    insumoId || gastoIds.length ? null : redondear(leerNumero(b.importe, 'importe', { max: 1e11, opcional: false }));
  return carga;
}

async function exigirVehiculo(c, productorId, cliente, actual) {
  const { rows } = await cliente.query(
    'SELECT id, nombre, estado, finca_id FROM bienes WHERE id = $1 AND productor_id = $2',
    [c.bienId, productorId]
  );
  if (!rows[0]) fallar('Vehículo no encontrado', 404);
  if (rows[0].estado === 'baja' && (!actual || actual.bien_id !== c.bienId)) fallar('Ese vehículo está de baja', 409);
  return rows[0];
}

async function exigirTanque(c, productorId, cliente) {
  if (!c.insumoId) return;
  const { rows } = await cliente.query(
    "SELECT 1 FROM insumos WHERE id = $1 AND productor_id = $2 AND categoria = 'combustible' AND unidad = 'l'",
    [c.insumoId, productorId]
  );
  if (!rows.length) fallar('Tanque no encontrado', 404);
}

// La lectura va entre la anterior y la siguiente, salvo que se haya cambiado el horómetro.
async function exigirLectura(c, id, productorId, cliente) {
  if (c.lectura === null) return;
  const otras = (await combustible.cargasDe(productorId, { bienId: c.bienId }, cliente)).filter(
    x => x.id !== id && x.lectura !== null
  );
  const anterior = otras.filter(x => x.fecha < c.fecha).at(-1);
  const siguiente = otras.find(x => x.fecha > c.fecha);
  const n = x => x.toLocaleString('es-AR');
  if (anterior && !c.reinicia && c.lectura < anterior.lectura) {
    fallar(`La lectura no puede ser menor que la anterior (${n(anterior.lectura)})`);
  }
  if (siguiente && !siguiente.reinicia && c.lectura > siguiente.lectura) {
    fallar(`La lectura no puede ser mayor que la siguiente (${n(siguiente.lectura)})`);
  }
}

// Sin cuarteles elegidos van todos los de la finca del vehículo o, si no tiene, los del productor.
async function lotesDe(c, vehiculo, productorId, cliente, anteriores = []) {
  const { rows } = await cliente.query(
    'SELECT id, finca_id, area::float, activo FROM lotes WHERE productor_id = $1 ORDER BY id',
    [productorId]
  );
  const activos = rows.filter(l => l.activo);
  const deFinca = activos.filter(l => l.finca_id === vehiculo.finca_id);
  const conocidos = anteriores.map(l => l.loteId);
  const elegidos = c.loteIds.length
    ? rows.filter(l => c.loteIds.includes(l.id) && (l.activo || conocidos.includes(l.id)))
    : deFinca.length
      ? deFinca
      : activos;
  if (elegidos.length < c.loteIds.length) fallar('Cuartel no encontrado', 404);
  if (!elegidos.length) fallar('Primero cargá tus cuarteles');
  // Al corregir una carga vieja, la superficie sigue siendo la de ese momento.
  return elegidos.map(l => {
    const antes = anteriores.find(a => a.loteId === l.id);
    return { loteId: l.id, superficie: antes ? antes.superficie : l.area };
  });
}

const partesDelImporte = (importe, lotes) =>
  repartir(
    importe,
    combustible.partesPorHectarea(lotes).map(p => ({ id: p.loteId, area: p.parte }))
  ).filter(p => p.monto > 0);

async function guardarLotesYTanque(cliente, productorId, id, c, vehiculo, lotes) {
  await cliente.query('DELETE FROM carga_combustible_lotes WHERE carga_id = $1', [id]);
  for (const l of lotes) {
    await cliente.query('INSERT INTO carga_combustible_lotes (carga_id, lote_id, superficie) VALUES ($1, $2, $3)', [
      id,
      l.loteId,
      l.superficie
    ]);
  }
  if (!c.insumoId) return;
  const datos = [c.insumoId, c.fecha, -c.litros, `Carga de ${vehiculo.nombre}`, id];
  const { rowCount } = await cliente.query(
    'UPDATE movimientos_stock SET insumo_id = $1, fecha = $2, cantidad = $3, nota = $4 WHERE carga_id = $5',
    datos
  );
  if (rowCount) return;
  await cliente.query(
    `INSERT INTO movimientos_stock (insumo_id, fecha, cantidad, nota, carga_id, tipo, productor_id)
     VALUES ($1, $2, $3, $4, $5, 'uso', $6)`,
    [...datos, productorId]
  );
}

const concepto = vehiculo => `Combustible, ${vehiculo.nombre}`.slice(0, 120);

async function respuesta(id, productorId) {
  await avisarStockBajoSinFallar(productorId);
  await combustible.avisarConsumosSinFallar(productorId);
  const [{ bien_id: bienId }] = await combustible.cargasDe(productorId, { id });
  return combustible.conMedicion(await combustible.cargasDe(productorId, { bienId })).find(c => c.id === id);
}

// Del tanque (insumoId) solo descuenta stock. De una estación crea un gasto por cuartel o, con gastoIds, se
// une a gastos ya cargados.
router.post('/cargas', async (req, res) => {
  const { productorId } = req;
  const c = leerCarga(req.body);
  const creaGastos = c.importe !== null;
  if (!c.insumoId && !creaGastos && !c.gastoIds.length) fallar('Falta importe');
  const pago = creaGastos ? leerPago({ ...req.body, fechaPago: req.body.fechaPago || c.fecha }) : null;
  const id = await conBloqueo(productorId, async cliente => {
    const vehiculo = await exigirVehiculo(c, productorId, cliente);
    await exigirTanque(c, productorId, cliente);
    await exigirLectura(c, 0, productorId, cliente);
    const lotes = await lotesDe(c, vehiculo, productorId, cliente);
    if (c.gastoIds.length) {
      const { rows } = await cliente.query(
        `SELECT monto::float FROM gastos WHERE id = ANY($1::int[]) AND productor_id = $2 AND factura_luz_id IS NULL
           AND carga_combustible_id IS NULL AND movimiento_stock_id IS NULL`,
        [c.gastoIds, productorId]
      );
      if (rows.length !== c.gastoIds.length) fallar('Un gasto no existe o ya está unido a otra cosa', 409);
      c.importe = redondear(rows.reduce((s, g) => s + g.monto, 0));
    }
    const { rows } = await cliente.query(
      `INSERT INTO cargas_combustible (productor_id, bien_id, fecha, litros, insumo_id, importe, lectura, lleno,
                                       reinicia, notas, creo_gastos, origen_lectura)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [
        productorId,
        c.bienId,
        c.fecha,
        c.litros,
        c.insumoId,
        c.importe,
        c.lectura,
        c.lleno,
        c.reinicia,
        c.notas,
        creaGastos,
        c.origenLectura
      ]
    );
    const nueva = rows[0].id;
    await guardarLotesYTanque(cliente, productorId, nueva, c, vehiculo, lotes);
    if (c.gastoIds.length) {
      await cliente.query('UPDATE gastos SET carga_combustible_id = $1 WHERE id = ANY($2::int[])', [nueva, c.gastoIds]);
    }
    for (const p of creaGastos ? partesDelImporte(c.importe, lotes) : []) {
      const { rows: gasto } = await cliente.query(
        `INSERT INTO gastos (productor_id, lote_id, concepto, monto, estado, fecha, carga_combustible_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, lote_id, concepto, monto, estado, fecha`,
        [productorId, p.loteId, concepto(vehiculo), p.monto, pago.estado, pago.fecha, nueva]
      );
      await registrarEvento(productorId, 'gasto_registrado', gasto[0], cliente);
    }
    return nueva;
  });
  res.status(201).json(await respuesta(id, productorId));
});

async function cargaPropia(id, productorId, cliente) {
  const [carga] = await combustible.cargasDe(productorId, { id }, cliente);
  if (!carga) fallar('Carga no encontrada', 404);
  const { rows: gastos } = await cliente.query(
    'SELECT id, comprobante_id FROM gastos WHERE carga_combustible_id = $1 ORDER BY id',
    [id]
  );
  return { ...carga, gastos };
}
const exigirSinComprobante = carga => {
  if (carga.gastos.some(g => g.comprobante_id)) {
    fallar('Sus gastos están unidos a un comprobante: anulalo primero en IVA', 409);
  }
};

// Corrige una carga: se manda completa. El importe de un gasto que ya estaba cargado no se cambia desde acá.
router.put('/cargas/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { productorId } = req;
  await conBloqueo(productorId, async cliente => {
    const actual = await cargaPropia(id, productorId, cliente);
    const c = leerCarga({ ...req.body, gastoIds: [], importe: req.body.importe ?? actual.costo });
    if (!c.insumoId !== !actual.insumo_id) {
      fallar('Para pasarla del tanque a una estación, o al revés, borrala y cargala de nuevo');
    }
    const cambiaImporte = !c.insumoId && c.importe !== actual.costo;
    if (cambiaImporte && !actual.creo_gastos) {
      fallar('Ese gasto ya estaba cargado: borrá esta carga, corregí el gasto y volvé a unirlo', 409);
    }
    const vehiculo = await exigirVehiculo(c, productorId, cliente, actual);
    await exigirTanque(c, productorId, cliente);
    await exigirLectura(c, id, productorId, cliente);
    const lotes = await lotesDe(c, vehiculo, productorId, cliente, actual.lotes);
    await cliente.query(
      `UPDATE cargas_combustible SET bien_id = $1, fecha = $2, litros = $3, insumo_id = $4, importe = $5, lectura = $6,
              lleno = $7, reinicia = $8, notas = $9, origen_lectura = $11 WHERE id = $10`,
      [c.bienId, c.fecha, c.litros, c.insumoId, c.importe, c.lectura, c.lleno, c.reinicia, c.notas, id, c.origenLectura]
    );
    await guardarLotesYTanque(cliente, productorId, id, c, vehiculo, lotes);
    if (!actual.creo_gastos || !actual.gastos.length) return;

    const antes = actual.lotes.map(l => l.loteId).join();
    if (cambiaImporte || antes !== lotes.map(l => l.loteId).join()) {
      exigirSinComprobante(actual);
      await combustible.acomodarGastos(
        cliente,
        actual.gastos.map(g => g.id),
        partesDelImporte(c.importe, lotes)
      );
    }
    if (c.bienId !== actual.bien_id) {
      await cliente.query('UPDATE gastos SET concepto = $1 WHERE carga_combustible_id = $2', [concepto(vehiculo), id]);
    }
    // Lo que se pagó al cargar sigue a la fecha de la carga; un vencimiento o un pago posterior, no.
    if (c.fecha !== actual.fecha) {
      await cliente.query(
        `UPDATE gastos SET fecha = $1
         WHERE carga_combustible_id = $2 AND estado = 'pagado' AND pagado_en IS NULL AND fecha = $3`,
        [c.fecha, id, actual.fecha]
      );
    }
  });
  res.json(await respuesta(id, productorId));
});

// El gasoil del tanque vuelve al stock.
router.delete('/cargas/:id', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    const actual = await cargaPropia(id, req.productorId, cliente);
    if (actual.creo_gastos) {
      exigirSinComprobante(actual);
      await cliente.query('DELETE FROM gastos WHERE carga_combustible_id = $1', [id]);
    }
    await cliente.query('DELETE FROM cargas_combustible WHERE id = $1', [id]);
  });
  await avisarStockBajoSinFallar(req.productorId);
  res.json({ id });
});

// Pasa los gastos de la compra a los cuarteles donde se usó. El total no cambia.
router.post('/compras/:id/reparto', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    const compra = await combustible.repartoDeCompra(req.productorId, id, cliente);
    if (!compra.total) fallar('Esa compra no tiene un gasto: unilo primero desde Stock', 409);
    if (!compra.segunUso.length) fallar('Todavía no hay cargas desde esa compra', 409);
    const { rows: gastos } = await cliente.query(
      `SELECT g.id, to_char(COALESCE(c.fecha, fecha_del_gasto(g.estado, g.fecha, g.pagado_en, g.creado_en)), 'YYYY-MM') AS mes
       FROM gastos g LEFT JOIN comprobantes c ON c.id = g.comprobante_id WHERE g.movimiento_stock_id = $1`,
      [id]
    );
    for (const mes of new Set(gastos.map(g => g.mes))) await exigirContableAbierto(req.productorId, mes, cliente);
    await combustible.acomodarGastos(
      cliente,
      gastos.map(g => g.id),
      compra.segunUso
    );
  });
  res.json(await combustible.repartoDeCompra(req.productorId, id));
});

module.exports = router;
