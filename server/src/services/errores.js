// Sin dependencias: también lo usa scripts/backup-documentos.js, que corre sin instalar la API.
const fallar = (mensaje, status = 400) => {
  throw Object.assign(new Error(mensaje), { status });
};

module.exports = { fallar };
