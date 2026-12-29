// Un Supabase Storage de mentira, con lo que usa la app. Se puede hacer fallar con `estado.falla`.
const http = require('http');

function crear() {
  const archivos = new Map();
  const estado = { falla: null, llaves: new Set(), pedidos: [] };
  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on('data', p => partes.push(p));
    req.on('end', () => {
      const cuerpo = Buffer.concat(partes);
      const url = new URL(req.url, 'http://x');
      const ruta = decodeURIComponent(url.pathname);
      const responder = (codigo, datos, tipo = 'application/json') => {
        res.writeHead(codigo, { 'content-type': tipo, 'access-control-allow-origin': '*' });
        res.end(Buffer.isBuffer(datos) ? datos : JSON.stringify(datos));
      };
      // El archivo firmado se abre sin llave, como en Supabase.
      if (req.method === 'GET' && ruta.startsWith('/storage/v1/object/sign/documentos/')) {
        const a = archivos.get(ruta.slice('/storage/v1/object/sign/documentos/'.length));
        return a && url.searchParams.get('token') === 'firmado'
          ? responder(200, a.contenido, a.tipo)
          : responder(400, { error: 'InvalidJWT' });
      }
      estado.pedidos.push(`${req.method} ${ruta}`);
      estado.llaves.add(req.headers.apikey);
      if (estado.falla && estado.falla(req.method, ruta)) return responder(500, { error: 'simulada' });
      const objeto = ruta.replace('/storage/v1/object/', '');
      if (objeto === 'list/documentos') {
        const { prefix, limit, offset } = JSON.parse(cuerpo);
        const nombres = new Map();
        for (const r of [...archivos.keys()].filter(k => k.startsWith(prefix))) {
          const [nombre, ...resto] = r.slice(prefix.length).split('/');
          nombres.set(nombre, { name: nombre, id: resto.length ? null : r });
        }
        return responder(200, [...nombres.values()].slice(offset, offset + limit));
      }
      if (objeto.startsWith('sign/documentos/')) {
        const r = objeto.slice('sign/documentos/'.length);
        return archivos.has(r)
          ? responder(200, { signedURL: `/object/sign/documentos/${r}?token=firmado` })
          : responder(400, { error: 'not_found' });
      }
      if (req.method === 'DELETE') {
        JSON.parse(cuerpo).prefixes.forEach(r => archivos.delete(r));
        return responder(200, []);
      }
      const r = objeto.slice('documentos/'.length);
      if (req.method === 'POST') {
        archivos.set(r, { contenido: cuerpo, tipo: req.headers['content-type'] });
        return responder(200, { Key: objeto });
      }
      const a = archivos.get(r);
      return a ? responder(200, a.contenido, a.tipo) : responder(400, { error: 'not_found' });
    });
  });
  return { archivos, estado, servidor };
}

module.exports = { crear };
