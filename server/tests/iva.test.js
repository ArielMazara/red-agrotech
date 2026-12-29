// La IA se reemplaza por un doble: los tests no llaman a Claude.
const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {}
  class RateLimitError extends APIError {}
  function Anthropic() {
    return { messages: { create: mockCreate } };
  }
  Anthropic.APIError = APIError;
  Anthropic.RateLimitError = RateLimitError;
  return Anthropic;
});

const { app, request, registrar, cerrarDb } = require('./helpers');
const { calcularPosicion, ivaDe, periodoSiguiente } = require('../src/services/iva');

afterAll(cerrarDb);

const PROVEEDOR = '30-00000003-1';
const CLIENTE = '30-00000001-5';
const CONFIG = {
  cuit: '30-00000009-0',
  razonSocial: 'Finca Ejemplo',
  condicion: 'responsable_inscripto',
  periodoInicial: '2026-06',
  saldoTecnicoInicial: 0,
  saldoLibreInicial: 0
};
let numero = 0;
const factura = (cambios = {}) => ({
  operacion: 'compra',
  tipo: 'FA',
  puntoVenta: 4,
  numero: (numero += 1),
  fecha: '2026-06-10',
  cuit: PROVEEDOR,
  razonSocial: 'Agroinsumos Ejemplo',
  detalle: 'Fertilizante',
  alicuotas: [{ alicuota: 21, neto: 1000 }],
  ...cambios
});
const venta = (cambios = {}) =>
  factura({ operacion: 'venta', cuit: CLIENTE, razonSocial: 'Conservera Ejemplo', detalle: 'Durazno', ...cambios });

const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
const cargar = (u, body) => enviar(u, 'post', '/comprobantes', body);
const posicion = async (u, periodo = '2026-06') => (await enviar(u, 'get', `/iva/posicion?periodo=${periodo}`)).body;

async function inscripto(cambios = {}) {
  const u = await registrar();
  const res = await enviar(u, 'put', '/iva/config', { ...CONFIG, ...cambios });
  if (res.status !== 200) throw new Error(JSON.stringify(res.body));
  return u;
}

describe('cálculo', () => {
  test('redondea el IVA a centavos y avanza los meses', () => {
    expect(ivaDe(100000, 21)).toBe(21000);
    expect(ivaDe(33333, 10.5)).toBe(3500);
    expect(ivaDe(10, 10.5)).toBe(1);
    expect(periodoSiguiente('2026-12')).toBe('2027-01');
    expect(periodoSiguiente('2026-02', -5)).toBe('2025-09');
  });

  test('el saldo técnico no se paga con percepciones: los dos saldos quedan separados', () => {
    expect(
      calcularPosicion({
        debito: 100,
        credito: 300,
        percepciones: 50,
        retenciones: 20,
        tecnicoAnterior: 10,
        libreAnterior: 5
      })
    ).toMatchObject({ determinado: 0, aPagar: 0, saldoTecnico: 210, saldoLibre: 75 });
  });
});

describe('posición mensual', () => {
  test('el ejemplo del diseño da 41.350 a pagar', async () => {
    const u = await inscripto({ saldoTecnicoInicial: 145000 });
    const cargas = [
      factura({
        alicuotas: [
          { alicuota: 10.5, neto: 1200000 },
          { alicuota: 21, neto: 860000 }
        ],
        percepcionIva: 61800
      }),
      factura({ alicuotas: [{ alicuota: 21, neto: 1050000 }], otrosTributos: 310000 }),
      factura({ alicuotas: [{ alicuota: 27, neto: 640000 }] }),
      factura({ alicuotas: [{ alicuota: 10.5, neto: 900000 }] }),
      factura({ tipo: 'FC', alicuotas: [], noGravado: 85000 }),
      factura({ alicuotas: [{ alicuota: 21, neto: 420000 }] }),
      venta({ alicuotas: [{ alicuota: 10.5, neto: 8400000 }] }),
      venta({ alicuotas: [{ alicuota: 10.5, neto: 3150000 }] }),
      venta({ tipo: 'NCA', alicuotas: [{ alicuota: 10.5, neto: 400000 }] })
    ];
    for (const c of cargas) expect((await cargar(u, c)).status).toBe(201);
    const retencion = { fecha: '2026-06-20', cuit: CLIENTE, agente: 'Conservera', certificado: 'R-1', importe: 40000 };
    expect((await enviar(u, 'post', '/iva/retenciones', retencion)).status).toBe(201);
    expect((await enviar(u, 'post', '/iva/retenciones', retencion)).status).toBe(409);

    const p = await posicion(u);
    expect(p).toMatchObject({
      debito: 1170750,
      credito: 882600,
      saldoTecnicoAnterior: 145000,
      determinado: 143150,
      percepciones: 61800,
      retenciones: 40000,
      aPagar: 41350,
      saldoTecnico: 0,
      saldoLibre: 0,
      cerradoEn: null
    });
    expect(p.porAlicuota).toContainEqual({ alicuota: 10.5, operacion: 'venta', neto: 11150000, iva: 1170750 });
    expect(p.historia).toHaveLength(6);
    expect(p.historia[5]).toEqual({ periodo: '2026-06', debito: 1170750, credito: 882600 });
  });

  test('arrastra los saldos entre meses, también a través de un mes sin movimientos', async () => {
    const u = await inscripto();
    await cargar(u, factura({ percepcionIva: 30 })); // crédito 210 y percepción 30
    const junio = await posicion(u);
    expect(junio).toMatchObject({ aPagar: 0, saldoTecnico: 210, saldoLibre: 30 });
    await cargar(u, venta({ fecha: '2026-08-05', alicuotas: [{ alicuota: 21, neto: 2000 }] })); // débito 420
    const agosto = await posicion(u, '2026-08');
    expect(agosto).toMatchObject({ saldoTecnicoAnterior: 210, determinado: 210, saldoLibreAnterior: 30, aPagar: 180 });
    expect(agosto.abiertosAntes).toEqual(['2026-06']);
  });

  test('suma centavos sin errores de redondeo', async () => {
    const u = await inscripto();
    for (let i = 0; i < 3; i += 1) await cargar(u, factura({ alicuotas: [{ alicuota: 10.5, neto: 0.1 }] }));
    for (let i = 0; i < 3; i += 1) await cargar(u, venta({ alicuotas: [{ alicuota: 21, neto: 0.95 }] }));
    expect(await posicion(u)).toMatchObject({ credito: 0.03, debito: 0.6, aPagar: 0.57 });
  });

  test('sin datos fiscales, o siendo monotributista, no hay posición', async () => {
    const u = await registrar();
    expect((await enviar(u, 'get', '/iva/config')).body).toBeNull();
    expect((await enviar(u, 'get', '/iva/posicion?periodo=2026-06')).status).toBe(409);
    await enviar(u, 'put', '/iva/config', { ...CONFIG, condicion: 'monotributo' });
    const res = await enviar(u, 'get', '/iva/posicion?periodo=2026-06');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Responsable Inscripto/);
  });

  test('valida período y datos fiscales', async () => {
    const u = await inscripto();
    expect((await enviar(u, 'get', '/iva/posicion?periodo=2026-13')).status).toBe(400);
    expect((await enviar(u, 'get', '/iva/posicion?periodo=2026-05')).status).toBe(400);
    expect((await enviar(u, 'get', '/iva/posicion?periodo=9999-01')).status).toBe(400);
    expect((await enviar(u, 'put', '/iva/config', { ...CONFIG, cuit: '30-00000009-1' })).status).toBe(400);
    expect((await enviar(u, 'put', '/iva/config', { ...CONFIG, saldoLibreInicial: -5 })).status).toBe(400);
  });
});

describe('comprobantes', () => {
  test('una factura repartida en cuarteles aparece una vez en el libro y crea un gasto por cuartel', async () => {
    const u = await registrar();
    const fincaId = (await enviar(u, 'get', '/fincas')).body[0].id;
    const lote2 = (await enviar(u, 'post', '/lotes', { nombre: 'Malbec', area: 2, fincaId })).body.id;
    const res = await cargar(
      u,
      factura({
        reparto: [
          { loteId: u.loteId, monto: 1000.5 },
          { loteId: lote2, monto: 209.5 }
        ]
      })
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ total: 1210, movimientos: 2, alicuotas: [{ iva: 210, ivaComputable: 210 }] });
    const libro = (await enviar(u, 'get', '/comprobantes?periodo=2026-06&operacion=compra')).body;
    expect(libro).toHaveLength(1);
    const gastos = (await enviar(u, 'get', '/gastos')).body;
    expect(gastos.map(g => Number(g.monto)).sort((a, b) => a - b)).toEqual([209.5, 1000.5]);
    expect(gastos.every(g => g.comprobante_id === res.body.id)).toBe(true);

    // No cambia el total por debajo de los gastos; el detalle sí se corrige.
    const datos = factura({ numero: libro[0].numero });
    const mas = { ...datos, alicuotas: [{ alicuota: 21, neto: 2000 }] };
    expect((await enviar(u, 'put', `/comprobantes/${res.body.id}`, mas)).status).toBe(409);
    const ok = await enviar(u, 'put', `/comprobantes/${res.body.id}`, { ...datos, detalle: 'Urea' });
    expect(ok.body.detalle).toBe('Urea');

    // Al anular se van los gastos que creó.
    expect((await enviar(u, 'post', `/comprobantes/${res.body.id}/anular`)).body.anulado_en).toBeTruthy();
    expect((await enviar(u, 'get', '/gastos')).body).toHaveLength(0);
    expect((await enviar(u, 'post', `/comprobantes/${res.body.id}/anular`)).status).toBe(409);
  });

  test('el reparto tiene que sumar el total y usar cuarteles propios', async () => {
    const u = await registrar();
    const otro = await registrar();
    expect((await cargar(u, factura({ reparto: [{ loteId: u.loteId, monto: 1000 }] }))).status).toBe(400);
    expect((await cargar(u, factura({ reparto: [{ loteId: otro.loteId, monto: 1210 }] }))).status).toBe(404);
    expect((await enviar(u, 'get', '/comprobantes?periodo=2026-06')).body).toHaveLength(0);
  });

  test('se une a un gasto ya cargado sin duplicarlo, y al anular el gasto queda', async () => {
    const u = await inscripto();
    const g = (
      await enviar(u, 'post', '/gastos', {
        loteId: u.loteId,
        concepto: 'Gasoil',
        monto: 1210,
        estado: 'pagado',
        fecha: '2026-06-09'
      })
    ).body;
    expect((await posicion(u)).sinComprobante).toEqual([
      { origen: 'gasto', id: g.id, concepto: 'Gasoil', monto: 1210, fecha: '2026-06-09' }
    ]);
    const c = await cargar(u, factura({ gastoIds: [g.id] }));
    expect(c.status).toBe(201);
    expect((await posicion(u)).sinComprobante).toEqual([]);
    expect((await cargar(u, factura({ gastoIds: [g.id] }))).status).toBe(409);
    await enviar(u, 'post', `/comprobantes/${c.body.id}/anular`);
    const gastos = (await enviar(u, 'get', '/gastos')).body;
    expect(gastos).toHaveLength(1);
    expect(gastos[0].comprobante_id).toBeNull();
  });

  test('rechaza el repetido, pero permite volver a cargarlo si se anuló', async () => {
    const u = await registrar();
    const f = factura();
    const primero = await cargar(u, f);
    const repetido = await cargar(u, f);
    expect(repetido.status).toBe(409);
    expect(repetido.body.error).toMatch(/ya está cargado/);
    expect((await cargar(u, { ...f, cuit: CLIENTE })).status).toBe(201); // mismo número, otro proveedor
    await enviar(u, 'post', `/comprobantes/${primero.body.id}/anular`);
    expect((await cargar(u, f)).status).toBe(201);
  });

  test('dos cargas simultáneas del mismo comprobante: entra una sola', async () => {
    const u = await registrar();
    const f = factura();
    const estados = (await Promise.all([cargar(u, f), cargar(u, f), cargar(u, f)])).map(r => r.status);
    expect(estados.sort()).toEqual([201, 409, 409]);
  });

  test('una compra no computable se registra sin crédito fiscal', async () => {
    const u = await inscripto();
    await cargar(u, factura({ computable: false }));
    expect(await posicion(u)).toMatchObject({ credito: 0, saldoTecnico: 0 });
  });

  test('una factura puede registrarse en un mes posterior al de su fecha', async () => {
    const u = await inscripto();
    await cargar(u, factura({ periodo: '2026-07' }));
    expect((await posicion(u)).credito).toBe(0);
    expect((await posicion(u, '2026-07')).credito).toBe(210);
  });

  test.each([
    ['CUIT inválido', { cuit: '30-00000003-2' }],
    ['compra sin CUIT', { cuit: '' }],
    ['alícuota inexistente', { alicuotas: [{ alicuota: 15, neto: 100 }] }],
    [
      'alícuota repetida',
      {
        alicuotas: [
          { alicuota: 21, neto: 100 },
          { alicuota: 21, neto: 50 }
        ]
      }
    ],
    ['IVA que no coincide', { alicuotas: [{ alicuota: 21, neto: 1000, iva: 215 }] }],
    ['total que no cierra', { total: 1300 }],
    ['factura C con IVA', { tipo: 'FC' }],
    ['compra B con IVA', { tipo: 'FB' }],
    ['sin importes', { alicuotas: [] }],
    ['período anterior a la fecha', { periodo: '2026-05' }],
    ['número en cero', { numero: 0 }],
    ['fecha inválida', { fecha: '10/06/2026' }],
    ['importe negativo', { noGravado: -1 }],
    ['alícuotas que no son lista', { alicuotas: 'x' }],
    ['sin detalle', { detalle: ' ' }],
    ['ingresos en una compra', { ingresoIds: [1] }]
  ])('rechaza: %s', async (_nombre, cambios) => {
    const u = await registrar();
    expect((await cargar(u, factura(cambios))).status).toBe(400);
  });

  test('acepta una diferencia de redondeo de hasta un peso', async () => {
    const u = await registrar();
    const res = await cargar(u, factura({ alicuotas: [{ alicuota: 21, neto: 1000, iva: 210.6 }], total: 1210.6 }));
    expect(res.body.total).toBe(1210.6);
  });

  test('venta a consumidor final: factura B sin CUIT, con débito fiscal', async () => {
    const u = await inscripto();
    expect((await cargar(u, venta({ tipo: 'FB', cuit: null }))).status).toBe(201);
    expect((await cargar(u, venta({ cuit: null }))).status).toBe(400);
    expect((await posicion(u)).debito).toBe(210);
  });

  test('cada productor ve y toca solo lo suyo', async () => {
    const a = await inscripto();
    const b = await inscripto();
    const c = (await cargar(a, factura())).body;
    const g = (await enviar(a, 'post', '/gastos', { loteId: a.loteId, concepto: 'x', monto: 5, estado: 'pagado' }))
      .body;
    expect((await enviar(b, 'get', '/comprobantes?periodo=2026-06')).body).toEqual([]);
    expect((await enviar(b, 'put', `/comprobantes/${c.id}`, factura())).status).toBe(404);
    expect((await enviar(b, 'post', `/comprobantes/${c.id}/anular`)).status).toBe(404);
    expect((await cargar(b, factura({ gastoIds: [g.id] }))).status).toBe(409);
    expect((await posicion(b)).credito).toBe(0);
    expect((await request(app).get('/api/comprobantes?periodo=2026-06')).status).toBe(401);
  });
});

describe('cierre de período', () => {
  test('un mes cerrado no admite cambios y sus saldos pasan al siguiente', async () => {
    const u = await inscripto();
    const c = (await cargar(u, factura())).body;
    const r = (
      await enviar(u, 'post', '/iva/retenciones', {
        fecha: '2026-06-11',
        cuit: CLIENTE,
        agente: 'Conservera',
        certificado: '1',
        importe: 10
      })
    ).body;
    const cierre = await enviar(u, 'post', '/iva/periodos/2026-06/cerrar');
    expect(cierre.body).toMatchObject({ saldoTecnico: 210, saldoLibre: 10 });
    expect((await enviar(u, 'post', '/iva/periodos/2026-06/cerrar')).status).toBe(409);

    expect((await cargar(u, factura())).status).toBe(409);
    expect((await enviar(u, 'put', `/comprobantes/${c.id}`, factura())).status).toBe(409);
    expect((await enviar(u, 'post', `/comprobantes/${c.id}/anular`)).status).toBe(409);
    expect((await enviar(u, 'delete', `/iva/retenciones/${r.id}`)).status).toBe(409);
    expect((await enviar(u, 'put', '/iva/config', { ...CONFIG, saldoTecnicoInicial: 9 })).status).toBe(409);
    expect((await enviar(u, 'put', '/iva/config', { ...CONFIG, razonSocial: 'Otro nombre' })).status).toBe(200);

    expect((await posicion(u)).cerradoEn).toBeTruthy();
    expect(await posicion(u, '2026-07')).toMatchObject({ saldoTecnicoAnterior: 210, saldoLibreAnterior: 10 });

    expect((await enviar(u, 'post', '/iva/periodos/2026-06/reabrir')).status).toBe(200);
    expect((await enviar(u, 'delete', `/iva/retenciones/${r.id}`)).status).toBe(200);
  });

  test('se cierra en orden, no se cierra el futuro y solo se reabre el último', async () => {
    const u = await inscripto();
    await cargar(u, factura());
    const salteado = await enviar(u, 'post', '/iva/periodos/2026-07/cerrar');
    expect(salteado.status).toBe(409);
    expect(salteado.body.error).toMatch(/2026-06/);
    expect((await enviar(u, 'post', '/iva/periodos/2060-01/cerrar')).status).toBe(400);
    await enviar(u, 'post', '/iva/periodos/2026-06/cerrar');
    await enviar(u, 'post', '/iva/periodos/2026-07/cerrar');
    expect((await enviar(u, 'post', '/iva/periodos/2026-06/reabrir')).status).toBe(409);
  });
});

describe('lectura con IA', () => {
  const leida = {
    tipo: 'FA',
    punto_venta: 4,
    numero: 18390,
    fecha: '2026-06-28',
    cuit_emisor: PROVEEDOR,
    razon_social_emisor: ' Agroinsumos Ejemplo ',
    detalle: 'Fungicida',
    alicuotas: [{ alicuota: 21, neto: 250000, iva: 52500 }],
    no_gravado: 0,
    percepcion_iva: 7500,
    otros_tributos: 0,
    total: 310000
  };
  const responder = json =>
    mockCreate.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(json) }] });
  const leer = (u, mediaType = 'image/jpeg') =>
    enviar(u, 'post', '/comprobantes/leer', { archivoBase64: 'aGVsbG8=', mediaType });
  beforeEach(() => mockCreate.mockReset());

  test('devuelve los datos sin guardar nada', async () => {
    const u = await registrar();
    responder(leida);
    const res = await leer(u);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ puntoVenta: 4, numero: 18390, cuit: '30000000031', avisos: [], total: 310000 });
    expect(res.body.razonSocial).toBe('Agroinsumos Ejemplo');
    expect((await enviar(u, 'get', '/comprobantes?periodo=2026-06')).body).toEqual([]);
    await leer(u, 'application/pdf');
    expect(mockCreate.mock.calls[1][0].messages[0].content[0].type).toBe('document');
  });

  test('avisa lo que no cierra y rechaza lo que no es una factura', async () => {
    const u = await registrar();
    responder({ ...leida, cuit_emisor: '123', total: 999 });
    expect((await leer(u)).body.avisos).toHaveLength(2);
    responder({ ...leida, tipo: '', total: 0 });
    expect((await leer(u)).status).toBe(422);
    expect((await leer(u, 'text/plain')).status).toBe(400);
  });
});

test('la descarga de mis datos incluye el IVA', async () => {
  const u = await inscripto();
  await cargar(u, factura());
  const { iva } = (await enviar(u, 'get', '/cuenta/exportar')).body;
  expect(iva.datosFiscales.razon_social).toBe('Finca Ejemplo');
  expect(iva.comprobantes[0].alicuotas).toHaveLength(1);
});
