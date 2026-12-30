// Combustible: consumo de cada vehículo, costo por cuartel, control del tanque y reparto de la compra.
const db = require('../db');
const { fallar } = require('./errores');
const { hoy, fechaCorta } = require('./fechas');
const gps = require('./gps');
const { notificarN8N } = require('./n8n');
const { redondear, repartir } = require('./repartoGastos');
const { partesDelRiego: partesPorHectarea } = require('./riego');

// Lo habitual es el valor del medio de las últimas mediciones: el promedio se corre con un consumo raro.
const ANTERIORES = 5;
const MINIMO_ANTERIORES = 3;
const DESVIO = 0.2;
const PARTE_FALTANTE = 0.03;
const DIAS_AVISO = 30;
const KM_QUIETO = 1;

function delMedio(valores) {
  const v = [...valores].sort((a, b) => a - b);
  const mitad = Math.floor(v.length / 2);
  return v.length % 2 ? v[mitad] : (v[mitad - 1] + v[mitad]) / 2;
}

// Consumo entre dos cargas con tanque lleno y lectura: litros por hora o cada 100 km. Las cargas del medio,
// parciales o sin lectura, se suman. `cargas` son las de un vehículo, en orden. `siguiente` es contra qué se va a
// medir la próxima.
function medir(cargas, mide) {
  const mediciones = new Map();
  const anteriores = [];
  let base = null;
  let litros = 0;
  const habitual = () => {
    const ultimas = anteriores.slice(-ANTERIORES);
    return ultimas.length >= MINIMO_ANTERIORES ? delMedio(ultimas) : null;
  };
  for (const c of cargas) {
    if (c.reinicia) base = null;
    litros += c.litros;
    if (!c.lleno || c.lectura === null) continue;
    const uso = base === null ? 0 : c.lectura - base;
    if (uso > 0) {
      const consumo = (litros / uso) * (mide === 'km' ? 100 : 1);
      const antes = habitual();
      const desvio = antes === null ? null : consumo / antes - 1;
      // El margen es para que 20 % justo no salte por un redondeo.
      mediciones.set(c.id, { consumo, habitual: antes, desvio, raro: Math.abs(desvio) > DESVIO + 1e-9, litros, uso });
      anteriores.push(consumo);
    }
    base = c.lectura;
    litros = 0;
  }
  return { mediciones, siguiente: { lectura: base, litros, habitual: habitual() } };
}

// Lo que mide cada vehículo si no se eligió otra cosa. Para la fila `b` de bienes.
const MIDE = "COALESCE(b.mide_uso, CASE b.tipo WHEN 'vehiculo' THEN 'km' ELSE 'horas' END)";

// El costo de una carga del tanque sale de la última compra con precio hasta ese día; si es anterior a
// todas, de la primera. No se guarda: corregir una compra corrige sus cargas.
async function cargasDe(productorId, { bienId = null, id = null } = {}, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT c.id, c.bien_id, b.nombre AS vehiculo, ${MIDE} AS mide, b.capacidad_tanque::float,
            to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.litros::float, c.insumo_id, c.lectura::float, c.origen_lectura,
            c.lleno, c.reinicia, c.cargada_por, c.creo_gastos, c.avisado, c.notas,
            CASE WHEN c.insumo_id IS NULL THEN c.importe ELSE ROUND(c.litros * p.precio, 2) END::float AS costo,
            COALESCE((SELECT json_agg(json_build_object('loteId', l.id, 'nombre', l.nombre,
                                                        'superficie', cl.superficie::float) ORDER BY l.id)
                      FROM carga_combustible_lotes cl JOIN lotes l ON l.id = cl.lote_id
                      WHERE cl.carga_id = c.id), '[]') AS lotes
     FROM cargas_combustible c JOIN bienes b ON b.id = c.bien_id
     LEFT JOIN LATERAL (
       SELECT precio_unitario AS precio FROM movimientos_stock m
       WHERE m.insumo_id = c.insumo_id AND m.tipo = 'compra' AND m.precio_unitario IS NOT NULL
       ORDER BY m.fecha > c.fecha, CASE WHEN m.fecha <= c.fecha THEN m.fecha END DESC, m.fecha, m.id DESC LIMIT 1
     ) p ON true
     WHERE c.productor_id = $1 AND ($2::int IS NULL OR c.bien_id = $2) AND ($3::int IS NULL OR c.id = $3)
     ORDER BY c.fecha, c.reinicia, c.lectura NULLS LAST, c.id`,
    [productorId, bienId, id]
  );
  return rows;
}

// Agrega a cada carga su medición. Necesita todas las cargas del vehículo, no solo las del período.
function conMedicion(cargas) {
  const medidas = new Map();
  for (const bienId of new Set(cargas.map(c => c.bien_id))) {
    const suyas = cargas.filter(c => c.bien_id === bienId);
    for (const [id, m] of medir(suyas, suyas[0].mide).mediciones) medidas.set(id, m);
  }
  return cargas.map(c => ({ ...c, medicion: medidas.get(c.id) || null }));
}

// Marca las cargas en las que el GPS dice que el vehículo casi no se movió desde la anterior. Los dos días
// extremos cuentan enteros, porque de una carga no se sabe la hora: ante la duda, no marca.
async function conGps(productorId, cargas) {
  const pares = cargas.map((c, i) => [c, cargas.slice(0, i).findLast(a => a.bien_id === c.bien_id)]);
  const { rows } = await db.query('SELECT bien_id FROM equipos_gps WHERE productor_id = $1 AND bien_id IS NOT NULL', [
    productorId
  ]);
  const equipados = rows.map(e => e.bien_id);
  const conEquipo = pares.filter(([c, anterior]) => anterior && equipados.includes(c.bien_id));
  const dias = conEquipo.length
    ? await gps.uso(productorId, { desde: conEquipo.map(([, a]) => a.fecha).sort()[0], hasta: cargas.at(-1).fecha })
    : [];
  const quietas = new Set();
  for (const [c, anterior] of conEquipo) {
    const suyos = dias.filter(d => d.bien_id === c.bien_id);
    const t = gps.trabajo(suyos, { desde: anterior.fecha, hasta: c.fecha });
    if (t.completo && t.km < KM_QUIETO) quietas.add(c.id);
  }
  return cargas.map(c => ({ ...c, sin_movimiento: quietas.has(c.id) }));
}

// ---------- Compra para el tanque ----------
// Cómo quedan sus gastos según las cargas hechas desde esa compra hasta la siguiente.
async function repartoDeCompra(productorId, id, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT m.id, m.insumo_id, to_char(m.fecha, 'YYYY-MM-DD') AS fecha, m.cantidad::float AS litros,
            (SELECT to_char(MIN(s.fecha), 'YYYY-MM-DD') FROM movimientos_stock s
             WHERE s.insumo_id = m.insumo_id AND s.tipo = 'compra' AND s.fecha > m.fecha) AS siguiente
     FROM movimientos_stock m JOIN insumos i ON i.id = m.insumo_id
     WHERE m.id = $1 AND m.productor_id = $2 AND m.tipo = 'compra' AND i.categoria = 'combustible'`,
    [id, productorId]
  );
  const compra = rows[0];
  if (!compra) fallar('Compra no encontrada', 404);
  const { rows: gastos } = await cliente.query(
    `SELECT g.id, g.lote_id, l.nombre, g.monto::float FROM gastos g JOIN lotes l ON l.id = g.lote_id
     WHERE g.movimiento_stock_id = $1 AND g.productor_id = $2 ORDER BY g.id`,
    [id, productorId]
  );
  const { rows: cargas } = await cliente.query(
    `SELECT c.litros::float, json_agg(json_build_object('loteId', cl.lote_id, 'superficie', cl.superficie::float)) AS lotes
     FROM cargas_combustible c JOIN carga_combustible_lotes cl ON cl.carga_id = c.id
     WHERE c.insumo_id = $1 AND c.fecha >= $2 AND ($3::date IS NULL OR c.fecha < $3) GROUP BY c.id`,
    [compra.insumo_id, compra.fecha, compra.siguiente]
  );
  const litros = new Map();
  for (const c of cargas) {
    for (const p of partesPorHectarea(c.lotes)) {
      litros.set(p.loteId, (litros.get(p.loteId) || 0) + c.litros * p.parte);
    }
  }
  const total = redondear(gastos.reduce((s, g) => s + g.monto, 0));
  const pesos = [...litros].map(([lote, area]) => ({ id: lote, area })).sort((a, b) => a.id - b.id);
  const partes = pesos.length && total ? repartir(total, pesos).filter(p => p.monto > 0) : [];
  const { rows: nombres } = await cliente.query('SELECT id, nombre FROM lotes WHERE id = ANY($1::int[])', [
    partes.map(p => p.loteId)
  ]);
  const actuales = new Map();
  for (const g of gastos) actuales.set(g.lote_id, redondear((actuales.get(g.lote_id) || 0) + g.monto));
  return {
    id: compra.id,
    insumo_id: compra.insumo_id,
    fecha: compra.fecha,
    litros: compra.litros,
    total,
    actual: [...actuales].map(([loteId, monto]) => ({
      loteId,
      monto,
      nombre: gastos.find(g => g.lote_id === loteId).nombre
    })),
    segunUso: partes.map(p => ({ ...p, nombre: nombres.find(l => l.id === p.loteId).nombre })),
    repartida:
      partes.length > 0 && partes.length === actuales.size && partes.every(p => actuales.get(p.loteId) === p.monto)
  };
}

// Deja un gasto por parte. Reusa los que hay, así conservan su pago, su comprobante y sus documentos.
async function acomodarGastos(cliente, ids, partes) {
  const { rows } = await cliente.query(
    `SELECT id, lote_id, estado, to_char(pagado_en, 'YYYY-MM-DD') AS pagado_en, medio_pago FROM gastos
     WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
    [ids]
  );
  if (new Set(rows.map(g => [g.estado, g.pagado_en, g.medio_pago].join())).size > 1) {
    fallar('Sus gastos se pagaron de distinta forma: dejalos iguales en Gastos y probá de nuevo', 409);
  }
  const [modelo] = rows;
  const libres = [...rows];
  const propios = partes.map(p => {
    const i = libres.findIndex(g => g.lote_id === p.loteId);
    return i < 0 ? null : libres.splice(i, 1)[0];
  });
  for (const [i, p] of partes.entries()) {
    const gasto = propios[i] || libres.shift();
    if (gasto) {
      await cliente.query('UPDATE gastos SET lote_id = $1, monto = $2 WHERE id = $3', [p.loteId, p.monto, gasto.id]);
    } else {
      await cliente.query(
        `INSERT INTO gastos SELECT (jsonb_populate_record(g, jsonb_build_object(
           'id', nextval('gastos_id_seq'), 'lote_id', $2::int, 'monto', $3::numeric))).* FROM gastos g WHERE g.id = $1`,
        [modelo.id, p.loteId, p.monto]
      );
    }
  }
  if (!libres.length) return;
  const sobran = libres.map(g => g.id);
  const queda = rows.find(g => !sobran.includes(g.id)).id;
  await cliente.query('UPDATE documentos SET gasto_id = $1 WHERE gasto_id = ANY($2::int[])', [queda, sobran]);
  await cliente.query('DELETE FROM gastos WHERE id = ANY($1::int[])', [sobran]);
}

// ---------- Tanque ----------
async function tanquesDe(productorId) {
  const { rows } = await db.query(
    `SELECT i.id, i.nombre, i.capacidad::float, i.stock_minimo::float,
            COALESCE((SELECT SUM(cantidad) FROM movimientos_stock WHERE insumo_id = i.id), 0)::float AS stock,
            (SELECT json_build_object('fecha', c.fecha, 'precio', c.precio_unitario::float) FROM movimientos_stock c
             WHERE c.insumo_id = i.id AND c.tipo = 'compra' AND c.precio_unitario IS NOT NULL
             ORDER BY c.fecha DESC, c.id DESC LIMIT 1) AS ultima_compra
     FROM insumos i
     WHERE i.productor_id = $1 AND i.activo AND i.categoria = 'combustible' AND i.unidad = 'l' ORDER BY i.id`,
    [productorId]
  );
  // Lo que faltaba en la última medición, contra lo que se usó desde la anterior.
  for (const t of rows) {
    const { rows: medidas } = await db.query(
      `SELECT id, to_char(fecha, 'YYYY-MM-DD') AS fecha, cantidad::float FROM movimientos_stock
       WHERE insumo_id = $1 AND tipo = 'ajuste' ORDER BY id DESC LIMIT 2`,
      [t.id]
    );
    const [ultima, anterior] = medidas;
    t.faltante = null;
    if (!ultima || ultima.cantidad >= 0) continue;
    const { rows: usos } = await db.query(
      `SELECT COALESCE(-SUM(cantidad), 0)::float AS litros FROM movimientos_stock
       WHERE insumo_id = $1 AND tipo = 'uso' AND id > $2 AND id < $3`,
      [t.id, anterior ? anterior.id : 0, ultima.id]
    );
    if (-ultima.cantidad > usos[0].litros * PARTE_FALTANTE) {
      t.faltante = { fecha: ultima.fecha, litros: -ultima.cantidad };
    }
  }
  return rows;
}

async function vehiculosDe(productorId) {
  const { rows } = await db.query(
    `SELECT b.id, b.nombre, b.tipo, b.estado, b.finca_id, ${MIDE} AS mide, b.capacidad_tanque::float,
            EXISTS (SELECT 1 FROM equipos_gps e WHERE e.bien_id = b.id) AS con_gps
     FROM bienes b
     WHERE b.productor_id = $1 AND (b.tipo IN ('tractor', 'vehiculo') OR b.mide_uso IS NOT NULL
       OR EXISTS (SELECT 1 FROM cargas_combustible c WHERE c.bien_id = b.id))
     ORDER BY b.nombre`,
    [productorId]
  );
  return rows;
}

const mesActual = () => {
  const [anio, mes] = hoy().split('-').map(Number);
  return {
    desde: `${hoy().slice(0, 7)}-01`,
    hasta: new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10)
  };
};

async function resumen(productorId, { desde, hasta }) {
  const [tanques, vehiculos, todas] = await Promise.all([
    tanquesDe(productorId),
    vehiculosDe(productorId),
    cargasDe(productorId).then(cargas => conGps(productorId, conMedicion(cargas)))
  ]);
  const cargas = todas.filter(c => c.fecha >= desde && c.fecha <= hasta);
  const { rows: lotes } = await db.query('SELECT id, nombre, area::float FROM lotes WHERE productor_id = $1', [
    productorId
  ]);
  const cuarteles = new Map();
  for (const c of cargas) {
    for (const p of partesPorHectarea(c.lotes)) {
      const lote = lotes.find(l => l.id === p.loteId);
      if (!cuarteles.has(p.loteId)) {
        cuarteles.set(p.loteId, { lote_id: p.loteId, nombre: lote.nombre, area: lote.area, litros: 0, costo: 0 });
      }
      const cuartel = cuarteles.get(p.loteId);
      cuartel.litros += c.litros * p.parte;
      cuartel.costo += (c.costo || 0) * p.parte;
    }
  }
  const { rows: compradas } = await db.query(
    `SELECT m.id FROM movimientos_stock m JOIN insumos i ON i.id = m.insumo_id
     WHERE m.productor_id = $1 AND m.tipo = 'compra' AND i.categoria = 'combustible' AND i.unidad = 'l'
       AND m.fecha BETWEEN $2 AND $3 ORDER BY m.fecha DESC, m.id DESC`,
    [productorId, desde, hasta]
  );
  const compras = [];
  for (const { id } of compradas) compras.push(await repartoDeCompra(productorId, id));

  return {
    desde,
    hasta,
    tanques,
    vehiculos: vehiculos.map(v => {
      const suyas = todas.filter(c => c.bien_id === v.id);
      return {
        ...v,
        litros: cargas.filter(c => c.bien_id === v.id).reduce((s, c) => s + c.litros, 0),
        costo: cargas.filter(c => c.bien_id === v.id).reduce((s, c) => s + (c.costo || 0), 0),
        ultima_lectura: suyas.filter(c => c.lectura !== null).at(-1)?.lectura ?? null,
        ultima_fecha: suyas.at(-1)?.fecha ?? null,
        ultima_medicion: suyas.filter(c => c.medicion).at(-1)?.medicion ?? null,
        siguiente: medir(suyas, v.mide).siguiente
      };
    }),
    cargas: cargas.reverse(),
    cuarteles: [...cuarteles.values()].sort((a, b) => a.lote_id - b.lote_id),
    compras
  };
}

// ---------- Aviso ----------
const numero = n => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });

// Avisa una vez por carga. Las viejas no: cargar el historial no manda una lluvia de mensajes.
async function avisarConsumos(productorId) {
  const desde = new Date(Date.parse(hoy()) - DIAS_AVISO * 86400000).toISOString().slice(0, 10);
  const cargas = (await conGps(productorId, conMedicion(await cargasDe(productorId)))).filter(
    c => !c.avisado && c.fecha >= desde
  );
  for (const c of cargas.filter(x => x.sin_movimiento)) {
    const envio = await notificarN8N(productorId, 'consumo_combustible', {
      vehiculo: c.vehiculo,
      fecha: c.fecha,
      texto: `${c.vehiculo}: se cargaron ${numero(c.litros)} litros el ${fechaCorta(c.fecha)}, pero según el GPS casi no se movió desde la carga anterior.`
    });
    if (envio && envio.success) await db.query('UPDATE cargas_combustible SET avisado = true WHERE id = $1', [c.id]);
  }
  const raras = cargas.filter(c => c.medicion && c.medicion.raro && !c.sin_movimiento);
  for (const c of raras) {
    const { consumo, habitual, desvio } = c.medicion;
    const unidad = c.mide === 'km' ? 'litros cada 100 km' : 'litros por hora';
    const porcentaje = Math.round(Math.abs(desvio) * 100);
    const envio = await notificarN8N(productorId, 'consumo_combustible', {
      vehiculo: c.vehiculo,
      fecha: c.fecha,
      consumo: redondear(consumo),
      habitual: redondear(habitual),
      unidad,
      texto: `${c.vehiculo}: consumió ${porcentaje} % ${desvio > 0 ? 'más' : 'menos'} de lo habitual en la carga del ${fechaCorta(c.fecha)}. Fueron ${numero(consumo)} ${unidad} y lo habitual es ${numero(habitual)}.`
    });
    if (envio && envio.success) await db.query('UPDATE cargas_combustible SET avisado = true WHERE id = $1', [c.id]);
  }
}

// Si N8N falla, la carga queda guardada igual y se avisa con la próxima.
async function avisarConsumosSinFallar(productorId) {
  try {
    await avisarConsumos(productorId);
  } catch (err) {
    console.error('[combustible] No se pudo avisar un consumo:', err.message);
  }
}

module.exports = {
  acomodarGastos,
  avisarConsumosSinFallar,
  cargasDe,
  conMedicion,
  medir,
  mesActual,
  partesPorHectarea,
  repartoDeCompra,
  resumen
};
