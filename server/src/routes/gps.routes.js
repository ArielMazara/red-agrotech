// Rastreo GPS: equipos, recorridos, límites de fincas y cuarteles, y seguimiento de envíos.
const crypto = require('crypto');
const router = require('express').Router();
const db = require('../db');
const { fallar } = require('../services/errores');
const { hoy } = require('../services/fechas');
const gps = require('../services/gps');
const { metros } = require('../services/gpsCalculo');
const { registrarEvento } = require('../services/historial');
const { leerFecha, leerId, leerPeriodo, leerTexto } = require('../services/leer');
const { errorOpcion, validarIdParam } = require('../services/validar');

const DIAS_DE_USO = 366;
const LARGO_MAXIMO = 50000; // m: un límite más grande que esto es un error de carga

router.param('id', validarIdParam);

// ---------- Pantalla ----------
router.get('/', async (req, res) => {
  const id = [req.productorId];
  const [equipos, fincas, lotes, vehiculos, envios, horario] = await Promise.all([
    db.query(
      `SELECT e.id, e.bien_id, COALESCE(b.nombre, e.nombre) AS vehiculo, e.tipo, e.codigo, e.avisar, e.ultimo_momento,
              e.latitud, e.longitud, e.velocidad, e.bateria, e.salio_en,
              (SELECT v.id FROM envios v WHERE v.equipo_gps_id = e.id AND v.gps_salida > now() - interval '24 hours'
                 AND v.gps_llegada IS NULL LIMIT 1) AS envio_id
       FROM equipos_gps e LEFT JOIN bienes b ON b.id = e.bien_id WHERE e.productor_id = $1 ORDER BY vehiculo, e.id`,
      id
    ),
    db.query(
      'SELECT id, nombre, latitud::float, longitud::float, limite FROM fincas WHERE productor_id = $1 ORDER BY id',
      id
    ),
    db.query('SELECT id, finca_id, nombre, limite FROM lotes WHERE productor_id = $1 AND activo ORDER BY id', id),
    db.query(
      `SELECT id, nombre FROM bienes WHERE productor_id = $1 AND estado <> 'baja' AND tipo IN ('tractor', 'vehiculo')
         AND id NOT IN (SELECT bien_id FROM equipos_gps WHERE bien_id IS NOT NULL) ORDER BY nombre`,
      id
    ),
    // Los que pueden salir, los que están en camino y los que llegaron hace poco.
    db.query(
      `SELECT id, producto, kg::float, destino_nombre, equipo_gps_id, gps_salida, gps_llegada, gps_km::float
       FROM envios WHERE productor_id = $1 AND (
         (estado = 'dtv_registrado' AND gps_salida IS NULL) OR gps_salida > now() - interval '30 days')
       ORDER BY gps_salida DESC NULLS FIRST, id DESC LIMIT 20`,
      id
    ),
    gps.horarioDe(req.productorId)
  ]);
  res.json({
    disponible: Boolean(process.env.GPS_CLAVE),
    servidor: process.env.GPS_SERVIDOR || null,
    diasGuardados: gps.DIAS_PUNTOS,
    horario,
    equipos: equipos.rows,
    fincas: fincas.rows,
    lotes: lotes.rows,
    vehiculosSinEquipo: vehiculos.rows,
    envios: envios.rows
  });
});

router.get('/uso', async (req, res) => {
  const periodo = leerPeriodo(req.query);
  if (Date.parse(periodo.hasta) - Date.parse(periodo.desde) > DIAS_DE_USO * 86400000) {
    fallar('El período no puede superar un año');
  }
  res.json(await gps.uso(req.productorId, periodo));
});

// Para una carga de combustible: cuánto y dónde anduvo un vehículo entre dos días.
router.get('/vehiculos/:id/trabajo', async (req, res) => {
  const periodo = leerPeriodo(req.query);
  const { rows } = await db.query('SELECT 1 FROM equipos_gps WHERE bien_id = $1 AND productor_id = $2', [
    Number(req.params.id),
    req.productorId
  ]);
  if (!rows.length) fallar('Ese vehículo no tiene un equipo GPS', 404);
  res.json(gps.trabajo(await gps.uso(req.productorId, periodo, Number(req.params.id)), periodo));
});

// ---------- Equipos ----------
async function equipoPropio(id, productorId) {
  const { rows } = await db.query(
    `SELECT e.*, COALESCE(b.nombre, e.nombre) AS vehiculo FROM equipos_gps e LEFT JOIN bienes b ON b.id = e.bien_id
     WHERE e.id = $1 AND e.productor_id = $2`,
    [id, productorId]
  );
  return rows[0] || fallar('Equipo no encontrado', 404);
}

// Traccar acepta hasta 15 letras y números. Sin 0, o, 1, l ni i, que se confunden al copiarlo.
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';
const codigoNuevo = () => `agro${Array.from({ length: 11 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join('')}`;

function leerCodigo(tipo, imei) {
  if (tipo === 'celular') return codigoNuevo();
  const codigo = String(imei || '').replace(/\s/g, '');
  if (!/^\d{10,15}$/.test(codigo)) fallar('El IMEI son 15 números y está en la etiqueta del rastreador');
  return codigo;
}
const leerOpcion = (valor, opciones, campo) => {
  const error = errorOpcion(valor, opciones, campo);
  return error ? fallar(error) : valor;
};
const leerTipo = v => leerOpcion(v, ['celular', 'rastreador'], 'tipo');
const leerAvisar = v => leerOpcion(v, ['siempre', 'fuera_horario', 'nunca'], 'avisar');

const sinRepetir = async tarea => {
  try {
    return await tarea();
  } catch (err) {
    if (err.code !== '23505') throw err;
    return fallar(
      err.constraint === 'equipos_gps_bien_id_key'
        ? 'Ese vehículo ya tiene un equipo'
        : 'Ese IMEI ya está cargado. Revisá el número',
      409
    );
  }
};

router.post('/equipos', async (req, res) => {
  const b = req.body;
  const tipo = leerTipo(b.tipo);
  const bienId = b.bienId ? leerId(b.bienId, 'Vehículo no válido') : null;
  const nombre = bienId ? null : leerTexto(b.nombre, 80, 'nombre') || fallar('Elegí el vehículo o poné un nombre');
  if (bienId) {
    const { rows } = await db.query('SELECT estado FROM bienes WHERE id = $1 AND productor_id = $2', [
      bienId,
      req.productorId
    ]);
    if (!rows.length) fallar('Vehículo no encontrado', 404);
    if (rows[0].estado === 'baja') fallar('Ese vehículo está de baja', 409);
  }
  const { rows } = await sinRepetir(() =>
    db.query(
      `INSERT INTO equipos_gps (productor_id, bien_id, nombre, tipo, codigo, avisar) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, bien_id, nombre, tipo, codigo, avisar`,
      [req.productorId, bienId, nombre, tipo, leerCodigo(tipo, b.imei), leerAvisar(b.avisar || 'fuera_horario')]
    )
  );
  res.status(201).json(rows[0]);
});

// Al cambiar el celular por un rastreador, o al revés, se conserva lo que ya se registró.
router.patch('/equipos/:id', async (req, res) => {
  const actual = await equipoPropio(Number(req.params.id), req.productorId);
  const b = req.body;
  const tipo = b.tipo === undefined ? actual.tipo : leerTipo(b.tipo);
  const codigo = tipo !== actual.tipo || b.imei ? leerCodigo(tipo, b.imei) : actual.codigo;
  const nombre =
    actual.bien_id || b.nombre === undefined
      ? actual.nombre
      : leerTexto(b.nombre, 80, 'nombre') || fallar('Falta nombre');
  const { rows } = await sinRepetir(() =>
    db.query(
      `UPDATE equipos_gps SET tipo = $2, codigo = $3, avisar = $4, nombre = $5 WHERE id = $1
       RETURNING id, bien_id, nombre, tipo, codigo, avisar`,
      [actual.id, tipo, codigo, b.avisar === undefined ? actual.avisar : leerAvisar(b.avisar), nombre]
    )
  );
  res.json(rows[0]);
});

// Borra también sus recorridos.
router.delete('/equipos/:id', async (req, res) => {
  const { id } = await equipoPropio(Number(req.params.id), req.productorId);
  await db.query('DELETE FROM equipos_gps WHERE id = $1', [id]);
  res.json({ id });
});

router.get('/equipos/:id/recorrido', async (req, res) => {
  const equipo = await equipoPropio(Number(req.params.id), req.productorId);
  const dia = req.query.dia ? leerFecha(req.query.dia, 'dia') : hoy();
  res.json(await gps.recorridoDelDia(equipo.id, dia));
});

// ---------- Horario y límites ----------
router.put('/horario', async (req, res) => {
  const { desde, hasta, domingos } = req.body;
  const esHora = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
  if (!esHora(desde) || !esHora(hasta)) fallar('El horario va como 07:00');
  if (desde >= hasta) fallar('El horario termina antes de empezar');
  await db.query(
    `INSERT INTO config_gps (productor_id, desde, hasta, domingos) VALUES ($1, $2, $3, $4)
     ON CONFLICT (productor_id) DO UPDATE SET desde = $2, hasta = $3, domingos = $4`,
    [req.productorId, desde, hasta, domingos === true]
  );
  res.json(await gps.horarioDe(req.productorId));
});

// null borra el límite.
function leerLimite(v) {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length < 3) fallar('Marcá al menos 3 esquinas');
  if (v.length > 200) fallar('Son demasiadas esquinas: marcá hasta 200');
  const esquinas = v.map(e => {
    const [lat, lon] = Array.isArray(e) && e.length === 2 ? e : [];
    if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180)) {
      fallar('Una esquina no es válida');
    }
    return [Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6];
  });
  const punto = ([lat, lon]) => ({ lat, lon });
  if (esquinas.some(e => metros(punto(e), punto(esquinas[0])) > LARGO_MAXIMO)) {
    fallar('Las esquinas están demasiado lejos entre sí');
  }
  // Superficie con signo, en grados: si da casi cero, los puntos están en línea.
  const area = esquinas.reduce((s, [y, x], i) => {
    const [y2, x2] = esquinas[(i + 1) % esquinas.length];
    return s + (x - esquinas[0][1]) * (y2 - esquinas[0][0]) - (x2 - esquinas[0][1]) * (y - esquinas[0][0]);
  }, 0);
  if (Math.abs(area) < 1e-9) fallar('Las esquinas quedaron en línea: marcalas de nuevo');
  return JSON.stringify(esquinas);
}

const guardarLimite = tabla => async (req, res) => {
  const { rows } = await db.query(
    `UPDATE ${tabla} SET limite = $1 WHERE id = $2 AND productor_id = $3 RETURNING id, limite`,
    [leerLimite(req.body.limite ?? null), Number(req.params.id), req.productorId]
  );
  if (!rows.length) fallar('No encontrado', 404);
  if (tabla === 'lotes') {
    // El tiempo por cuartel cambia en los días que todavía tienen sus puntos.
    await db.query(
      `UPDATE dias_gps SET pendiente = true WHERE dia > $2::date - $3::int
         AND equipo_id IN (SELECT id FROM equipos_gps WHERE productor_id = $1)`,
      [req.productorId, hoy(), gps.DIAS_PUNTOS]
    );
  }
  res.json(rows[0]);
};
router.put('/fincas/:id/limite', guardarLimite('fincas'));
router.put('/lotes/:id/limite', guardarLimite('lotes'));

// ---------- Envíos ----------
async function envioPropio(id, productorId) {
  const { rows } = await db.query(
    `SELECT id, estado, producto, destino_nombre, equipo_gps_id, gps_salida, gps_llegada, gps_km::float
     FROM envios WHERE id = $1 AND productor_id = $2`,
    [id, productorId]
  );
  return rows[0] || fallar('Envío no encontrado', 404);
}

router.post('/envios/:id/salida', async (req, res) => {
  const envio = await envioPropio(Number(req.params.id), req.productorId);
  const equipo = await equipoPropio(leerId(req.body.equipoId, 'Elegí el equipo'), req.productorId);
  if (envio.estado !== 'dtv_registrado') {
    fallar('Solo sale un envío con el DTV-e registrado: sin DTV-e la carga no puede viajar', 409);
  }
  if (envio.gps_salida) fallar('Ese envío ya salió', 409);
  const { rows: otro } = await db.query(
    `SELECT 1 FROM envios WHERE equipo_gps_id = $1 AND gps_salida > now() - interval '24 hours' AND gps_llegada IS NULL`,
    [equipo.id]
  );
  if (otro.length) fallar('Ese equipo está siguiendo otro envío: marcá primero su llegada', 409);
  await db.query('UPDATE envios SET equipo_gps_id = $1, gps_salida = now() WHERE id = $2', [equipo.id, envio.id]);
  await registrarEvento(req.productorId, 'envio_salio', { id: envio.id, vehiculo: equipo.vehiculo });
  res.json(await envioPropio(envio.id, req.productorId));
});

router.post('/envios/:id/llegada', async (req, res) => {
  const envio = await envioPropio(Number(req.params.id), req.productorId);
  if (!envio.gps_salida) fallar('Ese envío no salió con GPS', 409);
  if (envio.gps_llegada) fallar('Ese envío ya llegó', 409);
  await gps.cerrarEnvio(envio.id);
  res.json(await envioPropio(envio.id, req.productorId));
});

// Si los puntos ya se borraron, quedan los kilómetros.
router.get('/envios/:id/recorrido', async (req, res) => {
  const envio = await envioPropio(Number(req.params.id), req.productorId);
  if (!envio.gps_salida || !envio.equipo_gps_id) fallar('Ese envío no se siguió con GPS', 404);
  const r = await gps.recorridoDeEnvio(envio);
  res.json({ ...r, km: r.puntos.length ? r.km : envio.gps_km, salida: envio.gps_salida, llegada: envio.gps_llegada });
});

module.exports = router;
