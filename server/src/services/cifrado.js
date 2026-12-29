// Cifrado de las claves privadas y los tickets de ARCA (AES-256-GCM). La llave es una variable de
// entorno: quien tenga solo la base no puede leerlos.
const crypto = require('crypto');
const { fallar } = require('./iva');

const configurado = () => (process.env.ARCA_CLAVE_CIFRADO || '').length >= 32;

function llave() {
  if (!configurado()) fallar('Falta configurar el cifrado de los certificados en el servidor', 503);
  return crypto.createHash('sha256').update(process.env.ARCA_CLAVE_CIFRADO).digest();
}

// `contexto` ata el dato a su dueño: copiado a la fila de otro productor, no se descifra.
function cifrar(texto, contexto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', llave(), iv).setAAD(Buffer.from(contexto));
  const cifrado = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), cifrado]).toString('base64');
}

function descifrar(guardado, contexto) {
  const b = Buffer.from(guardado, 'base64');
  const clave = llave();
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', clave, b.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(contexto)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return fallar('No se pudo leer el certificado guardado: hay que generar uno nuevo', 409);
  }
}

module.exports = { configurado, cifrar, descifrar };
