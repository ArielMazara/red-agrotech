document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  const ESTADOS = {
    cargado: { texto: 'Falta el DTV-e', clase: 'status-warn' },
    dtv_registrado: { texto: 'Con DTV-e', clase: 'status-ok' },
    entregado: { texto: 'Entregado', clase: 'status-ok' },
    anulado: { texto: 'Anulado', clase: 'status-danger' }
  };
  const hoy = new Date().toLocaleDateString('sv');
  let envios = [];
  let talonario = null; // estado del talonario (GET /remitos/talonario)
  let remitoDeEnvio = {}; // envioId → remito vigente
  const IVA = { responsable_inscripto: 'Responsable inscripto', monotributo: 'Monotributo', exento: 'Exento' };
  const nroRemito = d => `${String(d.puntoVenta).padStart(5, '0')}-${String(d.numero).padStart(8, '0')}`;

  const kg = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 }) + ' kg';
  const cuit = c => (c ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : '');
  const valor = id => document.getElementById(id).value.trim();

  await AT.ready;

  // Formulario: cuarteles activos y fecha de hoy. Al elegir cuartel se propone su cultivo.
  const selectLote = document.getElementById('envio-lote');
  const lotes = AT.getLotes();
  selectLote.innerHTML = lotes.map(l => `<option value="${l.id}">${escapeHtml(l.nombre)}</option>`).join('');
  document.getElementById('envio-fecha').value = hoy;
  function proponerProducto() {
    const lote = lotes.find(l => String(l.id) === selectLote.value);
    const producto = document.getElementById('envio-producto');
    if (lote && lote.cultivo && !producto.dataset.tocado) producto.value = lote.cultivo;
  }
  selectLote.addEventListener('change', proponerProducto);

  // Si el cuartel tiene una aplicación dentro del período de carencia (cuaderno de campo), no se
  // puede cosechar todavía: se avisa antes de cargar el envío.
  let carencias = [];
  function avisarCarencia() {
    const c = carencias.find(x => String(x.lote_id) === selectLote.value);
    document.getElementById('aviso-carencia').textContent = c
      ? `Ojo: este cuartel está en carencia hasta el ${AT.formatDate(c.cosecha_desde)} por ${c.producto}. No se puede cosechar todavía.`
      : '';
  }
  selectLote.addEventListener('change', avisarCarencia);
  AgroAPI.getCarencias()
    .then(r => {
      carencias = r;
      avisarCarencia();
    })
    .catch(() => {});
  document.getElementById('envio-producto').addEventListener('input', e => (e.target.dataset.tocado = '1'));
  proponerProducto();

  document.getElementById('form-envio').addEventListener('submit', async e => {
    e.preventDefault();
    if (!selectLote.value) return AT.toast('Primero creá un cuartel desde Inicio', 'error');
    if (!(Number(valor('envio-kg')) > 0)) return AT.toast('Ingresá los kg estimados', 'error');
    if (!valor('envio-destino')) return AT.toast('Ingresá la fábrica o bodega', 'error');
    const btn = document.getElementById('btn-cargar');
    btn.disabled = true;
    try {
      await AgroAPI.crearEnvio({
        loteId: Number(selectLote.value),
        fecha: valor('envio-fecha'),
        producto: valor('envio-producto'),
        kg: Number(valor('envio-kg')),
        bins: Number(valor('envio-bins') || 0),
        tipoBinId: valor('envio-tipo-bin') ? Number(valor('envio-tipo-bin')) : undefined,
        destinoNombre: valor('envio-destino'),
        destinoCuit: valor('envio-destino-cuit'),
        transportistaNombre: valor('envio-transportista'),
        transportistaCuit: valor('envio-transportista-cuit'),
        chofer: valor('envio-chofer'),
        patenteCamion: valor('envio-patente'),
        patenteAcoplado: valor('envio-acoplado'),
        observaciones: valor('envio-obs')
      });
      AT.toast('Envío cargado. Ahora emití el DTV-e en ARCA y registralo.');
      ['envio-kg', 'envio-bins', 'envio-obs'].forEach(id => (document.getElementById(id).value = ''));
      await cargarEnvios();
    } catch (err) {
      AT.toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // Lo que hay que copiar en ARCA para emitir el DTV-e de este envío.
  function fichaDtv(e) {
    return [
      `Fecha de salida: ${AT.formatDate(e.fecha)}`,
      `Origen: ${AT.getNombreLote(e.lote_id)}`,
      `Producto: ${e.producto || '-'}`,
      `Cantidad: ${kg(e.kg)}${e.bins ? ` en ${e.bins} bins` : ''}`,
      `Destino: ${e.destino_nombre}${e.destino_cuit ? ` (CUIT ${cuit(e.destino_cuit)})` : ''}`,
      `Transportista: ${e.transportista_nombre || '-'}${e.transportista_cuit ? ` (CUIT ${cuit(e.transportista_cuit)})` : ''}`,
      `Chofer: ${e.chofer || '-'}`,
      `Patentes: ${e.patente_camion || '-'}${e.patente_acoplado ? ` / acoplado ${e.patente_acoplado}` : ''}`
    ].join('\n');
  }

  // Remito R del envío: emitir (si hay CAI y DTV-e), o descargar y anular el vigente.
  function bloqueRemito(e) {
    const remito = remitoDeEnvio[e.id];
    if (remito) {
      return `
        <div class="envio-acciones" style="align-items:center;">
          <p style="flex:1 1 100%;font-size:0.875rem;font-weight:600;"><span class="ico" data-icon="file-text"></span> Remito R ${nroRemito(remito.datos)} · ${AT.formatDate(remito.datos.fecha)}</p>
          <button type="button" class="btn btn-sm btn-primary" data-accion="pdf"><span class="ico" data-icon="download"></span> Descargar PDF</button>
          <button type="button" class="btn btn-sm btn-ghost" data-abrir="anular-remito"><span class="ico" data-icon="x-circle"></span> Anular remito</button>
        </div>
        <div class="envio-form-inline" data-form="anular-remito">
          <p class="form-hint">El número ${nroRemito(remito.datos)} queda usado. Para corregirlo, anulalo y emití uno nuevo.</p>
          <input class="form-input" data-campo="motivoRemito" maxlength="200" placeholder="Motivo (opcional)">
          <button type="button" class="btn btn-sm btn-danger" data-accion="anularRemito">Anular remito</button>
        </div>`;
    }
    if (!['dtv_registrado', 'entregado'].includes(e.estado) || !talonario?.talonario) return '';
    const bloqueado = talonario.restantes === 0 || talonario.diasParaVencer < 0;
    return `
      <div class="envio-acciones">
        <button type="button" class="btn btn-sm btn-ghost" data-abrir="remito" ${bloqueado ? 'disabled' : ''}><span class="ico" data-icon="file-text"></span> Emitir remito R</button>
      </div>
      <div class="envio-form-inline" data-form="remito">
        <p class="form-hint">Se emite con el número ${String(talonario.talonario.punto_venta).padStart(5, '0')}-${String(talonario.proximoNumero).padStart(8, '0')} y la fecha de hoy. Completá los datos del destino que pide el remito.</p>
        <input class="form-input" data-campo="destinoDomicilio" maxlength="160" placeholder="Domicilio de ${escapeHtml(e.destino_nombre)}">
        <select class="form-select" data-campo="destinoCondicionIva" aria-label="Condición frente al IVA del destino">
          <option value="responsable_inscripto">Destino: responsable inscripto</option>
          <option value="monotributo">Destino: monotributo</option>
          <option value="exento">Destino: exento</option>
        </select>
        <button type="button" class="btn btn-sm btn-primary" data-accion="remito">Emitir y descargar el PDF</button>
      </div>`;
  }

  function tarjeta(e) {
    const estado = ESTADOS[e.estado];
    const dtvVencido = e.estado === 'dtv_registrado' && String(e.dtv_vencimiento).slice(0, 10) < hoy;
    const faltaTransporte = !e.patente_camion || !e.chofer;
    let diferencia = '';
    if (e.kg_balanza) {
      const pct = ((Number(e.kg_balanza) - Number(e.kg)) / Number(e.kg)) * 100;
      const color = Math.abs(pct) > 5 ? 'var(--danger-500)' : 'var(--success-500)';
      diferencia = `<span style="color:${color};">${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%</span>`;
    }

    const div = document.createElement('div');
    div.className = 'card';
    div.style.marginBottom = '10px';
    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div>
          <p style="font-size:0.9375rem;font-weight:600;">${escapeHtml(e.destino_nombre)}</p>
          <p style="font-size:0.8125rem;color:var(--text-muted);">${AT.formatDate(e.fecha)} · ${escapeHtml(AT.getNombreLote(e.lote_id))}${e.producto ? ' · ' + escapeHtml(e.producto) : ''}</p>
        </div>
        <span class="status-badge ${dtvVencido ? 'status-danger' : estado.clase}">${dtvVencido ? 'DTV-e vencido' : estado.texto}</span>
      </div>
      <dl class="envio-datos">
        <dt>Kg estimados</dt><dd>${kg(e.kg)}${e.bins ? ` · ${e.bins} bins` : ''}</dd>
        ${e.kg_balanza ? `<dt>Kg en balanza</dt><dd>${kg(e.kg_balanza)} ${diferencia}</dd>` : ''}
        ${e.patente_camion ? `<dt>Camión</dt><dd>${escapeHtml(e.patente_camion)}${e.patente_acoplado ? ' / ' + escapeHtml(e.patente_acoplado) : ''}</dd>` : ''}
        ${e.chofer ? `<dt>Chofer</dt><dd>${escapeHtml(e.chofer)}</dd>` : ''}
        ${e.dtv_numero ? `<dt>DTV-e</dt><dd>N.º ${escapeHtml(e.dtv_numero)} · vence ${AT.formatDate(e.dtv_vencimiento)}</dd>` : ''}
        ${e.anulado_motivo ? `<dt>Motivo</dt><dd>${escapeHtml(e.anulado_motivo)}</dd>` : ''}
      </dl>
      ${e.estado === 'cargado' && faltaTransporte ? `<p class="form-hint" style="color:var(--warning-600);margin-top:8px;">Faltan datos del transporte (chofer y patente): el DTV-e los pide.</p>` : ''}
      ${
        ['cargado', 'dtv_registrado'].includes(e.estado)
          ? `
        <div class="envio-acciones">
          ${
            e.estado === 'cargado'
              ? `
            <button type="button" class="btn btn-sm btn-ghost" data-abrir="ficha"><span class="ico" data-icon="file-text"></span> Ficha para el DTV-e</button>
            <button type="button" class="btn btn-sm btn-primary" data-abrir="dtv"><span class="ico" data-icon="check"></span> Registrar DTV-e</button>
          `
              : `
            <button type="button" class="btn btn-sm btn-primary" data-abrir="entregar"><span class="ico" data-icon="check-circle"></span> Marcar entregado</button>
            <button type="button" class="btn btn-sm btn-ghost" data-abrir="dtv"><span class="ico" data-icon="pencil"></span> Corregir DTV-e</button>
            <a class="btn btn-sm btn-ghost" href="gps.html#envios">${e.gps_salida ? 'Ver en el GPS' : 'Seguir por GPS'}</a>
          `
          }
          <button type="button" class="btn btn-sm btn-ghost" data-abrir="anular"><span class="ico" data-icon="x-circle"></span> Anular</button>
        </div>
        <div class="envio-form-inline" data-form="ficha">
          <div class="ficha-dtv">${escapeHtml(fichaDtv(e))}</div>
          <button type="button" class="btn btn-sm btn-ghost" data-accion="copiar"><span class="ico" data-icon="clipboard"></span> Copiar ficha</button>
        </div>
        <div class="envio-form-inline" data-form="dtv">
          <input class="form-input" data-campo="numero" maxlength="40" placeholder="Número de DTV-e" value="${escapeHtml(e.dtv_numero || '')}">
          <input type="date" class="form-input" data-campo="vencimiento" aria-label="Vencimiento del DTV-e" value="${e.dtv_vencimiento ? String(e.dtv_vencimiento).slice(0, 10) : ''}">
          <button type="button" class="btn btn-sm btn-primary" data-accion="dtv">Guardar DTV-e</button>
        </div>
        <div class="envio-form-inline" data-form="entregar">
          <input type="number" class="form-input" data-campo="kgBalanza" min="1" step="1" placeholder="Kg del ticket de balanza">
          <button type="button" class="btn btn-sm btn-primary" data-accion="entregar">Confirmar llegada</button>
        </div>
        <div class="envio-form-inline" data-form="anular">
          <input class="form-input" data-campo="motivo" maxlength="200" placeholder="Motivo (opcional)">
          <button type="button" class="btn btn-sm btn-danger" data-accion="anular">Anular envío</button>
        </div>
      `
          : ''
      }
      <a class="btn btn-sm btn-ghost" style="margin-top:10px;" href="documentos.html?vinculo=envio-${e.id}"><span class="ico" data-icon="file-text"></span> Documentos</a>
      ${bloqueRemito(e)}
    `;

    div.querySelectorAll('[data-abrir]').forEach(boton =>
      boton.addEventListener('click', () => {
        div
          .querySelectorAll('.envio-form-inline')
          .forEach(f =>
            f.classList.toggle('abierto', f.dataset.form === boton.dataset.abrir && !f.classList.contains('abierto'))
          );
      })
    );
    const campo = nombre => div.querySelector(`[data-campo="${nombre}"]`).value.trim();
    const acciones = {
      copiar: async () => {
        await navigator.clipboard.writeText(fichaDtv(e));
        AT.toast('Ficha copiada: pegala en ARCA al emitir el DTV-e');
      },
      dtv: async () => {
        if (!campo('numero') || !campo('vencimiento')) return AT.toast('Completá número y vencimiento', 'error');
        await AgroAPI.registrarDtv(e.id, { numero: campo('numero'), vencimiento: campo('vencimiento') });
        AT.toast('DTV-e registrado');
        await cargarEnvios();
      },
      entregar: async () => {
        if (!(Number(campo('kgBalanza')) > 0)) return AT.toast('Ingresá los kg del ticket', 'error');
        await AgroAPI.entregarEnvio(e.id, { kgBalanza: Number(campo('kgBalanza')) });
        AT.toast('Llegada registrada');
        await cargarEnvios();
      },
      anular: async () => {
        await AgroAPI.anularEnvio(e.id, { motivo: campo('motivo') });
        AT.toast('Envío anulado. Queda en el historial.');
        await cargarEnvios();
      },
      remito: async () => {
        if (!campo('destinoDomicilio')) return AT.toast('Completá el domicilio del destino', 'error');
        const remito = await AgroAPI.emitirRemito({
          envioId: e.id,
          destinoDomicilio: campo('destinoDomicilio'),
          destinoCondicionIva: campo('destinoCondicionIva')
        });
        pdfRemito(remito);
        AT.toast(`Remito ${nroRemito(remito.datos)} emitido. Imprimí el original y el duplicado.`);
        await cargarEnvios();
      },
      pdf: async () => pdfRemito(remitoDeEnvio[e.id]),
      anularRemito: async () => {
        await AgroAPI.anularRemito(remitoDeEnvio[e.id].id, { motivo: campo('motivoRemito') });
        AT.toast('Remito anulado. El número queda registrado como usado.');
        await cargarEnvios();
      }
    };
    div.querySelectorAll('[data-accion]').forEach(boton =>
      boton.addEventListener('click', async () => {
        try {
          await acciones[boton.dataset.accion]();
        } catch (err) {
          AT.toast(err.message, 'error');
        }
      })
    );
    return div;
  }

  // PDF del remito R (A4): una hoja para el original y otra para el duplicado, con los datos tal
  // como quedaron guardados al emitirlo.
  function pdfRemito(remito) {
    const d = remito.datos;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const cuitTxt = c => (c ? cuit(c) : '-');
    ['ORIGINAL', 'DUPLICADO'].forEach((copia, i) => {
      if (i) doc.addPage();
      doc.setLineWidth(0.3);
      doc.rect(10, 10, 190, 52);
      doc.line(105, 26, 105, 56);
      // Letra R en el centro, con el código del comprobante
      doc.rect(96, 10, 18, 16);
      doc.setFont('helvetica', 'bold').setFontSize(22).text('R', 105, 21, { align: 'center' });
      doc.setFontSize(6).text('COD. 91', 105, 24.5, { align: 'center' });
      doc.setFontSize(9).text(copia, 198, 8, { align: 'right' });
      // Emisor
      doc.setFontSize(11).text(d.emisor.razonSocial, 14, 18, { maxWidth: 78 });
      doc.setFont('helvetica', 'normal').setFontSize(8);
      doc.text(d.emisor.domicilio, 14, 32, { maxWidth: 86 });
      doc.text(`Condición frente al IVA: ${IVA[d.emisor.condicionIva] || d.emisor.condicionIva}`, 14, 44);
      // Comprobante
      doc.setFont('helvetica', 'bold').setFontSize(13).text('REMITO', 118, 18);
      doc.setFontSize(10).text(`N.º ${nroRemito(d)}`, 118, 32);
      doc
        .setFont('helvetica', 'normal')
        .setFontSize(9)
        .text(`Fecha: ${AT.formatDate(d.fecha)}`, 118, 38);
      doc.setFontSize(8);
      doc.text(`CUIT: ${cuitTxt(d.emisor.cuit)}`, 118, 45);
      doc.text(`Ingresos Brutos: ${d.emisor.iibb || '-'}`, 118, 50);
      doc.text(
        `Inicio de actividades: ${d.emisor.inicioActividades ? AT.formatDate(d.emisor.inicioActividades) : '-'}`,
        118,
        55
      );
      doc.setFontSize(7).text('DOCUMENTO NO VÁLIDO COMO FACTURA', 105, 60, { align: 'center' });
      // Destinatario y transporte
      doc.rect(10, 64, 190, 24);
      doc.setFont('helvetica', 'bold').setFontSize(8).text('DESTINATARIO', 14, 69);
      doc.setFont('helvetica', 'normal');
      doc.text(`Razón social: ${d.destino.nombre}`, 14, 74);
      doc.text(`CUIT: ${cuitTxt(d.destino.cuit)}`, 140, 74);
      doc.text(`Domicilio: ${d.destino.domicilio || '-'}`, 14, 79, { maxWidth: 120 });
      doc.text(`IVA: ${IVA[d.destino.condicionIva] || '-'}`, 140, 79);
      doc.rect(10, 90, 190, 20);
      doc.setFont('helvetica', 'bold').text('TRANSPORTE', 14, 95);
      doc.setFont('helvetica', 'normal');
      doc.text(`Transportista: ${d.transporte.nombre || '-'}`, 14, 100);
      doc.text(`CUIT: ${cuitTxt(d.transporte.cuit)}`, 140, 100);
      doc.text(`Chofer: ${d.transporte.chofer || '-'}`, 14, 105);
      doc.text(
        `Patentes: ${d.transporte.patenteCamion || '-'}${d.transporte.patenteAcoplado ? ' / ' + d.transporte.patenteAcoplado : ''}`,
        140,
        105
      );
      // Detalle
      const descripcion = `${d.detalle.producto || 'Materia prima'}${d.detalle.origen ? ` (origen: ${d.detalle.origen})` : ''}`;
      const filas = [[kg(d.detalle.kg).replace(' kg', ''), 'kg', descripcion]];
      if (d.detalle.bins) filas.push([String(d.detalle.bins), 'bins', d.detalle.binsDescripcion || 'Envases (bins)']);
      doc.autoTable({
        startY: 114,
        margin: { left: 10, right: 10 },
        head: [['Cantidad', 'Unidad', 'Descripción']],
        body: filas,
        styles: { fontSize: 9 },
        headStyles: { fillColor: [146, 64, 14] },
        columnStyles: { 0: { cellWidth: 30, halign: 'right' }, 1: { cellWidth: 22 } }
      });
      // Recibí conforme y CAI al pie
      doc.setFontSize(8);
      doc.line(120, 250, 195, 250);
      doc.text('Recibí conforme: firma, aclaración y DNI', 157.5, 254, { align: 'center' });
      doc.rect(10, 262, 190, 14);
      doc.setFont('helvetica', 'bold').setFontSize(10);
      doc.text(`C.A.I. N.º ${d.cai}`, 14, 271);
      doc.text(`Fecha de vencimiento: ${AT.formatDate(d.caiVencimiento)}`, 196, 271, { align: 'right' });
    });
    doc.save(`remito-R-${nroRemito(d)}.pdf`);
  }

  // Panel del talonario y avisos (CAI por vencer, pocos números).
  function renderTalonario() {
    const panel = document.getElementById('panel-talonario');
    const avisos = document.getElementById('avisos-remito');
    const t = talonario?.talonario;
    if (!t) {
      panel.innerHTML = `
        <p style="font-size:0.9375rem;font-weight:600;">Todavía no está activo</p>
        <p class="form-hint">El remito R se activa cuando cargues el CAI de autoimpresor que tramita el contador ante ARCA. Hasta entonces seguí usando el talonario de imprenta.</p>
        <button type="button" class="btn btn-sm btn-ghost btn-full" id="btn-abrir-talonario" style="margin-top:10px;"><span class="ico" data-icon="key"></span> Cargar el CAI</button>`;
      avisos.innerHTML = '';
    } else {
      panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div>
            <p style="font-size:0.9375rem;font-weight:600;">${escapeHtml(t.emisor_razon_social)}</p>
            <p class="form-hint">CAI ${escapeHtml(t.cai)} · vence ${AT.formatDate(t.cai_vencimiento)}</p>
          </div>
          <span class="status-badge ${talonario.avisos.length ? 'status-warn' : 'status-ok'}">Activo</span>
        </div>
        <dl class="envio-datos">
          <dt>Punto de venta</dt><dd>${String(t.punto_venta).padStart(5, '0')}</dd>
          <dt>Próximo número</dt><dd>${String(talonario.proximoNumero).padStart(8, '0')}</dd>
          <dt>Números disponibles</dt><dd>${talonario.restantes} de ${t.numero_hasta - t.numero_desde + 1}</dd>
        </dl>
        <p class="form-hint" style="margin-top:8px;">${escapeHtml(t.emisor_domicilio)} · CUIT ${cuit(t.emisor_cuit)}${t.emisor_iibb ? ' · IIBB ' + escapeHtml(t.emisor_iibb) : ''}</p>
        <div style="display:flex;gap:8px;margin-top:10px;">
          <button type="button" class="btn btn-sm btn-ghost" id="btn-editar-emisor" style="flex:1;"><span class="ico" data-icon="pencil"></span> Editar datos del emisor</button>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-abrir-talonario" style="flex:1;"><span class="ico" data-icon="key"></span> Cargar un CAI nuevo</button>
        </div>`;
      avisos.innerHTML = talonario.avisos.length
        ? `<div class="alert alert-warning" style="margin-top:16px;"><span class="alert-icon"><span class="ico" data-icon="alert-triangle"></span></span><div class="alert-content"><h4>Remito R</h4><p>${talonario.avisos.map(escapeHtml).join(' ')}</p></div></div>`
        : '';
    }
    document.getElementById('btn-abrir-talonario').addEventListener('click', () => abrirFormTalonario('cai'));
    const editar = document.getElementById('btn-editar-emisor');
    if (editar) editar.addEventListener('click', () => abrirFormTalonario('emisor'));
  }

  // modo 'cai': cargar un CAI nuevo (con el membrete). modo 'emisor': corregir solo el membrete.
  let modoTalonario = 'cai';
  function abrirFormTalonario(modo) {
    const form = document.getElementById('form-talonario');
    const yaAbierto = form.style.display !== 'none' && modoTalonario === modo;
    modoTalonario = modo;
    form.style.display = yaAbierto ? 'none' : 'block';
    document.getElementById('tal-campos-cai').style.display = modo === 'cai' ? '' : 'none';
    document.getElementById('btn-talonario-texto').textContent =
      modo === 'cai' ? 'Guardar y activar el remito' : 'Guardar datos del emisor';
    // Precargar el membrete actual (o el nombre del productor la primera vez)
    const t = talonario?.talonario;
    const poner = (id, v) => (document.getElementById(id).value = v || '');
    if (t) {
      poner('tal-razon', t.emisor_razon_social);
      poner('tal-cuit', cuit(t.emisor_cuit));
      poner('tal-domicilio', t.emisor_domicilio);
      poner('tal-iva', t.emisor_condicion_iva);
      poner('tal-iibb', t.emisor_iibb);
      poner('tal-inicio', t.emisor_inicio_actividades ? String(t.emisor_inicio_actividades).slice(0, 10) : '');
    } else if (!valor('tal-razon')) {
      poner('tal-razon', (AgroAPI.getProductor() || {}).nombre);
    }
    if (!yaAbierto) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  document.getElementById('form-talonario').addEventListener('submit', async ev => {
    ev.preventDefault();
    const n = id => Number(valor(id));
    const btn = document.getElementById('btn-talonario');
    btn.disabled = true;
    const membrete = {
      emisorRazonSocial: valor('tal-razon'),
      emisorCuit: valor('tal-cuit'),
      emisorDomicilio: valor('tal-domicilio'),
      emisorCondicionIva: valor('tal-iva'),
      emisorIibb: valor('tal-iibb'),
      emisorInicioActividades: valor('tal-inicio') || undefined
    };
    try {
      if (modoTalonario === 'emisor') {
        talonario = await AgroAPI.editarEmisor(membrete);
        document.getElementById('form-talonario').style.display = 'none';
        AT.toast('Datos del emisor guardados. Los próximos remitos salen con este membrete.');
        await cargarEnvios();
        return;
      }
      talonario = await AgroAPI.cargarTalonario({
        cai: valor('tal-cai'),
        caiVencimiento: valor('tal-vto'),
        puntoVenta: n('tal-pv'),
        numeroDesde: n('tal-desde'),
        numeroHasta: n('tal-hasta'),
        ...membrete
      });
      document.getElementById('form-talonario').style.display = 'none';
      AT.toast('Remito R activado. Ya podés emitirlo desde los envíos con DTV-e.');
      await cargarEnvios();
    } catch (err) {
      AT.toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  function render() {
    const lista = document.getElementById('lista-envios');
    const enCurso = envios.filter(e => ['cargado', 'dtv_registrado'].includes(e.estado));
    const entregados = envios.filter(e => e.estado === 'entregado');
    document.getElementById('stat-en-curso').textContent = enCurso.length;
    document.getElementById('stat-entregado').textContent = entregados.length
      ? `${kg(entregados.reduce((s, e) => s + Number(e.kg_balanza), 0))} entregados en ${entregados.length} envío(s)`
      : 'Todavía no hay entregas';

    lista.innerHTML = '';
    if (!envios.length) {
      lista.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon"><span class="ico" data-icon="truck"></span></div>
          <p class="empty-state-title">Sin envíos</p>
          <p class="empty-state-desc">Cargá tu primer envío con el formulario de arriba</p>
        </div>`;
      return;
    }
    envios.forEach(e => lista.appendChild(tarjeta(e)));
  }

  async function cargarEnvios() {
    try {
      const [lista, estadoTalonario, remitos] = await Promise.all([
        AgroAPI.getEnvios(),
        AgroAPI.getTalonario(),
        AgroAPI.getRemitos()
      ]);
      envios = lista;
      talonario = estadoTalonario;
      remitoDeEnvio = Object.fromEntries(remitos.filter(r => r.estado === 'emitido').map(r => [r.envio_id, r]));
      renderTalonario();
      render();
      // Los bins en comodato se recalculan con cada cambio de los envíos (envios-bins.js).
      document.dispatchEvent(new CustomEvent('agrotech:envios-cambio'));
    } catch (err) {
      document.getElementById('lista-envios').innerHTML =
        `<div class="empty-state"><span><span class="ico" data-icon="alert-triangle"></span></span>No se pudieron cargar los envíos: ${escapeHtml(err.message)}</div>`;
    }
  }

  await cargarEnvios();
});
