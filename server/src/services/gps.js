// Rastreo GPS: guarda lo que manda Traccar, resume cada día, avisa las salidas de la finca y sigue los envíos.
const db = require('../db');
const { hoy } = require('./fechas');
const calculo = require('./gpsCalculo');
const { notificarN8N } = require('./n8n');
const { redondear } = require('./repartoGastos');

const MINUTO = 60000;
const DIA = 24 * 60 * MINUTO;
const DIAS_PUNTOS = 90; // después se borran los puntos y queda el resumen
const DIAS_ATRASO = 30; // un celular sin señal puede mandar tarde sus puntos
const ATRASO_AVISO = 15 * MINUTO;
const LARGO_ENVIO = DIA; // un envío que nadie cerró se corta solo
const HORARIO = { desde: '07:00', hasta: '20:00', domingos: false };

const uno = r => Math.round(r * 10) / 10;

// ---------- Lo que llega de Traccar ----------
function leerPunto(x) {
  if (!x || typeof x !== 'object' || typeof x.codigo !== 'string') return null;
  const [t, lat, lon] = [Date.parse(x.momento), Number(x.latitud), Number(x.longitud)];
  const ahora = Date.now();
  if (!(t > ahora - DIAS_ATRASO * DIA && t < ahora + 5 * MINUTO)) return null;
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) return null;
  const opcional = (v, max) => (v !== null && v !== undefined && Number(v) >= 0 && Number(v) <= max ? Number(v) : null);
  return {
    codigo: x.codigo,
    t,
    lat,
    lon,
    // Traccar pone 0 cuando el equipo no informa el error.
    error: opcional(x.error, 1e6) || null,
    velocidad: opcional(x.velocidad, 400),
    bateria: opcional(x.bateria, 100)
  };
}

async function limitesDe(productorId) {
  const { rows } = await db.query('SELECT limite FROM fincas WHERE productor_id = $1 AND limite IS NOT NULL', [
    productorId
  ]);
  return rows.map(f => f.limite);
}

async function horarioDe(productorId) {
  const { rows } = await db.query(
    `SELECT to_char(desde, 'HH24:MI') AS desde, to_char(hasta, 'HH24:MI') AS hasta, domingos
     FROM config_gps WHERE productor_id = $1`,
    [productorId]
  );
  return rows[0] || HORARIO;
}

function enHorario(t, horario) {
  const hora = calculo.horaDe(t);
  const domingo = new Date(`${calculo.diaDe(t)}T12:00:00Z`).getUTCDay() === 0;
  return hora >= horario.desde && hora < horario.hasta && (horario.domingos || !domingo);
}

// Del equipo de un transportista se guarda solo lo que pasa durante su envío.
async function deEnvio(equipoId, puntos) {
  const { rows } = await db.query('SELECT gps_salida, gps_llegada FROM envios WHERE equipo_gps_id = $1', [equipoId]);
  const viajes = rows
    .filter(e => e.gps_salida)
    .map(e => [e.gps_salida.getTime(), Math.min(e.gps_llegada || Infinity, e.gps_salida.getTime() + LARGO_ENVIO)]);
  return puntos.filter(p => viajes.some(([desde, hasta]) => p.t >= desde && p.t <= hasta));
}

// Con dos puntos seguidos afuera, salió. Vuelve a empezar cuando entra. Devuelve cómo queda y si hay que avisar.
function seguirSalida(equipo, puntos, limites) {
  let { puntos_afuera: afuera, salio_en: salio } = equipo;
  let nueva = null;
  let conocido = equipo.ultimo_momento !== null;
  for (const p of puntos) {
    if (p.error > calculo.ERROR_MAXIMO) continue;
    if (!calculo.estaAfuera(p, limites)) {
      [afuera, salio, nueva] = [0, null, null];
    } else {
      afuera = Math.min(afuera + 1, 2);
      if (afuera === 2 && !salio) {
        salio = new Date(p.t);
        nueva = p.t;
      }
      // Un equipo que se estrena lejos de la finca no «salió».
      if (!conocido) [afuera, salio, nueva] = [2, new Date(p.t), null];
    }
    conocido = true;
  }
  return { afuera, salio, nueva };
}

async function avisarSalida(equipo, t) {
  const { rows } = await db.query(
    `SELECT 1 FROM envios WHERE equipo_gps_id = $1 AND gps_salida IS NOT NULL AND gps_llegada IS NULL
       AND gps_salida > now() - interval '24 hours'`,
    [equipo.id]
  );
  if (rows.length || equipo.avisar === 'nunca' || t < Date.now() - ATRASO_AVISO) return;
  if (equipo.avisar === 'fuera_horario' && enHorario(t, await horarioDe(equipo.productor_id))) return;
  await notificarN8N(equipo.productor_id, 'vehiculo_fuera', {
    vehiculo: equipo.vehiculo,
    hora: calculo.horaDe(t),
    texto: `${equipo.vehiculo} salió de la finca a las ${calculo.horaDe(t)}.`
  });
}

async function guardarDe(equipo, recibidos) {
  const enOrden = recibidos.sort((a, b) => a.t - b.t);
  const puntos = equipo.bien_id ? enOrden : await deEnvio(equipo.id, enOrden);
  if (!puntos.length) return 0;
  const { rows: nuevos } = await db.query(
    `INSERT INTO posiciones_gps (equipo_id, momento, latitud, longitud, error_m)
     SELECT $1, to_timestamp(t / 1000), lat, lon, e
     FROM unnest($2::float8[], $3::float8[], $4::float8[], $5::real[]) AS x(t, lat, lon, e)
     ON CONFLICT DO NOTHING RETURNING 1`,
    [equipo.id, ...['t', 'lat', 'lon', 'error'].map(k => puntos.map(p => p[k]))]
  );
  if (nuevos.length && equipo.bien_id) {
    await db.query(
      `INSERT INTO dias_gps (equipo_id, dia) SELECT $1, unnest($2::date[])
       ON CONFLICT (equipo_id, dia) DO UPDATE SET pendiente = true`,
      [equipo.id, [...new Set(puntos.map(p => calculo.diaDe(p.t)))]]
    );
  }
  const recientes = puntos.filter(p => !equipo.ultimo_momento || p.t > equipo.ultimo_momento.getTime());
  if (!recientes.length) return nuevos.length;

  const limites = equipo.bien_id ? await limitesDe(equipo.productor_id) : [];
  const { afuera, salio, nueva } = limites.length
    ? seguirSalida(equipo, recientes, limites)
    : { afuera: 0, salio: null, nueva: null };
  const ultimo = recientes.filter(p => !(p.error > calculo.ERROR_MAXIMO)).at(-1);
  // Un punto impreciso confirma que el equipo anda, pero no dice dónde está.
  await db.query(
    `UPDATE equipos_gps SET ultimo_momento = to_timestamp($2 / 1000.0), latitud = COALESCE($3, latitud),
            longitud = COALESCE($4, longitud), velocidad = $5, bateria = COALESCE($6, bateria), puntos_afuera = $7,
            salio_en = $8
     WHERE id = $1`,
    [
      equipo.id,
      recientes.at(-1).t,
      ultimo ? ultimo.lat : null,
      ultimo ? ultimo.lon : null,
      recientes.at(-1).velocidad,
      recientes.findLast(p => p.bateria !== null)?.bateria ?? null,
      afuera,
      salio
    ]
  );
  if (nueva) {
    await avisarSalida(equipo, nueva).catch(err => console.error('[gps] No se pudo avisar una salida:', err.message));
  }
  return nuevos.length;
}

// Un equipo que no está cargado, o un punto que no sirve, se ignora: si se rechazara, el puente insistiría siempre.
async function recibir(lista) {
  const puntos = lista.map(leerPunto).filter(Boolean);
  const { rows: equipos } = await db.query(
    `SELECT e.id, e.productor_id, e.bien_id, e.codigo, e.avisar, e.ultimo_momento, e.puntos_afuera, e.salio_en,
            COALESCE(b.nombre, e.nombre) AS vehiculo
     FROM equipos_gps e LEFT JOIN bienes b ON b.id = e.bien_id WHERE e.codigo = ANY($1::text[])`,
    [[...new Set(puntos.map(p => p.codigo))]]
  );
  let guardados = 0;
  for (const e of equipos) {
    guardados += await guardarDe(
      e,
      puntos.filter(p => p.codigo === e.codigo)
    );
  }
  return { recibidos: lista.length, guardados };
}

// ---------- Recorridos y resumen ----------
async function puntosDe(equipoId, desde, hasta, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT momento, latitud AS lat, longitud AS lon, error_m AS error FROM posiciones_gps
     WHERE equipo_id = $1 AND momento >= $2 AND momento < $3 ORDER BY momento`,
    [equipoId, new Date(desde), new Date(hasta)]
  );
  return rows.map(({ momento, ...p }) => ({ ...p, t: momento.getTime() }));
}
const delDia = (equipoId, dia, cliente) =>
  puntosDe(equipoId, calculo.inicioDia(dia), calculo.inicioDia(dia) + DIA, cliente);

async function lotesConLimite(productorId) {
  const { rows } = await db.query(
    'SELECT id, nombre, limite FROM lotes WHERE productor_id = $1 AND limite IS NOT NULL ORDER BY id',
    [productorId]
  );
  return rows;
}

// Calcula los días que recibieron puntos. Se hace al consultar y no con cada punto, para no releer el día entero.
async function resumirPendientes({ productorId = null, equipoId = null } = {}) {
  const { rows } = await db.query(
    `SELECT d.equipo_id, to_char(d.dia, 'YYYY-MM-DD') AS dia, e.productor_id
     FROM dias_gps d JOIN equipos_gps e ON e.id = d.equipo_id
     WHERE d.pendiente AND ($1::int IS NULL OR e.productor_id = $1) AND ($2::int IS NULL OR e.id = $2)
     ORDER BY e.productor_id, d.dia`,
    [productorId, equipoId]
  );
  const lotes = new Map();
  for (const d of rows) {
    if (!lotes.has(d.productor_id)) lotes.set(d.productor_id, await lotesConLimite(d.productor_id));
    const cliente = await db.pool.connect();
    try {
      await cliente.query('BEGIN');
      // Primero se marca y después se lee: un punto que llegue en el medio lo deja pendiente otra vez.
      await cliente.query('UPDATE dias_gps SET pendiente = false WHERE equipo_id = $1 AND dia = $2', [
        d.equipo_id,
        d.dia
      ]);
      const r = calculo.recorrer(await delDia(d.equipo_id, d.dia, cliente), lotes.get(d.productor_id));
      await cliente.query(
        'UPDATE dias_gps SET km = $3, minutos = $4, minutos_sin_senal = $5 WHERE equipo_id = $1 AND dia = $2',
        [d.equipo_id, d.dia, redondear(r.km), uno(r.minutos), uno(r.minutosSinSenal)]
      );
      await cliente.query('DELETE FROM dia_gps_lotes WHERE equipo_id = $1 AND dia = $2', [d.equipo_id, d.dia]);
      for (const [loteId, minutos] of r.lotes) {
        await cliente.query('INSERT INTO dia_gps_lotes (equipo_id, dia, lote_id, minutos) VALUES ($1, $2, $3, $4)', [
          d.equipo_id,
          d.dia,
          loteId,
          uno(minutos)
        ]);
      }
      await cliente.query('COMMIT');
    } catch (err) {
      await cliente.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      cliente.release();
    }
  }
}

const paraDibujar = r => ({
  km: redondear(r.km),
  minutos: uno(r.minutos),
  minutosSinSenal: uno(r.minutosSinSenal),
  puntos: r.puntos.map(p => ({ lat: p.lat, lon: p.lon, momento: new Date(p.t).toISOString(), hueco: p.hueco }))
});

async function recorridoDelDia(equipoId, dia) {
  return { dia, ...paraDibujar(calculo.recorrer(await delDia(equipoId, dia))) };
}

const finEnvio = e => Math.min(e.gps_llegada || Date.now(), e.gps_salida.getTime() + LARGO_ENVIO);

async function recorridoDeEnvio(e) {
  return paraDibujar(calculo.recorrer(await puntosDe(e.equipo_gps_id, e.gps_salida, finEnvio(e) + 1)));
}

// Cierra el seguimiento, si estaba abierto.
async function cerrarEnvio(id) {
  const { rows } = await db.query(
    `UPDATE envios SET gps_llegada = LEAST(now(), gps_salida + interval '24 hours')
     WHERE id = $1 AND gps_salida IS NOT NULL AND gps_llegada IS NULL
     RETURNING equipo_gps_id, gps_salida, gps_llegada`,
    [id]
  );
  if (!rows.length || !rows[0].equipo_gps_id) return;
  await db.query('UPDATE envios SET gps_km = $1 WHERE id = $2', [(await recorridoDeEnvio(rows[0])).km, id]);
}

// Km, minutos y cuarteles de cada día. `bienId` limita a un vehículo.
async function uso(productorId, { desde, hasta }, bienId = null) {
  await resumirPendientes({ productorId });
  const { rows } = await db.query(
    `SELECT d.equipo_id, e.bien_id, b.nombre AS vehiculo, to_char(d.dia, 'YYYY-MM-DD') AS dia, d.km::float,
            d.minutos::float, d.minutos_sin_senal::float,
            COALESCE((SELECT json_agg(json_build_object('loteId', l.id, 'nombre', l.nombre, 'minutos', dl.minutos::float)
                                      ORDER BY dl.minutos DESC)
                      FROM dia_gps_lotes dl JOIN lotes l ON l.id = dl.lote_id
                      WHERE dl.equipo_id = d.equipo_id AND dl.dia = d.dia), '[]') AS lotes
     FROM dias_gps d JOIN equipos_gps e ON e.id = d.equipo_id JOIN bienes b ON b.id = e.bien_id
     WHERE e.productor_id = $1 AND d.dia BETWEEN $2 AND $3 AND ($4::int IS NULL OR e.bien_id = $4)
     ORDER BY d.dia, b.nombre`,
    [productorId, desde, hasta, bienId]
  );
  return rows;
}

const diasEntre = (desde, hasta) => Math.round((Date.parse(hasta) - Date.parse(desde)) / DIA) + 1;

// Lo que anduvo un vehículo entre dos días. `completo` si hay datos de todos y nunca se perdió la señal.
function trabajo(dias, { desde, hasta }) {
  const suyos = dias.filter(d => d.dia >= desde && d.dia <= hasta);
  const lotes = new Map();
  for (const l of suyos.flatMap(d => d.lotes)) lotes.set(l.loteId, (lotes.get(l.loteId) || 0) + l.minutos);
  return {
    km: redondear(suyos.reduce((s, d) => s + d.km, 0)),
    minutos: uno(suyos.reduce((s, d) => s + d.minutos, 0)),
    lotes: [...lotes].map(([loteId, minutos]) => ({ loteId, minutos: uno(minutos) })),
    completo: desde <= hasta && suyos.length === diasEntre(desde, hasta) && suyos.every(d => !d.minutos_sin_senal)
  };
}

// ---------- Tareas de cada hora ----------
async function mantener() {
  // Envíos que nadie cerró.
  await db.query(
    `UPDATE envios SET gps_llegada = gps_salida + interval '24 hours'
     WHERE gps_salida < now() - interval '24 hours' AND gps_llegada IS NULL`
  );
  // El celular puede mandar tarde los últimos puntos del viaje: los km se repasan unos días.
  const { rows } = await db.query(
    `SELECT id, equipo_gps_id, gps_salida, gps_llegada FROM envios
     WHERE equipo_gps_id IS NOT NULL AND gps_llegada > now() - interval '7 days'`
  );
  for (const e of rows) {
    await db.query('UPDATE envios SET gps_km = $1 WHERE id = $2', [(await recorridoDeEnvio(e)).km, e.id]);
  }
  await resumirPendientes();
  // Días enteros, así nunca queda uno a medias.
  const limite = calculo.inicioDia(hoy()) - DIAS_PUNTOS * DIA;
  await db.query('DELETE FROM posiciones_gps WHERE momento < $1', [new Date(limite)]);
}

module.exports = {
  DIAS_PUNTOS,
  cerrarEnvio,
  horarioDe,
  mantener,
  recibir,
  recorridoDeEnvio,
  recorridoDelDia,
  trabajo,
  uso
};
