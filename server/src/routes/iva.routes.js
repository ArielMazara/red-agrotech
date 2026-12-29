// Datos fiscales, retenciones, posición mensual y cierre de períodos de IVA.
const router = require('express').Router();
const db = require('../db');
const { errorFecha, errorOpcion, normalizarCuit, validarIdParam } = require('../services/validar');
const iva = require('../services/iva');
const { importe, textoObligatorio } = require('../services/comprobantes');
const { exigirSinPendientes } = require('../services/facturacion');

const { PERIODO, aPesos, fallar } = iva;
const CONDICIONES = ['responsable_inscripto', 'monotributo', 'exento'];

router.param('id', validarIdParam);
router.param('periodo', (req, res, next, periodo) =>
  PERIODO.test(periodo) ? next() : res.status(400).json({ error: 'periodo debe tener formato AAAA-MM' })
);

const leerConfig = async (productorId, cliente = db) =>
  (await cliente.query('SELECT * FROM config_fiscal WHERE productor_id = $1', [productorId])).rows[0];

const configPublica = c => ({
  cuit: c.cuit,
  razonSocial: c.razon_social,
  condicion: c.condicion,
  pagoAnual: c.pago_anual,
  periodoInicial: c.periodo_inicial,
  saldoTecnicoInicial: Number(c.saldo_tecnico_inicial),
  saldoLibreInicial: Number(c.saldo_libre_inicial)
});

router.get('/config', async (req, res) => {
  const config = await leerConfig(req.productorId);
  res.json(config ? configPublica(config) : null);
});

router.put('/config', async (req, res) => {
  const { body } = req;
  const cuit = normalizarCuit(body.cuit || '');
  if (!cuit) fallar('El CUIT no es válido');
  const razonSocial = textoObligatorio(body.razonSocial, 120, 'razonSocial');
  const error = errorOpcion(body.condicion, CONDICIONES, 'condicion');
  if (error) fallar(error);
  if (!PERIODO.test(body.periodoInicial || '')) fallar('periodoInicial debe tener formato AAAA-MM');
  const tecnico = importe(body.saldoTecnicoInicial, 'saldoTecnicoInicial');
  const libre = importe(body.saldoLibreInicial, 'saldoLibreInicial');

  const config = await iva.conBloqueo(req.productorId, async cliente => {
    const actual = await leerConfig(req.productorId, cliente);
    const cambiaInicio =
      !actual ||
      actual.condicion !== body.condicion ||
      actual.periodo_inicial !== body.periodoInicial ||
      iva.aCentavos(actual.saldo_tecnico_inicial) !== tecnico ||
      iva.aCentavos(actual.saldo_libre_inicial) !== libre;
    const { rows } = await cliente.query('SELECT 1 FROM periodos_iva WHERE productor_id = $1 LIMIT 1', [
      req.productorId
    ]);
    if (rows.length && cambiaInicio) {
      fallar('Con meses cerrados no se cambian la condición, el mes inicial ni los saldos iniciales', 409);
    }
    const guardada = await cliente.query(
      `INSERT INTO config_fiscal (productor_id, cuit, razon_social, condicion, pago_anual, periodo_inicial,
                                  saldo_tecnico_inicial, saldo_libre_inicial)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (productor_id) DO UPDATE SET cuit = EXCLUDED.cuit, razon_social = EXCLUDED.razon_social,
         condicion = EXCLUDED.condicion, pago_anual = EXCLUDED.pago_anual, periodo_inicial = EXCLUDED.periodo_inicial,
         saldo_tecnico_inicial = EXCLUDED.saldo_tecnico_inicial, saldo_libre_inicial = EXCLUDED.saldo_libre_inicial,
         actualizado_en = now()
       RETURNING *`,
      [
        req.productorId,
        cuit,
        razonSocial,
        body.condicion,
        body.pagoAnual === true,
        body.periodoInicial,
        aPesos(tecnico),
        aPesos(libre)
      ]
    );
    return guardada.rows[0];
  });
  res.json(configPublica(config));
});

// La posición solo existe para un Responsable Inscripto con sus datos cargados.
async function configParaPosicion(productorId, periodo, cliente = db) {
  const config = await leerConfig(productorId, cliente);
  if (!config) fallar('Primero cargá tus datos fiscales', 409);
  if (config.condicion !== 'responsable_inscripto') {
    fallar('La posición de IVA corresponde solo a un Responsable Inscripto', 409);
  }
  if (periodo < config.periodo_inicial) fallar(`Tus registros de IVA empiezan en ${config.periodo_inicial}`);
  // Límite para no recorrer siglos de meses vacíos por una fecha mal escrita.
  if (periodo > iva.periodoSiguiente(config.periodo_inicial, 600)) fallar('El período está demasiado lejos');
  return config;
}

router.get('/posicion', async (req, res) => {
  const { periodo } = req.query;
  if (!PERIODO.test(periodo || '')) fallar('periodo debe tener formato AAAA-MM');
  const config = await configParaPosicion(req.productorId, periodo);
  const desde = iva.periodoSiguiente(periodo, -5);
  const [calculo, historia, porAlicuota, sinComprobante] = await Promise.all([
    iva.posicionDelPeriodo(req.productorId, config, periodo),
    iva.movimientos(req.productorId, desde, periodo),
    db.query(
      `SELECT a.alicuota::float AS alicuota, c.operacion,
              SUM(CASE WHEN c.tipo LIKE 'NC%' THEN -a.neto ELSE a.neto END)::float AS neto,
              SUM(CASE WHEN c.tipo LIKE 'NC%' THEN -a.iva_computable ELSE a.iva_computable END)::float AS iva
       FROM comprobantes c JOIN comprobante_alicuotas a ON a.comprobante_id = c.id
       WHERE c.productor_id = $1 AND c.periodo = $2 AND c.anulado_en IS NULL
       GROUP BY a.alicuota, c.operacion ORDER BY a.alicuota`,
      [req.productorId, periodo]
    ),
    db.query(
      `SELECT 'gasto' AS origen, id, concepto, monto::float, to_char(dia, 'YYYY-MM-DD') AS fecha FROM (
         SELECT id, concepto, monto, comprobante_id, productor_id,
                COALESCE(fecha, (creado_en AT TIME ZONE 'America/Argentina/Mendoza')::date) AS dia FROM gastos) g
       WHERE productor_id = $1 AND comprobante_id IS NULL AND to_char(dia, 'YYYY-MM') = $2
       UNION ALL
       SELECT 'ingreso', id, 'Ingreso', monto::float, to_char(dia, 'YYYY-MM-DD') FROM (
         SELECT id, monto, comprobante_id, productor_id, estado,
                (creado_en AT TIME ZONE 'America/Argentina/Mendoza')::date AS dia FROM ingresos) i
       WHERE productor_id = $1 AND comprobante_id IS NULL AND estado = 'normal' AND to_char(dia, 'YYYY-MM') = $2
       ORDER BY origen, fecha, id`,
      [req.productorId, periodo]
    )
  ]);

  res.json({
    periodo,
    cerradoEn: calculo.cerradoEn,
    pagoAnual: config.pago_anual,
    periodoInicial: config.periodo_inicial,
    ...iva.enPesos(calculo.posicion),
    abiertosAntes: calculo.abiertosAntes,
    porAlicuota: porAlicuota.rows,
    historia: Array.from({ length: 6 }, (_, i) => {
      const mes = iva.periodoSiguiente(desde, i);
      const m = historia.get(mes);
      return { periodo: mes, debito: m ? aPesos(m.debito) : 0, credito: m ? aPesos(m.credito) : 0 };
    }),
    sinComprobante: sinComprobante.rows
  });
});

router.get('/retenciones', async (req, res) => {
  if (!PERIODO.test(req.query.periodo || '')) fallar('periodo debe tener formato AAAA-MM');
  const { rows } = await db.query(
    `SELECT id, to_char(fecha, 'YYYY-MM-DD') AS fecha, periodo, cuit, agente, certificado, importe::float
     FROM retenciones_iva WHERE productor_id = $1 AND periodo = $2 ORDER BY fecha, id`,
    [req.productorId, req.query.periodo]
  );
  res.json(rows);
});

router.post('/retenciones', async (req, res) => {
  const { body } = req;
  const error = body.fecha ? errorFecha(body.fecha) : 'fecha es obligatoria';
  if (error) fallar(error);
  const cuit = normalizarCuit(body.cuit || '');
  if (!cuit) fallar('El CUIT no es válido');
  const agente = textoObligatorio(body.agente, 120, 'agente');
  const certificado = textoObligatorio(body.certificado, 40, 'certificado');
  const monto = importe(body.importe, 'importe');
  if (monto <= 0) fallar('importe debe ser mayor a 0');
  const fecha = body.fecha.slice(0, 10);
  const periodo = fecha.slice(0, 7);

  const retencion = await iva.conBloqueo(req.productorId, async cliente => {
    await iva.exigirAbierto(req.productorId, periodo, cliente);
    const { rows } = await cliente.query(
      `INSERT INTO retenciones_iva (productor_id, fecha, periodo, cuit, agente, certificado, importe)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (productor_id, cuit, certificado) DO NOTHING
       RETURNING id, to_char(fecha, 'YYYY-MM-DD') AS fecha, periodo, cuit, agente, certificado, importe::float`,
      [req.productorId, fecha, periodo, cuit, agente, certificado, aPesos(monto)]
    );
    if (!rows[0]) fallar('Ese certificado de retención ya está cargado', 409);
    return rows[0];
  });
  res.status(201).json(retencion);
});

router.delete('/retenciones/:id', async (req, res) => {
  const id = Number(req.params.id);
  await iva.conBloqueo(req.productorId, async cliente => {
    const { rows } = await cliente.query('SELECT periodo FROM retenciones_iva WHERE id = $1 AND productor_id = $2', [
      id,
      req.productorId
    ]);
    if (!rows[0]) fallar('Retención no encontrada', 404);
    await iva.exigirAbierto(req.productorId, rows[0].periodo, cliente);
    await cliente.query('DELETE FROM retenciones_iva WHERE id = $1', [id]);
  });
  res.json({ id });
});

router.post('/periodos/:periodo/cerrar', async (req, res) => {
  const { periodo } = req.params;
  const mesActual = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' }).slice(0, 7);
  if (periodo > mesActual) fallar('No se puede cerrar un mes que todavía no empezó');
  const posicion = await iva.conBloqueo(req.productorId, async cliente => {
    const config = await configParaPosicion(req.productorId, periodo, cliente);
    await iva.exigirAbierto(req.productorId, periodo, cliente);
    await exigirSinPendientes(req.productorId, periodo, cliente);
    const { posicion: p, abiertosAntes } = await iva.posicionDelPeriodo(req.productorId, config, periodo, cliente);
    if (abiertosAntes.length) fallar(`Primero cerrá ${abiertosAntes[0]}`, 409);
    await cliente.query(
      `INSERT INTO periodos_iva (productor_id, periodo, debito, credito, percepciones, retenciones,
         saldo_tecnico_anterior, saldo_libre_anterior, a_pagar, saldo_tecnico, saldo_libre)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        req.productorId,
        periodo,
        ...[
          p.debito,
          p.credito,
          p.percepciones,
          p.retenciones,
          p.saldoTecnicoAnterior,
          p.saldoLibreAnterior,
          p.aPagar,
          p.saldoTecnico,
          p.saldoLibre
        ].map(aPesos)
      ]
    );
    return p;
  });
  res.json({ periodo, ...iva.enPesos(posicion) });
});

// Reabrir: solo el último mes cerrado, porque los siguientes arrastran sus saldos.
router.post('/periodos/:periodo/reabrir', async (req, res) => {
  const { periodo } = req.params;
  await iva.conBloqueo(req.productorId, async cliente => {
    const { rows } = await cliente.query('SELECT MAX(periodo) AS ultimo FROM periodos_iva WHERE productor_id = $1', [
      req.productorId
    ]);
    if (rows[0].ultimo !== periodo) fallar('Solo se puede reabrir el último mes cerrado', 409);
    await iva.exigirContableAbierto(req.productorId, periodo, cliente);
    await cliente.query('DELETE FROM periodos_iva WHERE productor_id = $1 AND periodo = $2', [
      req.productorId,
      periodo
    ]);
  });
  res.json({ periodo });
});

module.exports = router;
