/* ============================================
   AGROTECH - ARCHIVOS
   Prepara fotos y PDF para mandarlos a la API, y arma planillas y descargas.
   ============================================ */
/* exported Archivos */
const Archivos = (function () {
  'use strict';

  const MAXIMO = 10 * 1024 * 1024;

  const aBase64 = blob =>
    new Promise((listo, falla) => {
      const lector = new FileReader();
      lector.onload = () => listo(lector.result.split(',')[1]);
      lector.onerror = () => falla(new Error('No se pudo leer el archivo'));
      lector.readAsDataURL(blob);
    });

  // Las fotos del celular pesan varios MB: se achican antes de mandarlas, para no gastar datos en el campo.
  async function achicar(archivo) {
    const imagen = await createImageBitmap(archivo).catch(() => {
      throw new Error('No se pudo abrir la foto. Probá con un JPG, un PNG o un PDF.');
    });
    const escala = Math.min(1, 2000 / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    return new Promise((listo, falla) =>
      lienzo.toBlob(b => (b ? listo(b) : falla(new Error('No se pudo leer la foto'))), 'image/jpeg', 0.85)
    );
  }

  // Devuelve lo que espera la API. Una foto sale siempre como JPG.
  async function preparar(archivo) {
    const esPdf = archivo.type === 'application/pdf';
    if (!esPdf && !archivo.type.startsWith('image/')) throw new Error('Tiene que ser una foto o un PDF.');
    if (esPdf && archivo.size > MAXIMO) throw new Error('El PDF pesa más de 10 MB. Probá con una foto.');
    const listo = esPdf ? archivo : await achicar(archivo);
    return {
      archivoBase64: await aBase64(listo),
      formato: listo.type,
      tamano: listo.size,
      nombre: esPdf ? archivo.name : `${archivo.name.replace(/\.[^.]*$/, '') || 'foto'}.jpg`
    };
  }

  function guardar(blob, nombre) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // Planillas CSV. Un texto que empieza con = + - @ se ejecutaría como fórmula.
  const celda = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const texto = v => celda(/^[=+\-@\t\r]/.test(v || '') ? `'${v}` : v);
  const importe = n => celda(n.toFixed(2).replace('.', ','));
  const planilla = filas =>
    new Blob(['\ufeff' + filas.map(f => f.join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });

  return { preparar, guardar, celda, texto, importe, planilla };
})();
