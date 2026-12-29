document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;

  const datosRespaldo = [
    { ticker: 'AL30', tir: 12.5, precio: 850.5, nombre: 'Bonos Arg. 2030' },
    { ticker: 'GD30', tir: 11.8, precio: 780.2, nombre: 'Bonos Globales 2030' },
    { ticker: 'AL35', tir: 13.2, precio: 720.8, nombre: 'Bonos Arg. 2035' },
    { ticker: 'YPFD', tir: 9.2, precio: 12500.0, nombre: 'YPF S.A.' },
    { ticker: 'PAMP', tir: 8.8, precio: 3450.0, nombre: 'Pampa Energía' },
    { ticker: 'GGAL', tir: 10.5, precio: 2100.0, nombre: 'Grupo Financiero Galicia' }
  ];

  let datosMercado = [];

  const inversiones = AT.getInversiones();
  const activas = inversiones.filter(i => i.estado !== 'vendida');
  const totalInv = activas.reduce((s, i) => s + i.monto, 0);

  document.getElementById('txt-portafolio-total').textContent = AT.formatMoney(totalInv);
  if (activas.length > 0) {
    const tickers = [...new Set(activas.map(i => i.ticker))];
    document.getElementById('txt-portafolio-detalle').textContent =
      `${activas.length} operación(es) activa(s) en ${tickers.length} activo(s)`;
  } else if (inversiones.length > 0) {
    document.getElementById('txt-portafolio-detalle').textContent = 'Sin posiciones activas';
  }

  const listaInv = document.getElementById('lista-inversiones');
  if (inversiones.length === 0) {
    listaInv.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon"><span class="ico" data-icon="trending-up"></span></div>
        <p class="empty-state-title">Sin inversiones</p>
        <p class="empty-state-desc">Registrá tu primera inversión usando el simulador</p>
      </div>
    `;
  } else {
    inversiones
      .slice()
      .reverse()
      .forEach(inv => {
        const div = document.createElement('div');
        div.className = 'card';
        div.style.marginBottom = '10px';
        const vendida = inv.estado === 'vendida';
        const ganancia = vendida ? inv.montoVenta - inv.monto : 0;
        div.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="width:36px;height:36px;border-radius:var(--radio);background:var(--marca);display:flex;align-items:center;justify-content:center;color:white;font-size:0.8125rem;font-weight:600;">
              ${inv.ticker.substring(0, 2)}
            </div>
            <div>
              <p style="font-size:0.875rem;font-weight:600;">${inv.ticker}</p>
              <p style="font-size:0.8125rem;color:var(--text-muted);">${AT.formatDateTime(inv.fecha)}</p>
            </div>
          </div>
          <span style="font-size:0.9375rem;font-weight:600;color:var(--finance-600);">${AT.formatMoney(inv.monto)}</span>
        </div>
        ${
          vendida
            ? `
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-glass);display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:0.8125rem;color:var(--text-muted);">Vendida el ${AT.formatDateTime(inv.fechaVenta)}</span>
            <span style="font-size:0.875rem;font-weight:600;color:${ganancia >= 0 ? 'var(--success-500)' : 'var(--danger-500)'};">
              ${AT.formatMoney(inv.montoVenta)} (${ganancia >= 0 ? '+' : ''}${AT.formatMoney(ganancia)})
            </span>
          </div>
        `
            : `
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-glass);">
            <div class="form-vender" style="display:none;gap:8px;">
              <input type="number" class="form-input input-monto-venta" placeholder="Monto cobrado" min="1" step="0.01" style="font-size:0.875rem;flex:1;">
              <button type="button" class="btn btn-sm btn-primary btn-confirmar-venta"><span class="ico" data-icon="check"></span></button>
            </div>
            <button type="button" class="btn btn-sm btn-ghost btn-full btn-abrir-venta"><span class="ico" data-icon="banknote"></span> Vender / liquidar</button>
          </div>
        `
        }
      `;
        if (!vendida) {
          const formVender = div.querySelector('.form-vender');
          const btnAbrir = div.querySelector('.btn-abrir-venta');
          const inputVenta = div.querySelector('.input-monto-venta');
          btnAbrir.addEventListener('click', () => {
            formVender.style.display = 'flex';
            btnAbrir.style.display = 'none';
            inputVenta.focus();
          });
          div.querySelector('.btn-confirmar-venta').addEventListener('click', async () => {
            const montoVenta = parseFloat(inputVenta.value);
            if (isNaN(montoVenta) || montoVenta <= 0) {
              AT.toast('Ingresá un monto válido', 'error');
              return;
            }
            try {
              await AT.venderInversion(inv.id, montoVenta);
              AT.toast(`Inversión en ${inv.ticker} liquidada — el dinero volvió a tu caja`);
              setTimeout(() => window.location.reload(), 600);
            } catch (err) {
              AT.toast('No se pudo registrar la venta: ' + err.message, 'error');
            }
          });
        }
        listaInv.appendChild(div);
      });
  }

  async function cargarMercado() {
    try {
      const response = await fetch('https://api.gaona.ar/api/cotizaciones/bonos', { timeout: 5000 });
      const data = await response.json();
      const filtrados = data.filter(i => datosRespaldo.some(r => r.ticker === i.ticker));
      datosMercado = filtrados.length > 0 ? filtrados : datosRespaldo;
    } catch (e) {
      datosMercado = datosRespaldo;
    }
    renderizarMercado();
  }

  function renderizarMercado() {
    const mercadoDiv = document.getElementById('mercado-data');
    const selectOn = document.getElementById('select-on');

    mercadoDiv.innerHTML = datosMercado
      .map(
        i => `
      <div style="padding:14px 16px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border-glass);cursor:pointer;transition:background var(--transition-fast);" 
           onmouseover="this.style.background='var(--gray-50)'" 
           onmouseout="this.style.background='transparent'"
           onclick="seleccionarTicker('${i.ticker}')">
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="width:32px;height:32px;border-radius:var(--radio);background:var(--marca);display:flex;align-items:center;justify-content:center;color:white;font-size:0.8125rem;font-weight:600;">
            ${i.ticker.substring(0, 2)}
          </div>
          <div>
            <p style="font-size:0.875rem;font-weight:600;">${i.ticker}</p>
            <p style="font-size:0.8125rem;color:var(--text-muted);">${i.nombre || 'Obligación Negociable'}</p>
          </div>
        </div>
        <div style="text-align:right;">
          <p style="font-size:0.9375rem;font-weight:600;color:var(--finance-600);">TIR ${i.tir}%</p>
          <p style="font-size:0.8125rem;color:var(--text-muted);">${i.precio ? '$' + i.precio.toLocaleString('es-AR') : ''}</p>
        </div>
      </div>
    `
      )
      .join('');

    selectOn.innerHTML = '<option value="">Elegir ticker...</option>';
    datosMercado.forEach(i => {
      const opt = document.createElement('option');
      opt.value = i.ticker;
      opt.textContent = `${i.ticker} — TIR ${i.tir}%`;
      opt.dataset.tir = i.tir;
      selectOn.appendChild(opt);
    });
  }

  window.seleccionarTicker = function (ticker) {
    document.getElementById('select-on').value = ticker;
    document.getElementById('select-on').dispatchEvent(new Event('change'));
  };

  const selectOn = document.getElementById('select-on');
  const inputMonto = document.getElementById('input-monto');
  const previewSim = document.getElementById('preview-simulacion');

  function actualizarSimulacion() {
    const ticker = selectOn.value;
    const monto = parseFloat(inputMonto.value) || 0;

    if (!ticker || monto <= 0) {
      previewSim.style.display = 'none';
      return;
    }

    const activo = datosMercado.find(a => a.ticker === ticker);
    const tir = activo ? activo.tir : 10;
    const rendimiento = monto * (tir / 100);
    const total = monto + rendimiento;

    document.getElementById('sim-inversion').textContent = AT.formatMoney(monto);
    document.getElementById('sim-rendimiento').textContent = '+' + AT.formatMoney(rendimiento);
    document.getElementById('sim-total').textContent = AT.formatMoney(total);
    previewSim.style.display = 'block';
  }

  selectOn.addEventListener('change', actualizarSimulacion);
  inputMonto.addEventListener('input', actualizarSimulacion);

  document.getElementById('btn-invertir').addEventListener('click', async function () {
    const ticker = selectOn.value;
    const monto = parseFloat(inputMonto.value);

    if (!ticker || isNaN(monto) || monto <= 0) {
      AT.toast('Seleccioná un activo y un monto válido', 'error');
      return;
    }

    try {
      await AT.addInversion(ticker, monto);
      AT.toast(`¡Inversión registrada en ${ticker}!`);
      setTimeout(() => (window.location.href = 'index.html'), 600);
    } catch (err) {
      AT.toast('No se pudo registrar la inversión: ' + err.message, 'error');
    }
  });

  cargarMercado();
});
