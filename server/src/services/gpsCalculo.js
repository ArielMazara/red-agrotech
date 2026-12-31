// Cuentas del GPS, sin base de datos. Un punto es { t, lat, lon, error }: t en milisegundos y error en metros.
const ERROR_MAXIMO = 50; // m: un punto peor que esto no se usa (suele venir de las antenas, no del GPS)
const PASO = 15; // m: menos que esto es el temblor del GPS con el vehículo quieto
const LENTO = 90 * 1000; // ms: si tarda más que esto en hacer un paso, estuvo parado
const HUECO = 5 * 60 * 1000; // ms sin puntos: no se sabe qué hizo
const QUIETO = 300; // m: si en el hueco se alejó menos que esto, estuvo estacionado con el equipo dormido
const VELOCIDAD_MAXIMA = 150; // km/h: más que esto es un salto del GPS
const MARGEN_LIMITE = 50; // m por fuera del límite que todavía cuentan como adentro

const RADIO = 6371008.8;
const rad = g => (g * Math.PI) / 180;

function metros(a, b) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2;
  const y = Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * RADIO * Math.asin(Math.sqrt(x + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * y));
}

// Argentina está siempre en UTC-3.
const DESFASE = 3 * 60 * 60 * 1000;
const diaDe = t => new Date(t - DESFASE).toISOString().slice(0, 10);
const horaDe = t => new Date(t - DESFASE).toISOString().slice(11, 16);
const inicioDia = dia => Date.parse(`${dia}T00:00:00-03:00`);

function adentro(p, limite) {
  let dentro = false;
  for (let i = 0, j = limite.length - 1; i < limite.length; j = i, i += 1) {
    const [lat1, lon1] = limite[i];
    const [lat2, lon2] = limite[j];
    if (lat1 > p.lat !== lat2 > p.lat && p.lon < ((lon2 - lon1) * (p.lat - lat1)) / (lat2 - lat1) + lon1) {
      dentro = !dentro;
    }
  }
  return dentro;
}

// Metros hasta el borde más cercano, en un plano: a escala de una finca la diferencia no se nota.
function metrosAlBorde(p, limite) {
  const plano = ([lat, lon]) => [rad(lon - p.lon) * RADIO * Math.cos(rad(p.lat)), rad(lat - p.lat) * RADIO];
  let menor = Infinity;
  for (let i = 0; i < limite.length; i += 1) {
    const [x1, y1] = plano(limite[i]);
    const [x2, y2] = plano(limite[(i + 1) % limite.length]);
    const largo = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    const k = largo ? Math.min(1, Math.max(0, -(x1 * (x2 - x1) + y1 * (y2 - y1)) / largo)) : 0;
    menor = Math.min(menor, Math.hypot(x1 + k * (x2 - x1), y1 + k * (y2 - y1)));
  }
  return menor;
}

const estaAfuera = (p, limites) => limites.every(l => !adentro(p, l) && metrosAlBorde(p, l) > MARGEN_LIMITE);

// Kilómetros y minutos en movimiento de puntos en orden, y los minutos en cada lote ({ id, limite }).
// `puntos` trae el recorrido para dibujar, sin los que no aportan. Un hueco en el que se movió no suma.
function recorrer(entrada, lotes = []) {
  const buenos = entrada.filter(p => !(p.error > ERROR_MAXIMO));
  const r = { km: 0, minutos: 0, minutosSinSenal: 0, lotes: new Map(), puntos: [] };
  let base = null; // último punto en el que se movió
  let cerca = null; // último punto recibido sin alejarse de la base
  for (const p of buenos) {
    if (!base) {
      base = cerca = p;
      r.puntos.push({ ...p, hueco: false });
      continue;
    }
    const m = metros(base, p);
    if (m < PASO) {
      cerca = p;
      continue;
    }
    const espera = p.t - cerca.t;
    if (metros(cerca, p) / 1000 / (espera / 3600000) > VELOCIDAD_MAXIMA) continue;
    const hueco = espera > HUECO;
    if (hueco) {
      if (m > QUIETO) r.minutosSinSenal += espera / 60000;
    } else {
      const minutos = (p.t - base.t <= LENTO ? p.t - base.t : espera) / 60000;
      r.km += m / 1000;
      r.minutos += minutos;
      const medio = { lat: (base.lat + p.lat) / 2, lon: (base.lon + p.lon) / 2 };
      const lote = lotes.find(l => adentro(medio, l.limite));
      if (lote) r.lotes.set(lote.id, (r.lotes.get(lote.id) || 0) + minutos);
    }
    base = cerca = p;
    r.puntos.push({ ...p, hueco });
  }
  return r;
}

module.exports = {
  ERROR_MAXIMO,
  adentro,
  diaDe,
  estaAfuera,
  horaDe,
  inicioDia,
  metros,
  metrosAlBorde,
  recorrer
};
