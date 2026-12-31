const { app, request, registrar, cerrarDb } = require('./helpers');
const db = require('../src/db');
const calculo = require('../src/services/gpsCalculo');
const { mantener, trabajo } = require('../src/services/gps');
const { hoy } = require('../src/services/fechas');

beforeEach(() => (process.env.GPS_CLAVE = 'clave-de-prueba'));
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  delete process.env.GPS_CLAVE;
  await cerrarDb();
});

const MIN = 60000;
const DIA = 24 * 60 * MIN;
const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
// Un punto a tantos metros al norte y al este de un lugar cualquiera.
const NORTE = 1 / 111195;
const en = (norte, este = 0) => ({
  lat: -33.5 + norte * NORTE,
  lon: -69.1 + (este * NORTE) / Math.cos((33.5 * Math.PI) / 180)
});
const cuadrado = (n, e, lado) =>
  [en(n, e), en(n, e + lado), en(n + lado, e + lado), en(n + lado, e)].map(p => [p.lat, p.lon]);
const mandar = (puntos, clave = 'clave-de-prueba') =>
  request(app).post('/api/gps-posiciones').set('X-AgroTech-Clave', clave).send({ puntos });
const punto = (codigo, t, norte, este = 0, mas = {}) => {
  const p = en(norte, este);
  return { codigo, momento: new Date(t).toISOString(), latitud: p.lat, longitud: p.lon, ...mas };
};
const ver = async u => (await enviar(u, 'get', '/gps')).body;
// Mediodía de hace tantos días: lejos de la medianoche.
const mediodia = dias => calculo.inicioDia(hoy()) - dias * DIA + DIA / 2;

async function conEquipo(cambios = {}) {
  const u = await registrar();
  const { rows } = await db.query('SELECT finca_id FROM lotes WHERE id = $1', [u.loteId]);
  u.fincaId = rows[0].finca_id;
  u.bien = (await enviar(u, 'post', '/bienes', { nombre: 'Camioneta', tipo: 'vehiculo' })).body.id;
  u.equipo = (await enviar(u, 'post', '/gps/equipos', { bienId: u.bien, tipo: 'celular', ...cambios })).body;
  return u;
}
const conFinca = async cambios => {
  const u = await conEquipo(cambios);
  await enviar(u, 'put', `/gps/fincas/${u.fincaId}/limite`, { limite: cuadrado(0, 0, 1000) });
  await db.query('UPDATE productores SET email_verificado = true WHERE id = $1', [u.productor.id]);
  await db.query(
    `INSERT INTO config_n8n (productor_id, webhook_url, habilitado) VALUES ($1, 'https://n8n.ejemplo.test/x', true)
     ON CONFLICT (productor_id) DO UPDATE SET webhook_url = EXCLUDED.webhook_url, habilitado = true`,
    [u.productor.id]
  );
  const f = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200 });
  u.avisos = () => f.mock.calls.map(([, o]) => JSON.parse(o.body)).filter(b => b.evento === 'vehiculo_fuera');
  return u;
};

describe('Cuentas', () => {
  const p = (min, norte, este = 0, error = null) => ({ t: min * MIN, ...en(norte, este), error });

  test('suma kilómetros y minutos en movimiento', () => {
    const r = calculo.recorrer([p(0, 0), p(1, 500), p(2, 1000), p(3, 1000, 500)]);
    expect(r.km).toBeCloseTo(1.5, 2);
    expect(r.minutos).toBe(3);
    expect(r.puntos).toHaveLength(4);
  });

  test('quieto no suma, aunque el GPS tiemble', () => {
    const r = calculo.recorrer(Array.from({ length: 60 }, (_, i) => p(i, (i % 3) * 4, (i % 2) * 5)));
    expect(r).toMatchObject({ km: 0, minutos: 0, minutosSinSenal: 0 });
  });

  test('despacio también cuenta, y lo que estuvo parado no', () => {
    // 12 metros cada 30 segundos: menos que un paso entre punto y punto.
    const lento = calculo.recorrer(Array.from({ length: 21 }, (_, i) => p(i / 2, i * 12)));
    expect(lento.minutos).toBeCloseTo(10, 5);
    const parado = calculo.recorrer([p(0, 0), p(1, 0), p(2, 0), p(3, 0), p(4, 0), p(4.5, 200)]);
    expect(parado.minutos).toBeCloseTo(0.5, 5);
  });

  test('un hueco en el que se movió es sin señal y no suma', () => {
    const r = calculo.recorrer([p(0, 0), p(1, 500), p(31, 5000), p(32, 5500)]);
    expect(r.km).toBeCloseTo(1, 2);
    expect(r).toMatchObject({ minutos: 2, minutosSinSenal: 30 });
    expect(r.puntos.map(x => x.hueco)).toEqual([false, false, true, false]);
  });

  test('un equipo que duerme estacionado no está sin señal', () => {
    expect(calculo.recorrer([p(0, 0), p(600, 40), p(601, 500)]).minutosSinSenal).toBe(0);
  });

  test('descarta puntos imprecisos y saltos', () => {
    const r = calculo.recorrer([p(0, 0), p(1, 9000, 0, 500), p(2, 90000), p(3, 300)]);
    expect(r.km).toBeCloseTo(0.3, 2);
  });

  test('un celular quieto que alterna entre el GPS y las antenas no suma', () => {
    const puntos = Array.from({ length: 40 }, (_, i) => (i % 2 ? p(i / 4, 250, 0, 60 + i) : p(i / 4, 0, 0, 20)));
    const r = calculo.recorrer(puntos);
    expect(r.km).toBe(0);
    expect(r.minutos).toBe(0);
  });

  test('adentro y afuera, también con una forma en L', () => {
    const ele = [en(0, 0), en(0, 300), en(100, 300), en(100, 100), en(300, 100), en(300, 0)].map(x => [x.lat, x.lon]);
    expect(calculo.adentro(en(50, 250), ele)).toBe(true);
    expect(calculo.adentro(en(250, 250), ele)).toBe(false);
    expect(calculo.metrosAlBorde(en(200, 160), ele)).toBeCloseTo(60, 0);
    expect(calculo.estaAfuera(en(-40, 50), [ele])).toBe(false);
    expect(calculo.estaAfuera(en(-60, 50), [ele])).toBe(true);
    expect(calculo.estaAfuera(en(-60, 50), [ele, cuadrado(-100, 0, 100)])).toBe(false);
  });

  test('reparte los minutos por cuartel', () => {
    const lotes = [
      { id: 1, limite: cuadrado(0, 0, 1000) },
      { id: 2, limite: cuadrado(1000, 0, 1000) }
    ];
    const r = calculo.recorrer([p(0, 100, 100), p(1, 500, 100), p(2, 900, 100), p(3, 1500, 100)], lotes);
    expect([...r.lotes]).toEqual([
      [1, 2],
      [2, 1]
    ]);
  });

  test('el día es el de Argentina', () => {
    expect(calculo.diaDe(Date.parse('2026-12-31T02:59:00Z'))).toBe('2026-12-30');
    expect(calculo.diaDe(calculo.inicioDia('2026-12-31'))).toBe('2026-12-31');
  });

  test('trabajo entre dos días: completo solo si no falta ninguno', () => {
    const d = (dia, km, sin = 0) => ({
      dia,
      km,
      minutos: 60,
      minutos_sin_senal: sin,
      lotes: [{ loteId: 1, minutos: 30 }]
    });
    const rango = { desde: '2026-12-01', hasta: '2026-12-02' };
    expect(trabajo([d('2026-12-01', 1.2), d('2026-12-02', 3)], rango)).toEqual({
      km: 4.2,
      minutos: 120,
      lotes: [{ loteId: 1, minutos: 60 }],
      completo: true
    });
    expect(trabajo([d('2026-12-01', 1)], rango).completo).toBe(false);
    expect(trabajo([d('2026-12-01', 1), d('2026-12-02', 1, 9)], rango).completo).toBe(false);
  });
});

describe('Recepción de puntos', () => {
  test('pide la clave', async () => {
    expect((await mandar([], 'otra')).status).toBe(401);
    expect((await request(app).post('/api/gps-posiciones').send({ puntos: [] })).status).toBe(401);
    expect((await mandar('x')).status).toBe(400);
    expect((await mandar(Array(501).fill({}))).status).toBe(400);
    delete process.env.GPS_CLAVE;
    expect((await mandar([], '')).status).toBe(503);
  });

  test('guarda una sola vez e ignora lo que no sirve', async () => {
    const u = await conEquipo();
    const c = u.equipo.codigo;
    const t = Date.now() - 10 * MIN;
    const bueno = punto(c, t, 0, 0, { velocidad: 40, bateria: 80, error: 5 });
    const r = await mandar([
      bueno,
      bueno,
      punto('agrodesconocido', t, 0),
      punto(c, Date.now() + DIA, 0),
      punto(c, Date.now() - 40 * DIA, 0),
      { ...bueno, latitud: 120 },
      { ...bueno, momento: 'x' },
      { codigo: c, momento: bueno.momento, latitud: 0, longitud: 0 },
      null
    ]);
    expect(r.body).toEqual({ recibidos: 9, guardados: 1 });
    expect((await mandar([bueno])).body.guardados).toBe(0);
    const [e] = (await ver(u)).equipos;
    expect(e).toMatchObject({ vehiculo: 'Camioneta', bateria: 80, velocidad: 40, latitud: bueno.latitud });
  });

  test('un punto atrasado completa el recorrido y no cambia la posición', async () => {
    const u = await conEquipo();
    const c = u.equipo.codigo;
    const t = mediodia(1);
    await mandar([punto(c, t, 0), punto(c, t + 2 * MIN, 2000)]);
    const recorrido = async () =>
      (await enviar(u, 'get', `/gps/equipos/${u.equipo.id}/recorrido?dia=${calculo.diaDe(t)}`)).body;
    expect((await recorrido()).puntos).toHaveLength(2);
    await mandar([punto(c, t + MIN, 1000, 500)]);
    const r = await recorrido();
    expect(r.puntos).toHaveLength(3);
    expect(r.km).toBeCloseTo(2.24, 1);
    expect((await ver(u)).equipos[0].ultimo_momento).toBe(new Date(t + 2 * MIN).toISOString());
    const dia = calculo.diaDe(t);
    const uso = (await enviar(u, 'get', `/gps/uso?desde=${dia}&hasta=${dia}`)).body;
    expect(uso).toEqual([expect.objectContaining({ bien_id: u.bien, dia, km: r.km, minutos: 2 })]);
  });

  test('un punto impreciso no mueve el vehículo en el mapa', async () => {
    const u = await conEquipo();
    const c = u.equipo.codigo;
    await mandar([punto(c, Date.now() - 2 * MIN, 0), punto(c, Date.now() - MIN, 5000, 0, { error: 900 })]);
    expect((await ver(u)).equipos[0].latitud).toBeCloseTo(-33.5, 6);
  });
});

describe('Salida de la finca', () => {
  test('avisa una vez por salida y se rearma al volver', async () => {
    const u = await conFinca({ avisar: 'siempre' });
    const c = u.equipo.codigo;
    const t = Date.now() - 12 * MIN;
    await mandar([punto(c, t, 500, 500), punto(c, t + MIN, 1040, 500)]);
    await mandar([punto(c, t + 2 * MIN, 1500, 500), punto(c, t + 3 * MIN, 500, 500)]);
    expect(u.avisos()).toEqual([]);
    await mandar([punto(c, t + 4 * MIN, 1500, 500)]);
    expect(u.avisos()).toEqual([]);
    await mandar([punto(c, t + 5 * MIN, 1900, 500)]);
    expect(u.avisos()).toHaveLength(1);
    expect(u.avisos()[0].datos.texto).toMatch(/^Camioneta salió de la finca a las \d\d:\d\d\.$/);
    await mandar([punto(c, t + 6 * MIN, 2500, 500)]);
    expect(u.avisos()).toHaveLength(1);
    expect((await ver(u)).equipos[0].salio_en).not.toBeNull();
    await mandar([punto(c, t + 7 * MIN, 500, 500)]);
    expect((await ver(u)).equipos[0].salio_en).toBeNull();
    await mandar([punto(c, t + 8 * MIN, 1500, 500), punto(c, t + 9 * MIN, 1900, 500)]);
    expect(u.avisos()).toHaveLength(2);
  });

  const salir = async (u, t = Date.now() - 5 * MIN) => {
    const c = u.equipo.codigo;
    await mandar([punto(c, t, 500, 500), punto(c, t + MIN, 1500, 500), punto(c, t + 2 * MIN, 1900, 500)]);
    return u.avisos().length;
  };

  test('respeta cuándo avisar', async () => {
    expect(await salir(await conFinca({ avisar: 'nunca' }))).toBe(0);
    const u = await conFinca();
    expect((await enviar(u, 'put', '/gps/horario', { desde: '00:00', hasta: '23:59', domingos: true })).status).toBe(
      200
    );
    expect(await salir(u)).toBe(0);
    const fuera = await conFinca();
    // Un horario de un minuto, lejos de la hora actual.
    const lejos = calculo.horaDe(Date.now() + DIA / 2).slice(0, 2);
    await enviar(fuera, 'put', '/gps/horario', { desde: `${lejos}:00`, hasta: `${lejos}:01`, domingos: true });
    expect(await salir(fuera)).toBe(1);
  });

  test('no avisa por puntos atrasados ni por un equipo que se estrena lejos', async () => {
    expect(await salir(await conFinca({ avisar: 'siempre' }), Date.now() - 60 * MIN)).toBe(0);
    const u = await conFinca({ avisar: 'siempre' });
    const c = u.equipo.codigo;
    await mandar([punto(c, Date.now() - 3 * MIN, 5000), punto(c, Date.now() - 2 * MIN, 5500)]);
    expect(u.avisos()).toEqual([]);
  });

  test('sin límites marcados no hay salidas', async () => {
    const u = await conFinca({ avisar: 'siempre' });
    await enviar(u, 'put', `/gps/fincas/${u.fincaId}/limite`, { limite: null });
    expect(await salir(u)).toBe(0);
  });
});

describe('Equipos y límites', () => {
  test('alta, cambio de celular a rastreador y baja', async () => {
    const u = await conEquipo();
    expect(u.equipo.codigo).toMatch(/^agro[a-z2-9]{11}$/);
    expect((await ver(u)).vehiculosSinEquipo).toEqual([]);
    expect((await enviar(u, 'post', '/gps/equipos', { bienId: u.bien, tipo: 'celular' })).status).toBe(409);
    await mandar([punto(u.equipo.codigo, Date.now() - MIN, 0)]);
    const ruta = `/gps/equipos/${u.equipo.id}`;
    expect((await enviar(u, 'patch', ruta, { tipo: 'rastreador' })).status).toBe(400);
    const imei = String(Date.now()).padStart(15, '8');
    const r = await enviar(u, 'patch', ruta, { tipo: 'rastreador', imei, avisar: 'nunca' });
    expect(r.body).toMatchObject({ codigo: imei, tipo: 'rastreador', avisar: 'nunca' });
    expect((await ver(u)).equipos[0].ultimo_momento).not.toBeNull();
    const otro = await registrar();
    expect((await enviar(otro, 'post', '/gps/equipos', { nombre: 'X', tipo: 'rastreador', imei })).status).toBe(409);
    expect((await enviar(u, 'delete', ruta)).status).toBe(200);
    expect((await db.query('SELECT 1 FROM posiciones_gps WHERE equipo_id = $1', [u.equipo.id])).rows).toEqual([]);
  });

  test('rechaza datos que no sirven', async () => {
    const u = await conEquipo();
    for (const datos of [
      {},
      { tipo: 'celular' },
      { tipo: 'x', nombre: 'A' },
      { tipo: 'rastreador', nombre: 'A', imei: '12' }
    ]) {
      expect((await enviar(u, 'post', '/gps/equipos', datos)).status).toBe(400);
    }
    const [a, b, c] = cuadrado(0, 0, 100);
    const lejos = [-34.5, -69.1];
    for (const limite of [
      [],
      [a, b],
      'x',
      [a, b, ['x', 1]],
      [a, b, [1]],
      [a, b, lejos],
      [a, a, a],
      Array(201).fill(a)
    ]) {
      expect((await enviar(u, 'put', `/gps/fincas/${u.fincaId}/limite`, { limite })).status).toBe(400);
    }
    expect((await enviar(u, 'put', `/gps/lotes/${u.loteId}/limite`, { limite: [a, b, c] })).status).toBe(200);
    for (const h of [{}, { desde: '7', hasta: '9' }, { desde: '10:00', hasta: '09:00' }]) {
      expect((await enviar(u, 'put', '/gps/horario', h)).status).toBe(400);
    }
    expect((await enviar(u, 'get', '/gps/uso?desde=2020-01-01&hasta=2026-01-01')).status).toBe(400);
  });

  test('al marcar un cuartel se recalculan los días anteriores', async () => {
    const u = await conEquipo();
    const t = mediodia(2);
    const dia = calculo.diaDe(t);
    await mandar([punto(u.equipo.codigo, t, 100, 100), punto(u.equipo.codigo, t + MIN, 600, 100)]);
    const uso = async () => (await enviar(u, 'get', `/gps/uso?desde=${dia}&hasta=${dia}`)).body[0].lotes;
    expect(await uso()).toEqual([]);
    await enviar(u, 'put', `/gps/lotes/${u.loteId}/limite`, { limite: cuadrado(0, 0, 1000) });
    expect(await uso()).toEqual([expect.objectContaining({ loteId: u.loteId, minutos: 1 })]);
  });
});

describe('Envíos', () => {
  async function conEnvio(u, conDtv = true) {
    const { id } = (
      await enviar(u, 'post', '/envios', { loteId: u.loteId, fecha: hoy(), kg: 9000, destinoNombre: 'Fábrica' })
    ).body;
    if (conDtv) await enviar(u, 'patch', `/envios/${id}/dtv`, { numero: '1', vencimiento: hoy() });
    return id;
  }
  const mover = (id, minutos) =>
    db.query("UPDATE envios SET gps_salida = now() - $2 * interval '1 minute' WHERE id = $1", [id, minutos]);

  test('de un transportista solo guarda lo que pasa en el viaje', async () => {
    const u = await registrar();
    const equipo = (await enviar(u, 'post', '/gps/equipos', { nombre: 'Camión de Luis', tipo: 'celular' })).body;
    const id = await conEnvio(u, false);
    const c = equipo.codigo;
    const ahora = Date.now();
    expect((await mandar([punto(c, ahora - MIN, 0)])).body.guardados).toBe(0);
    expect((await ver(u)).equipos[0].ultimo_momento).toBeNull();
    const salida = () => enviar(u, 'post', `/gps/envios/${id}/salida`, { equipoId: equipo.id });
    expect((await salida()).status).toBe(409);
    await enviar(u, 'patch', `/envios/${id}/dtv`, { numero: '1', vencimiento: hoy() });
    expect((await salida()).status).toBe(200);
    expect((await salida()).status).toBe(409);
    const otroEnvio = await conEnvio(u);
    expect((await enviar(u, 'post', `/gps/envios/${otroEnvio}/salida`, { equipoId: equipo.id })).status).toBe(409);
    await mover(id, 10);
    const r = await mandar([
      punto(c, ahora - 12 * MIN, 0),
      punto(c, ahora - 9 * MIN, 0),
      punto(c, ahora - 8 * MIN, 1000)
    ]);
    expect(r.body.guardados).toBe(2);
    expect((await ver(u)).equipos[0].envio_id).toBe(id);
    const llegada = await enviar(u, 'post', `/gps/envios/${id}/llegada`);
    expect(llegada.body.gps_km).toBeCloseTo(1, 1);
    expect((await mandar([punto(c, Date.now() + MIN, 0)])).body.guardados).toBe(0);
    expect((await enviar(u, 'get', `/gps/envios/${id}/recorrido`)).body.puntos).toHaveLength(2);
    expect((await db.query('SELECT 1 FROM dias_gps WHERE equipo_id = $1', [equipo.id])).rows).toEqual([]);
  });

  test('la salida de un envío no se avisa, y entregarlo cierra el seguimiento', async () => {
    const u = await conFinca({ avisar: 'siempre' });
    const id = await conEnvio(u);
    await enviar(u, 'post', `/gps/envios/${id}/salida`, { equipoId: u.equipo.id });
    const c = u.equipo.codigo;
    const t = Date.now() - 5 * MIN;
    await mandar([punto(c, t, 500, 500), punto(c, t + MIN, 1500, 500), punto(c, t + 2 * MIN, 1900, 500)]);
    expect(u.avisos()).toEqual([]);
    await enviar(u, 'patch', `/envios/${id}/entregar`, { kgBalanza: 8900 });
    const { rows } = await db.query('SELECT gps_llegada FROM envios WHERE id = $1', [id]);
    expect(rows[0].gps_llegada).not.toBeNull();
    const lista = (await enviar(u, 'get', '/envios')).body;
    expect(lista.find(e => e.id === id).gps_salida).not.toBeNull();
  });

  test('un envío olvidado se corta a las 24 horas', async () => {
    const u = await conEquipo();
    const id = await conEnvio(u);
    await enviar(u, 'post', `/gps/envios/${id}/salida`, { equipoId: u.equipo.id });
    await mover(id, 26 * 60);
    await mantener();
    const { rows } = await db.query(
      "SELECT gps_llegada - gps_salida = interval '24 hours' AS ok FROM envios WHERE id = $1",
      [id]
    );
    expect(rows[0].ok).toBe(true);
  });
});

test('a los 90 días borra los puntos y deja el resumen', async () => {
  const u = await conEquipo();
  const t = mediodia(20);
  await mandar([punto(u.equipo.codigo, t, 0), punto(u.equipo.codigo, t + MIN, 800)]);
  await mantener();
  const { id } = u.equipo;
  await db.query("UPDATE posiciones_gps SET momento = momento - interval '80 days' WHERE equipo_id = $1", [id]);
  await db.query('UPDATE dias_gps SET dia = dia - 80 WHERE equipo_id = $1', [id]);
  await mantener();
  expect((await db.query('SELECT 1 FROM posiciones_gps WHERE equipo_id = $1', [id])).rows).toEqual([]);
  expect((await db.query('SELECT km::float, pendiente FROM dias_gps WHERE equipo_id = $1', [id])).rows).toEqual([
    { km: 0.8, pendiente: false }
  ]);
});

describe('Combustible con GPS', () => {
  const cargar = (u, dias, cambios = {}) =>
    enviar(u, 'post', '/combustible/cargas', {
      bienId: u.bien,
      fecha: calculo.diaDe(mediodia(dias)),
      litros: 40,
      importe: 1000,
      ...cambios
    });
  const andar = (u, dias, metros) =>
    mandar([0, 1, 2].map(i => punto(u.equipo.codigo, mediodia(dias) + i * MIN, (metros / 2) * i)));

  test('marca la carga que no coincide con el recorrido', async () => {
    const u = await conEquipo();
    await cargar(u, 5);
    for (const d of [5, 4, 3]) await andar(u, d, 100);
    const { id } = (await cargar(u, 3)).body;
    const quieta = async () =>
      (await enviar(u, 'get', `/combustible?desde=${calculo.diaDe(mediodia(9))}&hasta=${hoy()}`)).body.cargas.find(
        c => c.id === id
      ).sin_movimiento;
    expect(await quieta()).toBe(true);
    await db.query('DELETE FROM dias_gps WHERE equipo_id = $1 AND dia = $2', [u.equipo.id, calculo.diaDe(mediodia(4))]);
    expect(await quieta()).toBe(false);
    await andar(u, 4, 2000);
    expect(await quieta()).toBe(false);
  });

  test('propone kilómetros y cuarteles, y guarda de dónde salió la lectura', async () => {
    const u = await conEquipo();
    await enviar(u, 'put', `/gps/lotes/${u.loteId}/limite`, { limite: cuadrado(-10, -10, 5000) });
    await andar(u, 2, 3000);
    const dia = calculo.diaDe(mediodia(2));
    const r = await enviar(u, 'get', `/gps/vehiculos/${u.bien}/trabajo?desde=${dia}&hasta=${dia}`);
    expect(r.body).toEqual({ km: 3, minutos: 2, lotes: [{ loteId: u.loteId, minutos: 2 }], completo: true });
    const carga = (await cargar(u, 2, { lectura: 1003, origenLectura: 'gps' })).body;
    expect(carga.origen_lectura).toBe('gps');
    const sinEquipo = (await enviar(u, 'post', '/bienes', { nombre: 'Tractor', tipo: 'tractor' })).body.id;
    expect((await enviar(u, 'get', `/gps/vehiculos/${sinEquipo}/trabajo?desde=${dia}&hasta=${dia}`)).status).toBe(404);
  });
});

test('un productor no ve ni toca lo de otro, y la descarga trae lo suyo', async () => {
  const [u, otro] = [await conEquipo(), await conEquipo()];
  await mandar([punto(u.equipo.codigo, Date.now() - MIN, 0)]);
  const e = `/gps/equipos/${u.equipo.id}`;
  const limite = cuadrado(0, 0, 100);
  for (const [metodo, ruta, body] of [
    ['get', `${e}/recorrido`],
    ['patch', e, { avisar: 'nunca' }],
    ['delete', e],
    ['get', `/gps/vehiculos/${u.bien}/trabajo?desde=2026-12-01&hasta=2026-12-02`],
    ['put', `/gps/fincas/${u.fincaId}/limite`, { limite }],
    ['put', `/gps/lotes/${u.loteId}/limite`, { limite }],
    ['post', '/gps/equipos', { bienId: u.bien, tipo: 'celular' }]
  ]) {
    expect([ruta, (await enviar(otro, metodo, ruta, body)).status]).toEqual([ruta, 404]);
  }
  expect((await ver(otro)).equipos.map(x => x.id)).toEqual([otro.equipo.id]);
  const mio = (await enviar(u, 'get', '/cuenta/exportar')).body.gps.equipos;
  expect(mio).toHaveLength(1);
  expect(mio[0].posiciones).toHaveLength(1);
  expect(mio[0].dias).toHaveLength(1);
  expect((await enviar(otro, 'get', '/cuenta/exportar')).body.gps.equipos[0].posiciones).toEqual([]);
});
