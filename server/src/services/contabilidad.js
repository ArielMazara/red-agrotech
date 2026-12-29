// Libro diario. Con el mes abierto los asientos se calculan desde los movimientos; al cerrarlo se
// guardan. Las reglas están en docs/diseno/modulo-diario.md y en el ADR 0012.
const db = require('../db');
const { aCentavos, aPesos, fallar, periodoSiguiente } = require('./iva');
const { hoy } = require('./fechas');

const GRUPOS = { 1: 'activo', 2: 'pasivo', 3: 'patrimonio', 4: 'ingreso', 5: 'egreso' };

// [código, nombre, función]. Las que tienen función las usa la app: se renombran, no se desactivan.
const PLAN = [
  ['1.01', 'Caja', 'caja'],
  ['1.02', 'Banco', 'banco'],
  ['1.03', 'Cheques en cartera', 'cheques'],
  ['1.04', 'Deudores por ventas', 'deudores'],
  ['1.05', 'IVA crédito fiscal', 'iva_credito'],
  ['1.06', 'Percepciones y retenciones de IVA', 'iva_percepciones'],
  ['1.07', 'IVA saldo técnico a favor', 'iva_tecnico'],
  ['1.08', 'IVA de libre disponibilidad', 'iva_libre'],
  ['1.09', 'Inversiones', 'inversiones'],
  ['1.10', 'Maquinaria y rodados', null],
  ['2.01', 'Proveedores', 'proveedores'],
  ['2.02', 'IVA débito fiscal', 'iva_debito'],
  ['2.03', 'IVA a pagar', 'iva_pagar'],
  ['3.01', 'Capital', null],
  ['3.02', 'Retiros del titular', null],
  ['4.01', 'Venta de fruta', 'ventas'],
  ['4.02', 'Otros ingresos', null],
  ['4.03', 'Resultado de inversiones', 'res_inversiones'],
  ['5.01', 'Insumos', null],
  ['5.02', 'Combustibles', null],
  ['5.03', 'Mano de obra', null],
  ['5.04', 'Energía y riego', null],
  ['5.05', 'Repuestos y mantenimiento', null],
  ['5.06', 'Fletes', null],
  ['5.07', 'Impuestos y tasas', 'impuestos'],
  ['5.08', 'Gastos financieros', 'financieros'],
  ['5.99', 'Gastos a clasificar', 'a_clasificar']
];

// Vale el comienzo de la palabra: «fertiliz» sirve para fertilizante y fertilización.
const REGLAS = {
  2.03: ['pago iva', 'pago de iva'],
  5.01: [
    'fertiliz',
    'herbicid',
    'fungicid',
    'insecticid',
    'agroquimic',
    'agroinsumo',
    'insumo',
    'urea',
    'semilla',
    'plantin',
    'fitosanitari'
  ],
  5.02: ['gasoil', 'gas oil', 'nafta', 'combustible', 'diesel'],
  5.03: ['personal', 'jornal', 'cosecha', 'poda', 'raleo', 'sueldo', 'mano de obra', 'cuadrilla', 'tractorista'],
  5.04: ['luz', 'energia', 'electric', 'riego', 'pozo'],
  5.05: ['repuesto', 'taller', 'service', 'reparacion', 'mantenimiento', 'aceite', 'filtro', 'cubierta'],
  5.06: ['flete', 'transporte'],
  5.07: ['impuesto', 'tasa', 'inmobiliario', 'sellado', 'patente'],
  5.08: ['comision', 'interes', 'gasto bancario', 'gastos bancarios']
};

const sinTildes = t =>
  String(t)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// La regla con la palabra más larga gana: «repuesto de pozo» es un repuesto, no energía.
function cuentaPorPalabras(texto, reglas) {
  const buscado = ` ${sinTildes(texto).replace(/[^a-z0-9ñ]+/g, ' ')} `;
  let mejor = null;
  for (const r of reglas) {
    if (buscado.includes(` ${r.palabra}`) && (!mejor || r.palabra.length > mejor.palabra.length)) mejor = r;
  }
  return mejor && mejor.cuenta_id;
}

// ---------- Armado de los asientos (sin base de datos: importes en centavos) ----------

// Reparte un importe según los pesos; los centavos que sobran van a la última parte.
function prorratear(total, pesos) {
  const suma = pesos.reduce((s, p) => s + p, 0);
  let asignado = 0;
  return pesos.map((p, i) => {
    const parte = i === pesos.length - 1 ? total - asignado : Math.round((total * p) / suma);
    asignado += parte;
    return parte;
  });
}

// Junta los renglones de la misma cuenta y cuartel. Positivo va al debe; negativo, al haber.
function armarAsiento(datos, movimientos) {
  const porClave = new Map();
  for (const [cuentaId, importe, loteId = null] of movimientos) {
    const clave = `${cuentaId}|${loteId}`;
    const linea = porClave.get(clave) || { cuentaId, loteId, importe: 0 };
    linea.importe += importe;
    porClave.set(clave, linea);
  }
  const lineas = [...porClave.values()].filter(l => l.importe !== 0);
  if (lineas.reduce((s, l) => s + l.importe, 0) !== 0) {
    throw new Error(`Asiento desbalanceado: ${datos.origen} ${datos.origenId}`);
  }
  return {
    ...datos,
    lineas: [...lineas.filter(l => l.importe > 0), ...lineas.filter(l => l.importe < 0)].map(l => ({
      cuentaId: l.cuentaId,
      loteId: l.loteId,
      debe: Math.max(l.importe, 0),
      haber: Math.max(-l.importe, 0)
    }))
  };
}

function armarAsientos(fuentes, { cuentas, reglas, medioHabitual, inscripto }) {
  const f = Object.fromEntries(cuentas.filter(c => c.funcion).map(c => [c.funcion, c.id]));
  const pagoCon = medio => ((medio || medioHabitual) === 'efectivo' ? f.caja : f.banco);
  const cuentaDe = texto => cuentaPorPalabras(texto, reglas) || f.a_clasificar;
  const asientos = [];
  const sumar = (fecha, detalle, origen, origenId, movimientos) => {
    const asiento = armarAsiento({ fecha, detalle, origen, origenId }, movimientos);
    if (asiento.lineas.length) asientos.push(asiento);
  };

  const gastosDe = new Map();
  for (const g of fuentes.gastos) {
    if (g.comprobante_id) gastosDe.set(g.comprobante_id, [...(gastosDe.get(g.comprobante_id) || []), g]);
  }
  const yaPagados = new Set();

  for (const c of fuentes.comprobantes) {
    const signo = c.tipo.startsWith('NC') ? -1 : 1;
    const total = aCentavos(c.total);
    const otros = aCentavos(c.otros_tributos);
    const iva = inscripto ? aCentavos(c.iva_computable) : 0;
    const detalle = `${c.detalle}, ${c.razon_social}`;
    if (c.operacion === 'venta') {
      sumar(c.fecha, detalle, 'comprobante', c.id, [
        [f.deudores, signo * total],
        [c.cuenta_id || f.ventas, -signo * (total - iva - otros)],
        [f.iva_debito, -signo * iva],
        [f.impuestos, -signo * otros]
      ]);
      continue;
    }
    const percepcion = inscripto ? aCentavos(c.percepcion_iva) : 0;
    const unidos = gastosDe.get(c.id) || [];
    // El costo sigue el reparto por cuartel de sus gastos; sin gastos unidos, va en un solo renglón.
    const destinos = unidos.length
      ? unidos.map(g => [g.cuenta_id || c.cuenta_id || cuentaDe(g.concepto), g.lote_id, aCentavos(g.monto)])
      : [[c.cuenta_id || cuentaDe(c.detalle), null, 1]];
    const costo = prorratear(
      total - iva - percepcion - otros,
      destinos.map(d => d[2])
    );
    const movimientos = [
      ...destinos.map(([cuentaId, loteId], i) => [cuentaId, signo * costo[i], loteId]),
      [f.iva_credito, signo * iva],
      [f.iva_percepciones, signo * percepcion],
      [f.impuestos, signo * otros],
      [f.proveedores, -signo * total]
    ];
    // Lo que se pagó el mismo día va en el mismo asiento, sin pasar por Proveedores.
    for (const g of signo > 0 ? unidos : []) {
      if (g.fecha_pago !== c.fecha) continue;
      yaPagados.add(g.id);
      movimientos.push([f.proveedores, aCentavos(g.monto)], [pagoCon(g.medio_pago), -aCentavos(g.monto)]);
    }
    sumar(c.fecha, detalle, 'comprobante', c.id, movimientos);
  }

  for (const g of fuentes.gastos) {
    const monto = aCentavos(g.monto);
    const alContado = g.fecha_pago && !g.a_plazo;
    if (!g.comprobante_id) {
      sumar(g.fecha_gasto, g.concepto, 'gasto', g.id, [
        [g.cuenta_id || cuentaDe(g.concepto), monto, g.lote_id],
        [alContado ? pagoCon(g.medio_pago) : f.proveedores, -monto]
      ]);
    }
    if (g.fecha_pago && (g.comprobante_id || g.a_plazo) && !yaPagados.has(g.id)) {
      sumar(g.fecha_pago, `Pago: ${g.concepto}`, 'pago', g.id, [
        [f.proveedores, monto],
        [pagoCon(g.medio_pago), -monto]
      ]);
    }
  }

  for (const i of fuentes.ingresos) {
    const monto = aCentavos(i.monto);
    const costo = i.con_descuento ? aCentavos(i.costo_financiero) : 0;
    const esCheque = i.tipo === 'fisico' || i.tipo === 'echeq';
    let destino = i.tipo === 'contado' ? f.caja : f.banco;
    if (esCheque && !i.con_descuento) destino = f.cheques;
    const nombres = {
      contado: 'en efectivo',
      transferencia: 'por transferencia',
      fisico: 'con cheque',
      echeq: 'con eCheq'
    };
    sumar(i.fecha, `Cobro ${nombres[i.tipo]}${i.con_descuento ? ' descontado' : ''}`, 'ingreso', i.id, [
      [destino, monto - costo],
      [f.financieros, costo],
      i.comprobante_id ? [f.deudores, -monto] : [i.cuenta_id || f.ventas, -monto, i.lote_id]
    ]);
  }

  for (const c of fuentes.cheques) {
    sumar(c.fecha, `${c.tipo === 'echeq' ? 'eCheq' : 'Cheque'} cobrado`, 'cheque', c.id, [
      [f.banco, aCentavos(c.monto)],
      [f.cheques, -aCentavos(c.monto)]
    ]);
  }

  for (const r of inscripto ? fuentes.retenciones : []) {
    sumar(r.fecha, `Retención de IVA, ${r.agente}`, 'retencion', r.id, [
      [f.iva_percepciones, aCentavos(r.importe)],
      [f.deudores, -aCentavos(r.importe)]
    ]);
  }

  for (const v of fuentes.inversiones) {
    const monto = aCentavos(v.monto);
    if (v.venta) {
      const venta = aCentavos(v.monto_venta);
      sumar(v.fecha, `Venta de ${v.ticker}`, 'venta_inversion', v.id, [
        [f.banco, venta],
        [f.inversiones, -monto],
        [f.res_inversiones, monto - venta]
      ]);
    } else {
      sumar(v.fecha, `Compra de ${v.ticker}`, 'inversion', v.id, [
        [f.inversiones, monto],
        [f.banco, -monto]
      ]);
    }
  }

  // Al cerrar el IVA, sus cuentas se compensan y queda lo que se paga o el saldo a favor.
  for (const p of inscripto ? fuentes.periodosIva : []) {
    const c = campo => aCentavos(p[campo]);
    sumar(p.fecha, `Liquidación de IVA ${p.periodo.split('-').reverse().join('/')}`, 'iva', null, [
      [f.iva_debito, c('debito')],
      [f.iva_credito, -c('credito')],
      [f.iva_percepciones, -c('percepciones') - c('retenciones')],
      [f.iva_tecnico, c('saldo_tecnico') - c('saldo_tecnico_anterior')],
      [f.iva_libre, c('saldo_libre') - c('saldo_libre_anterior')],
      [f.iva_pagar, -c('a_pagar')]
    ]);
  }
  return asientos;
}

// El orden dentro de un mismo día: primero lo que origina la deuda, al final la liquidación.
const ORDEN = [
  'manual',
  'comprobante',
  'gasto',
  'pago',
  'ingreso',
  'cheque',
  'retencion',
  'inversion',
  'venta_inversion',
  'iva'
];
const ordenar = asientos =>
  asientos.sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      ORDEN.indexOf(a.origen) - ORDEN.indexOf(b.origen) ||
      (a.id || a.origenId || 0) - (b.id || b.origenId || 0)
  );

// ---------- Lectura de la base ----------
const primerDia = periodo => `${periodo}-01`;
const mesActual = () => hoy().slice(0, 7);

const TEXTO = "'YYYY-MM-DD'";
const PAGO = `CASE WHEN g.estado = 'pagado' THEN COALESCE(g.pagado_en, g.fecha, fecha_local(g.creado_en)) END`;
const GASTO = 'fecha_del_gasto(g.estado, g.fecha, g.pagado_en, g.creado_en)';
// Un comprobante registrado en un mes posterior al suyo se anota el primer día de ese mes.
const FECHA_COMPROBANTE = `GREATEST(c.fecha, (c.periodo || '-01')::date)`;

async function leerFuentes(productorId, desde, hasta, cliente) {
  // El rango va del primer día de `desde` al último de `hasta`, sin contar el día siguiente.
  const params = [productorId, primerDia(desde), primerDia(periodoSiguiente(hasta))];
  const pedir = async sql => (await cliente.query(sql, params)).rows;
  // De a una: dentro de una transacción todas comparten la misma conexión.
  const comprobantes = await pedir(
    `SELECT c.id, c.operacion, c.tipo, to_char(${FECHA_COMPROBANTE}, ${TEXTO}) AS fecha, c.razon_social, c.detalle,
            c.percepcion_iva, c.otros_tributos, c.total, c.cuenta_id,
            COALESCE((SELECT SUM(a.iva_computable) FROM comprobante_alicuotas a WHERE a.comprobante_id = c.id), 0)
              AS iva_computable
     FROM comprobantes c
     WHERE c.productor_id = $1 AND c.anulado_en IS NULL AND ${FECHA_COMPROBANTE} >= $2::date AND ${FECHA_COMPROBANTE} < $3::date`
  );
  // Los gastos unidos a un comprobante hacen falta aunque sean de otro mes, para repartir el costo.
  const gastos = await pedir(
    `SELECT g.id, g.lote_id, g.concepto, g.monto, g.medio_pago, g.cuenta_id, g.comprobante_id,
            (g.estado = 'programado' OR g.pagado_en IS NOT NULL) AS a_plazo,
            to_char(${GASTO}, ${TEXTO}) AS fecha_gasto, to_char(${PAGO}, ${TEXTO}) AS fecha_pago
     FROM gastos g LEFT JOIN comprobantes c ON c.id = g.comprobante_id
     WHERE g.productor_id = $1 AND ((${GASTO} >= $2::date AND ${GASTO} < $3::date)
        OR (${PAGO} >= $2::date AND ${PAGO} < $3::date)
        OR (${FECHA_COMPROBANTE} >= $2::date AND ${FECHA_COMPROBANTE} < $3::date))
     ORDER BY g.id`
  );
  const ingresos = await pedir(
    `SELECT id, lote_id, monto, tipo, con_descuento, costo_financiero, cuenta_id, comprobante_id,
            to_char(COALESCE(fecha, fecha_local(creado_en)), ${TEXTO}) AS fecha
     FROM ingresos WHERE productor_id = $1 AND estado = 'normal'
       AND COALESCE(fecha, fecha_local(creado_en)) >= $2::date AND COALESCE(fecha, fecha_local(creado_en)) < $3::date`
  );
  const cheques = await pedir(
    `SELECT id, tipo, monto, to_char(COALESCE(cobrado_en, fecha_cobro), ${TEXTO}) AS fecha FROM cheques_cartera
     WHERE productor_id = $1 AND estado = 'cobrado' AND ingreso_id IS NOT NULL
       AND COALESCE(cobrado_en, fecha_cobro) >= $2::date AND COALESCE(cobrado_en, fecha_cobro) < $3::date`
  );
  const retenciones = await pedir(
    `SELECT id, agente, importe, to_char(fecha, ${TEXTO}) AS fecha FROM retenciones_iva
     WHERE productor_id = $1 AND fecha >= $2::date AND fecha < $3::date`
  );
  const inversiones = await pedir(
    `SELECT id, ticker, monto, monto_venta, venta, to_char(dia, ${TEXTO}) AS fecha FROM (
       SELECT *, false AS venta, fecha_local(fecha) AS dia FROM inversiones
       UNION ALL SELECT *, true, fecha_local(fecha_venta) FROM inversiones WHERE estado = 'vendida') v
     WHERE productor_id = $1 AND dia >= $2::date AND dia < $3::date`
  );
  const periodosIva = await pedir(
    `SELECT *, to_char((periodo || '-01')::date + interval '1 month' - interval '1 day', ${TEXTO}) AS fecha
     FROM periodos_iva WHERE productor_id = $1 AND (periodo || '-01')::date >= $2::date
       AND (periodo || '-01')::date < $3::date`
  );
  return { comprobantes, gastos, ingresos, cheques, retenciones, inversiones, periodosIva };
}

// Asientos guardados: todos los de los meses cerrados y los manuales de los abiertos.
async function leerGuardados(productorId, desde, hasta, cliente) {
  const { rows } = await cliente.query(
    `SELECT a.id, a.numero, to_char(a.fecha, ${TEXTO}) AS fecha, a.detalle, a.origen, a.origen_id,
            (SELECT json_agg(json_build_object('cuentaId', l.cuenta_id, 'loteId', l.lote_id, 'debe', l.debe,
                                               'haber', l.haber) ORDER BY l.id)
             FROM lineas_asiento l WHERE l.asiento_id = a.id) AS lineas
     FROM asientos a WHERE a.productor_id = $1 AND a.periodo BETWEEN $2 AND $3`,
    [productorId, desde, hasta]
  );
  return rows.map(a => ({
    id: a.id,
    numero: a.numero,
    fecha: a.fecha,
    detalle: a.detalle,
    origen: a.origen,
    origenId: a.origen_id,
    lineas: a.lineas.map(l => ({ ...l, debe: aCentavos(l.debe), haber: aCentavos(l.haber) }))
  }));
}

async function leerContexto(productorId, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT c.periodo_inicial, c.medio_habitual, f.condicion, f.periodo_inicial AS iva_desde,
            (SELECT MAX(periodo) FROM periodos_contables p WHERE p.productor_id = c.productor_id) AS ultimo_cerrado,
            (SELECT MAX(numero) FROM asientos a WHERE a.productor_id = c.productor_id) AS ultimo_numero
     FROM config_contable c LEFT JOIN config_fiscal f ON f.productor_id = c.productor_id
     WHERE c.productor_id = $1`,
    [productorId]
  );
  if (!rows[0]) return null;
  const cuentas = await cliente.query(
    'SELECT id, codigo, nombre, funcion, activa FROM cuentas WHERE productor_id = $1 ORDER BY codigo',
    [productorId]
  );
  const reglas = await cliente.query('SELECT palabra, cuenta_id FROM reglas_cuenta WHERE productor_id = $1', [
    productorId
  ]);
  const c = rows[0];
  return {
    periodoInicial: c.periodo_inicial,
    medioHabitual: c.medio_habitual,
    ultimoCerrado: c.ultimo_cerrado,
    ultimoNumero: c.ultimo_numero || 0,
    // El primer mes que falta cerrar.
    siguiente: c.ultimo_cerrado ? periodoSiguiente(c.ultimo_cerrado) : c.periodo_inicial,
    // Sin datos fiscales cargados se toma como inscripto: el IVA queda a la vista en sus cuentas.
    inscripto: !c.condicion || c.condicion === 'responsable_inscripto',
    ivaDesde: c.condicion === 'responsable_inscripto' ? c.iva_desde : null,
    cuentas: cuentas.rows,
    reglas: reglas.rows
  };
}

async function exigirContexto(productorId, cliente = db) {
  const ctx = await leerContexto(productorId, cliente);
  if (!ctx) fallar('Primero elegí desde qué mes llevás la contabilidad', 409);
  return ctx;
}

// Todos los asientos entre dos meses, ordenados y numerados. Los de meses abiertos, con número provisorio.
async function asientosEntre(productorId, ctx, desde, hasta, cliente = db) {
  const guardados = await leerGuardados(productorId, ctx.periodoInicial, hasta, cliente);
  const abiertoDesde = ctx.siguiente;
  let calculados = [];
  if (hasta >= abiertoDesde) {
    const enRango = a => a.fecha >= primerDia(abiertoDesde) && a.fecha < primerDia(periodoSiguiente(hasta));
    calculados = armarAsientos(await leerFuentes(productorId, abiertoDesde, hasta, cliente), ctx).filter(enRango);
  }
  const cerrados = guardados.filter(a => a.numero).sort((a, b) => a.numero - b.numero);
  const abiertos = ordenar([...guardados.filter(a => !a.numero), ...calculados]);
  abiertos.forEach((a, i) => (a.numero = ctx.ultimoNumero + i + 1));
  return [...cerrados, ...abiertos].filter(a => a.fecha >= primerDia(desde));
}

const totales = asientos => {
  const t = { debe: 0, haber: 0 };
  for (const a of asientos) {
    for (const l of a.lineas) {
      t.debe += l.debe;
      t.haber += l.haber;
    }
  }
  return t;
};

// ---------- Puesta en marcha y cierre ----------
async function crearPlan(productorId, cliente) {
  for (const [codigo, nombre, funcion] of PLAN) {
    const { rows } = await cliente.query(
      'INSERT INTO cuentas (productor_id, codigo, nombre, funcion) VALUES ($1, $2, $3, $4) RETURNING id',
      [productorId, codigo, nombre, funcion]
    );
    for (const palabra of REGLAS[codigo] || []) {
      await cliente.query('INSERT INTO reglas_cuenta (productor_id, palabra, cuenta_id) VALUES ($1, $2, $3)', [
        productorId,
        palabra,
        rows[0].id
      ]);
    }
  }
}

async function guardarAsiento(productorId, asiento, cliente) {
  const { rows } = await cliente.query(
    `INSERT INTO asientos (productor_id, periodo, fecha, numero, detalle, origen, origen_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      productorId,
      asiento.fecha.slice(0, 7),
      asiento.fecha,
      asiento.numero || null,
      asiento.detalle.slice(0, 250),
      asiento.origen,
      asiento.origenId || null
    ]
  );
  await guardarLineas(rows[0].id, asiento.lineas, cliente);
  return rows[0].id;
}

const guardarLineas = (id, lineas, cliente) =>
  cliente.query(
    `INSERT INTO lineas_asiento (asiento_id, cuenta_id, lote_id, debe, haber)
     SELECT $1, * FROM unnest($2::int[], $3::int[], $4::numeric[], $5::numeric[])`,
    [
      id,
      lineas.map(l => l.cuentaId),
      lineas.map(l => l.loteId || null),
      lineas.map(l => aPesos(l.debe)),
      lineas.map(l => aPesos(l.haber))
    ]
  );

const sinClasificar = (asientos, ctx) => {
  const { id } = ctx.cuentas.find(c => c.funcion === 'a_clasificar');
  return asientos.filter(a => a.lineas.some(l => l.cuentaId === id));
};

const ivaSinCerrar = async (productorId, ctx, periodo, cliente = db) => {
  if (!ctx.ivaDesde || periodo < ctx.ivaDesde) return false;
  const { rows } = await cliente.query('SELECT 1 FROM periodos_iva WHERE productor_id = $1 AND periodo = $2', [
    productorId,
    periodo
  ]);
  return !rows.length;
};

async function cerrarMes(productorId, periodo, cliente) {
  const ctx = await exigirContexto(productorId, cliente);
  if (periodo > mesActual()) fallar('No se puede cerrar un mes que todavía no empezó');
  if (periodo < ctx.siguiente) fallar(`El mes contable ${periodo} ya está cerrado`, 409);
  if (periodo > ctx.siguiente) fallar(`Primero cerrá ${ctx.siguiente}`, 409);
  if (await ivaSinCerrar(productorId, ctx, periodo, cliente)) fallar(`Primero cerrá el IVA de ${periodo}`, 409);
  const asientos = await asientosEntre(productorId, ctx, periodo, periodo, cliente);
  const dudas = sinClasificar(asientos, ctx).length;
  if (dudas) fallar(`Hay ${dudas} ${dudas === 1 ? 'asiento' : 'asientos'} sin clasificar`, 409);
  for (const a of asientos) {
    if (a.id) await cliente.query('UPDATE asientos SET numero = $1 WHERE id = $2', [a.numero, a.id]);
    else await guardarAsiento(productorId, a, cliente);
  }
  await cliente.query('INSERT INTO periodos_contables (productor_id, periodo) VALUES ($1, $2)', [productorId, periodo]);
  return asientos.length;
}

async function reabrirMes(productorId, periodo, cliente) {
  const ctx = await exigirContexto(productorId, cliente);
  if (ctx.ultimoCerrado !== periodo) fallar('Solo se puede reabrir el último mes cerrado', 409);
  await cliente.query("DELETE FROM asientos WHERE productor_id = $1 AND periodo = $2 AND origen <> 'manual'", [
    productorId,
    periodo
  ]);
  await cliente.query('UPDATE asientos SET numero = NULL WHERE productor_id = $1 AND periodo = $2', [
    productorId,
    periodo
  ]);
  await cliente.query('DELETE FROM periodos_contables WHERE productor_id = $1 AND periodo = $2', [
    productorId,
    periodo
  ]);
}

function exigirMesAbierto(ctx, periodo) {
  if (periodo < ctx.periodoInicial) fallar(`La contabilidad empieza en ${ctx.periodoInicial}`);
  if (periodo < ctx.siguiente) fallar(`El mes contable ${periodo} está cerrado`, 409);
}

module.exports = {
  GRUPOS,
  sinTildes,
  cuentaPorPalabras,
  prorratear,
  armarAsientos,
  asientosEntre,
  exigirContexto,
  leerContexto,
  exigirMesAbierto,
  crearPlan,
  guardarAsiento,
  guardarLineas,
  sinClasificar,
  ivaSinCerrar,
  cerrarMes,
  reabrirMes,
  mesActual,
  totales
};
