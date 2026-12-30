// Leen un dato de lo que se manda a la API y cortan con un mensaje claro si no sirve.
const { fallar } = require('./errores');
const { hoy } = require('./fechas');
const { errorFecha, errorOpcion, errorTexto, esIdValido } = require('./validar');

const vacio = v => v === undefined || v === null || v === '';

function leerNumero(valor, campo, { max = 1e7, cero = false, opcional = true } = {}) {
  if (vacio(valor)) return opcional ? null : fallar(`Falta ${campo}`);
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0 || (n === 0 && !cero) || n > max) fallar(`${campo} no es un número válido`);
  return n;
}

function leerFecha(valor, campo) {
  if (vacio(valor)) fallar(`Falta ${campo}`);
  const error = errorFecha(valor, campo);
  if (error) fallar(error);
  return String(valor).slice(0, 10);
}

function leerId(valor, mensaje) {
  if (!esIdValido(valor)) fallar(mensaje);
  return Number(valor);
}

function leerTexto(valor, max, campo) {
  const error = errorTexto(valor, max, campo);
  if (error) fallar(error);
  return (valor || '').trim() || null;
}

function leerPeriodo(b) {
  const desde = leerFecha(b.desde, 'desde');
  const hasta = leerFecha(b.hasta, 'hasta');
  if (desde > hasta) fallar('El período termina antes de empezar');
  return { desde, hasta };
}

// Cómo se pagó lo que va a crear un gasto.
function leerPago(b) {
  const estado = b.estadoPago || 'pagado';
  const error = errorOpcion(estado, ['pagado', 'programado'], 'estadoPago') || errorFecha(b.fechaPago, 'fechaPago');
  if (error) fallar(error);
  if (estado === 'programado' && !b.fechaPago) fallar('Falta la fecha de vencimiento');
  return { estado, fecha: b.fechaPago ? String(b.fechaPago).slice(0, 10) : hoy() };
}

module.exports = { leerFecha, leerId, leerNumero, leerPago, leerPeriodo, leerTexto, vacio };
