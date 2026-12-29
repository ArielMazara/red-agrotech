// Emisión de facturas y notas de crédito, y resolución de las que quedaron sin respuesta de ARCA.
const router = require('express').Router();
const db = require('../db');
const { errorFecha, errorTexto, esIdValido, validarIdParam } = require('../services/validar');
const { ALICUOTAS, PERIODO, aCentavos, aPesos, ivaDe, fallar } = require('../services/iva');
const { importe, textoObligatorio } = require('../services/comprobantes');
const { hoy } = require('../services/fechas');
const fac = require('../services/facturacion');

const MAX_NETO = 1000000000000; // $ 10.000 millones, en centavos

router.param('id', validarIdParam);

const plata = pesos => `$ ${pesos.toLocaleString('es-AR')}`;

router.get('/', async (req, res) => {
  const { periodo } = req.query;
  if (!PERIODO.test(periodo || '')) fallar('periodo debe tener formato AAAA-MM');
  const ctx = await fac.leerContexto(req.productorId);
  const ambiente = ctx?.ambiente || 'prueba';
  const [facturas, envios] = await Promise.all([
    fac.listar(req.productorId, ambiente, periodo),
    fac.enviosSinFacturar(req.productorId, ambiente)
  ]);
  res.json({ ambiente, facturas, envios });
});

// ---------- Factura ----------
function leerRenglones(lista) {
  if (!Array.isArray(lista) || !lista.length || lista.length > 30) fallar('Cargá entre 1 y 30 renglones');
  return lista.map(r => {
    const descripcion = textoObligatorio(r?.descripcion, 120, 'descripcion');
    const error = errorTexto(r.unidad, 15, 'unidad');
    if (error) fallar(error);
    const alicuota = Number(r.alicuota);
    if (!ALICUOTAS.includes(alicuota)) fallar(`alicuota debe ser una de: ${ALICUOTAS.join(', ')}`);
    const cantidad = importe(r.cantidad, 'cantidad');
    const precio = importe(r.precio, 'precio');
    if (!cantidad || !precio) fallar('La cantidad y el precio deben ser mayores a 0');
    const neto = Math.round((cantidad * precio) / 100);
    if (neto < 1 || neto > MAX_NETO) fallar('El importe del renglón no es válido');
    return {
      descripcion,
      unidad: (r.unidad || '').trim() || 'kg',
      cantidad: aPesos(cantidad),
      precio: aPesos(precio),
      alicuota,
      neto
    };
  });
}

// El IVA se calcula sobre la suma de cada alícuota, como lo controla ARCA.
function agrupar(renglones) {
  const porAlicuota = new Map();
  for (const r of renglones) porAlicuota.set(r.alicuota, (porAlicuota.get(r.alicuota) || 0) + r.neto);
  return [...porAlicuota]
    .sort((a, b) => a[0] - b[0])
    .map(([alicuota, neto]) => ({ alicuota, neto, iva: ivaDe(neto, alicuota) }));
}

const CONSUMIDOR_FINAL = {
  razonSocial: 'Consumidor final',
  documento: null,
  condicion: 'consumidor_final',
  domicilio: null
};

async function buscarCliente(cliente, id, productorId) {
  if (id === undefined || id === null) return CONSUMIDOR_FINAL;
  if (!esIdValido(id)) fallar('clienteId no es válido');
  const { rows } = await cliente.query(
    `SELECT razon_social AS "razonSocial", documento, condicion, domicilio, empresa_grande AS "empresaGrande"
     FROM clientes_fiscales WHERE id = $1 AND productor_id = $2 AND activo`,
    [id, productorId]
  );
  if (!rows[0]) fallar('Cliente no encontrado', 404);
  return rows[0];
}

function exigirTopes(receptor, total, fecha) {
  const credito = fac.topeCredito(fecha);
  if (receptor.empresaGrande && total >= aCentavos(credito)) {
    fallar(
      `Corresponde Factura de Crédito Electrónica: el cliente es empresa grande y el total llega a ${plata(credito)}. Emitila en la página de ARCA y después cargala en IVA.`,
      409
    );
  }
  if (!receptor.documento && total >= aCentavos(fac.TOPE_SIN_IDENTIFICAR)) {
    fallar(`Desde ${plata(fac.TOPE_SIN_IDENTIFICAR)} hay que identificar al consumidor final con CUIT o DNI`);
  }
}

const leerFecha = body => {
  const error = body.fecha ? errorFecha(body.fecha) : null;
  if (error) fallar(error);
  return body.fecha ? body.fecha.slice(0, 10) : hoy();
};

// 201 con CAE; 202 si ARCA no respondió y quedó pendiente; 422 si la rechazó.
function responder(res, factura) {
  if (factura.estado === 'rechazada') return res.status(422).json({ error: `ARCA la rechazó. ${factura.motivo}` });
  if (factura.estado === 'pendiente') {
    return res.status(202).json({ ...fac.publica(factura), aviso: fac.SIN_RESPUESTA });
  }
  res.status(201).json(fac.publica(factura));
}

router.post('/', async (req, res) => {
  const { clienteId, envioId } = req.body;
  const renglones = leerRenglones(req.body.renglones);
  const alicuotas = agrupar(renglones);
  const fecha = leerFecha(req.body);
  if (envioId !== undefined && envioId !== null && !esIdValido(envioId)) fallar('envioId no es válido');
  const ctx = await fac.exigirEmisor(req.productorId);
  const receptor = await buscarCliente(db, clienteId, req.productorId);
  exigirTopes(
    receptor,
    alicuotas.reduce((s, a) => s + a.neto + a.iva, 0),
    fecha
  );
  const factura = await fac.emitir(req.productorId, ctx, {
    tipo: `F${fac.CONDICIONES[receptor.condicion].letra}`,
    fecha,
    async preparar(cliente) {
      if (envioId) {
        const { rows } = await cliente.query(`${fac.ENVIOS} AND e.id = $3`, [req.productorId, ctx.ambiente, envioId]);
        if (!rows[0]) fallar('Ese envío no existe, no está entregado o ya se facturó', 409);
      }
      const { razonSocial, documento, condicion, domicilio } = receptor;
      return {
        datos: {
          cliente: { razonSocial, documento, condicion, domicilio },
          renglones: renglones.map(r => ({ ...r, neto: aPesos(r.neto) }))
        },
        alicuotas,
        envioId
      };
    }
  });
  responder(res, factura);
});

// ---------- Nota de crédito ----------
// `netos` dice cuánto acreditar de cada alícuota; si no viene, se acredita todo lo que falte.
router.post('/:id/nota-de-credito', async (req, res) => {
  const motivo = textoObligatorio(req.body.motivo, 120, 'motivo');
  const { netos } = req.body;
  if (netos !== undefined && !Array.isArray(netos)) fallar('netos debe ser una lista');
  const pedidos = netos && new Map(netos.map(n => [Number(n?.alicuota), importe(n?.neto, 'neto')]));
  const id = Number(req.params.id);
  const ctx = await fac.exigirEmisor(req.productorId);
  const original = await fac.exigirFactura(id, req.productorId);
  if (original.estado !== 'autorizada' || original.asociada_id) fallar('Solo se corrige una factura con CAE', 409);
  if (original.ambiente !== ctx.ambiente) fallar('Esa factura es del otro modo de trabajo', 409);
  const tipo = original.tipo.replace('F', 'NC');
  // Hoy, salvo que la factura o la última nota hayan salido con fecha de los próximos días.
  const { rows: fechas } = await db.query(
    `SELECT to_char(GREATEST($1::date, $2::date, MAX(fecha)), 'YYYY-MM-DD') AS fecha FROM facturas
     WHERE productor_id = $3 AND ambiente = $4 AND tipo = $5 AND estado = 'autorizada'`,
    [hoy(), original.fecha, req.productorId, ctx.ambiente, tipo]
  );
  const factura = await fac.emitir(req.productorId, ctx, {
    tipo,
    fecha: fechas[0].fecha,
    async preparar(cliente) {
      const { rows } = await cliente.query(
        `SELECT datos->'alicuotas' AS alicuotas FROM facturas
         WHERE asociada_id = $1 AND estado IN ('pendiente', 'autorizada')`,
        [id]
      );
      const alicuotas = original.datos.alicuotas.flatMap(a => {
        const previas = rows.flatMap(r => r.alicuotas).filter(x => x.alicuota === a.alicuota);
        const resta = campo => previas.reduce((s, x) => s - aCentavos(x[campo]), aCentavos(a[campo]));
        const saldo = { neto: resta('neto'), iva: resta('iva') };
        const neto = pedidos ? pedidos.get(a.alicuota) || 0 : saldo.neto;
        if (neto > saldo.neto) {
          fallar(`De la alícuota ${a.alicuota} % se puede acreditar hasta ${plata(aPesos(saldo.neto))} sin IVA`, 409);
        }
        if (!neto) return [];
        // Al completar el saldo se acredita el IVA que quedaba, sin diferencia de centavos.
        const iva = neto === saldo.neto ? saldo.iva : Math.min(ivaDe(neto, a.alicuota), saldo.iva);
        return [{ alicuota: a.alicuota, neto, iva }];
      });
      if (pedidos && [...pedidos.keys()].some(k => !original.datos.alicuotas.some(a => a.alicuota === k))) {
        fallar('La factura no tiene esa alícuota');
      }
      if (!alicuotas.length) {
        fallar(pedidos ? 'Indicá cuánto acreditar' : 'Esa factura ya se acreditó por completo', pedidos ? 400 : 409);
      }
      const renglones = alicuotas.map(a => ({
        descripcion: motivo,
        unidad: 'unidad',
        cantidad: 1,
        precio: aPesos(a.neto),
        alicuota: a.alicuota,
        neto: aPesos(a.neto)
      }));
      return { datos: { cliente: original.datos.cliente, renglones }, alicuotas, asociadaId: id };
    }
  });
  responder(res, factura);
});

// ---------- Sin respuesta ----------
router.post('/:id/consultar', async (req, res) => {
  const { factura, enArca } = await fac.consultar(req.productorId, Number(req.params.id));
  res.json({ enArca, factura: fac.publica(factura) });
});

router.post('/:id/reintentar', async (req, res) => {
  responder(res, await fac.reintentar(req.productorId, Number(req.params.id)));
});

router.post('/:id/descartar', async (req, res) => {
  res.json(fac.publica(await fac.descartar(req.productorId, Number(req.params.id))));
});

module.exports = router;
