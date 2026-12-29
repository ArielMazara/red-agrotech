// ARCA de mentira para los tests: responde el mismo XML que el real y lleva su propia numeración.
const forge = require('node-forge');
const arca = require('../src/services/arca');

const valor = (xml, nombre) => (xml.match(new RegExp(`<${nombre}>([^<]*)</${nombre}>`)) || [])[1];
const sobre = c =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`;
const respuesta = (metodo, c) =>
  sobre(
    `<${metodo}Response xmlns="http://ar.gov.afip.dif.FEV1/"><${metodo}Result>${c}</${metodo}Result></${metodo}Response>`
  );
const error = (codigo, texto) => `<Errors><Err><Code>${codigo}</Code><Msg>${texto}</Msg></Err></Errors>`;

const simulado = {
  comprobantes: new Map(),
  pedidos: [],
  permisos: 0,
  // null, 'corte-antes', 'corte-despues', 'rechazo' o 'error-interno': qué le pasa al próximo pedido de CAE.
  falla: null
};

const clave = xml => [valor(xml, 'Cuit'), valor(xml, 'PtoVta'), valor(xml, 'CbteTipo')].join('-');
const lista = k => simulado.comprobantes.get(k) || simulado.comprobantes.set(k, []).get(k);
const corte = () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }));

function acceso(xml) {
  // La firma tiene que abrirse y traer adentro el pedido para el servicio de facturas.
  const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.decode64(valor(xml, 'in0'))));
  if (!p7.rawCapture.content.value[0].value.includes('<service>wsfe</service>')) throw new Error('Pedido inválido');
  simulado.permisos += 1;
  const ticket = `<?xml version="1.0"?><loginTicketResponse><header><expirationTime>${new Date(
    Date.now() + 12 * 3600000
  ).toISOString()}</expirationTime></header><credentials><token>TOKEN==</token><sign>FIRMA==</sign></credentials></loginTicketResponse>`;
  return sobre(
    `<loginCmsResponse><loginCmsReturn>${ticket.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}</loginCmsReturn></loginCmsResponse>`
  );
}

const metodos = {
  FEDummy: () => '<AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer>',
  FECompUltimoAutorizado: xml => `<CbteNro>${lista(clave(xml)).length}</CbteNro>`,
  FECompConsultar(xml) {
    const c = lista(clave(xml))[Number(valor(xml, 'CbteNro')) - 1];
    if (!c) return error(602, 'No existen datos en nuestros registros');
    return `<ResultGet><DocNro>${c.doc}</DocNro><CbteFch>${c.fecha}</CbteFch><ImpTotal>${c.total}</ImpTotal><Resultado>A</Resultado><CodAutorizacion>${c.cae}</CodAutorizacion><FchVto>20991231</FchVto></ResultGet>`;
  },
  FECAESolicitar(xml) {
    simulado.pedidos.push(xml);
    const falla = simulado.falla;
    simulado.falla = null;
    if (falla === 'corte-antes') return corte();
    if (falla === 'error-interno') return error(501, 'Error interno de base de datos');
    const rechazo = (codigo, texto) =>
      `<FeDetResp><FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>${codigo}</Code><Msg>${texto}</Msg></Obs></Observaciones><CAE></CAE></FECAEDetResponse></FeDetResp>`;
    if (falla === 'rechazo') return rechazo(10192, 'Debe realizar una factura de crédito electrónica');
    const emitidos = lista(clave(xml));
    if (Number(valor(xml, 'CbteDesde')) !== emitidos.length + 1) return rechazo(10016, 'El número no es el próximo');
    const cae = String(70000000000000 + simulado.pedidos.length);
    emitidos.push({ cae, doc: valor(xml, 'DocNro'), fecha: valor(xml, 'CbteFch'), total: valor(xml, 'ImpTotal') });
    if (falla === 'corte-despues') return corte();
    return `<FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CAE>${cae}</CAE><CAEFchVto>20991231</CAEFchVto></FECAEDetResponse></FeDetResp>`;
  }
};

arca.transporte.enviar = async (host, path, accion, xml) => {
  if (path.endsWith('LoginCms')) return acceso(xml);
  const metodo = accion.split('/').pop();
  return respuesta(metodo, await metodos[metodo](xml));
};

// Firma el pedido (CSR) como lo haría ARCA.
const autoridad = forge.pki.rsa.generateKeyPair(1024);
simulado.certificar = (pedido, { dias = 700 } = {}) => {
  const csr = forge.pki.certificationRequestFromPem(pedido);
  if (!csr.verify()) throw new Error('CSR inválido');
  const cert = forge.pki.createCertificate();
  cert.publicKey = csr.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 1000 * 86400000);
  cert.validity.notAfter = new Date(Date.now() + dias * 86400000);
  cert.setSubject(csr.subject.attributes);
  cert.setIssuer([{ shortName: 'CN', value: 'Computadores Test' }]);
  cert.sign(autoridad.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert);
};

module.exports = simulado;
