document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  const $ = id => document.getElementById(id);
  const valor = id => $(id).value.trim();
  // Con signo (formatMoney muestra siempre el valor absoluto) y con centavos para precios por unidad.
  const pesos = dec =>
    new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
      maximumFractionDigits: dec
    });
  const plata = n => (Number(n) < 0 ? '−' : '') + pesos(0).format(Math.abs(Number(n) || 0));
  const plataU = n => (Number(n) < 0 ? '−' : '') + pesos(2).format(Math.abs(Number(n) || 0));
  const entero = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 });
  const hoy = new Date().toLocaleDateString('sv');
  const plural = (palabra, n) =>
    n === 1 || /s$/.test(palabra) ? palabra : palabra + (/[aeiou]$/.test(palabra) ? 's' : 'es');
  // La preferencia de pestaña y los números del simulador se recuerdan en este navegador (comodidad).
  const recordar = (clave, v) => {
    try {
      localStorage.setItem(clave, JSON.stringify(v));
    } catch {
      /* sin almacenamiento */
    }
  };
  const recuperar = clave => {
    try {
      return JSON.parse(localStorage.getItem(clave));
    } catch {
      return null;
    }
  };

  // WhatsApp argentino: wa.me necesita 54 + 9 + característica + número, sin 0 ni 15.
  function linkWhatsapp(telefono, texto) {
    let n = String(telefono || '').replace(/\D/g, '');
    if (!n) return null;
    // Igual que el workflow de N8N: 54 + 9 + número (sin el 0 de la característica).
    n = n.startsWith('54') ? (n[2] === '9' ? n : '549' + n.slice(2)) : '549' + n.replace(/^0/, '');
    return `https://wa.me/${n}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
  }

  // ---------- Pestañas ----------
  function abrirTab(tab) {
    document.querySelectorAll('.tab-pill').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tab));
    recordar('agrotech_ventas_tab', tab);
  }
  document.querySelectorAll('.tab-pill').forEach(b => b.addEventListener('click', () => abrirTab(b.dataset.tab)));
  document.querySelectorAll('[data-ir]').forEach(b =>
    b.addEventListener('click', () => {
      abrirTab(b.dataset.ir);
      window.scrollTo(0, 0);
    })
  );
  abrirTab(new URLSearchParams(location.search).get('tab') || recuperar('agrotech_ventas_tab') || 'simulador');

  await AT.ready;

  // ================= SIMULADOR =================
  let sim = null; // { plantilla, servicios, insumos } editables

  function cargarPlantilla(clave, guardado) {
    const p = AgroSimulador.plantilla(clave);
    const g = guardado && guardado.clave === clave ? guardado : null;
    sim = { clave, servicios: g ? g.servicios : p.servicios, insumos: g ? g.insumos : p.insumos };
    $('sim-plantilla').value = clave;
    $('sim-producto').value = g ? g.producto : p.unidad;
    $('sim-kg-unidad').value = g ? g.kgPorUnidad : p.kgPorUnidad;
    $('sim-por-caja').value = g ? g.unidadesPorCaja : p.unidadesPorCaja;
    if (g) {
      ['kg', 'precio-kg', 'apta', 'descarte', 'precio-venta', 'comision', 'flete'].forEach(k => {
        if (g.campos[k] !== undefined) $('sim-' + k).value = g.campos[k];
      });
      $('sim-insumos-propios').checked = g.insumosPropios !== false;
    }
    dibujarTablas();
    recalcular();
  }

  function filaInput(lista, i, campo, tipo, extra = '') {
    return `<input ${tipo === 'number' ? 'type="number" step="any" min="0" class="num"' : ''} data-lista="${lista}" data-i="${i}" data-campo="${campo}" value="${escapeHtml(sim[lista][i][campo])}" ${extra}>`;
  }
  function dibujarTablas() {
    $('tabla-servicios').querySelector('tbody').innerHTML = sim.servicios
      .map(
        (s, i) => `
      <tr><td>${filaInput('servicios', i, 'concepto', 'text', 'aria-label="Concepto"')}</td>
      <td>${filaInput('servicios', i, 'precioUnidad', 'number', 'aria-label="Precio por unidad"')}</td>
      <td><button type="button" class="btn-icono" data-quitar="servicios" data-i="${i}" aria-label="Quitar">${AgroIcons.svg('x')}</button></td></tr>`
      )
      .join('');
    $('tabla-insumos').querySelector('tbody').innerHTML = sim.insumos
      .map(
        (s, i) => `
      <tr><td>${filaInput('insumos', i, 'nombre', 'text', 'aria-label="Insumo"')}</td>
      <td style="width:56px;">${filaInput('insumos', i, 'unidad', 'text', 'aria-label="Unidad"')}</td>
      <td style="width:90px;">${filaInput('insumos', i, 'consumo', 'number', 'aria-label="Consumo por unidad"')}</td>
      <td style="width:110px;">${filaInput('insumos', i, 'precio', 'number', 'aria-label="Precio"')}</td>
      <td><button type="button" class="btn-icono" data-quitar="insumos" data-i="${i}" aria-label="Quitar">${AgroIcons.svg('x')}</button></td></tr>`
      )
      .join('');
    $('bloque-insumos').style.opacity = $('sim-insumos-propios').checked ? '1' : '0.45';
    if (typeof marcarPreciosViejos === 'function') marcarPreciosViejos();
  }

  function datosSimulador() {
    return {
      kgFruta: valor('sim-kg'),
      precioKgFruta: valor('sim-precio-kg'),
      pctApta: valor('sim-apta'),
      precioKgDescarte: valor('sim-descarte'),
      kgPorUnidad: valor('sim-kg-unidad'),
      unidadesPorCaja: valor('sim-por-caja'),
      servicios: sim.servicios,
      insumosPorProductor: $('sim-insumos-propios').checked,
      insumos: sim.insumos,
      precioVentaUnidad: valor('sim-precio-venta'),
      comisionPct: valor('sim-comision'),
      fleteTotal: valor('sim-flete')
    };
  }

  let ultimoResultado = null;
  function recalcular() {
    const d = datosSimulador();
    const r = AgroSimulador.calcular(d);
    ultimoResultado = { d, r };
    const unidad = valor('sim-producto') || 'unidad';
    const caja = Number(valor('sim-por-caja')) > 1;
    const faltan = !Number(d.kgFruta) || !Number(d.precioKgFruta) || !Number(d.precioVentaUnidad);
    const veredicto = faltan
      ? '<p style="font-size:0.9375rem;font-weight:600;">Completá los kg, el precio por kg y el precio de venta para comparar.</p>'
      : r.conviene === 'elaborar'
        ? `<p style="font-size:0.9375rem;font-weight:600;color:var(--success-600);">Te conviene elaborar: ganás ${plata(r.diferencia)} más</p>`
        : r.conviene === 'vender'
          ? `<p style="font-size:0.9375rem;font-weight:600;color:var(--danger-500);">Te conviene vender la fruta: elaborar deja ${plata(-r.diferencia)} menos</p>`
          : '<p style="font-size:0.9375rem;font-weight:600;">Da lo mismo vender que elaborar</p>';
    $('resultado-sim').innerHTML = `
      ${veredicto}
      ${r.precioMinimoUnidad ? `<p class="form-hint" style="font-size:0.875rem;">Elaborar conviene si vendés cada ${escapeHtml(unidad)} a más de <b>${plataU(r.precioMinimoUnidad)}</b>.</p>` : ''}
      <div class="comparacion" style="margin-top:12px;">
        <div class="${r.conviene === 'vender' && !faltan ? 'gana' : ''}">
          <p class="card-label">Vender la fruta</p>
          <p class="cifra">${plata(r.vender.ingreso)}</p>
          <div class="linea"><span>${entero(d.kgFruta || 0)} kg × ${plataU(d.precioKgFruta || 0)}</span></div>
        </div>
        <div class="${r.conviene === 'elaborar' && !faltan ? 'gana' : ''}">
          <p class="card-label">Elaborar y vender</p>
          <p class="cifra">${plata(r.elaborar.resultado)}</p>
          <div class="linea"><span>${entero(r.elaborar.unidades)} ${escapeHtml(plural(unidad, r.elaborar.unidades))}${caja ? ` · ${entero(r.elaborar.cajas)} cajas` : ''}</span></div>
          <div class="linea"><span>Venta</span><span>${plata(r.elaborar.ingresoVenta)}</span></div>
          <div class="linea"><span>Servicio de la fábrica</span><span>−${plata(r.elaborar.costoServicio)}</span></div>
          <div class="linea"><span>Insumos</span><span>−${plata(r.elaborar.costoInsumos)}</span></div>
          ${r.elaborar.flete ? `<div class="linea"><span>Flete</span><span>−${plata(r.elaborar.flete)}</span></div>` : ''}
          ${r.elaborar.costoComision ? `<div class="linea"><span>Comisión</span><span>−${plata(r.elaborar.costoComision)}</span></div>` : ''}
          ${r.elaborar.ingresoDescarte ? `<div class="linea"><span>Fruta de descarte</span><span>+${plata(r.elaborar.ingresoDescarte)}</span></div>` : ''}
          <div class="linea"><span>Costo por ${escapeHtml(unidad)} (sin la fruta)</span><span>${plataU(r.elaborar.costoPorUnidad)}</span></div>
        </div>
      </div>
      ${r.insumosSinPrecio.length ? `<p class="form-hint" style="color:var(--warning-600);margin-top:10px;">Faltan los precios de ${r.insumosSinPrecio.length} insumo(s): hasta cargarlos, elaborar parece más barato de lo que es.</p>` : ''}
      <p class="form-hint" style="margin-top:8px;">No tiene en cuenta cuánto tardás en vender ni en cobrar: la fruta se cobra en la temporada; las latas, a medida que se venden.</p>`;
    recordar('agrotech_simulador', {
      clave: sim.clave,
      producto: valor('sim-producto'),
      kgPorUnidad: valor('sim-kg-unidad'),
      unidadesPorCaja: valor('sim-por-caja'),
      servicios: sim.servicios,
      insumos: sim.insumos,
      insumosPropios: $('sim-insumos-propios').checked,
      campos: Object.fromEntries(
        ['kg', 'precio-kg', 'apta', 'descarte', 'precio-venta', 'comision', 'flete'].map(k => [k, valor('sim-' + k)])
      )
    });
  }

  $('panel-simulador').addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.lista) sim[t.dataset.lista][Number(t.dataset.i)][t.dataset.campo] = t.value;
    if (t.id === 'sim-insumos-propios') dibujarTablas();
    recalcular();
  });
  $('panel-simulador').addEventListener('click', e => {
    const quitar = e.target.closest('[data-quitar]');
    const agregar = e.target.closest('[data-agregar]');
    if (quitar) sim[quitar.dataset.quitar].splice(Number(quitar.dataset.i), 1);
    else if (agregar)
      sim[agregar.dataset.agregar].push(
        agregar.dataset.agregar === 'servicios'
          ? { concepto: '', precioUnidad: 0 }
          : { nombre: '', unidad: 'un', consumo: 0, precio: 0 }
      );
    else return;
    dibujarTablas();
    recalcular();
  });
  $('sim-insumos-propios').addEventListener('change', () => {
    dibujarTablas();
    recalcular();
  });
  $('sim-plantilla').addEventListener('change', () => cargarPlantilla($('sim-plantilla').value));
  $('btn-restablecer').addEventListener('click', () => cargarPlantilla($('sim-plantilla').value));

  $('btn-pdf-sim').addEventListener('click', () => {
    const { d, r } = ultimoResultado;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const unidad = valor('sim-producto') || 'unidad';
    // La fuente del PDF no tiene el signo menos tipográfico (−): se usa el guion común.
    const pdf = t => String(t).replace(/−/g, '-');
    doc.setFontSize(14).text('AgroTech — ¿Vendo la fruta o la elaboro?', 14, 16);
    doc.setFontSize(9).text(`${$('sim-plantilla').selectedOptions[0].text} · ${AT.formatDate(hoy)}`, 14, 22);
    doc.autoTable({
      startY: 28,
      head: [['', 'Vender la fruta', 'Elaborar y vender']],
      body: [
        ['Kg de fruta', entero(d.kgFruta || 0), `${entero(r.elaborar.kgAptos)} aptos`],
        ['Unidades', '-', `${entero(r.elaborar.unidades)} ${plural(unidad, r.elaborar.unidades)}`],
        ['Ingreso por venta', plata(r.vender.ingreso), plata(r.elaborar.ingresoVenta)],
        ['Servicio de la fábrica', '-', '−' + plata(r.elaborar.costoServicio)],
        ['Insumos', '-', '−' + plata(r.elaborar.costoInsumos)],
        ['Flete y comisión', '-', '−' + plata(r.elaborar.flete + r.elaborar.costoComision)],
        ['Fruta de descarte', '-', '+' + plata(r.elaborar.ingresoDescarte)],
        ['Resultado', plata(r.vender.ingreso), plata(r.elaborar.resultado)]
      ].map(fila => fila.map(pdf)),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [157, 23, 77] }
    });
    let y = doc.lastAutoTable.finalY + 8;
    doc
      .setFontSize(10)
      .text(
        pdf(
          r.conviene === 'elaborar'
            ? `Conviene elaborar: ${plata(r.diferencia)} más.`
            : r.conviene === 'vender'
              ? `Conviene vender la fruta: elaborar deja ${plata(-r.diferencia)} menos.`
              : 'Da lo mismo.'
        ),
        14,
        y
      );
    if (r.precioMinimoUnidad)
      doc.text(`Precio mínimo por ${unidad} para que convenga elaborar: ${plataU(r.precioMinimoUnidad)}`, 14, y + 6);
    if (d.insumosPorProductor) {
      doc.autoTable({
        startY: y + 12,
        head: [['Insumo', 'Cantidad', 'Costo']],
        body: r.elaborar.insumos.map(i => [
          i.nombre,
          `${i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 1 })} ${i.unidad || ''}`,
          plata(i.costo)
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [157, 23, 77] }
      });
    }
    doc.save(`simulacion-elaboracion-${hoy}.pdf`);
  });

  // ---------- Precios de insumos ----------
  const normal = t =>
    String(t || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const diasDesde = f => Math.floor((Date.parse(hoy) - Date.parse(String(f).slice(0, 10))) / 86400000);
  let ultimoPrecio = {}; // nombre normalizado → precio más reciente guardado

  async function cargarPrecios() {
    try {
      const precios = await AgroAPI.getPreciosInsumos();
      ultimoPrecio = {};
      precios.forEach(p => {
        if (!ultimoPrecio[normal(p.nombre)]) ultimoPrecio[normal(p.nombre)] = p;
      }); // vienen del más nuevo
      renderListaPrecios();
    } catch (err) {
      AT.toast('No se pudieron cargar tus precios: ' + err.message, 'error');
    }
  }
  // Pone en la tabla el último precio guardado de cada insumo. `todos`: también pisa los ya cargados.
  function aplicarPrecios(todos) {
    let n = 0;
    sim.insumos.forEach(i => {
      const g = ultimoPrecio[normal(i.nombre)];
      if (g && (todos || !Number(i.precio))) {
        i.precio = Number(g.precio);
        n++;
      }
    });
    if (n) {
      dibujarTablas();
      recalcular();
    }
    return n;
  }
  function renderListaPrecios() {
    const cont = $('lista-precios');
    const lista = Object.values(ultimoPrecio);
    cont.innerHTML = lista.length
      ? `
      <div class="rueda"><table class="tabla-editable"><thead><tr><th>Insumo</th><th class="num">Precio</th><th>Proveedor</th><th>Fecha</th><th></th></tr></thead><tbody>
        ${lista
          .map(
            p => `<tr>
          <td>${escapeHtml(p.nombre)}${p.presentacion ? `<br><span class="form-hint">${escapeHtml(p.presentacion)}</span>` : ''}</td>
          <td class="num">${plataU(p.precio)}/${escapeHtml(p.unidad)}${p.iva_incluido === true ? '<br><span class="form-hint">con IVA</span>' : p.iva_incluido === false ? '<br><span class="form-hint">sin IVA</span>' : ''}</td>
          <td>${escapeHtml(p.proveedor || '-')}${p.origen === 'ia' ? ' <span class="form-hint">(IA)</span>' : ''}</td>
          <td>${AT.formatDate(p.fecha)}${diasDesde(p.fecha) > 30 ? `<br><span class="aviso">hace ${diasDesde(p.fecha)} días</span>` : ''}</td>
          <td><button type="button" class="btn-icono" data-borrar-precio="${p.id}" aria-label="Borrar">${AgroIcons.svg('trash')}</button></td></tr>`
          )
          .join('')}
      </tbody></table></div>
      <button type="button" class="btn btn-sm btn-ghost" id="btn-aplicar-precios" style="margin-top:6px;"><span class="ico" data-icon="refresh"></span> Usar estos precios en la tabla</button>`
      : '<p class="form-hint">Todavía no guardaste precios.</p>';
    cont.querySelectorAll('[data-borrar-precio]').forEach(b =>
      b.addEventListener('click', async () => {
        try {
          await AgroAPI.borrarPrecioInsumo(b.dataset.borrarPrecio);
          await cargarPrecios();
        } catch (err) {
          AT.toast(err.message, 'error');
        }
      })
    );
    const aplicar = $('btn-aplicar-precios');
    if (aplicar) aplicar.addEventListener('click', () => AT.toast(`${aplicarPrecios(true)} precio(s) aplicados`));
    marcarPreciosViejos();
  }
  // En la tabla del simulador, el borde se pone ámbar si el precio guardado tiene más de 30 días.
  function marcarPreciosViejos() {
    document.querySelectorAll('#tabla-insumos input[data-campo="precio"]').forEach(inp => {
      const g = ultimoPrecio[normal(sim.insumos[Number(inp.dataset.i)]?.nombre)];
      const viejo = g && Number(g.precio) === Number(inp.value) && diasDesde(g.fecha) > 30;
      inp.classList.toggle('precio-viejo', !!viejo);
      inp.title = g
        ? `Último precio: ${plataU(g.precio)} (${g.proveedor || 'sin proveedor'}, ${AT.formatDate(g.fecha)})`
        : '';
    });
  }
  $('btn-ver-precios').addEventListener('click', () => {
    const c = $('lista-precios');
    c.style.display = c.style.display === 'none' ? 'block' : 'none';
  });

  $('btn-guardar-tabla').addEventListener('click', () => {
    const f = $('guardar-tabla');
    f.style.display = f.style.display === 'none' ? 'flex' : 'none';
    if (!valor('tabla-fecha')) $('tabla-fecha').value = hoy;
  });
  $('btn-confirmar-tabla').addEventListener('click', async () => {
    const precios = sim.insumos
      .filter(i => String(i.nombre).trim() && Number(i.precio) > 0)
      .map(i => ({
        nombre: i.nombre,
        unidad: ['kg', 'un', 'l'].includes(i.unidad) ? i.unidad : 'un',
        precio: Number(i.precio),
        proveedor: valor('tabla-proveedor'),
        fecha: valor('tabla-fecha') || undefined,
        origen: 'manual'
      }));
    if (!precios.length) return AT.toast('Cargá al menos un precio en la tabla', 'error');
    try {
      await AgroAPI.guardarPreciosInsumos(precios);
      $('guardar-tabla').style.display = 'none';
      AT.toast(`${precios.length} precio(s) guardados`);
      await cargarPrecios();
    } catch (err) {
      AT.toast(err.message, 'error');
    }
  });

  // Leer una cotización con IA y revisar antes de guardar
  const CLAVES = [
    ['azucar'],
    ['jarabe', 'glucosa', 'fructosa', 'maiz'],
    ['citrico'],
    ['soda', 'caustica', 'hidroxido'],
    ['lata', 'envase', 'tarro'],
    ['tapa'],
    ['etiqueta'],
    ['caja', 'carton'],
    ['film', 'stretch', 'strech'],
    ['hot melt', 'hotmelt'],
    ['adhesivo', 'vinilico'],
    ['cola de pique', 'pique']
  ];
  function sugerirInsumo(descripcion) {
    const d = normal(descripcion);
    const exacto = sim.insumos.findIndex(
      i => normal(i.nombre) && (d.includes(normal(i.nombre)) || normal(i.nombre).includes(d))
    );
    if (exacto >= 0) return exacto;
    for (const grupo of CLAVES) {
      if (!grupo.some(k => d.includes(k))) continue;
      const i = sim.insumos.findIndex(x => grupo.some(k => normal(x.nombre).includes(k)));
      if (i >= 0) return i;
    }
    return -1;
  }
  $('btn-leer-cotizacion').addEventListener('click', () => $('archivo-cotizacion').click());
  $('archivo-cotizacion').addEventListener('change', async e => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    if (archivo.size > 10 * 1024 * 1024)
      return AT.toast('El archivo pesa más de 10 MB: sacá una foto más liviana', 'error');
    const cont = $('revision-cotizacion');
    cont.innerHTML = '<p class="form-hint" style="margin-top:10px;">Leyendo la cotización con IA…</p>';
    try {
      const base64 = await new Promise((ok, mal) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1]);
        r.onerror = () => mal(new Error('No se pudo leer el archivo'));
        r.readAsDataURL(archivo);
      });
      mostrarRevision(await AgroAPI.leerCotizacion({ archivoBase64: base64, mediaType: archivo.type }));
    } catch (err) {
      cont.innerHTML = '';
      AT.toast(err.message, 'error');
    }
  });
  function mostrarRevision(r) {
    const cont = $('revision-cotizacion');
    // Lo que no coincide con ningún insumo queda en "No usar": se puede pasar a "Insumo nuevo" a mano.
    const opciones = sel =>
      `<option value="no">No usar</option>${sim.insumos.map((x, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${escapeHtml(x.nombre)}</option>`).join('')}<option value="nuevo">Insumo nuevo</option>`;
    cont.innerHTML = `
      <div class="ficha" style="margin-top:10px;">
        <p style="font-size:0.9375rem;font-weight:600;">Revisá lo que leyó la IA</p>
        <p class="form-hint">Corregí lo que haga falta. El precio por unidad sale de dividir el precio de la presentación.</p>
        <div class="acciones">
          <input class="form-input" id="rev-proveedor" maxlength="120" placeholder="Proveedor" value="${escapeHtml(r.proveedor || '')}" style="flex:2 1 160px;">
          <input type="date" class="form-input" id="rev-fecha" aria-label="Fecha de la cotización" value="${r.fecha && r.fecha <= hoy ? r.fecha : hoy}" style="flex:1 1 130px;">
        </div>
        <div style="overflow-x:auto;margin-top:8px;">
        <div class="rueda"><table class="tabla-editable revision"><thead><tr><th>Producto en la cotización</th><th class="num">$ por unidad</th><th>Usar para</th></tr></thead><tbody>
          ${r.items
            .map((it, n) => {
              const sel = sugerirInsumo(it.descripcion);
              const otraUnidad = sel >= 0 && sim.insumos[sel].unidad && sim.insumos[sel].unidad !== it.unidad;
              return `<tr data-n="${n}">
              <td>${escapeHtml(it.descripcion)}<br><span class="form-hint">${escapeHtml(it.presentacion || '')} · ${plataU(it.precioPresentacion)}${it.ivaIncluido === true ? ' · con IVA' : it.ivaIncluido === false ? ' · sin IVA' : ''}</span></td>
              <td style="width:120px;"><input type="number" step="any" min="0" class="num" data-rev="precio" value="${it.precio}" aria-label="Precio por unidad"><span class="form-hint">por ${escapeHtml(it.unidad)}</span></td>
              <td style="width:170px;"><select data-rev="destino" aria-label="Insumo del simulador">${opciones(sel)}</select>
                <span class="aviso" data-rev="aviso">${otraUnidad ? `Ojo: en el simulador se mide en ${escapeHtml(sim.insumos[sel].unidad)}` : ''}</span></td></tr>`;
            })
            .join('')}
        </tbody></table></div></div>
        <div class="acciones">
          <button type="button" class="btn btn-sm btn-primary" id="btn-guardar-revision"><span class="ico" data-icon="save"></span> Guardar y usar en el simulador</button>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-descartar-revision">Descartar</button>
        </div>
      </div>`;
    cont.querySelectorAll('[data-rev="destino"]').forEach(s =>
      s.addEventListener('change', () => {
        const fila = s.closest('tr');
        const it = r.items[Number(fila.dataset.n)];
        const ins = sim.insumos[Number(s.value)];
        fila.querySelector('[data-rev="aviso"]').textContent =
          ins && ins.unidad && ins.unidad !== it.unidad ? `Ojo: en el simulador se mide en ${ins.unidad}` : '';
      })
    );
    $('btn-descartar-revision').addEventListener('click', () => (cont.innerHTML = ''));
    $('btn-guardar-revision').addEventListener('click', async () => {
      const elegidos = [...cont.querySelectorAll('tbody tr')]
        .map(fila => {
          const it = r.items[Number(fila.dataset.n)];
          const destino = fila.querySelector('[data-rev="destino"]').value;
          const precio = Number(fila.querySelector('[data-rev="precio"]').value);
          return { it, destino, precio };
        })
        .filter(x => x.destino !== 'no' && x.precio > 0);
      if (!elegidos.length) return AT.toast('Elegí al menos un producto para usar', 'error');
      const precios = elegidos.map(({ it, destino, precio }) => ({
        nombre: destino === 'nuevo' ? it.descripcion : sim.insumos[Number(destino)].nombre,
        unidad: it.unidad,
        precio,
        presentacion: it.presentacion,
        precioPresentacion: it.precioPresentacion,
        proveedor: valor('rev-proveedor'),
        fecha: valor('rev-fecha') || undefined,
        ivaIncluido: it.ivaIncluido ?? undefined,
        origen: 'ia'
      }));
      try {
        await AgroAPI.guardarPreciosInsumos(precios);
        elegidos.forEach(({ it, destino, precio }) => {
          if (destino === 'nuevo') sim.insumos.push({ nombre: it.descripcion, unidad: it.unidad, consumo: 0, precio });
          else sim.insumos[Number(destino)].precio = precio;
        });
        cont.innerHTML = '';
        dibujarTablas();
        recalcular();
        await cargarPrecios();
        AT.toast(
          `${precios.length} precio(s) guardados y aplicados${elegidos.some(x => x.destino === 'nuevo') ? '. Completá el consumo por unidad de los insumos nuevos' : ''}`
        );
      } catch (err) {
        AT.toast(err.message, 'error');
      }
    });
  }

  cargarPlantilla((recuperar('agrotech_simulador') || {}).clave || 'durazno_820', recuperar('agrotech_simulador'));
  cargarPrecios().then(() => {
    const n = aplicarPrecios(false);
    if (n) AT.toast(`Se cargaron ${n} precio(s) de tu lista en el simulador`);
  });

  // ================= COMPRADORES =================
  const ESTADOS = {
    a_contactar: 'A contactar',
    contactado: 'Contactado',
    cotizado: 'Cotizado',
    cerrado: 'Venta cerrada',
    descartado: 'Descartado'
  };
  const CLASE_ESTADO = {
    a_contactar: 'status-warn',
    contactado: 'status-ok',
    cotizado: 'status-ok',
    cerrado: 'status-ok',
    descartado: 'status-danger'
  };
  let compradores = [];
  let productos = [];
  let vitrina = null;

  $('btn-nuevo-comprador').addEventListener('click', () => {
    const f = $('form-comprador');
    f.style.display = f.style.display === 'none' ? 'block' : 'none';
  });
  $('form-comprador').addEventListener('submit', async e => {
    e.preventDefault();
    if (!valor('c-nombre')) return AT.toast('Poné al menos el nombre', 'error');
    try {
      await AgroAPI.crearComprador({
        nombre: valor('c-nombre'),
        empresa: valor('c-empresa'),
        telefono: valor('c-telefono'),
        email: valor('c-email'),
        ciudad: valor('c-ciudad'),
        interes: valor('c-interes'),
        notas: valor('c-notas')
      });
      $('form-comprador').reset();
      $('form-comprador').style.display = 'none';
      AT.toast('Comprador agregado');
      await cargarCompradores();
    } catch (err) {
      AT.toast(err.message, 'error');
    }
  });

  function mensajeOferta(c) {
    const quien = vitrina ? vitrina.nombre_publico : (AgroAPI.getProductor() || {}).nombre || '';
    const que = c.interes || (productos[0] && productos[0].nombre) || 'nuestros productos';
    const enlace = vitrina && vitrina.publicada ? `\nPodés ver los productos acá: ${urlVitrina()}` : '';
    return `Hola ${c.nombre}, te escribe ${quien}. Te contacto por ${que}.${enlace}`;
  }

  function tarjetaComprador(c) {
    const div = document.createElement('div');
    div.className = 'ficha';
    const wa = linkWhatsapp(c.telefono, mensajeOferta(c));
    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
        <div>
          <p style="font-size:0.9375rem;font-weight:600;">${escapeHtml(c.nombre)}${c.empresa ? ' · ' + escapeHtml(c.empresa) : ''}</p>
          <p class="form-hint">${[c.ciudad, c.interes].filter(Boolean).map(escapeHtml).join(' · ') || 'Sin datos de interés'}${c.origen === 'vitrina' ? ' · <b>llegó por la vitrina</b>' : ''}</p>
        </div>
        <span class="status-badge ${CLASE_ESTADO[c.estado]}">${ESTADOS[c.estado]}</span>
      </div>
      ${c.notas ? `<p style="font-size:0.875rem;margin-top:8px;white-space:pre-wrap;">${escapeHtml(c.notas)}</p>` : ''}
      <p class="form-hint">${c.precio_cotizado ? `Cotizado: ${plataU(c.precio_cotizado)} · ` : ''}${c.ultimo_contacto ? `Último contacto: ${AT.formatDate(c.ultimo_contacto)}` : 'Sin contacto todavía'}</p>
      <div class="acciones">
        ${wa ? `<a class="btn btn-sm btn-primary" href="${wa}" target="_blank" rel="noopener" data-contacto><span class="ico" data-icon="message-circle"></span> WhatsApp</a>` : ''}
        ${c.email ? `<a class="btn btn-sm btn-ghost" href="mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent('Consulta por ' + (c.interes || 'productos'))}&body=${encodeURIComponent(mensajeOferta(c))}" data-contacto><span class="ico" data-icon="mail"></span> Email</a>` : ''}
        <select class="form-select" data-accion="estado" aria-label="Estado" style="flex:1 1 140px;padding:6px 10px;font-size:0.875rem;">
          ${Object.entries(ESTADOS)
            .map(([k, t]) => `<option value="${k}" ${k === c.estado ? 'selected' : ''}>${t}</option>`)
            .join('')}
        </select>
        <button type="button" class="btn btn-sm btn-ghost" data-accion="editar"><span class="ico" data-icon="pencil"></span> Notas y cotización</button>
        <button type="button" class="btn btn-sm btn-ghost" data-accion="borrar" aria-label="Borrar"><span class="ico" data-icon="trash"></span></button>
      </div>
      <div class="acciones" data-form="editar" style="display:none;">
        <input type="number" class="form-input" data-campo="precio" min="0" step="0.01" placeholder="Precio cotizado" value="${c.precio_cotizado || ''}" style="flex:1 1 120px;">
        <textarea class="form-input" data-campo="notas" rows="2" maxlength="1000" style="flex:1 1 100%;">${escapeHtml(c.notas || '')}</textarea>
        <button type="button" class="btn btn-sm btn-primary" data-accion="guardar">Guardar</button>
      </div>`;
    const actualizar = async (datos, aviso) => {
      try {
        await AgroAPI.editarComprador(c.id, datos);
        if (aviso) AT.toast(aviso);
        await cargarCompradores();
      } catch (err) {
        AT.toast(err.message, 'error');
      }
    };
    // Escribirle cuenta como contacto: se anota la fecha y, si estaba "a contactar", pasa a "contactado".
    div
      .querySelectorAll('[data-contacto]')
      .forEach(a =>
        a.addEventListener('click', () =>
          setTimeout(
            () => actualizar({ ultimoContacto: hoy, ...(c.estado === 'a_contactar' && { estado: 'contactado' }) }),
            300
          )
        )
      );
    div
      .querySelector('[data-accion="estado"]')
      .addEventListener('change', e =>
        actualizar({ estado: e.target.value, ultimoContacto: hoy }, 'Estado actualizado')
      );
    div.querySelector('[data-accion="editar"]').addEventListener('click', () => {
      const f = div.querySelector('[data-form="editar"]');
      f.style.display = f.style.display === 'none' ? 'flex' : 'none';
    });
    div.querySelector('[data-accion="guardar"]').addEventListener('click', () => {
      const precio = div.querySelector('[data-campo="precio"]').value;
      actualizar(
        {
          precioCotizado: precio || null,
          notas: div.querySelector('[data-campo="notas"]').value,
          ...(precio && c.estado !== 'cerrado' && { estado: 'cotizado' })
        },
        'Guardado'
      );
    });
    div.querySelector('[data-accion="borrar"]').addEventListener('click', () =>
      AT.confirmDialog(`¿Borrar a ${escapeHtml(c.nombre)} de la agenda?`, async () => {
        try {
          await AgroAPI.borrarComprador(c.id);
          await cargarCompradores();
        } catch (err) {
          AT.toast(err.message, 'error');
        }
      })
    );
    return div;
  }

  function renderCompradores() {
    const cuenta = k => compradores.filter(c => c.estado === k).length;
    const nuevos = compradores.filter(c => c.origen === 'vitrina' && c.estado === 'a_contactar').length;
    $('resumen-compradores').innerHTML = `
      <div class="grid-3" style="text-align:center;">
        <div><p class="card-label">A contactar</p><p class="cifra">${cuenta('a_contactar')}</p></div>
        <div><p class="card-label">Cotizados</p><p class="cifra">${cuenta('cotizado')}</p></div>
        <div><p class="card-label">Ventas cerradas</p><p class="cifra">${cuenta('cerrado')}</p></div>
      </div>
      ${nuevos ? `<p class="form-hint" style="text-align:center;margin-top:8px;"><b>${nuevos}</b> consulta(s) nueva(s) desde tu vitrina</p>` : ''}`;
    const lista = $('lista-compradores');
    lista.innerHTML = '';
    if (!compradores.length) {
      lista.innerHTML = `<div class="empty-state"><div class="empty-state-icon"><span class="ico" data-icon="users"></span></div>
        <p class="empty-state-title">Sin compradores todavía</p>
        <p class="empty-state-desc">Agregá los que ya conocés, o publicá tu vitrina para que te escriban.</p></div>`;
      return;
    }
    // Primero lo pendiente: a contactar, después cotizados y contactados; cerrados y descartados al final.
    const orden = ['a_contactar', 'cotizado', 'contactado', 'cerrado', 'descartado'];
    [...compradores]
      .sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado))
      .forEach(c => lista.appendChild(tarjetaComprador(c)));
  }
  async function cargarCompradores() {
    try {
      compradores = await AgroAPI.getCompradores();
      renderCompradores();
    } catch (err) {
      $('lista-compradores').innerHTML =
        `<div class="empty-state">No se pudo cargar la agenda: ${escapeHtml(err.message)}</div>`;
    }
  }

  // ================= VITRINA =================
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  const urlVitrina = () => `${base}vitrina.html?v=${encodeURIComponent(vitrina.slug)}`;
  const urlProducto = p => `${urlVitrina()}&p=${p.codigo}`;

  function renderVitrina() {
    if (vitrina) {
      $('v-nombre').value = vitrina.nombre_publico;
      $('v-slug').value = vitrina.slug;
      $('v-descripcion').value = vitrina.descripcion || '';
      $('v-zona').value = vitrina.zona || '';
      $('v-whatsapp').value = vitrina.whatsapp || '';
      $('v-email').value = vitrina.email || '';
      $('v-publicada').checked = vitrina.publicada;
      $('enlace-vitrina').innerHTML = `
        <a class="btn btn-sm btn-ghost" href="${urlVitrina()}" target="_blank" rel="noopener"><span class="ico" data-icon="external-link"></span> ${vitrina.publicada ? 'Ver mi vitrina' : 'Vista previa (no publicada)'}</a>
        <button type="button" class="btn btn-sm btn-ghost" id="btn-copiar-vitrina"><span class="ico" data-icon="clipboard"></span> Copiar enlace</button>`;
      $('btn-copiar-vitrina').addEventListener('click', async () => {
        await navigator.clipboard.writeText(urlVitrina());
        AT.toast('Enlace copiado');
      });
    } else {
      const productor = AgroAPI.getProductor() || {};
      $('v-nombre').value = productor.nombre || '';
      $('v-zona').value = productor.zona || '';
      $('v-whatsapp').value = productor.telefono || '';
    }
  }
  $('form-vitrina').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      vitrina = await AgroAPI.guardarVitrina({
        nombrePublico: valor('v-nombre'),
        slug: valor('v-slug'),
        descripcion: valor('v-descripcion'),
        zona: valor('v-zona'),
        whatsapp: valor('v-whatsapp'),
        email: valor('v-email'),
        publicada: $('v-publicada').checked
      });
      AT.toast(vitrina.publicada ? 'Vitrina publicada' : 'Vitrina guardada (todavía no publicada)');
      renderVitrina();
      renderProductos();
    } catch (err) {
      AT.toast(err.message, 'error');
    }
  });

  $('p-cuartel').innerHTML =
    '<option value="">Sin indicar</option>' +
    AT.getLotes()
      .map(l => `<option value="${l.id}">${escapeHtml(l.nombre)}</option>`)
      .join('');
  $('btn-nuevo-producto').addEventListener('click', () => {
    if (!vitrina) return AT.toast('Primero guardá tu vitrina (arriba)', 'error');
    const f = $('form-producto');
    f.style.display = f.style.display === 'none' ? 'block' : 'none';
  });
  $('form-producto').addEventListener('submit', async e => {
    e.preventDefault();
    if (!valor('p-nombre')) return AT.toast('Poné el nombre del producto', 'error');
    try {
      await AgroAPI.crearProductoVitrina({
        nombre: valor('p-nombre'),
        presentacion: valor('p-presentacion'),
        cantidadDisponible: valor('p-cantidad'),
        unidadVenta: valor('p-unidad'),
        precio: valor('p-precio'),
        lote: valor('p-lote'),
        fechaElaboracion: valor('p-elaboracion') || undefined,
        fechaVencimiento: valor('p-vencimiento') || undefined,
        loteId: valor('p-cuartel') || null,
        descripcion: valor('p-descripcion')
      });
      $('form-producto').reset();
      $('form-producto').style.display = 'none';
      AT.toast('Producto publicado con su QR');
      await cargarProductos();
    } catch (err) {
      AT.toast(err.message, 'error');
    }
  });

  // Etiqueta A4 con el QR del lote, para imprimir y pegar en las cajas.
  function etiquetaPdf(p, img) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    for (let i = 0; i < 4; i++) {
      const y = 12 + i * 70;
      doc.setLineDashPattern([1, 1], 0).rect(10, y, 190, 62);
      doc.addImage(img, 'PNG', 14, y + 4, 54, 54);
      doc
        .setFont('helvetica', 'bold')
        .setFontSize(13)
        .text(p.nombre, 74, y + 14, { maxWidth: 120 });
      doc.setFont('helvetica', 'normal').setFontSize(10);
      doc.text(
        [
          p.presentacion,
          p.lote ? `Lote ${p.lote}` : null,
          p.fecha_vencimiento ? `Vence ${AT.formatDate(p.fecha_vencimiento)}` : null
        ]
          .filter(Boolean)
          .join(' · '),
        74,
        y + 24,
        { maxWidth: 120 }
      );
      doc.text(vitrina.nombre_publico + (vitrina.zona ? ` — ${vitrina.zona}` : ''), 74, y + 34, { maxWidth: 120 });
      doc
        .setFontSize(8)
        .text('Escaneá el código para ver de dónde viene y hacer un pedido.', 74, y + 48, { maxWidth: 120 });
      doc.text(`Código ${p.codigo}`, 74, y + 54);
    }
    doc.save(`etiqueta-${p.codigo}.pdf`);
  }

  function renderProductos() {
    const lista = $('lista-productos-vitrina');
    $('lista-productos').innerHTML = productos.map(p => `<option value="${escapeHtml(p.nombre)}">`).join('');
    lista.innerHTML = '';
    if (!productos.length) {
      lista.innerHTML = `<div class="empty-state"><div class="empty-state-icon"><span class="ico" data-icon="qr-code"></span></div>
        <p class="empty-state-title">Sin productos publicados</p>
        <p class="empty-state-desc">Cada lote que publiques tiene su QR para la etiqueta.</p></div>`;
      return;
    }
    productos.forEach(p => {
      const div = document.createElement('div');
      div.className = 'ficha';
      div.innerHTML = `
        <div style="display:flex;gap:12px;align-items:flex-start;">
          <div class="qr" aria-label="QR del lote"></div>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;gap:8px;">
              <p style="font-size:0.9375rem;font-weight:600;">${escapeHtml(p.nombre)}</p>
              <span class="status-badge ${p.publicado ? 'status-ok' : 'status-warn'}">${p.publicado ? 'Publicado' : 'Oculto'}</span>
            </div>
            <p class="form-hint">${[p.presentacion, p.lote && 'Lote ' + p.lote, p.fecha_vencimiento && 'vence ' + AT.formatDate(p.fecha_vencimiento)].filter(Boolean).map(escapeHtml).join(' · ')}</p>
            <p class="form-hint">${p.cantidad_disponible != null ? `${entero(p.cantidad_disponible)} ${escapeHtml(p.unidad_venta || '')} disponibles` : ''}${p.precio ? ` · ${plataU(p.precio)}` : ' · precio a convenir'}</p>
            <p class="form-hint">Código ${p.codigo}${p.lote_id ? ' · ' + escapeHtml(AT.getNombreLote(p.lote_id)) : ''}</p>
          </div>
        </div>
        <div class="acciones">
          <button type="button" class="btn btn-sm btn-primary" data-accion="etiqueta"><span class="ico" data-icon="download"></span> Etiqueta con QR</button>
          <a class="btn btn-sm btn-ghost" href="${urlProducto(p)}" target="_blank" rel="noopener"><span class="ico" data-icon="external-link"></span> Ver</a>
          <button type="button" class="btn btn-sm btn-ghost" data-accion="publicar">${p.publicado ? 'Ocultar' : 'Publicar'}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-accion="borrar" aria-label="Borrar"><span class="ico" data-icon="trash"></span></button>
        </div>`;
      const qr = new QRCode(div.querySelector('.qr'), {
        text: urlProducto(p),
        width: 240,
        height: 240,
        correctLevel: QRCode.CorrectLevel.M
      });
      div.querySelector('[data-accion="etiqueta"]').addEventListener('click', () => {
        const canvas = div.querySelector('.qr canvas');
        etiquetaPdf(p, canvas ? canvas.toDataURL('image/png') : qr._el.querySelector('img').src);
      });
      div.querySelector('[data-accion="publicar"]').addEventListener('click', async () => {
        try {
          await AgroAPI.editarProductoVitrina(p.id, { publicado: !p.publicado });
          await cargarProductos();
        } catch (err) {
          AT.toast(err.message, 'error');
        }
      });
      div.querySelector('[data-accion="borrar"]').addEventListener('click', () =>
        AT.confirmDialog(
          '¿Borrar este producto? Su QR deja de funcionar. Para dejar de mostrarlo sin perder el QR, usá Ocultar.',
          async () => {
            try {
              await AgroAPI.borrarProductoVitrina(p.id);
              await cargarProductos();
            } catch (err) {
              AT.toast(err.message, 'error');
            }
          }
        )
      );
      lista.appendChild(div);
    });
  }
  async function cargarProductos() {
    try {
      productos = await AgroAPI.getProductosVitrina();
      renderProductos();
    } catch (err) {
      $('lista-productos-vitrina').innerHTML =
        `<div class="empty-state">No se pudieron cargar los productos: ${escapeHtml(err.message)}</div>`;
    }
  }

  try {
    vitrina = await AgroAPI.getVitrina();
  } catch (err) {
    AT.toast(err.message, 'error');
  }
  renderVitrina();
  await Promise.all([cargarProductos(), cargarCompradores()]);
});
