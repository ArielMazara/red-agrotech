// Datos del emisor, conexión con ARCA (certificado y punto de venta) y clientes a los que se factura.
const router = require('express').Router();
const db = require('../db');
const arca = require('../services/arca');
const cifrado = require('../services/cifrado');
const { errorFecha, errorOpcion, errorTexto, normalizarCuit, validarIdParam } = require('../services/validar');
const { fallar } = require('../services/iva');
const { textoObligatorio } = require('../services/comprobantes');
const { hoy } = require('../services/fechas');
const { registrarEvento } = require('../services/historial');
const fac = require('../services/facturacion');

const AMBIENTES = ['prueba', 'produccion'];

router.param('id', validarIdParam);

const leerAmbiente = body => {
  const error = errorOpcion(body.ambiente, AMBIENTES, 'ambiente');
  if (error) fallar(error);
  return body.ambiente;
};

// ---------- Emisor ----------
const conexionPublica = c => ({
  puntoVenta: c?.punto_venta ?? null,
  // El pedido (CSR) es público: es el archivo que se sube a ARCA. Las claves privadas nunca salen.
  pedido: c?.pedido ?? null,
  certificado: !!c?.certificado,
  cuit: c?.cuit ?? null,
  venceEn: c?.vence_en ?? null,
  probadaEn: c?.probada_en ?? null
});

const huboPrueba = async productorId =>
  (
    await db.query(
      "SELECT 1 FROM facturas WHERE productor_id = $1 AND ambiente = 'prueba' AND estado = 'autorizada' LIMIT 1",
      [productorId]
    )
  ).rows.length > 0;

async function configPublica(productorId) {
  const [ctx, prueba, produccion, probada] = await Promise.all([
    fac.leerContexto(productorId),
    fac.leerConexion(productorId, 'prueba'),
    fac.leerConexion(productorId, 'produccion'),
    huboPrueba(productorId)
  ]);
  return {
    disponible: cifrado.configurado(),
    fiscal: ctx && { cuit: ctx.cuit, razonSocial: ctx.razon_social, condicion: ctx.condicion },
    emisor: ctx?.domicilio
      ? {
          domicilio: ctx.domicilio,
          ingresosBrutos: ctx.ingresos_brutos,
          inicioActividades: ctx.inicio_actividades
        }
      : null,
    ambiente: ctx?.ambiente || 'prueba',
    conexiones: { prueba: conexionPublica(prueba), produccion: conexionPublica(produccion) },
    facturaDePrueba: probada,
    fechas: fac.fechasPermitidas(),
    topes: { credito: fac.topeCredito(hoy()), sinIdentificar: fac.TOPE_SIN_IDENTIFICAR }
  };
}

const exigirFiscal = async productorId => {
  const ctx = await fac.leerContexto(productorId);
  if (!ctx) fallar('Primero cargá tus datos fiscales en IVA', 409);
  return ctx;
};

router.get('/config', async (req, res) => res.json(await configPublica(req.productorId)));

router.put('/config', async (req, res) => {
  const { body } = req;
  await exigirFiscal(req.productorId);
  const domicilio = textoObligatorio(body.domicilio, 160, 'domicilio');
  const iibb = textoObligatorio(body.ingresosBrutos, 30, 'ingresosBrutos');
  const error = body.inicioActividades
    ? errorFecha(body.inicioActividades, 'inicioActividades')
    : 'inicioActividades es obligatorio';
  if (error) fallar(error);
  if (body.inicioActividades > hoy()) fallar('El inicio de actividades no puede ser una fecha futura');
  await db.query(
    `INSERT INTO config_facturacion (productor_id, domicilio, ingresos_brutos, inicio_actividades)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (productor_id) DO UPDATE SET domicilio = EXCLUDED.domicilio,
       ingresos_brutos = EXCLUDED.ingresos_brutos, inicio_actividades = EXCLUDED.inicio_actividades`,
    [req.productorId, domicilio, iibb, body.inicioActividades]
  );
  res.json(await configPublica(req.productorId));
});

// Pasar a producción es emitir facturas de verdad: pide haber probado antes y confirmarlo.
router.put('/ambiente', async (req, res) => {
  const ambiente = leerAmbiente(req.body);
  await fac.exigirEmisor(req.productorId);
  if (ambiente === 'produccion') {
    if (req.body.confirmar !== true) fallar('Hay que confirmar el paso a producción');
    if (!(await huboPrueba(req.productorId))) fallar('Primero emití una factura en modo prueba', 409);
    const conexion = await fac.leerConexion(req.productorId, 'produccion');
    if (!conexion?.probada_en) fallar('Primero probá la conexión de producción', 409);
  }
  await db.query('UPDATE config_facturacion SET ambiente = $1 WHERE productor_id = $2', [ambiente, req.productorId]);
  await registrarEvento(req.productorId, 'facturacion_modo', {
    concepto: ambiente === 'produccion' ? 'Facturación en producción' : 'Facturación en modo prueba'
  });
  res.json(await configPublica(req.productorId));
});

// ---------- Conexión con ARCA ----------
router.put('/conexion', async (req, res) => {
  const ambiente = leerAmbiente(req.body);
  const puntoVenta = Number(req.body.puntoVenta);
  if (!Number.isInteger(puntoVenta) || puntoVenta < 1 || puntoVenta > 99998) fallar('El punto de venta no es válido');
  await exigirFiscal(req.productorId);
  await db.query(
    `INSERT INTO conexiones_arca (productor_id, ambiente, punto_venta) VALUES ($1, $2, $3)
     ON CONFLICT (productor_id, ambiente) DO UPDATE SET punto_venta = EXCLUDED.punto_venta,
       probada_en = CASE WHEN conexiones_arca.punto_venta = EXCLUDED.punto_venta THEN conexiones_arca.probada_en END`,
    [req.productorId, ambiente, puntoVenta]
  );
  res.json(await configPublica(req.productorId));
});

// Genera la clave privada (queda cifrada) y devuelve el pedido para subir a ARCA.
router.post('/conexion/pedido', async (req, res) => {
  const ambiente = leerAmbiente(req.body);
  const ctx = await exigirFiscal(req.productorId);
  const { clave, pedido } = await arca.crearPedido({ cuit: ctx.cuit, razonSocial: ctx.razon_social });
  await db.query(
    `INSERT INTO conexiones_arca (productor_id, ambiente, pedido, clave_pedido) VALUES ($1, $2, $3, $4)
     ON CONFLICT (productor_id, ambiente) DO UPDATE SET pedido = EXCLUDED.pedido, clave_pedido = EXCLUDED.clave_pedido`,
    [req.productorId, ambiente, pedido, cifrado.cifrar(clave, fac.ambito(req.productorId, ambiente))]
  );
  res.status(201).json(await configPublica(req.productorId));
});

router.put('/conexion/certificado', async (req, res) => {
  const ambiente = leerAmbiente(req.body);
  const contenido = req.body.certificado;
  if (typeof contenido !== 'string' || !contenido.trim() || contenido.length > 20000) {
    fallar('Subí el certificado que descargaste de ARCA');
  }
  const ctx = await exigirFiscal(req.productorId);
  const conexion = await fac.leerConexion(req.productorId, ambiente);
  if (!conexion?.pedido) fallar('Primero generá el pedido de certificado', 409);
  const clave = cifrado.descifrar(conexion.clave_pedido, fac.ambito(req.productorId, ambiente));
  const { certificado, vence } = arca.leerCertificado(contenido, clave, ctx.cuit);
  const { rowCount } = await db.query(
    `UPDATE conexiones_arca SET certificado = $1, clave_certificado = clave_pedido, cuit = $2, vence_en = $3,
            pedido = NULL, clave_pedido = NULL, ticket = NULL, ticket_vence = NULL, probada_en = NULL
     WHERE productor_id = $4 AND ambiente = $5 AND clave_pedido = $6`,
    [certificado, ctx.cuit, vence, req.productorId, ambiente, conexion.clave_pedido]
  );
  if (!rowCount) fallar('Se generó otro pedido mientras tanto: usá ese', 409);
  res.json(await configPublica(req.productorId));
});

// Sin certificado solo dice si los servidores de ARCA responden; con certificado prueba todo.
router.post('/conexion/probar', async (req, res) => {
  const ambiente = leerAmbiente(req.body);
  const ctx = await exigirFiscal(req.productorId);
  if (!(await arca.servidoresActivos(ambiente))) fallar('Los servidores de ARCA no están funcionando', 503);
  const conexion = await fac.leerConexion(req.productorId, ambiente);
  if (!conexion?.certificado || !conexion.punto_venta) return res.json({ servidores: true, lista: false });
  const { acceso, puntoVenta } = await fac.conectar(req.productorId, ctx, ambiente);
  const ultimaFacturaA = await arca.ultimoAutorizado(acceso, puntoVenta, 1);
  await db.query('UPDATE conexiones_arca SET probada_en = now() WHERE productor_id = $1 AND ambiente = $2', [
    req.productorId,
    ambiente
  ]);
  res.json({ servidores: true, lista: true, puntoVenta, ultimaFacturaA });
});

// ---------- Clientes ----------
const CLIENTE = `id, razon_social AS "razonSocial", documento, condicion, domicilio,
                 empresa_grande AS "empresaGrande", activo`;

function leerCliente(body) {
  const razonSocial = textoObligatorio(body.razonSocial, 120, 'razonSocial');
  const error =
    errorOpcion(body.condicion, Object.keys(fac.CONDICIONES), 'condicion') ||
    errorTexto(body.domicilio, 160, 'domicilio');
  if (error) fallar(error);
  const escrito = String(body.documento || '').replace(/[\s.-]/g, '');
  const esDni = body.condicion === 'consumidor_final' && /^\d{7,8}$/.test(escrito);
  const documento = esDni ? escrito : normalizarCuit(escrito);
  if (!documento) fallar('El CUIT no es válido');
  return [razonSocial, documento, body.condicion, (body.domicilio || '').trim() || null, body.empresaGrande === true];
}

const repetido = err => {
  if (err.code === '23505') fallar('Ya tenés un cliente con ese CUIT o DNI', 409);
  throw err;
};

router.get('/clientes', async (req, res) => {
  const { rows } = await db.query(
    `SELECT ${CLIENTE} FROM clientes_fiscales WHERE productor_id = $1 ORDER BY activo DESC, razon_social`,
    [req.productorId]
  );
  res.json(rows);
});

router.post('/clientes', async (req, res) => {
  const { rows } = await db
    .query(
      `INSERT INTO clientes_fiscales (razon_social, documento, condicion, domicilio, empresa_grande, productor_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${CLIENTE}`,
      [...leerCliente(req.body), req.productorId]
    )
    .catch(repetido);
  res.status(201).json(rows[0]);
});

// Se manda completo. Las facturas ya emitidas guardan los datos que tenía el cliente.
router.put('/clientes/:id', async (req, res) => {
  const { rows } = await db
    .query(
      `UPDATE clientes_fiscales SET razon_social = $1, documento = $2, condicion = $3, domicilio = $4,
              empresa_grande = $5, activo = $6 WHERE id = $7 AND productor_id = $8 RETURNING ${CLIENTE}`,
      [...leerCliente(req.body), req.body.activo !== false, Number(req.params.id), req.productorId]
    )
    .catch(repetido);
  if (!rows[0]) fallar('Cliente no encontrado', 404);
  res.json(rows[0]);
});

module.exports = router;
