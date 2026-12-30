// Cada 6 horas revisa la maquinaria y avisa por N8N cuando se acerca el service (15 días antes) o el
// vencimiento del seguro o de la patente/VTV (30 días antes), y cuando ya pasaron. Se guarda la fecha
// avisada: si el productor la cambia (o registra el service), se vuelve a avisar con la nueva.
const db = require('../db');
const { notificarN8N } = require('../services/n8n');
const { hoy, fechaCorta } = require('../services/fechas');
const { HORAS_DE_USO } = require('../services/riego');

const INTERVALO_MS = 6 * 60 * 60 * 1000;

const AVISOS = [
  { que: 'service', fecha: 'proximo_service', columna: 'aviso_service', antes: 15, texto: 'el service' },
  { que: 'seguro', fecha: 'seguro_vence', columna: 'aviso_seguro', antes: 30, texto: 'el seguro' },
  { que: 'patente', fecha: 'patente_vence', columna: 'aviso_patente', antes: 30, texto: 'la patente / VTV' }
];

// Bombas con service por horas de bombeo: avisa una vez al llegar al 90 %.
const PARTE_AVISO = 0.9;
async function revisarHoras() {
  const { rows } = await db.query(
    `SELECT b.id, b.productor_id, b.nombre, b.service_cada_horas AS cada, b.aviso_horas, ${HORAS_DE_USO} AS horas
     FROM bienes b WHERE b.estado <> 'baja' AND b.service_cada_horas IS NOT NULL`
  );
  let avisos = 0;
  for (const b of rows) {
    const cerca = b.horas >= b.cada * PARTE_AVISO;
    if (cerca === b.aviso_horas) continue;
    try {
      if (cerca) {
        const horas = Math.floor(b.horas).toLocaleString('es-AR');
        const envio = await notificarN8N(b.productor_id, 'aviso_maquinaria', {
          bien: b.nombre,
          que: 'service',
          horas: b.horas,
          dias: b.horas >= b.cada ? -1 : 0,
          texto: `${b.nombre}: lleva ${horas} horas de bombeo desde el último service, que va cada ${b.cada.toLocaleString('es-AR')}.`
        });
        if (!envio || !envio.success) continue;
        avisos += 1;
      }
      // Con el service hecho las horas vuelven a empezar y queda listo para el próximo aviso.
      await db.query('UPDATE bienes SET aviso_horas = $1 WHERE id = $2', [cerca, b.id]);
    } catch (err) {
      console.error(`[bienes-scheduler] Error con las horas del bien ${b.id}:`, err.message);
    }
  }
  return avisos;
}

async function revisarBienes() {
  const { rows } = await db.query(
    `SELECT id, productor_id, nombre, aviso_service, aviso_seguro, aviso_patente,
            to_char(seguro_vence, 'YYYY-MM-DD') AS seguro_vence, to_char(patente_vence, 'YYYY-MM-DD') AS patente_vence,
            to_char((ultimo_service + make_interval(months => service_cada_meses))::date, 'YYYY-MM-DD') AS proximo_service,
            to_char(aviso_service, 'YYYY-MM-DD') AS avisado_service, to_char(aviso_seguro, 'YYYY-MM-DD') AS avisado_seguro,
            to_char(aviso_patente, 'YYYY-MM-DD') AS avisado_patente
     FROM bienes WHERE estado <> 'baja'`
  );
  const hoyTexto = hoy();
  let avisos = await revisarHoras();
  for (const b of rows) {
    for (const a of AVISOS) {
      const fecha = b[a.fecha];
      if (!fecha || b[`avisado_${a.que}`] === fecha) continue;
      const dias = Math.round((Date.parse(fecha) - Date.parse(hoyTexto)) / 86400000);
      if (dias > a.antes) continue;
      try {
        const envio = await notificarN8N(b.productor_id, 'aviso_maquinaria', {
          bien: b.nombre,
          que: a.que,
          fecha,
          fechaTexto: fechaCorta(fecha),
          dias,
          texto:
            dias < 0
              ? `${b.nombre}: ${a.texto} venció el ${fechaCorta(fecha)}.`
              : `${b.nombre}: ${a.texto} vence el ${fechaCorta(fecha)} (en ${dias} días).`
        });
        if (envio && envio.success) {
          await db.query(`UPDATE bienes SET ${a.columna} = $1 WHERE id = $2`, [fecha, b.id]);
          avisos += 1;
        }
      } catch (err) {
        console.error(`[bienes-scheduler] Error con el bien ${b.id}:`, err.message);
      }
    }
  }
  return { avisos };
}

function iniciarSchedulerBienes() {
  const correr = () => revisarBienes().catch(err => console.error('[bienes-scheduler]', err.message));
  setTimeout(correr, 90 * 1000);
  setInterval(correr, INTERVALO_MS);
}

module.exports = { iniciarSchedulerBienes, revisarBienes };
