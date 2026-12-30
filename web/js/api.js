/* ============================================
   AGROTECH MVP - CLIENTE DE LA API
   Metodología de Sistemas II - UTN 2025/2026
   ============================================ */

/* exported AgroAPI */
const AgroAPI = (function () {
  'use strict';

  // localhost/127.0.0.1 usa el server local en :3001; cualquier otro origen (el sitio
  // desplegado) usa el backend real. Se puede forzar otra URL con:
  // localStorage.setItem('agrotech_api_base', 'https://otra-url/api')
  const PROD_BASE = 'https://agrotech-api-719u.onrender.com/api';
  const DEV_BASE = 'http://localhost:3001/api';

  function getBase() {
    const override = localStorage.getItem('agrotech_api_base');
    if (override) return override;
    const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
    return isLocal ? DEV_BASE : PROD_BASE;
  }

  function getToken() {
    return localStorage.getItem('agrotech_token');
  }

  function setSesion(token, productor) {
    localStorage.setItem('agrotech_token', token);
    localStorage.setItem('agrotech_productor', JSON.stringify(productor));
  }

  function getProductor() {
    try {
      return JSON.parse(localStorage.getItem('agrotech_productor'));
    } catch {
      return null;
    }
  }

  function logout() {
    localStorage.removeItem('agrotech_token');
    localStorage.removeItem('agrotech_productor');
  }

  function actualizarProductorLocal(productor) {
    localStorage.setItem('agrotech_productor', JSON.stringify(productor));
  }

  async function request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    let response;
    try {
      response = await fetch(getBase() + path, { ...options, headers });
    } catch {
      const error = new Error('Sin conexión con el servidor. Revisá tu internet y probá de nuevo.');
      error.sinConexion = true;
      throw error;
    }

    if (response.status === 401) {
      logout();
      if (!location.pathname.endsWith('login.html')) location.href = 'login.html';
      throw new Error('Sesión expirada');
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Error de red');
    return data;
  }

  const get = path => request(path);
  const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) });
  const put = (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body) });
  const patch = (path, body) => request(path, { method: 'PATCH', body: JSON.stringify(body || {}) });
  const del = path => request(path, { method: 'DELETE' });

  return {
    getToken,
    getProductor,
    setSesion,
    logout,
    actualizarProductorLocal,

    register: datos => post('/auth/register', datos),
    login: datos => post('/auth/login', datos),
    forgotPassword: email => post('/auth/forgot-password', { email }),
    resetPassword: (token, password) => post('/auth/reset-password', { token, password }),
    actualizarPerfil: datos => put('/auth/perfil', datos),
    getPerfil: () => get('/auth/perfil'),
    verificarEmail: token => post('/auth/verificar-email', { token }),
    reenviarVerificacion: () => post('/auth/reenviar-verificacion', {}),
    cambiarPassword: (passwordActual, passwordNueva) => put('/auth/password', { passwordActual, passwordNueva }),
    exportarMisDatos: () => get('/cuenta/exportar'),
    eliminarCuenta: password => request('/cuenta', { method: 'DELETE', body: JSON.stringify({ password }) }),

    getFincas: () => get('/fincas'),
    crearFinca: datos => post('/fincas', datos),

    getLotes: fincaId => get('/lotes' + (fincaId ? `?fincaId=${fincaId}` : '')),
    crearLote: datos => post('/lotes', datos),
    archivarLote: id => patch(`/lotes/${id}/archivar`),
    restaurarLote: id => patch(`/lotes/${id}/restaurar`),

    getGastos: fincaId => get('/gastos' + (fincaId ? `?fincaId=${fincaId}` : '')),
    crearGasto: datos => post('/gastos', datos),
    editarGasto: (id, datos) => patch(`/gastos/${id}`, datos),
    eliminarGasto: id => del(`/gastos/${id}`),
    extraerFactura: datos => post('/gastos/extraer-factura', datos),

    getIngresos: fincaId => get('/ingresos' + (fincaId ? `?fincaId=${fincaId}` : '')),
    crearIngreso: datos => post('/ingresos', datos),
    editarIngreso: (id, datos) => patch(`/ingresos/${id}`, datos),
    eliminarIngreso: id => del(`/ingresos/${id}`),

    getCartera: () => get('/cartera'),
    sincronizarCartera: () => post('/cartera/sincronizar'),
    cobrarCheque: id => patch(`/cartera/${id}/cobrar`),

    getInversiones: () => get('/inversiones'),
    crearInversion: datos => post('/inversiones', datos),
    venderInversion: (id, montoVenta) => patch(`/inversiones/${id}/vender`, { montoVenta }),

    getResumen: fincaId => get('/resumen' + (fincaId ? `?fincaId=${fincaId}` : '')),
    getProyeccion: fincaId => get('/resumen/proyeccion' + (fincaId ? `?fincaId=${fincaId}` : '')),

    getHistorial: () => get('/historial'),

    getConfigN8N: () => get('/config/n8n'),
    guardarConfigN8N: datos => put('/config/n8n', datos),
    probarN8N: () => post('/config/n8n/test'),

    getResumenRed: () => get('/red/resumen'),

    getEnvios: () => get('/envios'),
    crearEnvio: datos => post('/envios', datos),
    registrarDtv: (id, datos) => patch(`/envios/${id}/dtv`, datos),
    entregarEnvio: (id, datos) => patch(`/envios/${id}/entregar`, datos),
    anularEnvio: (id, datos) => patch(`/envios/${id}/anular`, datos),

    getTalonario: () => get('/remitos/talonario'),
    cargarTalonario: datos => post('/remitos/talonario', datos),
    editarEmisor: datos => patch('/remitos/talonario', datos),

    getPreciosInsumos: () => get('/insumos/precios'),
    guardarPreciosInsumos: precios => post('/insumos/precios', { precios }),
    borrarPrecioInsumo: id => del(`/insumos/precios/${id}`),
    leerCotizacion: datos => post('/insumos/extraer-cotizacion', datos),

    getCuaderno: () => get('/cuaderno'),
    getCarencias: () => get('/cuaderno/carencias'),
    crearRegistroCampo: datos => post('/cuaderno', datos),
    borrarRegistroCampo: id => del(`/cuaderno/${id}`),
    getPlantillasCertificacion: () => get('/certificaciones/plantillas'),
    getCertificaciones: () => get('/certificaciones'),
    crearCertificacion: datos => post('/certificaciones', datos),
    editarCertificacion: (id, datos) => patch(`/certificaciones/${id}`, datos),
    borrarCertificacion: id => del(`/certificaciones/${id}`),
    agregarRequisito: (id, datos) => post(`/certificaciones/${id}/requisitos`, datos),
    editarRequisito: (id, requisito, datos) => patch(`/certificaciones/${id}/requisitos/${requisito}`, datos),
    quitarRequisito: (id, requisito) => del(`/certificaciones/${id}/requisitos/${requisito}`),

    getBins: () => get('/bins'),
    crearTipoBin: datos => post('/bins/tipos', datos),
    editarTipoBin: (id, datos) => patch(`/bins/tipos/${id}`, datos),
    borrarTipoBin: id => del(`/bins/tipos/${id}`),
    getMovimientosBins: id => get(`/bins/tipos/${id}/movimientos`),
    moverBins: datos => post('/bins/movimientos', datos),
    borrarMovimientoBins: id => del(`/bins/movimientos/${id}`),

    getConfigFiscal: () => get('/iva/config'),
    guardarConfigFiscal: datos => put('/iva/config', datos),
    getPosicionIva: periodo => get(`/iva/posicion?periodo=${periodo}`),
    cerrarPeriodoIva: periodo => post(`/iva/periodos/${periodo}/cerrar`, {}),
    reabrirPeriodoIva: periodo => post(`/iva/periodos/${periodo}/reabrir`, {}),
    getRetencionesIva: periodo => get(`/iva/retenciones?periodo=${periodo}`),
    crearRetencionIva: datos => post('/iva/retenciones', datos),
    borrarRetencionIva: id => del(`/iva/retenciones/${id}`),
    getComprobantes: periodo => get(`/comprobantes?periodo=${periodo}`),
    crearComprobante: datos => post('/comprobantes', datos),
    corregirComprobante: (id, datos) => put(`/comprobantes/${id}`, datos),
    anularComprobante: id => post(`/comprobantes/${id}/anular`, {}),
    leerComprobante: datos => post('/comprobantes/leer', datos),

    getConfigFacturacion: () => get('/facturacion/config'),
    guardarEmisor: datos => put('/facturacion/config', datos),
    cambiarAmbiente: datos => put('/facturacion/ambiente', datos),
    guardarPuntoVenta: datos => put('/facturacion/conexion', datos),
    pedirCertificado: ambiente => post('/facturacion/conexion/pedido', { ambiente }),
    guardarCertificado: datos => put('/facturacion/conexion/certificado', datos),
    probarArca: ambiente => post('/facturacion/conexion/probar', { ambiente }),
    getClientesFiscales: () => get('/facturacion/clientes'),
    crearClienteFiscal: datos => post('/facturacion/clientes', datos),
    corregirClienteFiscal: (id, datos) => put(`/facturacion/clientes/${id}`, datos),
    getFacturas: periodo => get(`/facturas?periodo=${periodo}`),
    emitirFactura: datos => post('/facturas', datos),
    emitirNotaDeCredito: (id, datos) => post(`/facturas/${id}/nota-de-credito`, datos),
    consultarFactura: id => post(`/facturas/${id}/consultar`, {}),
    reintentarFactura: id => post(`/facturas/${id}/reintentar`, {}),
    descartarFactura: id => post(`/facturas/${id}/descartar`, {}),

    getDocumentos: filtro => get(`/documentos?${new URLSearchParams(filtro)}`),
    getMovimientosDocumentos: () => get('/documentos/movimientos'),
    subirDocumento: datos => post('/documentos', datos),
    corregirDocumento: (id, datos) => put(`/documentos/${id}`, datos),
    getEnlaceDocumento: id => get(`/documentos/${id}/enlace`),
    borrarDocumento: id => del(`/documentos/${id}`),

    getRiego: (desde, hasta) => get(`/riego?desde=${desde}&hasta=${hasta}`),
    crearRiego: datos => post('/riego/riegos', datos),
    corregirRiego: (id, datos) => put(`/riego/riegos/${id}`, datos),
    borrarRiego: id => del(`/riego/riegos/${id}`),
    crearPozo: datos => post('/riego/pozos', datos),
    corregirPozo: (id, datos) => put(`/riego/pozos/${id}`, datos),
    borrarPozo: id => del(`/riego/pozos/${id}`),
    guardarTarifaRiego: (id, datos) => post(`/riego/pozos/${id}/tarifas`, datos),
    borrarTarifaRiego: (id, tarifa) => del(`/riego/pozos/${id}/tarifas/${tarifa}`),
    crearMedicionPozo: (id, datos) => post(`/riego/pozos/${id}/mediciones`, datos),
    borrarMedicionPozo: (id, medicion) => del(`/riego/pozos/${id}/mediciones/${medicion}`),
    getRepartoLuz: datos => get(`/riego/reparto?${new URLSearchParams(datos)}`),
    crearFacturaLuz: datos => post('/riego/facturas', datos),
    borrarFacturaLuz: id => del(`/riego/facturas/${id}`),

    getCombustible: (desde, hasta) => get(`/combustible?desde=${desde}&hasta=${hasta}`),
    crearCarga: datos => post('/combustible/cargas', datos),
    corregirCarga: (id, datos) => put(`/combustible/cargas/${id}`, datos),
    borrarCarga: id => del(`/combustible/cargas/${id}`),
    getGps: () => get('/gps'),
    getUsoGps: (desde, hasta) => get(`/gps/uso?desde=${desde}&hasta=${hasta}`),
    getTrabajoGps: (bienId, desde, hasta) => get(`/gps/vehiculos/${bienId}/trabajo?desde=${desde}&hasta=${hasta}`),
    getRecorrido: (id, dia) => get(`/gps/equipos/${id}/recorrido?dia=${dia}`),
    crearEquipo: datos => post('/gps/equipos', datos),
    corregirEquipo: (id, datos) => patch(`/gps/equipos/${id}`, datos),
    borrarEquipo: id => del(`/gps/equipos/${id}`),
    guardarHorarioGps: datos => put('/gps/horario', datos),
    guardarLimite: (tabla, id, limite) => put(`/gps/${tabla}/${id}/limite`, { limite }),
    salidaEnvio: (id, equipoId) => post(`/gps/envios/${id}/salida`, { equipoId }),
    llegadaEnvio: id => post(`/gps/envios/${id}/llegada`, {}),
    getRecorridoEnvio: id => get(`/gps/envios/${id}/recorrido`),
    repartirCompra: id => post(`/combustible/compras/${id}/reparto`, {}),

    getConfigContable: () => get('/contabilidad/config'),
    guardarConfigContable: datos => put('/contabilidad/config', datos),
    getCuentas: () => get('/contabilidad/cuentas'),
    crearCuenta: datos => post('/contabilidad/cuentas', datos),
    editarCuenta: (id, datos) => patch(`/contabilidad/cuentas/${id}`, datos),
    getReglasCuenta: () => get('/contabilidad/reglas'),
    guardarReglaCuenta: datos => post('/contabilidad/reglas', datos),
    borrarReglaCuenta: id => del(`/contabilidad/reglas/${id}`),
    getDiario: periodo => get(`/contabilidad/diario?periodo=${periodo}`),
    getMayor: (cuenta, desde, hasta) => get(`/contabilidad/mayor?cuenta=${cuenta}&desde=${desde}&hasta=${hasta}`),
    getSumasYSaldos: periodo => get(`/contabilidad/sumas-y-saldos?periodo=${periodo}`),
    clasificar: datos => post('/contabilidad/clasificar', datos),
    crearAsiento: datos => post('/contabilidad/asientos', datos),
    corregirAsiento: (id, datos) => put(`/contabilidad/asientos/${id}`, datos),
    borrarAsiento: id => del(`/contabilidad/asientos/${id}`),
    cerrarMesContable: periodo => post(`/contabilidad/periodos/${periodo}/cerrar`, {}),
    reabrirMesContable: periodo => post(`/contabilidad/periodos/${periodo}/reabrir`, {}),

    getBienes: () => get('/bienes'),
    crearBien: datos => post('/bienes', datos),
    editarBien: (id, datos) => patch(`/bienes/${id}`, datos),
    borrarBien: id => del(`/bienes/${id}`),
    getServicesBien: id => get(`/bienes/${id}/services`),
    registrarServiceBien: (id, datos) => post(`/bienes/${id}/services`, datos),
    borrarServiceBien: (id, service) => del(`/bienes/${id}/services/${service}`),

    getFincasClima: () => get('/clima/fincas'),
    ubicarFinca: (id, datos) => put(`/clima/fincas/${id}/ubicacion`, datos),
    buscarLugarClima: q => get(`/clima/buscar?q=${encodeURIComponent(q)}`),
    getPronostico: fincaId => get(`/clima/pronostico?fincaId=${fincaId}`),
    guardarConfigClima: datos => put('/clima/config', datos),

    getStock: () => get('/stock'),
    crearInsumo: datos => post('/stock/insumos', datos),
    editarInsumo: (id, datos) => patch(`/stock/insumos/${id}`, datos),
    borrarInsumo: id => del(`/stock/insumos/${id}`),
    getMovimientosStock: id => get(`/stock/insumos/${id}/movimientos`),
    moverStock: datos => post('/stock/movimientos', datos),
    borrarMovimientoStock: id => del(`/stock/movimientos/${id}`),
    gastoDeCompra: (id, gasto) => post(`/stock/movimientos/${id}/gasto`, gasto),
    getMaquinas: () => get('/stock/maquinas'),

    getCosecheros: () => get('/cosecha/cosecheros'),
    crearCosechero: datos => post('/cosecha/cosecheros', datos),
    editarCosechero: (id, datos) => patch(`/cosecha/cosecheros/${id}`, datos),
    borrarCosechero: id => del(`/cosecha/cosecheros/${id}`),
    getTarifasCosecha: () => get('/cosecha/tarifas'),
    guardarTarifasCosecha: tarifas => put('/cosecha/tarifas', tarifas),
    getTarjas: filtros => get('/cosecha/tarjas?' + new URLSearchParams(filtros)),
    guardarTarja: datos => post('/cosecha/tarjas', datos),
    borrarTarja: id => del(`/cosecha/tarjas/${id}`),
    getLiquidacionCosecha: (desde, hasta) => get(`/cosecha/liquidacion?${new URLSearchParams({ desde, hasta })}`),
    pagarCosecha: datos => post('/cosecha/liquidacion/pagar', datos),
    deshacerPagoCosecha: datos => post('/cosecha/liquidacion/deshacer-pago', datos),
    getRendimientoCosecha: (desde, hasta) => get(`/cosecha/rendimiento?${new URLSearchParams({ desde, hasta })}`),

    getCompradores: () => get('/compradores'),
    crearComprador: datos => post('/compradores', datos),
    editarComprador: (id, datos) => patch(`/compradores/${id}`, datos),
    borrarComprador: id => del(`/compradores/${id}`),

    getVitrina: () => get('/vitrina'),
    guardarVitrina: datos => put('/vitrina', datos),
    getProductosVitrina: () => get('/vitrina/productos'),
    crearProductoVitrina: datos => post('/vitrina/productos', datos),
    editarProductoVitrina: (id, datos) => patch(`/vitrina/productos/${id}`, datos),
    borrarProductoVitrina: id => del(`/vitrina/productos/${id}`),

    // Vitrina pública: no necesita sesión (la usa vitrina.html, que abre cualquiera)
    vitrinaPublica: slug => get(`/vitrina-publica/${encodeURIComponent(slug)}`),
    productoPublico: (slug, codigo) =>
      get(`/vitrina-publica/${encodeURIComponent(slug)}/productos/${encodeURIComponent(codigo)}`),
    enviarConsulta: (slug, datos) => post(`/vitrina-publica/${encodeURIComponent(slug)}/consultas`, datos),
    getRemitos: () => get('/remitos'),
    emitirRemito: datos => post('/remitos', datos),
    anularRemito: (id, datos) => patch(`/remitos/${id}/anular`, datos),
    getAlertas: zona => get('/red/alertas' + (zona ? `?zona=${encodeURIComponent(zona)}` : '')),
    crearAlerta: datos => post('/red/alertas', datos),
    escanearPlanta: datos => post('/red/escanear-planta', datos),
    resolverAlerta: id => patch(`/red/alertas/${id}/resolver`),

    getTrueques: zona => get('/red/trueques' + (zona ? `?zona=${encodeURIComponent(zona)}` : '')),
    crearTrueque: datos => post('/red/trueques', datos),
    contactarTrueque: id => post(`/red/trueques/${id}/contactar`)
  };
})();
