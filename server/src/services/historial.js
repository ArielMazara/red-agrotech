const db = require('../db');

// Anota un movimiento en el historial del productor. Dentro de una transacción se pasa su cliente.
async function registrarEvento(productorId, tipo, datos, cliente = db) {
  await cliente.query('INSERT INTO historial_eventos (productor_id, tipo, datos) VALUES ($1, $2, $3)', [
    productorId,
    tipo,
    JSON.stringify(datos)
  ]);
}

module.exports = { registrarEvento };
