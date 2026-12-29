// Plan de cuentas, libro diario, mayor, sumas y saldos y cierre de meses contables.
const router = require('express').Router();
const db = require('../db');
const { errorFecha, errorOpcion, esIdValido, validarIdParam } = require('../services/validar');
const { PERIODO, aPesos, conBloqueo, fallar } = require('../services/iva');
const { importe, textoObligatorio } = require('../services/comprobantes');
const { registrarEvento } = require('../services/historial');
const con = require('../services/contabilidad');

const MEDIOS = ['banco', 'efectivo'];
const CODIGO = /^[1-5]\.\d{2,3}$/;

router.param('id', validarIdParam);
router.param('periodo', (req, res, next, periodo) =>
  PERIODO.test(periodo) ? next() : res.status(400).json({ error: 'periodo debe tener formato AAAA-MM' })
);

const leerPeriodo = (valor, campo = 'periodo') => {
  if (!PERIODO.test(valor || '')) fallar(`${campo} debe tener formato AAAA-MM`);
  return valor;
};

// ---------- Configuración ----------
const configPublica = ctx =>
  ctx && { periodoInicial: ctx.periodoInicial, medioHabitual: ctx.medioHabitual, ultimoCerrado: ctx.ultimoCerrado };

router.get('/config', async (req, res) => res.json(configPublica(await con.leerContexto(req.productorId))));

// La primera vez crea el plan de cuentas y las reglas iniciales.
router.put('/config', async (req, res) => {
  const periodoInicial = leerPeriodo(req.body.periodoInicial, 'periodoInicial');
  const medio = req.body.medioHabitual || 'banco';
  const error = errorOpcion(medio, MEDIOS, 'medioHabitual');
  if (error) fallar(error);
  if (periodoInicial > con.mesActual()) fallar('El primer mes no puede ser posterior al actual');
  const ctx = await conBloqueo(req.productorId, async cliente => {
    const actual = await con.leerContexto(req.productorId, cliente);
    if (actual && actual.periodoInicial !== periodoInicial) {
      if (actual.ultimoCerrado) fallar('Con meses cerrados no se cambia el primer mes', 409);
      const { rows } = await cliente.query('SELECT 1 FROM asientos WHERE productor_id = $1 AND periodo < $2 LIMIT 1', [
        req.productorId,
        periodoInicial
      ]);
      if (rows.length) fallar('Hay asientos manuales anteriores a ese mes: borralos primero', 409);
    }
    await cliente.query(
      `INSERT INTO config_contable (productor_id, periodo_inicial, medio_habitual) VALUES ($1, $2, $3)
       ON CONFLICT (productor_id) DO UPDATE SET periodo_inicial = EXCLUDED.periodo_inicial,
         medio_habitual = EXCLUDED.medio_habitual`,
      [req.productorId, periodoInicial, medio]
    );
    if (!actual) await con.crearPlan(req.productorId, cliente);
    return con.leerContexto(req.productorId, cliente);
  });
  res.json(configPublica(ctx));
});

// ---------- Plan de cuentas ----------
const cuentaPublica = c => ({
  id: c.id,
  codigo: c.codigo,
  nombre: c.nombre,
  grupo: con.GRUPOS[c.codigo[0]],
  fija: !!c.funcion,
  aClasificar: c.funcion === 'a_clasificar',
  activa: c.activa
});

router.get('/cuentas', async (req, res) => {
  const ctx = await con.exigirContexto(req.productorId);
  res.json(ctx.cuentas.map(cuentaPublica));
});

const cuentaRepetida = err => {
  if (err.code === '23505') fallar('Ya hay una cuenta con ese código', 409);
  throw err;
};

function leerCodigo(codigo, grupo) {
  if (typeof codigo !== 'string' || !CODIGO.test(codigo)) fallar('El código tiene que ser como 5.09');
  if (codigo[0] !== String(grupo)) fallar(`El código tiene que empezar con ${grupo}`);
  return codigo;
}

router.post('/cuentas', async (req, res) => {
  const nombre = textoObligatorio(req.body.nombre, 60, 'nombre');
  const grupo = Number(req.body.grupo);
  if (!con.GRUPOS[grupo]) fallar('grupo debe ser un número del 1 al 5');
  const nueva = await conBloqueo(req.productorId, async cliente => {
    const { cuentas } = await con.exigirContexto(req.productorId, cliente);
    let codigo = req.body.codigo && leerCodigo(req.body.codigo, grupo);
    if (!codigo) {
      const usados = new Set(cuentas.map(c => c.codigo));
      let n = 1;
      while (usados.has(`${grupo}.${String(n).padStart(2, '0')}`)) n += 1;
      codigo = `${grupo}.${String(n).padStart(2, '0')}`;
    }
    const { rows } = await cliente.query(
      'INSERT INTO cuentas (productor_id, codigo, nombre) VALUES ($1, $2, $3) RETURNING *',
      [req.productorId, codigo, nombre]
    );
    return rows[0];
  }).catch(cuentaRepetida);
  res.status(201).json(cuentaPublica(nueva));
});

// Una cuenta no se borra: se desactiva y deja de ofrecerse, pero los asientos viejos la conservan.
router.patch('/cuentas/:id', async (req, res) => {
  const { body } = req;
  const { cuentas } = await con.exigirContexto(req.productorId);
  const actual = cuentas.find(c => c.id === Number(req.params.id));
  if (!actual) fallar('Cuenta no encontrada', 404);
  const nombre = body.nombre === undefined ? actual.nombre : textoObligatorio(body.nombre, 60, 'nombre');
  const codigo = body.codigo === undefined ? actual.codigo : leerCodigo(body.codigo, actual.codigo[0]);
  const activa = body.activa === undefined ? actual.activa : body.activa === true;
  if (actual.funcion && !activa)
    fallar('AgroTech usa esta cuenta para armar los asientos: no se puede desactivar', 409);
  const { rows } = await db
    .query('UPDATE cuentas SET nombre = $1, codigo = $2, activa = $3 WHERE id = $4 AND productor_id = $5 RETURNING *', [
      nombre,
      codigo,
      activa,
      actual.id,
      req.productorId
    ])
    .catch(cuentaRepetida);
  res.json(cuentaPublica(rows[0]));
});

const exigirCuenta = (ctx, id) => {
  const cuenta = ctx.cuentas.find(c => c.id === Number(id));
  if (!cuenta) fallar('Cuenta no encontrada', 404);
  if (!cuenta.activa) fallar(`La cuenta ${cuenta.nombre} está desactivada`, 409);
  return cuenta;
};

// ---------- Reglas por palabra ----------
router.get('/reglas', async (req, res) => {
  const { rows } = await db.query(
    `SELECT r.id, r.palabra, r.cuenta_id AS "cuentaId", c.nombre AS cuenta
     FROM reglas_cuenta r JOIN cuentas c ON c.id = r.cuenta_id WHERE r.productor_id = $1 ORDER BY c.codigo, r.palabra`,
    [req.productorId]
  );
  res.json(rows);
});

async function guardarRegla(productorId, texto, cuentaId, cliente) {
  // Se guarda igual que se busca: sin tildes ni signos.
  const palabra = con
    .sinTildes(textoObligatorio(texto, 40, 'palabra'))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (palabra.length < 3) fallar('La palabra debe tener al menos 3 letras');
  const { rows } = await cliente.query(
    `INSERT INTO reglas_cuenta (productor_id, palabra, cuenta_id) VALUES ($1, $2, $3)
     ON CONFLICT (productor_id, palabra) DO UPDATE SET cuenta_id = EXCLUDED.cuenta_id
     RETURNING id, palabra, cuenta_id AS "cuentaId"`,
    [productorId, palabra, cuentaId]
  );
  return rows[0];
}

router.post('/reglas', async (req, res) => {
  const ctx = await con.exigirContexto(req.productorId);
  const cuenta = exigirCuenta(ctx, req.body.cuentaId);
  res.status(201).json(await guardarRegla(req.productorId, req.body.palabra, cuenta.id, db));
});

router.delete('/reglas/:id', async (req, res) => {
  const { rows } = await db.query('DELETE FROM reglas_cuenta WHERE id = $1 AND productor_id = $2 RETURNING id', [
    Number(req.params.id),
    req.productorId
  ]);
  if (!rows[0]) fallar('Regla no encontrada', 404);
  res.json(rows[0]);
});

// ---------- Libro diario ----------
const enPesos = l => ({ ...l, debe: aPesos(l.debe), haber: aPesos(l.haber) });
const asientoPublico = a => ({
  id: a.id || null,
  numero: a.numero,
  fecha: a.fecha,
  detalle: a.detalle,
  origen: a.origen,
  origenId: a.origenId || null,
  lineas: a.lineas.map(enPesos)
});

router.get('/diario', async (req, res) => {
  const periodo = leerPeriodo(req.query.periodo);
  const ctx = await con.exigirContexto(req.productorId);
  const [asientos, rechazados, apertura, ivaPendiente] = await Promise.all([
    con.asientosEntre(req.productorId, ctx, periodo, periodo),
    db.query(
      `SELECT id, monto::float, to_char(COALESCE(fecha, fecha_local(creado_en)), 'YYYY-MM-DD') AS fecha FROM ingresos
       WHERE productor_id = $1 AND estado = 'rechazado'
         AND to_char(COALESCE(fecha, fecha_local(creado_en)), 'YYYY-MM') = $2 ORDER BY id`,
      [req.productorId, periodo]
    ),
    db.query("SELECT 1 FROM asientos WHERE productor_id = $1 AND periodo = $2 AND origen = 'manual' LIMIT 1", [
      req.productorId,
      ctx.periodoInicial
    ]),
    con.ivaSinCerrar(req.productorId, ctx, periodo)
  ]);
  res.json({
    periodo,
    periodoInicial: ctx.periodoInicial,
    cerrado: periodo >= ctx.periodoInicial && periodo < ctx.siguiente,
    ultimoCerrado: ctx.ultimoCerrado,
    siguiente: ctx.siguiente,
    asientos: asientos.map(asientoPublico),
    totales: enPesos(con.totales(asientos)),
    revisar: {
      sinClasificar: con.sinClasificar(asientos, ctx).map(a => a.numero),
      rechazados: rechazados.rows,
      faltanSaldosIniciales: !apertura.rows.length,
      ivaSinCerrar: ivaPendiente
    }
  });
});

// ---------- Asientos manuales ----------
async function leerAsiento(body, ctx, productorId, cliente) {
  const error = body.fecha ? errorFecha(body.fecha) : 'fecha es obligatoria';
  if (error) fallar(error);
  const fecha = body.fecha.slice(0, 10);
  con.exigirMesAbierto(ctx, fecha.slice(0, 7));
  const detalle = textoObligatorio(body.detalle, 200, 'detalle');
  if (!Array.isArray(body.lineas) || body.lineas.length < 2 || body.lineas.length > 100) {
    fallar('Un asiento lleva entre 2 y 100 renglones');
  }
  const lineas = body.lineas.map(l => {
    const debe = importe(l && l.debe, 'debe');
    const haber = importe(l && l.haber, 'haber');
    if (debe > 0 === haber > 0) fallar('Cada renglón lleva un importe en el debe o en el haber, no en los dos');
    if (l.loteId && !esIdValido(l.loteId)) fallar('loteId no es válido');
    return { cuentaId: exigirCuenta(ctx, l.cuentaId).id, loteId: l.loteId ? Number(l.loteId) : null, debe, haber };
  });
  const { debe, haber } = con.totales([{ lineas }]);
  if (debe !== haber) {
    fallar(`El asiento no balancea: el debe suma ${aPesos(debe).toFixed(2)} y el haber ${aPesos(haber).toFixed(2)}`);
  }
  const lotes = [...new Set(lineas.map(l => l.loteId).filter(Boolean))];
  if (lotes.length) {
    const { rowCount } = await cliente.query('SELECT 1 FROM lotes WHERE id = ANY($1::int[]) AND productor_id = $2', [
      lotes,
      productorId
    ]);
    if (rowCount !== lotes.length) fallar('Cuartel no encontrado', 404);
  }
  return { fecha, detalle, origen: 'manual', lineas };
}

const eventoAsiento = (cliente, productorId, tipo, id, a) =>
  registrarEvento(productorId, tipo, { id, concepto: a.detalle, monto: aPesos(con.totales([a]).debe) }, cliente);

router.post('/asientos', async (req, res) => {
  const asiento = await conBloqueo(req.productorId, async cliente => {
    const ctx = await con.exigirContexto(req.productorId, cliente);
    const a = await leerAsiento(req.body, ctx, req.productorId, cliente);
    const id = await con.guardarAsiento(req.productorId, a, cliente);
    await eventoAsiento(cliente, req.productorId, 'asiento_registrado', id, a);
    return { ...a, id };
  });
  res.status(201).json(asientoPublico(asiento));
});

async function manualAbierto(id, ctx, productorId, cliente) {
  const { rows } = await cliente.query(
    'SELECT periodo, origen, detalle FROM asientos WHERE id = $1 AND productor_id = $2',
    [id, productorId]
  );
  if (!rows[0] || rows[0].origen !== 'manual') fallar('Asiento no encontrado', 404);
  con.exigirMesAbierto(ctx, rows[0].periodo);
  return rows[0];
}

router.put('/asientos/:id', async (req, res) => {
  const id = Number(req.params.id);
  const asiento = await conBloqueo(req.productorId, async cliente => {
    const ctx = await con.exigirContexto(req.productorId, cliente);
    await manualAbierto(id, ctx, req.productorId, cliente);
    const a = await leerAsiento(req.body, ctx, req.productorId, cliente);
    await cliente.query('UPDATE asientos SET fecha = $1, periodo = $2, detalle = $3 WHERE id = $4', [
      a.fecha,
      a.fecha.slice(0, 7),
      a.detalle,
      id
    ]);
    await cliente.query('DELETE FROM lineas_asiento WHERE asiento_id = $1', [id]);
    await con.guardarLineas(id, a.lineas, cliente);
    await eventoAsiento(cliente, req.productorId, 'asiento_corregido', id, a);
    return { ...a, id };
  });
  res.json(asientoPublico(asiento));
});

router.delete('/asientos/:id', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    const ctx = await con.exigirContexto(req.productorId, cliente);
    const { detalle } = await manualAbierto(id, ctx, req.productorId, cliente);
    await cliente.query('DELETE FROM asientos WHERE id = $1', [id]);
    await registrarEvento(req.productorId, 'asiento_eliminado', { id, concepto: detalle }, cliente);
  });
  res.json({ id });
});

// ---------- Clasificar un movimiento ----------
const TABLAS = { gasto: 'gastos', ingreso: 'ingresos', comprobante: 'comprobantes' };

// Elige la cuenta de un gasto, un ingreso o una factura y, si se pide, la recuerda para esa palabra.
router.post('/clasificar', async (req, res) => {
  const { origen, id, cuentaId, medioPago, palabra } = req.body;
  const error =
    errorOpcion(origen, Object.keys(TABLAS), 'origen') ||
    (medioPago ? errorOpcion(medioPago, MEDIOS, 'medioPago') : null);
  if (error) fallar(error);
  if (!esIdValido(id)) fallar('id no es válido');
  await conBloqueo(req.productorId, async cliente => {
    const ctx = await con.exigirContexto(req.productorId, cliente);
    const cuenta = exigirCuenta(ctx, cuentaId);
    if (origen === 'comprobante') {
      const { rows } = await cliente.query('SELECT periodo FROM comprobantes WHERE id = $1 AND productor_id = $2', [
        id,
        req.productorId
      ]);
      if (rows[0]) con.exigirMesAbierto(ctx, rows[0].periodo);
      // La cuenta elegida para la factura vale para todos sus gastos.
      await cliente.query('UPDATE gastos SET cuenta_id = NULL WHERE comprobante_id = $1 AND productor_id = $2', [
        id,
        req.productorId
      ]);
    }
    const { rowCount } = await cliente.query(
      `UPDATE ${TABLAS[origen]} SET cuenta_id = $1 ${origen === 'gasto' ? ', medio_pago = COALESCE($4, medio_pago)' : ''}
       WHERE id = $2 AND productor_id = $3`,
      origen === 'gasto' ? [cuenta.id, id, req.productorId, medioPago || null] : [cuenta.id, id, req.productorId]
    );
    if (!rowCount) fallar('Movimiento no encontrado', 404);
    if (palabra) await guardarRegla(req.productorId, palabra, cuenta.id, cliente);
  });
  res.json({ origen, id: Number(id), cuentaId: Number(cuentaId) });
});

// ---------- Mayor y sumas y saldos ----------
router.get('/mayor', async (req, res) => {
  const { cuenta: cuentaId } = req.query;
  const desde = leerPeriodo(req.query.desde, 'desde');
  const hasta = leerPeriodo(req.query.hasta, 'hasta');
  if (desde > hasta) fallar('desde no puede ser posterior a hasta');
  const ctx = await con.exigirContexto(req.productorId);
  const cuenta = ctx.cuentas.find(c => c.id === Number(cuentaId));
  if (!cuenta) fallar('Cuenta no encontrada', 404);
  // En pasivo, patrimonio e ingresos el saldo normal es acreedor.
  const signo = '234'.includes(cuenta.codigo[0]) ? -1 : 1;
  let saldo = 0;
  let saldoAnterior = 0;
  const movimientos = [];
  for (const a of await con.asientosEntre(req.productorId, ctx, ctx.periodoInicial, hasta)) {
    for (const l of a.lineas.filter(x => x.cuentaId === cuenta.id)) {
      saldo += signo * (l.debe - l.haber);
      if (a.fecha < `${desde}-01`) saldoAnterior = saldo;
      else {
        movimientos.push({
          fecha: a.fecha,
          numero: a.numero,
          detalle: a.detalle,
          loteId: l.loteId,
          debe: aPesos(l.debe),
          haber: aPesos(l.haber),
          saldo: aPesos(saldo)
        });
      }
    }
  }
  res.json({
    cuenta: cuentaPublica(cuenta),
    desde,
    hasta,
    saldoAnterior: aPesos(saldoAnterior),
    movimientos,
    saldo: aPesos(saldo)
  });
});

// Acumulado desde el primer mes hasta el pedido.
router.get('/sumas-y-saldos', async (req, res) => {
  const periodo = leerPeriodo(req.query.periodo);
  const ctx = await con.exigirContexto(req.productorId);
  const porCuenta = new Map();
  for (const a of await con.asientosEntre(req.productorId, ctx, ctx.periodoInicial, periodo)) {
    for (const l of a.lineas) {
      const t = porCuenta.get(l.cuentaId) || { debe: 0, haber: 0 };
      porCuenta.set(l.cuentaId, { debe: t.debe + l.debe, haber: t.haber + l.haber });
    }
  }
  const total = { debe: 0, haber: 0, deudor: 0, acreedor: 0 };
  const cuentas = ctx.cuentas
    .filter(c => porCuenta.has(c.id))
    .map(c => {
      const { debe, haber } = porCuenta.get(c.id);
      const fila = { debe, haber, deudor: Math.max(debe - haber, 0), acreedor: Math.max(haber - debe, 0) };
      for (const k of Object.keys(total)) total[k] += fila[k];
      return { id: c.id, codigo: c.codigo, nombre: c.nombre, ...pesosDe(fila) };
    });
  res.json({ desde: ctx.periodoInicial, periodo, cuentas, totales: pesosDe(total) });
});

const pesosDe = fila => Object.fromEntries(Object.entries(fila).map(([k, v]) => [k, aPesos(v)]));

// ---------- Cierre ----------
router.post('/periodos/:periodo/cerrar', async (req, res) => {
  const { periodo } = req.params;
  const asientos = await conBloqueo(req.productorId, cliente => con.cerrarMes(req.productorId, periodo, cliente));
  res.json({ periodo, asientos });
});

router.post('/periodos/:periodo/reabrir', async (req, res) => {
  const { periodo } = req.params;
  await conBloqueo(req.productorId, cliente => con.reabrirMes(req.productorId, periodo, cliente));
  res.json({ periodo });
});

module.exports = router;
