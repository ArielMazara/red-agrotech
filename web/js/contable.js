/* ============================================
   AGROTECH - LO QUE COMPARTEN IVA Y CONTABILIDAD
   Formatos de importes y meses, y el diálogo de confirmación (#dlg-confirmar).
   ============================================ */
/* exported Contable */
const Contable = (function () {
  'use strict';

  const numero = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
  const pesos = n => (n < 0 ? '−' : '') + '$ ' + numero(Math.abs(n));
  const cent = n => Math.round((Number(n) || 0) * 100);
  const hoy = () => new Date().toLocaleDateString('en-CA');
  const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

  // Los meses van como 'AAAA-MM'.
  const correr = (p, pasos) => {
    const [a, m] = p.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1 + pasos, 1)).toISOString().slice(0, 7);
  };
  const nombreMes = (p, formato = { month: 'long', year: 'numeric' }) => {
    const texto = new Date(`${p}-01T12:00:00Z`).toLocaleDateString('es-AR', { ...formato, timeZone: 'UTC' });
    return texto.replace(' de ', ' ');
  };
  // El mes que viene en la dirección (?periodo=), o el actual.
  const mesPedido = () => {
    const pedido = new URLSearchParams(location.search).get('periodo') || '';
    return /^20\d{2}-(0[1-9]|1[0-2])$/.test(pedido) ? pedido : hoy().slice(0, 7);
  };

  function confirmar(titulo, texto, boton) {
    const $ = id => document.getElementById(id);
    $('titulo-confirmar').textContent = titulo;
    $('texto-confirmar').textContent = texto;
    $('si-confirmar').textContent = boton;
    const dlg = $('dlg-confirmar');
    dlg.returnValue = 'no';
    dlg.showModal();
    return new Promise(listo => {
      dlg.addEventListener('close', () => listo(dlg.returnValue === 'si'), { once: true });
    });
  }

  return { numero, pesos, cent, hoy, mayuscula, correr, nombreMes, mesPedido, confirmar };
})();
