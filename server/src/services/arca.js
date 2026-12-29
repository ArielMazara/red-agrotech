// Conexión con los web services de ARCA: acceso (WSAA) y factura electrónica (WSFEv1).
// Manuales y decisiones: docs/diseno/modulo-facturacion.md. No conoce la base ni al productor.
const crypto = require('crypto');
const https = require('https');
const { promisify } = require('util');
const forge = require('node-forge');

const SERVIDORES = {
  prueba: { acceso: 'wsaahomo.afip.gov.ar', facturas: 'wswhomo.afip.gov.ar' },
  produccion: { acceso: 'wsaa.afip.gov.ar', facturas: 'servicios1.afip.gov.ar' }
};
const FEV1 = 'http://ar.gov.afip.dif.FEV1/';
const ESPERA_MS = 30000;

// El servidor de producción ofrece primero claves DH cortas y OpenSSL corta la conexión. Sin DH
// negocia otro cifrado de TLS 1.2, y el certificado del servidor se sigue verificando.
const CIFRADOS = 'DEFAULT:!DH';

class ErrorArca extends Error {
  constructor(mensaje, codigo = null, status = 502) {
    super(mensaje);
    this.codigo = codigo;
    this.status = status;
  }
}

// En un objeto para que los tests pongan un ARCA simulado.
const transporte = {
  enviar(host, path, accion, cuerpo) {
    return new Promise((listo, falla) => {
      const pedido = https.request(
        {
          host,
          path,
          method: 'POST',
          ciphers: CIFRADOS,
          signal: AbortSignal.timeout(ESPERA_MS),
          headers: {
            'Content-Type': 'text/xml; charset=utf-8',
            'Content-Length': Buffer.byteLength(cuerpo),
            SOAPAction: `"${accion}"`
          }
        },
        respuesta => {
          const partes = [];
          respuesta.on('data', p => partes.push(p));
          respuesta.on('error', falla);
          respuesta.on('end', () => listo(Buffer.concat(partes).toString('utf8')));
        }
      );
      pedido.on('error', falla);
      pedido.end(cuerpo);
    });
  }
};

// ---------- XML ----------
// Las respuestas son cortas y de formato fijo: alcanza con buscar cada etiqueta.
const ENTIDADES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const desescapar = t =>
  t.replace(/&(?:#(\d+)|#x([\da-f]+)|(lt|gt|quot|apos|amp));/gi, (_, dec, hex, nombre) =>
    nombre ? ENTIDADES[nombre.toLowerCase()] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))
  );
const escapar = t => String(t).replace(/[<>&"']/g, c => `&${Object.keys(ENTIDADES).find(k => ENTIDADES[k] === c)};`);
const etiquetas = (xml, nombre) =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nombre}>`, 'g'))].map(m =>
    m[1].replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, '$1').trim()
  );
const etiqueta = (xml, nombre) => etiquetas(xml, nombre)[0] ?? null;
const texto = (xml, nombre) => {
  const valor = etiqueta(xml, nombre);
  return valor === null ? null : desescapar(valor);
};
// Un objeto por nivel: { Auth: { Token } } es <Auth><Token>…</Token></Auth>. Una lista repite la etiqueta.
const aXml = objeto =>
  Object.entries(objeto)
    .filter(([, v]) => v !== undefined && v !== null)
    .flatMap(([k, v]) =>
      (Array.isArray(v) ? v : [v]).map(x => `<${k}>${typeof x === 'object' ? aXml(x) : escapar(x)}</${k}>`)
    )
    .join('');

const sobre = contenido =>
  `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${contenido}</soap:Body></soap:Envelope>`;

async function llamar(host, path, accion, contenido) {
  try {
    return await transporte.enviar(host, path, accion, sobre(contenido));
  } catch (err) {
    throw new ErrorArca('No se pudo conectar con ARCA. Probá de nuevo en unos minutos.', err.code || 'conexion', 503);
  }
}

// ---------- Certificado ----------
const sinTildes = t =>
  t
    .normalize('NFD')
    .replace(/[^\x20-\x7e]/g, '')
    .trim();

// Clave nueva y su pedido de certificado (CSR), con los datos que exige ARCA.
async function crearPedido({ cuit, razonSocial }) {
  const { privateKey } = await promisify(crypto.generateKeyPair)('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' }
  });
  const clave = forge.pki.privateKeyFromPem(privateKey);
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = forge.pki.setRsaPublicKey(clave.n, clave.e);
  csr.setSubject([
    { shortName: 'C', value: 'AR' },
    { shortName: 'O', value: sinTildes(razonSocial).slice(0, 64) || 'AgroTech' },
    { shortName: 'CN', value: 'agrotech' },
    { name: 'serialNumber', value: `CUIT ${cuit}` }
  ]);
  csr.sign(clave, forge.md.sha256.create());
  return { clave: privateKey, pedido: forge.pki.certificationRequestToPem(csr) };
}

// Devuelve el certificado en PEM y su vencimiento, o lanza un 400 con el motivo.
function leerCertificado(contenido, clavePem, cuit) {
  const mal = mensaje => {
    throw new ErrorArca(mensaje, null, 400);
  };
  let cert;
  try {
    cert = new crypto.X509Certificate(contenido);
  } catch {
    mal('El archivo no es un certificado. Subí el que descargaste de ARCA (termina en .crt).');
  }
  if (!cert.checkPrivateKey(crypto.createPrivateKey(clavePem))) {
    mal('El certificado no corresponde al último pedido generado acá.');
  }
  if (!cert.subject.split('\n').includes(`serialNumber=CUIT ${cuit}`)) mal('El certificado es de otro CUIT.');
  if (Date.parse(cert.validTo) <= Date.now()) mal('El certificado está vencido.');
  return { certificado: cert.toString(), vence: new Date(cert.validTo) };
}

// ---------- Acceso (WSAA) ----------
const MOTIVOS_ACCESO = {
  'coe.notAuthorized': 'El certificado no está asociado a «Facturación Electrónica» en ARCA.',
  'coe.alreadyAuthenticated': 'ARCA ya dio un permiso que sigue vigente. Probá de nuevo más tarde.',
  'cms.cert.expired': 'El certificado está vencido: hay que renovarlo.',
  'cms.cert.untrusted': 'ARCA no reconoce el certificado. Revisá que sea del modo elegido (prueba o producción).'
};

function firmar(contenido, certificadoPem, clavePem) {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(contenido, 'utf8');
  p7.addCertificate(certificadoPem);
  p7.addSigner({
    key: forge.pki.privateKeyFromPem(clavePem),
    certificate: certificadoPem,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() }
    ]
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

// Pide un permiso nuevo: { token, firma, vence }. Dura 12 horas y hay que reutilizarlo.
async function pedirPermiso(ambiente, certificado, clave) {
  const ahora = Date.now();
  const hora = ms => new Date(ms).toISOString();
  const pedido = `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0">${aXml({
    header: {
      uniqueId: Math.floor(ahora / 1000),
      generationTime: hora(ahora - 600000),
      expirationTime: hora(ahora + 600000)
    },
    service: 'wsfe'
  })}</loginTicketRequest>`;
  const respuesta = await llamar(
    SERVIDORES[ambiente].acceso,
    '/ws/services/LoginCms',
    '',
    `<loginCms xmlns="http://wsaa.view.sua.dvadac.desein.afip.gov"><in0>${firmar(pedido, certificado, clave)}</in0></loginCms>`
  );
  const error = texto(respuesta, 'faultcode');
  if (error) {
    const codigo = error.split(':').pop();
    throw new ErrorArca(
      MOTIVOS_ACCESO[codigo] || `ARCA no dio acceso: ${texto(respuesta, 'faultstring') || codigo}`,
      codigo
    );
  }
  const ticket = texto(respuesta, 'loginCmsReturn') || '';
  const permiso = {
    token: texto(ticket, 'token'),
    firma: texto(ticket, 'sign'),
    vence: new Date(texto(ticket, 'expirationTime'))
  };
  if (!permiso.token || !permiso.firma || Number.isNaN(permiso.vence.getTime())) {
    throw new ErrorArca('ARCA respondió algo que no se pudo leer. Probá de nuevo en unos minutos.');
  }
  return permiso;
}

// ---------- Facturas (WSFEv1) ----------
// `acceso` es { ambiente, cuit, token, firma }.
async function operar(acceso, metodo, datos) {
  const auth = acceso.token && { Auth: { Token: acceso.token, Sign: acceso.firma, Cuit: acceso.cuit } };
  const respuesta = await llamar(
    SERVIDORES[acceso.ambiente].facturas,
    '/wsfev1/service.asmx',
    FEV1 + metodo,
    `<${metodo} xmlns="${FEV1}">${aXml({ ...auth, ...datos })}</${metodo}>`
  );
  const resultado = etiqueta(respuesta, `${metodo}Result`);
  if (resultado === null) throw new ErrorArca('ARCA respondió algo que no se pudo leer.', 'respuesta');
  return resultado;
}

const mensajes = (xml, nombre) =>
  etiquetas(xml, nombre).map(e => ({ codigo: Number(texto(e, 'Code')), texto: texto(e, 'Msg') || '' }));
const unir = lista => lista.map(e => `${e.texto} (${e.codigo})`).join(' ');

function exigirSinErrores(xml) {
  const errores = mensajes(xml, 'Err');
  if (errores.length) throw new ErrorArca(`ARCA respondió: ${unir(errores)}`, errores[0].codigo);
}

async function servidoresActivos(ambiente) {
  const r = await operar({ ambiente }, 'FEDummy', {});
  return ['AppServer', 'DbServer', 'AuthServer'].every(s => texto(r, s) === 'OK');
}

async function ultimoAutorizado(acceso, puntoVenta, tipo) {
  const r = await operar(acceso, 'FECompUltimoAutorizado', { PtoVta: puntoVenta, CbteTipo: tipo });
  exigirSinErrores(r);
  const numero = Number(texto(r, 'CbteNro') ?? NaN);
  if (!Number.isInteger(numero)) throw new ErrorArca('ARCA no informó el último número.', 'respuesta');
  return numero;
}

// Fallas propias de ARCA: no dicen si llegó a autorizar.
const SIN_CERTEZA = [500, 501, 502];

// Nunca lanza: { resultado: 'aprobada' | 'rechazada' | 'dudosa', ... }. Dudosa es que no se sabe si
// ARCA la autorizó, y hay que consultar antes de reintentar.
async function solicitarCae(acceso, { puntoVenta, tipo, detalle }) {
  let r;
  try {
    r = await operar(acceso, 'FECAESolicitar', {
      FeCAEReq: {
        FeCabReq: { CantReg: 1, PtoVta: puntoVenta, CbteTipo: tipo },
        FeDetReq: { FECAEDetRequest: detalle }
      }
    });
  } catch (err) {
    return { resultado: 'dudosa', motivo: err.message };
  }
  const respuesta = etiqueta(r, 'FECAEDetResponse') || '';
  const cae = texto(respuesta, 'CAE');
  if (texto(respuesta, 'Resultado') === 'A' && /^\d{14}$/.test(cae || '')) {
    return { resultado: 'aprobada', cae, vencimiento: aFecha(texto(respuesta, 'CAEFchVto')) };
  }
  const motivos = [...mensajes(r, 'Err'), ...mensajes(respuesta, 'Observaciones').filter(o => o.codigo)];
  const codigos = motivos.map(m => m.codigo);
  if (!motivos.length || codigos.some(c => SIN_CERTEZA.includes(c))) {
    return { resultado: 'dudosa', motivo: unir(motivos) || 'ARCA no informó el resultado.' };
  }
  return { resultado: 'rechazada', codigos, motivo: unir(motivos) };
}

// 20261229 → 2026-12-29
const aFecha = f => (/^\d{8}$/.test(f || '') ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6)}` : null);

// El comprobante que ARCA tiene con ese número, o null si no existe.
async function consultar(acceso, puntoVenta, tipo, numero) {
  const r = await operar(acceso, 'FECompConsultar', {
    FeCompConsReq: { CbteTipo: tipo, CbteNro: numero, PtoVta: puntoVenta }
  });
  if (mensajes(r, 'Err').some(e => e.codigo === 602)) return null;
  exigirSinErrores(r);
  const datos = etiqueta(r, 'ResultGet');
  const cae = datos && texto(datos, 'CodAutorizacion');
  if (!/^\d{14}$/.test(cae || '')) throw new ErrorArca('ARCA no informó el comprobante.', 'respuesta');
  return {
    cae,
    vencimiento: aFecha(texto(datos, 'FchVto')),
    fecha: aFecha(texto(datos, 'CbteFch')),
    documento: Number(texto(datos, 'DocNro')),
    total: Math.round(Number(texto(datos, 'ImpTotal')) * 100)
  };
}

module.exports = {
  ErrorArca,
  transporte,
  crearPedido,
  leerCertificado,
  pedirPermiso,
  servidoresActivos,
  ultimoAutorizado,
  solicitarCae,
  consultar
};
