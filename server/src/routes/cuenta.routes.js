const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { loginLimiter } = require('../middleware/rateLimit');
const almacenamiento = require('../services/almacenamiento');

// Derecho de acceso: todo lo que AgroTech guarda del productor, en un JSON descargable.
// Nunca incluye el hash de la contraseña ni los tokens de recuperación.
router.get('/exportar', async (req, res) => {
  const id = req.productorId;
  const consulta = async sql => (await db.query(sql, [id])).rows;

  const [
    perfil,
    fincas,
    lotes,
    gastos,
    ingresos,
    cartera,
    inversiones,
    historial,
    configN8n,
    alertas,
    trueques,
    envios,
    talonarios,
    remitos,
    vitrina,
    productosVitrina,
    compradores,
    preciosInsumos,
    cuaderno,
    certificaciones,
    requisitos,
    cosecheros,
    tarifasCosecha,
    tarjas,
    insumos,
    movimientosStock,
    configClima,
    bienes,
    servicesBien,
    tiposBin,
    movimientosBins,
    configFiscal,
    comprobantes,
    alicuotas,
    retencionesIva,
    periodosIva,
    configContable,
    cuentas,
    reglasCuenta,
    asientos,
    lineasAsiento,
    periodosContables,
    documentos,
    pozos,
    tarifasRiego,
    medicionesPozo,
    riegos,
    facturasLuz,
    cargasCombustible,
    configGps,
    equiposGps,
    diasGps,
    posicionesGps
  ] = await Promise.all([
    consulta('SELECT id, nombre, email, telefono, zona, cultivo_principal, creado_en FROM productores WHERE id = $1'),
    consulta('SELECT * FROM fincas WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM lotes WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM gastos WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM ingresos WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM cheques_cartera WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM inversiones WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM historial_eventos WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT webhook_url, habilitado, actualizado_en FROM config_n8n WHERE productor_id = $1'),
    consulta('SELECT * FROM alertas_red WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM trueques WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM envios WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM talonarios_remito WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM remitos WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM vitrinas WHERE productor_id = $1'),
    consulta('SELECT * FROM productos_vitrina WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM compradores WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM precios_insumos WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM cuaderno_campo WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta('SELECT * FROM certificaciones WHERE productor_id = $1 ORDER BY id'),
    consulta(
      'SELECT r.* FROM requisitos_certificacion r JOIN certificaciones c ON c.id = r.certificacion_id WHERE c.productor_id = $1 ORDER BY r.id'
    ),
    consulta('SELECT * FROM cosecheros WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM tarifas_cosecha WHERE productor_id = $1 ORDER BY modalidad'),
    consulta('SELECT * FROM tarjas WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta('SELECT * FROM insumos WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM movimientos_stock WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta('SELECT umbral_helada, avisar FROM config_clima WHERE productor_id = $1'),
    consulta('SELECT * FROM bienes WHERE productor_id = $1 ORDER BY id'),
    consulta(
      'SELECT s.* FROM services_bien s JOIN bienes b ON b.id = s.bien_id WHERE b.productor_id = $1 ORDER BY s.fecha, s.id'
    ),
    consulta('SELECT * FROM tipos_bin WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM movimientos_bins WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta('SELECT * FROM config_fiscal WHERE productor_id = $1'),
    consulta('SELECT * FROM comprobantes WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta(
      'SELECT a.* FROM comprobante_alicuotas a JOIN comprobantes c ON c.id = a.comprobante_id WHERE c.productor_id = $1 ORDER BY a.id'
    ),
    consulta('SELECT * FROM retenciones_iva WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta('SELECT * FROM periodos_iva WHERE productor_id = $1 ORDER BY periodo'),
    consulta('SELECT * FROM config_contable WHERE productor_id = $1'),
    consulta('SELECT * FROM cuentas WHERE productor_id = $1 ORDER BY codigo'),
    consulta('SELECT * FROM reglas_cuenta WHERE productor_id = $1 ORDER BY id'),
    consulta('SELECT * FROM asientos WHERE productor_id = $1 ORDER BY fecha, id'),
    consulta(
      'SELECT l.* FROM lineas_asiento l JOIN asientos a ON a.id = l.asiento_id WHERE a.productor_id = $1 ORDER BY l.id'
    ),
    consulta('SELECT * FROM periodos_contables WHERE productor_id = $1 ORDER BY periodo'),
    consulta(
      `SELECT id, tipo, fecha, cuit, nombre, detalle, archivo, formato, tamano, comprobante_id, gasto_id, ingreso_id,
              envio_id, certificacion_id, creado_en
       FROM documentos WHERE productor_id = $1 ORDER BY fecha, id`
    ),
    consulta('SELECT * FROM pozos WHERE productor_id = $1 ORDER BY id'),
    consulta(
      'SELECT t.* FROM tarifas_riego t JOIN pozos p ON p.id = t.pozo_id WHERE p.productor_id = $1 ORDER BY t.desde'
    ),
    consulta(
      'SELECT m.* FROM mediciones_pozo m JOIN pozos p ON p.id = m.pozo_id WHERE p.productor_id = $1 ORDER BY m.fecha, m.id'
    ),
    consulta(
      `SELECT r.*, (SELECT json_agg(json_build_object('lote_id', l.lote_id, 'superficie', l.superficie))
                    FROM riego_lotes l WHERE l.riego_id = r.id) AS cuarteles
       FROM riegos r WHERE r.productor_id = $1 ORDER BY r.inicio`
    ),
    consulta(
      `SELECT f.*, (SELECT json_agg(json_build_object('lote_id', l.lote_id, 'monto', l.monto))
                    FROM factura_luz_lotes l WHERE l.factura_id = f.id) AS reparto
       FROM facturas_luz f WHERE f.productor_id = $1 ORDER BY f.desde`
    ),
    consulta(
      `SELECT c.*, (SELECT json_agg(json_build_object('lote_id', l.lote_id, 'superficie', l.superficie))
                    FROM carga_combustible_lotes l WHERE l.carga_id = c.id) AS cuarteles
       FROM cargas_combustible c WHERE c.productor_id = $1 ORDER BY c.fecha, c.id`
    ),
    consulta('SELECT desde, hasta, domingos FROM config_gps WHERE productor_id = $1'),
    consulta('SELECT * FROM equipos_gps WHERE productor_id = $1 ORDER BY id'),
    consulta(
      `SELECT d.equipo_id, d.dia, d.km, d.minutos, d.minutos_sin_senal,
              (SELECT json_agg(json_build_object('lote_id', l.lote_id, 'minutos', l.minutos))
               FROM dia_gps_lotes l WHERE l.equipo_id = d.equipo_id AND l.dia = d.dia) AS cuarteles
       FROM dias_gps d JOIN equipos_gps e ON e.id = d.equipo_id WHERE e.productor_id = $1 ORDER BY d.dia`
    ),
    // Son muchos: van juntos por equipo, como [momento, latitud, longitud].
    consulta(
      `SELECT p.equipo_id, json_agg(json_build_array(p.momento, p.latitud, p.longitud) ORDER BY p.momento) AS puntos
       FROM posiciones_gps p JOIN equipos_gps e ON e.id = p.equipo_id WHERE e.productor_id = $1 GROUP BY p.equipo_id`
    )
  ]);

  const hoy = new Date().toISOString().slice(0, 10);
  res.set('Content-Disposition', `attachment; filename="agrotech-mis-datos-${hoy}.json"`);
  res.json({
    exportadoEn: new Date().toISOString(),
    perfil: perfil[0],
    fincas,
    lotes,
    gastos,
    ingresos,
    carteraCheques: cartera,
    inversiones,
    historial,
    configuracionN8n: configN8n[0] || null,
    alertasPublicadas: alertas,
    truequesPublicados: trueques,
    envios,
    talonariosRemito: talonarios,
    remitos,
    vitrina: vitrina[0] || null,
    productosVitrina,
    compradores,
    preciosInsumos,
    cuadernoDeCampo: cuaderno,
    certificaciones: certificaciones.map(c => ({
      ...c,
      requisitos: requisitos.filter(r => r.certificacion_id === c.id)
    })),
    cosecheros,
    tarifasCosecha,
    tarjas,
    insumos,
    movimientosStock,
    configuracionClima: configClima[0] || null,
    maquinaria: bienes.map(b => ({ ...b, services: servicesBien.filter(s => s.bien_id === b.id) })),
    binsEnComodato: tiposBin.map(t => ({ ...t, movimientos: movimientosBins.filter(m => m.tipo_bin_id === t.id) })),
    iva: {
      datosFiscales: configFiscal[0] || null,
      comprobantes: comprobantes.map(c => ({ ...c, alicuotas: alicuotas.filter(a => a.comprobante_id === c.id) })),
      retenciones: retencionesIva,
      periodosCerrados: periodosIva
    },
    contabilidad: {
      configuracion: configContable[0] || null,
      cuentas,
      reglas: reglasCuenta,
      asientos: asientos.map(a => ({ ...a, lineas: lineasAsiento.filter(l => l.asiento_id === a.id) })),
      mesesCerrados: periodosContables
    },
    documentos,
    riego: {
      pozos: pozos.map(p => ({
        ...p,
        tarifas: tarifasRiego.filter(t => t.pozo_id === p.id),
        mediciones: medicionesPozo.filter(m => m.pozo_id === p.id)
      })),
      riegos,
      facturasDeLuz: facturasLuz
    },
    cargasDeCombustible: cargasCombustible,
    gps: {
      horario: configGps[0] || null,
      equipos: equiposGps.map(e => ({
        ...e,
        dias: diasGps.filter(d => d.equipo_id === e.id),
        posiciones: posicionesGps.find(p => p.equipo_id === e.id)?.puntos || []
      }))
    }
  });
});

// Derecho de supresión: borra la cuenta y, por ON DELETE CASCADE, todo lo que colgaba de ella
// (fincas, cuarteles, gastos, ingresos, cartera, inversiones, historial, configuración,
// alertas y trueques publicados). No se puede deshacer, por eso pide la contraseña.
// Responde 403 (no 401) si la contraseña no coincide, para que el cliente no cierre la sesión.
router.delete('/', loginLimiter, async (req, res) => {
  const { password } = req.body;
  if (!password || typeof password !== 'string') {
    return res.status(400).json({ error: 'Ingresá tu contraseña para confirmar' });
  }

  const { rows } = await db.query('SELECT password_hash FROM productores WHERE id = $1', [req.productorId]);
  if (rows.length === 0) return res.status(404).json({ error: 'Cuenta no encontrada' });
  if (!(await bcrypt.compare(password, rows[0].password_hash))) {
    return res.status(403).json({ error: 'La contraseña no es correcta' });
  }

  // Primero los archivos: si no se pueden borrar, la cuenta queda y se puede reintentar.
  if (almacenamiento.disponible()) await almacenamiento.vaciar(req.productorId);
  await db.query('DELETE FROM productores WHERE id = $1', [req.productorId]);
  res.json({ message: 'Tu cuenta y todos tus datos fueron eliminados' });
});

module.exports = router;
