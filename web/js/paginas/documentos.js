/* ============================================
   AGROTECH - PANTALLA DE DOCUMENTOS (documentos.html)
   Con ?vinculo=envio-12 muestra solo los de ese movimiento; así se entra desde Gastos, Envíos, IVA, etc.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { pesos, hoy, mayuscula, correr, nombreMes, confirmar } = Contable;
  const $ = id => document.getElementById(id);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const TIPOS = {
    factura: 'Factura',
    remito: 'Remito',
    dtv: 'DTV-e',
    certificado: 'Certificado',
    contrato: 'Contrato',
    extracto: 'Extracto',
    otro: 'Documento'
  };
  const GRUPOS = {
    comprobante: 'Compras y ventas',
    envio: 'Envíos',
    gasto: 'Gastos sin comprobante',
    ingreso: 'Ingresos sin comprobante',
    certificacion: 'Certificaciones'
  };
  const TIPO_SUGERIDO = {
    comprobante: 'factura',
    gasto: 'factura',
    ingreso: 'otro',
    envio: 'dtv',
    certificacion: 'certificado'
  };
  const KB_POR_FOTO = 500;

  const parametros = new URLSearchParams(location.search);
  const pedido = parametros.get('periodo') || '';
  const estado = {
    vinculo: parametros.get('vinculo'),
    periodo: /^20\d{2}-(0[1-9]|1[0-2])$/.test(pedido) ? pedido : hoy().slice(0, 7),
    documentos: [],
    faltan: [],
    movimiento: null,
    espacio: null
  };

  const conGuiones = c => (c ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : '');
  const diaMes = f => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
  const claveDe = v => (v ? `${v.tipo}-${v.id}` : '');
  const esPdf = d => d.formato === 'application/pdf';
  const titulo = d => `${TIPOS[d.tipo]} de ${d.nombre}`;
  const decimal = n => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  const peso = b => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${decimal(b / 1048576)} MB`);
  const sinAcentos = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  function nombreMovimiento(m) {
    if (m.tipo === 'comprobante')
      return `${m.clase === 'venta' ? 'Venta a' : 'Compra a'} ${m.nombre}, ${diaMes(m.fecha)}`;
    if (m.tipo === 'gasto') return `Gasto: ${m.detalle}, ${diaMes(m.fecha)}`;
    if (m.tipo === 'ingreso') return `Ingreso de ${pesos(Number(m.importe))}, ${diaMes(m.fecha)}`;
    if (m.tipo === 'envio') return `Envío a ${m.nombre}, ${diaMes(m.fecha)}`;
    return m.nombre;
  }

  // ---------- Carga ----------
  let vuelta = 0;
  async function cargar() {
    const esta = (vuelta += 1);
    const filtro = estado.vinculo ? { vinculo: estado.vinculo } : estado.periodo ? { periodo: estado.periodo } : {};
    try {
      const datos = await AgroAPI.getDocumentos(filtro);
      // Si mientras tanto se cambió de mes, esta respuesta ya no sirve.
      if (esta !== vuelta) return;
      Object.assign(estado, datos);
      $('error-carga').hidden = true;
      $('contenido').hidden = false;
      dibujar();
    } catch (err) {
      if (esta !== vuelta) return;
      $('error-carga').textContent = `No se pudieron cargar los documentos: ${err.message}`;
      $('error-carga').hidden = false;
      $('contenido').hidden = true;
      $('btn-subir').hidden = true;
      $('btn-zip').hidden = true;
    }
  }

  const icono = d =>
    `<span class="ext${esPdf(d) ? ' pdf' : ''}" aria-hidden="true">${esPdf(d) ? 'PDF' : 'FOTO'}</span>`;
  const correspondeA = d =>
    d.vinculo ? escapeHtml(nombreMovimiento(d.vinculo)) : '<span class="sin">Sin vincular</span>';

  function filtrados() {
    const texto = sinAcentos($('buscar').value.trim());
    const digitos = texto.replace(/[\s-]/g, '');
    const tipo = $('filtro-tipo').value;
    return estado.documentos.filter(d => {
      if (tipo && d.tipo !== tipo) return false;
      if (!texto) return true;
      if (/^\d{3,}$/.test(digitos) && (d.cuit || '').includes(digitos)) return true;
      const donde = [d.nombre, d.detalle, d.archivo, TIPOS[d.tipo], d.vinculo && nombreMovimiento(d.vinculo)];
      return sinAcentos(donde.filter(Boolean).join(' ')).includes(texto);
    });
  }

  function dibujarTabla() {
    const lista = filtrados();
    if (!lista.length) {
      const filtrando = $('buscar').value.trim() || $('filtro-tipo').value;
      const donde = estado.periodo && !estado.vinculo ? ` en ${nombreMes(estado.periodo)}` : '';
      const texto = estado.vinculo
        ? 'Todavía no tiene documentos.'
        : `No hay documentos ${filtrando ? 'con esa búsqueda' : 'guardados'}${donde}.`;
      const ampliar = donde && filtrando;
      $('tabla').innerHTML =
        `<p class="vacio">${texto}${ampliar ? '<br><button type="button" class="enlace" data-accion="todos">Buscar en todos los meses</button>' : ''}</p>`;
      return;
    }
    const filas = lista.map(
      d => `<tr>
        <td><div class="arch">${icono(d)}<div><button type="button" class="enlace" data-accion="ver" data-id="${d.id}">${escapeHtml(titulo(d))}</button>
          <small>${escapeHtml(d.detalle || d.archivo)}</small><small class="solo-celular">${AT.formatDate(d.fecha)}. ${correspondeA(d)}</small></div></div></td>
        <td class="sec">${AT.formatDate(d.fecha)}</td>
        <td class="sec">${correspondeA(d)}</td></tr>`
    );
    $('tabla').innerHTML =
      `<table><thead><tr><th>Documento</th><th class="sec">Fecha</th><th class="sec">Corresponde a</th></tr></thead><tbody>${filas.join('')}</tbody></table>`;
  }

  function dibujar() {
    const { disponible, espacio, faltan, movimiento } = estado;
    $('sin-servicio').hidden = disponible;
    $('btn-subir').hidden = !disponible;
    $('btn-zip').hidden = !!estado.vinculo || !estado.periodo || !disponible;
    $('solo-de').hidden = !movimiento;
    if (movimiento) $('solo-de-texto').textContent = nombreMovimiento(movimiento);
    $('filtros').hidden = !!estado.vinculo;
    $('caja-faltan').hidden = !!estado.vinculo || !estado.periodo;
    $('faltan').innerHTML = faltan.length
      ? faltan
          .map(
            f => `<li><b>${escapeHtml(f.nombre)}</b><p>Factura del ${AT.formatDate(f.fecha)}, ${pesos(f.importe)}.</p>
          ${disponible ? `<button type="button" class="enlace" data-accion="subir" data-vinculo="comprobante-${f.id}">Subir el archivo</button>` : ''}</li>`
          )
          .join('')
      : '<li><p>Ninguna compra del mes está sin su archivo.</p></li>';
    const libre = Math.max(0, espacio.limite - espacio.usado);
    const lleno = espacio.usado >= espacio.limite * 0.8;
    const fotos = Math.floor(libre / 1024 / KB_POR_FOTO / 10) * 10;
    $('espacio').innerHTML = `<b>${decimal(espacio.usado / 1048576)} MB de ${decimal(espacio.limite / 1048576)} MB</b>
      <progress max="${espacio.limite}" value="${espacio.usado}" aria-label="Espacio usado"></progress>
      <p>${lleno ? 'Queda poco espacio. ' : ''}Entran unas ${fotos.toLocaleString('es-AR')} fotos más.</p>`;
    dibujarTabla();
  }

  // ---------- Subir y corregir ----------
  const form = $('form-documento');
  const F = form.elements;
  const error = form.querySelector('.error');
  const AYUDA = 'Foto o PDF, hasta 10 MB.';
  let editando = null;
  let elegido = null;
  let movimientos = [];

  function dibujarMovimientos(actual) {
    if (actual && !movimientos.some(m => claveDe(m) === claveDe(actual))) movimientos.unshift(actual);
    const grupos = Object.entries(GRUPOS).map(([tipo, nombre]) => {
      const suyos = movimientos.filter(m => m.tipo === tipo);
      if (!suyos.length) return null;
      const grupo = document.createElement('optgroup');
      grupo.label = nombre;
      grupo.append(...suyos.map(m => new Option(nombreMovimiento(m), claveDe(m))));
      return grupo;
    });
    F.vinculo.replaceChildren(new Option('Ningún movimiento', ''), ...grupos.filter(Boolean));
    F.vinculo.value = claveDe(actual);
  }

  // Completa con los datos del movimiento lo que no se escribió a mano.
  function proponer() {
    const m = movimientos.find(x => claveDe(x) === F.vinculo.value);
    if (editando) return;
    const poner = (campo, valor) => {
      if (!F[campo].dataset.manual) F[campo].value = valor || '';
    };
    poner('tipo', m ? TIPO_SUGERIDO[m.tipo] : 'factura');
    poner('fecha', m ? m.fecha : hoy());
    poner('nombre', m && (m.tipo === 'certificacion' ? m.detalle || m.nombre : m.nombre));
    poner('cuit', m && conGuiones(m.cuit));
  }

  async function abrirFormulario(documento, clave) {
    try {
      movimientos = await AgroAPI.getMovimientosDocumentos();
    } catch (err) {
      avisar(err.message, 'error');
      return;
    }
    editando = documento || null;
    elegido = null;
    form.reset();
    for (const campo of form.querySelectorAll('[data-manual]')) delete campo.dataset.manual;
    error.textContent = '';
    $('elegido').textContent = AYUDA;
    $('soltar').hidden = !!editando;
    $('titulo-documento').textContent = editando ? 'Corregir documento' : 'Subir documento';
    $('btn-guardar').textContent = editando ? 'Guardar cambios' : 'Guardar documento';
    F.vinculo.disabled = !!(editando && editando.cerrado);
    if (editando) {
      dibujarMovimientos(editando.vinculo);
      F.tipo.value = editando.tipo;
      F.fecha.value = editando.fecha;
      F.nombre.value = editando.nombre;
      F.cuit.value = conGuiones(editando.cuit);
      F.detalle.value = editando.detalle || '';
    } else {
      dibujarMovimientos(estado.movimiento);
      if (clave) F.vinculo.value = clave;
      proponer();
    }
    $('dlg-documento').showModal();
    $('dlg-documento').scrollTop = 0;
  }

  let eleccion = 0;
  async function elegir(archivo) {
    if (!archivo) return;
    const esta = (eleccion += 1);
    error.textContent = '';
    elegido = null;
    $('elegido').textContent = 'Preparando el archivo…';
    try {
      const listo = await Archivos.preparar(archivo);
      if (esta !== eleccion) return;
      elegido = listo;
      $('elegido').textContent = `${listo.nombre} (${peso(listo.tamano)})`;
    } catch (err) {
      if (esta !== eleccion) return;
      $('elegido').textContent = AYUDA;
      error.textContent = err.message;
    }
  }
  for (const id of ['entrada-foto', 'entrada-archivo']) {
    $(id).addEventListener('change', e => {
      elegir(e.target.files[0]);
      e.target.value = '';
    });
  }
  const zona = $('soltar');
  zona.addEventListener('dragover', e => {
    e.preventDefault();
    zona.classList.add('sobre');
  });
  zona.addEventListener('dragleave', () => zona.classList.remove('sobre'));
  zona.addEventListener('drop', e => {
    e.preventDefault();
    zona.classList.remove('sobre');
    elegir(e.dataTransfer.files[0]);
  });
  form.addEventListener('input', e => {
    if (e.target === F.vinculo) proponer();
    else if (e.target.name) e.target.dataset.manual = '1';
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const boton = $('btn-guardar');
    error.textContent = '';
    boton.disabled = true;
    const rotulo = boton.textContent;
    boton.textContent = 'Guardando…';
    try {
      if (!editando && !elegido) throw new Error('Elegí una foto o un PDF.');
      if (!F.fecha.value) throw new Error('Falta la fecha.');
      if (!F.nombre.value.trim()) throw new Error('Falta de quién es.');
      const [tipo, id] = F.vinculo.value.split('-');
      const datos = {
        tipo: F.tipo.value,
        fecha: F.fecha.value,
        nombre: F.nombre.value,
        cuit: F.cuit.value.trim() || null,
        detalle: F.detalle.value.trim() || null,
        vinculo: id ? { tipo, id: Number(id) } : null
      };
      const guardado = editando
        ? await AgroAPI.corregirDocumento(editando.id, datos)
        : await AgroAPI.subirDocumento({
            ...datos,
            archivoBase64: elegido.archivoBase64,
            archivo: elegido.nombre
          });
      $('dlg-documento').close();
      // Se muestra el mes donde quedó, para que se vea que está.
      if (!estado.vinculo && estado.periodo) elegirMes(guardado.periodo);
      await cargar();
      avisar(editando ? 'Cambios guardados' : 'Documento guardado');
    } catch (err) {
      error.textContent = err.message;
      error.scrollIntoView({ block: 'nearest' });
    } finally {
      boton.disabled = false;
      boton.textContent = rotulo;
    }
  });

  // ---------- Ver, descargar y borrar ----------
  let abierto = null;

  async function traer(d) {
    const { url } = await AgroAPI.getEnlaceDocumento(d.id);
    const res = await fetch(url).catch(() => null);
    if (!res || !res.ok) throw new Error('No se pudo traer el archivo. Probá de nuevo.');
    // El formato es el que revisó la API al subirlo, no el que diga la respuesta.
    return new Blob([await res.arrayBuffer()], { type: d.formato });
  }

  const soltarVista = () => {
    if (abierto && abierto.direccion) URL.revokeObjectURL(abierto.direccion);
    abierto = null;
    $('vista').replaceChildren();
  };
  $('dlg-ver').addEventListener('close', soltarVista);

  async function ver(id) {
    const d = estado.documentos.find(x => x.id === id);
    if (!d) return;
    soltarVista();
    const este = (abierto = { d });
    $('titulo-ver').textContent = titulo(d);
    $('datos').innerHTML = [
      ['Fecha', AT.formatDate(d.fecha)],
      ['CUIT', conGuiones(d.cuit) || 'Sin CUIT'],
      ['Detalle', escapeHtml(d.detalle || 'Sin detalle')],
      ['Corresponde a', correspondeA(d)],
      ['Archivo', `${escapeHtml(d.archivo)}, ${peso(d.tamano)}`]
    ]
      .map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`)
      .join('');
    $('btn-borrar').hidden = d.cerrado;
    $('nota-cerrado').textContent = d.cerrado
      ? 'El movimiento es de un mes cerrado: este documento no se puede borrar.'
      : '';
    $('btn-descargar').disabled = true;
    $('vista').innerHTML = '<p class="nota">Abriendo…</p>';
    if (!$('dlg-ver').open) $('dlg-ver').showModal();
    $('dlg-ver').scrollTop = 0;
    try {
      const blob = await traer(d);
      if (abierto !== este) return;
      este.blob = blob;
      este.direccion = URL.createObjectURL(blob);
      let vista;
      if (!esPdf(d)) {
        vista = document.createElement('img');
        vista.alt = titulo(d);
        vista.src = este.direccion;
      } else if (navigator.pdfViewerEnabled) {
        vista = document.createElement('iframe');
        vista.title = titulo(d);
        vista.src = este.direccion;
      } else {
        // Hay celulares que no muestran un PDF adentro de una página.
        vista = document.createElement('p');
        vista.className = 'nota';
        vista.textContent = 'Este navegador no muestra PDF acá. Descargalo para verlo.';
      }
      $('vista').replaceChildren(vista);
      $('btn-descargar').disabled = false;
    } catch (err) {
      if (abierto === este) $('vista').innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    }
  }

  const EXTENSION = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const limpiar = t =>
    t
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  function nombreArchivo(d) {
    const numero = (d.vinculo && d.vinculo.numero) || '';
    const nombre = limpiar(`${d.fecha} ${titulo(d)} ${numero}`).slice(0, 110);
    return `${nombre.replace(/[. ]+$/, '')}.${EXTENSION[d.formato]}`;
  }

  // ---------- El mes para el contador ----------
  function carpeta(d) {
    const v = d.vinculo;
    if (!v) return 'Otros';
    if (v.tipo === 'envio') return 'Envíos';
    if (v.tipo === 'gasto' || (v.tipo === 'comprobante' && v.clase === 'compra')) return 'Compras y gastos';
    if (v.tipo === 'ingreso' || v.tipo === 'comprobante') return 'Ventas e ingresos';
    return 'Otros';
  }

  function abrirZip() {
    if (!estado.documentos.length) return avisar('No hay documentos en este mes', 'info');
    const grupos = {};
    for (const d of estado.documentos) (grupos[carpeta(d)] ||= []).push(d);
    $('titulo-zip').textContent = `${mayuscula(nombreMes(estado.periodo))} para el contador`;
    $('lista-zip').innerHTML =
      Object.entries(grupos)
        .map(([nombre, l]) => `<li><b>${nombre}</b><p>${l.map(d => escapeHtml(titulo(d))).join('<br>')}</p></li>`)
        .join('') + '<li><b>Índice</b><p>Planilla con fecha, tipo, CUIT, nombre, importe y archivo.</p></li>';
    const n = estado.faltan.length;
    $('faltan-zip').hidden = !n;
    $('faltan-zip').textContent =
      `${n === 1 ? 'A 1 compra le' : `A ${n} compras les`} falta el archivo. El índice lo indica.`;
    $('error-zip').textContent = '';
    $('dlg-zip').showModal();
  }

  async function bajarZip(boton) {
    const { periodo, documentos, faltan } = estado;
    const { celda, texto, importe } = Archivos;
    boton.disabled = true;
    $('error-zip').textContent = '';
    try {
      const zip = new JSZip();
      const usados = new Set();
      const filas = [
        ['Fecha', 'Tipo', 'CUIT', 'Nombre', 'Detalle', 'Corresponde a', 'Número', 'Importe', 'Archivo'].map(celda)
      ];
      const orden = [...documentos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
      for (const [i, d] of orden.entries()) {
        boton.textContent = `Preparando ${i + 1} de ${orden.length}…`;
        let ruta = `${carpeta(d)}/${nombreArchivo(d)}`;
        for (let n = 2; usados.has(ruta); n += 1)
          ruta = `${carpeta(d)}/${nombreArchivo(d)}`.replace(/(\.\w+)$/, ` (${n})$1`);
        usados.add(ruta);
        zip.file(ruta, await traer(d));
        const v = d.vinculo || {};
        filas.push([
          celda(AT.formatDate(d.fecha)),
          celda(TIPOS[d.tipo]),
          celda(conGuiones(d.cuit)),
          texto(d.nombre),
          texto(d.detalle),
          texto(d.vinculo ? nombreMovimiento(d.vinculo) : 'Sin vincular'),
          celda(v.numero),
          v.importe === undefined ? celda('') : importe(Number(v.importe)),
          texto(ruta)
        ]);
      }
      for (const f of faltan) {
        filas.push([
          celda(AT.formatDate(f.fecha)),
          celda('Factura'),
          celda(conGuiones(f.cuit)),
          texto(f.nombre),
          celda(''),
          celda('Compra'),
          celda(f.numero),
          importe(f.importe),
          celda('FALTA EL ARCHIVO')
        ]);
      }
      zip.file('Indice.csv', Archivos.planilla(filas));
      Archivos.guardar(await zip.generateAsync({ type: 'blob' }), `documentos-${periodo}.zip`);
      $('dlg-zip').close();
      avisar('ZIP descargado');
    } catch (err) {
      $('error-zip').textContent = err.message;
    } finally {
      boton.disabled = false;
      boton.textContent = 'Descargar ZIP';
    }
  }

  // ---------- Botones ----------
  function elegirMes(periodo) {
    if (periodo && ![...$('filtro-mes').options].some(o => o.value === periodo)) {
      $('filtro-mes').append(new Option(mayuscula(nombreMes(periodo)), periodo));
    }
    estado.periodo = periodo;
    $('filtro-mes').value = periodo;
    history.replaceState(null, '', periodo ? `?periodo=${periodo}` : location.pathname);
  }

  const acciones = {
    subir: b => abrirFormulario(null, b.dataset.vinculo),
    foto: () => $('entrada-foto').click(),
    archivo: () => $('entrada-archivo').click(),
    ver: b => ver(Number(b.dataset.id)),
    todos() {
      elegirMes('');
      cargar();
    },
    corregir() {
      const { d } = abierto;
      $('dlg-ver').close();
      abrirFormulario(d);
    },
    descargar: () => Archivos.guardar(abierto.blob, nombreArchivo(abierto.d)),
    async borrar() {
      const { d } = abierto;
      const seguro = await confirmar('¿Borrar este documento?', `${titulo(d)}. No se puede deshacer.`, 'Borrar');
      if (!seguro) return;
      try {
        await AgroAPI.borrarDocumento(d.id);
        $('dlg-ver').close();
        await cargar();
        avisar('Documento borrado');
      } catch (err) {
        avisar(err.message, 'error');
      }
    },
    zip: abrirZip,
    'bajar-zip': bajarZip
  };

  document.addEventListener('click', e => {
    const boton = e.target.closest('button');
    if (!boton) return;
    if (boton.dataset.accion) acciones[boton.dataset.accion](boton);
    else if ('cerrar' in boton.dataset) boton.closest('dialog').close();
  });

  const opcionesTipo = Object.entries(TIPOS).map(([v, t]) => [v, v === 'otro' ? 'Otro' : t]);
  F.tipo.replaceChildren(...opcionesTipo.map(([v, t]) => new Option(t, v)));
  $('filtro-tipo').replaceChildren(
    new Option('Todos los tipos', ''),
    ...opcionesTipo.map(([v, t]) => new Option(t, v))
  );
  const actual = hoy().slice(0, 7);
  $('filtro-mes').replaceChildren(
    new Option('Todos los meses', ''),
    ...Array.from({ length: 24 }, (_, i) => correr(actual, -i)).map(m => new Option(mayuscula(nombreMes(m)), m))
  );
  if (!estado.vinculo) elegirMes(estado.periodo);
  $('buscar').addEventListener('input', dibujarTabla);
  $('filtro-tipo').addEventListener('change', dibujarTabla);
  $('filtro-mes').addEventListener('change', () => {
    elegirMes($('filtro-mes').value);
    cargar();
  });

  AT.ready.then(cargar);
})();
