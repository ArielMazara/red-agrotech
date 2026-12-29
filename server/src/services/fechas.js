// Fechas como texto. "Hoy" es siempre el de Argentina: el servidor de producción corre en UTC.
const hoy = () => new Date().toLocaleDateString('sv', { timeZone: 'America/Argentina/Buenos_Aires' });

// 2026-12-29, venga de la base como texto o como Date.
const fechaISO = f => (f instanceof Date ? f.toISOString() : String(f)).slice(0, 10);

// 29/12/2026, para los mensajes y los PDF.
const fechaCorta = f => fechaISO(f).split('-').reverse().join('/');

module.exports = { hoy, fechaISO, fechaCorta };
