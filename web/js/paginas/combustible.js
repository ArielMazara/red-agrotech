/* ============================================
   AGROTECH - PANTALLA DE COMBUSTIBLE (combustible.html)
   Cargas de cada vehículo, consumo, costo por cuartel, tanque de la finca y reparto de sus compras.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { pesos, hoy, confirmar, correr } = Contable;
  const $ = id => document.getElementById(id);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const DESVIO = 0.2;

  const estado = { datos: null, lotes: [], fincas: [] };

  const num = (n, decimales = 0) => n.toLocaleString('es-AR', { maximumFractionDigits: decimales });
  const plata = n => pesos(Math.round(n));
  const valor = v => (v === '' ? null : Number(v));
  const sumar = (lista, campo) => lista.reduce((s, x) => s + (x[campo] || 0), 0);
  const enPalabras = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);
  const unidad = mide => (mide === 'km' ? 'l/100 km' : 'l/h');
  const consumo = (n, mide) => `${num(n, 1)} ${unidad(mide)}`;
  const enTablero = (n, mide) => `${num(n, 1)} ${mide === 'km' ? 'km' : 'h'}`;
  // Resalta un consumo fuera de lo normal.
  const marcado = (m, mide) =>
    m.raro ? `<span class="caro-t">${consumo(m.consumo, mide)}</span>` : consumo(m.consumo, mide);
  const vehiculo = id => estado.datos.vehiculos.find(v => v.id === Number(id));

  // ---------- Carga ----------
  async function cargar() {
    try {
      const [desde, hasta] = $('periodo').value.split('_');
      const [datos, lotes, fincas] = await Promise.all([
        AgroAPI.getCombustible(desde, hasta),
        AgroAPI.getLotes(),
        AgroAPI.getFincas()
      ]);
      Object.assign(estado, { datos, lotes, fincas });
      $('error-carga').hidden = true;
      dibujar();
    } catch (err) {
      $('error-carga').textContent = `No se pudo cargar el combustible: ${err.message}`;
      $('error-carga').hidden = false;
    }
  }

  function dibujar() {
    const hay = estado.datos.vehiculos.length > 0;
    $('ver-combustible').hidden = false;
    $('sin-vehiculos').hidden = hay;
    $('con-vehiculos').hidden = $('btn-carga').hidden = $('periodo').hidden = !hay;
    dibujarTanques();
    if (!hay) return;
    dibujarCifras();
    dibujarVehiculos();
    dibujarCargas();
    dibujarPendientes();
    dibujarCuarteles();
    dibujarCompras();
  }

  function dibujarTanques() {
    const { tanques } = estado.datos;
    $('tanques').innerHTML =
      tanques
        .map(t => {
          const compra = t.ultima_compra
            ? `Última compra: ${AT.formatDate(t.ultima_compra.fecha)}, a ${pesos(t.ultima_compra.precio)} el litro.`
            : 'Falta cargar una compra con su precio.';
          const barra = t.capacidad
            ? `<progress max="${t.capacidad}" value="${Math.max(t.stock, 0)}" aria-label="Litros en el tanque"></progress>`
            : '';
          return `<div class="papel ahora"><div><b>${escapeHtml(t.nombre)}: quedan ${num(t.stock)} litros</b>${barra}
            <p>${t.capacidad ? `Entran ${num(t.capacidad)}. ` : ''}${compra}</p>
            <button type="button" class="enlace" data-accion="tanque" data-id="${t.id}">Datos del tanque</button></div>
            <button type="button" class="btn" data-accion="medir" data-id="${t.id}">Medir el tanque</button></div>`;
        })
        .join('') ||
      `<div class="papel ahora"><div><b>Tanque de la finca</b><p>Si tenés uno, agregalo para saber cuánto queda. También podés anotar cargas en estaciones de servicio.</p></div>
        <button type="button" class="btn" data-accion="tanque">Agregar tanque</button></div>`;
  }

  function dibujarCifras() {
    const { cargas } = estado.datos;
    const raras = cargas.filter(c => c.medicion && c.medicion.raro).length;
    const estacion = cargas.filter(c => !c.insumo_id);
    $('cifras').innerHTML = [
      ['Litros cargados', num(sumar(cargas, 'litros')), cargas.length === 1 ? '1 carga' : `${cargas.length} cargas`],
      ['Costo por uso', plata(sumar(cargas, 'costo')), 'Del tanque y de estación'],
      ['En estación', plata(sumar(estacion, 'costo')), 'Ya está en Gastos'],
      ['Consumo raro', num(raras), raras === 1 ? '1 carga para revisar' : 'Cargas para revisar', raras ? 'caro' : '']
    ]
      .map(([a, b, c, k]) => `<div class="${k || ''}"><dt>${a}</dt><dd>${b}</dd><small>${c}</small></div>`)
      .join('');
  }

  function dibujarVehiculos() {
    const lista = estado.datos.vehiculos.filter(v => v.estado !== 'baja' || v.litros);
    const filas = lista.map(v => {
      const m = v.ultima_medicion;
      const habitual = m && m.habitual ? consumo(m.habitual, v.mide) : 'Faltan datos';
      return `<tr><td>${escapeHtml(v.nombre)}<small class="solo-celular">${num(v.litros, 1)} litros</small></td>
        <td class="num sec">${num(v.litros, 1)}</td><td class="num">${m ? marcado(m, v.mide) : 'Sin medir'}</td>
        <td class="num sec">${habitual}</td><td class="num">${plata(v.costo)}</td></tr>`;
    });
    $('vehiculos').innerHTML =
      `<table><thead><tr><th>Vehículo</th><th class="num sec">Litros</th><th class="num">Último consumo</th><th class="num sec">Habitual</th><th class="num">Costo</th></tr></thead>
      <tbody>${filas.join('')}</tbody><tfoot><tr><td>Total</td><td class="num sec">${num(sumar(lista, 'litros'), 1)}</td><td></td><td class="sec"></td><td class="num">${plata(sumar(lista, 'costo'))}</td></tr></tfoot></table>`;
  }

  function dibujarCargas() {
    const { cargas } = estado.datos;
    $('btn-planilla').hidden = !cargas.length;
    if (!cargas.length) {
      $('cargas').innerHTML = '<p class="vacio">Todavía no hay cargas en este período.</p>';
      return;
    }
    const filas = cargas.map(
      c => `<tr><td><button type="button" class="enlace" data-accion="corregir" data-id="${c.id}">${escapeHtml(c.vehiculo)}</button>
        <small>${AT.formatDate(c.fecha)}, ${c.insumo_id ? 'tanque' : 'estación'}</small></td>
        <td class="num">${num(c.litros, 1)}</td><td class="num sec">${c.lectura === null ? 'Sin lectura' : enTablero(c.lectura, c.mide)}${c.origen_lectura === 'gps' ? '<small>Por GPS</small>' : ''}</td>
        <td class="num">${c.medicion ? marcado(c.medicion, c.mide) : '-'}</td><td class="num sec">${c.costo === null ? '-' : plata(c.costo)}</td></tr>`
    );
    $('cargas').innerHTML =
      `<table><thead><tr><th>Carga</th><th class="num">Litros</th><th class="num sec">Tablero</th><th class="num">Consumo</th><th class="num sec">Costo</th></tr></thead><tbody>${filas.join('')}</tbody></table>`;
  }

  function dibujarPendientes() {
    const { cargas, tanques } = estado.datos;
    const partes = [];
    const agregar = (titulo, texto, accion = '') =>
      partes.push(`<li><b>${escapeHtml(titulo)}</b><p>${texto}</p>${accion}</li>`);
    const ver = c =>
      `<button type="button" class="enlace" data-accion="corregir" data-id="${c.id}">Ver la carga</button>`;
    for (const t of tanques) {
      if (t.stock < 0) agregar(`${t.nombre}: se cargó más de lo que había`, 'Puede faltar anotar una compra.');
      else if (t.stock_minimo !== null && t.stock <= t.stock_minimo) {
        agregar(`${t.nombre}: hay que comprar`, `Quedan ${num(t.stock)} litros.`);
      }
      if (t.faltante) {
        agregar(
          `${t.nombre}: faltaban ${num(t.faltante.litros, 1)} litros`,
          `Medición del ${AT.formatDate(t.faltante.fecha)}. Puede haber cargas sin anotar. Si las agregás, volvé a medir.`
        );
      }
    }
    if (cargas.some(c => c.costo === null)) {
      agregar('Falta el precio del gasoil', 'Cargá la compra en Stock, con su total, para ver el costo de cada carga.');
    }
    for (const c of cargas) {
      const m = c.medicion;
      if (m && m.raro) {
        agregar(
          `${c.vehiculo}: consumió ${num(Math.abs(m.desvio) * 100)} % ${m.desvio > 0 ? 'más' : 'menos'}`,
          `Carga del ${AT.formatDate(c.fecha)}: ${consumo(m.consumo, c.mide)}. Lo habitual es ${consumo(m.habitual, c.mide)}.`,
          ver(c)
        );
      }
      if (c.sin_movimiento) {
        agregar(
          `${c.vehiculo}: cargó, pero no se movió`,
          `Carga del ${AT.formatDate(c.fecha)}: ${num(c.litros, 1)} litros. Según el GPS, desde la anterior anduvo menos de 1 km.`,
          ver(c)
        );
      }
      if (c.capacidad_tanque && c.litros > c.capacidad_tanque) {
        agregar(
          `${c.vehiculo}: no entran ${num(c.litros, 1)} litros`,
          `Su tanque es de ${num(c.capacidad_tanque, 1)}. Carga del ${AT.formatDate(c.fecha)}.`,
          ver(c)
        );
      }
    }
    $('pendientes').innerHTML = partes.join('') || '<li><p>No hay nada para revisar.</p></li>';
  }

  function dibujarCuarteles() {
    const lista = estado.datos.cuarteles;
    if (!lista.length) {
      $('cuarteles').innerHTML = '<p class="vacio">Todavía no hay cargas en este período.</p>';
      return;
    }
    const filas = lista.map(
      c =>
        `<tr><td>${escapeHtml(c.nombre)}<small>${c.area ? `${plata(c.costo / c.area)} por ha` : 'Sin superficie cargada'}</small></td><td class="num">${num(c.litros, 1)}</td><td class="num">${plata(c.costo)}</td></tr>`
    );
    $('cuarteles').innerHTML =
      `<table><thead><tr><th>Cuartel</th><th class="num">Litros</th><th class="num">Costo</th></tr></thead><tbody>${filas.join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="num">${num(sumar(lista, 'litros'), 1)}</td><td class="num">${plata(sumar(lista, 'costo'))}</td></tr></tfoot></table>`;
  }

  function dibujarCompras() {
    const situacion = c =>
      !c.total
        ? '<p>No tiene un gasto unido. Se une desde Stock.</p>'
        : c.repartida
          ? '<p>Su gasto está repartido según el uso.</p>'
          : c.segunUso.length
            ? `<button type="button" class="enlace" data-accion="reparto" data-id="${c.id}">Repartir según el uso</button>`
            : '<p>Todavía no hay cargas desde esta compra.</p>';
    $('compras').innerHTML =
      estado.datos.compras
        .map(
          c =>
            `<li><b>${AT.formatDate(c.fecha)}: ${num(c.litros)} litros</b>${c.total ? `<p>${pesos(c.total)}</p>` : ''}${situacion(c)}</li>`
        )
        .join('') || '<li><p>No hay compras en este período.</p></li>';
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

  // Carga
  const FC = $('form-carga').elements;
  let actual = null;
  let gastosSueltos = [];
  const marcados = caja => [...$(caja).querySelectorAll('input:checked')].map(i => Number(i.value));

  async function abrirCarga(carga) {
    actual = carga || null;
    limpiar('carga');
    $('titulo-carga').textContent = actual ? 'Corregir carga' : 'Anotar carga';
    $('btn-borrar-carga').hidden = !actual;
    const { vehiculos, tanques } = estado.datos;
    FC.vehiculo.replaceChildren(
      ...vehiculos
        .filter(v => v.estado !== 'baja' || (actual && v.id === actual.bien_id))
        .map(v => new Option(v.nombre, v.id))
    );
    // Una carga no pasa del tanque a una estación: se borra y se carga de nuevo.
    const lugares = tanques.map(t => new Option(t.nombre, t.id));
    if (actual && actual.insumo_id && !tanques.some(t => t.id === actual.insumo_id)) {
      lugares.push(new Option('Tanque dado de baja', actual.insumo_id));
    }
    const estacion = new Option('Estación de servicio', '');
    FC.lugar.replaceChildren(...(!actual ? [...lugares, estacion] : actual.insumo_id ? lugares : [estacion]));

    const elegidos = actual ? actual.lotes.map(l => l.loteId) : [];
    const lotes = estado.lotes.filter(l => l.activo || elegidos.includes(l.id));
    const finca = id =>
      estado.fincas.length > 1 ? `${escapeHtml((estado.fincas.find(f => f.id === id) || {}).nombre || '')}, ` : '';
    $('lotes').innerHTML = lotes
      .map(
        l => `<label class="elegir"><input type="checkbox" value="${l.id}"${elegidos.includes(l.id) ? ' checked' : ''}>${escapeHtml(l.nombre)}
        <span>${finca(l.finca_id)}${l.area ? `${num(Number(l.area), 2)} ha` : 'sin superficie'}</span></label>`
      )
      .join('');
    FC.fecha.value = actual ? actual.fecha : hoy();
    FC.fecha.max = hoy();
    if (actual) {
      FC.vehiculo.value = actual.bien_id;
      FC.lugar.value = actual.insumo_id || '';
      FC.litros.value = actual.litros;
      FC.lectura.value = actual.lectura ?? '';
      FC.lleno.checked = actual.lleno;
      FC.reinicia.checked = actual.reinicia;
      FC.importe.value = actual.insumo_id ? '' : actual.costo;
      FC.notas.value = actual.notas || '';
    }
    $('gastos-sueltos').innerHTML = '';
    origenLectura = actual ? actual.origen_lectura : 'tablero';
    tocoLotes = false;
    actualizarCarga();
    abrir('carga');
    mostrarGps();
  }

  // Lo que anduvo el vehículo desde su carga anterior, si tiene un equipo GPS: propone los cuarteles y, si se
  // mide en km y no falta ningún dato, la lectura.
  let origenLectura = 'tablero';
  let tocoLotes = false;
  async function mostrarGps() {
    const caja = $('segun-gps');
    const v = vehiculo(FC.vehiculo.value);
    const fecha = FC.fecha.value;
    caja.hidden = true;
    if (actual || !v.con_gps || !v.ultima_fecha || !fecha || fecha < v.ultima_fecha) return;
    try {
      // La carga anterior pudo ser a la mañana o a la tarde: para los km se cuenta desde el día siguiente.
      const siguiente = new Date(Date.parse(v.ultima_fecha) + 86400000).toISOString().slice(0, 10);
      const [todo, km] = await Promise.all([
        AgroAPI.getTrabajoGps(v.id, v.ultima_fecha, fecha),
        siguiente <= fecha ? AgroAPI.getTrabajoGps(v.id, siguiente, fecha) : null
      ]);
      if (vehiculo(FC.vehiculo.value) !== v || FC.fecha.value !== fecha) return;
      if (!tocoLotes) {
        for (const i of $('lotes').querySelectorAll('input')) {
          i.checked = todo.lotes.some(l => l.loteId === Number(i.value) && l.minutos >= 5);
        }
      }
      const partes = [`<b>Según el GPS, ${num(todo.km, 1)} km desde la carga anterior</b>`];
      if (v.mide === 'horas') {
        partes.push(
          `<p class="nota">${num(todo.minutos / 60, 1)} horas en movimiento. No reemplazan al horómetro, que cuenta también con el motor prendido y quieto.</p>`
        );
      } else if (km && km.completo && km.km > 0 && v.ultima_lectura !== null) {
        const lectura = Math.round((v.ultima_lectura + km.km) * 10) / 10;
        partes.push(
          `<button type="button" class="enlace" style="text-align:left;padding:0" data-accion="usar-gps" data-lectura="${lectura}">Usar ${num(lectura, 1)} km como lectura</button>`
        );
      } else if (!todo.completo) partes.push('<p class="nota">Faltan datos de algunos días.</p>');
      if (todo.lotes.length) partes.push('<p class="nota">Abajo quedaron marcados los cuarteles donde anduvo.</p>');
      caja.innerHTML = partes.join('');
      caja.hidden = false;
    } catch {
      // Es una ayuda: sin ella la carga se anota igual.
    }
  }

  async function mostrarGastos() {
    try {
      const esNafta = g => /gasoil|gas oil|nafta|combustible|diesel|ypf|shell|axion|puma/i.test(g.concepto);
      gastosSueltos = (await AgroAPI.getGastos())
        .filter(g => !g.factura_luz_id && !g.carga_combustible_id && !g.movimiento_stock_id)
        .sort((a, b) => esNafta(b) - esNafta(a));
      $('gastos-sueltos').innerHTML =
        gastosSueltos
          .slice(0, 40)
          .map(
            g =>
              `<label class="tilde"><input type="checkbox" value="${g.id}"><span>${escapeHtml(g.concepto)}<small class="nota" style="display:block">${AT.formatDate(g.fecha || g.creado_en)}, ${escapeHtml(AT.getNombreLote(g.lote_id))}</small></span><b>${pesos(Number(g.monto))}</b></label>`
          )
          .join('') || '<p class="nota">No hay gastos sin unir.</p>';
    } catch (err) {
      avisar(err.message, 'error');
    }
  }

  // Muestra lo que corresponde a lo elegido y cuánto daría el consumo.
  function actualizarCarga() {
    const v = vehiculo(FC.vehiculo.value);
    const estacion = FC.lugar.value === '';
    const unir = !actual && FC.modo.value === 'unir';
    $('caja-estacion').hidden = !estacion;
    $('caja-modo').hidden = !!actual;
    $('gastos-sueltos').hidden = !unir;
    $('caja-pago').hidden = !!actual || unir;
    $('caja-vence').hidden = FC.estadoPago.value !== 'programado';
    FC.importe.disabled = unir || !!(actual && !actual.creo_gastos);
    if (unir) {
      const suma = sumar(
        gastosSueltos.filter(g => marcados('gastos-sueltos').includes(g.id)).map(g => ({ monto: Number(g.monto) })),
        'monto'
      );
      FC.importe.value = suma ? suma.toFixed(2) : '';
    }
    const enKm = v.mide === 'km';
    $('rotulo-lectura').textContent = enKm ? 'Cuentakilómetros' : 'Horómetro (horas)';
    $('rotulo-reinicia').textContent = enKm
      ? 'Se cambió el cuentakilómetros: empieza de nuevo'
      : 'Se cambió el horómetro: empieza de nuevo';
    FC.lectura.placeholder = v.ultima_lectura === null ? '' : `Última: ${num(v.ultima_lectura, 1)}`;
    dibujarCuenta(v, estacion);
  }

  function dibujarCuenta(v, estacion) {
    const litros = Number(FC.litros.value);
    if (!(litros > 0)) {
      $('cuenta').innerHTML = '<p class="nota">Poné los litros para ver el costo.</p>';
      return;
    }
    const tanque = estado.datos.tanques.find(t => t.id === Number(FC.lugar.value));
    const importe = estacion
      ? Number(FC.importe.value)
      : tanque && tanque.ultima_compra && litros * tanque.ultima_compra.precio;
    const partes = [
      `<b>${importe ? plata(importe) : estacion ? 'Falta el total pagado' : `${num(litros, 1)} litros, sin precio cargado`}</b>`
    ];
    // Solo si es la última del vehículo: una anterior la mide la API al guardar.
    const s = v.siguiente;
    const lectura = valor(FC.lectura.value);
    const esUltima = !actual && (!v.ultima_fecha || FC.fecha.value >= v.ultima_fecha);
    if (lectura === null) partes.push('<p class="nota">Con la lectura se calcula el consumo.</p>');
    else if (!FC.lleno.checked) {
      partes.push('<p class="nota">Se suma a la próxima carga con tanque lleno.</p>');
    } else if (esUltima && !FC.reinicia.checked && s.lectura !== null && lectura > s.lectura) {
      const uso = lectura - s.lectura;
      const total = s.litros + litros;
      const x = (total / uso) * (v.mide === 'km' ? 100 : 1);
      const raro = s.habitual && Math.abs(x / s.habitual - 1) > DESVIO + 1e-9;
      partes.push(
        `<p class="nota">${num(total, 1)} litros en ${num(uso, 1)} ${v.mide === 'km' ? 'km' : 'horas'}: ${marcado({ consumo: x, raro }, v.mide)}.${s.habitual ? ` Lo habitual es ${consumo(s.habitual, v.mide)}.` : ''}</p>`
      );
    } else if (esUltima && s.lectura === null) {
      partes.push('<p class="nota">Es el punto de partida: el consumo se calcula desde la próxima carga.</p>');
    }
    if (v.capacidad_tanque && litros > v.capacidad_tanque) {
      partes.push(`<p class="caro-t">Al tanque del vehículo le entran ${num(v.capacidad_tanque, 1)} litros.</p>`);
    }
    if (tanque && !actual && litros > tanque.stock) {
      partes.push(
        `<p class="caro-t">En el tanque quedan ${num(tanque.stock, 1)} litros. Puede faltar anotar una compra.</p>`
      );
    }
    $('cuenta').innerHTML = partes.join('');
  }
  $('form-carga').addEventListener('input', async e => {
    if (e.target === FC.lectura) origenLectura = 'tablero';
    if (e.target.closest('#lotes')) tocoLotes = true;
    if (e.target === FC.vehiculo || e.target === FC.fecha) mostrarGps();
    if (e.target === FC.modo && FC.modo.value === 'unir') await mostrarGastos();
    actualizarCarga();
  });

  alGuardar('carga', async F => {
    const estacion = F.lugar.value === '';
    const unir = estacion && !actual && F.modo.value === 'unir';
    exigir(F.fecha.value, 'Falta la fecha.');
    exigir(Number(F.litros.value) > 0, 'Faltan los litros.');
    const datos = {
      bienId: Number(F.vehiculo.value),
      fecha: F.fecha.value,
      litros: Number(F.litros.value),
      insumoId: valor(F.lugar.value),
      lectura: valor(F.lectura.value),
      origenLectura,
      lleno: F.lleno.checked,
      reinicia: F.reinicia.checked,
      loteIds: marcados('lotes'),
      notas: F.notas.value
    };
    if (unir) {
      datos.gastoIds = marcados('gastos-sueltos');
      exigir(datos.gastoIds.length, 'Marcá qué gasto es el de esta carga.');
    } else if (estacion) {
      datos.importe = Number(F.importe.value);
      exigir(datos.importe > 0, 'Falta el total pagado.');
      if (!actual) {
        datos.estadoPago = F.estadoPago.value;
        if (datos.estadoPago === 'programado') {
          exigir(F.fechaPago.value, 'Falta el vencimiento.');
          datos.fechaPago = F.fechaPago.value;
        }
      }
    }
    if (actual) await AgroAPI.corregirCarga(actual.id, datos);
    else await AgroAPI.crearCarga(datos);
    return 'Carga guardada';
  });

  // Tanque de la finca
  let tanque = null;
  const buscarTanque = b => estado.datos.tanques.find(t => t.id === Number(b.dataset.id)) || null;

  alGuardar('tanque', async F => {
    exigir(F.nombre.value.trim(), 'Falta el nombre.');
    const datos = {
      nombre: F.nombre.value,
      unidad: 'l',
      categoria: 'combustible',
      capacidad: valor(F.capacidad.value),
      stockMinimo: valor(F.minimo.value)
    };
    if (tanque) await AgroAPI.editarInsumo(tanque.id, datos);
    else await AgroAPI.crearInsumo(datos);
    return 'Tanque guardado';
  });

  function dibujarDiferencia() {
    const hay = valor($('form-medir').elements.hay.value);
    const dif = hay === null ? null : hay - tanque.stock;
    const texto =
      dif === null
        ? 'Poné lo que mediste para comparar.'
        : Math.abs(dif) < 0.05
          ? 'Coincide.'
          : `${dif < 0 ? 'Faltan' : 'Sobran'} ${num(Math.abs(dif), 1)} litros.`;
    $('diferencia').innerHTML = `<b>Debería haber ${num(tanque.stock, 1)} litros</b><p class="nota">${texto}</p>`;
  }
  $('form-medir').addEventListener('input', dibujarDiferencia);
  alGuardar('medir', async F => {
    const hay = valor(F.hay.value);
    exigir(hay !== null && hay >= 0, 'Poné los litros que mediste.');
    exigir(!tanque.capacidad || hay <= tanque.capacidad, `En el tanque entran ${num(tanque.capacidad || 0)} litros.`);
    if (Math.abs(hay - tanque.stock) < 0.05) return 'La medición coincide: no hay nada que corregir';
    await AgroAPI.moverStock({ insumoId: tanque.id, tipo: 'ajuste', stockContado: hay, nota: 'Medición del tanque' });
    return 'Medición guardada';
  });

  // Reparto de una compra
  let compra = null;
  function abrirReparto(b) {
    compra = estado.datos.compras.find(c => c.id === Number(b.dataset.id));
    $('nota-reparto').textContent =
      `Compra del ${AT.formatDate(compra.fecha)}: ${num(compra.litros)} litros, ${pesos(compra.total)}. Se usan las cargas hechas desde esa compra.`;
    const partes = new Map();
    for (const [lista, campo] of [
      [compra.actual, 'ahora'],
      [compra.segunUso, 'uso']
    ]) {
      for (const p of lista) {
        partes.set(p.loteId, { nombre: p.nombre, ahora: 0, uso: 0, ...partes.get(p.loteId), [campo]: p.monto });
      }
    }
    const filas = [...partes.values()].map(
      p =>
        `<tr><td>${escapeHtml(p.nombre)}</td><td class="num">${pesos(p.ahora)}</td><td class="num">${pesos(p.uso)}</td></tr>`
    );
    $('tabla-reparto').innerHTML =
      `<table><thead><tr><th>Cuartel</th><th class="num">Ahora</th><th class="num">Según el uso</th></tr></thead><tbody>${filas.join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="num">${pesos(compra.total)}</td><td class="num">${pesos(compra.total)}</td></tr></tfoot></table>`;
    abrir('reparto');
  }
  alGuardar('reparto', async () => {
    await AgroAPI.repartirCompra(compra.id);
    return 'Gastos repartidos según el uso';
  });

  // ---------- Botones ----------
  const acciones = {
    carga: () => abrirCarga(),
    corregir: b => abrirCarga(estado.datos.cargas.find(c => c.id === Number(b.dataset.id))),
    async 'borrar-carga'() {
      const texto = actual.insumo_id
        ? 'Los litros vuelven al tanque.'
        : actual.creo_gastos
          ? 'También se borra el gasto que creó.'
          : 'El gasto queda cargado.';
      if (!(await confirmar('¿Borrar esta carga?', texto, 'Borrar'))) return;
      try {
        await AgroAPI.borrarCarga(actual.id);
        $('dlg-carga').close();
        await cargar();
        avisar('Borrada');
      } catch (err) {
        avisar(err.message, 'error');
      }
    },
    tanque(b) {
      tanque = buscarTanque(b);
      const F = limpiar('tanque');
      $('titulo-tanque').textContent = tanque ? 'Datos del tanque' : 'Agregar tanque';
      F.nombre.value = tanque ? tanque.nombre : 'Gasoil';
      F.capacidad.value = (tanque && tanque.capacidad) || '';
      F.minimo.value = tanque ? (tanque.stock_minimo ?? '') : '';
      abrir('tanque');
    },
    medir(b) {
      tanque = buscarTanque(b);
      limpiar('medir');
      dibujarDiferencia();
      abrir('medir');
    },
    reparto: abrirReparto,
    'usar-gps'(b) {
      FC.lectura.value = b.dataset.lectura;
      origenLectura = 'gps';
      actualizarCarga();
    },
    planilla() {
      const { celda, texto, importe } = Archivos;
      const { cargas, cuarteles, desde, hasta } = estado.datos;
      const opcional = n => (n === null || n === undefined ? celda('') : importe(n));
      const filas = [
        ['Fecha', 'Vehículo', 'De dónde', 'Cuarteles', 'Litros', 'Tablero', 'Consumo', 'Medido en', 'Costo'].map(celda)
      ];
      for (const c of [...cargas].reverse()) {
        filas.push([
          celda(AT.formatDate(c.fecha)),
          texto(c.vehiculo),
          celda(c.insumo_id ? 'Tanque' : 'Estación'),
          texto(enPalabras(c.lotes.map(l => l.nombre))),
          importe(c.litros),
          opcional(c.lectura),
          opcional(c.medicion && c.medicion.consumo),
          celda(unidad(c.mide)),
          opcional(c.costo)
        ]);
      }
      filas.push([], ['Cuartel', 'Hectáreas', 'Litros', 'Costo', 'Por hectárea'].map(celda));
      for (const c of cuarteles) {
        filas.push([
          texto(c.nombre),
          opcional(c.area),
          importe(c.litros),
          importe(c.costo),
          c.area ? importe(c.costo / c.area) : celda('')
        ]);
      }
      Archivos.guardar(Archivos.planilla(filas), `combustible-${desde}-${hasta}.csv`);
    }
  };

  document.addEventListener('click', e => {
    const boton = e.target.closest('button');
    if (!boton) return;
    if (boton.dataset.accion) acciones[boton.dataset.accion](boton);
    else if ('cerrar' in boton.dataset) boton.closest('dialog').close();
  });

  // Este mes, el pasado o una temporada, que va del 1 de julio al 30 de junio.
  const mes = hoy().slice(0, 7);
  const delMes = m => `${m}-01_${new Date(Date.parse(`${correr(m, 1)}-01`) - 86400000).toISOString().slice(0, 10)}`;
  const anio = Number(mes.slice(0, 4)) - (mes.slice(5) < '07' ? 1 : 0);
  $('periodo').replaceChildren(
    new Option('Este mes', delMes(mes)),
    new Option('Mes pasado', delMes(correr(mes, -1))),
    ...[0, 1, 2].map(
      i =>
        new Option(`Temporada ${anio - i}/${String(anio - i + 1).slice(2)}`, `${anio - i}-07-01_${anio - i + 1}-06-30`)
    )
  );
  $('periodo').addEventListener('change', cargar);

  AT.ready.then(cargar);
})();
