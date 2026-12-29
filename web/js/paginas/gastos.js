document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;
  const selectLote = document.getElementById('select-lote');
  let conceptoSeleccionado = 'Personal Efectivo';

  const lotes = AT.getLotes();
  lotes.forEach(lote => {
    const opt = document.createElement('option');
    opt.value = lote.id;
    opt.textContent = lote.nombre;
    selectLote.appendChild(opt);
  });

  const chips = document.querySelectorAll('.chip');
  chips.forEach(chip => {
    chip.addEventListener('click', function () {
      chips.forEach(c => c.classList.remove('active'));
      this.classList.add('active');
      conceptoSeleccionado = this.dataset.concepto;
    });
  });

  const radios = document.querySelectorAll('input[name="estado-pago"]');
  const labelFecha = document.getElementById('label-fecha');

  radios.forEach(r => {
    r.addEventListener('change', function () {
      const labels = document.querySelectorAll('.checkbox-custom');
      labels.forEach(l => l.classList.remove('checked'));
      if (this.checked) this.closest('.checkbox-custom').classList.add('checked');

      if (this.value === 'programado') {
        labelFecha.textContent = 'Fecha de Vencimiento';
        document.getElementById('input-fecha').setAttribute('required', 'required');
      } else {
        labelFecha.textContent = 'Fecha de Pago';
        document.getElementById('input-fecha').removeAttribute('required');
      }
      actualizarPreview();
    });
  });

  document.querySelector('input[value="pagado"]').closest('.checkbox-custom').classList.add('checked');

  const inputMonto = document.getElementById('input-monto');
  const previewSaldoActual = document.getElementById('preview-saldo-actual');
  const previewSaldoProy = document.getElementById('preview-saldo-proyectado');
  const previewImpacto = document.getElementById('preview-impacto');

  function actualizarPreview() {
    const saldoActual = AT.getSaldoNeto();
    const monto = parseFloat(inputMonto.value) || 0;
    const estado = document.querySelector('input[name="estado-pago"]:checked').value;

    previewSaldoActual.textContent = (saldoActual >= 0 ? '+' : '-') + AT.formatMoney(saldoActual);
    previewSaldoActual.style.color = saldoActual >= 0 ? 'var(--success-500)' : 'var(--danger-500)';

    if (estado === 'pagado' && monto > 0) {
      const proyectado = saldoActual - monto;
      previewSaldoProy.textContent = (proyectado >= 0 ? '+' : '-') + AT.formatMoney(proyectado);
      previewSaldoProy.style.color = proyectado >= 0 ? 'var(--success-500)' : 'var(--danger-500)';
      previewImpacto.textContent = `Impacto inmediato: -${AT.formatMoney(monto)}`;
    } else if (estado === 'programado' && monto > 0) {
      previewSaldoProy.textContent = (saldoActual >= 0 ? '+' : '-') + AT.formatMoney(saldoActual);
      previewSaldoProy.style.color = saldoActual >= 0 ? 'var(--success-500)' : 'var(--danger-500)';
      previewImpacto.textContent = `Agendado: -${AT.formatMoney(monto)} para fecha indicada`;
    } else {
      previewSaldoProy.textContent = '---';
      previewSaldoProy.style.color = 'var(--text-muted)';
      previewImpacto.textContent = '';
    }
  }

  inputMonto.addEventListener('input', actualizarPreview);
  actualizarPreview();

  document.getElementById('form-gasto').addEventListener('submit', async function (e) {
    e.preventDefault();
    const loteId = selectLote.value;
    const monto = parseFloat(inputMonto.value) || 0;
    const estado = document.querySelector('input[name="estado-pago"]:checked').value;
    const fecha = document.getElementById('input-fecha').value;

    if (!loteId) {
      AT.toast('Seleccioná un cuartel', 'error');
      return;
    }
    if (monto <= 0) {
      AT.toast('Ingresá un monto válido', 'error');
      return;
    }
    if (estado === 'programado' && !fecha) {
      AT.toast('Indicá la fecha de vencimiento', 'error');
      return;
    }

    try {
      const medio = estado === 'pagado' ? document.getElementById('input-medio').value : '';
      await AT.addGasto(loteId, conceptoSeleccionado, monto, estado, fecha, medio);
      AT.toast('Gasto registrado correctamente');
      setTimeout(() => (window.location.href = 'index.html'), 600);
    } catch (err) {
      AT.toast('No se pudo registrar el gasto: ' + err.message, 'error');
    }
  });

  // ===== Gastos cargados: editar y borrar =====
  const modalEditarGasto = document.getElementById('modal-editar-gasto');
  let gastoEditandoId = null;

  function renderGastosCargados() {
    const cont = document.getElementById('lista-gastos-cargados');
    const gastos = AT.getGastosLista().slice(0, 15);
    if (gastos.length === 0) {
      cont.innerHTML = '<p style="font-size:0.875rem;color:var(--text-secondary);">Todavía no cargaste gastos.</p>';
      return;
    }
    cont.innerHTML = gastos
      .map(
        g => `
      <div class="list-item" style="margin-bottom:8px;gap:8px;">
        <div style="flex:1;min-width:0;">
          <div class="list-item-name">${escapeHtml(g.concepto)}</div>
          <div style="font-size:0.8125rem;color:var(--text-muted);">${escapeHtml(AT.getNombreLote(g.loteId))} · ${g.estado === 'programado' ? 'Vence ' + AT.formatDate(g.fecha) : 'Liquidado'}${g.movimientoStockId ? ' · en Stock' : ''}</div>
        </div>
        <div class="list-item-value" style="margin-right:4px;">${AT.formatMoney(g.monto)}</div>
        <a class="btn btn-sm btn-secondary" href="documentos.html?vinculo=gasto-${g.id}" title="Documentos" aria-label="Documentos"><span class="ico" data-icon="file-text"></span></a>
        <button type="button" class="btn btn-sm btn-secondary" data-editar-gasto="${g.id}" title="Editar"><span class="ico" data-icon="pencil"></span></button>
        <button type="button" class="btn btn-sm btn-secondary" data-borrar-gasto="${g.id}" title="Borrar"><span class="ico" data-icon="trash"></span></button>
      </div>
    `
      )
      .join('');
  }

  function abrirEditorGasto(id) {
    const g = AT.getGastosLista().find(x => x.id === id);
    if (!g) return;
    gastoEditandoId = id;
    const select = document.getElementById('eg-lote');
    const opciones = AT.getLotes().map(l => ({ id: l.id, nombre: l.nombre }));
    if (!opciones.some(o => Number(o.id) === Number(g.loteId)))
      opciones.push({ id: g.loteId, nombre: AT.getNombreLote(g.loteId) + ' (archivado)' });
    select.innerHTML = opciones.map(o => `<option value="${o.id}">${escapeHtml(o.nombre)}</option>`).join('');
    select.value = g.loteId;
    document.getElementById('eg-concepto').value = g.concepto;
    document.getElementById('eg-monto').value = g.monto;
    document.getElementById('eg-estado').value = g.estado;
    const fecha = g.pagadoEn || g.fecha;
    document.getElementById('eg-fecha').value = fecha ? String(fecha).slice(0, 10) : '';
    document.getElementById('eg-medio').value = g.medioPago || '';
    mostrarSegunEstado();
    modalEditarGasto.classList.add('active');
  }

  document.getElementById('lista-gastos-cargados').addEventListener('click', e => {
    const editar = e.target.closest('[data-editar-gasto]');
    if (editar) {
      abrirEditorGasto(Number(editar.dataset.editarGasto));
      return;
    }
    const borrar = e.target.closest('[data-borrar-gasto]');
    if (borrar) {
      const id = Number(borrar.dataset.borrarGasto);
      AT.confirmDialog('Se borra este gasto y deja de contar en tu balance. No se puede deshacer.', async () => {
        try {
          await AT.eliminarGasto(id);
          AT.toast('Gasto borrado');
          renderGastosCargados();
        } catch (err) {
          AT.toast('No se pudo borrar: ' + err.message, 'error');
        }
      });
    }
  });

  function mostrarSegunEstado() {
    const pagado = document.getElementById('eg-estado').value === 'pagado';
    document.getElementById('eg-label-fecha').textContent = pagado ? 'Fecha de pago' : 'Fecha de vencimiento';
    document.getElementById('eg-grupo-medio').style.display = pagado ? '' : 'none';
  }
  document.getElementById('eg-estado').addEventListener('change', e => {
    mostrarSegunEstado();
    // Lo que estaba a pagar se paga hoy, salvo que se elija otra fecha.
    if (e.target.value === 'pagado') {
      document.getElementById('eg-fecha').value = new Date().toLocaleDateString('en-CA');
    }
  });

  document.getElementById('eg-cancelar').addEventListener('click', () => modalEditarGasto.classList.remove('active'));
  document.getElementById('eg-guardar').addEventListener('click', async () => {
    const monto = parseFloat(document.getElementById('eg-monto').value) || 0;
    const estado = document.getElementById('eg-estado').value;
    const fecha = document.getElementById('eg-fecha').value;
    if (monto <= 0) {
      AT.toast('Ingresá un monto válido', 'error');
      return;
    }
    if (estado === 'programado' && !fecha) {
      AT.toast('Indicá la fecha de vencimiento', 'error');
      return;
    }
    try {
      await AT.editarGasto(gastoEditandoId, {
        loteId: Number(document.getElementById('eg-lote').value),
        concepto: document.getElementById('eg-concepto').value,
        monto,
        estado,
        fecha: fecha || null,
        pagadoEn: estado === 'pagado' && fecha ? fecha : undefined,
        medioPago: document.getElementById('eg-medio').value || null
      });
      modalEditarGasto.classList.remove('active');
      AT.toast('Gasto actualizado');
      renderGastosCargados();
    } catch (err) {
      AT.toast('No se pudo guardar: ' + err.message, 'error');
    }
  });

  renderGastosCargados();

  // ===== Escaneo de factura con IA =====

  // Insumos del stock, para sumar a él lo comprado en la factura (gasoil, repuestos, productos).
  let insumosStock = [];
  async function cargarInsumosStock() {
    try {
      insumosStock = (await AgroAPI.getStock()).filter(i => i.activo);
    } catch {
      insumosStock = [];
    }
  }
  const normalizarTexto = t =>
    String(t || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  // El insumo que más se parece al concepto (todas las palabras del nombre del insumo aparecen).
  function insumoParecido(concepto) {
    const c = normalizarTexto(concepto);
    return insumosStock.find(i =>
      normalizarTexto(i.nombre)
        .split(/\s+/)
        .filter(p => p.length > 2)
        .every(p => c.includes(p))
    );
  }
  const pareceDeStock = concepto =>
    /gasoil|gas oil|diesel|nafta|aceite|filtro|repuesto|correa|cubierta|urea|fertiliz|insecticida|fungicida|herbicida|caldo|azufre|cobre/i.test(
      concepto
    );

  async function mostrarRevisionFactura(items) {
    await cargarInsumosStock();
    document.getElementById('form-gasto').style.display = 'none';
    document.getElementById('panel-revision-factura').style.display = '';

    const lista = document.getElementById('lista-items-factura');
    lista.innerHTML = '';
    const opcionesLotes = lotes.map(l => `<option value="${l.id}">${escapeHtml(l.nombre)}</option>`).join('');

    items.forEach(item => {
      const fila = document.createElement('div');
      fila.className = 'card item-factura';
      fila.style.marginBottom = '12px';
      const parecido = insumoParecido(item.concepto);
      const sumar = Boolean(parecido || (item.cantidad && pareceDeStock(item.concepto)));
      const opcionesInsumo = insumosStock
        .map(
          i =>
            `<option value="${i.id}" ${parecido && parecido.id === i.id ? 'selected' : ''}>${escapeHtml(i.nombre)} (${i.unidad})</option>`
        )
        .join('');
      fila.innerHTML = `
        <div class="form-group" style="margin-bottom:8px;">
          <label class="form-label">Concepto</label>
          <input type="text" class="form-input input-item-concepto" value="${escapeHtml(item.concepto)}">
        </div>
        <div class="form-group" style="margin-bottom:8px;">
          <label class="form-label">Monto ($)</label>
          <input type="number" class="form-input input-item-monto" value="${item.monto}" min="1" step="0.01">
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Cuartel</label>
          <select class="form-select input-item-lote" required>
            <option value="">Seleccionar cuartel...</option>
            ${opcionesLotes}
          </select>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:0.875rem;font-weight:600;"><input type="checkbox" class="input-item-stock" ${sumar ? 'checked' : ''}> Sumar al stock (gasoil, repuestos, productos)</label>
        <div class="item-stock" style="display:${sumar ? '' : 'none'};margin-top:8px;">
          <div class="form-group" style="margin-bottom:8px;">
            <label class="form-label">Insumo</label>
            <select class="form-select input-item-insumo">
              <option value="nuevo" ${parecido ? '' : 'selected'}>Nuevo: ${escapeHtml(item.concepto)}</option>
              ${opcionesInsumo}
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="form-group" style="margin-bottom:0;"><label class="form-label">Cantidad</label><input type="number" class="form-input input-item-cantidad" min="0" step="any" value="${item.cantidad || ''}"></div>
            <div class="form-group input-item-unidad-grupo" style="margin-bottom:0;${parecido ? 'display:none;' : ''}"><label class="form-label">Se mide en</label>
              <select class="form-select input-item-unidad"><option value="l" ${item.unidad === 'l' ? 'selected' : ''}>Litros</option><option value="kg" ${item.unidad === 'kg' ? 'selected' : ''}>Kilos</option><option value="un" ${item.unidad === 'un' || !item.unidad ? 'selected' : ''}>Unidades</option></select>
            </div>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm btn-full item-quitar" style="margin-top:8px;color:var(--danger-500);"><span class="ico" data-icon="trash"></span> Quitar este ítem</button>
      `;
      fila.querySelector('.input-item-stock').addEventListener('change', e => {
        fila.querySelector('.item-stock').style.display = e.target.checked ? '' : 'none';
      });
      fila.querySelector('.input-item-insumo').addEventListener('change', e => {
        fila.querySelector('.input-item-unidad-grupo').style.display = e.target.value === 'nuevo' ? '' : 'none';
      });
      lista.appendChild(fila);
    });
  }

  function volverACargaManual() {
    document.getElementById('panel-revision-factura').style.display = 'none';
    document.getElementById('form-gasto').style.display = '';
    document.getElementById('lista-items-factura').innerHTML = '';
  }

  document.getElementById('btn-escanear-factura').addEventListener('click', () => {
    document.getElementById('input-foto-factura').click();
  });

  document.getElementById('input-foto-factura').addEventListener('change', async function (e) {
    const file = e.target.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      AT.toast('Formato de imagen no soportado (usá JPG, PNG o WEBP)', 'error');
      e.target.value = '';
      return;
    }

    const btnEscanear = document.getElementById('btn-escanear-factura');
    const textoOriginal = btnEscanear.innerHTML;
    btnEscanear.disabled = true;
    btnEscanear.innerHTML =
      '<div class="spinner" style="display:inline-block;margin-right:8px;"></div> Leyendo factura...';

    try {
      const imagenBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
        reader.readAsDataURL(file);
      });

      const { items } = await AgroAPI.extraerFactura({ imagenBase64, mediaType: file.type });
      await mostrarRevisionFactura(items);
    } catch (err) {
      AT.toast('No se pudo leer la factura: ' + err.message, 'error');
    } finally {
      btnEscanear.disabled = false;
      btnEscanear.innerHTML = textoOriginal;
      e.target.value = '';
    }
  });

  document.getElementById('lista-items-factura').addEventListener('click', function (e) {
    const boton = e.target.closest('.item-quitar');
    if (boton) boton.closest('.item-factura').remove();
  });

  document.querySelectorAll('input[name="estado-pago-factura"]').forEach(r => {
    r.addEventListener('change', function () {
      document.querySelectorAll('#panel-revision-factura .checkbox-custom').forEach(l => l.classList.remove('checked'));
      this.closest('.checkbox-custom').classList.add('checked');
      document.getElementById('grupo-fecha-factura').style.display = this.value === 'programado' ? '' : 'none';
    });
  });

  document.getElementById('btn-cancelar-factura').addEventListener('click', volverACargaManual);

  document.getElementById('btn-confirmar-factura').addEventListener('click', async function () {
    const filas = document.querySelectorAll('#lista-items-factura .item-factura');
    if (filas.length === 0) {
      AT.toast('No quedan ítems para guardar', 'error');
      return;
    }

    const estado = document.querySelector('input[name="estado-pago-factura"]:checked').value;
    const fecha = document.getElementById('input-fecha-factura').value;
    if (estado === 'programado' && !fecha) {
      AT.toast('Indicá la fecha de vencimiento', 'error');
      return;
    }

    const items = [];
    for (const fila of filas) {
      const concepto = fila.querySelector('.input-item-concepto').value.trim();
      const monto = parseFloat(fila.querySelector('.input-item-monto').value) || 0;
      const loteId = fila.querySelector('.input-item-lote').value;
      if (!concepto || monto <= 0 || !loteId) {
        AT.toast('Completá cuartel, concepto y monto en todos los ítems', 'error');
        return;
      }
      let stock = null;
      if (fila.querySelector('.input-item-stock').checked) {
        const cantidad = parseFloat(fila.querySelector('.input-item-cantidad').value) || 0;
        if (cantidad <= 0) {
          AT.toast(`Poné cuánto se compró de "${concepto}" para sumarlo al stock`, 'error');
          return;
        }
        const insumo = fila.querySelector('.input-item-insumo').value;
        stock = {
          insumoId: insumo === 'nuevo' ? null : Number(insumo),
          cantidad,
          unidad: fila.querySelector('.input-item-unidad').value
        };
      }
      items.push({ loteId, concepto, monto, stock });
    }

    const btnConfirmar = this;
    btnConfirmar.disabled = true;
    btnConfirmar.innerHTML = '<div class="spinner" style="display:inline-block;margin-right:8px;"></div> Guardando...';

    try {
      let alStock = 0;
      for (const item of items) {
        const gastoId = await AT.addGasto(item.loteId, item.concepto, item.monto, estado, fecha);
        if (!item.stock) continue;
        // La compra suma al stock unida a este gasto: el gasto no se duplica.
        let insumoId = item.stock.insumoId;
        if (!insumoId) {
          const existente = insumosStock.find(i => normalizarTexto(i.nombre) === normalizarTexto(item.concepto));
          insumoId = existente
            ? existente.id
            : (
                await AgroAPI.crearInsumo({
                  nombre: item.concepto,
                  unidad: item.stock.unidad,
                  categoria: /gasoil|gas oil|diesel|nafta/i.test(item.concepto)
                    ? 'combustible'
                    : /filtro|repuesto|correa|cubierta/i.test(item.concepto)
                      ? 'repuesto'
                      : 'otro'
                })
              ).id;
          if (!existente) await cargarInsumosStock();
        }
        await AgroAPI.moverStock({
          insumoId,
          tipo: 'compra',
          cantidad: item.stock.cantidad,
          gasto: { modo: 'existente', gastoId }
        });
        alStock += 1;
      }
      AT.toast(`${items.length} gasto(s) registrados${alStock ? ` · ${alStock} sumado(s) al stock` : ''}`);
      setTimeout(() => (window.location.href = 'index.html'), 600);
    } catch (err) {
      AT.toast('No se pudo guardar: ' + err.message, 'error');
      btnConfirmar.disabled = false;
      btnConfirmar.innerHTML = '<span class="ico" data-icon="check-circle"></span> Guardar todos los gastos';
    }
  });
});
