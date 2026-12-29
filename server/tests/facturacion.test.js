const { app, request, registrar, cerrarDb } = require('./helpers');
const simulado = require('./arcaSimulado');
const db = require('../src/db');
const arca = require('../src/services/arca');
const { cifrar, descifrar } = require('../src/services/cifrado');
const { hoy } = require('../src/services/fechas');

afterAll(cerrarDb);
beforeEach(() => {
  simulado.falla = null;
});

const MES = hoy().slice(0, 7);
const correr = dias => new Date(Date.parse(hoy()) + dias * 86400000).toISOString().slice(0, 10);

// Cada productor con su CUIT: la numeración del ARCA simulado es por CUIT.
let sufijo = 100;
function cuitNuevo() {
  for (;;) {
    sufijo += 1;
    const base = `20${String(sufijo).padStart(8, '0')}`;
    const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((s, p, i) => s + p * Number(base[i]), 0);
    const resto = (11 - (suma % 11)) % 11;
    if (resto !== 10) return base + resto;
  }
}

const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
async function hacer(u, metodo, ruta, body) {
  const res = await enviar(u, metodo, ruta, body);
  if (res.status >= 300) throw new Error(`${metodo} ${ruta}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

const EMISOR = { domicilio: 'Ruta 40, Tunuyán', ingresosBrutos: '123456', inicioActividades: '2010-01-01' };
const FABRICA = { razonSocial: 'Conservera Ejemplo', documento: '30-00000001-5', condicion: 'responsable_inscripto' };

async function fiscal(cambios = {}) {
  const u = await registrar();
  u.cuit = cuitNuevo();
  await hacer(u, 'put', '/iva/config', {
    cuit: u.cuit,
    razonSocial: 'Finca Ñandú',
    condicion: 'responsable_inscripto',
    periodoInicial: '2026-01',
    saldoTecnicoInicial: 0,
    saldoLibreInicial: 0,
    ...cambios
  });
  return u;
}

async function certificar(u, ambiente) {
  const { conexiones } = await hacer(u, 'post', '/facturacion/conexion/pedido', { ambiente });
  await hacer(u, 'put', '/facturacion/conexion/certificado', {
    ambiente,
    certificado: simulado.certificar(conexiones[ambiente].pedido)
  });
  await hacer(u, 'put', '/facturacion/conexion', { ambiente, puntoVenta: ambiente === 'prueba' ? 1 : 5 });
  await hacer(u, 'post', '/facturacion/conexion/probar', { ambiente });
}

const factura = (u, cambios = {}) => ({
  clienteId: u.fabrica,
  renglones: [{ descripcion: 'Durazno para industria', cantidad: 12000, precio: 320, alicuota: 10.5 }],
  ...cambios
});
const emitir = (u, cambios) => enviar(u, 'post', '/facturas', factura(u, cambios));
const listar = u => hacer(u, 'get', `/facturas?periodo=${MES}`);
const ventas = u => hacer(u, 'get', `/comprobantes?periodo=${MES}&operacion=venta`);

// Listo para emitir: en prueba, o en producción con el recorrido completo.
async function listo(ambiente = 'produccion') {
  const u = await fiscal();
  await hacer(u, 'put', '/facturacion/config', EMISOR);
  u.fabrica = (await hacer(u, 'post', '/facturacion/clientes', FABRICA)).id;
  await certificar(u, 'prueba');
  if (ambiente === 'produccion') {
    expect((await emitir(u)).status).toBe(201);
    await certificar(u, 'produccion');
    await hacer(u, 'put', '/facturacion/ambiente', { ambiente, confirmar: true });
  }
  return u;
}
// Como si hubiera pasado el tiempo de espera de la respuesta.
const pasarElTiempo = id =>
  db.query("UPDATE facturas SET enviada_en = now() - interval '2 minutes' WHERE id = $1", [id]);
async function pendiente(u, falla, cambios) {
  simulado.falla = falla;
  const res = await emitir(u, cambios);
  expect(res.status).toBe(202);
  expect(res.body).toMatchObject({ estado: 'pendiente', cae: null });
  await pasarElTiempo(res.body.id);
  return res.body;
}

describe('Conexión con ARCA', () => {
  test('sin datos fiscales no se puede empezar', async () => {
    const u = await registrar();
    expect((await enviar(u, 'get', '/facturacion/config')).body).toMatchObject({ fiscal: null, emisor: null });
    expect((await enviar(u, 'put', '/facturacion/config', EMISOR)).status).toBe(409);
    expect((await emitir(u)).status).toBe(409);
  });

  test('un monotributista no emite A ni B', async () => {
    const u = await fiscal({ condicion: 'monotributo' });
    await hacer(u, 'put', '/facturacion/config', EMISOR);
    const res = await emitir(u);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/responsable inscripto/);
  });

  test('las claves privadas y el permiso se guardan cifrados y nunca salen', async () => {
    const u = await listo('prueba');
    const { rows } = await db.query('SELECT * FROM conexiones_arca WHERE productor_id = $1', [u.productor.id]);
    expect(descifrar(rows[0].clave_certificado, `${u.productor.id}:prueba`)).toContain('BEGIN RSA PRIVATE KEY');
    expect(JSON.stringify(rows)).not.toMatch(/PRIVATE KEY|TOKEN==|FIRMA==/);
    await hacer(u, 'post', '/facturacion/conexion/pedido', { ambiente: 'prueba' });
    const config = JSON.stringify(await hacer(u, 'get', '/facturacion/config'));
    expect(config).toContain('BEGIN CERTIFICATE REQUEST');
    expect(config).not.toMatch(/PRIVATE KEY|TOKEN==|FIRMA==|clave/i);
    expect(config).not.toContain(rows[0].clave_certificado);
  });

  test('lo cifrado para un productor no sirve en otro, ni alterado', () => {
    const c = cifrar('secreto', '1:prueba');
    expect(descifrar(c, '1:prueba')).toBe('secreto');
    expect(() => descifrar(c, '2:prueba')).toThrow(/generar uno nuevo/);
    const roto = Buffer.from(c, 'base64');
    roto[30] ^= 1;
    expect(() => descifrar(roto.toString('base64'), '1:prueba')).toThrow(/generar uno nuevo/);
  });

  test('rechaza un certificado ajeno, vencido o que no es un certificado', async () => {
    const [u, otro] = [await fiscal(), await fiscal()];
    const pedido = async x =>
      (await hacer(x, 'post', '/facturacion/conexion/pedido', { ambiente: 'prueba' })).conexiones.prueba.pedido;
    const [propio, ajeno] = [await pedido(u), await pedido(otro)];
    const subir = certificado =>
      enviar(u, 'put', '/facturacion/conexion/certificado', { ambiente: 'prueba', certificado });
    expect((await subir('hola')).body.error).toMatch(/no es un certificado/);
    expect((await subir(simulado.certificar(ajeno))).body.error).toMatch(/no corresponde/);
    expect((await subir(simulado.certificar(propio, { dias: -1 }))).body.error).toMatch(/vencido/);
    expect((await subir(simulado.certificar(propio))).status).toBe(200);
  });

  test('renovar el certificado no corta el que está en uso', async () => {
    const u = await listo('prueba');
    await hacer(u, 'post', '/facturacion/conexion/pedido', { ambiente: 'prueba' });
    expect((await emitir(u)).status).toBe(201);
  });

  test('el permiso se reutiliza, también con pedidos simultáneos', async () => {
    const u = await listo('prueba');
    const antes = simulado.permisos;
    expect((await emitir(u)).status).toBe(201);
    expect(simulado.permisos).toBe(antes);
    await db.query('UPDATE conexiones_arca SET ticket = NULL WHERE productor_id = $1', [u.productor.id]);
    const probar = () => enviar(u, 'post', '/facturacion/conexion/probar', { ambiente: 'prueba' });
    const respuestas = await Promise.all([probar(), probar(), probar()]);
    expect(respuestas.map(r => r.status)).toEqual([200, 200, 200]);
    expect(simulado.permisos).toBe(antes + 1);
  });

  test('si otro pedido guardó el permiso después de leer la conexión, no se pide otro', async () => {
    const u = await listo('prueba');
    const antes = simulado.permisos;
    const original = db.query;
    let vieja = true;
    const espia = jest.spyOn(db, 'query').mockImplementation(async (...args) => {
      const res = await original.apply(db, args);
      // La primera lectura todavía no ve el permiso, aunque ya está guardado.
      if (vieja && String(args[0]).startsWith('SELECT * FROM conexiones_arca')) {
        vieja = false;
        res.rows[0].ticket = null;
      }
      return res;
    });
    const res = await emitir(u);
    espia.mockRestore();
    expect(res.status).toBe(201);
    expect(vieja).toBe(false);
    expect(simulado.permisos).toBe(antes);
  });

  test('sin certificado, probar solo dice si ARCA responde', async () => {
    const u = await fiscal();
    const res = await enviar(u, 'post', '/facturacion/conexion/probar', { ambiente: 'prueba' });
    expect(res.body).toEqual({ servidores: true, lista: false });
  });

  test('a producción se pasa con una factura de prueba, la conexión probada y confirmando', async () => {
    const u = await listo('prueba');
    const pasar = extra => enviar(u, 'put', '/facturacion/ambiente', { ambiente: 'produccion', ...extra });
    expect((await pasar()).status).toBe(400);
    expect((await pasar({ confirmar: true })).body.error).toMatch(/modo prueba/);
    await emitir(u);
    expect((await pasar({ confirmar: true })).body.error).toMatch(/probá la conexión/);
    await certificar(u, 'produccion');
    expect((await pasar({ confirmar: true })).body.ambiente).toBe('produccion');
  });

  test('si cambia el CUIT, el certificado viejo no se usa', async () => {
    const u = await listo('prueba');
    await db.query("UPDATE config_fiscal SET cuit = '30000000090' WHERE productor_id = $1", [u.productor.id]);
    expect((await emitir(u)).body.error).toMatch(/otro CUIT/);
  });
});

describe('Clientes', () => {
  test('valida CUIT y DNI, y no los repite', async () => {
    const u = await registrar();
    const crear = cambios => enviar(u, 'post', '/facturacion/clientes', { ...FABRICA, ...cambios });
    expect((await crear()).body).toMatchObject({ documento: '30000000015', empresaGrande: false, activo: true });
    expect((await crear()).status).toBe(409);
    expect((await crear({ documento: '30-00000001-4' })).status).toBe(400);
    expect((await crear({ documento: '12.345.678' })).status).toBe(400);
    const dni = await crear({ documento: '12.345.678', condicion: 'consumidor_final' });
    expect(dni.body.documento).toBe('12345678');
    const cambio = await enviar(u, 'put', `/facturacion/clientes/${dni.body.id}`, {
      ...FABRICA,
      documento: '30000000023',
      activo: false
    });
    expect(cambio.body).toMatchObject({ documento: '30000000023', activo: false });
  });
});

describe('Emitir', () => {
  test('factura A: CAE, IVA ventas y diario con los mismos importes', async () => {
    const u = await listo();
    await hacer(u, 'put', '/contabilidad/config', { periodoInicial: MES });
    const res = await emitir(u);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      estado: 'autorizada',
      tipo: 'FA',
      puntoVenta: 5,
      numero: 1,
      neto: 3840000,
      iva: 403200,
      total: 4243200,
      emisor: { domicilio: EMISOR.domicilio, cuit: u.cuit },
      cliente: { documento: '30000000015' }
    });
    expect(res.body.cae).toMatch(/^\d{14}$/);

    const xml = simulado.pedidos.at(-1);
    for (const esperado of [
      '<CbteTipo>1</CbteTipo>',
      '<Concepto>1</Concepto>',
      '<DocTipo>80</DocTipo>',
      '<DocNro>30000000015</DocNro>',
      '<ImpTotal>4243200.00</ImpTotal>',
      '<ImpNeto>3840000.00</ImpNeto>',
      '<ImpIVA>403200.00</ImpIVA>',
      '<CondicionIVAReceptorId>1</CondicionIVAReceptorId>',
      '<AlicIva><Id>4</Id><BaseImp>3840000.00</BaseImp><Importe>403200.00</Importe></AlicIva>'
    ])
      expect(xml).toContain(esperado);
    expect(xml).not.toContain('CbtesAsoc');

    const libro = await ventas(u);
    expect(libro).toHaveLength(1);
    expect(libro[0]).toMatchObject({
      tipo: 'FA',
      punto_venta: 5,
      numero: 1,
      total: 4243200,
      cuit: '30000000015',
      factura_id: res.body.id
    });
    expect((await hacer(u, 'get', `/iva/posicion?periodo=${MES}`)).debito).toBe(403200);
    const { asientos } = await hacer(u, 'get', `/contabilidad/diario?periodo=${MES}`);
    expect(asientos).toHaveLength(1);
    expect(asientos[0].lineas.map(l => l.debe - l.haber)).toEqual([4243200, -3840000, -403200]);
  });

  test('el QR lleva los datos que define ARCA', async () => {
    const u = await listo();
    const { body } = await emitir(u);
    const [url, datos] = body.qr.split('?p=');
    expect(url).toBe('https://www.arca.gob.ar/fe/qr/');
    expect(JSON.parse(Buffer.from(datos, 'base64'))).toEqual({
      ver: 1,
      fecha: hoy(),
      cuit: Number(u.cuit),
      ptoVta: 5,
      tipoCmp: 1,
      nroCmp: 1,
      importe: 4243200,
      moneda: 'PES',
      ctz: 1,
      tipoDocRec: 80,
      nroDocRec: 30000000015,
      tipoCodAut: 'E',
      codAut: Number(body.cae)
    });
  });

  test('en modo prueba no entra en IVA ni lleva QR', async () => {
    const u = await listo('prueba');
    const { body } = await emitir(u);
    expect(body).toMatchObject({ ambiente: 'prueba', estado: 'autorizada', qr: null, comprobanteId: null });
    expect(await ventas(u)).toHaveLength(0);
  });

  test('la letra sale de la condición del cliente', async () => {
    const u = await listo('prueba');
    const con = async (condicion, documento) =>
      (await hacer(u, 'post', '/facturacion/clientes', { razonSocial: condicion, condicion, documento })).id;
    const tipo = async clienteId => (await emitir(u, { clienteId })).body.tipo;
    expect(await tipo(await con('monotributo', '30000000023'))).toBe('FA');
    expect(simulado.pedidos.at(-1)).toContain('<CondicionIVAReceptorId>6<');
    expect(await tipo(await con('exento', '30000000031'))).toBe('FB');
    expect(simulado.pedidos.at(-1)).toContain('<CondicionIVAReceptorId>4<');
    expect(await tipo(await con('consumidor_final', '12345678'))).toBe('FB');
    expect(simulado.pedidos.at(-1)).toContain('<DocTipo>96</DocTipo><DocNro>12345678</DocNro>');
    expect(await tipo(null)).toBe('FB');
    expect(simulado.pedidos.at(-1)).toContain('<DocTipo>99</DocTipo><DocNro>0</DocNro>');
  });

  test('varias alícuotas y centavos: el IVA va sobre la suma de cada una', async () => {
    const u = await listo('prueba');
    const { body } = await emitir(u, {
      renglones: [
        { descripcion: 'Durazno', cantidad: 33.33, precio: 10.01, alicuota: 10.5 },
        { descripcion: 'Ciruela', cantidad: 1, precio: 0.07, alicuota: 10.5 },
        { descripcion: 'Bins', unidad: 'unidad', cantidad: 2, precio: 100.05, alicuota: 21 }
      ]
    });
    expect(body.alicuotas).toEqual([
      { alicuota: 10.5, neto: 333.7, iva: 35.04 },
      { alicuota: 21, neto: 200.1, iva: 42.02 }
    ]);
    expect(body.total).toBe(610.86);
  });

  test('avisa cuando corresponde Factura de Crédito y no la manda', async () => {
    const u = await listo('prueba');
    const { id } = await hacer(u, 'post', '/facturacion/clientes', {
      ...FABRICA,
      documento: '30000000023',
      empresaGrande: true
    });
    const antes = simulado.pedidos.length;
    // Neto justo para llegar al tope de $ 5.549.862, y un peso menos.
    const con = precio =>
      emitir(u, { clienteId: id, renglones: [{ descripcion: 'Durazno', cantidad: 1, precio, alicuota: 0 }] });
    const res = await con(5549862);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Factura de Crédito Electrónica/);
    expect(simulado.pedidos).toHaveLength(antes);
    expect((await con(5549861)).status).toBe(201);
  });

  test('desde $ 10.000.000 hay que identificar al consumidor final', async () => {
    const u = await listo('prueba');
    const con = precio =>
      emitir(u, { clienteId: null, renglones: [{ descripcion: 'Durazno', cantidad: 1, precio, alicuota: 0 }] });
    expect((await con(10000000)).body.error).toMatch(/identificar/);
    expect((await con(9999999)).status).toBe(201);
  });

  test('controla fechas y renglones antes de llamar a ARCA', async () => {
    const u = await listo('prueba');
    const antes = simulado.pedidos.length;
    for (const cambios of [
      { fecha: correr(-6) },
      { fecha: correr(6) },
      { fecha: '29/12/2026' },
      { renglones: [] },
      { renglones: [{ descripcion: 'x', cantidad: 0, precio: 1, alicuota: 21 }] },
      { renglones: [{ descripcion: 'x', cantidad: 1, precio: 1, alicuota: 15 }] }
    ])
      expect((await emitir(u, cambios)).status).toBe(400);
    expect((await emitir(u, { clienteId: 999999 })).status).toBe(404);
    expect(simulado.pedidos).toHaveLength(antes);
    expect((await emitir(u)).status).toBe(201);
    expect((await emitir(u, { fecha: correr(-1) })).body.error).toMatch(/no puede ser anterior/);
  });

  test('con el mes de IVA cerrado no se emite', async () => {
    const u = await listo();
    await hacer(u, 'post', `/iva/periodos/${MES}/cerrar`);
    const antes = simulado.pedidos.length;
    expect((await emitir(u)).status).toBe(409);
    expect(simulado.pedidos).toHaveLength(antes);
  });

  test('un rechazo muestra el motivo, no entra en IVA y no gasta el número', async () => {
    const u = await listo();
    simulado.falla = 'rechazo';
    const res = await emitir(u);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/factura de crédito electrónica.*10192/);
    expect(await ventas(u)).toHaveLength(0);
    expect((await emitir(u)).body.numero).toBe(1);
  });

  test('dos emisiones a la vez no repiten número', async () => {
    const u = await listo();
    const respuestas = await Promise.all([emitir(u), emitir(u), emitir(u)]);
    const emitidas = respuestas.filter(r => r.status === 201).map(r => r.body.numero);
    expect(respuestas.every(r => [201, 409].includes(r.status))).toBe(true);
    expect(emitidas.length).toBeGreaterThan(0);
    expect(new Set(emitidas).size).toBe(emitidas.length);
    expect(await ventas(u)).toHaveLength(emitidas.length);
    expect(simulado.comprobantes.get(`${u.cuit}-5-1`)).toHaveLength(emitidas.length);
  });

  test('un comprobante con CAE no se corrige ni se anula desde IVA', async () => {
    const u = await listo();
    await emitir(u);
    const [c] = await ventas(u);
    const cambio = await enviar(u, 'put', `/comprobantes/${c.id}`, {
      operacion: 'venta',
      tipo: 'FA',
      puntoVenta: 5,
      numero: 1,
      fecha: hoy(),
      cuit: '30000000015',
      razonSocial: 'Otro',
      detalle: 'x',
      alicuotas: [{ alicuota: 21, neto: 1 }]
    });
    expect(cambio.status).toBe(409);
    expect((await enviar(u, 'post', `/comprobantes/${c.id}/anular`)).status).toBe(409);
    expect(await ventas(u)).toEqual([c]);
  });

  test('si ya estaba cargada a mano en IVA, no se duplica', async () => {
    const u = await listo();
    await hacer(u, 'post', '/comprobantes', {
      operacion: 'venta',
      tipo: 'FA',
      puntoVenta: 5,
      numero: 1,
      fecha: hoy(),
      cuit: '30000000015',
      razonSocial: 'A mano',
      detalle: 'x',
      alicuotas: [{ alicuota: 21, neto: 1 }]
    });
    expect((await emitir(u)).status).toBe(201);
    const libro = await ventas(u);
    expect(libro).toHaveLength(1);
    expect(libro[0]).toMatchObject({ total: 4243200, razon_social: 'Conservera Ejemplo' });
    expect(libro[0].alicuotas).toHaveLength(1);
  });
});

describe('Cuando se corta la conexión', () => {
  test('ARCA la había autorizado: se recupera el CAE y no hay una segunda factura', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-despues');
    expect(await ventas(u)).toHaveLength(0);
    const res = await hacer(u, 'post', `/facturas/${f.id}/consultar`);
    expect(res).toMatchObject({ enArca: true, factura: { estado: 'autorizada', numero: 1 } });
    expect(await ventas(u)).toHaveLength(1);
    expect(simulado.comprobantes.get(`${u.cuit}-5-1`)).toHaveLength(1);
  });

  test('reintentar una que ARCA ya tenía tampoco duplica', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-despues');
    expect((await enviar(u, 'post', `/facturas/${f.id}/reintentar`)).body.estado).toBe('autorizada');
    expect(simulado.comprobantes.get(`${u.cuit}-5-1`)).toHaveLength(1);
    expect(await ventas(u)).toHaveLength(1);
  });

  test.each(['corte-antes', 'error-interno'])(
    'ARCA no la recibió (%s): se reintenta con el mismo número',
    async falla => {
      const u = await listo();
      const f = await pendiente(u, falla);
      expect(await hacer(u, 'post', `/facturas/${f.id}/consultar`)).toMatchObject({
        enArca: false,
        factura: { estado: 'pendiente' }
      });
      const res = await enviar(u, 'post', `/facturas/${f.id}/reintentar`);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ id: f.id, numero: 1, estado: 'autorizada' });
      expect(await ventas(u)).toHaveLength(1);
    }
  );

  test('otro programa usó ese número: no se confunde con la nuestra', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-antes');
    simulado.comprobantes.set(`${u.cuit}-5-1`, [
      { cae: '71111111111111', doc: '30000000023', fecha: hoy().replace(/-/g, ''), total: '4243200.00' }
    ]);
    expect((await hacer(u, 'post', `/facturas/${f.id}/consultar`)).enArca).toBe(false);
    expect((await enviar(u, 'post', `/facturas/${f.id}/reintentar`)).body.numero).toBe(2);
  });

  test('mientras hay una sin respuesta no se emite otra igual ni se cierra el mes', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-antes');
    expect((await emitir(u)).body.error).toMatch(/sin respuesta/);
    expect((await emitir(u, { clienteId: null })).status).toBe(201);
    const cerrar = () => enviar(u, 'post', `/iva/periodos/${MES}/cerrar`);
    expect((await cerrar()).body.error).toMatch(/sin respuesta/);
    expect((await hacer(u, 'post', `/facturas/${f.id}/descartar`)).estado).toBe('descartada');
    expect((await emitir(u)).body.numero).toBe(1);
    expect((await cerrar()).status).toBe(200);
  });

  test('descartar una que ARCA sí autorizó la recupera', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-despues');
    expect((await hacer(u, 'post', `/facturas/${f.id}/descartar`)).estado).toBe('autorizada');
    expect(await ventas(u)).toHaveLength(1);
  });

  test('no se descarta una que se está reintentando desde otra pestaña', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-antes');
    const original = arca.transporte.enviar;
    const espia = jest.spyOn(arca.transporte, 'enviar').mockImplementation(async (...args) => {
      const respuesta = await original(...args);
      if (args[2].endsWith('FECompConsultar')) {
        await db.query('UPDATE facturas SET enviada_en = now() WHERE id = $1', [f.id]);
      }
      return respuesta;
    });
    const res = await enviar(u, 'post', `/facturas/${f.id}/descartar`);
    espia.mockRestore();
    expect(res.status).toBe(409);
    expect((await listar(u)).facturas[0].estado).toBe('pendiente');
  });

  test('recién enviada no se consulta: la respuesta puede estar en camino', async () => {
    const u = await listo('prueba');
    simulado.falla = 'corte-antes';
    const { body } = await emitir(u);
    for (const accion of ['consultar', 'reintentar', 'descartar']) {
      expect((await enviar(u, 'post', `/facturas/${body.id}/${accion}`)).status).toBe(409);
    }
  });

  test('dos reintentos a la vez envían una sola', async () => {
    const u = await listo();
    const f = await pendiente(u, 'corte-antes');
    await Promise.all([1, 2].map(() => enviar(u, 'post', `/facturas/${f.id}/reintentar`)));
    expect(simulado.comprobantes.get(`${u.cuit}-5-1`)).toHaveLength(1);
    expect(await ventas(u)).toHaveLength(1);
  });

  test('sin conexión antes de enviar no queda nada guardado', async () => {
    const u = await listo('prueba');
    const espia = jest.spyOn(arca.transporte, 'enviar').mockRejectedValue(new Error('sin red'));
    const res = await emitir(u);
    espia.mockRestore();
    expect(res.status).toBe(503);
    expect((await listar(u)).facturas).toHaveLength(0);
  });
});

describe('Nota de crédito', () => {
  const nota = (u, id, body = {}) =>
    enviar(u, 'post', `/facturas/${id}/nota-de-credito`, { motivo: 'Calidad', ...body });

  test('parcial y después el resto: resta en IVA y no supera la factura', async () => {
    const u = await listo();
    const f = (
      await emitir(u, { renglones: [{ descripcion: 'Durazno', cantidad: 1, precio: 100.05, alicuota: 10.5 }] })
    ).body;
    const parte = await nota(u, f.id, { netos: [{ alicuota: 10.5, neto: 33.35 }] });
    expect(parte.status).toBe(201);
    expect(parte.body).toMatchObject({
      tipo: 'NCA',
      numero: 1,
      neto: 33.35,
      iva: 3.5,
      asociada: { id: f.id, numero: 1 }
    });
    const xml = simulado.pedidos.at(-1);
    expect(xml).toContain('<CbteTipo>3</CbteTipo>');
    expect(xml).toContain(`<CbteAsoc><Tipo>1</Tipo><PtoVta>5</PtoVta><Nro>1</Nro><Cuit>${u.cuit}</Cuit>`);
    expect((await nota(u, f.id, { netos: [{ alicuota: 10.5, neto: 66.71 }] })).status).toBe(409);
    expect((await nota(u, f.id, { netos: [{ alicuota: 21, neto: 1 }] })).status).toBe(400);
    const resto = (await nota(u, f.id)).body;
    expect(resto.neto).toBe(66.7);
    expect(Math.round((parte.body.iva + resto.iva) * 100)).toBe(Math.round(f.iva * 100));
    expect((await nota(u, f.id)).body.error).toMatch(/por completo/);
    expect((await hacer(u, 'get', `/iva/posicion?periodo=${MES}`)).debito).toBe(0);
  });

  test('la fecha acompaña a la última nota, aunque la factura sea anterior', async () => {
    const u = await listo('prueba');
    const { fechas } = await hacer(u, 'get', '/facturacion/config');
    const primera = (await emitir(u)).body;
    const adelantada = (await emitir(u, { fecha: fechas.hasta })).body;
    expect((await nota(u, adelantada.id)).body.fecha).toBe(fechas.hasta);
    expect((await nota(u, primera.id)).body).toMatchObject({ estado: 'autorizada', fecha: fechas.hasta });
  });

  test('no se acredita una nota de crédito ni una pendiente', async () => {
    const u = await listo('prueba');
    const f = (await emitir(u)).body;
    const n = (await nota(u, f.id)).body;
    expect((await nota(u, n.id)).status).toBe(409);
    const p = await pendiente(u, 'corte-antes');
    expect((await nota(u, p.id)).status).toBe(409);
  });
});

describe('Envíos y aislamiento', () => {
  async function envioEntregado(u) {
    const e = await hacer(u, 'post', '/envios', {
      loteId: u.loteId,
      fecha: hoy(),
      producto: 'Durazno',
      kg: 12500,
      bins: 30,
      destinoNombre: 'Conservera Ejemplo',
      destinoCuit: '30-00000001-5'
    });
    await db.query("UPDATE envios SET estado = 'entregado', kg_balanza = 12000 WHERE id = $1", [e.id]);
    return e.id;
  }

  test('un envío se factura una vez, y vuelve si se acredita entero', async () => {
    const u = await listo('prueba');
    const envioId = await envioEntregado(u);
    expect((await listar(u)).envios).toMatchObject([{ id: envioId, kg: 12000, deBalanza: true, cuit: '30000000015' }]);
    const f = (await emitir(u, { envioId })).body;
    expect((await listar(u)).envios).toHaveLength(0);
    expect((await emitir(u, { envioId })).status).toBe(409);
    await hacer(u, 'post', `/facturas/${f.id}/nota-de-credito`, { motivo: 'Error' });
    expect((await listar(u)).envios).toHaveLength(1);
    expect((await emitir(u, { envioId })).status).toBe(201);
  });

  test('un productor no ve ni toca lo de otro', async () => {
    const [u, otro] = [await listo('prueba'), await listo('prueba')];
    const f = (await emitir(u)).body;
    expect((await listar(otro)).facturas).toHaveLength(0);
    expect((await emitir(otro, { clienteId: u.fabrica })).status).toBe(404);
    expect((await emitir(otro, { envioId: await envioEntregado(u) })).status).toBe(409);
    for (const accion of ['consultar', 'reintentar', 'descartar', 'nota-de-credito']) {
      expect((await enviar(otro, 'post', `/facturas/${f.id}/${accion}`, { motivo: 'x' })).status).toBe(404);
    }
    expect((await enviar(otro, 'put', `/facturacion/clientes/${u.fabrica}`, FABRICA)).status).toBe(404);
  });

  test('borrar la cuenta borra las facturas', async () => {
    const u = await listo();
    const f = (await emitir(u)).body;
    await hacer(u, 'post', `/facturas/${f.id}/nota-de-credito`, { motivo: 'Error' });
    await db.query('DELETE FROM productores WHERE id = $1', [u.productor.id]);
    expect((await db.query('SELECT 1 FROM facturas WHERE productor_id = $1', [u.productor.id])).rows).toHaveLength(0);
  });
});
