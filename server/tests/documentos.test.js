const { app, request, registrar, cerrarDb } = require('./helpers');
const db = require('../src/db');
const documentos = require('../src/services/documentos');
const { crear } = require('./almacenamientoSimulado');

const LLAVE = 'sb_secret_solo_para_tests';
const nube = crear();

beforeAll(async () => {
  await new Promise(listo => nube.servidor.listen(0, '127.0.0.1', listo));
  process.env.SUPABASE_URL = `http://127.0.0.1:${nube.servidor.address().port}/`;
  process.env.SUPABASE_SECRET_KEY = LLAVE;
});
afterEach(() => {
  nube.estado.falla = null;
  process.env.SUPABASE_SECRET_KEY = LLAVE;
  jest.restoreAllMocks();
});
afterAll(async () => {
  nube.servidor.closeAllConnections();
  await new Promise(listo => nube.servidor.close(listo));
  await cerrarDb();
});

let n = 0;
const pdf = (texto = `archivo ${(n += 1)}`) => Buffer.from(`%PDF-1.4\n${texto}`);
const datos = (cambios = {}) => ({
  tipo: 'factura',
  fecha: '2026-06-10',
  nombre: 'Agroinsumos Ejemplo',
  cuit: '30-00000003-1',
  detalle: 'Fertilizante',
  archivo: 'factura.pdf',
  archivoBase64: pdf().toString('base64'),
  ...cambios
});
const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
const subir = (u, cambios) => enviar(u, 'post', '/documentos', datos(cambios));
const listar = async (u, filtro = '') => (await enviar(u, 'get', `/documentos${filtro}`)).body;
const deProductor = u => [...nube.archivos.keys()].filter(r => r.startsWith(`${u.productor.id}/`));
const callar = () => jest.spyOn(console, 'error').mockImplementation(() => {});

async function conIva() {
  const u = await registrar();
  await enviar(u, 'put', '/iva/config', {
    cuit: '30-00000009-0',
    razonSocial: 'Finca Ejemplo',
    condicion: 'responsable_inscripto',
    periodoInicial: '2026-06',
    saldoTecnicoInicial: 0,
    saldoLibreInicial: 0
  });
  return u;
}
async function comprar(u, cambios = {}) {
  const res = await enviar(u, 'post', '/comprobantes', {
    operacion: 'compra',
    tipo: 'FA',
    puntoVenta: 4,
    numero: (n += 1),
    fecha: '2026-06-10',
    cuit: '30-00000003-1',
    razonSocial: 'Agroinsumos Ejemplo',
    detalle: 'Fertilizante',
    alicuotas: [{ alicuota: 21, neto: 1000 }],
    ...cambios
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body;
}
const gastar = async (u, cambios = {}) =>
  (
    await enviar(u, 'post', '/gastos', {
      loteId: u.loteId,
      concepto: 'Gasoil',
      monto: 500,
      estado: 'pagado',
      fecha: '2026-06-12',
      ...cambios
    })
  ).body;

describe('subir y ver', () => {
  test('guarda el archivo, lo lista, da un enlace que lo abre y lo borra', async () => {
    const u = await registrar();
    const contenido = pdf();
    const res = await subir(u, { archivoBase64: contenido.toString('base64') });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tipo: 'factura',
      fecha: '2026-06-10',
      periodo: '2026-06',
      cuit: '30000000031',
      archivo: 'factura.pdf',
      formato: 'application/pdf',
      tamano: contenido.length,
      vinculo: null,
      cerrado: false
    });

    const lista = await listar(u, '?periodo=2026-06');
    expect(lista.documentos).toHaveLength(1);
    expect(lista.espacio.usado).toBe(contenido.length);
    expect(lista.disponible).toBe(true);
    expect((await listar(u, '?periodo=2026-07')).documentos).toHaveLength(0);
    expect((await listar(u)).documentos).toHaveLength(1);

    const { url, segundos } = (await enviar(u, 'get', `/documentos/${res.body.id}/enlace`)).body;
    expect(segundos).toBe(300);
    expect(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(contenido)).toBe(true);

    expect((await enviar(u, 'delete', `/documentos/${res.body.id}`)).status).toBe(200);
    expect(deProductor(u)).toHaveLength(0);
    expect((await listar(u)).espacio.usado).toBe(0);
  });

  test('reconoce el formato por el contenido, no por el nombre', async () => {
    const u = await registrar();
    const casos = [
      [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]), 'image/jpeg'],
      [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]), 'image/png'],
      [Buffer.from('RIFF0000WEBPVP8 '), 'image/webp']
    ];
    for (const [contenido, formato] of casos) {
      const res = await subir(u, { archivo: 'cualquiera.pdf', archivoBase64: contenido.toString('base64') });
      expect([res.status, res.body.formato]).toEqual([201, formato]);
    }
    expect([...nube.archivos].filter(([r]) => deProductor(u).includes(r)).map(([, a]) => a.tipo)).toEqual(
      casos.map(c => c[1])
    );
  });

  test('rechaza lo que no es foto ni PDF, lo vacío, lo pesado y los datos inválidos', async () => {
    const u = await registrar();
    const b64 = t => Buffer.from(t).toString('base64');
    const casos = [
      [{ archivoBase64: b64('<html><script>1</script></html>'), archivo: 'factura.pdf' }, 400],
      [{ archivoBase64: b64('<svg onload="1"/>') }, 400],
      [{ archivoBase64: '' }, 400],
      [{ archivoBase64: '****' }, 400],
      [{ archivoBase64: { a: 1 } }, 400],
      [{ archivoBase64: Buffer.concat([pdf(), Buffer.alloc(10 * 1024 * 1024)]).toString('base64') }, 413],
      [{ tipo: 'foto' }, 400],
      [{ fecha: '' }, 400],
      [{ fecha: '10/06/2026' }, 400],
      [{ nombre: ' ' }, 400],
      [{ cuit: '30-00000003-2' }, 400],
      [{ vinculo: { tipo: 'productores', id: 1 } }, 400],
      [{ vinculo: { tipo: 'constructor', id: 1 } }, 400],
      [{ vinculo: { tipo: 'envio', id: 'x' } }, 400]
    ];
    for (const [cambios, status] of casos) {
      const res = await subir(u, cambios);
      expect([JSON.stringify(cambios).slice(0, 60), res.status]).toEqual([
        JSON.stringify(cambios).slice(0, 60),
        status
      ]);
    }
    expect(deProductor(u)).toHaveLength(0);
    expect((await enviar(u, 'get', '/documentos?periodo=2026-13')).status).toBe(400);
    expect((await enviar(u, 'get', '/documentos?vinculo=lote-1')).status).toBe(400);
  });

  test('el mismo archivo dos veces avisa cuál es, aunque lleguen juntos', async () => {
    const u = await registrar();
    const archivoBase64 = pdf().toString('base64');
    const juntos = await Promise.all([subir(u, { archivoBase64 }), subir(u, { archivoBase64 })]);
    expect(juntos.map(r => r.status).sort()).toEqual([201, 409]);
    expect(juntos.find(r => r.status === 409).body.error).toContain('Agroinsumos Ejemplo, 10/06/2026');
    expect(deProductor(u)).toHaveLength(1);
    // Otro productor sí puede tener el mismo.
    expect((await subir(await registrar(), { archivoBase64 })).status).toBe(201);
  });

  test('respeta el espacio de cada productor', async () => {
    const u = await registrar();
    const { id } = (await subir(u)).body;
    await db.query('UPDATE documentos SET tamano = $1 WHERE id = $2', [300 * 1024 * 1024 - 5, id]);
    const res = await subir(u);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('espacio');
    expect(deProductor(u)).toHaveLength(1);
  });
});

describe('si algo falla', () => {
  test('sin almacenamiento configurado, la lista anda y subir avisa', async () => {
    const u = await registrar();
    callar();
    delete process.env.SUPABASE_SECRET_KEY;
    expect((await listar(u)).disponible).toBe(false);
    expect((await subir(u)).status).toBe(503);
  });

  test('si la base falla después de subir, el archivo no queda', async () => {
    const u = await registrar();
    callar();
    jest.spyOn(documentos, 'buscar').mockRejectedValueOnce(new Error('base caída'));
    expect((await subir(u)).status).toBe(500);
    jest.restoreAllMocks();
    expect(deProductor(u)).toHaveLength(0);
    expect((await listar(u)).documentos).toHaveLength(0);
  });

  test('si el almacenamiento falla, no queda la fila; y al borrar, no se pierde', async () => {
    const u = await registrar();
    const log = callar();
    nube.estado.falla = metodo => metodo === 'POST';
    expect((await subir(u)).status).toBe(503);
    nube.estado.falla = null;
    const { id } = (await subir(u)).body;
    nube.estado.falla = metodo => metodo === 'DELETE';
    expect((await enviar(u, 'delete', `/documentos/${id}`)).status).toBe(503);
    nube.estado.falla = null;
    expect((await listar(u)).documentos.map(d => d.id)).toEqual([id]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(LLAVE);
  });

  test('la llave y la ruta interna no salen en ninguna respuesta', async () => {
    const u = await registrar();
    const alta = await subir(u);
    const respuestas = [
      alta.body,
      await listar(u),
      (await enviar(u, 'get', `/documentos/${alta.body.id}/enlace`)).body,
      (await enviar(u, 'get', '/cuenta/exportar')).body
    ];
    const texto = JSON.stringify(respuestas);
    expect(texto).not.toContain(LLAVE);
    expect(JSON.stringify([respuestas[0], respuestas[1], respuestas[3]])).not.toContain(deProductor(u)[0]);
    expect([...nube.estado.llaves]).toEqual([LLAVE]);
  });
});

describe('a qué movimiento corresponde', () => {
  test('se ve desde el envío y se puede pasar a otro o desvincular', async () => {
    const u = await registrar();
    const envio = async () =>
      (
        await enviar(u, 'post', '/envios', {
          loteId: u.loteId,
          fecha: '2026-06-20',
          kg: 1000,
          destinoNombre: 'Conservera Ejemplo'
        })
      ).body.id;
    const [a, b] = [await envio(), await envio()];
    const d = (await subir(u, { tipo: 'remito', vinculo: { tipo: 'envio', id: a } })).body;
    expect(d.vinculo).toMatchObject({ tipo: 'envio', id: a, nombre: 'Conservera Ejemplo', fecha: '2026-06-20' });
    expect((await listar(u, `?vinculo=envio-${a}`)).documentos).toHaveLength(1);
    expect((await listar(u, `?vinculo=envio-${b}`)).documentos).toHaveLength(0);

    const pasar = vinculo => enviar(u, 'put', `/documentos/${d.id}`, datos({ tipo: 'dtv', vinculo }));
    expect((await pasar({ tipo: 'envio', id: b })).body).toMatchObject({ tipo: 'dtv', vinculo: { id: b } });
    expect((await pasar(null)).body.vinculo).toBeNull();
  });

  test('una factura repartida lleva su archivo una vez y se ve desde cada gasto', async () => {
    const u = await conIva();
    const c = await comprar(u, { reparto: [{ loteId: u.loteId, monto: 1210 }] });
    const suelta = await comprar(u);
    const [gasto] = (await enviar(u, 'get', '/gastos')).body.filter(g => g.comprobante_id === c.id);
    expect((await listar(u, '?periodo=2026-06')).faltan.map(f => f.id).sort()).toEqual([c.id, suelta.id].sort());

    const d = (await subir(u, { vinculo: { tipo: 'gasto', id: gasto.id } })).body;
    expect(d.vinculo).toMatchObject({ tipo: 'comprobante', id: c.id, importe: 1210 });
    for (const v of [`gasto-${gasto.id}`, `comprobante-${c.id}`]) {
      expect((await listar(u, `?vinculo=${v}`)).documentos.map(x => x.id)).toEqual([d.id]);
    }
    expect((await listar(u, `?vinculo=gasto-${gasto.id}`)).movimiento).toMatchObject({ tipo: 'comprobante', id: c.id });
    expect((await listar(u, '?periodo=2026-06')).faltan.map(f => f.id)).toEqual([suelta.id]);
  });

  test('el archivo de un gasto cuenta para el comprobante que se le une después', async () => {
    const u = await conIva();
    const g = await gastar(u);
    const d = (await subir(u, { vinculo: { tipo: 'gasto', id: g.id } })).body;
    expect(d.vinculo.tipo).toBe('gasto');
    const c = await comprar(u, { gastoIds: [g.id] });
    expect((await listar(u, `?vinculo=comprobante-${c.id}`)).documentos.map(x => x.id)).toEqual([d.id]);
    expect((await listar(u, '?periodo=2026-06')).faltan).toHaveLength(0);
  });

  test('entra en el mes del comprobante, y si se borra el movimiento el documento queda', async () => {
    const u = await conIva();
    const c = await comprar(u, { fecha: '2026-06-28', periodo: '2026-07' });
    await subir(u, { fecha: '2026-06-28', vinculo: { tipo: 'comprobante', id: c.id } });
    expect((await listar(u, '?periodo=2026-07')).documentos).toHaveLength(1);

    const g = await gastar(u);
    const d = (await subir(u, { vinculo: { tipo: 'gasto', id: g.id } })).body;
    expect((await enviar(u, 'delete', `/gastos/${g.id}`)).status).toBeLessThan(300);
    expect((await listar(u)).documentos.find(x => x.id === d.id).vinculo).toBeNull();
  });

  test('ofrece los movimientos una sola vez, con sus datos', async () => {
    const u = await conIva();
    const c = await comprar(u, { reparto: [{ loteId: u.loteId, monto: 1210 }] });
    const g = await gastar(u);
    const { body } = await enviar(u, 'get', '/documentos/movimientos');
    expect(body.map(m => `${m.tipo}-${m.id}`)).toEqual([`comprobante-${c.id}`, `gasto-${g.id}`]);
    expect(body[0]).toMatchObject({
      clase: 'compra',
      nombre: 'Agroinsumos Ejemplo',
      fecha: '2026-06-10',
      importe: 1210
    });
  });
});

describe('meses cerrados', () => {
  test('con el IVA cerrado no se borra ni se pasa a otro, pero se corrige y se agrega', async () => {
    const u = await conIva();
    const c = await comprar(u);
    const vinculo = { tipo: 'comprobante', id: c.id };
    const d = (await subir(u, { vinculo })).body;
    expect((await enviar(u, 'post', '/iva/periodos/2026-06/cerrar', {})).status).toBeLessThan(300);

    expect((await listar(u)).documentos[0].cerrado).toBe(true);
    expect((await enviar(u, 'delete', `/documentos/${d.id}`)).status).toBe(409);
    expect((await enviar(u, 'put', `/documentos/${d.id}`, datos({ vinculo: null }))).status).toBe(409);
    const corregido = await enviar(u, 'put', `/documentos/${d.id}`, datos({ detalle: 'Urea', vinculo }));
    expect([corregido.status, corregido.body.detalle]).toEqual([200, 'Urea']);
    expect((await subir(u, { vinculo })).status).toBe(201);
    expect(deProductor(u)).toHaveLength(2);
  });

  test('con el mes contable cerrado no se borra el de un gasto', async () => {
    const u = await registrar();
    const g = await gastar(u);
    const d = (await subir(u, { vinculo: { tipo: 'gasto', id: g.id } })).body;
    const suelto = (await subir(u)).body;
    await db.query("INSERT INTO periodos_contables (productor_id, periodo) VALUES ($1, '2026-06')", [u.productor.id]);
    expect((await enviar(u, 'delete', `/documentos/${d.id}`)).status).toBe(409);
    expect((await enviar(u, 'delete', `/documentos/${suelto.id}`)).status).toBe(200);
  });
});

describe('cada productor ve lo suyo', () => {
  test('lo de otro no se ve, no se abre, no se corrige, no se borra ni se vincula', async () => {
    const [a, b] = [await registrar(), await registrar()];
    const g = await gastar(a);
    const d = (await subir(a, { vinculo: { tipo: 'gasto', id: g.id } })).body;
    expect((await listar(b)).documentos).toHaveLength(0);
    expect((await enviar(b, 'get', `/documentos?vinculo=gasto-${g.id}`)).status).toBe(404);
    expect((await enviar(b, 'get', `/documentos/${d.id}/enlace`)).status).toBe(404);
    expect((await enviar(b, 'put', `/documentos/${d.id}`, datos())).status).toBe(404);
    expect((await enviar(b, 'delete', `/documentos/${d.id}`)).status).toBe(404);
    expect((await subir(b, { vinculo: { tipo: 'gasto', id: g.id } })).status).toBe(404);
    expect(deProductor(b)).toHaveLength(0);
    expect((await request(app).get('/api/documentos')).status).toBe(401);
  });

  test('borrar la cuenta borra sus archivos, también los que quedaron sueltos, y no los de otro', async () => {
    const [a, b] = [await registrar(), await registrar()];
    await subir(a);
    await subir(b);
    nube.archivos.set(`${a.productor.id}/suelto.pdf`, { contenido: pdf(), tipo: 'application/pdf' });
    callar();
    nube.estado.falla = metodo => metodo === 'DELETE';
    const borrar = () => enviar(a, 'delete', '/cuenta', { password: 'secreta123' });
    expect((await borrar()).status).toBe(503);
    expect((await enviar(a, 'get', '/cuenta/exportar')).body.documentos).toHaveLength(1);
    nube.estado.falla = null;
    expect((await borrar()).status).toBe(200);
    expect(deProductor(a)).toHaveLength(0);
    expect(deProductor(b)).toHaveLength(1);
  });
});
