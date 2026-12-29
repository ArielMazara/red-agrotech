// Emisión de facturas A y B y notas de crédito con CAE. Reglas en docs/diseno/modulo-facturacion.md
// y ADR 0013. La factura se guarda pendiente antes de pedir el CAE: así un corte no la duplica.
const db = require('../db');
const arca = require('./arca');
const { cifrar, descifrar } = require('./cifrado');
const { aCentavos, aPesos, conBloqueo, exigirAbierto, fallar } = require('./iva');
const { hoy, fechaISO, fechaCorta } = require('./fechas');
const { registrarEvento } = require('./historial');

const TIPOS = { FA: 1, NCA: 3, FB: 6, NCB: 8 };
const NOMBRES = { FA: 'Factura A', NCA: 'Nota de crédito A', FB: 'Factura B', NCB: 'Nota de crédito B' };
const enFrase = tipo => NOMBRES[tipo][0].toLowerCase() + NOMBRES[tipo].slice(1);
// Código de ARCA de cada condición ante el IVA, y la letra que le corresponde.
const CONDICIONES = {
  responsable_inscripto: { id: 1, letra: 'A' },
  monotributo: { id: 6, letra: 'A' },
  exento: { id: 4, letra: 'B' },
  consumidor_final: { id: 5, letra: 'B' }
};
// Código de ARCA de cada alícuota
const ALICUOTAS_ARCA = { 0: 3, 2.5: 9, 5: 8, 10.5: 4, 21: 5, 27: 6 };
// ARCA los actualiza: al cambiar uno se agrega un renglón con su fecha.
const TOPES_CREDITO = [{ desde: '2026-04-14', monto: 5549862 }];
const TOPE_SIN_IDENTIFICAR = 10000000;
const DIAS = 5;
// Lo que puede tardar una respuesta: antes no se consulta, porque podría estar en camino.
const ESPERA_CONSULTA_MS = 40000;

const topeCredito = fecha => [...TOPES_CREDITO].reverse().find(t => t.desde <= fecha)?.monto ?? TOPES_CREDITO[0].monto;

const sumarDias = (fecha, dias) => new Date(Date.parse(fecha) + dias * 86400000).toISOString().slice(0, 10);
// Hasta 5 días antes o después de hoy, sin pasarse del mes.
function fechasPermitidas() {
  const h = hoy();
  const [anio, mes] = h.split('-').map(Number);
  const finDeMes = new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
  const hasta = sumarDias(h, DIAS);
  return { desde: sumarDias(h, -DIAS), hasta: hasta < finDeMes ? hasta : finDeMes };
}

// ---------- Contexto ----------
async function leerContexto(productorId, cliente = db) {
  const { rows } = await cliente.query(
    `SELECT f.cuit, f.razon_social, f.condicion, c.ambiente, c.domicilio, c.ingresos_brutos,
            to_char(c.inicio_actividades, 'YYYY-MM-DD') AS inicio_actividades
     FROM config_fiscal f LEFT JOIN config_facturacion c USING (productor_id) WHERE f.productor_id = $1`,
    [productorId]
  );
  return rows[0] || null;
}

async function leerConexion(productorId, ambiente, cliente = db) {
  const { rows } = await cliente.query('SELECT * FROM conexiones_arca WHERE productor_id = $1 AND ambiente = $2', [
    productorId,
    ambiente
  ]);
  return rows[0] || null;
}

async function exigirEmisor(productorId) {
  const ctx = await leerContexto(productorId);
  if (!ctx) fallar('Primero cargá tus datos fiscales en IVA', 409);
  if (ctx.condicion !== 'responsable_inscripto') {
    fallar('Por ahora solo se emiten facturas A y B, que son de un responsable inscripto', 409);
  }
  if (!ctx.domicilio) fallar('Faltan los datos del emisor: cargalos en Conexión con ARCA', 409);
  return ctx;
}

// ---------- Permiso de ARCA ----------
const ambito = (productorId, ambiente) => `${productorId}:${ambiente}`;
// Dos pedidos a la vez comparten el mismo permiso: ARCA rechaza el segundo si el primero está vigente.
const pidiendo = new Map();

async function obtenerPermiso(productorId, ambiente, conexion) {
  const contexto = ambito(productorId, ambiente);
  const guardado = c =>
    c?.ticket && c.ticket_vence.getTime() > Date.now() + 300000 ? JSON.parse(descifrar(c.ticket, contexto)) : null;
  const vigente = guardado(conexion);
  if (vigente) return vigente;
  if (!pidiendo.has(contexto)) {
    const pedido = (async () => {
      // Otro pedido pudo guardarlo después de que este leyó la conexión.
      const reciente = guardado(await leerConexion(productorId, ambiente));
      if (reciente) return reciente;
      const permiso = await arca.pedirPermiso(
        ambiente,
        conexion.certificado,
        descifrar(conexion.clave_certificado, contexto)
      );
      const datos = { token: permiso.token, firma: permiso.firma };
      await db.query(
        `UPDATE conexiones_arca SET ticket = $1, ticket_vence = $2
         WHERE productor_id = $3 AND ambiente = $4 AND certificado = $5`,
        [cifrar(JSON.stringify(datos), contexto), permiso.vence, productorId, ambiente, conexion.certificado]
      );
      return datos;
    })().finally(() => pidiendo.delete(contexto));
    pidiendo.set(contexto, pedido);
  }
  return pidiendo.get(contexto);
}

// Todo lo que hace falta para hablar con ARCA en nombre del productor.
async function conectar(productorId, ctx, ambiente = ctx.ambiente) {
  const conexion = await leerConexion(productorId, ambiente);
  if (!conexion || !conexion.certificado) fallar('Falta el certificado de ARCA: cargalo en Conexión con ARCA', 409);
  if (!conexion.punto_venta) fallar('Falta el punto de venta: cargalo en Conexión con ARCA', 409);
  if (conexion.cuit !== ctx.cuit) fallar('El certificado es de otro CUIT que el de tus datos fiscales', 409);
  if (conexion.vence_en.getTime() <= Date.now()) fallar('El certificado de ARCA está vencido: hay que renovarlo', 409);
  const permiso = await obtenerPermiso(productorId, ambiente, conexion);
  return { puntoVenta: conexion.punto_venta, acceso: { ambiente, cuit: ctx.cuit, ...permiso } };
}

// ---------- Lectura ----------
const SELECT = `
  SELECT f.id, f.ambiente, f.estado, f.tipo, f.punto_venta, f.numero, to_char(f.fecha, 'YYYY-MM-DD') AS fecha,
         f.neto::float, f.iva::float, f.total::float, f.datos, f.cae,
         to_char(f.cae_vencimiento, 'YYYY-MM-DD') AS cae_vencimiento, f.motivo, f.enviada_en, f.envio_id,
         f.asociada_id, f.comprobante_id, a.tipo AS asociada_tipo, a.punto_venta AS asociada_pv,
         a.numero AS asociada_numero, to_char(a.fecha, 'YYYY-MM-DD') AS asociada_fecha,
         COALESCE((SELECT SUM(n.neto) FROM facturas n
                   WHERE n.asociada_id = f.id AND n.estado IN ('pendiente', 'autorizada')), 0)::float AS acreditado
  FROM facturas f LEFT JOIN facturas a ON a.id = f.asociada_id`;

const buscar = async (id, productorId, cliente = db) =>
  (await cliente.query(`${SELECT} WHERE f.id = $1 AND f.productor_id = $2`, [id, productorId])).rows[0];

async function exigirFactura(id, productorId, cliente) {
  const factura = await buscar(id, productorId, cliente);
  if (!factura) fallar('Factura no encontrada', 404);
  return factura;
}

const tipoDocumento = documento => (!documento ? 99 : documento.length === 11 ? 80 : 96);

// Texto del QR que define ARCA. En modo prueba no hay: la página de ARCA no lo reconocería.
function qrDe(f) {
  if (f.estado !== 'autorizada' || f.ambiente !== 'produccion') return null;
  const { documento } = f.datos.cliente;
  const datos = {
    ver: 1,
    fecha: f.fecha,
    cuit: Number(f.datos.emisor.cuit),
    ptoVta: f.punto_venta,
    tipoCmp: TIPOS[f.tipo],
    nroCmp: f.numero,
    importe: f.total,
    moneda: 'PES',
    ctz: 1,
    ...(documento && { tipoDocRec: tipoDocumento(documento), nroDocRec: Number(documento) }),
    tipoCodAut: 'E',
    codAut: Number(f.cae)
  };
  return `https://www.arca.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString('base64')}`;
}

const publica = f => ({
  id: f.id,
  ambiente: f.ambiente,
  estado: f.estado,
  tipo: f.tipo,
  puntoVenta: f.punto_venta,
  numero: f.numero,
  fecha: f.fecha,
  ...f.datos,
  neto: f.neto,
  iva: f.iva,
  total: f.total,
  cae: f.cae,
  caeVencimiento: f.cae_vencimiento,
  motivo: f.motivo,
  consultable: f.estado === 'pendiente' && Date.now() - f.enviada_en.getTime() >= ESPERA_CONSULTA_MS,
  envioId: f.envio_id,
  comprobanteId: f.comprobante_id,
  acreditado: f.acreditado,
  asociada: f.asociada_id && {
    id: f.asociada_id,
    tipo: f.asociada_tipo,
    puntoVenta: f.asociada_pv,
    numero: f.asociada_numero,
    fecha: f.asociada_fecha
  },
  qr: qrDe(f)
});

// Las del mes, más las pendientes de cualquier mes: hay que resolverlas igual.
async function listar(productorId, ambiente, periodo) {
  const { rows } = await db.query(
    `${SELECT} WHERE f.productor_id = $1 AND f.ambiente = $2
       AND (f.estado = 'pendiente' OR (f.estado = 'autorizada' AND to_char(f.fecha, 'YYYY-MM') = $3))
     ORDER BY f.fecha DESC, f.id DESC`,
    [productorId, ambiente, periodo]
  );
  return rows.map(publica);
}

// Envíos entregados de los últimos dos meses que no tienen factura, o cuya factura se acreditó entera.
const ENVIOS = `
  SELECT e.id, to_char(e.fecha, 'YYYY-MM-DD') AS fecha, e.producto, COALESCE(e.kg_balanza, e.kg)::float AS kg,
         e.kg_balanza IS NOT NULL AS "deBalanza", e.destino_nombre AS destino, e.destino_cuit AS cuit
  FROM envios e
  WHERE e.productor_id = $1 AND e.estado = 'entregado' AND NOT EXISTS (
    SELECT 1 FROM facturas f WHERE f.envio_id = e.id AND f.ambiente = $2 AND f.estado IN ('pendiente', 'autorizada')
      AND f.neto > COALESCE((SELECT SUM(n.neto) FROM facturas n
                             WHERE n.asociada_id = f.id AND n.estado = 'autorizada'), 0))`;

const enviosSinFacturar = async (productorId, ambiente) =>
  (
    await db.query(`${ENVIOS} AND e.fecha >= $3 ORDER BY e.fecha DESC, e.id DESC`, [
      productorId,
      ambiente,
      sumarDias(hoy(), -60)
    ])
  ).rows;

// ---------- Emisión ----------
const nombreDe = f =>
  `${NOMBRES[f.tipo]} ${String(f.punto_venta).padStart(5, '0')}-${String(f.numero).padStart(8, '0')}`;

const datosEmisor = ctx => ({
  cuit: ctx.cuit,
  razonSocial: ctx.razon_social,
  condicion: ctx.condicion,
  domicilio: ctx.domicilio,
  ingresosBrutos: ctx.ingresos_brutos,
  inicioActividades: ctx.inicio_actividades
});

// Como lo pide FECAESolicitar. Los importes ya están en pesos con dos decimales.
function detalleArca(f) {
  const n = x => x.toFixed(2);
  const { cliente, alicuotas, emisor } = f.datos;
  return {
    Concepto: 1,
    DocTipo: tipoDocumento(cliente.documento),
    DocNro: cliente.documento || 0,
    CbteDesde: f.numero,
    CbteHasta: f.numero,
    CbteFch: f.fecha.replace(/-/g, ''),
    ImpTotal: n(f.total),
    ImpTotConc: '0.00',
    ImpNeto: n(f.neto),
    ImpOpEx: '0.00',
    ImpTrib: '0.00',
    ImpIVA: n(f.iva),
    MonId: 'PES',
    MonCotiz: 1,
    CondicionIVAReceptorId: CONDICIONES[cliente.condicion].id,
    CbtesAsoc: f.asociada_id
      ? {
          CbteAsoc: {
            Tipo: TIPOS[f.asociada_tipo],
            PtoVta: f.asociada_pv,
            Nro: f.asociada_numero,
            Cuit: emisor.cuit,
            CbteFch: f.asociada_fecha.replace(/-/g, '')
          }
        }
      : undefined,
    Iva: {
      AlicIva: alicuotas.map(a => ({ Id: ALICUOTAS_ARCA[a.alicuota], BaseImp: n(a.neto), Importe: n(a.iva) }))
    }
  };
}

const SIN_RESPUESTA = 'ARCA no respondió. La factura quedó pendiente: hay que consultar si la autorizó.';

// Pasa una factura autorizada al libro IVA. Si el productor ya la había cargado a mano, la completa.
async function registrar(cliente, productorId, f) {
  const { cliente: receptor, renglones, alicuotas } = f.datos;
  const detalle = renglones.map(r => r.descripcion).join(', ');
  const valores = [
    productorId,
    f.tipo,
    f.punto_venta,
    f.numero,
    f.fecha,
    f.fecha.slice(0, 7),
    receptor.documento?.length === 11 ? receptor.documento : null,
    receptor.razonSocial,
    detalle.length > 120 ? `${detalle.slice(0, 119)}…` : detalle,
    f.total
  ];
  const { rows } = await cliente.query(
    `INSERT INTO comprobantes (productor_id, operacion, tipo, punto_venta, numero, fecha, periodo, cuit, razon_social,
                               detalle, total)
     VALUES ($1, 'venta', $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (productor_id, operacion, tipo, punto_venta, numero,
                  (CASE WHEN operacion = 'compra' THEN cuit ELSE '' END)) WHERE anulado_en IS NULL
     DO UPDATE SET fecha = EXCLUDED.fecha, periodo = EXCLUDED.periodo, cuit = EXCLUDED.cuit,
       razon_social = EXCLUDED.razon_social, detalle = EXCLUDED.detalle, total = EXCLUDED.total,
       no_gravado = 0, percepcion_iva = 0, otros_tributos = 0
     RETURNING id`,
    valores
  );
  const { id } = rows[0];
  await cliente.query('DELETE FROM comprobante_alicuotas WHERE comprobante_id = $1', [id]);
  for (const a of alicuotas) {
    await cliente.query(
      `INSERT INTO comprobante_alicuotas (comprobante_id, alicuota, neto, iva, iva_computable)
       VALUES ($1, $2, $3, $4, $4)`,
      [id, a.alicuota, a.neto, a.iva]
    );
  }
  await cliente.query('UPDATE facturas SET comprobante_id = $1 WHERE id = $2', [id, f.id]);
}

// Cierra una factura pendiente. Si otra respuesta la resolvió antes, no hace nada.
const resolver = (productorId, id, estado, { cae = null, vencimiento = null, motivo = null } = {}) =>
  conBloqueo(productorId, async cliente => {
    const { rowCount } = await cliente.query(
      `UPDATE facturas SET estado = $1, cae = $2, cae_vencimiento = $3, motivo = $4
       WHERE id = $5 AND productor_id = $6 AND estado = 'pendiente'`,
      [estado, cae, vencimiento, motivo && motivo.slice(0, 500), id, productorId]
    );
    const f = await buscar(id, productorId, cliente);
    if (rowCount && estado === 'autorizada') {
      if (f.ambiente === 'produccion') await registrar(cliente, productorId, f);
      const concepto = `${nombreDe(f)}, ${f.datos.cliente.razonSocial}${f.ambiente === 'prueba' ? ' (prueba)' : ''}`;
      await registrarEvento(productorId, 'factura_emitida', { id, concepto, monto: f.total }, cliente);
    }
    return buscar(id, productorId, cliente);
  });

const anotar = async (id, motivo) =>
  db.query("UPDATE facturas SET motivo = $1 WHERE id = $2 AND estado = 'pendiente'", [motivo.slice(0, 500), id]);

// Busca en ARCA el número de una pendiente. Devuelve la factura ya autorizada, o null si ARCA no la
// tiene (o si ese número lo usó otro comprobante).
async function recuperar(productorId, f, acceso) {
  const encontrada = await arca.consultar(acceso, f.punto_venta, TIPOS[f.tipo], f.numero);
  const esLaMisma =
    encontrada &&
    encontrada.total === aCentavos(f.total) &&
    encontrada.documento === Number(f.datos.cliente.documento || 0) &&
    encontrada.fecha === f.fecha;
  return esLaMisma ? resolver(productorId, f.id, 'autorizada', encontrada) : null;
}

const NUMERO_USADO = 10016;

async function pedirCae(productorId, id, { acceso }) {
  const f = await buscar(id, productorId);
  const r = await arca.solicitarCae(acceso, {
    puntoVenta: f.punto_venta,
    tipo: TIPOS[f.tipo],
    detalle: detalleArca(f)
  });
  if (r.resultado === 'aprobada') return resolver(productorId, id, 'autorizada', r);
  if (r.resultado === 'dudosa') {
    await anotar(id, r.motivo);
    return buscar(id, productorId);
  }
  // Número ya usado: puede ser esta misma factura, autorizada en un envío anterior.
  if (r.codigos.includes(NUMERO_USADO)) {
    try {
      const recuperada = await recuperar(productorId, f, acceso);
      if (recuperada) return recuperada;
    } catch (err) {
      await anotar(id, err.message);
      return buscar(id, productorId);
    }
  }
  return resolver(productorId, id, 'rechazada', r);
}

function exigirFecha(fecha) {
  const { desde, hasta } = fechasPermitidas();
  if (fecha < desde || fecha > hasta) {
    fallar(`ARCA solo acepta fechas entre el ${fechaCorta(desde)} y el ${fechaCorta(hasta)}`);
  }
}

async function exigirFechaCorrelativa(cliente, productorId, ambiente, puntoVenta, tipo, fecha) {
  const { rows } = await cliente.query(
    `SELECT MAX(fecha) AS ultima FROM facturas
     WHERE productor_id = $1 AND ambiente = $2 AND punto_venta = $3 AND tipo = $4 AND estado = 'autorizada'`,
    [productorId, ambiente, puntoVenta, tipo]
  );
  const ultima = rows[0].ultima && fechaISO(rows[0].ultima);
  if (ultima && fecha < ultima) {
    fallar(`La fecha no puede ser anterior al ${fechaCorta(ultima)}, la de la última ${enFrase(tipo)}`);
  }
}

// Hasta saber si ARCA autorizó una, no se sabe qué número sigue. El índice de la base lo asegura.
async function exigirSinEspera(cliente, productorId, ambiente, puntoVenta, tipo) {
  const { rows } = await cliente.query(
    `SELECT 1 FROM facturas
     WHERE productor_id = $1 AND ambiente = $2 AND punto_venta = $3 AND tipo = $4 AND estado = 'pendiente'`,
    [productorId, ambiente, puntoVenta, tipo]
  );
  if (rows.length) fallar(`Hay una ${enFrase(tipo)} sin respuesta de ARCA: resolvela primero`, 409);
}

// `preparar(cliente)` corre con el productor bloqueado y devuelve { datos, alicuotas, envioId, asociadaId }.
async function emitir(productorId, ctx, { tipo, fecha, preparar }) {
  exigirFecha(fecha);
  const conexion = await conectar(productorId, ctx);
  const ultimo = await arca.ultimoAutorizado(conexion.acceso, conexion.puntoVenta, TIPOS[tipo]);
  const id = await conBloqueo(productorId, async cliente => {
    if (ctx.ambiente === 'produccion') await exigirAbierto(productorId, fecha.slice(0, 7), cliente);
    await exigirSinEspera(cliente, productorId, ctx.ambiente, conexion.puntoVenta, tipo);
    await exigirFechaCorrelativa(cliente, productorId, ctx.ambiente, conexion.puntoVenta, tipo, fecha);
    const { datos, alicuotas, envioId = null, asociadaId = null } = await preparar(cliente);
    const neto = alicuotas.reduce((s, a) => s + a.neto, 0);
    const iva = alicuotas.reduce((s, a) => s + a.iva, 0);
    const { rows } = await cliente.query(
      `INSERT INTO facturas (productor_id, ambiente, tipo, punto_venta, numero, fecha, neto, iva, total, datos,
                             envio_id, asociada_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [
        productorId,
        ctx.ambiente,
        tipo,
        conexion.puntoVenta,
        ultimo + 1,
        fecha,
        aPesos(neto),
        aPesos(iva),
        aPesos(neto + iva),
        JSON.stringify({
          emisor: datosEmisor(ctx),
          ...datos,
          alicuotas: alicuotas.map(a => ({ ...a, neto: aPesos(a.neto), iva: aPesos(a.iva) }))
        }),
        envioId,
        asociadaId
      ]
    );
    return rows[0].id;
  }).catch(err => {
    if (err.constraint === 'idx_facturas_numero') fallar('Se emitió otra factura al mismo tiempo: probá de nuevo', 409);
    throw err;
  });
  return pedirCae(productorId, id, conexion);
}

// ---------- Pendientes ----------
async function pendienteConConexion(productorId, id) {
  const ctx = await exigirEmisor(productorId);
  const f = await exigirFactura(id, productorId);
  if (f.estado !== 'pendiente') return { ctx, f };
  if (Date.now() - f.enviada_en.getTime() < ESPERA_CONSULTA_MS) {
    fallar('La respuesta de ARCA puede estar en camino. Esperá un minuto y consultá de nuevo.', 409);
  }
  return { ctx, f, conexion: await conectar(productorId, ctx, f.ambiente) };
}

// Pregunta a ARCA qué pasó con una pendiente. `enArca` es false si no la tiene: se puede reintentar.
async function consultar(productorId, id) {
  const { f, conexion } = await pendienteConConexion(productorId, id);
  if (!conexion) return { factura: f, enArca: f.estado === 'autorizada' };
  const recuperada = await recuperar(productorId, f, conexion.acceso);
  return { factura: recuperada || f, enArca: !!recuperada };
}

// Vuelve a enviar una pendiente que ARCA no tiene, con el número que siga.
async function reintentar(productorId, id) {
  const { f, conexion } = await pendienteConConexion(productorId, id);
  if (!conexion) return f;
  const recuperada = await recuperar(productorId, f, conexion.acceso);
  if (recuperada) return recuperada;
  exigirFecha(f.fecha);
  if (conexion.puntoVenta !== f.punto_venta) fallar('Cambió el punto de venta: descartala y emitila de nuevo', 409);
  const ultimo = await arca.ultimoAutorizado(conexion.acceso, f.punto_venta, TIPOS[f.tipo]);
  // Solo una pestaña gana: la otra encuentra una hora de envío reciente.
  const { rowCount } = await db.query(
    `UPDATE facturas SET numero = $1, enviada_en = now(), motivo = NULL
     WHERE id = $2 AND estado = 'pendiente' AND enviada_en < now() - $3 * interval '1 millisecond'`,
    [ultimo + 1, id, ESPERA_CONSULTA_MS]
  );
  if (!rowCount) fallar('Ya se está reintentando', 409);
  return pedirCae(productorId, id, conexion);
}

// Abandona una pendiente, después de confirmar que ARCA no la tiene.
async function descartar(productorId, id) {
  const { f, conexion } = await pendienteConConexion(productorId, id);
  if (!conexion) return f;
  const recuperada = await recuperar(productorId, f, conexion.acceso);
  if (recuperada) return recuperada;
  // Si mientras tanto se reintentó desde otra pestaña, ARCA la puede estar autorizando: no se descarta.
  const { rowCount } = await db.query(
    `UPDATE facturas SET estado = 'descartada'
     WHERE id = $1 AND estado = 'pendiente' AND enviada_en < now() - $2 * interval '1 millisecond'`,
    [id, ESPERA_CONSULTA_MS]
  );
  if (!rowCount) fallar('Se está reintentando desde otra pestaña', 409);
  return buscar(id, productorId);
}

// Con una factura sin resolver el mes no se cierra: después no podría entrar en el libro.
async function exigirSinPendientes(productorId, periodo, cliente) {
  const { rows } = await cliente.query(
    `SELECT 1 FROM facturas WHERE productor_id = $1 AND ambiente = 'produccion' AND estado = 'pendiente'
       AND to_char(fecha, 'YYYY-MM') = $2 LIMIT 1`,
    [productorId, periodo]
  );
  if (rows.length) fallar('Hay una factura sin respuesta de ARCA en ese mes: resolvela primero en Facturas', 409);
}

module.exports = {
  CONDICIONES,
  ENVIOS,
  SIN_RESPUESTA,
  TOPE_SIN_IDENTIFICAR,
  ambito,
  conectar,
  consultar,
  descartar,
  emitir,
  enviosSinFacturar,
  exigirEmisor,
  exigirFactura,
  exigirSinPendientes,
  fechasPermitidas,
  leerConexion,
  leerContexto,
  listar,
  publica,
  reintentar,
  topeCredito
};
