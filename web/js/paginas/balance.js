document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;

  const ingresos = AT.getTotalIngresos();
  const costos = AT.getTotalGastos();
  const invertido = AT.getTotalInvertido();
  const costoFinanciero = AT.getCostoFinanciero();
  const rechazados = AT.getChequesRechazados();
  const margenBruto = AT.getMargenBruto();
  const resultadoNeto = AT.getResultadoNeto();

  const txtNeto = document.getElementById('er-resultado-neto');
  txtNeto.textContent = (resultadoNeto >= 0 ? '+' : '-') + AT.formatMoney(resultadoNeto);
  if (resultadoNeto < 0) txtNeto.style.color = 'var(--error)';

  document.getElementById('er-status-badge').innerHTML =
    resultadoNeto >= 0
      ? '<span class="status-badge status-ok">Rentable</span>'
      : '<span class="status-badge status-danger">En pérdida</span>';

  document.getElementById('er-ingresos-totales').textContent = '+' + AT.formatMoney(ingresos);
  document.getElementById('er-costos-totales').textContent = '-' + AT.formatMoney(costos);
  document.getElementById('er-margen-bruto').textContent =
    (margenBruto >= 0 ? '+' : '-') + AT.formatMoney(Math.abs(margenBruto));
  document.getElementById('er-margen-bruto').style.color = margenBruto >= 0 ? '' : 'var(--error)';
  document.getElementById('er-total-invertido').textContent = AT.formatMoney(invertido);

  document.getElementById('er-fin-costo').textContent = '-' + AT.formatMoney(costoFinanciero);
  document.getElementById('er-fin-rechazos').textContent = '-' + AT.formatMoney(rechazados);
  document.getElementById('er-fin-inversiones').textContent = AT.formatMoney(invertido);

  const ctx = document.getElementById('composicionChart').getContext('2d');
  new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Ingresos', 'Gastos Prod.', 'Costo Financ.', 'Rechazados', 'Inversiones'],
      datasets: [
        {
          data: [ingresos, costos, costoFinanciero, rechazados, invertido],
          backgroundColor: ['--marca', '--barra-2', '--alerta', '--error'].map(AT.colorTema).concat(AT.COLORS.blue.hex),
          borderWidth: 2,
          borderColor: AT.colorTema('--papel')
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: AT.colorTema('--tinta-2'),
            boxWidth: 10,
            font: { size: 12, family: 'IBM Plex Sans' },
            padding: 12,
            usePointStyle: true
          }
        },
        tooltip: {
          backgroundColor: '#12251e',
          bodyFont: { size: 11, family: 'IBM Plex Sans' },
          padding: 12,
          cornerRadius: 6,
          callbacks: {
            label: function (c) {
              return ' ' + c.label + ': ' + AT.formatMoney(c.raw);
            }
          }
        }
      }
    }
  });

  const listaRend = document.getElementById('lista-rendimiento');
  const lotes = AT.getLotes();

  lotes.forEach(lote => {
    const ing = AT.getIngresos(lote.id);
    const gas = AT.getGastos(lote.id);
    const balance = ing - gas;
    const roi = gas > 0 ? ((balance / gas) * 100).toFixed(1) : ing > 0 ? '∞' : '0';

    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `
      <div style="flex:1;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:0.875rem;font-weight:600;">${lote.nombre}</span>
          <span style="font-size:0.9375rem;font-weight:600;color:${balance >= 0 ? 'inherit' : 'var(--error)'};">
            ${balance >= 0 ? '+' : '-'}${AT.formatMoney(Math.abs(balance))}
          </span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="display:flex;gap:12px;">
            <span style="font-size:0.8125rem;color:var(--text-muted);">Ingresos: ${AT.formatMoney(ing)}</span>
            <span style="font-size:0.8125rem;color:var(--text-muted);">Gastos: ${AT.formatMoney(gas)}</span>
          </div>
          <span class="status-badge ${balance >= 0 ? 'status-ok' : 'status-danger'}" style="font-size:0.8125rem;">
            ROI: ${roi}%
          </span>
        </div>
      </div>
    `;
    listaRend.appendChild(div);
  });

  AT.getLotesArchivados().forEach(lote => {
    const ing = AT.getIngresos(lote.id);
    const gas = AT.getGastos(lote.id);
    const balance = ing - gas;
    const div = document.createElement('div');
    div.className = 'list-item';
    div.style.opacity = '0.75';
    div.innerHTML = `
      <div style="flex:1;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:0.875rem;font-weight:600;">${lote.nombre} <span style="font-weight:500;color:var(--text-muted);">(archivado)</span></span>
          <span style="font-size:0.9375rem;font-weight:600;color:${balance >= 0 ? 'inherit' : 'var(--error)'};">
            ${balance >= 0 ? '+' : '-'}${AT.formatMoney(Math.abs(balance))}
          </span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="display:flex;gap:12px;">
            <span style="font-size:0.8125rem;color:var(--text-muted);">Ingresos: ${AT.formatMoney(ing)}</span>
            <span style="font-size:0.8125rem;color:var(--text-muted);">Gastos: ${AT.formatMoney(gas)}</span>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" data-restaurar-lote="${lote.id}" style="font-size:0.8125rem;">Restaurar</button>
        </div>
      </div>
    `;
    listaRend.appendChild(div);
  });

  listaRend.addEventListener('click', async e => {
    const btn = e.target.closest('[data-restaurar-lote]');
    if (!btn) return;
    try {
      await AT.restaurarLote(Number(btn.dataset.restaurarLote));
      AT.toast('Cuartel restaurado');
      location.reload();
    } catch (err) {
      AT.toast('No se pudo restaurar: ' + err.message, 'error');
    }
  });

  document.getElementById('btn-export-csv').addEventListener('click', () => {
    AT.exportarCSV();
    AT.toast('Reporte CSV descargado');
  });
  document.getElementById('btn-export-json').addEventListener('click', () => {
    AT.exportarDatos();
    AT.toast('Backup JSON descargado');
  });
});
