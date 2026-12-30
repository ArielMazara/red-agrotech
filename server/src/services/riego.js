// Riego por pozo: horas en cada horario de la luz, kWh, costo y reparto de la factura entre cuarteles.
const db = require('../db');
const { fallar } = require('./errores');
const { hoy } = require('./fechas');
const { redondear, repartir } = require('./repartoGastos');

const HORA = 3600000;
const DIA = 24 * HORA;
// Argentina está siempre en UTC-3: no cambia la hora en verano.
const DESFASE = 3 * HORA;

const fechaLocal = momento => new Date(momento.getTime() - DESFASE).toISOString().slice(0, 10);

// Horas entre dos momentos que caen de `desde` a `hasta`, en hora local. Puede abarcar varios días.
function horasEnFranja(inicio, fin, desde, hasta) {
  const a = inicio.getTime() - DESFASE;
  const b = fin.getTime() - DESFASE;
  let total = 0;
  for (let dia = Math.floor(a / DIA) * DIA; dia < b; dia += DIA) {
    total += Math.max(0, Math.min(b, dia + hasta * HORA) - Math.max(a, dia + desde * HORA));
  }
  return total / HORA;
}

// La vigente ese día. Un riego anterior a la primera tarifa usa la primera.
const tarifaDe = (tarifas, fecha) => tarifas.filter(t => t.desde <= fecha).at(-1) || tarifas[0] || null;

// `tarifas` son las del pozo, ordenadas por fecha. Sin tarifa no hay costo.
function calcular(riego, tarifas) {
  const horas = (riego.fin - riego.inicio) / HORA;
  const medido = riego.lectura_inicial !== null && riego.lectura_final !== null;
  const kwh = medido ? riego.lectura_final - riego.lectura_inicial : horas * riego.kw;
  const base = { horas, kwh, medido, m3: riego.caudal === null ? null : horas * riego.caudal };
  const t = tarifaDe(tarifas, fechaLocal(riego.inicio));
  if (!t) return { ...base, horasCaras: 0, costo: null, ahorro: null };
  const horasCaras = horasEnFranja(riego.inicio, riego.fin, t.alta_desde, t.alta_hasta);
  const kwhCaros = (kwh * horasCaras) / horas;
  return {
    ...base,
    horasCaras,
    costo: kwhCaros * t.precio_alta + (kwh - kwhCaros) * t.precio_baja,
    ahorro: kwhCaros * (t.precio_alta - t.precio_baja)
  };
}

// Qué parte del riego fue a cada cuartel: por hectárea, o en partes iguales si a alguno le falta la superficie.
function partesDelRiego(lotes) {
  const porHa = lotes.every(l => l.superficie > 0);
  const total = lotes.reduce((s, l) => s + (porHa ? l.superficie : 1), 0);
  return lotes.map(l => ({ loteId: l.loteId, parte: (porHa ? l.superficie : 1) / total }));
}

async function riegosDe(productorId, { desde = null, hasta = null, pozoId = null, id = null }, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT r.id, r.pozo_id, r.inicio, r.fin, r.lectura_inicial::float, r.lectura_final::float, r.kw::float,
            r.caudal::float, r.notas, f.id AS factura_id,
            (SELECT json_agg(json_build_object('loteId', l.id, 'nombre', l.nombre, 'superficie', rl.superficie::float)
                             ORDER BY l.id)
             FROM riego_lotes rl JOIN lotes l ON l.id = rl.lote_id WHERE rl.riego_id = r.id) AS lotes
     FROM riegos r
     LEFT JOIN facturas_luz f ON f.pozo_id = r.pozo_id AND fecha_local(r.inicio) BETWEEN f.desde AND f.hasta
     WHERE r.productor_id = $1 AND ($2::date IS NULL OR fecha_local(r.inicio) >= $2)
       AND ($3::date IS NULL OR fecha_local(r.inicio) <= $3) AND ($4::int IS NULL OR r.pozo_id = $4)
       AND ($5::int IS NULL OR r.id = $5)
     ORDER BY r.inicio DESC`,
    [productorId, desde, hasta, pozoId, id]
  );
  return rows.map(r => ({ ...r, lotes: r.lotes || [] }));
}

async function tarifasDe(pozoIds, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT id, pozo_id, to_char(desde, 'YYYY-MM-DD') AS desde, precio_alta::float, precio_baja::float,
            alta_desde, alta_hasta
     FROM tarifas_riego WHERE pozo_id = ANY($1::int[]) ORDER BY desde`,
    [pozoIds]
  );
  return new Map(pozoIds.map(id => [id, rows.filter(t => t.pozo_id === id)]));
}

async function pozoPropio(id, productorId, cliente = db) {
  const { rows } = await cliente.query(
    'SELECT id, finca_id, bien_id, nombre, kw::float, caudal::float FROM pozos WHERE id = $1 AND productor_id = $2',
    [id, productorId]
  );
  if (!rows[0]) fallar('Pozo no encontrado', 404);
  return rows[0];
}

// Cuánto le toca a cada cuartel de una factura: según lo que costó regarlo en ese período. Si no se anotó
// ningún riego, por hectárea entre los cuarteles de la finca del pozo.
async function repartirFactura(productorId, { pozoId, desde, hasta, total }, cliente = db) {
  const pozo = await pozoPropio(pozoId, productorId, cliente);
  const riegos = await riegosDe(productorId, { desde, hasta, pozoId }, cliente);
  if (riegos.some(r => !r.fin)) fallar('Hay un riego en curso en ese período: terminalo primero', 409);
  const tarifas = (await tarifasDe([pozoId], cliente)).get(pozoId);
  const porLote = new Map();
  let kwhRegistrados = 0;
  for (const r of riegos) {
    const c = calcular(r, tarifas);
    kwhRegistrados += c.kwh;
    for (const p of partesDelRiego(r.lotes)) {
      porLote.set(p.loteId, (porLote.get(p.loteId) || 0) + (c.costo ?? c.kwh) * p.parte);
    }
  }
  let pesos = [...porLote].map(([id, area]) => ({ id, area })).sort((a, b) => a.id - b.id);
  const base = pesos.length ? 'riego' : 'superficie';
  if (!pesos.length) {
    const { rows } = await cliente.query('SELECT id, area FROM lotes WHERE finca_id = $1 AND activo ORDER BY id', [
      pozo.finca_id
    ]);
    if (!rows.length) fallar('No hay cuarteles para repartir la factura');
    pesos = rows;
  }
  const partes = repartir(total, pesos).filter(p => p.monto > 0);
  const { rows: nombres } = await cliente.query('SELECT id, nombre FROM lotes WHERE id = ANY($1::int[])', [
    partes.map(p => p.loteId)
  ]);
  return {
    base,
    kwhRegistrados: redondear(kwhRegistrados),
    partes: partes.map(p => ({ ...p, nombre: nombres.find(l => l.id === p.loteId).nombre }))
  };
}

// Guarda la factura y cómo se repartió. Va dentro de conBloqueo.
async function guardarFactura(cliente, productorId, f) {
  await pozoPropio(f.pozoId, productorId, cliente);
  const { rows: otra } = await cliente.query(
    `SELECT to_char(desde, 'DD/MM/YYYY') AS desde, to_char(hasta, 'DD/MM/YYYY') AS hasta
     FROM facturas_luz WHERE pozo_id = $1 AND desde <= $3 AND hasta >= $2 LIMIT 1`,
    [f.pozoId, f.desde, f.hasta]
  );
  if (otra[0]) fallar(`Ya hay una factura de ese pozo del ${otra[0].desde} al ${otra[0].hasta}`, 409);
  const { rows } = await cliente.query(
    `INSERT INTO facturas_luz (productor_id, pozo_id, desde, hasta, kwh, total, comprobante_id, creo_gastos)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [productorId, f.pozoId, f.desde, f.hasta, f.kwh, f.total, f.comprobanteId || null, f.creoGastos]
  );
  const porLote = new Map();
  for (const p of f.partes) porLote.set(p.loteId, (porLote.get(p.loteId) || 0) + p.monto);
  for (const [loteId, monto] of porLote) {
    await cliente.query('INSERT INTO factura_luz_lotes (factura_id, lote_id, monto) VALUES ($1, $2, $3)', [
      rows[0].id,
      loteId,
      redondear(monto)
    ]);
  }
  return rows[0].id;
}

async function facturasDe(productorId, { desde = null, hasta = null, id = null }) {
  const { rows } = await db.query(
    `SELECT f.id, f.pozo_id, to_char(f.desde, 'YYYY-MM-DD') AS desde, to_char(f.hasta, 'YYYY-MM-DD') AS hasta,
            f.kwh::float, f.total::float, f.comprobante_id, f.creo_gastos,
            (SELECT json_agg(json_build_object('loteId', l.id, 'nombre', l.nombre, 'monto', p.monto::float) ORDER BY l.id)
             FROM factura_luz_lotes p JOIN lotes l ON l.id = p.lote_id WHERE p.factura_id = f.id) AS partes
     FROM facturas_luz f
     WHERE f.productor_id = $1 AND ($2::date IS NULL OR f.desde >= $2) AND ($3::date IS NULL OR f.desde <= $3)
       AND ($4::int IS NULL OR f.id = $4)
     ORDER BY f.desde DESC`,
    [productorId, desde, hasta, id]
  );
  return rows.map(f => ({ ...f, partes: f.partes || [] }));
}

// Horas de bombeo desde el último service, para la fila `b` de bienes. Las del día del service no cuentan.
const HORAS_DE_USO = `(SELECT COALESCE(SUM(EXTRACT(EPOCH FROM r.fin - r.inicio)), 0) / 3600
   FROM riegos r JOIN pozos p ON p.id = r.pozo_id
   WHERE p.bien_id = b.id AND r.fin IS NOT NULL
     AND (b.ultimo_service IS NULL OR fecha_local(r.inicio) > b.ultimo_service))::float`;

// Compara el último riego medido con los anteriores. Con menos de 5 no hay contra qué comparar.
const ANTERIORES = 10;
const MINIMO_ANTERIORES = 5;
const SUBA = 1.15;
async function consumos(pozoIds) {
  const { rows } = await db.query(
    `SELECT pozo_id, kw::float FROM (
       SELECT pozo_id, (lectura_final - lectura_inicial) / (EXTRACT(EPOCH FROM fin - inicio) / 3600) AS kw,
              ROW_NUMBER() OVER (PARTITION BY pozo_id ORDER BY inicio DESC) AS orden
       FROM riegos WHERE pozo_id = ANY($1::int[]) AND fin IS NOT NULL AND lectura_inicial IS NOT NULL
         AND lectura_final IS NOT NULL) m
     WHERE orden <= $2 ORDER BY orden`,
    [pozoIds, ANTERIORES + 1]
  );
  return new Map(
    pozoIds.map(id => {
      const [ultimo, ...antes] = rows.filter(r => r.pozo_id === id).map(r => r.kw);
      if (antes.length < MINIMO_ANTERIORES) return [id, null];
      const promedio = antes.reduce((s, n) => s + n, 0) / antes.length;
      return [id, { ultimo: redondear(ultimo), promedio: redondear(promedio), alto: ultimo > promedio * SUBA }];
    })
  );
}

async function pozosDe(productorId) {
  const { rows } = await db.query(
    `SELECT p.id, p.finca_id, f.nombre AS finca, p.nombre, p.kw::float, p.caudal::float, p.perforacion, p.bien_id,
            b.nombre AS bomba, b.service_cada_horas, to_char(b.ultimo_service, 'YYYY-MM-DD') AS ultimo_service,
            CASE WHEN b.id IS NOT NULL THEN ${HORAS_DE_USO} END AS horas_uso,
            COALESCE((SELECT json_agg(json_build_object('id', m.id, 'fecha', m.fecha,
                               'nivel_parada', m.nivel_parada::float, 'nivel_andando', m.nivel_andando::float,
                               'caudal', m.caudal::float, 'amperes', m.amperes::float) ORDER BY m.fecha DESC, m.id DESC)
                      FROM mediciones_pozo m WHERE m.pozo_id = p.id), '[]') AS mediciones
     FROM pozos p JOIN fincas f ON f.id = p.finca_id LEFT JOIN bienes b ON b.id = p.bien_id
     WHERE p.productor_id = $1 ORDER BY p.id`,
    [productorId]
  );
  const ids = rows.map(p => p.id);
  const [tarifas, consumo] = await Promise.all([tarifasDe(ids), consumos(ids)]);
  return rows.map(p => ({ ...p, tarifas: tarifas.get(p.id), consumo: consumo.get(p.id) }));
}

// La temporada va del 1 de julio al 30 de junio.
function temporada(fecha = hoy()) {
  const anio = Number(fecha.slice(0, 4)) - (fecha.slice(5, 7) < '07' ? 1 : 0);
  return { desde: `${anio}-07-01`, hasta: `${anio + 1}-06-30` };
}

// Lo real es lo facturado; lo que todavía no tiene factura va estimado.
async function resumen(productorId, { desde, hasta }) {
  const [pozos, riegos, facturas] = await Promise.all([
    pozosDe(productorId),
    riegosDe(productorId, { desde, hasta }),
    facturasDe(productorId, { desde, hasta })
  ]);
  const { rows: abiertos } = await db.query('SELECT id FROM riegos WHERE productor_id = $1 AND fin IS NULL', [
    productorId
  ]);
  const enCurso = [];
  for (const { id } of abiertos) enCurso.push(...(await riegosDe(productorId, { id })));

  const { rows: lotes } = await db.query('SELECT id, nombre, area::float FROM lotes WHERE productor_id = $1', [
    productorId
  ]);
  const cuarteles = new Map(
    lotes.map(l => [
      l.id,
      { lote_id: l.id, nombre: l.nombre, area: l.area, horas: 0, kwh: 0, m3: 0, estimado: 0, facturado: 0 }
    ])
  );
  const terminados = riegos
    .filter(r => r.fin)
    .map(r => ({ ...r, ...calcular(r, pozos.find(p => p.id === r.pozo_id).tarifas) }));
  const usados = new Set();
  for (const r of terminados) {
    for (const p of partesDelRiego(r.lotes)) {
      const c = cuarteles.get(p.loteId);
      usados.add(p.loteId);
      c.horas += r.horas;
      c.kwh += r.kwh * p.parte;
      c.m3 += (r.m3 || 0) * p.parte;
      if (!r.factura_id) c.estimado += (r.costo || 0) * p.parte;
    }
  }
  for (const p of facturas.flatMap(f => f.partes)) {
    usados.add(p.loteId);
    cuarteles.get(p.loteId).facturado += p.monto;
  }
  return {
    desde,
    hasta,
    pozos,
    enCurso,
    riegos: terminados,
    facturas,
    cuarteles: [...cuarteles.values()].filter(c => usados.has(c.lote_id))
  };
}

module.exports = {
  HORAS_DE_USO,
  calcular,
  facturasDe,
  fechaLocal,
  guardarFactura,
  horasEnFranja,
  partesDelRiego,
  pozoPropio,
  pozosDe,
  repartirFactura,
  resumen,
  riegosDe,
  temporada
};
