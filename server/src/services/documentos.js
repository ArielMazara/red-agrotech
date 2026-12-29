// Reglas de los documentos: qué archivo se acepta, a qué movimiento se une y cuándo no se puede borrar.
const db = require('../db');
const { errorFecha, errorOpcion, esIdValido, normalizarCuit } = require('./validar');
const { fallar } = require('./iva');
const { textoObligatorio } = require('./comprobantes');

const TIPOS = ['factura', 'remito', 'dtv', 'certificado', 'contrato', 'extracto', 'otro'];
const MAXIMO = 10 * 1024 * 1024;
const LIMITE = 300 * 1024 * 1024;
const EXTENSIONES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};
const TABLAS = {
  comprobante: 'comprobantes',
  gasto: 'gastos',
  ingreso: 'ingresos',
  envio: 'envios',
  certificacion: 'certificaciones'
};

// El formato sale de los primeros bytes: el nombre y lo que dice el navegador se pueden falsear.
function formatoDe(b) {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function leerArchivo(base64) {
  if (!base64 || typeof base64 !== 'string') fallar('Falta el archivo');
  const contenido = Buffer.from(base64, 'base64');
  if (!contenido.length) fallar('El archivo está vacío');
  if (contenido.length > MAXIMO) fallar('El archivo pesa más de 10 MB', 413);
  const formato = formatoDe(contenido);
  if (!formato) fallar('Tiene que ser una foto (JPG, PNG o WebP) o un PDF');
  return { contenido, formato };
}

function leerVinculo(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || !Object.hasOwn(TABLAS, v.tipo) || !esIdValido(v.id))
    fallar('El movimiento no es válido');
  return { tipo: v.tipo, id: Number(v.id) };
}

function leerDatos(body) {
  const error = errorOpcion(body.tipo, TIPOS, 'tipo') || (body.fecha ? errorFecha(body.fecha) : 'Falta la fecha');
  if (error) fallar(error);
  const opcional = (valor, max, campo) =>
    valor === undefined || valor === null || valor === '' ? null : textoObligatorio(valor, max, campo);
  const cuit = body.cuit ? normalizarCuit(body.cuit) : null;
  if (body.cuit && !cuit) fallar('El CUIT no es válido');
  return {
    tipo: body.tipo,
    fecha: String(body.fecha).slice(0, 10),
    cuit,
    nombre: textoObligatorio(body.nombre, 120, 'nombre'),
    detalle: opcional(body.detalle, 160, 'detalle'),
    vinculo: leerVinculo(body.vinculo)
  };
}

// Devuelve a qué movimiento se une. Un gasto o un ingreso con comprobante se une al comprobante:
// así una factura repartida en varios cuarteles lleva su archivo una sola vez.
async function resolverVinculo(vinculo, productorId, cliente) {
  if (!vinculo) return null;
  const conComprobante = ['gasto', 'ingreso'].includes(vinculo.tipo);
  const { rows } = await cliente.query(
    `SELECT id${conComprobante ? ', comprobante_id' : ''} FROM ${TABLAS[vinculo.tipo]} WHERE id = $1 AND productor_id = $2`,
    [vinculo.id, productorId]
  );
  if (!rows.length) fallar('El movimiento no existe', 404);
  return rows[0].comprobante_id ? { tipo: 'comprobante', id: rows[0].comprobante_id } : vinculo;
}

const columnas = v => Object.keys(TABLAS).map(tipo => (v && v.tipo === tipo ? v.id : null));

// Los movimientos que pueden llevar documentos, con la misma forma para todos.
const MOVIMIENTOS = `
  SELECT 'comprobante' AS tipo, id, operacion AS clase, razon_social AS nombre, cuit, detalle, fecha, total AS importe,
         anulado_en IS NULL AS vigente
  FROM comprobantes WHERE productor_id = $1
  UNION ALL
  SELECT 'gasto', id, NULL, NULL, NULL, concepto, COALESCE(fecha, fecha_local(creado_en)), monto, comprobante_id IS NULL
  FROM gastos WHERE productor_id = $1
  UNION ALL
  SELECT 'ingreso', id, NULL, NULL, NULL, NULL, COALESCE(fecha, fecha_local(creado_en)), monto, comprobante_id IS NULL
  FROM ingresos WHERE productor_id = $1
  UNION ALL
  SELECT 'envio', id, NULL, destino_nombre, destino_cuit, producto, fecha, NULL, estado <> 'anulado'
  FROM envios WHERE productor_id = $1
  UNION ALL
  SELECT 'certificacion', id, NULL, nombre, NULL, certificador, COALESCE(fecha_emision, fecha_local(creado_en)), NULL, true
  FROM certificaciones WHERE productor_id = $1`;

const CAMPOS_MOVIMIENTO = `m.tipo, m.id, m.clase, m.nombre, m.cuit, m.detalle,
  to_char(m.fecha, 'YYYY-MM-DD') AS fecha, m.importe::float AS importe`;

async function movimientos(productorId, porTipo = 60) {
  const { rows } = await db.query(
    `SELECT ${CAMPOS_MOVIMIENTO}
     FROM (SELECT x.*, ROW_NUMBER() OVER (PARTITION BY x.tipo ORDER BY x.fecha DESC, x.id DESC) AS orden
           FROM (${MOVIMIENTOS}) x WHERE x.vigente) m
     WHERE m.orden <= $2 ORDER BY m.tipo, m.orden`,
    [productorId, porTipo]
  );
  return rows;
}

const movimiento = async (productorId, { tipo, id }) =>
  (
    await db.query(`SELECT ${CAMPOS_MOVIMIENTO} FROM (${MOVIMIENTOS}) m WHERE m.tipo = $2 AND m.id = $3`, [
      productorId,
      tipo,
      id
    ])
  ).rows[0];

// `periodo` es el mes en que lo busca el contador: el del comprobante o, si no tiene, el de su fecha.
// `cerrado` dice si el movimiento es de un mes que ya no cambia, en IVA o en Contabilidad.
const LISTA = `
  SELECT * FROM (
    SELECT d.id, d.productor_id, d.tipo, to_char(d.fecha, 'YYYY-MM-DD') AS fecha, d.cuit, d.nombre, d.detalle,
           d.archivo, d.formato, d.tamano, d.ruta, d.comprobante_id, d.gasto_id, d.ingreso_id, d.envio_id,
           d.certificacion_id, g.comprobante_id AS gasto_comprobante_id, i.comprobante_id AS ingreso_comprobante_id,
           COALESCE(c.periodo, to_char(d.fecha, 'YYYY-MM')) AS periodo,
           CASE
             WHEN d.comprobante_id IS NOT NULL THEN json_build_object('tipo', 'comprobante', 'id', c.id,
               'clase', c.operacion, 'nombre', c.razon_social, 'fecha', to_char(c.fecha, 'YYYY-MM-DD'),
               'importe', CASE WHEN c.tipo LIKE 'NC%' THEN -c.total ELSE c.total END,
               'numero', lpad(c.punto_venta::text, 4, '0') || '-' || lpad(c.numero::text, 8, '0'))
             WHEN d.gasto_id IS NOT NULL THEN json_build_object('tipo', 'gasto', 'id', g.id, 'detalle', g.concepto,
               'fecha', to_char(COALESCE(g.fecha, fecha_local(g.creado_en)), 'YYYY-MM-DD'), 'importe', g.monto)
             WHEN d.ingreso_id IS NOT NULL THEN json_build_object('tipo', 'ingreso', 'id', i.id,
               'fecha', to_char(COALESCE(i.fecha, fecha_local(i.creado_en)), 'YYYY-MM-DD'), 'importe', i.monto)
             WHEN d.envio_id IS NOT NULL THEN json_build_object('tipo', 'envio', 'id', e.id,
               'nombre', e.destino_nombre, 'fecha', to_char(e.fecha, 'YYYY-MM-DD'))
             WHEN d.certificacion_id IS NOT NULL THEN json_build_object('tipo', 'certificacion', 'id', z.id,
               'nombre', z.nombre)
           END AS vinculo,
           EXISTS (SELECT 1 FROM periodos_iva p WHERE p.productor_id = d.productor_id AND p.periodo >= c.periodo)
             OR EXISTS (SELECT 1 FROM periodos_contables p WHERE p.productor_id = d.productor_id AND p.periodo IN (
               c.periodo,
               to_char(fecha_del_gasto(g.estado, g.fecha, g.pagado_en, g.creado_en), 'YYYY-MM'),
               to_char(COALESCE(i.fecha, fecha_local(i.creado_en)), 'YYYY-MM'))) AS cerrado
    FROM documentos d
    LEFT JOIN gastos g ON g.id = d.gasto_id
    LEFT JOIN ingresos i ON i.id = d.ingreso_id
    LEFT JOIN comprobantes c ON c.id = COALESCE(d.comprobante_id, g.comprobante_id, i.comprobante_id)
    LEFT JOIN envios e ON e.id = d.envio_id
    LEFT JOIN certificaciones z ON z.id = d.certificacion_id
  ) t WHERE t.productor_id = $1`;

// Los de un comprobante se ven también desde sus gastos e ingresos, y al revés.
const DE_UN_MOVIMIENTO = {
  comprobante: '$2 IN (t.comprobante_id, t.gasto_comprobante_id, t.ingreso_comprobante_id)',
  gasto: '(t.gasto_id = $2 OR t.comprobante_id = (SELECT comprobante_id FROM gastos WHERE id = $2))',
  ingreso: '(t.ingreso_id = $2 OR t.comprobante_id = (SELECT comprobante_id FROM ingresos WHERE id = $2))',
  envio: 't.envio_id = $2',
  certificacion: 't.certificacion_id = $2'
};

// Afuera de la API no salen la ruta interna ni las columnas de trabajo.
const publico = d => ({
  id: d.id,
  tipo: d.tipo,
  fecha: d.fecha,
  periodo: d.periodo,
  cuit: d.cuit,
  nombre: d.nombre,
  detalle: d.detalle,
  archivo: d.archivo,
  formato: d.formato,
  tamano: d.tamano,
  vinculo: d.vinculo,
  cerrado: d.cerrado
});

async function listar(productorId, { periodo, vinculo }) {
  const params = [productorId];
  let filtro = '';
  if (vinculo) {
    params.push(vinculo.id);
    filtro = `AND ${DE_UN_MOVIMIENTO[vinculo.tipo]}`;
  } else if (periodo) {
    params.push(periodo);
    filtro = 'AND t.periodo = $2';
  }
  const { rows } = await db.query(`${LISTA} ${filtro} ORDER BY t.fecha DESC, t.id DESC`, params);
  return rows.map(publico);
}

const buscar = async (id, productorId, cliente = db) =>
  (await cliente.query(`${LISTA} AND t.id = $2`, [productorId, id])).rows[0];

// Compras del mes que todavía no tienen su foto o PDF.
async function sinArchivo(productorId, periodo) {
  const { rows } = await db.query(
    `SELECT c.id, c.razon_social AS nombre, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.cuit,
            CASE WHEN c.tipo LIKE 'NC%' THEN -c.total ELSE c.total END::float AS importe,
            lpad(c.punto_venta::text, 4, '0') || '-' || lpad(c.numero::text, 8, '0') AS numero
     FROM comprobantes c
     WHERE c.productor_id = $1 AND c.periodo = $2 AND c.operacion = 'compra' AND c.anulado_en IS NULL
       AND NOT EXISTS (SELECT 1 FROM documentos d LEFT JOIN gastos g ON g.id = d.gasto_id
                       WHERE d.productor_id = c.productor_id AND c.id IN (d.comprobante_id, g.comprobante_id))
     ORDER BY c.fecha, c.id`,
    [productorId, periodo]
  );
  return rows;
}

const espacioUsado = async (productorId, cliente = db) =>
  Number(
    (await cliente.query('SELECT COALESCE(SUM(tamano), 0) AS n FROM documentos WHERE productor_id = $1', [productorId]))
      .rows[0].n
  );

module.exports = {
  TIPOS,
  TABLAS,
  LIMITE,
  EXTENSIONES,
  leerArchivo,
  leerDatos,
  resolverVinculo,
  columnas,
  movimientos,
  movimiento,
  listar,
  buscar,
  publico,
  sinArchivo,
  espacioUsado
};
