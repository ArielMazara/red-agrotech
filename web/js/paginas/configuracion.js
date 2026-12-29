document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;

  const productor = AgroAPI.getProductor();
  const txtProductor = document.getElementById('txt-productor');
  if (txtProductor && productor) txtProductor.textContent = `${productor.nombre} · ${productor.email}`;

  const inputTelefono = document.getElementById('input-telefono');
  if (inputTelefono && productor) inputTelefono.value = productor.telefono || '';
  document.getElementById('btn-guardar-telefono').addEventListener('click', async function () {
    const actualizado = await AgroAPI.actualizarPerfil({ telefono: inputTelefono.value.trim() });
    AgroAPI.actualizarProductorLocal(actualizado);
    AT.toast('Número guardado');
  });

  const toggleDark = document.getElementById('toggle-dark');
  if (document.documentElement.getAttribute('data-theme') === 'dark') {
    toggleDark.classList.add('active');
  }
  toggleDark.addEventListener('click', function () {
    AT.toggleTheme();
    this.classList.toggle('active');
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    AT.exportarDatos();
    AT.toast('Backup descargado');
  });
  document.getElementById('btn-export-csv').addEventListener('click', () => {
    AT.exportarCSV();
    AT.toast('Reporte CSV descargado');
  });

  document.getElementById('btn-descargar-mis-datos').addEventListener('click', async function () {
    try {
      const datos = await AgroAPI.exportarMisDatos();
      const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
      const enlace = document.createElement('a');
      enlace.href = URL.createObjectURL(blob);
      enlace.download = `agrotech-mis-datos-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      URL.revokeObjectURL(enlace.href);
      AT.toast('Tus datos se descargaron');
    } catch (err) {
      AT.toast('No se pudieron descargar tus datos: ' + err.message, 'error');
    }
  });

  const modalPassword = document.getElementById('modal-cambiar-password');
  const camposPassword = ['cp-actual', 'cp-nueva', 'cp-repetir'].map(id => document.getElementById(id));
  const errorPassword = document.getElementById('cp-error');
  const mostrarErrorPassword = texto => {
    errorPassword.textContent = texto;
    errorPassword.style.display = 'block';
  };
  const cerrarModalPassword = () => {
    modalPassword.classList.remove('active');
    camposPassword.forEach(c => {
      c.value = '';
    });
    errorPassword.style.display = 'none';
  };
  document.getElementById('btn-cambiar-password').addEventListener('click', () => {
    modalPassword.classList.add('active');
    camposPassword[0].focus();
  });
  document.getElementById('cp-cancelar').addEventListener('click', cerrarModalPassword);
  document.getElementById('cp-guardar').addEventListener('click', async function () {
    const [actual, nueva, repetir] = camposPassword.map(c => c.value);
    if (!actual || !nueva || !repetir) return mostrarErrorPassword('Completá los tres campos');
    if (nueva.length < 6) return mostrarErrorPassword('La contraseña nueva debe tener al menos 6 caracteres');
    if (nueva !== repetir) return mostrarErrorPassword('Las contraseñas nuevas no coinciden');
    if (nueva === actual) return mostrarErrorPassword('La contraseña nueva tiene que ser distinta de la actual');
    this.disabled = true;
    try {
      await AgroAPI.cambiarPassword(actual, nueva);
      cerrarModalPassword();
      AT.toast('Contraseña actualizada');
    } catch (err) {
      mostrarErrorPassword(err.message);
    } finally {
      this.disabled = false;
    }
  });

  const modalEliminar = document.getElementById('modal-eliminar-cuenta');
  const inputPassword = document.getElementById('ec-password');
  const errorEliminar = document.getElementById('ec-error');
  const cerrarModalEliminar = () => {
    modalEliminar.classList.remove('active');
    inputPassword.value = '';
    errorEliminar.style.display = 'none';
  };
  document.getElementById('btn-eliminar-cuenta').addEventListener('click', () => {
    modalEliminar.classList.add('active');
    inputPassword.focus();
  });
  document.getElementById('ec-cancelar').addEventListener('click', cerrarModalEliminar);
  document.getElementById('ec-confirmar').addEventListener('click', async function () {
    if (!inputPassword.value) {
      errorEliminar.textContent = 'Ingresá tu contraseña para confirmar';
      errorEliminar.style.display = 'block';
      return;
    }
    this.disabled = true;
    try {
      await AgroAPI.eliminarCuenta(inputPassword.value);
      AgroAPI.logout();
      location.href = 'login.html';
    } catch (err) {
      errorEliminar.textContent = err.message;
      errorEliminar.style.display = 'block';
      this.disabled = false;
    }
  });

  document.getElementById('btn-gastos-csv').addEventListener('click', () => {
    AT.exportarGastosCSV();
    AT.toast('Listado de gastos (CSV) descargado');
  });
  document.getElementById('btn-gastos-pdf').addEventListener('click', () => {
    AT.exportarGastosPDF();
    AT.toast('Listado de gastos (PDF) descargado');
  });
  document.getElementById('btn-ingresos-csv').addEventListener('click', () => {
    AT.exportarIngresosCSV();
    AT.toast('Listado de ingresos (CSV) descargado');
  });
  document.getElementById('btn-ingresos-pdf').addEventListener('click', () => {
    AT.exportarIngresosPDF();
    AT.toast('Listado de ingresos (PDF) descargado');
  });

  document.getElementById('input-import').addEventListener('change', function (e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function (evt) {
      AT.toast('Importando datos...');
      try {
        const res = await AT.importarDatos(evt.target.result);
        if (res.success) {
          AT.toast(
            `Importado: ${res.lotes} cuartel(es), ${res.gastos} gasto(s), ${res.ingresos} ingreso(s), ${res.inversiones} inversión(es)`
          );
          setTimeout(() => location.reload(), 1200);
        } else {
          AT.toast('Error al importar: ' + res.error, 'error');
        }
      } catch (err) {
        AT.toast('Error al importar: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  const historial = AT.getHistorial();
  const listaHist = document.getElementById('lista-historial');

  if (historial.length === 0) {
    listaHist.innerHTML = `
      <div class="empty-state" style="padding:20px;">
        <p class="empty-state-title">Sin actividad reciente</p>
        <p class="empty-state-desc">Los movimientos aparecerán aquí</p>
      </div>
    `;
  } else {
    const iconos = {
      gasto_registrado: 'receipt',
      ingreso_registrado: 'landmark',
      inversion_registrada: 'trending-up',
      inversion_vendida: 'banknote',
      trueque_interes: 'users',
      lote_creado: 'sprout',
      gasto_editado: 'pencil',
      gasto_eliminado: 'trash',
      ingreso_editado: 'pencil',
      ingreso_eliminado: 'trash',
      lote_archivado: 'box',
      asiento_registrado: 'receipt',
      asiento_corregido: 'pencil',
      asiento_eliminado: 'trash',
      comprobante_registrado: 'receipt',
      comprobante_corregido: 'pencil',
      comprobante_anulado: 'trash',
      documento_guardado: 'file-text',
      documento_borrado: 'trash',
      factura_emitida: 'receipt',
      facturacion_modo: 'key',
      password_cambiada: 'key'
    };
    const nombres = {
      gasto_registrado: 'Gasto registrado',
      ingreso_registrado: 'Ingreso registrado',
      inversion_registrada: 'Inversión registrada',
      inversion_vendida: 'Inversión vendida',
      trueque_interes: 'Contacto de trueque enviado',
      lote_creado: 'Cuartel agregado',
      gasto_editado: 'Gasto editado',
      gasto_eliminado: 'Gasto borrado',
      ingreso_editado: 'Ingreso editado',
      ingreso_eliminado: 'Ingreso borrado',
      lote_archivado: 'Cuartel archivado',
      asiento_registrado: 'Asiento registrado',
      asiento_corregido: 'Asiento corregido',
      asiento_eliminado: 'Asiento borrado',
      comprobante_registrado: 'Comprobante registrado',
      comprobante_corregido: 'Comprobante corregido',
      comprobante_anulado: 'Comprobante anulado',
      documento_guardado: 'Documento guardado',
      documento_borrado: 'Documento borrado',
      factura_emitida: 'Factura emitida',
      facturacion_modo: 'Modo de facturación cambiado',
      password_cambiada: 'Contraseña cambiada'
    };

    historial.slice(0, 20).forEach(h => {
      const div = document.createElement('div');
      div.className = 'list-item';
      div.style.padding = '10px 14px';
      div.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:1.1rem;">${AgroIcons.svg(iconos[h.tipo] || 'clipboard')}</span>
          <div>
            <p style="font-size:0.875rem;font-weight:600;">${nombres[h.tipo] || h.tipo}</p>
            <p style="font-size:0.8125rem;color:var(--text-muted);">${AT.formatDateTime(h.fecha)}</p>
          </div>
        </div>
      `;
      listaHist.appendChild(div);
    });
  }

  document.getElementById('btn-reset-all').addEventListener('click', function () {
    AT.confirmDialog('¿Cerrar la sesión actual?', () => {
      AT.logout();
    });
  });
});
