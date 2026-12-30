document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  const $ = id => document.getElementById(id);
  const valor = id => $(id).value.trim();
  const hoy = new Date().toLocaleDateString('sv');
  const dias = f => Math.round((Date.parse(String(f).slice(0, 10)) - Date.parse(hoy)) / 86400000);
  const recordar = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* sin almacenamiento */
    }
  };
  const recuperar = k => {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch {
      return null;
    }
  };
  const TIPOS = {
    aplicacion: 'Aplicación',
    fertilizacion: 'Fertilización',
    riego: 'Riego',
    poda: 'Poda',
    raleo: 'Raleo',
    cosecha: 'Cosecha',
    labor: 'Labor',
    analisis: 'Análisis'
  };
  const ANALISIS = { suelo: 'suelo', agua: 'agua', foliar: 'foliar', residuos: 'residuos' };
  const UNIDADES = {
    riego: ['horas', 'mm', 'm³'],
    cosecha: ['kg', 'bins', 'cajas'],
    poda: ['jornales', 'horas'],
    raleo: ['jornales', 'horas'],
    labor: ['jornales', 'horas', 'ha']
  };
  const ESTADOS = {
    en_tramite: ['En trámite', 'status-warn'],
    vigente: ['Vigente', 'status-ok'],
    vencida: ['Vencida', 'status-danger'],
    suspendida: ['Suspendida', 'status-danger']
  };

  function abrirTab(tab) {
    document.querySelectorAll('.tab-pill').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tab));
    recordar('agrotech_campo_tab', tab);
  }
  document.querySelectorAll('.tab-pill').forEach(b => b.addEventListener('click', () => abrirTab(b.dataset.tab)));
  abrirTab(new URLSearchParams(location.search).get('tab') || recuperar('agrotech_campo_tab') || 'cuaderno');

  await AT.ready;
  const lotes = AT.getLotes();

  // ================= CUADERNO =================
  $('r-fecha').value = hoy;
  $('r-fecha').max = hoy;
  $('r-cuarteles').innerHTML = lotes.length
    ? lotes.map(l => `<label><input type="checkbox" value="${l.id}"> ${escapeHtml(l.nombre)}</label>`).join('')
    : '<p class="form-hint">Primero creá un cuartel desde Inicio.</p>';
  $('f-cuartel').innerHTML =
    '<option value="">Todos los cuarteles</option>' +
    lotes.map(l => `<option value="${l.id}">${escapeHtml(l.nombre)}</option>`).join('');

  function mostrarCamposDelTipo() {
    const tipo = $('r-tipo').value;
    document
      .querySelectorAll('.campos-tipo')
      .forEach(c => c.classList.toggle('visible', c.dataset.para.split(' ').includes(tipo)));
    if (UNIDADES[tipo]) $('r-unidad-cantidad').innerHTML = UNIDADES[tipo].map(u => `<option>${u}</option>`).join('');
    $('r-cantidad-label').textContent = tipo === 'riego' ? 'Riego' : tipo === 'cosecha' ? 'Cosechado' : 'Trabajo';
    $('r-unidad-dosis').value = tipo === 'fertilizacion' ? 'kg/ha' : 'cc/hl';
  }
  $('r-tipo').addEventListener('change', mostrarCamposDelTipo);
  mostrarCamposDelTipo();

  // Insumos del stock: al elegir uno se completan producto, principio activo y carencia.
  let insumos = [];
  async function cargarInsumos() {
    try {
      insumos = (await AgroAPI.getStock()).filter(i => i.activo);
    } catch {
      insumos = [];
    }
    const elegido = valor('r-insumo');
    $('r-insumo').innerHTML =
      '<option value="">No descontar del stock</option>' +
      insumos
        .map(
          i =>
            `<option value="${i.id}">${escapeHtml(i.nombre)} (quedan ${Number(i.stock).toLocaleString('es-AR')} ${i.unidad})</option>`
        )
        .join('');
    if (insumos.some(i => String(i.id) === elegido)) $('r-insumo').value = elegido;
    mostrarCantidadInsumo();
  }
  function mostrarCantidadInsumo() {
    const i = insumos.find(x => String(x.id) === valor('r-insumo'));
    $('r-cantidad-insumo-grupo').style.display = i ? '' : 'none';
    if (i) $('r-cantidad-insumo-label').textContent = `Usado en cada cuartel (${i.unidad})`;
  }
  $('r-insumo').addEventListener('change', () => {
    const i = insumos.find(x => String(x.id) === valor('r-insumo'));
    if (i) {
      $('r-producto').value = i.nombre;
      if (i.principio_activo) $('r-activo').value = i.principio_activo;
      if (i.carencia_dias != null) $('r-carencia').value = i.carencia_dias;
    }
    mostrarCantidadInsumo();
  });
  document.addEventListener('agrotech:stock-cambio', e => {
    if (e.detail && e.detail.desde === 'stock') cargarInsumos();
  });
  // El equipo de la aplicación se puede elegir de la maquinaria.
  document.addEventListener('agrotech:bienes-cambio', e => {
    $('lista-equipos').innerHTML = e.detail.bienes
      .filter(b => b.estado !== 'baja' && ['tractor', 'implemento'].includes(b.tipo))
      .map(b => `<option value="${escapeHtml(b.nombre)}">`)
      .join('');
  });

  $('form-registro').addEventListener('submit', async e => {
    e.preventDefault();
    const tipo = valor('r-tipo');
    const loteIds = [...document.querySelectorAll('#r-cuarteles input:checked')].map(i => Number(i.value));
    if (!loteIds.length) return AT.toast('Elegí al menos un cuartel', 'error');
    const conDosis = ['aplicacion', 'fertilizacion'].includes(tipo);
    const conCantidad = ['riego', 'cosecha', 'poda', 'raleo', 'labor'].includes(tipo);
    const datos = {
      loteIds,
      tipo,
      fecha: valor('r-fecha'),
      operador: valor('r-operador'),
      observaciones: valor('r-obs'),
      ...(conDosis && {
        producto: valor('r-producto'),
        principioActivo: valor('r-activo'),
        dosis: valor('r-dosis') || null,
        unidadDosis: valor('r-unidad-dosis'),
        equipo: valor('r-equipo')
      }),
      ...(conDosis &&
        valor('r-insumo') && { insumoId: Number(valor('r-insumo')), cantidadInsumo: valor('r-cantidad-insumo') }),
      ...(tipo === 'aplicacion' && {
        motivo: valor('r-motivo'),
        carenciaDias: valor('r-carencia') || null,
        reingresoHoras: valor('r-reingreso') || null
      }),
      ...(conCantidad && { cantidad: valor('r-cantidad') || null, unidadCantidad: valor('r-unidad-cantidad') }),
      ...(['poda', 'raleo', 'labor'].includes(tipo) && { producto: valor('r-labor') }),
      ...(tipo === 'analisis' && {
        analisis: valor('r-analisis'),
        laboratorio: valor('r-laboratorio'),
        ph: valor('r-ph') || null,
        conductividad: valor('r-ce') || null,
        materiaOrganica: valor('r-mo') || null,
        apto: valor('r-apto') ? valor('r-apto') === 'si' : null,
        documentoUrl: valor('r-informe')
      })
    };
    if (tipo === 'aplicacion' && !datos.producto) return AT.toast('Poné el producto aplicado', 'error');
    if (datos.insumoId && !datos.cantidadInsumo)
      return AT.toast('Poné cuánto se usó del insumo en cada cuartel', 'error');
    const btn = $('btn-registrar');
    btn.disabled = true;
    try {
      const creados = await AgroAPI.crearRegistroCampo(datos);
      AT.toast(`Guardado en ${creados.length} cuartel(es)`);
      if (datos.insumoId) {
        $('r-insumo').value = '';
        document.dispatchEvent(new CustomEvent('agrotech:stock-cambio', { detail: { desde: 'cuaderno' } }));
      }
      [
        'r-cantidad-insumo',
        'r-producto',
        'r-activo',
        'r-dosis',
        'r-motivo',
        'r-carencia',
        'r-reingreso',
        'r-cantidad',
        'r-labor',
        'r-obs',
        'r-laboratorio',
        'r-ph',
        'r-ce',
        'r-mo',
        'r-apto',
        'r-informe'
      ].forEach(id => ($(id).value = ''));
      await Promise.all([cargarRegistros(), cargarCarencias(), cargarCertificaciones(), cargarInsumos()]);
    } catch (err) {
      AT.toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  let registros = [];
  // Resumen del análisis en texto plano (para la lista y el PDF).
  function textoAnalisis(r) {
    const partes = [`Análisis de ${ANALISIS[r.analisis]}`];
    if (r.laboratorio) partes.push(r.laboratorio);
    if (r.ph != null) partes.push(`pH ${Number(r.ph).toLocaleString('es-AR')}`);
    if (r.conductividad != null) partes.push(`CE ${Number(r.conductividad).toLocaleString('es-AR')} dS/m`);
    if (r.materia_organica != null) partes.push(`MO ${Number(r.materia_organica).toLocaleString('es-AR')} %`);
    if (r.apto != null) partes.push(r.apto ? 'apto' : 'NO apto');
    return partes.join(' · ');
  }
  function detalle(r) {
    if (r.tipo === 'analisis') {
      return (
        escapeHtml(textoAnalisis(r)) +
        (r.documento_url
          ? ` · <a href="${escapeHtml(r.documento_url)}" target="_blank" rel="noopener">ver informe</a>`
          : '')
      );
    }
    const partes = [];
    if (r.producto)
      partes.push(
        `<b>${escapeHtml(r.producto)}</b>${r.principio_activo ? ` (${escapeHtml(r.principio_activo)})` : ''}`
      );
    if (r.dosis) partes.push(`${Number(r.dosis).toLocaleString('es-AR')} ${escapeHtml(r.unidad_dosis || '')}`);
    if (r.cantidad) partes.push(`${Number(r.cantidad).toLocaleString('es-AR')} ${escapeHtml(r.unidad_cantidad || '')}`);
    if (r.cantidad_insumo)
      partes.push(
        `${Number(r.cantidad_insumo).toLocaleString('es-AR')} ${escapeHtml((insumos.find(i => i.id === r.insumo_id) || {}).unidad || '')} del stock`
      );
    if (r.motivo) partes.push(`para ${escapeHtml(r.motivo)}`);
    if (r.carencia_dias != null) partes.push(`carencia ${r.carencia_dias} días`);
    if (r.operador) partes.push(escapeHtml(r.operador));
    return partes.join(' · ');
  }
  function renderRegistros() {
    const cont = $('lista-registros');
    const fc = valor('f-cuartel');
    const ft = valor('f-tipo');
    const lista = registros.filter(r => (!fc || String(r.lote_id) === fc) && (!ft || r.tipo === ft));
    if (!lista.length) {
      cont.innerHTML =
        '<div class="empty-state"><div class="empty-state-icon"><span class="ico" data-icon="clipboard"></span></div><p class="empty-state-title">Sin registros</p><p class="empty-state-desc">Lo que cargues acá es la evidencia que pide el auditor.</p></div>';
      return;
    }
    cont.innerHTML = lista
      .map(
        r => `
      <div class="registro">
        <div>
          <p class="tipo">${TIPOS[r.tipo]} · ${AT.formatDate(r.fecha)} · ${escapeHtml(AT.getNombreLote(r.lote_id))}</p>
          <p>${detalle(r) || '<span class="form-hint">Sin detalle</span>'}</p>
          ${r.observaciones ? `<p class="form-hint">${escapeHtml(r.observaciones)}</p>` : ''}
        </div>
        ${r.riego_id ? '<a class="form-hint" href="riego.html">De Riego</a>' : `<button type="button" class="btn-icono" data-borrar="${r.id}" aria-label="Borrar registro">${AgroIcons.svg('trash')}</button>`}
      </div>`
      )
      .join('');
    cont.querySelectorAll('[data-borrar]').forEach(b =>
      b.addEventListener('click', () =>
        AT.confirmDialog('¿Borrar este registro del cuaderno?', async () => {
          try {
            await AgroAPI.borrarRegistroCampo(b.dataset.borrar);
            await Promise.all([cargarRegistros(), cargarCarencias(), cargarInsumos()]);
            document.dispatchEvent(new CustomEvent('agrotech:stock-cambio', { detail: { desde: 'cuaderno' } }));
          } catch (err) {
            AT.toast(err.message, 'error');
          }
        })
      )
    );
  }
  ['f-cuartel', 'f-tipo'].forEach(id => $(id).addEventListener('change', renderRegistros));
  async function cargarRegistros() {
    try {
      registros = await AgroAPI.getCuaderno();
      renderRegistros();
    } catch (err) {
      $('lista-registros').innerHTML =
        `<div class="empty-state">No se pudo cargar el cuaderno: ${escapeHtml(err.message)}</div>`;
    }
  }
  async function cargarCarencias() {
    try {
      const carencias = await AgroAPI.getCarencias();
      $('carencias').innerHTML = carencias.length
        ? `
        <div class="alert alert-warning" style="margin-bottom:16px;">
          <span class="alert-icon"><span class="ico" data-icon="alert-triangle"></span></span>
          <div class="alert-content"><h4>Cuarteles en carencia: no cosechar</h4>
            <p>${carencias.map(c => `${escapeHtml(c.cuartel)}: hasta el ${AT.formatDate(c.cosecha_desde)} (${escapeHtml(c.producto)})`).join('<br>')}</p></div>
        </div>`
        : '';
    } catch {
      $('carencias').innerHTML = '';
    }
  }

  // PDF del cuaderno (con los filtros aplicados) para mostrarle al auditor.
  $('btn-pdf-cuaderno').addEventListener('click', () => {
    const fc = valor('f-cuartel');
    const ft = valor('f-tipo');
    const lista = registros
      .filter(r => (!fc || String(r.lote_id) === fc) && (!ft || r.tipo === ft))
      .slice()
      .reverse();
    if (!lista.length) return AT.toast('No hay registros para descargar', 'error');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape' });
    const productor = AgroAPI.getProductor() || {};
    doc.setFontSize(14).text('Cuaderno de campo', 14, 15);
    doc
      .setFontSize(9)
      .text(
        `${productor.nombre || ''} · ${AT.getFincaActualNombre()} · ${fc ? AT.getNombreLote(fc) : 'todos los cuarteles'} · emitido el ${AT.formatDate(hoy)}`,
        14,
        21
      );
    doc.autoTable({
      startY: 26,
      head: [
        [
          'Fecha',
          'Cuartel',
          'Tipo',
          'Producto / labor',
          'Principio activo',
          'Dosis / cantidad',
          'Motivo',
          'Carencia',
          'Responsable',
          'Observaciones'
        ]
      ],
      body: lista.map(r => [
        AT.formatDate(r.fecha),
        AT.getNombreLote(r.lote_id),
        TIPOS[r.tipo],
        r.tipo === 'analisis' ? textoAnalisis(r) : r.producto || '',
        r.principio_activo || '',
        r.dosis
          ? `${Number(r.dosis).toLocaleString('es-AR')} ${r.unidad_dosis || ''}`
          : r.cantidad
            ? `${Number(r.cantidad).toLocaleString('es-AR')} ${r.unidad_cantidad || ''}`
            : '',
        r.motivo || '',
        r.carencia_dias != null ? `${r.carencia_dias} días` : '',
        r.operador || '',
        [r.observaciones, r.documento_url].filter(Boolean).join(' · ')
      ]),
      styles: { fontSize: 7 },
      headStyles: { fillColor: [63, 98, 18] }
    });
    doc.save(`cuaderno-de-campo-${hoy}.pdf`);
  });

  // ================= CERTIFICACIONES =================
  let plantillas = [];
  let certificaciones = [];
  let editando = null; // id de la certificación que se edita, o null para una nueva

  function abrirFormCert(c) {
    editando = c ? c.id : null;
    const f = $('form-cert');
    f.style.display = 'block';
    $('c-tipo').disabled = !!c;
    const poner = (id, v) => ($(id).value = v || '');
    $('c-tipo').value = c ? c.tipo : 'globalgap';
    poner('c-nombre', c ? c.nombre : '');
    poner('c-certificador', c && c.certificador);
    poner('c-numero', c && c.numero);
    poner('c-alcance', c && c.alcance);
    poner('c-emision', c && c.fecha_emision && String(c.fecha_emision).slice(0, 10));
    poner('c-vencimiento', c && c.vencimiento && String(c.vencimiento).slice(0, 10));
    poner('c-auditoria', c && c.proxima_auditoria && String(c.proxima_auditoria).slice(0, 10));
    $('c-estado').value = c ? c.estado : 'en_tramite';
    poner('c-documento', c && c.documento_url);
    $('c-publica').checked = !!(c && c.publica);
    poner('c-notas', c && c.notas);
    avisoPlantilla();
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function avisoPlantilla() {
    const p = plantillas.find(x => x.tipo === $('c-tipo').value);
    $('c-aviso-plantilla').textContent =
      editando || !p ? '' : p.requisitos ? `Se carga un checklist de ${p.requisitos} requisitos. ${p.aviso}` : p.aviso;
    if (!editando && p && !valor('c-nombre')) $('c-nombre').placeholder = p.nombre;
  }
  $('c-tipo').addEventListener('change', avisoPlantilla);
  $('btn-nueva-cert').addEventListener('click', () => abrirFormCert(null));
  $('form-cert').addEventListener('submit', async e => {
    e.preventDefault();
    const datos = {
      nombre: valor('c-nombre') || undefined,
      certificador: valor('c-certificador'),
      numero: valor('c-numero'),
      alcance: valor('c-alcance'),
      fechaEmision: valor('c-emision') || null,
      vencimiento: valor('c-vencimiento') || null,
      proximaAuditoria: valor('c-auditoria') || null,
      estado: valor('c-estado'),
      documentoUrl: valor('c-documento'),
      publica: $('c-publica').checked,
      notas: valor('c-notas')
    };
    try {
      if (editando) await AgroAPI.editarCertificacion(editando, datos);
      else await AgroAPI.crearCertificacion({ ...datos, tipo: valor('c-tipo') });
      $('form-cert').style.display = 'none';
      AT.toast(editando ? 'Certificación actualizada' : 'Certificación agregada con su checklist');
      await cargarCertificaciones();
    } catch (err) {
      AT.toast(err.message, 'error');
    }
  });

  const NOMBRE_EVIDENCIA = {
    aplicacion: 'aplicaciones',
    fertilizacion: 'fertilizaciones',
    riego: 'riegos',
    cosecha: 'cosechas',
    analisis_suelo: 'análisis de suelo',
    analisis_agua: 'análisis de agua',
    analisis_foliar: 'análisis foliares',
    analisis_residuos: 'análisis de residuos'
  };
  const UNA_EVIDENCIA = {
    aplicacion: 'aplicación',
    fertilizacion: 'fertilización',
    riego: 'riego',
    cosecha: 'cosecha',
    analisis_suelo: 'análisis de suelo',
    analisis_agua: 'análisis de agua',
    analisis_foliar: 'análisis foliar',
    analisis_residuos: 'análisis de residuos'
  };
  function tarjetaCert(c) {
    const div = document.createElement('div');
    div.className = 'ficha';
    const [estadoTxt, estadoClase] = ESTADOS[c.estado];
    const fechaAviso = (f, que) => {
      if (!f) return '';
      const d = dias(f);
      const color = d < 0 ? 'var(--danger-500)' : d <= 60 ? 'var(--warning-600)' : 'inherit';
      return `<p class="form-hint" style="color:${color};">${que} ${AT.formatDate(f)}${d >= 0 ? ` (en ${d} días)` : ' (ya pasó)'}</p>`;
    };
    const areas = [...new Set(c.requisitos.map(r => r.area || 'General'))];
    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
        <div>
          <p style="font-size:0.9375rem;font-weight:600;">${escapeHtml(c.nombre)}</p>
          <p class="form-hint">${[c.certificador, c.numero && 'N.º ' + c.numero, c.alcance].filter(Boolean).map(escapeHtml).join(' · ') || 'Sin certificadora cargada'}</p>
          ${fechaAviso(c.vencimiento, 'Vence el')}
          ${fechaAviso(c.proxima_auditoria, 'Auditoría el')}
        </div>
        <span class="status-badge ${estadoClase}">${estadoTxt}</span>
      </div>
      ${
        c.cumplimiento !== null
          ? `<div class="barra" aria-label="Cumplimiento"><div style="width:${c.cumplimiento}%;"></div></div>
        <p class="form-hint">${c.cumplimiento}% del checklist cumplido (${c.requisitos.filter(r => r.cumplido).length} de ${c.requisitos.length})${c.publica ? ' · se muestra en tu vitrina' : ''}</p>`
          : ''
      }
      <div class="acciones">
        <button type="button" class="btn btn-sm btn-primary" data-accion="checklist"><span class="ico" data-icon="check-circle"></span> Checklist</button>
        <button type="button" class="btn btn-sm btn-ghost" data-accion="editar"><span class="ico" data-icon="pencil"></span> Editar</button>
        <a class="btn btn-sm btn-ghost" href="documentos.html?vinculo=certificacion-${c.id}"><span class="ico" data-icon="file-text"></span> Documentos</a>
        ${c.documento_url ? `<a class="btn btn-sm btn-ghost" href="${escapeHtml(c.documento_url)}" target="_blank" rel="noopener"><span class="ico" data-icon="file-text"></span> Ver enlace</a>` : ''}
        <button type="button" class="btn btn-sm btn-ghost" data-accion="borrar" aria-label="Borrar"><span class="ico" data-icon="trash"></span></button>
      </div>
      <div data-checklist style="display:none;margin-top:10px;">
        ${areas
          .map(
            area => `
          <p class="form-label" style="margin:10px 0 2px;">${escapeHtml(area)}</p>
          ${c.requisitos
            .filter(r => (r.area || 'General') === area)
            .map(
              r => `
            <div class="requisito">
              <input type="checkbox" data-cumplido="${r.id}" ${r.cumplido ? 'checked' : ''} aria-label="Cumplido">
              <div style="flex:1;">
                <p>${escapeHtml(r.texto)}</p>
                ${r.registros ? `<p class="evidencia ${r.registros.registros ? 'ok' : 'falta'}">${r.registros.registros ? `${r.registros.registros} ${r.registros.registros === 1 ? UNA_EVIDENCIA[r.evidencia] : NOMBRE_EVIDENCIA[r.evidencia]} en el cuaderno en los últimos 12 meses (el último, ${AT.formatDate(r.registros.ultimo)})` : `Sin ${NOMBRE_EVIDENCIA[r.evidencia]} en el cuaderno en los últimos 12 meses`}</p>` : ''}
                <input class="form-input" data-nota="${r.id}" maxlength="300" placeholder="Nota o evidencia" value="${escapeHtml(r.nota || '')}" style="margin-top:4px;padding:6px 8px;font-size:0.8125rem;">
              </div>
              <button type="button" class="btn-icono" data-quitar="${r.id}" aria-label="Quitar requisito">${AgroIcons.svg('x')}</button>
            </div>`
            )
            .join('')}`
          )
          .join('')}
        <div class="acciones">
          <input class="form-input" data-nuevo maxlength="300" placeholder="Agregar un requisito de tu certificadora" style="flex:3 1 200px;">
          <button type="button" class="btn btn-sm btn-ghost" data-accion="agregar"><span class="ico" data-icon="plus"></span> Agregar</button>
        </div>
      </div>`;
    const recargar = () => cargarCertificaciones(c.id);
    const intentar =
      f =>
      async (...a) => {
        try {
          await f(...a);
        } catch (err) {
          AT.toast(err.message, 'error');
        }
      };
    div.querySelector('[data-accion="checklist"]').addEventListener('click', () => {
      const l = div.querySelector('[data-checklist]');
      l.style.display = l.style.display === 'none' ? 'block' : 'none';
    });
    div.querySelector('[data-accion="editar"]').addEventListener('click', () => abrirFormCert(c));
    div.querySelector('[data-accion="borrar"]').addEventListener('click', () =>
      AT.confirmDialog(
        `¿Borrar ${escapeHtml(c.nombre)} y su checklist?`,
        intentar(async () => {
          await AgroAPI.borrarCertificacion(c.id);
          await cargarCertificaciones();
        })
      )
    );
    div.querySelectorAll('[data-cumplido]').forEach(cb =>
      cb.addEventListener(
        'change',
        intentar(async () => {
          await AgroAPI.editarRequisito(c.id, cb.dataset.cumplido, { cumplido: cb.checked });
          await recargar();
        })
      )
    );
    div.querySelectorAll('[data-nota]').forEach(inp =>
      inp.addEventListener(
        'change',
        intentar(async () => {
          await AgroAPI.editarRequisito(c.id, inp.dataset.nota, { nota: inp.value });
          AT.toast('Nota guardada');
        })
      )
    );
    div.querySelectorAll('[data-quitar]').forEach(b =>
      b.addEventListener(
        'click',
        intentar(async () => {
          await AgroAPI.quitarRequisito(c.id, b.dataset.quitar);
          await recargar();
        })
      )
    );
    div.querySelector('[data-accion="agregar"]').addEventListener(
      'click',
      intentar(async () => {
        const texto = div.querySelector('[data-nuevo]').value.trim();
        if (!texto) return AT.toast('Escribí el requisito', 'error');
        await AgroAPI.agregarRequisito(c.id, { texto, area: 'De mi certificadora' });
        await recargar();
      })
    );
    return div;
  }
  // `abierta`: id de la certificación cuyo checklist queda abierto al volver a dibujar.
  async function cargarCertificaciones(abierta) {
    const cont = $('lista-cert');
    try {
      certificaciones = await AgroAPI.getCertificaciones();
    } catch (err) {
      cont.innerHTML = `<div class="empty-state">No se pudieron cargar las certificaciones: ${escapeHtml(err.message)}</div>`;
      return;
    }
    cont.innerHTML = '';
    if (!certificaciones.length) {
      cont.innerHTML =
        '<div class="empty-state"><div class="empty-state-icon"><span class="ico" data-icon="check-circle"></span></div><p class="empty-state-title">Sin certificaciones</p><p class="empty-state-desc">Agregá las que tenés o las que estás tramitando (BPA, GlobalG.A.P., orgánica…).</p></div>';
      return;
    }
    certificaciones.forEach(c => {
      const t = tarjetaCert(c);
      if (c.id === abierta) t.querySelector('[data-checklist]').style.display = 'block';
      cont.appendChild(t);
    });
  }

  try {
    plantillas = await AgroAPI.getPlantillasCertificacion();
    $('c-tipo').innerHTML = plantillas.map(p => `<option value="${p.tipo}">${escapeHtml(p.nombre)}</option>`).join('');
  } catch (err) {
    AT.toast(err.message, 'error');
  }
  await cargarInsumos();
  await Promise.all([cargarRegistros(), cargarCarencias(), cargarCertificaciones()]);
});
