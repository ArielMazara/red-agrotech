// Cada hora cierra los envíos olvidados, resume los días que faltan y borra los puntos de más de 90 días.
const { mantener } = require('../services/gps');

const INTERVALO_MS = 60 * 60 * 1000;

function iniciarSchedulerGps() {
  const correr = () => mantener().catch(err => console.error('[gps-scheduler]', err.message));
  setTimeout(correr, 120 * 1000);
  setInterval(correr, INTERVALO_MS);
}

module.exports = { iniciarSchedulerGps };
