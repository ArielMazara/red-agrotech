/* ============================================
   AGROTECH - PANTALLA DE IVA (iva.html)
   Los importes se calculan acá para mostrarlos mientras se carga; el servidor los vuelve a calcular.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { numero, pesos, cent, hoy, mayuscula, correr, nombreMes, mesPedido, confirmar } = Contable;
  const $ = id => document.getElementById(id);
  const TIPOS = {
    FA: 'Factura A',
    FB: 'Factura B',
    FC: 'Factura C',
    NCA: 'Nota de crédito A',
    NCB: 'Nota de crédito B',
    NCC: 'Nota de crédito C',
    NDA: 'Nota de débito A',
    NDB: 'Nota de débito B',
    NDC: 'Nota de débito C'
  };
  const ALICUOTAS = [21, 10.5, 27, 5, 2.5, 0];

  const ivaDe = (netoCent, alicuota) => Math.round((netoCent * Math.round(alicuota * 10)) / 1000);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const conGuiones = c => (c ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : '');
  const numeracion = c => `${String(c.punto_venta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')}`;
  const signo = c => (c.tipo.startsWith('NC') ? -1 : 1);

  const estado = {
    periodo: mesPedido(),
    config: null,
    posicion: null,
    comprobantes: [],
    retenciones: []
  };
  let editando = null;
  let lotes = [];
  let pozos = [];
  // La luz ya calculada: pozo, período y total con que se repartió.
  let luz = null;
  let sinUnir = { compra: [], venta: [] };

  // ---------- Carga ----------
  let vuelta = 0;
  async function cargar() {
    const esta = (vuelta += 1);
    const { periodo } = estado;
    $('mes').textContent = mayuscula(nombreMes(periodo));
    history.replaceState(null, '', `?periodo=${periodo}`);
    try {
      const config = await AgroAPI.getConfigFiscal();
      const conPosicion = config && config.condicion === 'responsable_inscripto' && periodo >= config.periodoInicial;
      const [comprobantes, retenciones, posicion] = await Promise.all([
        AgroAPI.getComprobantes(periodo),
        AgroAPI.getRetencionesIva(periodo),
        conPosicion ? AgroAPI.getPosicionIva(periodo) : null
      ]);
      // Si mientras tanto se cambió de mes, esta respuesta ya no sirve.
      if (esta !== vuelta) return;
      Object.assign(estado, { config, comprobantes, retenciones, posicion });
      $('error-carga').hidden = true;
      dibujar();
    } catch (err) {
      if (esta !== vuelta) return;
      $('error-carga').textContent = `No se pudo cargar el IVA: ${err.message}`;
      $('error-carga').hidden = false;
      $('con-posicion').hidden = true;
      $('sin-posicion').hidden = true;
      $('compras').replaceChildren();
      $('ventas').replaceChildren();
    }
  }

  function dibujar() {
    const { config, posicion } = estado;
    $('mes-anterior').disabled = !!config && estado.periodo <= config.periodoInicial;
    const cerrado = posicion && posicion.cerradoEn;
    $('estado').textContent = !posicion
      ? ''
      : cerrado
        ? `Cerrado el ${new Date(cerrado).toLocaleDateString('es-AR')}`
        : 'Período abierto';
    $('btn-nuevo').disabled = !!cerrado;
    $('con-posicion').hidden = !posicion;
    $('sin-posicion').hidden = !!posicion;
    if (posicion) dibujarPosicion(posicion);
    else dibujarSinPosicion(config);
    dibujarTabla('compra');
    dibujarTabla('venta');
  }

  function dibujarSinPosicion(config) {
    if (!config) {
      $('sin-posicion').innerHTML = `<p>Para calcular tu posición de IVA faltan tus datos fiscales.</p>
        <p style="margin-top:14px"><button type="button" class="btn p" data-accion="fiscal">Cargar datos fiscales</button></p>`;
    } else if (config.condicion !== 'responsable_inscripto') {
      $('sin-posicion').textContent =
        'La posición de IVA corresponde solo a un Responsable Inscripto. Igual podés guardar tus comprobantes de compras y ventas.';
    } else {
      $('sin-posicion').textContent = `Tus registros de IVA empiezan en ${nombreMes(config.periodoInicial)}.`;
    }
  }

  function dibujarPosicion(p) {
    const anterior = nombreMes(correr(p.periodo, -1), { month: 'long' });
    const siguiente = nombreMes(correr(p.periodo, 1), { month: 'long' });
    const notaPago = p.pagoAnual
      ? 'Usás la opción de pago anual: cuándo y cuánto se paga lo define tu contador.'
      : 'Estimación con lo cargado hasta hoy. La confirma tu contador.';
    let resultado;
    if (p.saldoTecnico > 0) {
      const libre = p.saldoLibre > 0 ? ` Además quedan ${pesos(p.saldoLibre)} de libre disponibilidad.` : '';
      resultado = ['Saldo técnico a favor', p.saldoTecnico, `Pasa a ${siguiente} para descontar del débito.${libre}`];
    } else if (p.saldoLibre > 0) {
      resultado = ['Saldo de libre disponibilidad', p.saldoLibre, 'Este mes no hay IVA a pagar.'];
    } else {
      resultado = ['IVA a pagar', p.aPagar, p.aPagar > 0 ? notaPago : 'Este mes no hay IVA a pagar.'];
    }
    $('res-titulo').textContent = resultado[0];
    $('res-valor').textContent = pesos(resultado[1]);
    $('res-nota').textContent = resultado[2];

    const fila = (titulo, nota, valor, sub) =>
      `<div${sub ? ' class="sub"' : ''}><dt>${titulo}${nota ? `<small>${nota}</small>` : ''}</dt><dd class="num">${pesos(valor)}</dd></div>`;
    const tecnicoNegativo = p.saldoTecnico > 0;
    $('liquidacion').innerHTML =
      fila('Débito fiscal', 'IVA de las ventas', p.debito) +
      fila('Crédito fiscal', 'IVA de las compras con comprobante A', -p.credito) +
      fila(`Saldo técnico de ${anterior}`, '', -p.saldoTecnicoAnterior) +
      fila(
        tecnicoNegativo ? 'Saldo técnico a favor' : 'Impuesto determinado',
        '',
        tecnicoNegativo ? p.saldoTecnico : p.determinado,
        true
      ) +
      fila('Percepciones', 'Cobradas por proveedores', -p.percepciones) +
      fila('Retenciones', 'Descontadas por clientes', -p.retenciones) +
      (p.saldoLibreAnterior ? fila(`Libre disponibilidad de ${anterior}`, '', -p.saldoLibreAnterior) : '') +
      fila(p.saldoLibre > 0 ? 'Libre disponibilidad' : 'A pagar', '', p.saldoLibre > 0 ? p.saldoLibre : p.aPagar, true);

    const usadas = [...new Set(p.porAlicuota.map(a => a.alicuota))];
    const de = (alicuota, operacion) =>
      p.porAlicuota.find(a => a.alicuota === alicuota && a.operacion === operacion) || { neto: 0, iva: 0 };
    $('alicuotas').innerHTML =
      usadas
        .map(a => {
          const celdas = ['venta', 'compra']
            .map(op => `<td class="num">${numero(de(a, op).neto)}</td><td class="num">${numero(de(a, op).iva)}</td>`)
            .join('');
          return `<tr><td>${numero(a)} %</td>${celdas}</tr>`;
        })
        .join('') || '<tr><td colspan="5" class="vacio">Todavía no hay comprobantes con IVA este mes.</td></tr>';

    dibujarPendientes(p);
    dibujarRetenciones(p);

    const maximo = Math.max(1, ...p.historia.flatMap(h => [h.debito, h.credito]));
    const alto = n => (Math.max(n, 0) / maximo) * 100;
    $('barras').innerHTML = p.historia
      .map(h => `<div><i style="height:${alto(h.debito)}%"></i><i style="height:${alto(h.credito)}%"></i></div>`)
      .join('');
    $('barras').setAttribute(
      'aria-label',
      p.historia.map(h => `${nombreMes(h.periodo)}: débito ${pesos(h.debito)}, crédito ${pesos(h.credito)}`).join('. ')
    );
    $('meses').innerHTML = p.historia
      .map(h => `<span>${mayuscula(nombreMes(h.periodo, { month: 'short' }).replace('.', ''))}</span>`)
      .join('');
  }

  function dibujarPendientes(p) {
    const item = (titulo, texto, accion, rotulo, extra = '') =>
      `<li><b>${titulo}</b><p>${texto}</p>${accion ? `<button type="button" class="enlace" data-accion="${accion}"${extra}>${rotulo}</button>` : ''}</li>`;
    if (p.cerradoEn) {
      $('pendientes').innerHTML = item(
        'El mes está cerrado',
        'No admite cambios. Si el contador pide una corrección, se puede reabrir mientras sea el último mes cerrado.',
        'reabrir',
        'Reabrir el mes'
      );
      return;
    }
    const partes = [];
    for (const [origen, uno, varios, operacion] of [
      ['gasto', 'gasto', 'gastos', 'compra'],
      ['ingreso', 'ingreso', 'ingresos', 'venta']
    ]) {
      const lista = p.sinComprobante.filter(s => s.origen === origen);
      if (!lista.length) continue;
      const suma = lista.reduce((s, x) => s + cent(x.monto), 0) / 100;
      partes.push(
        item(
          `${lista.length} ${lista.length === 1 ? uno : varios} sin comprobante`,
          `${lista.length === 1 ? 'Es de' : 'Suman'} ${pesos(suma)}. ${
            operacion === 'compra'
              ? 'Si hay factura A, cargala para sumar su crédito.'
              : 'Si ya facturaste, cargá el comprobante de venta.'
          }`,
          'unir',
          'Cargar comprobante',
          ` data-operacion="${operacion}"`
        )
      );
    }
    if (p.porAlicuota.some(a => a.alicuota === 27 && a.operacion === 'compra')) {
      partes.push(
        item(
          'Compras con IVA al 27 %',
          'Si es la luz del pozo, consultá con tu contador si el riego puede ir con alícuota reducida.'
        )
      );
    }
    if (p.abiertosAntes.length) {
      const primero = p.abiertosAntes[0];
      partes.push(
        item(
          `Falta cerrar ${nombreMes(primero)}`,
          'Los meses se cierran en orden, porque cada uno pasa sus saldos al siguiente.',
          'ir',
          'Ir a ese mes',
          ` data-periodo="${primero}"`
        )
      );
    } else if (p.periodo <= hoy().slice(0, 7)) {
      partes.push(
        item(
          `Cerrar ${nombreMes(p.periodo, { month: 'long' })}`,
          'Cuando el contador lo revise. Después el mes queda bloqueado.',
          'cerrar',
          'Cerrar período'
        )
      );
    }
    $('pendientes').innerHTML = partes.join('') || '<li><p>No hay nada pendiente.</p></li>';
  }

  function dibujarRetenciones(p) {
    const filas = estado.retenciones.map(
      r => `<li><div class="fila-ret"><span>${escapeHtml(r.agente)}</span><span class="num">${pesos(r.importe)}</span></div>
        <p>${AT.formatDate(r.fecha)}, certificado ${escapeHtml(r.certificado)}</p>
        ${p.cerradoEn ? '' : `<button type="button" class="enlace" data-accion="borrar-retencion" data-id="${r.id}">Borrar</button>`}</li>`
    );
    if (!filas.length) filas.push('<li><p>Sin retenciones cargadas.</p></li>');
    if (!p.cerradoEn) {
      filas.push(
        '<li><button type="button" class="enlace" style="padding:0" data-accion="retencion">Cargar retención</button></li>'
      );
    }
    $('retenciones').innerHTML = filas.join('');
  }

  function dibujarTabla(operacion) {
    const lista = estado.comprobantes.filter(c => c.operacion === operacion);
    const caja = $(`${operacion}s`);
    if (!lista.length) {
      caja.innerHTML = `<p class="vacio">No hay ${operacion}s cargadas en ${nombreMes(estado.periodo)}.</p>`;
      return;
    }
    const neto = c => signo(c) * c.alicuotas.reduce((s, a) => s + cent(a.neto), 0);
    const iva = c => signo(c) * c.alicuotas.reduce((s, a) => s + cent(a.ivaComputable), 0);
    const otros = c => signo(c) * (cent(c.no_gravado) + cent(c.percepcion_iva) + cent(c.otros_tributos));
    const total = c => signo(c) * cent(c.total);
    const suma = f => numero(lista.filter(c => !c.anulado_en).reduce((s, c) => s + f(c), 0) / 100);
    const filas = lista.map(c => {
      const alicuotas = c.alicuotas.map(a => `${numero(a.alicuota)} %`).join(' y ');
      const sinCredito = operacion === 'compra' && iva(c) === 0;
      return `<tr${c.anulado_en ? ' class="anulado"' : ''}>
        <td class="sec">${AT.formatDate(c.fecha)}</td>
        <td><button type="button" class="enlace" style="padding:0;text-align:left" data-accion="ver" data-id="${c.id}">${escapeHtml(c.razon_social)}</button><small>${escapeHtml(c.detalle)}</small></td>
        <td class="sec">${TIPOS[c.tipo]}<small>${numeracion(c)}${c.anulado_en ? ' (anulado)' : ''}</small></td>
        <td class="num sec">${numero(neto(c) / 100)}</td>
        <td class="num">${sinCredito ? 'Sin crédito' : numero(iva(c) / 100)}<small>${alicuotas}</small></td>
        <td class="num sec">${numero(otros(c) / 100)}</td>
        <td class="num sec">${numero(total(c) / 100)}</td></tr>`;
    });
    caja.innerHTML = `<table><thead><tr><th>Fecha</th><th>${operacion === 'compra' ? 'Proveedor' : 'Cliente'}</th><th>Comprobante</th>
      <th class="num">Neto gravado</th><th class="num">IVA</th><th class="num">No gravado y otros</th><th class="num">Total</th></tr></thead>
      <tbody>${filas.join('')}</tbody>
      <tfoot><tr><td class="sec"></td><td>Total del mes</td><td class="sec"></td><td class="num sec">${suma(neto)}</td>
      <td class="num">${suma(iva)}</td><td class="num sec">${suma(otros)}</td><td class="num sec">${suma(total)}</td></tr></tfoot></table>`;
  }

  function solapa(cual) {
    for (const s of ['posicion', 'compras', 'ventas']) $(s).hidden = s !== cual;
    document
      .querySelectorAll('[data-solapa]')
      .forEach(b => b.setAttribute('aria-selected', String(b.dataset.solapa === cual)));
  }

  // ---------- Comprobante ----------
  const form = $('form-comprobante');
  const F = form.elements;

  const opciones = (select, pares, valor) => {
    select.replaceChildren(...pares.map(([v, t]) => new Option(t, v, false, v === valor)));
  };

  function agregarLinea(neto = '', alicuota = 21, iva = null) {
    const d = document.createElement('div');
    d.className = 'alic';
    d.innerHTML = `<label>Neto gravado<input class="neto" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <label>Alícuota<select class="alicuota">${ALICUOTAS.map(a => `<option value="${a}">${numero(a)} %</option>`).join('')}</select></label>
      <label>IVA<input class="iva" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <button type="button" class="quitar" data-quitar aria-label="Quitar esta alícuota">×</button>`;
    d.querySelector('.neto').value = neto;
    d.querySelector('.alicuota').value = String(alicuota);
    if (iva !== null) {
      d.querySelector('.iva').value = iva;
      d.dataset.manual = '1';
    }
    $('lineas').append(d);
  }

  function agregarParte(loteId) {
    const d = document.createElement('div');
    d.className = 'parte';
    d.innerHTML = `<label>Cuartel<select class="lote"></select></label>
      <label>Importe<input class="monto" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <button type="button" class="quitar" data-quitar aria-label="Quitar este cuartel">×</button>`;
    opciones(
      d.querySelector('.lote'),
      lotes.map(l => [String(l.id), l.nombre]),
      String(loteId || (lotes[0] && lotes[0].id))
    );
    $('partes').append(d);
  }

  // El mes del libro puede ser posterior al de la factura; nunca anterior.
  function dibujarPeriodos(valor) {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(F.fecha.value) ? F.fecha.value.slice(0, 7) : estado.periodo;
    const meses = Array.from({ length: 7 }, (_, i) => correr(base, i));
    if (valor && valor > meses[6]) meses.push(valor);
    opciones(
      F.periodo,
      meses.map(m => [m, mayuscula(nombreMes(m))]),
      meses.includes(valor) ? valor : base
    );
  }

  const lineas = () =>
    [...document.querySelectorAll('.alic')].map(d => ({
      d,
      neto: cent(d.querySelector('.neto').value),
      alicuota: Number(d.querySelector('.alicuota').value),
      iva: cent(d.querySelector('.iva').value)
    }));

  function discriminaIva() {
    const letra = F.tipo.value.slice(-1);
    return letra === 'A' || (letra === 'B' && F.operacion.value === 'venta');
  }

  function modosPosibles() {
    if (F.operacion.value === 'venta') {
      return [
        ['solo', 'Solo registrar en el libro'],
        ['unir', 'Unir a ingresos ya cargados']
      ];
    }
    const modos = [
      ['unir', 'Unir a gastos ya cargados'],
      ['solo', 'Solo registrar en el libro']
    ];
    // Una nota de crédito de un proveedor no es un gasto nuevo.
    if (lotes.length && !F.tipo.value.startsWith('NC')) modos.unshift(['crear', 'Crear el gasto']);
    return modos;
  }

  function dibujarModos(valor) {
    const modos = modosPosibles();
    const elegido = modos.some(m => m[0] === valor) ? valor : modos[0][0];
    opciones(F.modo, modos, elegido);
    $('rotulo-modo').textContent = F.operacion.value === 'venta' ? 'En tus ingresos' : 'En tus gastos';
    dibujarSinUnir([]);
  }

  function dibujarSinUnir(marcados) {
    const lista = sinUnir[F.operacion.value];
    $('modo-unir').innerHTML =
      lista
        .map(
          m => `<label class="tilde"><input type="checkbox" value="${m.id}" data-monto="${m.monto}"${marcados.includes(m.id) ? ' checked' : ''}>
          <span>${escapeHtml(m.concepto)}<small class="nota" style="display:block">${AT.formatDate(m.fecha)}, ${escapeHtml(m.lote)}</small></span><span class="num" style="flex:none">${pesos(m.monto)}</span></label>`
        )
        .join('') || '<p class="nota">No hay movimientos sin comprobante.</p>';
  }

  // Reparte en partes iguales; los centavos que sobran van al último cuartel.
  function repartir(total) {
    const partes = [...document.querySelectorAll('.parte')];
    const manual = partes.some(p => p.dataset.manual);
    if (!manual) {
      const cada = Math.floor(total / (partes.length || 1));
      partes.forEach((p, i) => {
        const monto = i === partes.length - 1 ? total - cada * i : cada;
        p.querySelector('.monto').value = (monto / 100).toFixed(2);
      });
    }
    partes.forEach(p => (p.querySelector('[data-quitar]').hidden = partes.length === 1));
    const resto = total - partes.reduce((s, p) => s + cent(p.querySelector('.monto').value), 0);
    $('nota-reparto').textContent =
      resto === 0 ? '' : resto > 0 ? `Falta repartir ${pesos(resto / 100)}.` : `Te pasaste por ${pesos(-resto / 100)}.`;
  }

  function calcular() {
    const venta = F.operacion.value === 'venta';
    const conIva = discriminaIva();
    const esA = F.tipo.value.endsWith('A');
    $('lineas').hidden = $('btn-alicuota').hidden = !conIva;
    $('rotulo-no-gravado').textContent = conIva ? 'No gravado o exento' : 'Importe';
    $('caja-percepcion').hidden = venta || !esA;
    $('caja-computable').hidden = venta || !esA;
    $('caja-periodo').hidden = venta;

    let neto = 0;
    let iva = 0;
    const todas = lineas();
    for (const l of todas) {
      if (!l.d.dataset.manual) {
        l.iva = ivaDe(l.neto, l.alicuota);
        l.d.querySelector('.iva').value = l.neto ? (l.iva / 100).toFixed(2) : '';
      }
      l.d.querySelector('[data-quitar]').hidden = todas.length === 1;
      neto += l.neto;
      iva += l.iva;
    }
    if (!conIva) neto = iva = 0;
    const percepcion = venta || !esA ? 0 : cent(F.percepcionIva.value);
    const total = neto + iva + cent(F.noGravado.value) + percepcion + cent(F.otrosTributos.value);
    $('total').textContent = pesos(total / 100);
    const verbo = F.tipo.value.startsWith('NC') ? 'Resta' : 'Suma';
    $('nota-iva').textContent = venta
      ? conIva
        ? `${verbo} ${pesos(iva / 100)} de débito fiscal.`
        : 'Este comprobante no lleva débito fiscal.'
      : esA && F.computable.checked
        ? `${verbo} ${pesos(iva / 100)} de crédito fiscal.`
        : 'No da crédito fiscal. Se registra igual.';

    const modo = F.modo.value;
    $('modo-crear').hidden = modo !== 'crear';
    $('modo-unir').hidden = modo !== 'unir';
    $('rotulo-pago').textContent = F.estadoPago.value === 'programado' ? 'Vencimiento' : 'Fecha de pago';
    if (modo === 'crear') repartir(total);
    return total;
  }

  async function prepararFormulario() {
    const [todosLosLotes, gastos, ingresos, riego] = await Promise.all([
      AgroAPI.getLotes(),
      AgroAPI.getGastos(),
      AgroAPI.getIngresos(),
      // Sin Riego se puede cargar igual: solo no se ofrece ese reparto.
      AgroAPI.getRiego(hoy(), hoy()).catch(() => ({ pozos: [] }))
    ]);
    pozos = riego.pozos;
    lotes = todosLosLotes.filter(l => l.activo);
    const nombre = id => (todosLosLotes.find(l => l.id === id) || {}).nombre || 'Sin cuartel';
    const preparar = (lista, concepto) =>
      lista
        .filter(m => !m.comprobante_id && m.estado !== 'rechazado')
        .map(m => ({
          id: m.id,
          concepto: concepto || m.concepto,
          monto: Number(m.monto),
          fecha: m.fecha || m.creado_en,
          lote: nombre(m.lote_id)
        }))
        .slice(0, 60);
    sinUnir = { compra: preparar(gastos), venta: preparar(ingresos, 'Ingreso') };
  }

  // ---------- La luz del pozo se reparte según lo que regó cada cuartel ----------
  function usarLuz(si) {
    luz = null;
    $('btn-luz').hidden = !pozos.length;
    $('btn-luz').textContent = si ? 'No es la luz del pozo' : 'Repartir según el riego';
    $('caja-luz').hidden = !si;
    $('nota-luz').textContent = '';
  }

  function volverAUnaParte() {
    $('partes').replaceChildren();
    if (lotes.length) agregarParte();
    calcular();
  }

  async function calcularLuz() {
    const nota = $('nota-luz');
    $('error-comprobante').textContent = '';
    const total = calcular() / 100;
    const datos = { pozoId: Number(F.luzPozo.value), desde: F.luzDesde.value, hasta: F.luzHasta.value };
    const kwh = Number(F.luzKwh.value);
    luz = null;
    if (!(total > 0)) return (nota.textContent = 'Completá primero los importes de la factura.');
    if (!datos.desde || !datos.hasta || !(kwh > 0)) return (nota.textContent = 'Completá el período y los kWh.');
    try {
      const r = await AgroAPI.getRepartoLuz({ ...datos, total });
      $('partes').replaceChildren();
      for (const p of r.partes) {
        // Un cuartel archivado después de regarlo también lleva su parte.
        if (!lotes.some(l => l.id === p.loteId)) {
          lotes.push({ id: p.loteId, nombre: p.nombre });
        }
        agregarParte(p.loteId);
        const parte = $('partes').lastElementChild;
        parte.querySelector('.monto').value = p.monto.toFixed(2);
        parte.dataset.manual = '1';
      }
      luz = { ...datos, kwh, total };
      const faltan = kwh - r.kwhRegistrados;
      nota.textContent =
        r.base === 'superficie'
          ? 'No hay riegos anotados en ese período: se repartió por hectárea.'
          : faltan > kwh * 0.1
            ? `Repartido. Hay ${numero(Math.round(faltan))} kWh sin registrar: puede faltar anotar algún riego.`
            : 'Repartido según lo que costó regar cada cuartel.';
      calcular();
    } catch (err) {
      nota.textContent = err.message;
    }
  }

  $('btn-luz').addEventListener('click', () => {
    const abrir = $('caja-luz').hidden;
    if (!abrir && luz) volverAUnaParte();
    usarLuz(abrir);
    if (abrir && !F.detalle.value.trim()) F.detalle.value = 'Luz del pozo';
  });
  $('btn-calcular-luz').addEventListener('click', calcularLuz);

  async function abrirNuevo({ operacion = 'compra', modo } = {}) {
    try {
      await prepararFormulario();
    } catch (err) {
      avisar(err.message, 'error');
      return;
    }
    editando = null;
    fotoLeida = null;
    form.reset();
    opciones(F.tipo, Object.entries(TIPOS), 'FA');
    F.operacion.value = operacion;
    const dia = hoy();
    F.fecha.value = dia.startsWith(estado.periodo) ? dia : '';
    F.fechaPago.value = dia;
    dibujarPeriodos(estado.periodo);
    $('lineas').replaceChildren();
    agregarLinea();
    $('partes').replaceChildren();
    if (lotes.length) agregarParte();
    opciones(
      F.luzPozo,
      pozos.map(p => [String(p.id), p.nombre]),
      pozos[0] && String(pozos[0].id)
    );
    $('caja-luz-pozo').hidden = pozos.length < 2;
    usarLuz(false);
    dibujarModos(modo);
    mostrarFormulario('Cargar comprobante', true);
  }

  function mostrarFormulario(titulo, editable) {
    $('titulo-comprobante').textContent = titulo;
    $('caja-ia').hidden = !!editando;
    $('avisos-ia').hidden = true;
    $('caja-caja').hidden = !!editando;
    F.operacion.disabled = !!editando;
    $('campos').disabled = !editable;
    $('btn-anular').hidden = !editando || !editable;
    $('btn-documentos').hidden = !editando;
    if (editando) $('btn-documentos').href = `documentos.html?vinculo=comprobante-${editando.id}`;
    $('btn-guardar').hidden = !editable;
    $('btn-guardar').textContent = editando ? 'Guardar cambios' : 'Guardar comprobante';
    $('error-comprobante').textContent = '';
    calcular();
    $('dlg-comprobante').showModal();
    $('dlg-comprobante').scrollTop = 0;
  }

  function llenar(c) {
    F.operacion.value = c.operacion;
    opciones(F.tipo, Object.entries(TIPOS), c.tipo);
    F.numeracion.value = c.numero ? numeracion(c) : '';
    F.fecha.value = c.fecha || '';
    F.razonSocial.value = c.razon_social;
    F.cuit.value = conGuiones(c.cuit);
    F.detalle.value = c.detalle;
    F.noGravado.value = c.no_gravado || '';
    F.percepcionIva.value = c.percepcion_iva || '';
    F.otrosTributos.value = c.otros_tributos || '';
    $('lineas').replaceChildren();
    c.alicuotas.forEach(a => agregarLinea(a.neto, a.alicuota, a.iva));
    if (!c.alicuotas.length) agregarLinea();
    dibujarPeriodos(c.periodo);
  }

  function abrirExistente(id) {
    const c = estado.comprobantes.find(x => x.id === id);
    if (!c) return;
    editando = c;
    form.reset();
    llenar(c);
    F.computable.checked = !c.alicuotas.length || c.alicuotas.some(a => a.ivaComputable > 0 || a.iva === 0);
    dibujarModos('solo');
    const cerrado = estado.posicion && estado.posicion.cerradoEn;
    const titulo = c.anulado_en
      ? 'Comprobante anulado'
      : cerrado
        ? 'Comprobante (mes cerrado)'
        : c.factura_id
          ? 'Comprobante con CAE de ARCA'
          : 'Corregir comprobante';
    // Lo que autorizó ARCA se corrige con una nota de crédito, en Facturas.
    mostrarFormulario(titulo, !c.anulado_en && !cerrado && !c.factura_id);
  }

  function leerFormulario() {
    const partes = F.numeracion.value.trim().match(/^(\d{1,5})\s*-\s*(\d{1,8})$/);
    if (!partes) throw new Error('Escribí el punto de venta y el número, por ejemplo 0003-00001234.');
    if (!F.fecha.value) throw new Error('Falta la fecha.');
    if (!F.razonSocial.value.trim()) throw new Error('Falta la razón social.');
    if (!F.detalle.value.trim()) throw new Error('Falta el detalle: qué se compró o se vendió.');
    const operacion = F.operacion.value;
    const esCompraA = operacion === 'compra' && F.tipo.value.endsWith('A');
    const datos = {
      operacion,
      tipo: F.tipo.value,
      puntoVenta: Number(partes[1]),
      numero: Number(partes[2]),
      fecha: F.fecha.value,
      periodo: operacion === 'venta' ? F.fecha.value.slice(0, 7) : F.periodo.value,
      cuit: F.cuit.value.trim() || null,
      razonSocial: F.razonSocial.value,
      detalle: F.detalle.value,
      alicuotas: discriminaIva()
        ? lineas()
            .filter(l => l.neto > 0)
            .map(l => ({ alicuota: l.alicuota, neto: l.neto / 100, iva: l.iva / 100 }))
        : [],
      noGravado: cent(F.noGravado.value) / 100,
      percepcionIva: esCompraA ? cent(F.percepcionIva.value) / 100 : 0,
      otrosTributos: cent(F.otrosTributos.value) / 100,
      computable: F.computable.checked
    };
    if (editando) return datos;
    if (F.modo.value === 'crear') {
      if (F.estadoPago.value === 'programado' && !F.fechaPago.value) throw new Error('Falta la fecha de vencimiento.');
      datos.reparto = [...document.querySelectorAll('.parte')].map(p => ({
        loteId: Number(p.querySelector('.lote').value),
        monto: cent(p.querySelector('.monto').value) / 100
      }));
      datos.estadoPago = F.estadoPago.value;
      datos.fechaPago = F.fechaPago.value || undefined;
      if (!$('caja-luz').hidden) {
        const cambio =
          !luz ||
          luz.total !== calcular() / 100 ||
          luz.pozoId !== Number(F.luzPozo.value) ||
          luz.desde !== F.luzDesde.value ||
          luz.hasta !== F.luzHasta.value;
        if (cambio) throw new Error('Tocá «Calcular el reparto» para repartir la luz con estos datos.');
        datos.riego = { pozoId: luz.pozoId, desde: luz.desde, hasta: luz.hasta, kwh: Number(F.luzKwh.value) };
      }
    }
    if (F.modo.value === 'unir') {
      const ids = [...$('modo-unir').querySelectorAll('input:checked')].map(i => Number(i.value));
      if (!ids.length) throw new Error('Marcá a qué movimientos corresponde, o elegí "Solo registrar en el libro".');
      datos[operacion === 'venta' ? 'ingresoIds' : 'gastoIds'] = ids;
    }
    return datos;
  }

  // La foto que leyó la IA queda como documento del comprobante. Si falla, devuelve el motivo:
  // el comprobante ya está guardado y no hay que volver a cargarlo.
  async function guardarFoto(c) {
    if (!fotoLeida) return null;
    try {
      await AgroAPI.subirDocumento({
        ...fotoLeida,
        tipo: 'factura',
        fecha: c.fecha,
        cuit: c.cuit,
        nombre: c.razon_social,
        detalle: c.detalle.slice(0, 160),
        vinculo: { tipo: 'comprobante', id: c.id }
      });
      return null;
    } catch (err) {
      return err.message;
    }
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const boton = $('btn-guardar');
    $('error-comprobante').textContent = '';
    boton.disabled = true;
    try {
      const datos = leerFormulario();
      const c = editando
        ? await AgroAPI.corregirComprobante(editando.id, datos)
        : await AgroAPI.crearComprobante(datos);
      const sinFoto = editando ? null : await guardarFoto(c);
      $('dlg-comprobante').close();
      estado.periodo = c.periodo;
      await cargar();
      solapa(`${c.operacion}s`);
      if (sinFoto) avisar(`Comprobante guardado, pero la foto no quedó adjunta: ${sinFoto}`, 'error');
      else avisar(editando ? 'Cambios guardados' : 'Comprobante guardado');
    } catch (err) {
      $('error-comprobante').textContent = err.message;
      $('error-comprobante').scrollIntoView({ block: 'nearest' });
    } finally {
      boton.disabled = false;
    }
  });

  form.addEventListener('input', e => {
    const { target } = e;
    if (target.matches('.iva')) target.closest('.alic').dataset.manual = '1';
    // Si cambia el neto o la alícuota, el IVA se vuelve a calcular.
    if (target.matches('.neto, .alicuota')) delete target.closest('.alic').dataset.manual;
    if (target.matches('.monto')) target.closest('.parte').dataset.manual = '1';
    if (target === F.operacion || target === F.tipo) dibujarModos(target === F.tipo ? F.modo.value : undefined);
    if (target === F.fecha) dibujarPeriodos(F.periodo.value);
    calcular();
  });

  form.addEventListener('click', e => {
    const quitar = e.target.closest('[data-quitar]');
    if (!quitar) return;
    quitar.parentElement.remove();
    calcular();
  });
  $('btn-alicuota').addEventListener('click', () => {
    const usadas = lineas().map(l => l.alicuota);
    agregarLinea('', ALICUOTAS.find(a => !usadas.includes(a)) ?? 21);
    calcular();
  });
  $('btn-parte').addEventListener('click', () => {
    const usados = [...document.querySelectorAll('.parte .lote')].map(s => Number(s.value));
    const libre = lotes.find(l => !usados.includes(l.id));
    if (!libre) return avisar('Ya están todos tus cuarteles', 'info');
    agregarParte(libre.id);
    calcular();
  });

  $('btn-anular').addEventListener('click', async () => {
    const seguro = await confirmar(
      '¿Anular este comprobante?',
      'Queda en el libro como anulado y deja de sumar. Si creó gastos por cuartel, esos gastos se borran.',
      'Anular'
    );
    if (!seguro) return;
    try {
      await AgroAPI.anularComprobante(editando.id);
      $('dlg-comprobante').close();
      await cargar();
      avisar('Comprobante anulado');
    } catch (err) {
      $('error-comprobante').textContent = err.message;
    }
  });

  // ---------- Lectura con IA ----------
  let fotoLeida = null;

  $('btn-ia').addEventListener('click', () => $('archivo-ia').click());
  $('archivo-ia').addEventListener('change', async e => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    const boton = $('btn-ia');
    $('error-comprobante').textContent = '';
    boton.disabled = true;
    boton.textContent = 'Leyendo…';
    try {
      const listo = await Archivos.preparar(archivo);
      const l = await AgroAPI.leerComprobante({ archivoBase64: listo.archivoBase64, mediaType: listo.formato });
      fotoLeida = { archivoBase64: listo.archivoBase64, archivo: listo.nombre };
      const modo = F.operacion.value === 'compra' ? F.modo.value : undefined;
      const mesFactura = l.fecha ? l.fecha.slice(0, 7) : estado.periodo;
      llenar({
        operacion: 'compra',
        tipo: l.tipo || 'FA',
        punto_venta: l.puntoVenta || 0,
        numero: l.numero,
        fecha: l.fecha,
        periodo: mesFactura > estado.periodo ? mesFactura : estado.periodo,
        cuit: l.cuit,
        razon_social: l.razonSocial,
        detalle: l.detalle,
        no_gravado: l.noGravado,
        percepcion_iva: l.percepcionIva,
        otros_tributos: l.otrosTributos,
        alicuotas: l.alicuotas
      });
      dibujarModos(modo);
      calcular();
      $('avisos-ia').textContent = ['Revisá los datos con la factura en la mano.', ...l.avisos].join(' ');
      $('avisos-ia').hidden = false;
    } catch (err) {
      $('error-comprobante').textContent = `No se pudo leer la factura: ${err.message}`;
    } finally {
      boton.disabled = false;
      boton.textContent = 'Leer factura';
    }
  });

  // ---------- Datos fiscales y retenciones ----------
  function abrirFiscal() {
    const f = $('form-fiscal');
    const c = estado.config || {};
    f.reset();
    f.querySelector('.error').textContent = '';
    const actual = hoy().slice(0, 7);
    const inicial = c.periodoInicial || actual;
    const meses = Array.from({ length: 25 }, (_, i) => correr(actual, 1 - i));
    if (!meses.includes(inicial)) meses.push(inicial);
    opciones(
      f.elements.periodoInicial,
      meses.map(m => [m, mayuscula(nombreMes(m))]),
      inicial
    );
    f.elements.razonSocial.value = c.razonSocial || '';
    f.elements.cuit.value = conGuiones(c.cuit);
    f.elements.condicion.value = c.condicion || 'responsable_inscripto';
    f.elements.pagoAnual.checked = !!c.pagoAnual;
    f.elements.saldoTecnicoInicial.value = c.saldoTecnicoInicial || 0;
    f.elements.saldoLibreInicial.value = c.saldoLibreInicial || 0;
    $('dlg-fiscal').showModal();
  }

  function abrirRetencion() {
    const f = $('form-retencion');
    f.reset();
    f.querySelector('.error').textContent = '';
    if (hoy().startsWith(estado.periodo)) f.elements.fecha.value = hoy();
    $('dlg-retencion').showModal();
  }

  function alGuardar(id, guardar) {
    const f = $(id);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const boton = f.querySelector('.pie .p');
      const error = f.querySelector('.error');
      error.textContent = '';
      boton.disabled = true;
      try {
        await guardar(Object.fromEntries(new FormData(f)));
        f.closest('dialog').close();
        await cargar();
      } catch (err) {
        error.textContent = err.message;
      } finally {
        boton.disabled = false;
      }
    });
  }

  alGuardar('form-fiscal', async datos => {
    if (!datos.razonSocial.trim()) throw new Error('Falta la razón social.');
    const c = await AgroAPI.guardarConfigFiscal({ ...datos, pagoAnual: datos.pagoAnual === 'on' });
    if (estado.periodo < c.periodoInicial) estado.periodo = c.periodoInicial;
    avisar('Datos fiscales guardados');
  });
  alGuardar('form-retencion', async datos => {
    if (!datos.agente.trim()) throw new Error('Falta quién retuvo.');
    if (!datos.fecha) throw new Error('Falta la fecha.');
    if (!datos.certificado.trim()) throw new Error('Falta el número de certificado.');
    const r = await AgroAPI.crearRetencionIva(datos);
    estado.periodo = r.periodo;
    avisar('Retención guardada');
  });

  // ---------- Exportar ----------
  function exportar() {
    const lista = estado.comprobantes.filter(c => !c.anulado_en);
    if (!lista.length) return avisar('No hay comprobantes en este mes', 'info');
    const { celda, texto, importe } = Archivos;
    const filas = [
      [
        'Operación',
        'Fecha',
        'Comprobante',
        'Número',
        'CUIT',
        'Razón social',
        'Detalle',
        'Alícuota',
        'Neto gravado',
        'IVA',
        'IVA computable',
        'No gravado o exento',
        'Percepción IVA',
        'Otros tributos',
        'Total'
      ].map(celda)
    ];
    for (const c of lista) {
      const s = signo(c);
      const renglones = c.alicuotas.length ? c.alicuotas : [null];
      renglones.forEach((a, i) => {
        // Lo que es del comprobante entero va solo en su primer renglón: así las columnas se pueden sumar.
        const unaVez = n => importe(i === 0 ? s * n : 0);
        filas.push([
          celda(c.operacion === 'compra' ? 'Compra' : 'Venta'),
          celda(AT.formatDate(c.fecha)),
          celda(TIPOS[c.tipo]),
          celda(numeracion(c)),
          celda(conGuiones(c.cuit)),
          texto(c.razon_social),
          texto(c.detalle),
          celda(a ? String(a.alicuota).replace('.', ',') : ''),
          importe(a ? s * a.neto : 0),
          importe(a ? s * a.iva : 0),
          importe(a ? s * a.ivaComputable : 0),
          unaVez(c.no_gravado),
          unaVez(c.percepcion_iva),
          unaVez(c.otros_tributos),
          unaVez(c.total)
        ]);
      });
    }
    Archivos.guardar(Archivos.planilla(filas), `libro-iva-${estado.periodo}.csv`);
    avisar('Planilla exportada');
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

  const acciones = {
    fiscal: abrirFiscal,
    retencion: abrirRetencion,
    unir: b => abrirNuevo({ operacion: b.dataset.operacion, modo: 'unir' }),
    ver: b => abrirExistente(Number(b.dataset.id)),
    ir: b => irA(b.dataset.periodo),
    async 'borrar-retencion'(b) {
      if (!(await confirmar('¿Borrar esta retención?', 'Deja de descontarse del IVA del mes.', 'Borrar'))) return;
      await hacer(() => AgroAPI.borrarRetencionIva(Number(b.dataset.id)), 'Retención borrada');
    },
    async cerrar() {
      const { periodo } = estado;
      const seguro = await confirmar(
        `¿Cerrar ${nombreMes(periodo)}?`,
        'No vas a poder cargar ni corregir comprobantes de ese mes ni de los anteriores. Cerralo cuando tu contador lo haya revisado.',
        'Cerrar período'
      );
      if (seguro) await hacer(() => AgroAPI.cerrarPeriodoIva(periodo), 'Período cerrado');
    },
    async reabrir() {
      const { periodo } = estado;
      const seguro = await confirmar(
        `¿Reabrir ${nombreMes(periodo)}?`,
        'Si cambiás algo, revisá con tu contador si hay que rectificar la declaración.',
        'Reabrir'
      );
      if (seguro) await hacer(() => AgroAPI.reabrirPeriodoIva(periodo), 'Período reabierto');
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
  $('btn-nuevo').addEventListener('click', () => abrirNuevo());
  $('btn-fiscal').addEventListener('click', abrirFiscal);
  $('btn-exportar').addEventListener('click', exportar);

  AT.ready.then(cargar);
})();
