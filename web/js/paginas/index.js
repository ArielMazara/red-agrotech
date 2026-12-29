document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;

  document.getElementById('finca-nombre-actual').textContent = AT.getFincaActualNombre();

  function abrirModalFincas() {
    const cont = document.getElementById('lista-fincas-modal');
    const fincas = AT.getFincas();
    const actual = AT.getFincaActualId();

    if (fincas.length === 0) {
      cont.innerHTML =
        '<p style="font-size:0.875rem;color:var(--text-secondary);">Todavía no tenés fincas creadas.</p>';
    } else {
      cont.innerHTML = fincas
        .map(
          f => `
        <div class="list-item" style="cursor:pointer;margin-bottom:8px;${f.id === actual ? 'border:2px solid var(--primary-500);' : ''}" data-finca-id="${f.id}">
          <div style="flex:1;">
            <div class="list-item-name">${f.nombre}${f.id === actual ? ' ' + AgroIcons.svg('check') : ''}</div>
            <div style="font-size:0.8125rem;color:var(--text-muted);">${f.lotes} cuartel${f.lotes === 1 ? '' : 'es'}${f.ubicacion ? ' · ' + f.ubicacion : ''}</div>
          </div>
        </div>
      `
        )
        .join('');
      cont.querySelectorAll('[data-finca-id]').forEach(el => {
        el.addEventListener('click', async () => {
          await AT.setFincaActiva(Number(el.dataset.fincaId));
          location.reload();
        });
      });
    }
    document.getElementById('modal-fincas').classList.add('active');
  }

  document.getElementById('finca-selector').addEventListener('click', abrirModalFincas);
  document.getElementById('btn-cerrar-fincas').addEventListener('click', () => {
    document.getElementById('modal-fincas').classList.remove('active');
  });
  document.getElementById('btn-todas-fincas').addEventListener('click', async () => {
    await AT.setFincaActiva('todas');
    location.reload();
  });
  document.getElementById('btn-crear-finca').addEventListener('click', async () => {
    const input = document.getElementById('input-nueva-finca');
    const nombre = input.value.trim();
    if (!nombre) return;
    try {
      await AT.addFinca(nombre);
      AT.toast('Finca creada correctamente');
      location.reload();
    } catch (err) {
      AT.toast('No se pudo crear la finca: ' + err.message, 'error');
    }
  });

  const lotes = AT.getLotes();
  const totalIngresos = AT.getTotalIngresos();
  const totalGastos = AT.getTotalGastos();
  const totalInvertido = AT.getInversiones()
    .filter(i => i.estado !== 'vendida')
    .reduce((s, i) => s + i.monto, 0);
  const saldoNeto = AT.getSaldoNeto();
  const margenBruto = AT.getMargenBruto();
  const cartera = AT.getCartera();
  const gastosProgramados = AT.getGastosProgramados();
  const proyeccion = AT.getProyeccionLiquidez();

  const txtSaldo = document.getElementById('txt-saldo-total');
  const txtSaldoSub = document.getElementById('txt-saldo-sub');

  AT.animateValue(txtSaldo, 0, saldoNeto, 1000);

  if (saldoNeto < 0) {
    txtSaldo.style.color = 'var(--error)';
    txtSaldoSub.textContent = 'Caja en déficit';
    txtSaldoSub.hidden = false;
  }

  if (totalInvertido > 0) {
    document.getElementById('tarjeta-inversiones').style.display = '';
    document.getElementById('txt-inversiones-total').textContent = AT.formatMoney(totalInvertido);
  }

  const txtMargen = document.getElementById('txt-margen-bruto');
  txtMargen.textContent = (margenBruto >= 0 ? '+' : '-') + AT.formatMoney(margenBruto);
  if (margenBruto < 0) txtMargen.style.color = 'var(--error)';

  document.getElementById('metric-ingresos').textContent = AT.formatMoney(totalIngresos);
  document.getElementById('metric-gastos').textContent = AT.formatMoney(totalGastos);
  document.getElementById('metric-cheques').textContent = cartera.filter(
    c => c.estado === 'normal' && !c.descontado
  ).length;
  document.getElementById('metric-pendientes').textContent = gastosProgramados.length;

  const alertasContainer = document.getElementById('alertas-container');

  if (proyeccion.ruptura) {
    const fechaAr = AT.formatDate(proyeccion.ruptura.fecha);
    alertasContainer.innerHTML += `
      <div class="alert alert-danger">
        <span class="alert-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg></span>
        <div class="alert-content">
          <h4>Puede faltar caja</h4>
          <p>Proyección: El <strong>${fechaAr}</strong> la caja quedará en <strong>-${AT.formatMoney(Math.abs(proyeccion.ruptura.saldo))}</strong> al no cubrir gastos programados.</p>
        </div>
      </div>
    `;
  }

  const chequesPendientes = cartera.filter(c => c.estado === 'normal' && !c.descontado && c.fecha);
  if (chequesPendientes.length > 0) {
    const proximo = chequesPendientes.sort((a, b) => new Date(a.fecha) - new Date(b.fecha))[0];
    alertasContainer.innerHTML += `
      <div class="alert alert-warning" id="alert-cheques" style="cursor:pointer;">
        <span class="alert-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span>
        <div class="alert-content">
          <h4>Cheques para depositar</h4>
          <p>Tenés ${chequesPendientes.length} cheque(s) agendado(s). Próximo: <strong>${AT.formatDate(proximo.fecha)}</strong> por ${AT.formatMoney(proximo.monto)}. Tocá para marcar los que ya presentaste en el banco.</p>
        </div>
      </div>
    `;

    function abrirModalCheques() {
      const cont = document.getElementById('lista-cheques-modal');
      const pendientes = AT.getCartera().filter(c => c.estado === 'normal' && !c.descontado);

      if (pendientes.length === 0) {
        cont.innerHTML = '<p style="font-size:0.875rem;color:var(--text-secondary);">No tenés cheques pendientes.</p>';
      } else {
        cont.innerHTML = pendientes
          .sort((a, b) => new Date(a.fecha) - new Date(b.fecha))
          .map(
            c => `
            <div class="list-item" style="margin-bottom:8px;">
              <div style="flex:1;">
                <div class="list-item-name">${c.tipo === 'echeq' ? 'Echeq' : 'Físico'} · ${AT.formatMoney(c.monto)}</div>
                <div style="font-size:0.8125rem;color:var(--text-muted);">Vence ${AT.formatDate(c.fecha)}</div>
              </div>
              <button class="btn btn-sm btn-secondary" data-cheque-id="${c.id}" style="font-size:0.8125rem;">Marcar cobrado</button>
            </div>
          `
          )
          .join('');
        cont.querySelectorAll('[data-cheque-id]').forEach(btn => {
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            btn.textContent = '…';
            try {
              await AT.cobrarCheque(Number(btn.dataset.chequeId));
              AT.toast('Cheque marcado como cobrado');
              abrirModalCheques();
            } catch (err) {
              AT.toast('No se pudo actualizar el cheque: ' + err.message, 'error');
              btn.disabled = false;
              btn.textContent = 'Marcar cobrado';
            }
          });
        });
      }
      document.getElementById('modal-cheques').classList.add('active');
    }

    document.getElementById('alert-cheques').addEventListener('click', abrirModalCheques);
    document.getElementById('btn-cerrar-cheques').addEventListener('click', () => {
      document.getElementById('modal-cheques').classList.remove('active');
    });
  }

  const rechazados = AT.getChequesRechazados();
  if (rechazados > 0) {
    alertasContainer.innerHTML += `
      <div class="alert alert-danger">
        <span class="alert-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg></span>
        <div class="alert-content">
          <h4>Cheques devueltos</h4>
          <p>Deuda de industria: <strong>${AT.formatMoney(rechazados)}</strong></p>
        </div>
      </div>
    `;
  }

  const listaGastos = document.getElementById('lista-gastos');
  const conSigno = n => (n < 0 ? '−' : '') + AT.formatMoney(n);

  lotes.forEach(lote => {
    const gastos = AT.getGastos(lote.id);
    const ingresos = AT.getIngresos(lote.id);
    const fila = document.createElement('tr');
    fila.innerHTML = `
      <td>${lote.nombre}<small>${lote.cultivo ? lote.cultivo + ', ' : ''}${lote.area} ha</small></td>
      <td class="num" data-rotulo="Ingresos">${AT.formatMoney(ingresos)}</td>
      <td class="num" data-rotulo="Gastos">${AT.formatMoney(gastos)}</td>
      <td class="num" data-rotulo="Margen">${conSigno(ingresos - gastos)}</td>
      <td class="num"><button type="button" class="enlace" data-archivar-lote="${lote.id}">Archivar</button></td>
    `;
    listaGastos.appendChild(fila);
  });
  if (!lotes.length) {
    listaGastos.innerHTML = '<tr><td colspan="5" class="empty-state">Todavía no hay cuarteles en esta finca.</td></tr>';
  } else {
    const suma = f => lotes.reduce((s, l) => s + f(l.id), 0);
    const ing = suma(AT.getIngresos);
    const gas = suma(AT.getGastos);
    document.getElementById('total-cuarteles').innerHTML =
      `<tr><td>Total</td><td class="num" data-rotulo="Ingresos">${AT.formatMoney(ing)}</td>
      <td class="num" data-rotulo="Gastos">${AT.formatMoney(gas)}</td><td class="num" data-rotulo="Margen">${conSigno(ing - gas)}</td><td></td></tr>`;
  }

  listaGastos.addEventListener('click', e => {
    const btn = e.target.closest('[data-archivar-lote]');
    if (!btn) return;
    const id = Number(btn.dataset.archivarLote);
    AT.confirmDialog(
      'El cuartel sale de tus listas, pero sus gastos e ingresos se conservan en el balance. Lo podés restaurar desde Balance.',
      async () => {
        try {
          await AT.archivarLote(id);
          AT.toast('Cuartel archivado');
          location.reload();
        } catch (err) {
          AT.toast(err.message, 'error');
        }
      }
    );
  });

  let colorLoteSeleccionado = null;

  function renderColorSwatches() {
    const cont = document.getElementById('selector-color-lote');
    cont.innerHTML = Object.keys(AT.COLORS)
      .map(
        key => `
      <div class="color-swatch" data-color="${key}" style="width:32px;height:32px;border-radius:50%;background:${AT.COLORS[key].hex};cursor:pointer;border:3px solid transparent;transition:border-color 0.15s;"></div>
    `
      )
      .join('');
    cont.querySelectorAll('.color-swatch').forEach(el => {
      el.addEventListener('click', () => {
        colorLoteSeleccionado = el.dataset.color;
        cont.querySelectorAll('.color-swatch').forEach(s => (s.style.borderColor = 'transparent'));
        el.style.borderColor = 'var(--text-primary)';
      });
    });
  }

  function abrirModalAddLote() {
    document.getElementById('input-lote-nombre').value = '';
    document.getElementById('input-lote-cultivo').value = '';
    document.getElementById('input-lote-area').value = '10';
    document.getElementById('select-lote-riego').value = 'ninguno';
    document.getElementById('select-lote-terreno').value = 'propio';
    document.getElementById('chk-lote-malla').checked = false;
    colorLoteSeleccionado = null;
    renderColorSwatches();
    document.getElementById('modal-add-lote').classList.add('active');
  }

  document.getElementById('btn-add-lote').addEventListener('click', function () {
    if (AT.getFincaActualId() === 'todas') {
      AT.toast('Elegí una finca específica antes de agregar un cuartel.', 'error');
      return;
    }
    abrirModalAddLote();
  });

  document.getElementById('btn-cerrar-add-lote').addEventListener('click', () => {
    document.getElementById('modal-add-lote').classList.remove('active');
  });

  document.getElementById('btn-crear-lote').addEventListener('click', async function () {
    const nombre = document.getElementById('input-lote-nombre').value.trim();
    if (!nombre) {
      AT.toast('Ingresá un nombre para el cuartel', 'error');
      return;
    }
    const area = Number(document.getElementById('input-lote-area').value) || 10;
    const cultivo = document.getElementById('input-lote-cultivo').value.trim();
    const riego = document.getElementById('select-lote-riego').value;
    const terreno = document.getElementById('select-lote-terreno').value;
    const mallaAntigranizo = document.getElementById('chk-lote-malla').checked;
    try {
      await AT.addLote(nombre, area, { cultivo, riego, terreno, mallaAntigranizo, color: colorLoteSeleccionado });
      AT.toast('Cuartel agregado correctamente');
      location.reload();
    } catch (err) {
      AT.toast('No se pudo agregar el cuartel: ' + err.message, 'error');
    }
  });

  document.getElementById('btn-reset').addEventListener('click', function () {
    AT.confirmDialog('¿Cerrar la sesión actual?', () => {
      AT.logout();
    });
  });

  const ICONO_SOL =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
  const ICONO_LUNA =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  document.getElementById('btn-theme').addEventListener('click', function () {
    const isDark = AT.toggleTheme();
    this.innerHTML = isDark ? ICONO_SOL : ICONO_LUNA;
    AT.toast(isDark ? 'Modo oscuro activado' : 'Modo claro activado', 'info');
  });

  if (document.documentElement.getAttribute('data-theme') === 'dark') {
    document.getElementById('btn-theme').innerHTML = ICONO_SOL;
  }
});
