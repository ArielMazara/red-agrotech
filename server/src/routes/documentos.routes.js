// Fotos y PDF de comprobantes, contratos y extractos. El archivo va al almacenamiento; la base guarda la referencia.
const router = require('express').Router();
const { createHash, randomUUID } = require('crypto');
const db = require('../db');
const almacenamiento = require('../services/almacenamiento');
const docs = require('../services/documentos');
const { PERIODO, conBloqueo, fallar } = require('../services/iva');
const { registrarEvento } = require('../services/historial');
const { esIdValido, validarIdParam } = require('../services/validar');

router.param('id', validarIdParam);

const evento = (cliente, productorId, tipo, d) =>
  registrarEvento(productorId, tipo, { id: d.id, concepto: `${d.nombre}: ${d.archivo}` }, cliente);

// ?vinculo=envio-12 trae los de un movimiento; ?periodo=AAAA-MM, los de un mes; sin nada, todos.
router.get('/', async (req, res) => {
  const { periodo } = req.query;
  if (periodo && !PERIODO.test(periodo)) fallar('periodo debe tener formato AAAA-MM');
  let vinculo = null;
  if (req.query.vinculo) {
    const [tipo, id] = String(req.query.vinculo).split('-');
    if (!Object.hasOwn(docs.TABLAS, tipo) || !esIdValido(id)) fallar('vinculo debe ser como envio-12');
    vinculo = { tipo, id: Number(id) };
  }
  // Un gasto con comprobante muestra el comprobante, que es donde queda el archivo.
  const unido = await docs.resolverVinculo(vinculo, req.productorId, db);
  const [documentos, faltan, usado, movimiento] = await Promise.all([
    docs.listar(req.productorId, { periodo, vinculo }),
    periodo ? docs.sinArchivo(req.productorId, periodo) : [],
    docs.espacioUsado(req.productorId),
    unido ? docs.movimiento(req.productorId, unido) : null
  ]);
  res.json({
    documentos,
    faltan,
    movimiento,
    espacio: { usado, limite: docs.LIMITE },
    disponible: almacenamiento.disponible()
  });
});

// Los últimos movimientos de cada clase, para elegir a cuál corresponde un documento.
router.get('/movimientos', async (req, res) => {
  res.json(await docs.movimientos(req.productorId));
});

async function exigirNuevo(productorId, huella, tamano, cliente) {
  const { rows } = await cliente.query(
    "SELECT nombre, to_char(fecha, 'DD/MM/YYYY') AS fecha FROM documentos WHERE productor_id = $1 AND huella = $2",
    [productorId, huella]
  );
  if (rows.length) fallar(`Ese archivo ya está guardado: ${rows[0].nombre}, ${rows[0].fecha}`, 409);
  if ((await docs.espacioUsado(productorId, cliente)) + tamano > docs.LIMITE) {
    fallar('No queda espacio: borrá documentos que ya no necesites', 409);
  }
}

router.post('/', async (req, res) => {
  const { productorId } = req;
  const datos = docs.leerDatos(req.body);
  const { contenido, formato } = docs.leerArchivo(req.body.archivoBase64);
  const extension = docs.EXTENSIONES[formato];
  const original = typeof req.body.archivo === 'string' ? req.body.archivo.replace(/\p{Cc}/gu, '').trim() : '';
  const archivo = original.slice(0, 160) || `foto.${extension}`;
  const huella = createHash('sha256').update(contenido).digest('hex');
  // Se revisa antes de subir, para no gastar la subida, y otra vez al guardar, por si entraron dos juntos.
  await docs.resolverVinculo(datos.vinculo, productorId, db);
  await exigirNuevo(productorId, huella, contenido.length, db);

  const ruta = `${productorId}/${randomUUID()}.${extension}`;
  let guardado;
  try {
    await almacenamiento.subir(ruta, contenido, formato);
    guardado = await conBloqueo(productorId, async cliente => {
      await exigirNuevo(productorId, huella, contenido.length, cliente);
      const vinculo = await docs.resolverVinculo(datos.vinculo, productorId, cliente);
      const { rows } = await cliente.query(
        `INSERT INTO documentos (productor_id, tipo, fecha, cuit, nombre, detalle, archivo, formato, tamano, huella, ruta,
                                 comprobante_id, gasto_id, ingreso_id, envio_id, certificacion_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [
          productorId,
          datos.tipo,
          datos.fecha,
          datos.cuit,
          datos.nombre,
          datos.detalle,
          archivo,
          formato,
          contenido.length,
          huella,
          ruta,
          ...docs.columnas(vinculo)
        ]
      );
      const nuevo = await docs.buscar(rows[0].id, productorId, cliente);
      await evento(cliente, productorId, 'documento_guardado', nuevo);
      return nuevo;
    });
  } catch (err) {
    // Sin su fila, el archivo no sirve. También si la subida se cortó: pudo haber llegado igual.
    if (almacenamiento.disponible()) await almacenamiento.borrar([ruta]).catch(() => {});
    throw err;
  }
  res.status(201).json(docs.publico(guardado));
});

const exigir = async (id, productorId, cliente) => {
  const d = await docs.buscar(id, productorId, cliente);
  if (!d) fallar('Documento no encontrado', 404);
  return d;
};

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const datos = docs.leerDatos(req.body);
  const corregido = await conBloqueo(req.productorId, async cliente => {
    const actual = await exigir(id, req.productorId, cliente);
    const vinculo = await docs.resolverVinculo(datos.vinculo, req.productorId, cliente);
    const antes = await docs.resolverVinculo(actual.vinculo, req.productorId, cliente);
    const cambia = `${antes?.tipo}-${antes?.id}` !== `${vinculo?.tipo}-${vinculo?.id}`;
    if (actual.cerrado && cambia) {
      fallar('El movimiento es de un mes cerrado: el documento no se puede pasar a otro', 409);
    }
    await cliente.query(
      `UPDATE documentos SET tipo = $1, fecha = $2, cuit = $3, nombre = $4, detalle = $5, comprobante_id = $6,
              gasto_id = $7, ingreso_id = $8, envio_id = $9, certificacion_id = $10
       WHERE id = $11 AND productor_id = $12`,
      [datos.tipo, datos.fecha, datos.cuit, datos.nombre, datos.detalle, ...docs.columnas(vinculo), id, req.productorId]
    );
    return docs.buscar(id, req.productorId, cliente);
  });
  res.json(docs.publico(corregido));
});

router.get('/:id/enlace', async (req, res) => {
  const d = await exigir(Number(req.params.id), req.productorId, db);
  res.json({ url: await almacenamiento.enlace(d.ruta), segundos: almacenamiento.SEGUNDOS_ENLACE });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  await conBloqueo(req.productorId, async cliente => {
    const d = await exigir(id, req.productorId, cliente);
    if (d.cerrado) fallar('El movimiento es de un mes cerrado: el documento no se puede borrar', 409);
    await cliente.query('DELETE FROM documentos WHERE id = $1', [d.id]);
    await evento(cliente, req.productorId, 'documento_borrado', d);
    // Al final: si el archivo no se pudo borrar, la fila tampoco se borra.
    await almacenamiento.borrar([d.ruta]);
  });
  res.json({ id });
});

module.exports = router;
