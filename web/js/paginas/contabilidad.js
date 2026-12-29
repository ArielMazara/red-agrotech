/* ============================================
   AGROTECH - PANTALLA DE CONTABILIDAD (contabilidad.html)
   Los asientos los arma el servidor desde gastos, ingresos, facturas, cheques e inversiones.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { numero, pesos, cent, hoy, mayuscula, correr, nombreMes, mesPedido, confirmar } = Contable;
  const $ = id => document.getElementById(id);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const GRUPOS = { 1: 'Activo', 2: 'Pasivo', 3: 'Patrimonio', 4: 'Ingresos', 5: 'Egresos' };
  const ORIGENES = {
    manual: 'Manual',
    comprobante: 'Factura',
    gasto: 'Gasto',
    pago: 'Pago',
    ingreso: 'Ingreso',
    cheque: 'Cheque',
    retencion: 'Retención',
    inversion: 'Inversión',
    venta_inversion: 'Inversión',
    iva: 'IVA'
  };

  const estado = { periodo: mesPedido(), solapa: 'diario', config: null, cuentas: [], diario: null, sumas: null };
  const importe = n => (n ? numero(n) : '');
  const cuentaDe = id => estado.cuentas.find(c => c.id === id);
  const diaMes = f => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
  const asientoDe = numeroAsiento => estado.diario.asientos.find(a => a.numero === numeroAsiento);
  const totalDe = a => a.lineas.reduce((s, l) => s + cent(l.debe), 0) / 100;

  // ---------- Carga ----------
  let vuelta = 0;
  async function cargar() {
    const esta = (vuelta += 1);
    $('mes').textContent = mayuscula(nombreMes(estado.periodo));
    history.replaceState(null, '', `?periodo=${estado.periodo}`);
    try {
      const config = await AgroAPI.getConfigContable();
      if (config && estado.periodo < config.periodoInicial) {
        estado.periodo = config.periodoInicial;
        $('mes').textContent = mayuscula(nombreMes(estado.periodo));
      }
      const [cuentas, diario, sumas, reglas] = config
        ? await Promise.all([
            AgroAPI.getCuentas(),
            AgroAPI.getDiario(estado.periodo),
            AgroAPI.getSumasYSaldos(estado.periodo),
            AgroAPI.getReglasCuenta()
          ])
        : [[], null, null, []];
      // Si mientras tanto se cambió de mes, esta respuesta ya no sirve.
      if (esta !== vuelta) return;
      Object.assign(estado, { config, cuentas, diario, sumas, reglas });
      $('error-carga').hidden = true;
      dibujar();
    } catch (err) {
      if (esta !== vuelta) return;
      $('error-carga').textContent = `No se pudo cargar la contabilidad: ${err.message}`;
      $('error-carga').hidden = false;
      $('contenido').hidden = true;
    }
  }

  function dibujar() {
    const { config, diario } = estado;
    $('sin-empezar').hidden = !!config;
    $('contenido').hidden = !config;
    for (const id of ['btn-ajustes', 'btn-pdf', 'btn-nuevo']) $(id).hidden = !config;
    $('estado').textContent = !config ? '' : diario.cerrado ? 'Mes cerrado' : 'Mes abierto';
    $('mes-anterior').disabled = !config || estado.periodo <= config.periodoInicial;
    $('mes-siguiente').disabled = !config || estado.periodo >= hoy().slice(0, 7);
    if (!config) return;
    $('btn-nuevo').disabled = diario.cerrado;
    dibujarDiario();
    dibujarPendientes();
    dibujarSumas();
    dibujarPlan();
    dibujarReglas();
    const elegida = $('cuenta-mayor').value;
    const usadas = estado.sumas.cuentas;
    $('cuenta-mayor').innerHTML = opciones(usadas);
    if (usadas.some(c => String(c.id) === elegida)) $('cuenta-mayor').value = elegida;
    dibujarMayor();
  }

  const opciones = lista =>
    lista.map(c => `<option value="${c.id}">${c.codigo} ${escapeHtml(c.nombre)}</option>`).join('');

  function botonDe(a) {
    if (estado.diario.cerrado) return '';
    if (a.origen === 'manual')
      return `<button type="button" class="enlace" data-accion="editar" data-n="${a.numero}">Editar</button>`;
    if (['gasto', 'comprobante', 'ingreso'].includes(a.origen) && cuentaCambiable(a))
      return `<button type="button" class="enlace" data-accion="clasificar" data-n="${a.numero}">Cambiar cuenta</button>`;
    return '';
  }

  // La cuenta de ingreso o egreso del asiento; la que usa la app (impuestos, gastos bancarios) no se elige.
  const cuentaCambiable = a => {
    const deResultado = a.lineas.map(l => cuentaDe(l.cuentaId)).filter(c => '45'.includes(c.codigo[0]));
    return deResultado.find(c => !c.fija || c.aClasificar) || (a.origen === 'gasto' ? null : deResultado[0]);
  };

  function dibujarDiario() {
    const { asientos, totales } = estado.diario;
    if (!asientos.length) {
      $('tabla-diario').innerHTML =
        '<p class="vacio">No hay movimientos este mes. Los asientos aparecen solos cuando cargás gastos, ingresos o facturas.</p>';
      return;
    }
    const renglon = l => {
      const c = cuentaDe(l.cuentaId);
      const clases = [l.haber ? 'haber' : '', c.aClasificar ? 'duda' : ''].join(' ').trim();
      const cuartel = l.loteId ? `<small>${escapeHtml(AT.getNombreLote(l.loteId))}</small>` : '';
      return `<tr><td></td><td class="${clases}">${escapeHtml(c.nombre)}${cuartel}</td><td class="num">${importe(l.debe)}</td><td class="num">${importe(l.haber)}</td></tr>`;
    };
    $('tabla-diario').innerHTML = `<table>
      <thead><tr><th>Fecha</th><th>Cuenta</th><th class="num">Debe</th><th class="num">Haber</th></tr></thead>
      ${asientos
        .map(
          a =>
            `<tbody class="asiento"><tr><td>${diaMes(a.fecha)}</td><td class="det" colspan="3">${a.numero}. ${escapeHtml(
              a.detalle
            )}<small>${ORIGENES[a.origen]}</small>${botonDe(a)}</td></tr>${a.lineas.map(renglon).join('')}</tbody>`
        )
        .join('')}
      <tfoot><tr><td></td><td>Total del mes</td><td class="num">${numero(totales.debe)}</td><td class="num">${numero(totales.haber)}</td></tr></tfoot></table>`;
  }

  function dibujarPendientes() {
    const { diario, periodo } = estado;
    const { revisar } = diario;
    const mes = nombreMes(periodo, { month: 'long' });
    const items = [];
    const item = (titulo, texto, boton = '') => items.push(`<li><b>${titulo}</b><p>${texto}</p>${boton}</li>`);
    const boton = (accion, texto, datos = '') =>
      `<button type="button" class="enlace" data-accion="${accion}" ${datos}>${texto}</button>`;

    if (diario.cerrado) {
      const esUltimo = diario.ultimoCerrado === periodo;
      item(
        `${mayuscula(mes)} está cerrado`,
        'Los asientos ya tienen número definitivo. Para corregir algo sin reabrir, cargá un ajuste en un mes abierto.',
        esUltimo ? boton('reabrir', 'Reabrir mes') : ''
      );
      $('pendientes').innerHTML = items.join('');
      return;
    }
    if (periodo === diario.periodoInicial && revisar.faltanSaldosIniciales) {
      item(
        'Faltan los saldos iniciales',
        'Cuánta plata, cheques y deudas había al empezar. Pedíselos a tu contador; si no hay, seguí sin cargarlos.',
        boton('saldos', 'Cargar saldos iniciales')
      );
    }
    for (const n of revisar.sinClasificar) {
      const a = asientoDe(n);
      item(
        'Gasto sin clasificar',
        `«${escapeHtml(a.detalle)}», por ${pesos(totalDe(a))}. No coincide con ninguna regla.`,
        a.origen === 'manual'
          ? boton('editar', 'Editar asiento', `data-n="${n}"`)
          : boton('clasificar', 'Elegir cuenta', `data-n="${n}"`)
      );
    }
    for (const r of revisar.rechazados) {
      item(
        'Cheque rechazado',
        `${pesos(r.monto)}, del ${diaMes(r.fecha)}. No arma asiento: vean con tu contador cómo registrarlo.`
      );
    }
    if (revisar.ivaSinCerrar) {
      item(
        `Falta cerrar el IVA de ${mes}`,
        'Al cerrarlo se arma el asiento de la liquidación.',
        `<a class="enlace" href="iva.html?periodo=${periodo}">Ir a IVA</a>`
      );
    }
    if (diario.siguiente < periodo) {
      item(
        `Primero va ${nombreMes(diario.siguiente)}`,
        'Los meses se cierran en orden.',
        boton('ir', 'Ir a ese mes', `data-periodo="${diario.siguiente}"`)
      );
    } else if (!revisar.sinClasificar.length && !revisar.ivaSinCerrar) {
      item(
        `Cerrar ${mes}`,
        'Cuando el contador lo revise. Los asientos se numeran y ya no cambian.',
        boton('cerrar', 'Cerrar mes')
      );
    }
    $('pendientes').innerHTML = items.join('');
  }

  // ---------- Mayor y sumas y saldos ----------
  let vueltaMayor = 0;
  async function dibujarMayor() {
    const esta = (vueltaMayor += 1);
    const id = $('cuenta-mayor').value;
    $('elegir-cuenta').hidden = !id;
    if (!id) {
      $('tabla-mayor').innerHTML = '<p class="vacio">Todavía no hay cuentas con movimientos.</p>';
      return;
    }
    try {
      const m = await AgroAPI.getMayor(id, estado.periodo, estado.periodo);
      if (esta !== vueltaMayor) return;
      const filas = m.movimientos.map(
        x =>
          `<tr><td>${diaMes(x.fecha)}</td><td>${escapeHtml(x.detalle)}<small>Asiento ${x.numero}</small></td><td class="num">${importe(x.debe)}</td><td class="num">${importe(x.haber)}</td><td class="num">${numero(x.saldo)}</td></tr>`
      );
      $('tabla-mayor').innerHTML = `<table>
        <thead><tr><th>Fecha</th><th>Detalle</th><th class="num">Debe</th><th class="num">Haber</th><th class="num">Saldo</th></tr></thead>
        <tbody><tr><td></td><td colspan="3">Saldo anterior</td><td class="num">${numero(m.saldoAnterior)}</td></tr>${filas.join('')}</tbody>
        <tfoot><tr><td></td><td colspan="3">Saldo de ${nombreMes(estado.periodo)}</td><td class="num">${numero(m.saldo)}</td></tr></tfoot></table>`;
    } catch (err) {
      if (esta === vueltaMayor) $('tabla-mayor').innerHTML = `<p class="vacio">${escapeHtml(err.message)}</p>`;
    }
  }

  function dibujarSumas() {
    const { cuentas, totales, desde } = estado.sumas;
    $('sumas').innerHTML = !cuentas.length
      ? '<p class="vacio">Todavía no hay movimientos.</p>'
      : `<table><thead><tr><th>Cuenta</th><th class="num">Debe</th><th class="num">Haber</th><th class="num">Saldo deudor</th><th class="num">Saldo acreedor</th></tr></thead>
        <tbody>${cuentas
          .map(
            c =>
              `<tr><td>${escapeHtml(c.nombre)}<small>${c.codigo}</small></td>${[c.debe, c.haber, c.deudor, c.acreedor].map(n => `<td class="num">${importe(n)}</td>`).join('')}</tr>`
          )
          .join('')}</tbody>
        <tfoot><tr><td>Total<small>Desde ${nombreMes(desde)}</small></td>${[totales.debe, totales.haber, totales.deudor, totales.acreedor].map(n => `<td class="num">${numero(n)}</td>`).join('')}</tr></tfoot></table>`;
  }

  // ---------- Plan y reglas ----------
  function dibujarPlan() {
    const fila = c =>
      `<tr class="${c.activa ? '' : 'apagada'}"><td>${c.codigo}</td><td>${escapeHtml(c.nombre)}${c.activa ? '' : '<small>Desactivada</small>'}</td><td class="num"><button type="button" class="enlace" data-accion="cuenta" data-id="${c.id}" aria-label="Editar ${escapeHtml(c.nombre)}">Editar</button></td></tr>`;
    $('tabla-plan').innerHTML =
      `<table><thead><tr><th>Código</th><th>Cuenta</th><th></th></tr></thead><tbody>${Object.entries(GRUPOS)
        .map(
          ([g, nombre]) =>
            `<tr class="grupo-c"><td>${g}</td><td colspan="2">${nombre}</td></tr>${estado.cuentas
              .filter(c => c.codigo[0] === g)
              .map(fila)
              .join('')}`
        )
        .join('')}</tbody></table>`;
  }

  function dibujarReglas() {
    $('tabla-reglas').innerHTML = !estado.reglas.length
      ? '<p class="vacio">No hay palabras cargadas.</p>'
      : `<table><thead><tr><th>Si el concepto dice</th><th>Va a</th><th></th></tr></thead><tbody>${estado.reglas
          .map(
            r =>
              `<tr><td>${escapeHtml(r.palabra)}</td><td>${escapeHtml(r.cuenta)}</td><td class="num"><button type="button" class="enlace" data-accion="borrar-regla" data-id="${r.id}" aria-label="Borrar ${escapeHtml(r.palabra)}">Borrar</button></td></tr>`
          )
          .join('')}</tbody></table>`;
  }

  // ---------- Diálogos ----------
  // `guardar` devuelve el mensaje para avisar. Si falla, el diálogo queda abierto con el motivo.
  function alGuardar(id, guardar) {
    const f = $(id);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const boton = f.querySelector('.pie .p');
      const error = f.querySelector('.error');
      error.textContent = '';
      boton.disabled = true;
      try {
        const mensaje = await guardar(f.elements);
        f.closest('dialog').close();
        await cargar();
        avisar(mensaje);
      } catch (err) {
        error.textContent = err.message;
      } finally {
        boton.disabled = false;
      }
    });
  }
  function abrir(id) {
    const f = $(id);
    f.reset();
    f.querySelector('.error').textContent = '';
    f.closest('dialog').showModal();
    return f.elements;
  }

  function abrirAjustes() {
    const f = abrir('form-ajustes');
    const { config } = estado;
    const actual = hoy().slice(0, 7);
    const meses = Array.from({ length: 24 }, (_, i) => correr(actual, -i));
    if (config && !meses.includes(config.periodoInicial)) meses.push(config.periodoInicial);
    f.periodoInicial.replaceChildren(...meses.map(m => new Option(mayuscula(nombreMes(m)), m)));
    f.periodoInicial.value = config ? config.periodoInicial : actual;
    f.periodoInicial.disabled = !!(config && config.ultimoCerrado);
    f.medioHabitual.value = config ? config.medioHabitual : 'banco';
  }
  alGuardar('form-ajustes', async f => {
    const config = await AgroAPI.guardarConfigContable({
      periodoInicial: f.periodoInicial.value,
      medioHabitual: f.medioHabitual.value
    });
    if (!estado.config) estado.periodo = config.periodoInicial;
    return 'Datos guardados';
  });

  // Clasificar
  let clasificando = null;
  function abrirClasificar(a) {
    clasificando = a;
    const f = abrir('form-clasificar');
    const grupo = a.origen === 'ingreso' || a.lineas.some(l => cuentaDe(l.cuentaId).codigo[0] === '4') ? '4' : '5';
    const actual = cuentaCambiable(a);
    const elegibles = estado.cuentas.filter(c => c.activa && !c.aClasificar);
    const [propias, otras] = [
      elegibles.filter(c => c.codigo[0] === grupo),
      elegibles.filter(c => c.codigo[0] !== grupo)
    ];
    f.cuenta.innerHTML = `<option value="">Elegir…</option><optgroup label="${GRUPOS[grupo]}">${opciones(propias)}</optgroup><optgroup label="Otras">${opciones(otras)}</optgroup>`;
    f.cuenta.value = actual && !actual.aClasificar ? actual.id : '';
    $('texto-clasificar').textContent = `«${a.detalle}», ${pesos(totalDe(a))}, del ${AT.formatDate(a.fecha)}.`;
    // La palabra más larga del concepto suele ser la que lo identifica.
    const palabras = a.detalle.split(',')[0].match(/[\p{L}\d]{4,}/gu) || [];
    f.palabra.value = grupo === '5' ? palabras.sort((x, y) => y.length - x.length)[0] || '' : '';
    f.recordar.checked = !!(actual && actual.aClasificar && f.palabra.value);
    $('grupo-recordar').hidden = grupo !== '5';
    $('grupo-palabra').hidden = !f.recordar.checked;
  }
  $('form-clasificar').elements.recordar.addEventListener('change', e => {
    $('grupo-palabra').hidden = !e.target.checked;
  });
  alGuardar('form-clasificar', async f => {
    if (!f.cuenta.value) throw new Error('Elegí una cuenta.');
    if (f.recordar.checked && !f.palabra.value.trim()) throw new Error('Falta la palabra para recordar.');
    await AgroAPI.clasificar({
      origen: clasificando.origen,
      id: clasificando.origenId,
      cuentaId: Number(f.cuenta.value),
      palabra: f.recordar.checked ? f.palabra.value : undefined
    });
    return 'Cuenta guardada';
  });

  // Asiento manual
  let editando = null;
  function agregarRenglon(l = {}) {
    const d = document.createElement('div');
    d.className = 'ren';
    if (l.loteId) d.dataset.lote = l.loteId;
    d.innerHTML = `<label>Cuenta<select><option value="">Elegir…</option>${opciones(estado.cuentas.filter(c => c.activa || c.id === l.cuentaId))}</select></label>
      <label>Debe<input class="debe" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <label>Haber<input class="haber-i" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <button type="button" class="quitar" data-accion="quitar" aria-label="Quitar renglón">×</button>`;
    d.querySelector('select').value = l.cuentaId || '';
    d.querySelector('.debe').value = l.debe || '';
    d.querySelector('.haber-i').value = l.haber || '';
    $('renglones').append(d);
  }
  const leerRenglones = () =>
    [...document.querySelectorAll('.ren')]
      .map(r => ({
        cuentaId: Number(r.querySelector('select').value) || null,
        loteId: Number(r.dataset.lote) || null,
        debe: Number(r.querySelector('.debe').value),
        haber: Number(r.querySelector('.haber-i').value)
      }))
      .filter(l => l.cuentaId || l.debe || l.haber);
  const diferencia = lineas => lineas.reduce((s, l) => s + cent(l.debe) - cent(l.haber), 0) / 100;
  function mostrarDiferencia() {
    const lineas = leerRenglones();
    const d = diferencia(lineas);
    const cuadra = lineas.some(l => l.debe || l.haber) && !d;
    $('diferencia').textContent = cuadra ? 'Cuadra' : pesos(Math.abs(d));
    $('diferencia').classList.toggle('cuadra', cuadra);
  }
  function abrirAsiento(a = null, inicial = {}) {
    editando = a;
    const f = abrir('form-asiento');
    const { periodo } = estado;
    $('titulo-asiento').textContent = a ? 'Editar asiento' : 'Cargar asiento';
    $('borrar-asiento').hidden = !a;
    f.fecha.value = a ? a.fecha : inicial.fecha || (hoy().startsWith(periodo) ? hoy() : `${periodo}-01`);
    f.detalle.value = a ? a.detalle : inicial.detalle || '';
    $('renglones').replaceChildren();
    for (const l of a ? a.lineas : [{}, {}]) agregarRenglon(l);
    mostrarDiferencia();
  }
  $('form-asiento').addEventListener('input', mostrarDiferencia);
  alGuardar('form-asiento', async f => {
    const lineas = leerRenglones();
    if (!f.fecha.value) throw new Error('Falta la fecha.');
    if (!f.detalle.value.trim()) throw new Error('Falta el detalle.');
    if (lineas.length < 2) throw new Error('Cargá al menos dos renglones.');
    if (lineas.some(l => !l.cuentaId)) throw new Error('Falta la cuenta de un renglón.');
    if (diferencia(lineas)) throw new Error('El debe y el haber no coinciden.');
    const datos = { fecha: f.fecha.value, detalle: f.detalle.value, lineas };
    if (editando) await AgroAPI.corregirAsiento(editando.id, datos);
    else await AgroAPI.crearAsiento(datos);
    estado.periodo = f.fecha.value.slice(0, 7);
    return 'Asiento guardado';
  });

  // Cuentas
  let cuentaEditada = null;
  function abrirCuenta(c = null) {
    cuentaEditada = c;
    const f = abrir('form-cuenta');
    $('titulo-cuenta').textContent = c ? 'Editar cuenta' : 'Agregar cuenta';
    f.nombre.value = c ? c.nombre : '';
    f.grupo.value = c ? c.codigo[0] : '5';
    f.grupo.disabled = !!c;
    f.codigo.value = c ? c.codigo : '';
    f.activa.checked = !c || c.activa;
    $('grupo-activa').hidden = !c || c.fija;
    $('nota-fija').hidden = !c || !c.fija;
  }
  alGuardar('form-cuenta', async f => {
    if (!f.nombre.value.trim()) throw new Error('Falta el nombre.');
    const datos = { nombre: f.nombre.value, codigo: f.codigo.value.trim() || undefined };
    if (cuentaEditada) await AgroAPI.editarCuenta(cuentaEditada.id, { ...datos, activa: f.activa.checked });
    else await AgroAPI.crearCuenta({ ...datos, grupo: Number(f.grupo.value) });
    return 'Cuenta guardada';
  });
  function abrirRegla() {
    abrir('form-regla').cuenta.innerHTML =
      `<option value="">Elegir…</option>${opciones(estado.cuentas.filter(c => c.activa && !c.aClasificar))}`;
  }
  alGuardar('form-regla', async f => {
    if (!f.palabra.value.trim()) throw new Error('Falta la palabra.');
    if (!f.cuenta.value) throw new Error('Elegí una cuenta.');
    await AgroAPI.guardarReglaCuenta({ palabra: f.palabra.value, cuentaId: Number(f.cuenta.value) });
    return 'Palabra guardada';
  });

  // ---------- PDF ----------
  function descargarPDF() {
    const { diario, sumas, periodo } = estado;
    if (!diario.asientos.length) return avisar('No hay asientos en este mes', 'info');
    if (!window.jspdf) return avisar('No se pudo cargar el generador de PDF. Revisá tu conexión.', 'error');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const productor = AgroAPI.getProductor() || {};
    // La letra del PDF no tiene el signo menos largo.
    const n = x => (x ? numero(x).replace('−', '-') : '');
    const derecha = columnas => Object.fromEntries(columnas.map(c => [c, { halign: 'right' }]));
    const estilo = {
      styles: { fontSize: 8, cellPadding: 1.4 },
      headStyles: { fillColor: [11, 99, 73] },
      footStyles: { fillColor: [229, 240, 235], textColor: 20 },
      showFoot: 'lastPage'
    };
    const titulo = texto => {
      doc.setFontSize(14).text(`${texto} - ${mayuscula(nombreMes(periodo))}`, 14, 15);
      const situacion = diario.cerrado ? 'Mes cerrado' : 'Mes abierto: la numeración es provisoria';
      doc.setFontSize(9).text(`${productor.nombre || ''} · ${situacion} · Emitido el ${AT.formatDate(hoy())}`, 14, 21);
    };

    titulo('Libro diario');
    const alineadas = lista => lista.map(content => ({ content, styles: { halign: 'right' } }));
    doc.autoTable({
      ...estilo,
      startY: 26,
      head: [['Fecha', 'Código', 'Cuenta', ...alineadas(['Debe', 'Haber'])]],
      body: diario.asientos.flatMap(a => [
        [
          AT.formatDate(a.fecha),
          { content: `${a.numero}. ${a.detalle} (${ORIGENES[a.origen]})`, colSpan: 4, styles: { fontStyle: 'bold' } }
        ],
        ...a.lineas.map(l => {
          const c = cuentaDe(l.cuentaId);
          const cuartel = l.loteId ? ` (${AT.getNombreLote(l.loteId)})` : '';
          return ['', c.codigo, `${l.haber ? '      ' : ''}${c.nombre}${cuartel}`, n(l.debe), n(l.haber)];
        })
      ]),
      foot: [['', '', 'Total del mes', ...alineadas([n(diario.totales.debe), n(diario.totales.haber)])]],
      columnStyles: derecha([3, 4])
    });

    // Mayor de cada cuenta con movimientos en el mes. El saldo anterior sale de restar el mes al acumulado.
    doc.addPage();
    titulo('Mayor');
    const conCero = x => numero(x).replace('−', '-');
    doc.autoTable({
      ...estilo,
      startY: 26,
      head: [['Fecha', 'Asiento', 'Detalle', ...alineadas(['Debe', 'Haber', 'Saldo'])]],
      body: sumas.cuentas.flatMap(c => {
        const signo = '234'.includes(c.codigo[0]) ? -1 : 1;
        const lineas = diario.asientos.flatMap(a =>
          a.lineas
            .filter(l => l.cuentaId === c.id)
            .map(l => ({ ...l, a, cambio: signo * (cent(l.debe) - cent(l.haber)) }))
        );
        if (!lineas.length) return [];
        let saldo = signo * (cent(c.debe) - cent(c.haber)) - lineas.reduce((s, l) => s + l.cambio, 0);
        return [
          [
            { content: `${c.codigo} ${c.nombre}`, colSpan: 3, styles: { fontStyle: 'bold' } },
            { content: 'Saldo anterior', colSpan: 2, styles: { halign: 'right' } },
            conCero(saldo / 100)
          ],
          ...lineas.map(l => {
            saldo += l.cambio;
            return [AT.formatDate(l.a.fecha), l.a.numero, l.a.detalle, n(l.debe), n(l.haber), conCero(saldo / 100)];
          })
        ];
      }),
      columnStyles: derecha([3, 4, 5])
    });

    doc.addPage();
    titulo('Sumas y saldos');
    const { totales } = sumas;
    doc.autoTable({
      ...estilo,
      startY: 26,
      head: [['Código', 'Cuenta', ...alineadas(['Debe', 'Haber', 'Saldo deudor', 'Saldo acreedor'])]],
      body: sumas.cuentas.map(c => [c.codigo, c.nombre, n(c.debe), n(c.haber), n(c.deudor), n(c.acreedor)]),
      foot: [
        [
          '',
          `Total desde ${nombreMes(sumas.desde)}`,
          ...alineadas([totales.debe, totales.haber, totales.deudor, totales.acreedor].map(n))
        ]
      ],
      columnStyles: derecha([2, 3, 4, 5])
    });
    doc.save(`contabilidad-${periodo}.pdf`);
    avisar('PDF descargado');
  }

  // ---------- Botones ----------
  async function hacer(tarea, mensaje) {
    try {
      await tarea();
      await cargar();
      avisar(mensaje);
    } catch (err) {
      avisar(err.message, 'error');
    }
  }
  const irA = periodo => {
    estado.periodo = periodo;
    cargar();
  };
  function solapa(cual) {
    for (const s of ['diario', 'mayor', 'sumas', 'plan']) $(s).hidden = s !== cual;
    document
      .querySelectorAll('[data-solapa]')
      .forEach(b => b.setAttribute('aria-selected', String(b.dataset.solapa === cual)));
  }

  const acciones = {
    ajustes: abrirAjustes,
    pdf: descargarPDF,
    nuevo: () => abrirAsiento(),
    saldos: () => abrirAsiento(null, { fecha: `${estado.periodo}-01`, detalle: 'Saldos iniciales' }),
    editar: b => abrirAsiento(asientoDe(Number(b.dataset.n))),
    clasificar: b => abrirClasificar(asientoDe(Number(b.dataset.n))),
    renglon: () => agregarRenglon(),
    quitar(b) {
      b.closest('.ren').remove();
      mostrarDiferencia();
    },
    cuenta: b => abrirCuenta(b.dataset.id ? cuentaDe(Number(b.dataset.id)) : null),
    regla: abrirRegla,
    ir: b => irA(b.dataset.periodo),
    async 'borrar-regla'(b) {
      const r = estado.reglas.find(x => x.id === Number(b.dataset.id));
      const texto = 'Los gastos de los meses abiertos que dependan de ella vuelven a quedar sin clasificar.';
      if (!(await confirmar(`¿Borrar la palabra «${r.palabra}»?`, texto, 'Borrar'))) return;
      await hacer(() => AgroAPI.borrarReglaCuenta(r.id), 'Palabra borrada');
    },
    async 'borrar-asiento'() {
      const { id } = editando;
      if (!(await confirmar('¿Borrar este asiento?', 'No se puede deshacer.', 'Borrar'))) return;
      $('dlg-asiento').close();
      await hacer(() => AgroAPI.borrarAsiento(id), 'Asiento borrado');
    },
    async cerrar() {
      const { periodo } = estado;
      const seguro = await confirmar(
        `¿Cerrar ${nombreMes(periodo)}?`,
        'No vas a poder cargar, corregir ni borrar gastos, ingresos ni facturas de ese mes. Cerralo cuando tu contador lo haya revisado.',
        'Cerrar mes'
      );
      if (seguro) await hacer(() => AgroAPI.cerrarMesContable(periodo), 'Mes cerrado');
    },
    async reabrir() {
      const { periodo } = estado;
      const seguro = await confirmar(
        `¿Reabrir ${nombreMes(periodo)}?`,
        'Los asientos se vuelven a calcular y pueden cambiar de número. Avisale a tu contador si ya tiene el PDF.',
        'Reabrir'
      );
      if (seguro) await hacer(() => AgroAPI.reabrirMesContable(periodo), 'Mes reabierto');
    }
  };

  document.addEventListener('click', e => {
    const boton = e.target.closest('button');
    if (!boton) return;
    if (boton.dataset.solapa) solapa(boton.dataset.solapa);
    else if (boton.dataset.accion) acciones[boton.dataset.accion](boton);
    else if ('cerrar' in boton.dataset) boton.closest('dialog').close();
  });
  $('mes-anterior').addEventListener('click', () => irA(correr(estado.periodo, -1)));
  $('mes-siguiente').addEventListener('click', () => irA(correr(estado.periodo, 1)));
  $('cuenta-mayor').addEventListener('change', dibujarMayor);

  AT.ready.then(cargar);
})();
