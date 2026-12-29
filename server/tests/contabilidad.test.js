const { app, request, registrar, cerrarDb } = require('./helpers');
const db = require('../src/db');
const { cuentaPorPalabras, prorratear, sinTildes } = require('../src/services/contabilidad');
const { hoy } = require('../src/services/fechas');

afterAll(cerrarDb);

const MES = '2026-06';
const FISCAL = {
  cuit: '30-00000009-0',
  razonSocial: 'Finca Ejemplo',
  condicion: 'responsable_inscripto',
  periodoInicial: MES,
  saldoTecnicoInicial: 0,
  saldoLibreInicial: 0
};
let numero = 0;
const compra = (cambios = {}) => ({
  operacion: 'compra',
  tipo: 'FA',
  puntoVenta: 4,
  numero: (numero += 1),
  fecha: '2026-06-03',
  cuit: '30-00000003-1',
  razonSocial: 'Agroinsumos Ejemplo',
  detalle: 'Fertilizante',
  alicuotas: [{ alicuota: 21, neto: 1000 }],
  ...cambios
});
const venta = (cambios = {}) =>
  compra({
    operacion: 'venta',
    cuit: '30-00000001-5',
    razonSocial: 'Conservera Ejemplo',
    detalle: 'Durazno para industria',
    ...cambios
  });

const enviar = (u, metodo, ruta, body) => request(app)[metodo](`/api${ruta}`).set(u.auth).send(body);
async function hacer(u, metodo, ruta, body) {
  const res = await enviar(u, metodo, ruta, body);
  if (res.status >= 300) throw new Error(`${metodo} ${ruta}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function empezar({ fiscal = {}, desde = MES, ...config } = {}) {
  const u = await registrar();
  if (fiscal) await hacer(u, 'put', '/iva/config', { ...FISCAL, ...fiscal });
  await hacer(u, 'put', '/contabilidad/config', { periodoInicial: desde, ...config });
  u.cuentas = await hacer(u, 'get', '/contabilidad/cuentas');
  u.cuenta = codigo => u.cuentas.find(c => c.codigo === codigo).id;
  return u;
}

const gasto = (u, cambios = {}) =>
  hacer(u, 'post', '/gastos', {
    loteId: u.loteId,
    concepto: 'Jornales de raleo',
    monto: 1000,
    estado: 'pagado',
    fecha: '2026-06-18',
    ...cambios
  });
const ingreso = (u, cambios = {}) =>
  hacer(u, 'post', '/ingresos', {
    loteId: u.loteId,
    monto: 1000,
    tipo: 'transferencia',
    estado: 'normal',
    fecha: '2026-06-15',
    ...cambios
  });
const diario = (u, periodo = MES) => hacer(u, 'get', `/contabilidad/diario?periodo=${periodo}`);
const manual = (u, lineas, cambios = {}) => ({
  fecha: '2026-06-01',
  detalle: 'Ajuste',
  lineas: lineas.map(([codigo, debe, haber]) => ({ cuentaId: u.cuenta(codigo), debe, haber })),
  ...cambios
});
const AJUSTE = [
  ['1.02', 100, 0],
  ['3.01', 0, 100]
];
const cerrar = (u, periodo = MES) => enviar(u, 'post', `/contabilidad/periodos/${periodo}/cerrar`);
const reabrir = (u, periodo = MES) => enviar(u, 'post', `/contabilidad/periodos/${periodo}/reabrir`);

// Cada asiento como { código: importe }, positivo al debe y negativo al haber.
function resumen(u, d) {
  return d.asientos.map(a => {
    const cuentas = {};
    for (const l of a.lineas) {
      const { codigo } = u.cuentas.find(c => c.id === l.cuentaId);
      cuentas[codigo] = Math.round(((cuentas[codigo] || 0) + l.debe - l.haber) * 100) / 100;
    }
    return cuentas;
  });
}
const asientosDe = async (u, periodo) => resumen(u, await diario(u, periodo));

function exigirBalance(d) {
  for (const a of d.asientos) {
    const suma = campo => a.lineas.reduce((s, l) => s + Math.round(l[campo] * 100), 0);
    expect(suma('debe')).toBe(suma('haber'));
    expect(suma('debe')).toBeGreaterThan(0);
  }
  expect(d.totales.debe).toBe(d.totales.haber);
}

describe('reglas', () => {
  test('gana la palabra más larga y no importan tildes ni mayúsculas', () => {
    const reglas = [
      { palabra: 'pozo', cuenta_id: 1 },
      { palabra: 'repuesto', cuenta_id: 2 },
      { palabra: 'energia', cuenta_id: 3 }
    ];
    expect(cuentaPorPalabras('Repuestos para el POZO', reglas)).toBe(2);
    expect(cuentaPorPalabras('ENERGÍA', reglas)).toBe(3);
    expect(cuentaPorPalabras('Reposo', reglas)).toBeNull();
    expect(sinTildes('  Reparación   Bomba ')).toBe('reparacion bomba');
  });

  test('prorratear no pierde centavos', () => {
    expect(prorratear(100, [1, 1, 1])).toEqual([33, 33, 34]);
    expect(prorratear(1, [5, 5]).reduce((a, b) => a + b)).toBe(1);
  });
});

describe('el ejemplo del diseño', () => {
  test('libro diario, mayor, sumas y saldos y cierre', async () => {
    const u = await empezar({ fiscal: { saldoTecnicoInicial: 100000 } });
    await hacer(
      u,
      'post',
      '/contabilidad/asientos',
      manual(
        u,
        [
          ['1.01', 400000, 0],
          ['1.02', 4000000, 0],
          ['1.07', 100000, 0],
          ['3.01', 0, 4500000]
        ],
        { detalle: 'Saldos iniciales' }
      )
    );
    await hacer(
      u,
      'post',
      '/comprobantes',
      compra({ alicuotas: [{ alicuota: 21, neto: 1000000 }], reparto: [{ loteId: u.loteId, monto: 1210000 }] })
    );
    await hacer(
      u,
      'post',
      '/comprobantes',
      compra({
        fecha: '2026-06-05',
        detalle: 'Gasoil',
        razonSocial: 'Combustibles Ejemplo',
        alicuotas: [{ alicuota: 21, neto: 800000 }],
        otrosTributos: 120000,
        reparto: [{ loteId: u.loteId, monto: 1088000 }],
        fechaPago: '2026-06-22'
      })
    );
    const cobro = await ingreso(u, { monto: 5525000, tipo: 'echeq', fechaCobro: '2026-06-28' });
    await hacer(
      u,
      'post',
      '/comprobantes',
      venta({ fecha: '2026-06-10', alicuotas: [{ alicuota: 10.5, neto: 5000000 }], ingresoIds: [cobro.id] })
    );
    const [cheque] = await hacer(u, 'get', '/cartera');
    await hacer(u, 'patch', `/cartera/${cheque.id}/cobrar`);
    await db.query("UPDATE cheques_cartera SET cobrado_en = '2026-06-28' WHERE id = $1", [cheque.id]);
    await gasto(u, { monto: 900000 });
    const ferreteria = await gasto(u, {
      concepto: 'Compra en ferretería',
      monto: 45000,
      fecha: '2026-06-20',
      medioPago: 'efectivo'
    });

    // Falta cerrar el IVA y clasificar la ferretería.
    expect((await diario(u)).revisar).toMatchObject({ ivaSinCerrar: true, faltanSaldosIniciales: false });
    expect((await cerrar(u)).body.error).toMatch(/IVA/);
    await hacer(u, 'post', `/iva/periodos/${MES}/cerrar`);
    let d = await diario(u);
    expect(d.revisar.sinClasificar).toEqual([7]);
    expect((await cerrar(u)).body.error).toMatch(/sin clasificar/);

    expect(resumen(u, d)).toEqual([
      { 1.01: 400000, 1.02: 4000000, 1.07: 100000, 3.01: -4500000 },
      { 5.01: 1000000, 1.05: 210000, 1.02: -1210000 },
      { 5.02: 800000, 1.05: 168000, 5.07: 120000, 2.01: -1088000 },
      { 1.04: 5525000, 4.01: -5000000, 2.02: -525000 },
      { 1.03: 5525000, 1.04: -5525000 },
      { 5.03: 900000, 1.02: -900000 },
      { 5.99: 45000, 1.01: -45000 },
      { 2.01: 1088000, 1.02: -1088000 },
      { 1.02: 5525000, 1.03: -5525000 },
      { 2.02: 525000, 1.05: -378000, 1.07: -100000, 2.03: -47000 }
    ]);

    await hacer(u, 'post', '/contabilidad/clasificar', {
      origen: 'gasto',
      id: ferreteria.id,
      cuentaId: u.cuenta('5.05'),
      palabra: 'Ferretería'
    });
    const sumas = await hacer(u, 'get', `/contabilidad/sumas-y-saldos?periodo=${MES}`);
    expect(sumas.totales).toEqual({ debe: 25931000, haber: 25931000, deudor: 9547000, acreedor: 9547000 });
    for (const c of sumas.cuentas) {
      const mayor = await hacer(u, 'get', `/contabilidad/mayor?cuenta=${c.id}&desde=${MES}&hasta=${MES}`);
      expect(Math.abs(mayor.saldo)).toBe(c.deudor + c.acreedor);
      expect(mayor.movimientos.reduce((s, m) => s + m.debe, 0)).toBe(c.debe);
    }
    expect(sumas.cuentas.find(c => c.codigo === '1.02').deudor).toBe(6327000);

    d = await diario(u);
    exigirBalance(d);
    expect((await cerrar(u)).body).toEqual({ periodo: MES, asientos: 10 });
    const cerrado = await diario(u);
    expect(cerrado).toMatchObject({ cerrado: true, siguiente: '2026-07' });
    expect(resumen(u, cerrado)).toEqual(resumen(u, d));
    expect(cerrado.asientos.map(a => a.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(cerrado.totales).toEqual(d.totales);
    expect(await hacer(u, 'get', `/contabilidad/sumas-y-saldos?periodo=${MES}`)).toEqual(sumas);

    // La regla quedó guardada para el mes siguiente y la numeración sigue.
    await gasto(u, { concepto: 'FERRETERIA el tornillo', fecha: '2026-07-02' });
    const julio = await diario(u, '2026-07');
    expect(resumen(u, julio)).toEqual([{ 5.05: 1000, 1.02: -1000 }]);
    expect(julio.asientos[0].numero).toBe(11);
  });
});

describe('un asiento por movimiento', () => {
  test('compra con percepción, IVA no computable y varios cuarteles', async () => {
    const u = await empezar();
    const [{ finca_id: fincaId }] = await hacer(u, 'get', '/lotes');
    const otro = await hacer(u, 'post', '/lotes', { fincaId, nombre: 'Otro', cultivo: 'Durazno', area: 2 });
    await hacer(
      u,
      'post',
      '/comprobantes',
      compra({
        alicuotas: [
          { alicuota: 21, neto: 333.33 },
          { alicuota: 10.5, neto: 100.01 }
        ],
        percepcionIva: 10,
        otrosTributos: 5.55,
        reparto: [
          { loteId: u.loteId, monto: 200 },
          { loteId: otro.id, monto: 329.39 }
        ]
      })
    );
    const d = await diario(u);
    exigirBalance(d);
    expect(resumen(u, d)).toEqual([{ 5.01: 433.34, 1.05: 80.5, 1.06: 10, 5.07: 5.55, 1.02: -529.39 }]);
    const costo = d.asientos[0].lineas.filter(l => l.cuentaId === u.cuenta('5.01'));
    expect(costo.map(l => l.loteId).sort()).toEqual([u.loteId, otro.id].sort());
  });

  test('monotributista: el IVA de la compra va al costo', async () => {
    const u = await empezar({ fiscal: { condicion: 'monotributo' } });
    await hacer(u, 'post', '/comprobantes', compra());
    expect(await asientosDe(u)).toEqual([{ 5.01: 1210, 2.01: -1210 }]);
  });

  test('las notas de crédito invierten el asiento', async () => {
    const u = await empezar();
    await hacer(u, 'post', '/comprobantes', compra({ tipo: 'NCA' }));
    await hacer(u, 'post', '/comprobantes', venta({ tipo: 'NCA', fecha: '2026-06-04' }));
    expect(await asientosDe(u)).toEqual([
      { 2.01: 1210, 5.01: -1000, 1.05: -210 },
      { 4.01: 1000, 2.02: 210, 1.04: -1210 }
    ]);
  });

  test('una factura registrada en un mes posterior se anota el primer día de ese mes', async () => {
    const u = await empezar();
    await hacer(u, 'post', '/comprobantes', compra({ fecha: '2026-06-20', periodo: '2026-07' }));
    expect((await diario(u)).asientos).toEqual([]);
    expect((await diario(u, '2026-07')).asientos[0].fecha).toBe('2026-07-01');
  });

  test('retención de IVA', async () => {
    const u = await empezar();
    await hacer(u, 'post', '/iva/retenciones', {
      fecha: '2026-06-20',
      cuit: '30-00000001-5',
      agente: 'Conservera',
      certificado: 'R-1',
      importe: 400
    });
    expect(await asientosDe(u)).toEqual([{ 1.06: 400, 1.04: -400 }]);
  });

  test('cobros: efectivo, transferencia, cheque descontado y rechazado', async () => {
    const u = await empezar();
    await ingreso(u, { tipo: 'contado', fecha: '2026-06-01' });
    await ingreso(u, { fecha: '2026-06-02' });
    await ingreso(u, {
      tipo: 'echeq',
      conDescuento: true,
      montoNeto: 900,
      fecha: '2026-06-03',
      fechaCobro: '2026-08-01'
    });
    await ingreso(u, { tipo: 'fisico', estado: 'rechazado', fecha: '2026-06-04', fechaCobro: '2026-08-01' });
    const d = await diario(u);
    expect(resumen(u, d)).toEqual([
      { 1.01: 1000, 4.01: -1000 },
      { 1.02: 1000, 4.01: -1000 },
      { 1.02: 900, 5.08: 100, 4.01: -1000 }
    ]);
    expect(d.revisar.rechazados).toEqual([{ id: expect.any(Number), monto: 1000, fecha: '2026-06-04' }]);
  });

  test('gasto a plazo: deuda al cargarlo y pago cuando se paga; inversiones por banco', async () => {
    const mes = hoy().slice(0, 7);
    const u = await empezar({ desde: mes, medioHabitual: 'efectivo' });
    const g = await gasto(u, { estado: 'programado', fecha: '2099-01-10' });
    expect(await asientosDe(u, mes)).toEqual([{ 5.03: 1000, 2.01: -1000 }]);
    const pagado = await hacer(u, 'patch', `/gastos/${g.id}`, { estado: 'pagado' });
    expect(pagado.pagado_en).toBeTruthy();
    expect(await asientosDe(u, mes)).toEqual([
      { 5.03: 1000, 2.01: -1000 },
      { 2.01: 1000, 1.01: -1000 }
    ]);
    expect((await hacer(u, 'patch', `/gastos/${g.id}`, { estado: 'programado' })).pagado_en).toBeNull();
    await hacer(u, 'delete', `/gastos/${g.id}`);

    const inversion = await hacer(u, 'post', '/inversiones', { ticker: 'GGAL', monto: 1000 });
    await hacer(u, 'patch', `/inversiones/${inversion.id}/vender`, { montoVenta: 800 });
    expect(await asientosDe(u, mes)).toEqual([
      { 1.09: 1000, 1.02: -1000 },
      { 1.02: 800, 4.03: 200, 1.09: -1000 }
    ]);
  });
});

describe('mes cerrado', () => {
  test('ninguna ruta puede cambiarlo, y reabrirlo lo destraba', async () => {
    const mes = hoy().slice(0, 7);
    const dia = `${mes}-01`;
    const u = await empezar({ desde: mes, fiscal: null });
    const g = await gasto(u, { fecha: dia });
    const aPlazo = await gasto(u, { estado: 'programado', fecha: '2099-01-10' });
    const i = await ingreso(u, { fecha: dia, tipo: 'echeq', fechaCobro: dia });
    const inversion = await hacer(u, 'post', '/inversiones', { ticker: 'GGAL', monto: 10 });
    const c = await hacer(u, 'post', '/comprobantes', compra({ fecha: dia }));
    const a = await hacer(u, 'post', '/contabilidad/asientos', manual(u, AJUSTE, { fecha: dia }));
    const [cheque] = await hacer(u, 'get', '/cartera');
    const antes = await diario(u, mes);
    expect((await cerrar(u, mes)).status).toBe(200);

    const base = { loteId: u.loteId, monto: 5 };
    const intentos = [
      ['post', '/gastos', { ...base, concepto: 'Gasoil', estado: 'pagado', fecha: dia }],
      ['patch', `/gastos/${g.id}`, { monto: 5 }],
      ['patch', `/gastos/${g.id}`, { medioPago: 'efectivo' }],
      ['patch', `/gastos/${aPlazo.id}`, { estado: 'pagado' }],
      ['delete', `/gastos/${g.id}`],
      ['post', '/ingresos', { ...base, tipo: 'contado', estado: 'normal', fecha: dia }],
      ['patch', `/ingresos/${i.id}`, { monto: 5 }],
      ['delete', `/ingresos/${i.id}`],
      ['patch', `/cartera/${cheque.id}/cobrar`],
      ['post', '/inversiones', { ticker: 'YPFD', monto: 5 }],
      ['patch', `/inversiones/${inversion.id}/vender`, { montoVenta: 5 }],
      ['post', '/comprobantes', compra({ fecha: dia })],
      ['put', `/comprobantes/${c.id}`, compra({ fecha: dia })],
      ['post', `/comprobantes/${c.id}/anular`],
      ['post', '/contabilidad/asientos', manual(u, AJUSTE, { fecha: dia })],
      ['put', `/contabilidad/asientos/${a.id}`, manual(u, AJUSTE, { fecha: dia })],
      ['delete', `/contabilidad/asientos/${a.id}`],
      ['post', '/contabilidad/clasificar', { origen: 'gasto', id: g.id, cuentaId: u.cuenta('5.01') }],
      ['post', '/contabilidad/clasificar', { origen: 'comprobante', id: c.id, cuentaId: u.cuenta('5.02') }]
    ];
    for (const [metodo, ruta, body] of intentos) {
      const res = await enviar(u, metodo, ruta, body);
      expect([metodo, ruta, res.status]).toEqual([metodo, ruta, 409]);
      expect(res.body.error).toMatch(/cerrado/);
    }
    // Lo que no toca el asiento sí se puede: el vencimiento de un gasto que sigue impago.
    await hacer(u, 'patch', `/gastos/${aPlazo.id}`, { fecha: '2099-02-10' });
    expect((await diario(u, mes)).asientos.map(x => x.lineas)).toEqual(antes.asientos.map(x => x.lineas));

    expect((await reabrir(u, mes)).status).toBe(200);
    await hacer(u, 'patch', `/gastos/${g.id}`, { monto: 5 });
    await hacer(u, 'delete', `/contabilidad/asientos/${a.id}`);
    expect((await diario(u, mes)).asientos).toHaveLength(antes.asientos.length - 1);
  });

  test('un gasto de un mes cerrado se puede pagar en el mes abierto', async () => {
    const mes = hoy().slice(0, 7);
    const u = await empezar({ fiscal: null });
    const g = await gasto(u, { estado: 'programado', fecha: '2026-06-30' });
    await db.query("UPDATE gastos SET creado_en = '2026-06-10T15:00:00Z' WHERE id = $1", [g.id]);
    expect((await cerrar(u)).status).toBe(200);
    await hacer(u, 'patch', `/gastos/${g.id}`, { estado: 'pagado' });
    expect(await asientosDe(u, mes)).toEqual([{ 2.01: 1000, 1.02: -1000 }]);
    // Pero no con fecha de pago dentro del mes cerrado.
    await hacer(u, 'patch', `/gastos/${g.id}`, { estado: 'programado' });
    const res = await enviar(u, 'patch', `/gastos/${g.id}`, { estado: 'pagado', pagadoEn: '2026-06-20' });
    expect(res.status).toBe(409);
  });

  test('se cierran en orden, sin meses futuros, y se reabre solo el último', async () => {
    const u = await empezar({ fiscal: null });
    expect((await cerrar(u, '2026-07')).status).toBe(409);
    expect((await cerrar(u, '2099-01')).status).toBe(400);
    expect((await cerrar(u)).status).toBe(200);
    expect((await cerrar(u)).status).toBe(409);
    expect((await cerrar(u, '2026-07')).status).toBe(200);
    expect((await reabrir(u)).status).toBe(409);
    expect((await enviar(u, 'put', '/contabilidad/config', { periodoInicial: '2026-05' })).status).toBe(409);
    expect((await reabrir(u, '2026-07')).status).toBe(200);
    expect((await reabrir(u)).status).toBe(200);
  });

  test('con el mes contable cerrado no se reabre el IVA', async () => {
    const u = await empezar();
    await hacer(u, 'post', `/iva/periodos/${MES}/cerrar`);
    expect((await cerrar(u)).status).toBe(200);
    expect((await enviar(u, 'post', `/iva/periodos/${MES}/reabrir`)).status).toBe(409);
    await reabrir(u);
    expect((await enviar(u, 'post', `/iva/periodos/${MES}/reabrir`)).status).toBe(200);
  });

  test('cerrar y cargar un gasto a la vez no deja un gasto fuera del libro', async () => {
    const u = await empezar({ fiscal: null });
    const body = { loteId: u.loteId, concepto: 'Gasoil', monto: 10, estado: 'pagado', fecha: '2026-06-05' };
    const [cierre, ...cargas] = await Promise.all([
      cerrar(u),
      ...Array.from({ length: 5 }, () => enviar(u, 'post', '/gastos', body))
    ]);
    expect(cierre.status).toBe(200);
    const guardados = cargas.filter(r => r.status === 201).length;
    expect((await diario(u)).asientos).toHaveLength(guardados);
  });
});

describe('plan, asientos manuales y permisos', () => {
  test('sin empezar, pide elegir el primer mes', async () => {
    const u = await registrar();
    expect(await hacer(u, 'get', '/contabilidad/config')).toBeNull();
    expect((await enviar(u, 'get', `/contabilidad/diario?periodo=${MES}`)).status).toBe(409);
    expect((await enviar(u, 'put', '/contabilidad/config', { periodoInicial: '2099-01' })).status).toBe(400);
    expect((await enviar(u, 'put', '/contabilidad/config', { periodoInicial: 'x' })).status).toBe(400);
  });

  test('cuentas: agregar, renombrar y desactivar', async () => {
    const u = await empezar();
    const nueva = await hacer(u, 'post', '/contabilidad/cuentas', { nombre: 'Seguros', grupo: 5 });
    expect(nueva).toMatchObject({ codigo: '5.09', grupo: 'egreso', activa: true, fija: false });
    expect((await enviar(u, 'post', '/contabilidad/cuentas', { nombre: 'X', grupo: 5, codigo: '5.09' })).status).toBe(
      409
    );
    expect((await enviar(u, 'post', '/contabilidad/cuentas', { nombre: 'X', grupo: 5, codigo: '4.09' })).status).toBe(
      400
    );
    await hacer(u, 'patch', `/contabilidad/cuentas/${u.cuenta('1.02')}`, { nombre: 'Banco Nación' });
    expect((await enviar(u, 'patch', `/contabilidad/cuentas/${u.cuenta('1.02')}`, { activa: false })).status).toBe(409);
    await hacer(u, 'patch', `/contabilidad/cuentas/${nueva.id}`, { activa: false });
    const regla = { palabra: 'granizo', cuentaId: nueva.id };
    expect((await enviar(u, 'post', '/contabilidad/reglas', regla)).status).toBe(409);
  });

  test('una regla se cambia y se borra', async () => {
    const u = await empezar();
    await gasto(u, { concepto: 'Seguro de granizo' });
    expect(await asientosDe(u)).toEqual([{ 5.99: 1000, 1.02: -1000 }]);
    const r = await hacer(u, 'post', '/contabilidad/reglas', { palabra: 'Granizo', cuentaId: u.cuenta('5.07') });
    expect(r.palabra).toBe('granizo');
    expect(await asientosDe(u)).toEqual([{ 5.07: 1000, 1.02: -1000 }]);
    await hacer(u, 'delete', `/contabilidad/reglas/${r.id}`);
    expect((await diario(u)).revisar.sinClasificar).toEqual([1]);
    expect((await enviar(u, 'delete', `/contabilidad/reglas/${r.id}`)).status).toBe(404);
  });

  test('un asiento manual tiene que balancear', async () => {
    const u = await empezar();
    const malos = [
      manual(u, [
        ['1.02', 100, 0],
        ['3.01', 0, 99.99]
      ]),
      manual(u, [
        ['1.02', 100, 100],
        ['3.01', 0, 0]
      ]),
      manual(u, [['1.02', 100, 0]]),
      manual(u, AJUSTE, { detalle: ' ' }),
      manual(u, AJUSTE, { fecha: '2026-05-31' }),
      { ...manual(u, AJUSTE), lineas: 'x' }
    ];
    for (const m of malos) expect((await enviar(u, 'post', '/contabilidad/asientos', m)).status).toBe(400);
    const a = await hacer(u, 'post', '/contabilidad/asientos', manual(u, AJUSTE));
    await hacer(u, 'put', `/contabilidad/asientos/${a.id}`, manual(u, AJUSTE, { fecha: '2026-07-01' }));
    expect((await diario(u)).asientos).toEqual([]);
    expect((await diario(u, '2026-07')).asientos).toHaveLength(1);
  });

  test('un productor no ve ni toca lo de otro', async () => {
    const [a, b] = [await empezar(), await empezar()];
    const asiento = await hacer(a, 'post', '/contabilidad/asientos', manual(a, AJUSTE));
    const g = await gasto(a);
    expect((await diario(b)).asientos).toEqual([]);
    const intentos = [
      ['post', '/contabilidad/asientos', manual(a, AJUSTE)],
      ['put', `/contabilidad/asientos/${asiento.id}`, manual(b, AJUSTE)],
      ['delete', `/contabilidad/asientos/${asiento.id}`],
      ['patch', `/contabilidad/cuentas/${a.cuenta('1.02')}`, { nombre: 'X' }],
      ['post', '/contabilidad/reglas', { palabra: 'algo', cuentaId: a.cuenta('5.01') }],
      ['post', '/contabilidad/clasificar', { origen: 'gasto', id: g.id, cuentaId: b.cuenta('5.01') }],
      ['get', `/contabilidad/mayor?cuenta=${a.cuenta('1.02')}&desde=${MES}&hasta=${MES}`]
    ];
    for (const [metodo, ruta, body] of intentos) {
      expect([ruta, (await enviar(b, metodo, ruta, body)).status]).toEqual([ruta, 404]);
    }
    const conLoteAjeno = manual(b, AJUSTE);
    conLoteAjeno.lineas[0].loteId = a.loteId;
    expect((await enviar(b, 'post', '/contabilidad/asientos', conLoteAjeno)).status).toBe(404);
  });

  test('se exporta con los datos de la cuenta y se borra con ella, aun con meses cerrados', async () => {
    const u = await empezar({ fiscal: null });
    await gasto(u);
    await hacer(u, 'post', '/contabilidad/asientos', manual(u, AJUSTE));
    await cerrar(u);
    const { contabilidad } = await hacer(u, 'get', '/cuenta/exportar');
    expect(contabilidad.asientos).toHaveLength(2);
    expect(contabilidad.asientos[0].lineas).toHaveLength(2);
    await db.query('DELETE FROM productores WHERE id = $1', [u.productor.id]);
    const { rows } = await db.query('SELECT 1 FROM cuentas WHERE productor_id = $1', [u.productor.id]);
    expect(rows).toEqual([]);
  });
});
