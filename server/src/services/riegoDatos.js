// Lee y revisa lo que se manda a Riego. La factura de luz también se lee desde IVA.
const { fallar } = require('./errores');
const { hoy } = require('./fechas');
const { leerId, leerNumero, leerPeriodo, leerTexto, vacio } = require('./leer');
const { esIdValido } = require('./validar');

const MAXIMO_HORAS = 7 * 24;
const MAXIMO_DIAS_FACTURA = 100;
// El reloj del celular puede estar unos minutos adelantado.
const TOLERANCIA_MS = 5 * 60000;

// Un momento con su zona horaria, como lo arma toISOString() en el navegador.
function leerMomento(valor, campo) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(valor)) {
    fallar(`${campo} debe ser una fecha y hora con zona horaria`);
  }
  const momento = new Date(valor);
  if (Number.isNaN(momento.getTime())) fallar(`${campo} no es una fecha válida`);
  if (momento.getTime() > Date.now() + TOLERANCIA_MS) fallar('Un riego no puede ser futuro');
  return momento;
}

function leerPozo(b) {
  const nombre = leerTexto(b.nombre, 80, 'nombre');
  if (!nombre) fallar('Falta el nombre del pozo');
  return {
    nombre,
    fincaId: leerId(b.fincaId, 'Elegí la finca'),
    bienId: vacio(b.bienId) ? null : leerId(b.bienId, 'La bomba no es válida'),
    kw: leerNumero(b.kw, 'kw', { max: 10000, opcional: false }),
    caudal: leerNumero(b.caudal, 'caudal', { max: 10000 }),
    perforacion: leerTexto(b.perforacion, 40, 'perforacion')
  };
}

function leerRiego(b) {
  const inicio = leerMomento(b.inicio, 'inicio');
  const fin = vacio(b.fin) ? null : leerMomento(b.fin, 'fin');
  if (fin && fin <= inicio) fallar('El riego tiene que terminar después de empezar');
  if (fin && (fin - inicio) / 3600000 > MAXIMO_HORAS) fallar('Un riego no puede durar más de una semana');
  if (!Array.isArray(b.loteIds) || !b.loteIds.length || !b.loteIds.every(esIdValido)) {
    fallar('Elegí al menos un cuartel');
  }
  const lecturaInicial = leerNumero(b.lecturaInicial, 'lecturaInicial', { max: 1e9, cero: true });
  const lecturaFinal = leerNumero(b.lecturaFinal, 'lecturaFinal', { max: 1e9, cero: true });
  if (lecturaFinal !== null && !fin) fallar('La lectura final va cuando termina el riego');
  if (lecturaFinal !== null && lecturaInicial === null) fallar('Falta la lectura del medidor al empezar');
  if (lecturaFinal !== null && lecturaFinal <= lecturaInicial) {
    fallar('La lectura final tiene que ser mayor que la inicial');
  }
  return {
    pozoId: leerId(b.pozoId, 'Elegí el pozo'),
    loteIds: [...new Set(b.loteIds.map(Number))],
    inicio,
    fin,
    lecturaInicial,
    lecturaFinal,
    notas: leerTexto(b.notas, 300, 'notas')
  };
}

function leerPeriodoFacturado(b) {
  const { desde, hasta } = leerPeriodo(b);
  if (hasta > hoy()) fallar('El período de la factura no puede ser futuro');
  if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > MAXIMO_DIAS_FACTURA) {
    fallar(`El período de una factura no puede pasar los ${MAXIMO_DIAS_FACTURA} días`);
  }
  return { pozoId: leerId(b.pozoId, 'Elegí el pozo'), desde, hasta };
}

function leerFacturaDeLuz(b) {
  if (!b || typeof b !== 'object') fallar('riego debe tener el pozo, el período y los kWh');
  return { ...leerPeriodoFacturado(b), kwh: leerNumero(b.kwh, 'kwh', { opcional: false }) };
}

module.exports = {
  leerFacturaDeLuz,
  leerPeriodoFacturado,
  leerPozo,
  leerRiego
};
