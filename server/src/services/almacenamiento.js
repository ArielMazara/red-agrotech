// Archivos en Supabase Storage, en un espacio privado (ver docs/adr/0014).
// Es el único archivo que sabe dónde se guardan: para mudarse a otro servicio, se cambia acá.
const { fallar } = require('./errores');

const ESPACIO = 'documentos';
const SEGUNDOS_ENLACE = 300;

const disponible = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
const base = () => `${process.env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1`;

async function pedir(metodo, ruta, { cuerpo, tipo = 'application/json', segundos = 20 } = {}) {
  if (!disponible()) fallar('Guardar documentos todavía no está habilitado en el servidor', 503);
  let res;
  try {
    res = await fetch(`${base()}${ruta}`, {
      method: metodo,
      // La llave saltea los permisos de Supabase: va solo en este encabezado y nunca a una respuesta o al log.
      headers: { apikey: process.env.SUPABASE_SECRET_KEY, ...(cuerpo && { 'content-type': tipo }) },
      body: cuerpo && (Buffer.isBuffer(cuerpo) ? cuerpo : JSON.stringify(cuerpo)),
      signal: AbortSignal.timeout(segundos * 1000)
    });
  } catch (err) {
    console.error('Almacenamiento sin respuesta:', metodo, err.name);
    fallar('No se pudo conectar con el lugar donde se guardan los archivos. Probá de nuevo.', 503);
  }
  if (!res.ok) {
    console.error('El almacenamiento respondió', res.status, metodo, (await res.text().catch(() => '')).slice(0, 300));
    fallar('No se pudo completar la operación con el archivo. Probá de nuevo.', 503);
  }
  return res;
}

const subir = (ruta, contenido, tipo) =>
  pedir('POST', `/object/${ESPACIO}/${ruta}`, { cuerpo: contenido, tipo, segundos: 60 });

async function borrar(rutas) {
  for (let i = 0; i < rutas.length; i += 100) {
    await pedir('DELETE', `/object/${ESPACIO}`, { cuerpo: { prefixes: rutas.slice(i, i + 100) } });
  }
}

// Dirección para abrir el archivo sin sesión. Vence sola.
async function enlace(ruta) {
  const res = await pedir('POST', `/object/sign/${ESPACIO}/${ruta}`, { cuerpo: { expiresIn: SEGUNDOS_ENLACE } });
  return base() + (await res.json()).signedURL;
}

// Lo que hay adentro de una carpeta. Las carpetas vienen sin id.
async function listar(carpeta = '') {
  const todo = [];
  for (;;) {
    const res = await pedir('POST', `/object/list/${ESPACIO}`, {
      cuerpo: { prefix: carpeta, limit: 1000, offset: todo.length, sortBy: { column: 'name', order: 'asc' } }
    });
    const parte = await res.json();
    todo.push(...parte);
    if (parte.length < 1000) return todo;
  }
}

// Borra todo lo de un productor, aunque algún archivo haya quedado sin su fila en la base.
async function vaciar(productorId) {
  const archivos = await listar(`${productorId}/`);
  await borrar(archivos.map(a => `${productorId}/${a.name}`));
}

const bajar = async ruta =>
  Buffer.from(await (await pedir('GET', `/object/${ESPACIO}/${ruta}`, { segundos: 60 })).arrayBuffer());

module.exports = { SEGUNDOS_ENLACE, disponible, subir, borrar, enlace, listar, vaciar, bajar };
