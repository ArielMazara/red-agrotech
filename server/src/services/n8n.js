const db = require('../db');
const { getResumen } = require('./resumen');

const ENCABEZADO_CLAVE = 'X-AgroTech-Clave';

function origen(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

// La clave viaja solo al N8N propio (el de las variables de entorno). Cada productor puede
// cargar la dirección que quiera: si se mandara a todas, cualquiera podría quedarse con ella.
function esN8NPropio(url) {
  const destino = origen(url);
  return (
    destino !== null &&
    [process.env.N8N_SYSTEM_WEBHOOK_URL, process.env.N8N_DEFAULT_WEBHOOK_URL].some(u => origen(u) === destino)
  );
}

async function enviar(url, payload) {
  const opciones = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  };
  const clave = process.env.N8N_CLAVE_WEBHOOK;
  if (clave && esN8NPropio(url)) {
    opciones.headers[ENCABEZADO_CLAVE] = clave;
    // Una redirección podría llevar la clave a otro servidor.
    opciones.redirect = 'error';
  }
  try {
    const response = await fetch(url, opciones);
    if (response.status === 401 || response.status === 403) {
      console.error('[n8n] N8N rechazó el aviso: revisá que N8N_CLAVE_WEBHOOK sea la misma en los dos lados');
    }
    return { success: response.ok, status: response.status };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// Dispara el webhook de N8N configurado por el productor. No bloquea la respuesta
// al cliente: los llamadores usan esto en "fire and forget".
async function notificarN8N(productorId, evento, datos) {
  const { rows } = await db.query(
    `SELECT c.webhook_url, c.habilitado, p.telefono AS whatsapp_telefono, p.email, p.email_verificado
     FROM config_n8n c JOIN productores p ON p.id = c.productor_id
     WHERE c.productor_id = $1`,
    [productorId]
  );
  const config = rows[0];
  if (!config || !config.habilitado || !config.webhook_url) return { success: false };
  // Sin email confirmado no sabemos de quién es ese email ni ese teléfono: no se manda nada.
  if (!config.email_verificado) return { success: false, motivo: 'email_no_verificado' };

  const resumen = await getResumen(productorId);
  const payload = {
    app: 'AgroTech',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    evento,
    datos,
    resumen,
    email: config.email || null,
    whatsapp: {
      telefono: config.whatsapp_telefono || null
    }
  };

  return enviar(config.webhook_url, payload);
}

// Dispara el webhook "de sistema" (fijo por variable de entorno, no configurable
// por productor) usado para flujos que ocurren antes de estar logueado, como la
// recuperación de contraseña.
async function notificarSistemaN8N(evento, datos) {
  const url = process.env.N8N_SYSTEM_WEBHOOK_URL;
  if (!url) return { success: false, error: 'N8N_SYSTEM_WEBHOOK_URL no configurada' };

  return enviar(url, { app: 'AgroTech', timestamp: new Date().toISOString(), evento, datos });
}

module.exports = { notificarN8N, notificarSistemaN8N };
