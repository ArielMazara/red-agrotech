const { app, request, registrar, cerrarDb } = require('./helpers');
const db = require('../src/db');
const { medir } = require('../src/services/combustible');

afterAll(cerrarDb);
afterEach(() => jest.restoreAllMocks());

const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
const ver = async (u, filtro = '?desde=2026-07-01&hasta=2027-06-30') =>
  (await enviar(u, 'get', `/combustible${filtro}`)).body;
const gastos = async u => (await enviar(u, 'get', '/gastos')).body;
const montos = async u =>
  (await gastos(u)).map(g => [g.lote_id, Number(g.monto)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const hace = dias => new Date(Date.now() - dias * 86400000).toLocaleDateString('sv');

// Dos cuarteles de 1 y 3 ha, un tractor y un tanque con 1.000 litros a $ 2.000 repartidos por hectárea.
async function conTanque() {
  const u = await registrar();
  const { rows } = await db.query('UPDATE lotes SET area = 1 WHERE id = $1 RETURNING finca_id', [u.loteId]);
  u.fincaId = rows[0].finca_id;
  const otro = await db.query(
    `INSERT INTO lotes (productor_id, finca_id, nombre, area) VALUES ($1, $2, 'Malbec', 3) RETURNING id`,
    [u.productor.id, u.fincaId]
  );
  u.lote2 = otro.rows[0].id;
  u.tractor = (await enviar(u, 'post', '/bienes', { nombre: 'Tractor', tipo: 'tractor', capacidadTanque: 60 })).body.id;
  const tanque = await enviar(u, 'post', '/stock/insumos', {
    nombre: 'Gasoil',
    categoria: 'combustible',
    unidad: 'l',
    capacidad: 1500
  });
  u.tanque = tanque.body.id;
  u.compra = await comprar(u, '2026-09-01');
  return u;
}
async function comprar(u, fecha, cantidad = 1000, precioTotal = 2000000, gasto = { modo: 'repartir' }) {
  const r = await enviar(u, 'post', '/stock/movimientos', {
    insumoId: u.tanque,
    tipo: 'compra',
    fecha,
    cantidad,
    precioTotal,
    gasto
  });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body.movimiento.id;
}
const cargar = (u, cambios = {}) =>
  enviar(u, 'post', '/combustible/cargas', {
    bienId: u.tractor,
    fecha: '2026-09-10',
    litros: 40,
    insumoId: u.tanque,
    loteIds: [u.loteId],
    ...cambios
  });
const enEstacion = (u, cambios = {}) => cargar(u, { insumoId: null, importe: 1000, ...cambios });
const stock = async u => (await ver(u)).tanques[0].stock;

describe('Cálculo del consumo', () => {
  let id = 0;
  const c = (litros, lectura, cambios) => ({
    id: (id += 1),
    litros,
    lectura,
    lleno: true,
    reinicia: false,
    ...cambios
  });
  const consumos = (cargas, mide = 'horas') => [...medir(cargas, mide).mediciones.values()].map(m => m.consumo);

  test('de tanque lleno a tanque lleno, en horas o cada 100 km', () => {
    expect(consumos([c(30, 100), c(38, 108), c(45, 118)])).toEqual([4.75, 4.5]);
    expect(consumos([c(30, 1000), c(50, 1500)], 'km')).toEqual([10]);
  });

  test('las parciales y las que no tienen lectura se suman a la siguiente', () => {
    expect(consumos([c(30, 100), c(10, 103, { lleno: false }), c(5, null), c(25, 110)])).toEqual([4]);
  });

  test('un horómetro cambiado vuelve a empezar', () => {
    expect(consumos([c(30, 5000), c(20, 3, { reinicia: true }), c(40, 13)])).toEqual([4]);
  });

  test('compara con el valor del medio y no con el promedio', () => {
    const cargas = [c(1, 0), ...[4, 4, 4, 8, 4].map((x, i) => c(x * 10, (i + 1) * 10))];
    const m = [...medir(cargas, 'horas').mediciones.values()];
    expect(m.map(x => x.habitual)).toEqual([null, null, null, 4, 4]);
    expect(m.map(x => x.raro)).toEqual([false, false, false, true, false]);
    expect(m[3].desvio).toBe(1);
  });

  test('20 % justo todavía es normal; más, para arriba o para abajo, no', () => {
    const ultimo = litros =>
      [...medir([c(1, 0), c(50, 10), c(50, 20), c(50, 30), c(litros, 40)], 'horas').mediciones.values()].at(-1);
    expect(ultimo(60).raro).toBe(false);
    expect(ultimo(40).raro).toBe(false);
    expect(ultimo(61).raro).toBe(true);
    expect(ultimo(39).raro).toBe(true);
  });
});

describe('Cargas del tanque', () => {
  test('descuenta el stock, toma el precio de la compra y no crea gastos', async () => {
    const u = await conTanque();
    const antes = await montos(u);
    const r = await cargar(u, { lectura: 100 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ vehiculo: 'Tractor', mide: 'horas', litros: 40, costo: 80000, medicion: null });
    expect(await stock(u)).toBe(960);
    expect(await montos(u)).toEqual(antes);
    const d = await ver(u);
    expect(d.tanques[0]).toMatchObject({ capacidad: 1500, ultima_compra: { fecha: '2026-09-01', precio: 2000 } });
    expect(d.vehiculos).toEqual([expect.objectContaining({ litros: 40, costo: 80000, ultima_lectura: 100 })]);
    expect(d.cuarteles).toEqual([expect.objectContaining({ lote_id: u.loteId, litros: 40, costo: 80000 })]);
  });

  test('cada carga usa el precio de la última compra hasta ese día', async () => {
    const u = await conTanque();
    await comprar(u, '2026-10-01', 100, 300000);
    const costo = async fecha => (await cargar(u, { fecha, litros: 10 })).body.costo;
    expect(await costo('2026-09-30')).toBe(20000);
    expect(await costo('2026-10-01')).toBe(30000);
    expect(await costo('2026-08-01')).toBe(20000);
  });

  test('sin cuarteles elegidos se reparte entre todos por hectárea', async () => {
    const u = await conTanque();
    await cargar(u, { loteIds: [] });
    expect((await ver(u)).cuarteles.map(c => c.litros)).toEqual([10, 30]);
  });

  test('corregir y borrar dejan bien el tanque', async () => {
    const u = await conTanque();
    const { id } = (await cargar(u)).body;
    const datos = { bienId: u.tractor, fecha: '2026-09-11', litros: 25, insumoId: u.tanque, loteIds: [u.lote2] };
    const r = await enviar(u, 'put', `/combustible/cargas/${id}`, datos);
    expect(r.body).toMatchObject({ litros: 25, fecha: '2026-09-11', costo: 50000 });
    expect(r.body.lotes.map(l => l.loteId)).toEqual([u.lote2]);
    expect(await stock(u)).toBe(975);
    const aEstacion = await enviar(u, 'put', `/combustible/cargas/${id}`, { ...datos, insumoId: null, importe: 5 });
    expect(aEstacion.status).toBe(400);
    expect((await enviar(u, 'delete', `/combustible/cargas/${id}`)).status).toBe(200);
    expect(await stock(u)).toBe(1000);
  });

  test('desde Stock no se borra, y el vehículo con cargas tampoco', async () => {
    const u = await conTanque();
    await cargar(u);
    const [uso] = (await enviar(u, 'get', `/stock/insumos/${u.tanque}/movimientos`)).body;
    expect(uso).toMatchObject({ tipo: 'uso', nota: 'Carga de Tractor' });
    expect((await enviar(u, 'delete', `/stock/movimientos/${uso.id}`)).status).toBe(409);
    expect((await enviar(u, 'delete', `/bienes/${u.tractor}`)).status).toBe(409);
  });

  test('la lectura va entre la anterior y la siguiente', async () => {
    const u = await conTanque();
    await cargar(u, { fecha: '2026-09-10', lectura: 100 });
    const { id } = (await cargar(u, { fecha: '2026-09-20', lectura: 120 })).body;
    expect((await cargar(u, { fecha: '2026-09-15', lectura: 99 })).body.error).toMatch(/menor que la anterior/);
    expect((await cargar(u, { fecha: '2026-09-15', lectura: 121 })).body.error).toMatch(/mayor que la siguiente/);
    expect((await cargar(u, { fecha: '2026-09-15', lectura: 110 })).status).toBe(201);
    expect((await cargar(u, { fecha: '2026-09-25', lectura: 2, reinicia: true })).status).toBe(201);
    const propia = { bienId: u.tractor, fecha: '2026-09-20', litros: 40, insumoId: u.tanque, lectura: 119 };
    expect((await enviar(u, 'put', `/combustible/cargas/${id}`, propia)).status).toBe(200);
  });

  test('rechaza datos que no sirven', async () => {
    const u = await conTanque();
    for (const cambios of [
      { litros: 0 },
      { litros: 'x' },
      { bienId: null },
      { fecha: hace(-2) },
      { fecha: '' },
      { lectura: -1 },
      { reinicia: true },
      { loteIds: 'x' },
      { insumoId: null },
      { gastoIds: [1] },
      { notas: 'x'.repeat(301) }
    ]) {
      expect([cambios, (await cargar(u, cambios)).status]).toEqual([cambios, 400]);
    }
    expect(await stock(u)).toBe(1000);
    await enviar(u, 'patch', `/bienes/${u.tractor}`, { estado: 'baja' });
    expect((await cargar(u)).status).toBe(409);
  });

  test('el consumo se calcula con toda la historia, aunque se mire un mes', async () => {
    const u = await conTanque();
    await cargar(u, { fecha: '2026-09-28', lectura: 100 });
    await cargar(u, { fecha: '2026-10-05', lectura: 110 });
    const { cargas, vehiculos } = await ver(u, '?desde=2026-10-01&hasta=2026-10-31');
    expect(cargas).toHaveLength(1);
    expect(cargas[0].medicion).toMatchObject({ consumo: 4, uso: 10 });
    expect(vehiculos[0]).toMatchObject({
      litros: 40,
      ultima_medicion: { consumo: 4 },
      siguiente: { lectura: 110, litros: 0, habitual: null }
    });
  });

  test('marca lo que faltaba en la última medición del tanque', async () => {
    const u = await conTanque();
    const contar = stockContado =>
      enviar(u, 'post', '/stock/movimientos', { insumoId: u.tanque, tipo: 'ajuste', stockContado });
    await cargar(u, { litros: 100 });
    await contar(898);
    expect((await ver(u)).tanques[0].faltante).toBeNull();
    await cargar(u, { litros: 100 });
    await contar(790);
    expect((await ver(u)).tanques[0].faltante).toMatchObject({ litros: 8 });
  });
});

describe('Cargas en estación', () => {
  test('crea un gasto por cuartel que suma el total y no toca el tanque', async () => {
    const u = await conTanque();
    const antes = await montos(u);
    const r = await enEstacion(u, { importe: 1000.01, loteIds: [] });
    expect(r.body).toMatchObject({ costo: 1000.01, insumo_id: null, creo_gastos: true });
    const nuevos = (await gastos(u)).filter(g => g.carga_combustible_id === r.body.id);
    expect(nuevos.map(g => Number(g.monto)).sort((a, b) => a - b)).toEqual([250, 750.01]);
    expect(nuevos[0]).toMatchObject({ concepto: 'Combustible, Tractor', estado: 'pagado' });
    expect(nuevos[0].fecha.slice(0, 10)).toBe('2026-09-10');
    expect(await stock(u)).toBe(1000);

    const [g] = nuevos;
    expect((await enviar(u, 'patch', `/gastos/${g.id}`, { monto: 5 })).status).toBe(409);
    expect((await enviar(u, 'patch', `/gastos/${g.id}`, { medioPago: 'banco' })).status).toBe(200);
    expect((await enviar(u, 'delete', `/gastos/${g.id}`)).status).toBe(409);
    await enviar(u, 'delete', `/combustible/cargas/${r.body.id}`);
    expect(await montos(u)).toEqual(antes);
  });

  test('corregirla acomoda sus gastos sin perder el documento', async () => {
    const u = await conTanque();
    const { id } = (await enEstacion(u, { loteIds: [] })).body;
    const propios = async () => (await gastos(u)).filter(g => g.carga_combustible_id === id);
    const primero = (await propios()).find(g => g.lote_id === u.lote2);
    await db.query(
      `INSERT INTO documentos (productor_id, tipo, fecha, nombre, archivo, formato, tamano, huella, ruta, gasto_id)
       VALUES ($1, 'factura', '2026-09-10', 'Ticket', 'a.pdf', 'application/pdf', 1, repeat('a', 64), $2, $3)`,
      [u.productor.id, `prueba-${id}`, primero.id]
    );
    const datos = { bienId: u.tractor, fecha: '2026-09-12', litros: 40, importe: 900, loteIds: [u.loteId] };
    expect((await enviar(u, 'put', `/combustible/cargas/${id}`, datos)).body.costo).toBe(900);
    const [queda, ...otros] = await propios();
    expect(otros).toEqual([]);
    expect(queda).toMatchObject({ lote_id: u.loteId, monto: '900.00' });
    expect(queda.fecha.slice(0, 10)).toBe('2026-09-12');
    const { rows } = await db.query('SELECT gasto_id FROM documentos WHERE ruta = $1', [`prueba-${id}`]);
    expect(rows[0].gasto_id).toBe(queda.id);
  });

  test('se une a un gasto que ya estaba, una sola vez', async () => {
    const u = await conTanque();
    const g = (
      await enviar(u, 'post', '/gastos', { loteId: u.loteId, concepto: 'Gasoil YPF', monto: 500, estado: 'pagado' })
    ).body;
    const cuantos = (await gastos(u)).length;
    const r = await enEstacion(u, { importe: undefined, gastoIds: [g.id] });
    expect(r.body).toMatchObject({ costo: 500, creo_gastos: false });
    expect((await enEstacion(u, { importe: undefined, gastoIds: [g.id] })).status).toBe(409);
    const datos = { bienId: u.tractor, fecha: '2026-09-10', litros: 41 };
    expect((await enviar(u, 'put', `/combustible/cargas/${r.body.id}`, datos)).body.costo).toBe(500);
    const otroImporte = await enviar(u, 'put', `/combustible/cargas/${r.body.id}`, { ...datos, importe: 9 });
    expect(otroImporte.status).toBe(409);
    expect(otroImporte.body.error).toMatch(/borrá esta carga, corregí el gasto/);
    await enviar(u, 'delete', `/combustible/cargas/${r.body.id}`);
    expect(await gastos(u)).toHaveLength(cuantos);
    expect((await enviar(u, 'patch', `/gastos/${g.id}`, { monto: 520 })).status).toBe(200);
  });

  test('no se une al gasto de una compra del tanque', async () => {
    const u = await conTanque();
    const [g] = await gastos(u);
    expect((await enEstacion(u, { importe: undefined, gastoIds: [g.id] })).status).toBe(409);
  });
});

describe('Repartir la compra según el uso', () => {
  const repartir = (u, id = u.compra) => enviar(u, 'post', `/combustible/compras/${id}/reparto`);

  test('cambia los cuarteles y no el total', async () => {
    const u = await conTanque();
    expect(await montos(u)).toEqual([
      [u.loteId, 500000],
      [u.lote2, 1500000]
    ]);
    expect((await repartir(u)).status).toBe(409);
    await cargar(u, { litros: 30 });
    await cargar(u, { litros: 60, loteIds: [u.lote2] });
    const [antes] = (await ver(u)).compras;
    expect(antes).toMatchObject({ total: 2000000, litros: 1000, repartida: false });
    expect((await repartir(u)).body.repartida).toBe(true);
    expect(await montos(u)).toEqual([
      [u.loteId, 666666.67],
      [u.lote2, 1333333.33]
    ]);
  });

  test('solo cuenta las cargas hasta la compra siguiente y no las de estación', async () => {
    const u = await conTanque();
    await cargar(u);
    await enEstacion(u, { loteIds: [u.lote2] });
    await comprar(u, '2026-10-01', 100, 100, { modo: 'ninguno' });
    await cargar(u, { fecha: '2026-10-01', loteIds: [u.lote2] });
    const compra = (await ver(u)).compras.find(c => c.id === u.compra);
    expect(compra.segunUso).toEqual([{ loteId: u.loteId, nombre: expect.any(String), monto: 2000000 }]);
  });

  test('de un solo gasto pasa a varios, con el mismo pago', async () => {
    const u = await conTanque();
    const id = await comprar(u, '2026-10-01', 100, 100000, {
      modo: 'cuartel',
      loteId: u.loteId,
      estado: 'programado',
      vence: '2027-01-15'
    });
    await cargar(u, { fecha: '2026-10-05', loteIds: [] });
    expect((await repartir(u, id)).body.repartida).toBe(true);
    const suyos = (await gastos(u)).filter(g => g.movimiento_stock_id === id);
    expect(suyos.map(g => Number(g.monto)).sort((a, b) => a - b)).toEqual([25000, 75000]);
    expect(new Set(suyos.map(g => `${g.estado} ${g.fecha.slice(0, 10)}`))).toEqual(new Set(['programado 2027-01-15']));
  });

  test('con el mes cerrado en Contabilidad no cambia nada', async () => {
    const u = await conTanque();
    await cargar(u);
    await db.query("INSERT INTO periodos_contables (productor_id, periodo) VALUES ($1, '2026-09')", [u.productor.id]);
    const antes = await montos(u);
    const r = await repartir(u);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/está cerrado/);
    expect((await enEstacion(u)).status).toBe(409);
    expect(await montos(u)).toEqual(antes);
    expect((await cargar(u)).status).toBe(201);
  });
});

test('avisa por N8N una sola vez cuando el consumo es raro', async () => {
  const u = await conTanque();
  await db.query('UPDATE productores SET email_verificado = true WHERE id = $1', [u.productor.id]);
  await db.query(
    `INSERT INTO config_n8n (productor_id, webhook_url, habilitado) VALUES ($1, 'https://n8n.ejemplo.test/x', true)
     ON CONFLICT (productor_id) DO UPDATE SET webhook_url = EXCLUDED.webhook_url, habilitado = true`,
    [u.productor.id]
  );
  const f = jest
    .spyOn(global, 'fetch')
    .mockResolvedValue({ ok: true, status: 200, text: async () => '', json: async () => ({}) });
  const avisos = () => f.mock.calls.map(([, o]) => JSON.parse(o.body)).filter(b => b.evento === 'consumo_combustible');
  for (const [dias, litros, lectura] of [
    [25, 40, 100],
    [20, 40, 110],
    [15, 40, 120],
    [10, 40, 130]
  ]) {
    await cargar(u, { fecha: hace(dias), litros, lectura });
  }
  expect(avisos()).toEqual([]);
  await cargar(u, { fecha: hace(5), litros: 60, lectura: 140 });
  expect(avisos()).toHaveLength(1);
  expect(avisos()[0].datos.texto).toMatch(/Tractor: consumió 50 % más de lo habitual .* 6 litros por hora .* 4\./);
  await cargar(u, { fecha: hace(1), litros: 40, lectura: 150 });
  expect(avisos()).toHaveLength(1);
});

test('un productor no ve ni toca lo de otro', async () => {
  const [u, otro] = [await conTanque(), await conTanque()];
  const { id } = (await cargar(u)).body;
  const datos = { bienId: otro.tractor, fecha: '2026-09-10', litros: 1, insumoId: otro.tanque };
  expect((await enviar(otro, 'put', `/combustible/cargas/${id}`, datos)).status).toBe(404);
  expect((await enviar(otro, 'delete', `/combustible/cargas/${id}`)).status).toBe(404);
  expect((await enviar(otro, 'post', `/combustible/compras/${u.compra}/reparto`)).status).toBe(404);
  expect((await cargar(otro, { bienId: u.tractor, loteIds: [] })).status).toBe(404);
  expect((await cargar(otro, { insumoId: u.tanque, loteIds: [] })).status).toBe(404);
  expect((await cargar(otro, { loteIds: [u.loteId] })).status).toBe(404);
  expect((await ver(otro)).cargas).toEqual([]);
});
