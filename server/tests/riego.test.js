const { app, request, registrar, cerrarDb } = require('./helpers');
const db = require('../src/db');
const { calcular, horasEnFranja, partesDelRiego } = require('../src/services/riego');
const { revisarBienes } = require('../src/jobs/bienes-scheduler');

afterAll(cerrarDb);
afterEach(() => jest.restoreAllMocks());

const m = texto => new Date(`${texto}:00-03:00`);
const iso = texto => m(texto).toISOString();
const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
const ver = async (u, filtro = '?desde=2026-07-01&hasta=2027-06-30') =>
  (await enviar(u, 'get', `/riego${filtro}`)).body;

// Dos cuarteles de 1 y 3 ha, y un pozo de 10 kW con la hora cara a $ 300 y la barata a $ 100.
async function conPozo() {
  const u = await registrar();
  const { rows } = await db.query('UPDATE lotes SET area = 1 WHERE id = $1 RETURNING finca_id', [u.loteId]);
  u.fincaId = rows[0].finca_id;
  const otro = await db.query(
    `INSERT INTO lotes (productor_id, finca_id, nombre, area) VALUES ($1, $2, 'Malbec', 3) RETURNING id`,
    [u.productor.id, u.fincaId]
  );
  u.lote2 = otro.rows[0].id;
  const pozo = await enviar(u, 'post', '/riego/pozos', { nombre: 'Pozo 1', fincaId: u.fincaId, kw: 10, caudal: 50 });
  if (pozo.status !== 201) throw new Error(JSON.stringify(pozo.body));
  u.pozo = pozo.body;
  await tarifa(u);
  return u;
}
const tarifa = (u, cambios = {}) =>
  enviar(u, 'post', `/riego/pozos/${u.pozo.id}/tarifas`, {
    desde: '2026-07-01',
    precioAlta: 300,
    precioBaja: 100,
    altaDesde: 14,
    altaHasta: 23,
    ...cambios
  });
const regar = (u, inicio, fin, cambios = {}) =>
  enviar(u, 'post', '/riego/riegos', {
    pozoId: u.pozo.id,
    loteIds: [u.loteId],
    inicio: iso(inicio),
    fin: fin && iso(fin),
    ...cambios
  });
const facturar = (u, cambios = {}) =>
  enviar(u, 'post', '/riego/facturas', {
    pozoId: u.pozo.id,
    desde: '2026-11-01',
    hasta: '2026-11-30',
    kwh: 100,
    total: 1000,
    fechaPago: '2026-12-10',
    ...cambios
  });
const gastos = async u => (await enviar(u, 'get', '/gastos')).body;

describe('Cálculo del costo', () => {
  const franja = (a, b) => horasEnFranja(m(a), m(b), 14, 23);

  test('horas en horario caro', () => {
    expect(franja('2026-11-10T15:00', '2026-11-10T20:00')).toBe(5);
    expect(franja('2026-11-10T23:00', '2026-11-11T05:00')).toBe(0);
    expect(franja('2026-11-10T20:00', '2026-11-11T02:00')).toBe(3);
    expect(franja('2026-11-10T22:30', '2026-11-10T23:15')).toBe(0.5);
    expect(franja('2026-11-10T13:00', '2026-11-12T15:00')).toBe(19);
  });

  const TARIFAS = [
    { desde: '2026-09-01', precio_alta: 30, precio_baja: 10, alta_desde: 14, alta_hasta: 23 },
    { desde: '2026-12-01', precio_alta: 60, precio_baja: 20, alta_desde: 14, alta_hasta: 23 }
  ];
  const riego = (inicio, fin, cambios) => ({
    inicio: m(inicio),
    fin: m(fin),
    kw: 10,
    caudal: null,
    lectura_inicial: null,
    lectura_final: null,
    ...cambios
  });

  test('cada riego usa el precio de su día, también a la noche', () => {
    const c = calcular(riego('2026-11-30T21:00', '2026-12-01T01:00'), TARIFAS);
    expect(c).toMatchObject({ horas: 4, kwh: 40, horasCaras: 2, costo: 20 * 30 + 20 * 10, ahorro: 400, m3: null });
    expect(calcular(riego('2026-12-01T00:00', '2026-12-01T01:00'), TARIFAS).costo).toBe(200);
    expect(calcular(riego('2026-08-01T00:00', '2026-08-01T01:00'), TARIFAS).costo).toBe(100);
    expect(calcular(riego('2026-08-01T00:00', '2026-08-01T01:00'), []).costo).toBeNull();
  });

  test('con las dos lecturas manda el medidor', () => {
    const c = calcular(
      riego('2026-12-05T20:00', '2026-12-06T02:00', { lectura_inicial: 1000, lectura_final: 1090 }),
      TARIFAS
    );
    expect(c).toMatchObject({ kwh: 90, medido: true, costo: 45 * 60 + 45 * 20 });
  });

  test('se parte por hectárea, o en partes iguales si falta una superficie', () => {
    const partes = (a, b) =>
      partesDelRiego([
        { loteId: 1, superficie: a },
        { loteId: 2, superficie: b }
      ]).map(p => p.parte);
    expect(partes(1, 3)).toEqual([0.25, 0.75]);
    expect(partes(1, null)).toEqual([0.5, 0.5]);
  });
});

describe('Pozo', () => {
  test('crea la bomba en Máquinas y valida los datos', async () => {
    const u = await conPozo();
    const bienes = (await enviar(u, 'get', '/bienes')).body;
    expect(bienes).toMatchObject([{ id: u.pozo.bien_id, nombre: 'Bomba de Pozo 1', horas_uso: 0 }]);
    for (const mal of [{ kw: 0 }, { kw: 'x' }, { nombre: ' ' }, { fincaId: null }, { caudal: -1 }]) {
      const res = await enviar(u, 'post', '/riego/pozos', { nombre: 'P', fincaId: u.fincaId, kw: 5, ...mal });
      expect(res.status).toBe(400);
    }
    expect((await tarifa(u, { altaDesde: 23, altaHasta: 14 })).status).toBe(400);
    expect((await tarifa(u, { precioAlta: 0 })).status).toBe(400);
  });

  test('una tarifa con la misma fecha se corrige, y se puede borrar', async () => {
    const u = await conPozo();
    const { tarifas } = (await tarifa(u, { precioAlta: 350 })).body;
    expect(tarifas).toMatchObject([{ desde: '2026-07-01', precio_alta: 350 }]);
    const res = await enviar(u, 'delete', `/riego/pozos/${u.pozo.id}/tarifas/${tarifas[0].id}`);
    expect(res.body.tarifas).toEqual([]);
  });

  test('las mediciones se cargan y se borran', async () => {
    const u = await conPozo();
    const ruta = `/riego/pozos/${u.pozo.id}/mediciones`;
    const { body } = await enviar(u, 'post', ruta, { fecha: '2026-12-02', nivelParada: 42, nivelAndando: 55 });
    expect(body.mediciones).toMatchObject([{ fecha: '2026-12-02', nivel_parada: 42, caudal: null }]);
    expect((await enviar(u, 'post', ruta, { fecha: '2026-12-02' })).status).toBe(400);
    expect((await enviar(u, 'delete', `${ruta}/${body.mediciones[0].id}`)).body.mediciones).toEqual([]);
  });

  test('corregir los kW no cambia lo facturado, y un pozo con riegos no se borra', async () => {
    const u = await conPozo();
    await regar(u, '2026-11-10T00:00', '2026-11-10T10:00');
    await facturar(u);
    await regar(u, '2026-12-05T00:00', '2026-12-05T10:00');
    const res = await enviar(u, 'put', `/riego/pozos/${u.pozo.id}`, {
      nombre: 'Pozo 1',
      fincaId: u.fincaId,
      bienId: u.pozo.bien_id,
      kw: 20
    });
    expect(res.body).toMatchObject({ kw: 20, caudal: null });
    expect((await ver(u)).riegos.map(r => r.kwh)).toEqual([200, 100]);
    expect((await enviar(u, 'delete', `/riego/pozos/${u.pozo.id}`)).status).toBe(409);
  });
});

describe('Riegos', () => {
  test('se empieza y se termina, y queda en el Cuaderno', async () => {
    const u = await conPozo();
    const { body: abierto } = await regar(u, '2026-12-05T20:00', null, { loteIds: [u.loteId, u.lote2] });
    expect(abierto.fin).toBeNull();
    expect((await ver(u)).enCurso).toHaveLength(1);
    expect((await enviar(u, 'get', '/cuaderno')).body).toEqual([]);
    expect((await regar(u, '2026-12-06T01:00', null)).body.error).toMatch(/en curso/);

    const fin = await enviar(u, 'put', `/riego/riegos/${abierto.id}`, {
      pozoId: u.pozo.id,
      loteIds: [u.loteId, u.lote2],
      inicio: abierto.inicio,
      fin: iso('2026-12-06T02:00')
    });
    expect(fin.status).toBe(200);
    const r = await ver(u);
    expect(r.enCurso).toEqual([]);
    expect(r.riegos).toMatchObject([{ horas: 6, horasCaras: 3, kwh: 60, m3: 300, costo: 12000, ahorro: 6000 }]);
    expect(r.cuarteles.map(c => [c.lote_id, c.horas, c.kwh, c.estimado, c.facturado])).toEqual([
      [u.loteId, 6, 15, 3000, 0],
      [u.lote2, 6, 45, 9000, 0]
    ]);
    const cuaderno = (await enviar(u, 'get', '/cuaderno')).body;
    expect(cuaderno).toHaveLength(2);
    expect(cuaderno[0]).toMatchObject({ tipo: 'riego', unidad_cantidad: 'horas', riego_id: abierto.id });
    expect(Number(cuaderno[0].cantidad)).toBe(6);
    expect(String(cuaderno[0].fecha).slice(0, 10)).toBe('2026-12-05');
  });

  test('el registro del Cuaderno se corrige y se borra desde Riego', async () => {
    const u = await conPozo();
    const { body: r } = await regar(u, '2026-12-05T00:00', '2026-12-05T02:00');
    const [registro] = (await enviar(u, 'get', '/cuaderno')).body;
    expect((await enviar(u, 'delete', `/cuaderno/${registro.id}`)).status).toBe(409);
    expect((await enviar(u, 'patch', `/cuaderno/${registro.id}`, { cantidad: 9 })).status).toBe(409);
    await enviar(u, 'put', `/riego/riegos/${r.id}`, {
      pozoId: u.pozo.id,
      loteIds: [u.lote2],
      inicio: r.inicio,
      fin: iso('2026-12-05T03:00')
    });
    const despues = (await enviar(u, 'get', '/cuaderno')).body;
    expect(despues.map(c => [c.lote_id, Number(c.cantidad)])).toEqual([[u.lote2, 3]]);
    expect((await enviar(u, 'delete', `/riego/riegos/${r.id}`)).status).toBe(200);
    expect((await enviar(u, 'get', '/cuaderno')).body).toEqual([]);
  });

  test('rechaza superposiciones y datos imposibles', async () => {
    const u = await conPozo();
    await regar(u, '2026-12-05T00:00', '2026-12-05T06:00');
    expect((await regar(u, '2026-12-05T05:00', '2026-12-05T08:00')).status).toBe(409);
    expect((await regar(u, '2026-12-04T22:00', null)).status).toBe(409);
    expect((await regar(u, '2026-12-05T06:00', '2026-12-05T08:00')).status).toBe(201);
    for (const [inicio, fin, cambios] of [
      ['2026-12-10T05:00', '2026-12-10T04:00'],
      ['2026-12-01T05:00', '2026-12-09T05:00'],
      ['2099-01-01T05:00', null],
      ['2026-12-10T05:00', '2026-12-10T06:00', { loteIds: [] }],
      ['2026-12-10T05:00', '2026-12-10T06:00', { lecturaInicial: 100, lecturaFinal: 90 }],
      ['2026-12-10T05:00', '2026-12-10T06:00', { lecturaFinal: 90 }],
      ['2026-12-10T05:00', '2026-12-10T06:00', { inicio: '2026-12-10T05:00' }]
    ]) {
      expect((await regar(u, inicio, fin, cambios)).status).toBe(400);
    }
  });

  test('dos pedidos juntos no dejan dos riegos en curso', async () => {
    const u = await conPozo();
    const res = await Promise.all([regar(u, '2026-12-05T20:00', null), regar(u, '2026-12-05T20:00', null)]);
    expect(res.map(r => r.status).sort()).toEqual([201, 409]);
  });
});

describe('Factura de luz', () => {
  test('reparte según lo que costó regar y suma exacto', async () => {
    const u = await conPozo();
    // 1 hora barata ($ 1.000) y 2 baratas ($ 2.000): un tercio y dos tercios.
    await regar(u, '2026-11-10T00:00', '2026-11-10T01:00');
    await regar(u, '2026-11-11T00:00', '2026-11-11T02:00', { loteIds: [u.lote2] });
    const previa = await enviar(
      u,
      'get',
      `/riego/reparto?pozoId=${u.pozo.id}&desde=2026-11-01&hasta=2026-11-30&total=1000`
    );
    expect(previa.body).toMatchObject({
      base: 'riego',
      kwhRegistrados: 30,
      partes: [
        { loteId: u.loteId, monto: 333.33 },
        { loteId: u.lote2, monto: 666.67 }
      ]
    });
    const res = await facturar(u);
    expect(res.status).toBe(201);
    const creados = await gastos(u);
    expect(creados.map(g => Number(g.monto)).sort()).toEqual([333.33, 666.67]);
    expect(creados[0].concepto).toBe('Luz del pozo, 01/11/2026 al 30/11/2026');
    const { cuarteles } = await ver(u);
    expect(cuarteles.map(c => [c.estimado, c.facturado])).toEqual([
      [0, 333.33],
      [0, 666.67]
    ]);
  });

  test('sin riegos anotados reparte por hectárea', async () => {
    const u = await conPozo();
    expect((await facturar(u)).body.partes.map(p => p.monto)).toEqual([250, 750]);
  });

  test('bloquea los riegos y los gastos de lo facturado hasta que se borra', async () => {
    const u = await conPozo();
    const { body: r } = await regar(u, '2026-11-30T23:30', '2026-12-01T01:00');
    const { body: f } = await facturar(u);
    expect((await enviar(u, 'delete', `/riego/riegos/${r.id}`)).status).toBe(409);
    expect((await regar(u, '2026-11-15T00:00', '2026-11-15T01:00')).status).toBe(409);
    expect((await facturar(u, { desde: '2026-11-30', hasta: '2026-12-15' })).status).toBe(409);
    const [g] = await gastos(u);
    expect((await enviar(u, 'delete', `/gastos/${g.id}`)).status).toBe(409);
    expect((await enviar(u, 'patch', `/gastos/${g.id}`, { monto: 5 })).status).toBe(409);
    expect((await enviar(u, 'patch', `/gastos/${g.id}`, { medioPago: 'banco' })).status).toBe(200);
    expect((await enviar(u, 'delete', `/riego/facturas/${f.id}`)).status).toBe(200);
    expect(await gastos(u)).toEqual([]);
    expect((await enviar(u, 'delete', `/riego/riegos/${r.id}`)).status).toBe(200);
  });

  test('valida el período y pide terminar el riego en curso', async () => {
    const u = await conPozo();
    for (const mal of [
      { desde: '2026-12-01' },
      { hasta: '2099-01-01' },
      { desde: '2026-01-01' },
      { kwh: 0 },
      { total: '' },
      { estadoPago: 'programado', fechaPago: '' }
    ]) {
      expect((await facturar(u, mal)).status).toBe(400);
    }
    await regar(u, '2026-11-20T00:00', null);
    expect((await facturar(u)).body.error).toMatch(/en curso/);
  });

  test('se une a un gasto ya cargado sin duplicarlo', async () => {
    const u = await conPozo();
    const { body: g } = await enviar(u, 'post', '/gastos', {
      loteId: u.loteId,
      concepto: 'EDEMSA',
      monto: 800,
      estado: 'pagado',
      fecha: '2026-12-05'
    });
    const { body: f } = await facturar(u, { gastoIds: [g.id] });
    expect(f).toMatchObject({ total: 800, creo_gastos: false });
    expect(f.partes.map(p => p.monto)).toEqual([200, 600]);
    expect(await gastos(u)).toHaveLength(1);
    expect((await facturar(u, { desde: '2026-10-01', hasta: '2026-10-31', gastoIds: [g.id] })).status).toBe(409);
    await enviar(u, 'delete', `/riego/facturas/${f.id}`);
    expect(await gastos(u)).toHaveLength(1);
  });

  test('respeta el mes contable cerrado', async () => {
    const u = await conPozo();
    await db.query("INSERT INTO periodos_contables (productor_id, periodo) VALUES ($1, '2026-12')", [u.productor.id]);
    const res = await facturar(u);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/2026-12 está cerrado/);
    expect((await ver(u)).facturas).toEqual([]);
  });
});

describe('Factura de luz desde IVA', () => {
  const comprar = (u, cambios = {}) =>
    enviar(u, 'post', '/comprobantes', {
      operacion: 'compra',
      tipo: 'FA',
      puntoVenta: 4,
      numero: 77,
      fecha: '2026-12-10',
      cuit: '30-00000003-1',
      razonSocial: 'Distribuidora Ejemplo',
      detalle: 'Luz del pozo',
      alicuotas: [{ alicuota: 27, neto: 1000 }],
      reparto: [
        { loteId: u.loteId, monto: 270 },
        { loteId: u.lote2, monto: 1000 }
      ],
      riego: { pozoId: u.pozo.id, desde: '2026-11-01', hasta: '2026-11-30', kwh: 100 },
      ...cambios
    });
  async function conIva() {
    const u = await conPozo();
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

  test('un solo comprobante alimenta el libro, los gastos y Riego', async () => {
    const u = await conIva();
    const res = await comprar(u);
    expect(res.status).toBe(201);
    const { facturas } = await ver(u);
    expect(facturas).toMatchObject([{ total: 1270, comprobante_id: res.body.id, creo_gastos: false }]);
    expect(facturas[0].partes.map(p => p.monto)).toEqual([270, 1000]);
    expect(await gastos(u)).toHaveLength(2);
    expect((await enviar(u, 'post', `/comprobantes/${res.body.id}/anular`)).status).toBe(200);
    expect((await ver(u)).facturas).toEqual([]);
    expect(await gastos(u)).toEqual([]);
  });

  test('si Riego la rechaza, no queda nada a medias', async () => {
    const u = await conIva();
    await facturar(u);
    expect((await comprar(u)).status).toBe(409);
    expect((await comprar(u, { reparto: undefined })).status).toBe(400);
    expect((await enviar(u, 'get', '/comprobantes?periodo=2026-12')).body).toEqual([]);
  });

  test('no se borra desde Riego si sus gastos ya están en un comprobante', async () => {
    const u = await conIva();
    const { body: f } = await facturar(u, { total: 1270 });
    const gastoIds = (await gastos(u)).map(g => g.id);
    const { body: c } = await comprar(u, { reparto: undefined, riego: undefined, gastoIds });
    expect((await enviar(u, 'delete', `/riego/facturas/${f.id}`)).status).toBe(409);
    await enviar(u, 'post', `/comprobantes/${c.id}/anular`);
    expect((await ver(u)).facturas).toHaveLength(1);
    expect((await enviar(u, 'delete', `/riego/facturas/${f.id}`)).status).toBe(200);
  });
});

describe('Bomba', () => {
  test('avisa una vez al 90 % de las horas y vuelve a empezar con el service', async () => {
    const u = await conPozo();
    await enviar(u, 'patch', `/bienes/${u.pozo.bien_id}`, { serviceCadaHoras: 10 });
    await db.query(
      `INSERT INTO config_n8n (productor_id, webhook_url, habilitado) VALUES ($1, 'https://n8n.ejemplo.test/x', true)
       ON CONFLICT (productor_id) DO UPDATE SET webhook_url = EXCLUDED.webhook_url, habilitado = true`,
      [u.productor.id]
    );
    await db.query('UPDATE productores SET email_verificado = true WHERE id = $1', [u.productor.id]);
    const envios = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url, opciones) => {
      envios.push(JSON.parse(opciones.body));
      return new Response('{}', { status: 200 });
    });
    const mios = () => envios.filter(e => JSON.stringify(e).includes('Bomba de Pozo 1'));
    await regar(u, '2026-12-05T00:00', '2026-12-05T08:00');
    await revisarBienes();
    expect(mios()).toHaveLength(0);
    await regar(u, '2026-12-06T00:00', '2026-12-06T01:00');
    await revisarBienes();
    await revisarBienes();
    expect(mios()).toHaveLength(1);
    expect(JSON.stringify(mios()[0])).toMatch(/lleva 9 horas de bombeo/);

    await enviar(u, 'post', `/bienes/${u.pozo.bien_id}/services`, { fecha: '2026-12-06', descripcion: 'Rodamientos' });
    expect((await enviar(u, 'get', '/bienes')).body[0].horas_uso).toBe(0);
    await revisarBienes();
    await regar(u, '2026-12-07T00:00', '2026-12-07T10:00');
    await revisarBienes();
    expect(mios()).toHaveLength(2);
  });

  test('marca si el último riego medido consumió más que los anteriores', async () => {
    const u = await conPozo();
    let lectura = 1000;
    const medir = async (dia, kwh) => {
      const desde = lectura;
      lectura += kwh;
      await regar(u, `2026-12-${dia}T00:00`, `2026-12-${dia}T01:00`, { lecturaInicial: desde, lecturaFinal: lectura });
    };
    for (const dia of ['01', '02', '03', '04', '05']) await medir(dia, 10);
    expect((await ver(u)).pozos[0].consumo).toBeNull();
    await medir('06', 11);
    expect((await ver(u)).pozos[0].consumo).toEqual({ ultimo: 11, promedio: 10, alto: false });
    await medir('07', 13);
    expect((await ver(u)).pozos[0].consumo.alto).toBe(true);
  });
});

test('un productor no ve ni toca lo de otro', async () => {
  const u = await conPozo();
  const otro = await conPozo();
  const { body: r } = await regar(u, '2026-11-05T00:00', '2026-11-05T02:00');
  const { body: f } = await facturar(u);
  expect((await ver(otro)).riegos).toEqual([]);
  expect((await regar(otro, '2026-12-05T00:00', '2026-12-05T02:00', { pozoId: u.pozo.id })).status).toBe(404);
  expect((await regar(otro, '2026-12-05T00:00', '2026-12-05T02:00', { loteIds: [u.loteId] })).status).toBe(404);
  expect((await facturar(otro, { pozoId: u.pozo.id })).status).toBe(404);
  const pozo = { nombre: 'X', kw: 1, fincaId: otro.fincaId };
  for (const [metodo, ruta, body] of [
    ['put', `/riego/pozos/${u.pozo.id}`, pozo],
    ['post', '/riego/pozos', { ...pozo, fincaId: u.fincaId }],
    ['post', '/riego/pozos', { ...pozo, bienId: u.pozo.bien_id }],
    ['delete', `/riego/pozos/${u.pozo.id}`],
    ['delete', `/riego/pozos/${u.pozo.id}/tarifas/1`],
    ['post', `/riego/pozos/${u.pozo.id}/mediciones`, { fecha: '2026-12-01', caudal: 5 }],
    ['delete', `/riego/riegos/${r.id}`],
    ['delete', `/riego/facturas/${f.id}`]
  ]) {
    expect((await enviar(otro, metodo, ruta, body)).status).toBe(404);
  }
});

test('la descarga de datos incluye el riego, y borrar la cuenta lo borra', async () => {
  const u = await conPozo();
  await regar(u, '2026-11-05T00:00', '2026-11-05T02:00');
  await facturar(u);
  const { riego } = (await enviar(u, 'get', '/cuenta/exportar')).body;
  expect(riego.pozos[0].tarifas).toHaveLength(1);
  expect(riego.riegos[0].cuarteles).toHaveLength(1);
  expect(riego.facturasDeLuz[0].reparto).toHaveLength(1);
  expect((await enviar(u, 'delete', '/cuenta', { password: 'secreta123' })).status).toBe(200);
  const { rows } = await db.query('SELECT 1 FROM pozos WHERE productor_id = $1', [u.productor.id]);
  expect(rows).toEqual([]);
});
