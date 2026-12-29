#!/usr/bin/env node
// Copia a esta PC los archivos del módulo Documentos: el backup de la base no los incluye.
// Baja solo los que faltan. Los que se borraron en la app quedan en la copia.
//
// Uso:   node scripts/backup-documentos.js
// Lee SUPABASE_URL y SUPABASE_SECRET_KEY de ~/.config/agrotech/supabase.env, que tiene que ser legible
// solo por tu usuario (chmod 600). Guarda en ~/agrotech-backups/documentos (o en $BACKUP_DIR/documentos).
const fs = require('fs');
const os = require('os');
const path = require('path');
const almacenamiento = require('../server/src/services/almacenamiento');

const CLAVES = process.env.AGROTECH_SUPABASE_FILE || path.join(os.homedir(), '.config/agrotech/supabase.env');
const DESTINO = path.join(process.env.BACKUP_DIR || path.join(os.homedir(), 'agrotech-backups'), 'documentos');
const RUTA = /^\d+\/[\w-]+\.\w+$/;

function leerClaves() {
  if (almacenamiento.disponible() || !fs.existsSync(CLAVES)) return;
  if (fs.statSync(CLAVES).mode & 0o077) {
    throw new Error(`${CLAVES} tiene que ser solo tuyo. Corré: chmod 600 "${CLAVES}"`);
  }
  for (const linea of fs.readFileSync(CLAVES, 'utf8').split('\n')) {
    const [, nombre, valor] = linea.match(/^(SUPABASE_URL|SUPABASE_SECRET_KEY)=(.+)$/) || [];
    if (nombre) process.env[nombre] = valor.trim();
  }
}

async function copiar() {
  leerClaves();
  if (!almacenamiento.disponible()) throw new Error(`Faltan SUPABASE_URL y SUPABASE_SECRET_KEY en ${CLAVES}`);
  fs.mkdirSync(DESTINO, { recursive: true, mode: 0o700 });
  let nuevos = 0;
  let total = 0;
  for (const carpeta of await almacenamiento.listar()) {
    for (const archivo of await almacenamiento.listar(`${carpeta.name}/`)) {
      const ruta = `${carpeta.name}/${archivo.name}`;
      // La ruta se usa para escribir en el disco: solo se aceptan las que arma la app.
      if (!RUTA.test(ruta)) continue;
      total += 1;
      const destino = path.join(DESTINO, ruta);
      if (fs.existsSync(destino)) continue;
      fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
      // Se escribe aparte y se renombra: un corte no deja un archivo a medias que parezca bueno.
      fs.writeFileSync(`${destino}.parcial`, await almacenamiento.bajar(ruta), { mode: 0o600 });
      fs.renameSync(`${destino}.parcial`, destino);
      nuevos += 1;
    }
  }
  console.log(`Listo: ${total} documentos en la nube, ${nuevos} nuevos copiados en ${DESTINO}`);
}

copiar().catch(err => {
  console.error(`No se pudo completar la copia: ${err.message}`);
  process.exit(1);
});
