// Las llama el onclick del HTML.
/* exported switchTab, resolveAlert, shareAlert, contactarOferta, toggleFormOferta, publicarOferta, enviarAlerta */

let alertasCache = [];
let truequesCache = [];

const TIPO_ALERTA_ICONO = {
  plaga: { icono: 'alert-triangle', clase: 'critica' },
  clima: { icono: 'bell', clase: 'advertencia' },
  precio: { icono: 'wallet', clase: 'info' },
  maquinaria: { icono: 'tractor', clase: 'info' },
  otro: { icono: 'map-pin', clase: 'info' }
};

const TIPO_OFERTA_LABEL = {
  maquinaria: { texto: 'Maquinaria', clase: 'maquinaria' },
  mano_obra: { texto: 'Mano de obra', clase: 'mano' },
  insumo: { texto: 'Insumo', clase: 'insumo' }
};

function haceTiempo(fechaISO) {
  const diffMs = Date.now() - new Date(fechaISO).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 60) return `Hace ${min || 1} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `Hace ${horas} hora${horas === 1 ? '' : 's'}`;
  const dias = Math.floor(horas / 24);
  return `Hace ${dias} día${dias === 1 ? '' : 's'}`;
}

function switchTab(n) {
  document.querySelectorAll('.tab-pill').forEach((t, i) => t.classList.toggle('active', i === n));
  document.querySelectorAll('.panel').forEach((p, i) => p.classList.toggle('active', i === n));
}

function renderAlertas() {
  const cont = document.getElementById('alerts-list');
  if (!alertasCache.length) {
    cont.innerHTML =
      '<div class="empty-state"><span><span class="ico" data-icon="inbox"></span></span>Todavía no hay alertas de la red en tu zona.</div>';
    updateStats();
    return;
  }
  cont.innerHTML = alertasCache
    .map(a => {
      const meta = TIPO_ALERTA_ICONO[a.tipo] || TIPO_ALERTA_ICONO.otro;
      const resuelta = a.estado === 'resuelta';
      const iconoBox = resuelta ? 'ok' : meta.clase;
      const icono = AgroIcons.svg(resuelta ? 'check-circle' : meta.icono);
      const desc = escapeHtml(a.descripcion);
      const descCorta = a.descripcion.length > 60 ? escapeHtml(a.descripcion.slice(0, 60)) + '…' : desc;
      return `
      <div class="alert-card ${resuelta ? 'resuelta' : ''}" data-id="${a.id}">
        <div class="alert-header-row">
          <div class="alert-icon-box ${iconoBox}">${icono}</div>
          <div class="alert-body">
            <div class="alert-title">${descCorta}</div>
            <div class="alert-meta">
              <span><span class="ico" data-icon="map-pin"></span> ${escapeHtml(a.zona)}${a.cultivo ? ' · ' + escapeHtml(a.cultivo) : ''}</span>
              <span><span class="ico" data-icon="clock"></span> ${haceTiempo(a.creado_en)}</span>
              <span class="badge-inline ${resuelta ? 'badge-resuelta' : 'badge-pendiente'}">${resuelta ? 'Resuelta' : 'Pendiente'}</span>
            </div>
            <div class="alert-desc">${desc}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${resuelta ? '' : `<button class="btn btn-primary btn-sm" onclick="resolveAlert(${a.id})"><span class="ico" data-icon="check-circle"></span> Marcar resuelta</button>`}
              <button class="btn btn-ghost btn-sm" onclick="shareAlert(${a.id})"><span class="ico" data-icon="share"></span> Compartir</button>
            </div>
          </div>
        </div>
      </div>`;
    })
    .join('');
  updateStats();
}

function renderTrueques() {
  const cont = document.getElementById('trades-list');
  if (!truequesCache.length) {
    cont.innerHTML =
      '<div class="empty-state"><span><span class="ico" data-icon="inbox"></span></span>Todavía no hay ofertas de intercambio activas.</div>';
    document.getElementById('stat-trade').textContent = 0;
    return;
  }
  cont.innerHTML = truequesCache
    .map(t => {
      const meta = TIPO_OFERTA_LABEL[t.tipo] || { texto: t.tipo, clase: 'insumo' };
      return `
      <div class="trade-card" data-id="${t.id}">
        <div class="trade-header">
          <span class="trade-tag ${meta.clase}">${escapeHtml(meta.texto)}</span>
          <span style="font-size:0.8125rem;color:var(--text-muted);">${haceTiempo(t.creado_en)}</span>
        </div>
        <div class="trade-title">${escapeHtml(t.titulo)}</div>
        ${t.descripcion ? `<div class="trade-desc">${escapeHtml(t.descripcion)}</div>` : ''}
        <div class="trade-footer">
          <span><span class="ico" data-icon="user"></span> ${escapeHtml(t.autor)} — ${escapeHtml(t.zona)}</span>
          <button class="btn btn-secondary btn-sm" onclick="contactarOferta(${t.id})">Contactar</button>
        </div>
      </div>`;
    })
    .join('');
  document.getElementById('stat-trade').textContent = truequesCache.length;
}

// Cantidad real de productores (antes era un 12 fijo). Si falla, la tarjeta queda con "—".
async function cargarResumenRed() {
  try {
    const { productores, zona, enTuZona } = await AgroAPI.getResumenRed();
    document.getElementById('stat-productores').textContent = productores;
    if (zona) {
      document.getElementById('stat-productores-zona').textContent = `${enTuZona} en tu zona (${zona})`;
    }
  } catch (err) {
    console.warn('[AgroTech] No se pudo cargar el resumen de la red:', err.message);
  }
}

async function cargarRed() {
  try {
    await AgroTech.ready;
    [alertasCache, truequesCache] = await Promise.all([AgroAPI.getAlertas(), AgroAPI.getTrueques()]);
    renderAlertas();
    renderTrueques();
    cargarResumenRed();
  } catch (err) {
    document.getElementById('alerts-list').innerHTML =
      '<div class="empty-state"><span><span class="ico" data-icon="alert-triangle"></span></span>No se pudo cargar la red: ' +
      err.message +
      '</div>';
    document.getElementById('trades-list').innerHTML =
      '<div class="empty-state"><span><span class="ico" data-icon="alert-triangle"></span></span>No se pudo cargar la red: ' +
      err.message +
      '</div>';
  }
}

async function resolveAlert(id) {
  try {
    await AgroAPI.resolverAlerta(id);
    const a = alertasCache.find(x => x.id === id);
    if (a) a.estado = 'resuelta';
    renderAlertas();
  } catch (err) {
    AgroTech.toast('No se pudo resolver la alerta: ' + err.message, 'error');
  }
}

function shareAlert(id) {
  const a = alertasCache.find(x => x.id === id);
  const t = a ? (a.descripcion.length > 40 ? a.descripcion.slice(0, 40) + '…' : a.descripcion) : 'Alerta';
  console.log('[N8N] Share webhook:', { app: 'AgroTech', evento: 'alerta_compartida', alertaId: id, titulo: t });
  AgroTech.toast('Alerta "' + escapeHtml(t) + '" compartida por WhatsApp a los productores de la zona');
}

async function contactarOferta(id) {
  const t = truequesCache.find(x => x.id === id);
  const nombreAutor = escapeHtml(t ? t.autor : 'el productor');
  try {
    const { success } = await AgroAPI.contactarTrueque(id);
    AgroTech.toast(
      success
        ? `Le avisamos por WhatsApp a ${nombreAutor} que estás interesado, con tu número para que te contacte`
        : `Anotado, pero ${nombreAutor} no tiene WhatsApp configurado todavía — coordiná por otro medio`
    );
  } catch (err) {
    AgroTech.toast('No se pudo contactar: ' + err.message, 'error');
  }
}

function toggleFormOferta() {
  document.getElementById('form-oferta').classList.toggle('show');
}

async function publicarOferta() {
  const tipo = document.getElementById('tipo-oferta').value;
  const titulo = document.getElementById('titulo-oferta').value.trim();
  const descripcion = document.getElementById('desc-oferta').value.trim();
  const zona = document.getElementById('zona-oferta').value;

  if (!titulo) {
    AgroTech.toast('Completá el título de la oferta.', 'error');
    return;
  }

  try {
    const { notificacion } = await AgroAPI.crearTrueque({ tipo, titulo, descripcion, zona });
    AgroTech.toast(
      notificacion.success
        ? `Oferta publicada y avisada por WhatsApp a ${notificacion.avisados} productor(es) de la zona`
        : 'Oferta publicada en la Red de Productores'
    );
    document.getElementById('titulo-oferta').value = '';
    document.getElementById('desc-oferta').value = '';
    document.getElementById('form-oferta').classList.remove('show');
    truequesCache = await AgroAPI.getTrueques();
    renderTrueques();
  } catch (err) {
    AgroTech.toast('No se pudo publicar la oferta: ' + err.message, 'error');
  }
}

async function enviarAlerta() {
  const tipo = document.getElementById('tipo-alerta').value;
  const zona = document.getElementById('zona-alerta').value;
  const cultivo = document.getElementById('cultivo-alerta').value;
  const desc = document.getElementById('desc-alerta').value.trim();
  const n8n = document.getElementById('n8n-check').checked;

  if (!desc) {
    AgroTech.toast('Completá la descripción.', 'error');
    return;
  }

  const toastEl = document.getElementById('toast-envio');
  const toastSub = toastEl.querySelector('.toast-n8n-sub');

  try {
    await AgroTech.ready;
    const { notificacion } = await AgroAPI.crearAlerta({ tipo, zona, cultivo, descripcion: desc });
    toastSub.textContent =
      n8n && notificacion.success
        ? `Alerta enviada por WhatsApp a ${notificacion.avisados} productor(es) de la zona.`
        : n8n
          ? 'Alerta guardada. Todavía no hay otros productores con WhatsApp configurado en tu zona.'
          : 'Alerta guardada en la Red de Productores.';
    alertasCache = await AgroAPI.getAlertas();
    renderAlertas();
  } catch (err) {
    toastSub.textContent = 'No se pudo guardar la alerta: ' + err.message;
  }

  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 5000);

  document.getElementById('desc-alerta').value = '';
}

function updateStats() {
  const pendientes = alertasCache.filter(a => a.estado === 'pendiente').length;
  const el = document.getElementById('stat-alert');
  if (el) el.textContent = pendientes;
}

document.getElementById('btn-escanear-planta').addEventListener('click', () => {
  document.getElementById('input-foto-planta').click();
});

document.getElementById('input-foto-planta').addEventListener('change', async function (e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    AgroTech.toast('Formato de imagen no soportado (usá JPG, PNG o WEBP)', 'error');
    e.target.value = '';
    return;
  }

  const btnEscanear = document.getElementById('btn-escanear-planta');
  const textoOriginal = btnEscanear.innerHTML;
  btnEscanear.disabled = true;
  btnEscanear.innerHTML =
    '<div class="spinner" style="display:inline-block;margin-right:8px;"></div> Analizando planta...';

  try {
    const imagenBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.readAsDataURL(file);
    });

    const diagnostico = await AgroAPI.escanearPlanta({ imagenBase64, mediaType: file.type });

    document.getElementById('tipo-alerta').value = diagnostico.tieneProblema ? 'plaga' : 'otro';
    let descripcionFinal = diagnostico.diagnostico
      ? diagnostico.diagnostico + '. ' + diagnostico.descripcion
      : diagnostico.descripcion;
    if (diagnostico.tratamientoSugerido) {
      descripcionFinal += '\n\nTratamiento sugerido: ' + diagnostico.tratamientoSugerido;
    }
    document.getElementById('desc-alerta').value = descripcionFinal;

    AgroTech.toast(diagnostico.tieneProblema ? '' + diagnostico.diagnostico : '' + diagnostico.diagnostico);
  } catch (err) {
    AgroTech.toast('No se pudo analizar la foto: ' + err.message, 'error');
  } finally {
    btnEscanear.disabled = false;
    btnEscanear.innerHTML = textoOriginal;
    e.target.value = '';
  }
});

cargarRed();

document.getElementById('btn-theme').addEventListener('click', function () {
  if (typeof AgroTech !== 'undefined' && AgroTech.toggleTheme) {
    const isDark = AgroTech.toggleTheme();
    this.innerHTML = AgroIcons.svg(isDark ? 'sun' : 'moon');
    AgroTech.toast(isDark ? 'Modo oscuro activado' : 'Modo claro activado', 'info');
  }
});
