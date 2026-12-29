// Cálculo del IVA. Las reglas están en docs/diseno/modulo-iva.md y en el ADR 0010.
// Es una estimación para el productor y su contador: no reemplaza la declaración jurada.
const db = require('../db');

const ALICUOTAS = [0, 2.5, 5, 10.5, 21, 27];
const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;

// Los importes se suman en centavos enteros: con decimales flotantes, 0.1 + 0.2 no da 0.3.
const aCentavos = n => Math.round(Number(n) * 100);
const aPesos = c => c / 100;

// IVA de un neto, redondeado a dos decimales. La alícuota va en décimas (10,5 % = 105) para no perder exactitud.
const ivaDe = (netoCentavos, alicuota) => Math.round((netoCentavos * Math.round(alicuota * 10)) / 1000);

function periodoSiguiente(periodo, pasos = 1) {
  const [anio, mes] = periodo.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1 + pasos, 1)).toISOString().slice(0, 7);
}

// Todo en centavos. Los dos saldos a favor van separados porque no se usan igual: el técnico solo
// descuenta débito fiscal; el de libre disponibilidad nace de percepciones y retenciones.
function calcularPosicion({ debito, credito, percepciones, retenciones, tecnicoAnterior, libreAnterior }) {
  const tecnico = debito - credito - tecnicoAnterior;
  const determinado = Math.max(tecnico, 0);
  const saldo = determinado - percepciones - retenciones - libreAnterior;
  return {
    debito,
    credito,
    saldoTecnicoAnterior: tecnicoAnterior,
    determinado,
    percepciones,
    retenciones,
    saldoLibreAnterior: libreAnterior,
    aPagar: Math.max(saldo, 0),
    saldoTecnico: Math.max(-tecnico, 0),
    saldoLibre: Math.max(-saldo, 0)
  };
}

const enPesos = posicion => Object.fromEntries(Object.entries(posicion).map(([k, v]) => [k, aPesos(v)]));

// Totales por mes. Las notas de crédito restan del lado al que pertenecen.
async function movimientos(productorId, desde, hasta, cliente = db) {
  const { rows } = await cliente.query(
    `WITH c AS (
       SELECT id, periodo, operacion, percepcion_iva, CASE WHEN tipo LIKE 'NC%' THEN -1 ELSE 1 END AS signo
       FROM comprobantes
       WHERE productor_id = $1 AND anulado_en IS NULL AND periodo BETWEEN $2 AND $3
     ), partes AS (
       SELECT c.periodo, CASE WHEN c.operacion = 'venta' THEN c.signo * a.iva_computable ELSE 0 END AS debito,
              CASE WHEN c.operacion = 'compra' THEN c.signo * a.iva_computable ELSE 0 END AS credito,
              0 AS percepciones, 0 AS retenciones
       FROM c JOIN comprobante_alicuotas a ON a.comprobante_id = c.id
       UNION ALL
       SELECT periodo, 0, 0, signo * percepcion_iva, 0 FROM c
       UNION ALL
       SELECT periodo, 0, 0, 0, importe FROM retenciones_iva
       WHERE productor_id = $1 AND periodo BETWEEN $2 AND $3
     )
     SELECT periodo, SUM(debito) AS debito, SUM(credito) AS credito, SUM(percepciones) AS percepciones,
            SUM(retenciones) AS retenciones
     FROM partes GROUP BY periodo`,
    [productorId, desde, hasta]
  );
  return new Map(
    rows.map(r => [
      r.periodo,
      {
        debito: aCentavos(r.debito),
        credito: aCentavos(r.credito),
        percepciones: aCentavos(r.percepciones),
        retenciones: aCentavos(r.retenciones)
      }
    ])
  );
}

const SIN_MOVIMIENTOS = { debito: 0, credito: 0, percepciones: 0, retenciones: 0 };

const desdeCierre = f => ({
  debito: aCentavos(f.debito),
  credito: aCentavos(f.credito),
  saldoTecnicoAnterior: aCentavos(f.saldo_tecnico_anterior),
  determinado: Math.max(aCentavos(f.debito) - aCentavos(f.credito) - aCentavos(f.saldo_tecnico_anterior), 0),
  percepciones: aCentavos(f.percepciones),
  retenciones: aCentavos(f.retenciones),
  saldoLibreAnterior: aCentavos(f.saldo_libre_anterior),
  aPagar: aCentavos(f.a_pagar),
  saldoTecnico: aCentavos(f.saldo_tecnico),
  saldoLibre: aCentavos(f.saldo_libre)
});

// Posición de un mes. Los saldos se arrastran desde el último mes cerrado (o desde los saldos iniciales).
// `abiertosAntes` son los meses anteriores con movimientos que todavía no se cerraron.
async function posicionDelPeriodo(productorId, config, periodo, cliente = db) {
  const { rows: cierres } = await cliente.query(
    'SELECT * FROM periodos_iva WHERE productor_id = $1 AND periodo <= $2 ORDER BY periodo DESC LIMIT 1',
    [productorId, periodo]
  );
  const cierre = cierres[0];
  if (cierre && cierre.periodo === periodo) {
    return { posicion: desdeCierre(cierre), cerradoEn: cierre.cerrado_en, abiertosAntes: [] };
  }

  let actual = cierre ? periodoSiguiente(cierre.periodo) : config.periodo_inicial;
  let tecnicoAnterior = aCentavos(cierre ? cierre.saldo_tecnico : config.saldo_tecnico_inicial);
  let libreAnterior = aCentavos(cierre ? cierre.saldo_libre : config.saldo_libre_inicial);
  const porMes = await movimientos(productorId, actual, periodo, cliente);
  const abiertosAntes = [];
  for (;;) {
    const posicion = calcularPosicion({
      ...(porMes.get(actual) || SIN_MOVIMIENTOS),
      tecnicoAnterior,
      libreAnterior
    });
    if (actual >= periodo) return { posicion, cerradoEn: null, abiertosAntes };
    if (porMes.has(actual)) abiertosAntes.push(actual);
    tecnicoAnterior = posicion.saldoTecnico;
    libreAnterior = posicion.saldoLibre;
    actual = periodoSiguiente(actual);
  }
}

// Mismo productor, una operación a la vez: así no se cierra un mes mientras entra un comprobante.
async function conBloqueo(productorId, tarea) {
  const cliente = await db.pool.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query('SELECT 1 FROM productores WHERE id = $1 FOR UPDATE', [productorId]);
    const resultado = await tarea(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
}

const fallar = (mensaje, status = 400) => {
  throw Object.assign(new Error(mensaje), { status });
};

// Un mes cerrado, o anterior a uno cerrado, ya no cambia: movería saldos que el contador revisó.
async function exigirAbierto(productorId, periodo, cliente) {
  const { rows } = await cliente.query('SELECT 1 FROM periodos_iva WHERE productor_id = $1 AND periodo >= $2 LIMIT 1', [
    productorId,
    periodo
  ]);
  if (rows.length) fallar(`El período ${periodo} está cerrado`, 409);
  await exigirContableAbierto(productorId, periodo, cliente);
}

// Los asientos de un mes contable cerrado ya se guardaron: lo que los origina tampoco cambia.
async function exigirContableAbierto(productorId, periodo, cliente) {
  const { rows } = await cliente.query('SELECT 1 FROM periodos_contables WHERE productor_id = $1 AND periodo = $2', [
    productorId,
    periodo
  ]);
  if (rows.length) fallar(`El mes contable ${periodo} está cerrado: reabrilo primero en Contabilidad`, 409);
}

module.exports = {
  ALICUOTAS,
  PERIODO,
  aCentavos,
  aPesos,
  ivaDe,
  periodoSiguiente,
  calcularPosicion,
  enPesos,
  movimientos,
  posicionDelPeriodo,
  conBloqueo,
  exigirAbierto,
  exigirContableAbierto,
  fallar
};
