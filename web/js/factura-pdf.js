/* ============================================
   AGROTECH - LA FACTURA EN PANTALLA Y EN PDF
   Recibe la factura como la devuelve la API: los datos son los que quedaron guardados al emitirla.
   ============================================ */
/* exported FacturaPDF */
const FacturaPDF = (function () {
  'use strict';

  const NOMBRES = {
    FA: 'Factura A',
    FB: 'Factura B',
    NCA: 'Nota de crédito A',
    NCB: 'Nota de crédito B'
  };
  const CODIGOS = { FA: '01', FB: '06', NCA: '03', NCB: '08' };
  const CONDICIONES = {
    responsable_inscripto: 'Responsable inscripto',
    monotributo: 'Monotributo',
    exento: 'Exento',
    consumidor_final: 'Consumidor final'
  };
  const { cent } = Contable;
  const numeracion = f => `${String(f.puntoVenta).padStart(5, '0')}-${String(f.numero).padStart(8, '0')}`;
  const documento = d =>
    !d ? '' : d.length === 11 ? `CUIT: ${d.slice(0, 2)}-${d.slice(2, 10)}-${d[10]}` : `DNI: ${d}`;
  const esB = f => f.tipo.endsWith('B');

  // En la B los precios van con el IVA adentro. El último renglón de cada alícuota lleva la
  // diferencia de centavos, para que la suma sea el total que autorizó ARCA.
  function renglones(f) {
    if (!esB(f)) return f.renglones.map(r => ({ ...r, importe: r.neto }));
    const quedan = new Map(f.alicuotas.map(a => [a.alicuota, cent(a.neto) + cent(a.iva)]));
    return f.renglones.map((r, i) => {
      const ultimo = !f.renglones.slice(i + 1).some(x => x.alicuota === r.alicuota);
      const conIva = ultimo ? quedan.get(r.alicuota) : Math.round(cent(r.neto) * (1 + r.alicuota / 100));
      quedan.set(r.alicuota, quedan.get(r.alicuota) - conIva);
      return { ...r, precio: conIva / 100 / r.cantidad, importe: conIva / 100 };
    });
  }

  const totales = f =>
    esB(f)
      ? [['Total', f.total]]
      : [
          ['Neto gravado', f.neto],
          ...f.alicuotas.map(a => [`IVA ${Contable.numero(a.alicuota)} %`, a.iva]),
          ['Total', f.total]
        ];

  function imagenQr(texto) {
    const div = document.createElement('div');
    const qr = new QRCode(div, { text: texto, width: 400, height: 400, correctLevel: QRCode.CorrectLevel.M });
    const canvas = div.querySelector('canvas');
    return canvas ? canvas.toDataURL('image/png') : qr._el.querySelector('img').src;
  }

  function descargar(f) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const { emisor, cliente } = f;
    const fecha = AgroTech.formatDate;
    const plata = n => n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const qr = f.qr && imagenQr(f.qr);
    const letra = f.tipo.slice(-1);
    const derecha = t => ({ content: t, styles: { halign: 'right' } });

    ['ORIGINAL', 'DUPLICADO'].forEach((copia, i) => {
      if (i) doc.addPage();
      const primera = doc.getNumberOfPages();
      const encabezado = () => {
        doc.setDrawColor(90).setTextColor(20).setLineWidth(0.3);
        doc.rect(10, 12, 190, 46).line(105, 28, 105, 58).rect(96, 12, 18, 16);
        doc.setFont('helvetica', 'bold').setFontSize(22).text(letra, 105, 21, { align: 'center' });
        doc.setFontSize(6).text(`COD. ${CODIGOS[f.tipo]}`, 105, 25.5, { align: 'center' });
        doc.setFontSize(9).text(copia, 200, 9, { align: 'right' });
        doc.setFontSize(12).text(emisor.razonSocial, 14, 20, { maxWidth: 78 });
        doc.setFont('helvetica', 'normal').setFontSize(8.5);
        doc.text(emisor.domicilio, 14, 36, { maxWidth: 86 });
        doc.text(`Condición frente al IVA: ${CONDICIONES[emisor.condicion]}`, 14, 53);
        doc
          .setFont('helvetica', 'bold')
          .setFontSize(13)
          .text(f.tipo.startsWith('NC') ? 'NOTA DE CRÉDITO' : 'FACTURA', 120, 20);
        doc.setFontSize(10).text(`N.º ${numeracion(f)}`, 120, 27);
        doc.setFont('helvetica', 'normal').setFontSize(8.5);
        doc.text(`Fecha de emisión: ${fecha(f.fecha)}`, 120, 34);
        doc.text(documento(emisor.cuit), 120, 41);
        doc.text(`Ingresos Brutos: ${emisor.ingresosBrutos}`, 120, 47);
        doc.text(`Inicio de actividades: ${fecha(emisor.inicioActividades)}`, 120, 53);
        doc.rect(10, 60, 190, 24);
        doc.text(`Cliente: ${cliente.razonSocial}`, 14, 66, { maxWidth: 115 });
        doc.text(documento(cliente.documento), 135, 66);
        doc.text(`Condición frente al IVA: ${CONDICIONES[cliente.condicion]}`, 135, 72);
        if (cliente.domicilio) doc.text(`Domicilio: ${cliente.domicilio}`, 14, 72, { maxWidth: 115 });
        if (f.asociada) {
          doc.text(
            `Corrige: ${NOMBRES[f.asociada.tipo]} ${numeracion(f.asociada)} del ${fecha(f.asociada.fecha)}`,
            14,
            81
          );
        }
        if (f.ambiente === 'prueba') {
          doc.setTextColor(200, 120, 110).setFont('helvetica', 'bold').setFontSize(44);
          doc.text('SIN VALIDEZ FISCAL', 38, 215, { angle: 40 });
          doc.setTextColor(20).setFont('helvetica', 'normal');
        }
      };
      doc.autoTable({
        startY: 88,
        margin: { left: 10, right: 10, top: 88, bottom: 62 },
        head: [['Descripción', ...['Cantidad', esB(f) ? 'Precio' : 'Precio sin IVA', 'IVA', 'Importe'].map(derecha)]],
        body: renglones(f).map(r => [
          r.descripcion,
          `${Contable.numero(r.cantidad)} ${r.unidad}`,
          plata(r.precio),
          `${Contable.numero(r.alicuota)} %`,
          plata(r.importe)
        ]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [11, 99, 73] },
        columnStyles: Object.fromEntries([1, 2, 3, 4].map(c => [c, { halign: 'right' }])),
        didDrawPage: encabezado
      });
      // Totales y CAE van al pie de la última hoja de cada copia.
      const lista = totales(f);
      lista.forEach(([rotulo, valor], n) => {
        const y = 246 - (lista.length - 1 - n) * 6;
        const esTotal = n === lista.length - 1;
        doc.setFont('helvetica', esTotal ? 'bold' : 'normal').setFontSize(esTotal ? 11 : 9);
        doc.text(rotulo, 140, y).text(`$ ${plata(valor)}`, 200, y, { align: 'right' });
      });
      if (esB(f)) {
        doc.setFont('helvetica', 'bold').setFontSize(8);
        doc.text('Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)', 10, 240);
        doc.setFont('helvetica', 'normal').text(`IVA Contenido: $ ${plata(f.iva)}`, 10, 245);
      }
      doc.line(10, 251, 200, 251);
      if (qr) doc.addImage(qr, 'PNG', 10, 254, 32, 32);
      doc.setFont('helvetica', 'bold').setFontSize(10);
      doc.text(f.ambiente === 'prueba' ? 'Comprobante de prueba' : 'Comprobante autorizado', 48, 262);
      doc.text(`CAE N.º ${f.cae}`, 200, 262, { align: 'right' });
      doc.setFont('helvetica', 'normal').setFontSize(9);
      doc.text(`Vencimiento del CAE: ${fecha(f.caeVencimiento)}`, 200, 268, { align: 'right' });
      const hojas = doc.getNumberOfPages() - primera + 1;
      for (let h = 1; hojas > 1 && h <= hojas; h += 1) {
        doc.setPage(primera + h - 1);
        doc.setFontSize(8).text(`Hoja ${h} de ${hojas}`, 200, 290, { align: 'right' });
      }
      doc.setPage(doc.getNumberOfPages());
    });
    doc.save(`${f.tipo}-${numeracion(f)}${f.ambiente === 'prueba' ? '-prueba' : ''}.pdf`);
  }

  return { NOMBRES, CODIGOS, CONDICIONES, numeracion, documento, esB, renglones, totales, descargar };
})();
