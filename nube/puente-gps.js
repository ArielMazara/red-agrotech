// Puente entre Traccar y AgroTech. Traccar pierde el punto que no puede entregar: acá se guardan en disco y se
// mandan de a tandas hasta que la API los recibe. Corre en el servidor, sin dependencias. Ver nube/README.md.
const fs = require('fs');
const http = require('http');
const path = require('path');

const API = process.env.AGROTECH_API || '';
const CLAVE = process.env.GPS_CLAVE || '';
const CARPETA = process.env.GPS_CARPETA || '/datos';
const PUERTO = Number(process.env.GPS_PUERTO_PUENTE || 8090);
const CADA = Number(process.env.GPS_CADA_MS || 10000);
const TANDA = 500;
const MAXIMO = 100 * 1024 * 1024; // de cola: varios días sin API

if (!API || !CLAVE) {
  console.error('Faltan AGROTECH_API o GPS_CLAVE');
  process.exit(1);
}
fs.mkdirSync(CARPETA, { recursive: true });
const cola = path.join(CARPETA, 'cola.jsonl');
const enviando = path.join(CARPETA, 'enviando.jsonl');

// De lo que manda Traccar queda solo lo que usa AgroTech. La velocidad viene en nudos.
function simplificar({ position: p, device: d }) {
  return {
    codigo: d.uniqueId,
    momento: p.fixTime,
    latitud: p.latitude,
    longitud: p.longitude,
    velocidad: Math.round(p.speed * 1.852 * 10) / 10,
    error: p.accuracy,
    bateria: p.attributes && p.attributes.batteryLevel
  };
}

const servidor = http.createServer((req, res) => {
  const responder = status => res.writeHead(status).end();
  if (req.method === 'GET' && req.url === '/salud') return responder(204);
  if (req.method !== 'POST') return responder(405);
  let texto = '';
  req.setEncoding('utf8');
  req.on('data', parte => {
    texto += parte;
    if (texto.length > 100000) req.destroy();
  });
  req.on('end', () => {
    try {
      const datos = JSON.parse(texto);
      // Sin satélites, Traccar repite la última posición conocida: no es un punto nuevo.
      if (datos.position.valid === false) return responder(204);
      if (fs.existsSync(cola) && fs.statSync(cola).size > MAXIMO) {
        console.error('La cola está llena: se descarta un punto');
        return responder(204);
      }
      fs.appendFileSync(cola, JSON.stringify(simplificar(datos)) + '\n');
      responder(204);
    } catch (err) {
      console.error('Punto que no se pudo guardar:', err.message);
      responder(400);
    }
  });
});

function leer(archivo) {
  const puntos = [];
  for (const linea of fs.readFileSync(archivo, 'utf8').split('\n')) {
    // Un corte de luz puede dejar la última línea a medias.
    try {
      if (linea) puntos.push(JSON.parse(linea));
    } catch {
      console.error('Línea dañada, se saltea');
    }
  }
  return puntos;
}

// La tanda se aparta antes de mandarla. Si algo falla queda ahí y se repite: la API no guarda dos veces un punto.
async function enviar() {
  if (!fs.existsSync(enviando)) {
    if (!fs.existsSync(cola)) return;
    fs.renameSync(cola, enviando);
  }
  const puntos = leer(enviando);
  for (let i = 0; i < puntos.length; i += TANDA) {
    const respuesta = await fetch(`${API}/api/gps-posiciones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AgroTech-Clave': CLAVE },
      body: JSON.stringify({ puntos: puntos.slice(i, i + TANDA) }),
      redirect: 'error',
      // La API dormida tarda cerca de un minuto en despertar.
      signal: AbortSignal.timeout(90000)
    });
    if (!respuesta.ok) throw new Error(`la API respondió ${respuesta.status}`);
  }
  fs.rmSync(enviando);
}

let fallas = 0;
async function repetir() {
  try {
    await enviar();
    if (fallas) console.log('La API volvió a recibir los puntos');
    fallas = 0;
  } catch (err) {
    fallas += 1;
    if (fallas === 1 || fallas % 30 === 0) console.error(`No se pudo mandar (${fallas}): ${err.message}`);
  }
  setTimeout(repetir, Math.min(CADA * (fallas + 1), 60000));
}

servidor.listen(PUERTO, () => console.log(`Puente GPS en el puerto ${PUERTO}`));
repetir();
for (const señal of ['SIGTERM', 'SIGINT']) process.on(señal, () => process.exit(0));
