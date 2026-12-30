// El puente del servidor (nube/puente-gps.js) contra una API de mentira que se cae y vuelve.
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const PUENTE = path.join(__dirname, '../../nube/puente-gps.js');
const PUERTO = 18090;
let carpeta;
let api;
let puente;
let estado = 200;
let tandas = [];

const esperar = async (cumple, intentos = 100) => {
  for (let i = 0; i < intentos; i += 1) {
    if (await cumple()) return;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('No se cumplió a tiempo');
};
async function prender() {
  puente = spawn(process.execPath, [PUENTE], {
    env: {
      AGROTECH_API: `http://127.0.0.1:${api.address().port}`,
      GPS_CLAVE: 'clave',
      GPS_CARPETA: carpeta,
      GPS_PUERTO_PUENTE: String(PUERTO),
      GPS_CADA_MS: '50'
    }
  });
  await esperar(() =>
    fetch(`http://127.0.0.1:${PUERTO}/salud`)
      .then(r => r.ok)
      .catch(() => false)
  );
}
const apagar = () =>
  new Promise(listo => {
    puente.on('exit', listo);
    puente.kill('SIGKILL');
  });
const deTraccar = (n, cambios = {}) =>
  fetch(`http://127.0.0.1:${PUERTO}/`, {
    method: 'POST',
    body: JSON.stringify({
      position: {
        fixTime: `2026-12-30T12:00:${String(n).padStart(2, '0')}.000+00:00`,
        latitude: -33.5,
        longitude: -69.1,
        speed: 10,
        accuracy: 8,
        valid: true,
        attributes: { batteryLevel: 77 },
        ...cambios
      },
      device: { uniqueId: 'agroprueba' }
    })
  });
const llegaron = () => tandas.flat().map(p => Number(p.momento.slice(17, 19)));

beforeAll(async () => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-'));
  api = http.createServer((req, res) => {
    let texto = '';
    req.on('data', x => (texto += x));
    req.on('end', () => {
      if (estado === 200 && req.headers['x-agrotech-clave'] === 'clave') tandas.push(JSON.parse(texto).puntos);
      res.writeHead(estado).end('{}');
    });
  });
  await new Promise(r => api.listen(0, '127.0.0.1', r));
  await prender();
});
afterAll(async () => {
  await apagar();
  await new Promise(r => {
    api.close(r);
    api.closeAllConnections();
  });
  fs.rmSync(carpeta, { recursive: true });
});

test('manda lo justo, con la velocidad en km/h, y saltea lo que no es un punto nuevo', async () => {
  expect((await deTraccar(1)).status).toBe(204);
  expect((await deTraccar(2, { valid: false })).status).toBe(204);
  expect((await fetch(`http://127.0.0.1:${PUERTO}/`, { method: 'POST', body: 'x' })).status).toBe(400);
  await esperar(() => tandas.length);
  expect(tandas.flat()).toEqual([
    {
      codigo: 'agroprueba',
      momento: '2026-12-30T12:00:01.000+00:00',
      latitud: -33.5,
      longitud: -69.1,
      velocidad: 18.5,
      error: 8,
      bateria: 77
    }
  ]);
});

test('con la API caída, y aunque se corte la luz, no pierde puntos', async () => {
  tandas = [];
  estado = 503;
  for (const n of [10, 11, 12]) await deTraccar(n);
  await esperar(() => fs.existsSync(path.join(carpeta, 'enviando.jsonl')));
  await apagar();
  fs.appendFileSync(path.join(carpeta, 'cola.jsonl'), '{"codigo":"a medi\n');
  await prender();
  await deTraccar(13);
  expect(tandas).toEqual([]);
  estado = 200;
  await esperar(() => llegaron().includes(13));
  expect([...new Set(llegaron())].sort()).toEqual([10, 11, 12, 13]);
});

test('parte una cola larga en tandas', async () => {
  tandas = [];
  estado = 503;
  await deTraccar(20);
  const linea = JSON.stringify({ codigo: 'a', momento: '2026-12-30T12:00:21.000+00:00' });
  await esperar(() => fs.existsSync(path.join(carpeta, 'enviando.jsonl')));
  fs.writeFileSync(path.join(carpeta, 'cola.jsonl'), `${linea}\n`.repeat(1200));
  estado = 200;
  await esperar(() => tandas.flat().length >= 1201);
  expect(Math.max(...tandas.map(t => t.length))).toBe(500);
});
