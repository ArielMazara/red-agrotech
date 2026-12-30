/* ============================================
   AGROTECH - PANTALLA DE RIEGO (riego.html)
   Riegos por pozo, costo por cuartel, factura de luz y estado de la bomba. Con ?ver=pozo abre el pozo.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { pesos, hoy, confirmar } = Contable;
  const $ = id => document.getElementById(id);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const HORA = 3600000;
  const PARTE_AVISO = 0.9;
  const SIN_REGISTRAR = 0.1;

  const estado = { datos: null, lotes: [], fincas: [], pozoId: null };

  const num = (n, decimales = 0) => n.toLocaleString('es-AR', { maximumFractionDigits: decimales });
  const plata = n => pesos(Math.round(n));
  const duracion = h => {
    const m = Math.round(h * 60);
    return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  };
  const hora = d => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const diaMes = d => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  const cuando = d => `${diaMes(d)}, ${hora(d)}`;
  const paraCampo = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const enPalabras = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);
  const cuarteles = r => escapeHtml(enPalabras(r.lotes.map(l => l.nombre)));
  const valor = v => (v === '' ? null : Number(v));

  // La temporada va del 1 de julio al 30 de junio.
  const anioActual = () => Number(hoy().slice(0, 4)) - (hoy().slice(5, 7) < '07' ? 1 : 0);
  const temporada = () => {
    const anio = Number($('temporada').value);
    return [`${anio}-07-01`, `${anio + 1}-06-30`];
  };
  const pozo = () => estado.datos.pozos.find(p => p.id === estado.pozoId) || estado.datos.pozos[0];
  const tarifaDe = (p, fecha) => p.tarifas.filter(t => t.desde <= fecha).at(-1) || p.tarifas[0] || null;

  // ---------- Carga ----------
  async function cargar() {
    try {
      const [datos, lotes, fincas] = await Promise.all([
        AgroAPI.getRiego(...temporada()),
        AgroAPI.getLotes(),
        AgroAPI.getFincas()
      ]);
      Object.assign(estado, { datos, lotes, fincas });
      for (const r of [...datos.riegos, ...datos.enCurso]) {
        r.inicio = new Date(r.inicio);
        r.fin = r.fin && new Date(r.fin);
      }
      $('error-carga').hidden = true;
      dibujar();
    } catch (err) {
      $('error-carga').textContent = `No se pudo cargar el riego: ${err.message}`;
      $('error-carga').hidden = false;
    }
  }

  function mostrar(vista) {
    history.replaceState(null, '', vista === 'pozo' ? '?ver=pozo' : location.pathname);
    dibujar();
    scrollTo(0, 0);
  }

  function dibujar() {
    const { pozos } = estado.datos;
    const enPozo = pozos.length > 0 && new URLSearchParams(location.search).get('ver') === 'pozo';
    $('ver-riego').hidden = enPozo;
    $('ver-pozo').hidden = !enPozo;
    if (enPozo) return dibujarPozo();
    $('sin-pozo').hidden = pozos.length > 0;
    $('con-pozo').hidden = $('acciones-riego').hidden = $('temporada').hidden = !pozos.length;
    if (!pozos.length) return;
    dibujarAhora();
    dibujarCifras();
    dibujarCuarteles();
    dibujarRiegos();
    dibujarPendientes();
    dibujarFacturas();
  }

  // ---------- Riego ----------
  const nombrePozo = id => escapeHtml(estado.datos.pozos.find(p => p.id === id).nombre);

  function dibujarAhora() {
    const { pozos, enCurso } = estado.datos;
    const varios = pozos.length > 1;
    const andando = enCurso.map(
      r => `<div class="papel ahora andando"><div><b>Regando ${cuarteles(r)}</b><p>Desde ${cuando(r.inicio)}${varios ? `, ${nombrePozo(r.pozo_id)}` : ''}</p></div>
        <button type="button" class="btn p" data-accion="terminar" data-id="${r.id}">Terminar riego</button></div>`
    );
    const libres = pozos.filter(p => !enCurso.some(r => r.pozo_id === p.id));
    if (libres.length) {
      const t = tarifaDe(libres[0], hoy());
      const consejo = !t
        ? 'Cargá el precio de la luz para ver cuánto cuesta cada riego.'
        : t.precio_alta > t.precio_baja
          ? `El horario caro es de ${t.alta_desde} a ${t.alta_hasta}.`
          : 'La luz cuesta lo mismo a toda hora.';
      const titulo = !varios
        ? 'La bomba está parada'
        : enCurso.length
          ? 'Hay otra bomba parada'
          : 'Las bombas están paradas';
      andando.push(`<div class="papel ahora"><div><b>${titulo}</b><p>${consejo}</p></div>
        <button type="button" class="btn p" data-accion="empezar" data-pozo="${libres[0].id}">Empezar riego</button></div>`);
    }
    $('ahora').innerHTML = andando.join('');
  }

  function dibujarCifras() {
    const { riegos, cuarteles: porCuartel } = estado.datos;
    const sumar = (lista, campo) => lista.reduce((s, x) => s + (x[campo] || 0), 0);
    const estimado = sumar(porCuartel, 'estimado');
    const facturado = sumar(porCuartel, 'facturado');
    const m3 = sumar(riegos, 'm3');
    const origen = !facturado
      ? 'Estimado, sin impuestos'
      : estimado
        ? `${plata(facturado)} con factura`
        : 'Todo con factura';
    $('cifras').innerHTML = [
      ['Costo de la luz', plata(estimado + facturado), origen],
      ['Horas de bombeo', num(sumar(riegos, 'horas'), 1), `${num(sumar(riegos, 'horasCaras'), 1)} en horario caro`],
      ['Energía', `${num(sumar(riegos, 'kwh'))} kWh`, m3 ? `${num(m3)} m³ estimados` : 'Sin caudal cargado'],
      ['Podías ahorrar', plata(sumar(riegos, 'ahorro')), 'Regando en horario barato', 'caro']
    ]
      .map(([a, b, c, k]) => `<div class="${k || ''}"><dt>${a}</dt><dd>${b}</dd><small>${c}</small></div>`)
      .join('');
  }

  function dibujarCuarteles() {
    const lista = estado.datos.cuarteles;
    if (!lista.length) {
      $('cuarteles').innerHTML = '<p class="vacio">Todavía no hay riegos en esta temporada.</p>';
      return;
    }
    const filas = lista.map(c => {
      const costo = c.estimado + c.facturado;
      return `<tr><td>${escapeHtml(c.nombre)}<small>${c.area ? `${num(c.area, 2)} ha` : 'Sin superficie cargada'}</small></td>
        <td class="num sec">${num(c.horas, 1)}</td><td class="num sec">${c.m3 && c.area ? `${num(c.m3 / c.area / 10)} mm` : '-'}</td>
        <td class="num">${plata(costo)}</td><td class="num">${c.area ? plata(costo / c.area) : '-'}</td></tr>`;
    });
    const total = lista.reduce((s, c) => s + c.estimado + c.facturado, 0);
    $('cuarteles').innerHTML =
      `<table><thead><tr><th>Cuartel</th><th class="num sec">Horas</th><th class="num sec">Agua</th><th class="num">Costo</th><th class="num">Por ha</th></tr></thead>
      <tbody>${filas.join('')}</tbody><tfoot><tr><td>Total</td><td class="sec"></td><td class="sec"></td><td class="num">${plata(total)}</td><td></td></tr></tfoot></table>`;
  }

  function dibujarRiegos() {
    const { riegos, pozos } = estado.datos;
    $('btn-planilla').hidden = !riegos.length;
    if (!riegos.length) {
      $('riegos').innerHTML = '<p class="vacio">Todavía no hay riegos en esta temporada.</p>';
      return;
    }
    const filas = riegos.map(r => {
      const caro = r.horasCaras > 0.01 ? `<span class="caro-t">${duracion(r.horasCaras)}</span>` : 'Nada';
      const de = pozos.length > 1 ? `, ${nombrePozo(r.pozo_id)}` : '';
      return `<tr><td><button type="button" class="enlace" data-accion="corregir" data-id="${r.id}">${cuarteles(r)}</button>
        <small>${cuando(r.inicio)} a ${hora(r.fin)}${de}</small><small class="solo-celular">${duracion(r.horas)}, en horario caro: ${caro}</small></td>
        <td class="num sec">${duracion(r.horas)}</td><td class="num sec">${caro}</td><td class="num sec">${num(r.kwh)}</td>
        <td class="num">${r.costo === null ? '-' : plata(r.costo)}</td></tr>`;
    });
    $('riegos').innerHTML =
      `<table><thead><tr><th>Riego</th><th class="num sec">Duración</th><th class="num sec">En horario caro</th><th class="num sec">kWh</th><th class="num">Costo estimado</th></tr></thead><tbody>${filas.join('')}</tbody></table>`;
  }

  function dibujarPendientes() {
    const { riegos, enCurso, pozos } = estado.datos;
    const partes = [];
    const agregar = (titulo, texto, accion = '') => partes.push(`<li><b>${titulo}</b><p>${texto}</p>${accion}</li>`);
    const boton = (accion, texto, datos = '') =>
      `<button type="button" class="enlace" data-accion="${accion}" ${datos}>${texto}</button>`;

    for (const r of enCurso.filter(x => Date.now() - x.inicio > 24 * HORA)) {
      agregar(
        `Riego abierto desde el ${cuando(r.inicio)}`,
        'Lleva más de un día. Si ya terminó, poné la hora real.',
        boton('terminar', 'Terminar riego', `data-id="${r.id}"`)
      );
    }
    for (const p of pozos) {
      const ver = boton('pozo', 'Ver pozo y bomba', `data-pozo="${p.id}"`);
      const nombre = escapeHtml(p.nombre);
      if (!p.tarifas.length) {
        agregar(`${nombre}: falta el precio de la luz`, 'Sin el precio no se puede estimar el costo.', ver);
      }
      if (p.service_cada_horas && p.horas_uso >= p.service_cada_horas * PARTE_AVISO) {
        agregar(
          `${nombre}: service de la bomba`,
          `Lleva ${num(Math.floor(p.horas_uso))} de ${num(p.service_cada_horas)} horas.`,
          ver
        );
      }
      if (p.consumo && p.consumo.alto) {
        agregar(
          `${nombre}: la bomba consume más`,
          `El último riego tomó ${num(p.consumo.ultimo, 1)} kW y el promedio anterior es ${num(p.consumo.promedio, 1)}. Puede ser desgaste o que bajó el agua.`,
          ver
        );
      }
    }
    const mes = hoy().slice(0, 7);
    const sinFactura = riegos.filter(r => !r.factura_id && paraCampo(r.inicio).slice(0, 7) < mes).length;
    if (sinFactura) {
      agregar(
        `${sinFactura === 1 ? '1 riego' : `${sinFactura} riegos`} sin factura`,
        'Son de meses anteriores: su costo todavía es estimado.',
        boton('factura', 'Cargar factura de luz')
      );
    }
    const peor = [...riegos].sort((a, b) => (b.ahorro || 0) - (a.ahorro || 0))[0];
    if (peor && peor.ahorro > 1) {
      agregar(
        `Riego del ${diaMes(peor.inicio)}: se pagó de más`,
        `Tuvo ${duracion(peor.horasCaras)} en horario caro. En horario barato costaba ${plata(peor.ahorro)} menos.`
      );
    }
    $('pendientes').innerHTML = partes.join('') || '<li><p>No hay nada pendiente.</p></li>';
  }

  function dibujarFacturas() {
    const lista = estado.datos.facturas;
    $('facturas').innerHTML =
      lista
        .map(
          f => `<li><b>${AT.formatDate(f.desde)} al ${AT.formatDate(f.hasta)}</b>
          <p>${pesos(f.total)}, ${num(f.kwh)} kWh.${f.comprobante_id ? ' Está en IVA.' : ''}</p>
          <button type="button" class="enlace" data-accion="borrar-factura" data-id="${f.id}">Borrar</button></li>`
        )
        .join('') || '<li><p>Todavía no cargaste ninguna.</p></li>';
  }

  // ---------- Pozo ----------
  function dibujarPozo() {
    const { pozos } = estado.datos;
    const p = pozo();
    $('elegir-pozo').replaceChildren(...pozos.map(x => new Option(x.nombre, x.id)));
    $('elegir-pozo').value = p.id;
    $('elegir-pozo').hidden = pozos.length < 2;
    const quitar = (accion, id) =>
      `<button type="button" class="enlace" data-accion="${accion}" data-id="${id}">Borrar</button>`;
    $('tarifas').innerHTML = p.tarifas.length
      ? `<table><thead><tr><th>Desde</th><th class="num">Caro</th><th class="num">Barato</th><th></th></tr></thead><tbody>${[
          ...p.tarifas
        ]
          .reverse()
          .map(
            t =>
              `<tr><td>${AT.formatDate(t.desde)}<small>Caro de ${t.alta_desde} a ${t.alta_hasta}</small></td><td class="num">${pesos(t.precio_alta)}</td><td class="num">${pesos(t.precio_baja)}</td><td class="num">${quitar('borrar-tarifa', t.id)}</td></tr>`
          )
          .join('')}</tbody></table>`
      : '<p class="vacio">Cargá el precio del kWh para ver cuánto cuesta cada riego.</p>';
    const dato = (v, unidad) => (v === null ? '-' : `${num(v, 2)} ${unidad}`);
    $('mediciones').innerHTML = p.mediciones.length
      ? `<table><thead><tr><th>Fecha</th><th class="num">Agua parada</th><th class="num">Agua andando</th><th class="num">Caudal</th><th class="num">Amperes</th><th></th></tr></thead><tbody>${p.mediciones
          .map(
            m =>
              `<tr><td>${AT.formatDate(m.fecha)}</td><td class="num">${dato(m.nivel_parada, 'm')}</td><td class="num">${dato(m.nivel_andando, 'm')}</td><td class="num">${dato(m.caudal, 'm³/h')}</td><td class="num">${dato(m.amperes, 'A')}</td><td class="num">${quitar('borrar-medicion', m.id)}</td></tr>`
          )
          .join('')}</tbody></table>`
      : '<p class="vacio">Anotar el nivel y el caudal cada tanto muestra si el pozo o la bomba andan peor.</p>';

    const maquinas = '<a class="enlace" href="campo.html?tab=maquinas">Ir a Máquinas</a>';
    const ultimo = p.ultimo_service ? `Último service: ${AT.formatDate(p.ultimo_service)}.` : 'Sin services cargados.';
    $('service').innerHTML = !p.bien_id
      ? '<p class="nota">El pozo no tiene una bomba asignada.</p><button type="button" class="enlace" data-accion="editar-pozo">Elegir bomba</button>'
      : p.service_cada_horas
        ? `<b>${num(Math.floor(p.horas_uso))} de ${num(p.service_cada_horas)} horas</b>
          <progress max="${p.service_cada_horas}" value="${p.horas_uso}" aria-label="Horas desde el último service"></progress>
          <p class="nota">${ultimo} Se registra en la ficha de la bomba.</p>${maquinas}`
        : `<b>${num(p.horas_uso, 1)} horas de bombeo</b><p class="nota">${ultimo} Para que te avise, poné cada cuántas horas va en la ficha de la bomba. Lo dice el fabricante o el bombista.</p>${maquinas}`;
    $('datos-pozo').innerHTML = `<dl class="datos">${[
      ['Nombre', p.nombre],
      ['Finca', p.finca],
      ['Bomba', p.bomba || 'Sin asignar'],
      ['Consumo', `${num(p.kw, 2)} kW`],
      ['Caudal', p.caudal ? `${num(p.caudal, 2)} m³/h` : 'Sin cargar'],
      ['Perforación', p.perforacion || 'Sin cargar']
    ]
      .map(([a, b]) => `<dt>${a}</dt><dd>${escapeHtml(b)}</dd>`)
      .join('')}</dl><button type="button" class="enlace" data-accion="editar-pozo">Corregir datos</button>`;
  }

  // ---------- Formularios ----------
  // Guarda, cierra y vuelve a cargar; si falla, muestra el motivo en el formulario.
  function alGuardar(id, guardar) {
    const form = $(`form-${id}`);
    const error = form.querySelector('.error');
    form.addEventListener('input', () => (error.textContent = ''));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const boton = form.querySelector('.pie .p');
      error.textContent = '';
      boton.disabled = true;
      try {
        const mensaje = await guardar(form.elements);
        $(`dlg-${id}`).close();
        await cargar();
        avisar(mensaje);
      } catch (err) {
        error.textContent = err.message;
        error.scrollIntoView({ block: 'nearest' });
      } finally {
        boton.disabled = false;
      }
    });
  }
  function abrir(id) {
    $(`form-${id}`).querySelector('.error').textContent = '';
    $(`dlg-${id}`).showModal();
    $(`dlg-${id}`).scrollTop = 0;
  }
  function limpiar(id) {
    $(`form-${id}`).reset();
    return $(`form-${id}`).elements;
  }
  const exigir = (cumple, mensaje) => {
    if (!cumple) throw new Error(mensaje);
  };
  function opcionesPozo(campo, caja, elegido) {
    campo.replaceChildren(...estado.datos.pozos.map(p => new Option(p.nombre, p.id)));
    campo.value = elegido || estado.datos.pozos[0].id;
    $(caja).hidden = estado.datos.pozos.length < 2;
  }

  // Riego: se empieza, se termina, se anota uno pasado o se corrige.
  const FR = $('form-riego').elements;
  let modo = 'pasado';
  let actual = null;

  function abrirRiego(nuevoModo, riego, pozoId) {
    modo = nuevoModo;
    actual = riego || null;
    const facturado = !!(actual && actual.factura_id);
    limpiar('riego');
    opcionesPozo(FR.pozo, 'caja-pozo', actual ? actual.pozo_id : pozoId);
    const titulos = { empezar: 'Empezar riego', terminar: 'Terminar riego', pasado: 'Anotar un riego pasado' };
    $('titulo-riego').textContent = titulos[modo] || (facturado ? 'Riego facturado' : 'Corregir riego');
    const boton = $('form-riego').querySelector('.pie .p');
    boton.textContent = modo === 'empezar' ? 'Empezar ahora' : 'Guardar riego';
    boton.hidden = facturado;
    $('btn-borrar-riego').hidden = !actual || facturado;
    for (const c of $('form-riego').querySelectorAll('[data-fin]')) c.hidden = modo === 'empezar';

    const elegidos = actual ? actual.lotes.map(l => l.loteId) : [];
    const lotes = estado.lotes.filter(l => l.activo || elegidos.includes(l.id));
    const finca = id =>
      estado.fincas.length > 1 ? `${escapeHtml((estado.fincas.find(f => f.id === id) || {}).nombre || '')}, ` : '';
    $('lotes').innerHTML =
      lotes
        .map(
          l => `<label class="elegir"><input type="checkbox" value="${l.id}"${elegidos.includes(l.id) || lotes.length === 1 ? ' checked' : ''}>${escapeHtml(l.nombre)}
        <span>${finca(l.finca_id)}${l.area ? `${num(Number(l.area), 2)} ha` : 'sin superficie'}</span></label>`
        )
        .join('') || '<p class="nota">Primero cargá tus cuarteles en Inicio.</p>';
    FR.inicio.value = actual ? paraCampo(actual.inicio) : modo === 'empezar' ? paraCampo(new Date()) : '';
    FR.fin.value = actual && actual.fin ? paraCampo(actual.fin) : modo === 'terminar' ? paraCampo(new Date()) : '';
    if (actual) {
      FR.lecturaInicial.value = actual.lectura_inicial ?? '';
      FR.lecturaFinal.value = actual.lectura_final ?? '';
      FR.notas.value = actual.notas || '';
    }
    for (const c of $('form-riego').querySelectorAll('input, select')) c.disabled = facturado;
    dibujarCuenta();
    abrir('riego');
  }

  // El mismo cálculo que hace la API, para verlo mientras se completa.
  function dibujarCuenta() {
    const caja = $('cuenta');
    const p = estado.datos.pozos.find(x => x.id === Number(FR.pozo.value));
    const inicio = new Date(FR.inicio.value);
    const t = tarifaDe(p, FR.inicio.value.slice(0, 10));
    const esCara = h => t && h >= t.alta_desde && h < t.alta_hasta;
    if (modo === 'empezar') {
      const cara = esCara(inicio.getHours());
      caja.hidden = !t || t.precio_alta <= t.precio_baja || Number.isNaN(inicio.getTime());
      if (caja.hidden) return;
      const [alta, baja] = [plata(p.kw * t.precio_alta), plata(p.kw * t.precio_baja)];
      caja.innerHTML = cara
        ? `<b class="caro-t">A esta hora la luz está cara</b><p class="nota">Cada hora de bombeo cuesta ${alta}. Desde las ${t.alta_hasta}, ${baja}.</p>`
        : `<b>A esta hora la luz está barata</b><p class="nota">Cada hora de bombeo cuesta ${baja}. De ${t.alta_desde} a ${t.alta_hasta}, ${alta}.</p>`;
      return;
    }
    caja.hidden = false;
    const fin = new Date(FR.fin.value);
    const horas = (fin - inicio) / HORA;
    const [l1, l2] = [valor(FR.lecturaInicial.value), valor(FR.lecturaFinal.value)];
    if (!(horas > 0) || horas > 168 || (l2 !== null && !(l2 > l1))) {
      caja.innerHTML = '<p class="nota">Completá las horas para ver el costo.</p>';
      return;
    }
    const kwh = l1 !== null && l2 !== null ? l2 - l1 : horas * (actual ? actual.kw : p.kw);
    let caras = 0;
    const usadas = new Set();
    for (let i = +inicio; i < +fin; i += 60000) {
      const h = new Date(i).getHours();
      usadas.add(h);
      if (esCara(h)) caras += Math.min(60000, fin - i) / HORA;
    }
    if (!t) {
      caja.innerHTML = `<b>${duracion(horas)}, ${num(kwh, 1)} kWh</b><p class="nota">Falta cargar el precio de la luz.</p>`;
      return;
    }
    const caros = (kwh * caras) / horas;
    const costo = caros * t.precio_alta + (kwh - caros) * t.precio_baja;
    const ahorro = caros * (t.precio_alta - t.precio_baja);
    const barras = Array.from(
      { length: 24 },
      (_, h) => `<i class="${esCara(h) ? 'c' : ''} ${usadas.has(h) ? 'r' : ''}"></i>`
    );
    caja.innerHTML = `<div class="banda" aria-hidden="true">${barras.join('')}</div>
      <div class="horas" aria-hidden="true"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
      <b>${duracion(horas)}, ${num(kwh, 1)} kWh, ${plata(costo)}</b>
      <p class="nota">${caras > 0.01 ? `<span class="caro-t">${duracion(caras)} en horario caro.</span>${ahorro > 1 ? ` En horario barato costaba ${plata(ahorro)} menos.` : ''}` : 'Todo en horario barato.'} Es un estimado sin impuestos.</p>`;
  }
  $('form-riego').addEventListener('input', dibujarCuenta);

  alGuardar('riego', async F => {
    const loteIds = [...$('lotes').querySelectorAll('input:checked')].map(i => Number(i.value));
    exigir(loteIds.length, 'Elegí al menos un cuartel.');
    exigir(F.inicio.value, 'Falta cuándo empieza.');
    exigir(modo === 'empezar' || F.fin.value, 'Falta cuándo termina.');
    // El campo no tiene segundos: si no se cambió la hora, se manda la original.
    const inicio = actual && F.inicio.value === paraCampo(actual.inicio) ? actual.inicio : new Date(F.inicio.value);
    const datos = {
      pozoId: Number(F.pozo.value),
      loteIds,
      inicio: inicio.toISOString(),
      fin: modo === 'empezar' ? null : new Date(F.fin.value).toISOString(),
      lecturaInicial: valor(F.lecturaInicial.value),
      lecturaFinal: modo === 'empezar' ? null : valor(F.lecturaFinal.value),
      notas: F.notas.value
    };
    if (actual) await AgroAPI.corregirRiego(actual.id, datos);
    else await AgroAPI.crearRiego(datos);
    return modo === 'empezar' ? 'Riego en curso' : 'Riego guardado';
  });

  // Factura de luz
  const FF = $('form-factura').elements;
  let gastosLuz = [];
  let vuelta = 0;

  async function abrirFactura() {
    try {
      gastosLuz = (await AgroAPI.getGastos()).filter(g => !g.factura_luz_id);
    } catch (err) {
      return avisar(err.message, 'error');
    }
    limpiar('factura');
    opcionesPozo(FF.pozo, 'caja-pozo-factura');
    // Propone el mes pasado completo.
    const primero = new Date(`${hoy().slice(0, 7)}-01T12:00:00Z`);
    FF.hasta.value = new Date(primero - 24 * HORA).toISOString().slice(0, 10);
    FF.desde.value = `${FF.hasta.value.slice(0, 7)}-01`;
    FF.fechaPago.value = hoy();
    // Primero los que parecen de luz.
    const esLuz = g => /luz|energ|electr|riego|pozo|edemsa/i.test(g.concepto);
    gastosLuz.sort((a, b) => esLuz(b) - esLuz(a));
    $('gastos-luz').innerHTML =
      gastosLuz
        .slice(0, 40)
        .map(
          g =>
            `<label class="tilde"><input type="checkbox" value="${g.id}"><span>${escapeHtml(g.concepto)}<small class="nota" style="display:block">${AT.formatDate(g.fecha || g.creado_en)}, ${escapeHtml(AT.getNombreLote(g.lote_id))}</small></span><span class="num" style="flex:none">${pesos(Number(g.monto))}</span></label>`
        )
        .join('') || '<p class="nota">No hay gastos cargados.</p>';
    actualizarFactura();
    abrir('factura');
  }

  const marcados = () => [...$('gastos-luz').querySelectorAll('input:checked')].map(i => Number(i.value));

  async function actualizarFactura() {
    const unir = FF.modo.value === 'unir';
    $('gastos-luz').hidden = !unir;
    $('caja-pago').hidden = unir;
    FF.total.disabled = unir;
    if (unir) {
      const suma = gastosLuz.filter(g => marcados().includes(g.id)).reduce((s, g) => s + Number(g.monto), 0);
      FF.total.value = suma ? suma.toFixed(2) : '';
    }
    $('rotulo-pago').textContent = FF.estadoPago.value === 'programado' ? 'Vencimiento' : 'Fecha de pago';
    const esta = (vuelta += 1);
    const datos = { pozoId: FF.pozo.value, desde: FF.desde.value, hasta: FF.hasta.value, total: FF.total.value };
    $('falta').hidden = true;
    if (!datos.desde || !datos.hasta || !(Number(datos.total) > 0)) {
      $('reparto').innerHTML = '<p class="nota">Completá el total para ver cómo se reparte.</p>';
      return;
    }
    let r;
    try {
      r = await AgroAPI.getRepartoLuz(datos);
    } catch (err) {
      if (esta === vuelta) $('reparto').innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
      return;
    }
    // Mientras se escribe salen varios pedidos: vale solo el último.
    if (esta !== vuelta) return;
    const total = Number(datos.total);
    $('reparto').innerHTML =
      `<div class="papel rueda"><table><thead><tr><th>Cuartel</th><th class="num">Parte</th><th class="num">Le toca</th></tr></thead><tbody>${r.partes
        .map(
          p =>
            `<tr><td>${escapeHtml(p.nombre)}</td><td class="num">${num((p.monto / total) * 100, 1)} %</td><td class="num">${pesos(p.monto)}</td></tr>`
        )
        .join('')}</tbody></table></div>`;
    const kwh = Number(FF.kwh.value);
    const faltan = kwh - r.kwhRegistrados;
    $('falta').hidden = !(r.base === 'superficie' || faltan > kwh * SIN_REGISTRAR);
    $('falta').textContent =
      r.base === 'superficie'
        ? 'No hay riegos anotados en ese período: se reparte por hectárea.'
        : `Hay ${num(faltan)} kWh sin registrar (${num((faltan / kwh) * 100)} %). Puede faltar anotar algún riego.`;
  }
  let espera;
  $('form-factura').addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(actualizarFactura, 250);
  });

  alGuardar('factura', async F => {
    const unir = F.modo.value === 'unir';
    const gastoIds = unir ? marcados() : [];
    exigir(F.desde.value && F.hasta.value, 'Falta el período de consumo.');
    exigir(!unir || gastoIds.length, 'Marcá qué gasto es el de la luz.');
    exigir(unir || Number(F.total.value) > 0, 'Falta el total de la factura.');
    exigir(Number(F.kwh.value) > 0, 'Faltan los kWh facturados.');
    const datos = {
      pozoId: Number(F.pozo.value),
      desde: F.desde.value,
      hasta: F.hasta.value,
      kwh: Number(F.kwh.value)
    };
    if (unir) datos.gastoIds = gastoIds;
    else {
      Object.assign(datos, {
        total: Number(F.total.value),
        estadoPago: F.estadoPago.value,
        fechaPago: F.fechaPago.value || undefined
      });
    }
    await AgroAPI.crearFacturaLuz(datos);
    return unir ? 'Factura guardada' : 'Factura guardada y repartida en Gastos';
  });

  // Pozo
  const FP = $('form-pozo').elements;
  let editado = null;

  async function abrirPozo(p) {
    let bienes;
    try {
      bienes = await AgroAPI.getBienes();
    } catch (err) {
      return avisar(err.message, 'error');
    }
    editado = p || null;
    limpiar('pozo');
    $('titulo-pozo').textContent = p ? 'Corregir pozo' : 'Agregar pozo';
    $('btn-borrar-pozo').hidden = $('nota-pozo').hidden = !p;
    FP.finca.replaceChildren(...estado.fincas.map(f => new Option(f.nombre, f.id)));
    FP.bomba.replaceChildren(
      new Option(p ? 'Sin asignar' : 'Crearla en Máquinas', ''),
      ...bienes.filter(b => b.estado !== 'baja' || (p && b.id === p.bien_id)).map(b => new Option(b.nombre, b.id))
    );
    if (p) {
      FP.nombre.value = p.nombre;
      FP.finca.value = p.finca_id;
      FP.bomba.value = p.bien_id || '';
      FP.kw.value = p.kw;
      FP.caudal.value = p.caudal ?? '';
      FP.perforacion.value = p.perforacion || '';
    } else FP.nombre.value = `Pozo ${estado.datos.pozos.length + 1}`;
    abrir('pozo');
  }
  $('form-pozo').addEventListener('input', e => {
    if (!['l1', 'l2', 'minutos'].includes(e.target.name)) return;
    const kw = (Number(FP.l2.value) - Number(FP.l1.value)) / (Number(FP.minutos.value) / 60);
    if (FP.l1.value && kw > 0 && Number.isFinite(kw)) FP.kw.value = kw.toFixed(2);
  });
  alGuardar('pozo', async F => {
    exigir(F.nombre.value.trim(), 'Falta el nombre.');
    exigir(Number(F.kw.value) > 0, 'Falta el consumo de la bomba.');
    const datos = {
      nombre: F.nombre.value,
      fincaId: Number(F.finca.value),
      bienId: valor(F.bomba.value),
      kw: Number(F.kw.value),
      caudal: valor(F.caudal.value),
      perforacion: F.perforacion.value
    };
    const guardado = editado ? await AgroAPI.corregirPozo(editado.id, datos) : await AgroAPI.crearPozo(datos);
    estado.pozoId = guardado.id;
    // Lo que sigue después de cargar un pozo es el precio de la luz.
    if (!editado) history.replaceState(null, '', '?ver=pozo');
    return 'Pozo guardado';
  });

  alGuardar('tarifa', async F => {
    exigir(F.desde.value, 'Falta desde cuándo vale.');
    exigir(Number(F.alta.value) > 0 && Number(F.baja.value) > 0, 'Faltan los precios.');
    await AgroAPI.guardarTarifaRiego(pozo().id, {
      desde: F.desde.value,
      precioAlta: Number(F.alta.value),
      precioBaja: Number(F.baja.value),
      altaDesde: Number(F.de.value),
      altaHasta: Number(F.a.value)
    });
    return 'Precio guardado';
  });
  alGuardar('medicion', async F => {
    const datos = { fecha: F.fecha.value };
    for (const c of ['nivelParada', 'nivelAndando', 'caudal', 'amperes']) datos[c] = valor(F[c].value);
    await AgroAPI.crearMedicionPozo(pozo().id, datos);
    return 'Medición guardada';
  });

  // ---------- Botones ----------
  const buscar = b => [...estado.datos.enCurso, ...estado.datos.riegos].find(r => r.id === Number(b.dataset.id));

  async function borrar(titulo, texto, tarea, dialogo) {
    if (!(await confirmar(titulo, texto, 'Borrar'))) return;
    try {
      await tarea();
      if (dialogo) $(dialogo).close();
      await cargar();
      avisar('Borrado');
    } catch (err) {
      avisar(err.message, 'error');
    }
  }

  const acciones = {
    empezar: b => abrirRiego('empezar', null, b.dataset.pozo),
    pasado: () => abrirRiego('pasado'),
    terminar: b => abrirRiego('terminar', buscar(b)),
    corregir: b => abrirRiego('corregir', buscar(b)),
    factura: abrirFactura,
    pozo(b) {
      if (b.dataset.pozo) estado.pozoId = Number(b.dataset.pozo);
      mostrar('pozo');
    },
    volver: () => mostrar('riego'),
    'nuevo-pozo': () => abrirPozo(),
    'editar-pozo': () => abrirPozo(pozo()),
    tarifa() {
      const F = limpiar('tarifa');
      const ultima = pozo().tarifas.at(-1);
      F.desde.value = `${hoy().slice(0, 7)}-01`;
      F.de.value = ultima ? ultima.alta_desde : 14;
      F.a.value = ultima ? ultima.alta_hasta : 23;
      abrir('tarifa');
    },
    medicion() {
      limpiar('medicion').fecha.value = hoy();
      abrir('medicion');
    },
    'borrar-riego': () =>
      borrar(
        '¿Borrar este riego?',
        'También se borra del Cuaderno de campo.',
        () => AgroAPI.borrarRiego(actual.id),
        'dlg-riego'
      ),
    'borrar-factura'(b) {
      const f = estado.datos.facturas.find(x => x.id === Number(b.dataset.id));
      const texto = f.creo_gastos
        ? 'También se borran los gastos que creó. Los riegos quedan, con su costo estimado.'
        : 'El gasto queda cargado. Los riegos vuelven a su costo estimado.';
      return borrar('¿Borrar esta factura de luz?', texto, () => AgroAPI.borrarFacturaLuz(f.id));
    },
    'borrar-tarifa': b =>
      borrar('¿Borrar este precio?', 'Los riegos de esas fechas pasan a usar otro precio.', () =>
        AgroAPI.borrarTarifaRiego(pozo().id, b.dataset.id)
      ),
    'borrar-medicion': b =>
      borrar('¿Borrar esta medición?', 'No se puede deshacer.', () =>
        AgroAPI.borrarMedicionPozo(pozo().id, b.dataset.id)
      ),
    'borrar-pozo': () =>
      borrar(
        '¿Borrar este pozo?',
        'Se borran también sus precios y mediciones. La bomba queda en Máquinas.',
        () => AgroAPI.borrarPozo(editado.id),
        'dlg-pozo'
      ),
    planilla() {
      const { celda, texto, importe } = Archivos;
      const { pozos, riegos, desde, hasta } = estado.datos;
      const filas = [
        ['Fecha', 'Empieza', 'Termina', 'Pozo', 'Cuarteles', 'Horas', 'Horas caras', 'kWh', 'm3', 'Costo estimado'].map(
          celda
        )
      ];
      for (const r of [...riegos].reverse()) {
        filas.push([
          celda(AT.formatDate(paraCampo(r.inicio).slice(0, 10))),
          celda(hora(r.inicio)),
          celda(hora(r.fin)),
          texto(pozos.find(p => p.id === r.pozo_id).nombre),
          texto(enPalabras(r.lotes.map(l => l.nombre))),
          importe(r.horas),
          importe(r.horasCaras),
          importe(r.kwh),
          r.m3 === null ? celda('') : importe(r.m3),
          r.costo === null ? celda('') : importe(r.costo)
        ]);
      }
      filas.push(
        [],
        ['Cuartel', 'Hectáreas', 'Horas', 'kWh', 'm3', 'Con factura', 'Estimado', 'Por hectárea'].map(celda)
      );
      for (const c of estado.datos.cuarteles) {
        filas.push([
          texto(c.nombre),
          c.area ? importe(c.area) : celda(''),
          importe(c.horas),
          importe(c.kwh),
          importe(c.m3),
          importe(c.facturado),
          importe(c.estimado),
          c.area ? importe((c.facturado + c.estimado) / c.area) : celda('')
        ]);
      }
      Archivos.guardar(Archivos.planilla(filas), `riego-${desde.slice(0, 4)}-${hasta.slice(0, 4)}.csv`);
    }
  };

  document.addEventListener('click', e => {
    const boton = e.target.closest('button');
    if (!boton) return;
    if (boton.dataset.accion) acciones[boton.dataset.accion](boton);
    else if ('cerrar' in boton.dataset) boton.closest('dialog').close();
  });

  $('temporada').replaceChildren(
    ...Array.from({ length: 4 }, (_, i) => anioActual() - i).map(
      a => new Option(`Temporada ${a}/${String(a + 1).slice(2)}`, a)
    )
  );
  $('temporada').addEventListener('change', cargar);
  $('elegir-pozo').addEventListener('change', () => {
    estado.pozoId = Number($('elegir-pozo').value);
    dibujar();
  });

  AT.ready.then(cargar);
})();
