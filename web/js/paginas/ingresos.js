document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;

  const selectOrigen = document.getElementById('select-origen');
  AT.getLotes().forEach(lote => {
    const opt = document.createElement('option');
    opt.value = lote.id;
    opt.textContent = lote.nombre;
    selectOrigen.appendChild(opt);
  });

  const tipoPago = document.getElementById('select-tipo-pago');
  const chkDescuento = document.getElementById('chk-hubo-descuento');
  const moduloAlyc = document.getElementById('modulo-alyc');
  const containerEstado = document.getElementById('container-estado');
  const containerFechaCobro = document.getElementById('container-fecha-cobro');
  const containerBanco = document.getElementById('container-banco');
  const modulosValidacion = document.querySelectorAll('.validacion-mod');
  const inputMonto = document.getElementById('input-monto');
  const inputMontoNeto = document.getElementById('input-monto-neto');
  const txtCostoFinanciero = document.getElementById('txt-costo-financiero');

  document.getElementById('input-fecha').value = new Date().toLocaleDateString('en-CA');

  function actualizarInterfaz() {
    const tipo = tipoPago.value;
    modulosValidacion.forEach(m => m.classList.add('hidden'));
    document.getElementById('modulo-' + tipo).classList.remove('hidden');

    if (tipo === 'contado' || tipo === 'transferencia') {
      chkDescuento.checked = false;
      moduloAlyc.classList.add('hidden');
      containerEstado.classList.add('hidden');
      containerFechaCobro.classList.add('hidden');
      containerBanco.classList.toggle('hidden', tipo === 'contado');
    } else {
      containerEstado.classList.remove('hidden');
      containerBanco.classList.remove('hidden');
      if (!chkDescuento.checked) containerFechaCobro.classList.remove('hidden');
    }
  }

  tipoPago.addEventListener('change', actualizarInterfaz);

  chkDescuento.addEventListener('change', function () {
    document.getElementById('label-descuento').classList.toggle('checked', this.checked);
    if (this.checked) {
      moduloAlyc.classList.remove('hidden');
      containerEstado.classList.add('hidden');
      containerFechaCobro.classList.add('hidden');
    } else {
      moduloAlyc.classList.add('hidden');
      containerEstado.classList.remove('hidden');
      if (tipoPago.value === 'fisico' || tipoPago.value === 'echeq') {
        containerFechaCobro.classList.remove('hidden');
      }
    }
  });

  inputMontoNeto.addEventListener('input', function () {
    const nominal = parseFloat(inputMonto.value) || 0;
    const neto = parseFloat(this.value) || 0;
    if (neto > 0 && neto < nominal) {
      const costo = nominal - neto;
      const pct = ((costo / nominal) * 100).toFixed(2);
      txtCostoFinanciero.textContent = `Costo financiero: ${AT.formatMoney(costo)} (${pct}%)`;
    } else {
      txtCostoFinanciero.textContent = '';
    }
  });

  document.querySelectorAll('input[name="estado-cheque"]').forEach(r => {
    r.addEventListener('change', function () {
      document.querySelectorAll('#label-normal, #label-rechazado').forEach(l => l.classList.remove('checked'));
      this.closest('.checkbox-custom').classList.add('checked');
    });
  });
  document.querySelector('input[value="normal"]').closest('.checkbox-custom').classList.add('checked');

  actualizarInterfaz();

  // ===== Ingresos cargados: editar y borrar =====
  const NOMBRES_TIPO = { contado: 'Efectivo', transferencia: 'Transferencia', fisico: 'Cheque físico', echeq: 'Echeq' };
  const modalEditarIngreso = document.getElementById('modal-editar-ingreso');
  let ingresoEditandoId = null;

  function esCheque(i) {
    return i.tipo === 'fisico' || i.tipo === 'echeq';
  }

  function renderIngresosCargados() {
    const cont = document.getElementById('lista-ingresos-cargados');
    const ingresos = AT.getIngresosLista().slice(0, 15);
    if (ingresos.length === 0) {
      cont.innerHTML = '<p style="font-size:0.875rem;color:var(--text-secondary);">Todavía no cargaste ingresos.</p>';
      return;
    }
    cont.innerHTML = ingresos
      .map(
        i => `
      <div class="list-item" style="margin-bottom:8px;gap:8px;">
        <div style="flex:1;min-width:0;">
          <div class="list-item-name">${NOMBRES_TIPO[i.tipo] || i.tipo}${i.estado === 'rechazado' ? ' · rechazado' : ''}</div>
          <div style="font-size:0.8125rem;color:var(--text-muted);">${escapeHtml(AT.getNombreLote(i.loteId))}${esCheque(i) && i.fechaCobro ? ' · Cobro ' + AT.formatDate(i.fechaCobro) : ''}${i.conDescuento ? ' · con descuento' : ''}</div>
        </div>
        <div class="list-item-value" style="margin-right:4px;">${AT.formatMoney(i.conDescuento ? i.montoNeto : i.monto)}</div>
        <a class="btn btn-sm btn-secondary" href="documentos.html?vinculo=ingreso-${i.id}" title="Documentos" aria-label="Documentos"><span class="ico" data-icon="file-text"></span></a>
        <button type="button" class="btn btn-sm btn-secondary" data-editar-ingreso="${i.id}" title="Editar"><span class="ico" data-icon="pencil"></span></button>
        <button type="button" class="btn btn-sm btn-secondary" data-borrar-ingreso="${i.id}" title="Borrar"><span class="ico" data-icon="trash"></span></button>
      </div>
    `
      )
      .join('');
  }

  function abrirEditorIngreso(id) {
    const ing = AT.getIngresosLista().find(x => x.id === id);
    if (!ing) return;
    ingresoEditandoId = id;
    const select = document.getElementById('ei-lote');
    const opciones = AT.getLotes().map(l => ({ id: l.id, nombre: l.nombre }));
    if (!opciones.some(o => Number(o.id) === Number(ing.loteId)))
      opciones.push({ id: ing.loteId, nombre: AT.getNombreLote(ing.loteId) + ' (archivado)' });
    select.innerHTML = opciones.map(o => `<option value="${o.id}">${escapeHtml(o.nombre)}</option>`).join('');
    select.value = ing.loteId;
    const inputMontoEdit = document.getElementById('ei-monto');
    inputMontoEdit.value = ing.monto;
    inputMontoEdit.disabled = ing.conDescuento;
    document.getElementById('ei-aviso-descuento').style.display = ing.conDescuento ? 'block' : 'none';
    document.getElementById('ei-grupo-fecha').style.display = esCheque(ing) ? '' : 'none';
    document.getElementById('ei-fecha').value = ing.fechaCobro ? String(ing.fechaCobro).slice(0, 10) : '';
    document.getElementById('ei-fecha-ingreso').value = ing.fecha;
    modalEditarIngreso.classList.add('active');
  }

  document.getElementById('lista-ingresos-cargados').addEventListener('click', e => {
    const editar = e.target.closest('[data-editar-ingreso]');
    if (editar) {
      abrirEditorIngreso(Number(editar.dataset.editarIngreso));
      return;
    }
    const borrar = e.target.closest('[data-borrar-ingreso]');
    if (borrar) {
      const id = Number(borrar.dataset.borrarIngreso);
      AT.confirmDialog(
        'Se borra este ingreso (y su cheque de la cartera, si tiene) y deja de contar en tu balance. No se puede deshacer.',
        async () => {
          try {
            await AT.eliminarIngreso(id);
            AT.toast('Ingreso borrado');
            renderIngresosCargados();
          } catch (err) {
            AT.toast('No se pudo borrar: ' + err.message, 'error');
          }
        }
      );
    }
  });

  document.getElementById('ei-cancelar').addEventListener('click', () => modalEditarIngreso.classList.remove('active'));
  document.getElementById('ei-guardar').addEventListener('click', async () => {
    const monto = parseFloat(document.getElementById('ei-monto').value) || 0;
    if (monto <= 0) {
      AT.toast('Ingresá un monto válido', 'error');
      return;
    }
    const datos = { loteId: Number(document.getElementById('ei-lote').value), monto };
    const fecha = document.getElementById('ei-fecha').value;
    if (fecha) datos.fechaCobro = fecha;
    const fechaIngreso = document.getElementById('ei-fecha-ingreso').value;
    if (fechaIngreso) datos.fecha = fechaIngreso;
    try {
      await AT.editarIngreso(ingresoEditandoId, datos);
      modalEditarIngreso.classList.remove('active');
      AT.toast('Ingreso actualizado');
      renderIngresosCargados();
    } catch (err) {
      AT.toast('No se pudo guardar: ' + err.message, 'error');
    }
  });

  renderIngresosCargados();

  document.getElementById('form-ingreso').addEventListener('submit', async function (e) {
    e.preventDefault();

    const tipo = tipoPago.value;
    let isValid = false;

    if (tipo === 'fisico') isValid = document.getElementById('chk-fisico').checked;
    if (tipo === 'echeq') isValid = document.getElementById('chk-echeq').checked;
    if (tipo === 'transferencia') isValid = document.getElementById('chk-transf').checked;
    if (tipo === 'contado') isValid = document.getElementById('chk-contado').checked;

    if (!isValid) {
      AT.toast('Debe confirmar la validación de auditoría', 'error');
      return;
    }

    const montoNominal = parseFloat(inputMonto.value) || 0;
    const origen = document.getElementById('select-origen').value;
    const estado = document.querySelector('input[name="estado-cheque"]:checked').value;

    if (montoNominal <= 0) {
      AT.toast('Ingresá un monto válido', 'error');
      return;
    }

    let montoNeto = 0;
    if (chkDescuento.checked) {
      montoNeto = parseFloat(inputMontoNeto.value) || 0;
      if (montoNeto <= 0 || montoNeto >= montoNominal) {
        AT.toast('El monto neto debe ser menor al nominal', 'error');
        return;
      }
    }

    let fechaCobro = null;
    if ((tipo === 'fisico' || tipo === 'echeq') && estado === 'normal' && !chkDescuento.checked) {
      fechaCobro = document.getElementById('input-fecha-cobro').value;
      if (!fechaCobro) {
        AT.toast('Ingresá la fecha de cobro del cheque', 'error');
        return;
      }
    }

    try {
      const fecha = document.getElementById('input-fecha').value;
      await AT.addIngreso(origen, montoNominal, tipo, estado, chkDescuento.checked, montoNeto, fechaCobro, fecha);
      AT.toast('Ingreso registrado correctamente');
      setTimeout(() => (window.location.href = 'index.html'), 600);
    } catch (err) {
      AT.toast('No se pudo registrar el ingreso: ' + err.message, 'error');
    }
  });
});
