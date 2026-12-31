/* ============================================
   AGROTECH - PANTALLA DE GPS (gps.html)
   Mapa con la última posición de cada vehículo, recorrido de un día, límites de la finca y los
   cuarteles, y seguimiento de envíos.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { hoy, confirmar, correr } = Contable;
  const $ = id => document.getElementById(id);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const MINUTO = 60000;
  const CADA = 30000;

  const estado = { datos: null, uso: [], elegido: null, envio: null, recorrido: null };
  const num = (n, decimales = 1) => n.toLocaleString('es-AR', { maximumFractionDigits: decimales });
  const duracion = m => {
    const total = Math.round(m);
    return total < 60 ? `${total} min` : `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')}`;
  };
  const hora = f => new Date(f).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const cuando = f => {
    const min = Math.max(0, Math.floor((Date.now() - new Date(f)) / MINUTO));
    if (min < 1) return 'Recién';
    if (min < 60) return `Hace ${min} ${min === 1 ? 'minuto' : 'minutos'}`;
    const dia = new Date(f).toLocaleDateString('en-CA');
    return `${dia === hoy() ? 'Hoy' : AT.formatDate(dia)} a las ${hora(f)}`;
  };
  const equipo = id => estado.datos.equipos.find(e => e.id === Number(id));
  const envio = id => estado.datos.envios.find(e => e.id === Number(id));
  const dia = () => $('dia').value || hoy();

  function situacion(e) {
    if (!e.ultimo_momento) return ['Sin datos', ''];
    const hace = Date.now() - new Date(e.ultimo_momento);
    if (hace > 24 * 60 * MINUTO) return ['Sin señal', 'quieto'];
    if (e.envio_id) return ['En un envío', ''];
    if (e.salio_en) return ['Fuera de la finca', 'fuera'];
    return hace < 5 * MINUTO && e.velocidad > 2 ? ['En movimiento', ''] : ['Quieto', 'quieto'];
  }

  // ---------- Mapa ----------
  const mapa = L.map('mapa', { zoomControl: true }).setView([-33.6, -69.1], 11);
  mapa.attributionControl.setPrefix(false);
  const calles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">Colaboradores de OpenStreetMap</a>'
  }).addTo(mapa);
  // La capa de 2016 es la única de EOX con licencia CC BY 4.0. Cada punto de la foto son 10 m: más cerca, se agranda.
  const satelite = L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', {
    maxZoom: 19,
    maxNativeZoom: 14,
    attribution:
      '<a href="https://s2maps.eu">Sentinel-2 cloudless - https://s2maps.eu</a> by <a href="https://maps.eox.at">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2016 &amp; 2017)'
  });
  L.control.layers({ Calles: calles, Satélite: satelite }, null, { collapsed: false }).addTo(mapa);
  mapa.on('baselayerchange', e => $('mapa').classList.toggle('satelite', e.layer === satelite));
  const capas = { limites: L.layerGroup(), recorrido: L.layerGroup(), pines: L.layerGroup(), nuevo: L.layerGroup() };
  for (const c of Object.values(capas)) c.addTo(mapa);
  // Los nombres los escribe el productor: van como texto, nunca como HTML.
  const rotulo = (capa, texto, opciones) => {
    const caja = document.createElement('span');
    caja.textContent = texto;
    return capa.bindTooltip(caja, opciones);
  };

  function dibujarLimites() {
    capas.limites.clearLayers();
    const { fincas, lotes } = estado.datos;
    for (const f of fincas.filter(x => x.limite)) {
      L.polygon(f.limite, { className: 'g-finca', interactive: false }).addTo(capas.limites);
    }
    for (const l of lotes.filter(x => x.limite)) {
      rotulo(L.polygon(l.limite, { className: 'g-cuartel' }), l.nombre, { sticky: true }).addTo(capas.limites);
    }
  }

  function dibujarPines() {
    capas.pines.clearLayers();
    if (marcando) return;
    for (const e of estado.datos.equipos.filter(x => x.latitud !== null)) {
      const suyo = e.id === estado.elegido;
      // Con un recorrido de otro día o a medias, el punto del elegido va en la punta de la línea.
      const punta = suyo && estado.recorrido && estado.recorrido.puntos.length ? puntaDelRecorrido() : null;
      const pin = L.circleMarker(punta ? [punta.lat, punta.lon] : [e.latitud, e.longitud], {
        radius: suyo ? 10 : 8,
        className: `g-pin ${situacion(e)[1]}`
      });
      pin.on('click', () => elegir(e.id));
      rotulo(pin, e.vehiculo, { permanent: suyo, direction: 'top', offset: [0, -8] }).addTo(capas.pines);
      if (suyo) pin.bringToFront();
    }
  }

  function puntaDelRecorrido() {
    const { puntos } = estado.recorrido;
    const barra = $('barra');
    return puntos[barra ? Number(barra.value) : puntos.length - 1];
  }

  function dibujarRecorrido() {
    capas.recorrido.clearLayers();
    const r = estado.recorrido;
    if (!r || marcando) return;
    const hasta = $('barra') ? Number($('barra').value) : r.puntos.length - 1;
    let tramo = [];
    const cerrar = clase => {
      if (tramo.length > 1)
        L.polyline(tramo, { className: clase, fill: false, interactive: false }).addTo(capas.recorrido);
    };
    r.puntos.slice(0, hasta + 1).forEach((p, i) => {
      if (p.hueco && i) {
        cerrar('g-recorrido');
        const antes = r.puntos[i - 1];
        tramo = [
          [antes.lat, antes.lon],
          [p.lat, p.lon]
        ];
        cerrar('g-hueco');
        tramo = [];
      }
      tramo.push([p.lat, p.lon]);
    });
    cerrar('g-recorrido');
  }

  // Muestra lo elegido o, si no hay, todo lo que tiene ubicación.
  function encuadrar() {
    const { equipos, fincas, lotes } = estado.datos;
    const r = estado.recorrido;
    let puntos = r && r.puntos.length ? r.puntos.map(p => [p.lat, p.lon]) : [];
    if (!puntos.length) puntos = [...fincas, ...lotes].flatMap(x => x.limite || []);
    if (!puntos.length) puntos = equipos.filter(e => e.latitud !== null).map(e => [e.latitud, e.longitud]);
    if (!puntos.length) puntos = fincas.filter(f => f.latitud !== null).map(f => [f.latitud, f.longitud]);
    if (puntos.length) mapa.fitBounds(puntos, { padding: [36, 36], maxZoom: 16 });
  }

  function dibujarPie() {
    if (marcando) {
      dibujarMarcado();
      return;
    }
    const r = estado.recorrido;
    const e = equipo(estado.elegido);
    if (!r || !e) {
      $('pie').innerHTML = estado.datos.equipos.length
        ? '<p class="nota">Elegí un vehículo para ver su recorrido.</p>'
        : '';
      return;
    }
    const titulo = estado.envio ? 'Viaje' : 'Recorrido';
    if (r.puntos.length < 2) {
      $('pie').innerHTML =
        `<p class="nota">${escapeHtml(e.vehiculo)}: ${r.puntos.length ? 'no se movió' : 'no hay datos'} ${estado.envio ? 'en este envío' : 'ese día'}.${estado.envio && r.km ? ` Hizo ${num(r.km)} km; los puntos ya se borraron.` : ''}</p>`;
      return;
    }
    const antes = $('barra');
    // Al actualizarse solo, la barra queda donde estaba, salvo que estuviera al final.
    const valor =
      antes && antes.dataset.de === clave() && antes.value !== antes.max ? antes.value : r.puntos.length - 1;
    $('pie').innerHTML = `<label>${titulo} de ${escapeHtml(e.vehiculo)}: <span id="hora-barra"></span>
      <input type="range" id="barra" min="0" max="${r.puntos.length - 1}" value="${valor}" data-de="${clave()}"></label>
      <p class="nota">${num(r.km)} km, ${duracion(r.minutos)} en movimiento.${r.minutosSinSenal ? ` Estuvo ${duracion(r.minutosSinSenal)} sin señal: es la línea de puntos y no suma.` : ''}</p>`;
    horaDeBarra();
  }
  const clave = () => `${estado.elegido}-${estado.envio || dia()}`;
  const horaDeBarra = () => ($('hora-barra').textContent = `hasta las ${hora(puntaDelRecorrido().momento)}`);
  $('pie').addEventListener('input', e => {
    if (e.target.id !== 'barra') return;
    horaDeBarra();
    dibujarRecorrido();
    dibujarPines();
  });

  // ---------- Carga ----------
  async function pedirRecorrido() {
    const pedido = clave();
    const r = estado.envio
      ? await AgroAPI.getRecorridoEnvio(estado.envio)
      : estado.elegido
        ? await AgroAPI.getRecorrido(estado.elegido, dia())
        : null;
    // Si mientras tanto se eligió otra cosa, esta respuesta ya no va.
    if (pedido === clave()) estado.recorrido = r;
  }

  async function cargar() {
    try {
      [estado.datos, estado.uso] = await Promise.all([AgroAPI.getGps(), AgroAPI.getUsoGps(dia(), dia())]);
      if (!equipo(estado.elegido)) {
        const conDatos = estado.datos.equipos.find(e => e.ultimo_momento);
        [estado.elegido, estado.envio] = [conDatos ? conDatos.id : null, null];
      }
      await pedirRecorrido();
      $('error-carga').hidden = true;
      dibujar();
    } catch (err) {
      $('error-carga').textContent = `No se pudo cargar el GPS: ${err.message}`;
      $('error-carga').hidden = false;
    }
  }

  function dibujar() {
    $('ver-gps').classList.remove('cargando');
    $('sin-servidor').hidden = estado.datos.disponible;
    dibujarPie();
    dibujarLimites();
    dibujarRecorrido();
    dibujarPines();
    dibujarLista();
    dibujarUso();
    dibujarPendientes();
    dibujarEnvios();
  }

  async function elegir(id, idEnvio = null) {
    [estado.elegido, estado.envio, estado.recorrido] = [Number(id), idEnvio, null];
    dibujar();
    try {
      await pedirRecorrido();
      dibujar();
      encuadrar();
    } catch (err) {
      avisar(err.message, 'error');
    }
    if (innerWidth < 1000) $('mapa').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function dibujarLista() {
    const { equipos } = estado.datos;
    $('equipos').innerHTML =
      equipos
        .map(e => {
          const [texto, clase] = situacion(e);
          const elegido = e.id === estado.elegido;
          return `<li class="${elegido ? 'elegido' : ''}"><button type="button" class="ver" data-accion="ver" data-id="${e.id}" aria-pressed="${elegido}">
            <b>${escapeHtml(e.vehiculo)}</b><span class="${clase === 'fuera' ? 'caro-t' : ''}">${texto}</span>
            <small>${e.ultimo_momento ? cuando(e.ultimo_momento) : 'Todavía no mandó ningún punto'}${e.bateria === null ? '' : `. Batería ${e.bateria} %`}</small></button>
            <button type="button" class="enlace" data-accion="equipo" data-id="${e.id}" aria-label="Datos de ${escapeHtml(e.vehiculo)}">Datos</button></li>`;
        })
        .join('') ||
      '<li><p class="vacio">Agregá un equipo para seguir un vehículo. Se puede empezar con un celular.</p></li>';
  }

  function dibujarUso() {
    $('btn-planilla').hidden = !estado.datos.equipos.some(e => e.bien_id);
    if (!estado.uso.length) {
      $('uso').innerHTML = '<p class="vacio">No hay datos de ese día.</p>';
      return;
    }
    const donde = u =>
      u.lotes.map(l => `${escapeHtml(l.nombre)} (${duracion(l.minutos)})`).join(', ') ||
      'Fuera de los cuarteles marcados';
    $('uso').innerHTML =
      `<table><thead><tr><th>Vehículo</th><th class="num">Km</th><th class="num">En movimiento</th><th class="sec">Dónde</th></tr></thead><tbody>${estado.uso
        .map(
          u =>
            `<tr><td>${escapeHtml(u.vehiculo)}<small class="solo-celular">${donde(u)}</small></td><td class="num">${num(u.km)}</td><td class="num">${duracion(u.minutos)}</td><td class="sec">${donde(u)}</td></tr>`
        )
        .join('')}</tbody></table>`;
  }

  function dibujarPendientes() {
    const { equipos, fincas } = estado.datos;
    const partes = [];
    const agregar = (titulo, texto, accion = '') =>
      partes.push(`<li><b>${escapeHtml(titulo)}</b><p>${texto}</p>${accion}</li>`);
    if (equipos.length && !fincas.some(f => f.limite)) {
      agregar(
        'Falta marcar la finca',
        'Sin su límite no se puede avisar si un vehículo sale.',
        '<button type="button" class="enlace" data-accion="marcar">Marcar límites</button>'
      );
    }
    for (const e of equipos) {
      const datos = `<button type="button" class="enlace" data-accion="equipo" data-id="${e.id}">Ver sus datos</button>`;
      if (!e.ultimo_momento) {
        if (e.bien_id) agregar(`${e.vehiculo}: falta conectarlo`, 'Todavía no mandó ningún punto.', datos);
        continue;
      }
      const vencido = Date.now() - new Date(e.ultimo_momento) > 24 * 60 * MINUTO;
      // El de un transportista solo manda durante su envío.
      if (vencido && e.bien_id) agregar(`${e.vehiculo}: sin señal`, `Último dato: ${cuando(e.ultimo_momento)}.`);
      else if (!vencido && e.bateria !== null && e.bateria < 20) {
        agregar(`${e.vehiculo}: batería ${e.bateria} %`, `Hay que cargar el ${e.tipo}.`);
      }
      if (e.salio_en && !e.envio_id && !vencido) {
        agregar(`${e.vehiculo}: fuera de la finca`, `Salió: ${cuando(e.salio_en)}.`);
      }
    }
    $('pendientes').innerHTML = partes.join('') || '<li><p>No hay nada para revisar.</p></li>';
  }

  function dibujarEnvios() {
    const { envios, equipos } = estado.datos;
    const libres = equipos.filter(e => !e.envio_id);
    const opciones = libres.map(e => `<option value="${e.id}">${escapeHtml(e.vehiculo)}</option>`).join('');
    $('envios').innerHTML =
      envios
        .map(v => {
          const titulo = `<b>${escapeHtml(v.producto || 'Envío')}, ${num(v.kg, 0)} kg</b>`;
          const destino = escapeHtml(v.destino_nombre);
          if (!v.gps_salida) {
            return `<li>${titulo}<p>A ${destino}. Todavía no salió.</p>${
              libres.length
                ? `<select aria-label="Con qué equipo se sigue">${opciones}</select><button type="button" class="btn" data-accion="salida" data-id="${v.id}">Salió</button>`
                : '<p>Agregá un equipo para seguirlo.</p>'
            }</li>`;
          }
          const enCamino = !v.gps_llegada;
          const ver = v.equipo_gps_id
            ? `<button type="button" class="enlace" data-accion="viaje" data-id="${v.id}">Ver en el mapa</button>`
            : '';
          return `<li>${titulo}<p>A ${destino}. Salió: ${cuando(v.gps_salida).toLowerCase()}.${enCamino ? '' : ` Llegó: ${cuando(v.gps_llegada).toLowerCase()}, ${num(v.gps_km || 0)} km.`}</p>${ver}${
            enCamino
              ? `<br><button type="button" class="btn" data-accion="llegada" data-id="${v.id}">Llegó</button>`
              : ''
          }</li>`;
        })
        .join('') ||
      '<li><p>Para seguir un envío, primero registrá su DTV-e en Envíos.</p><a class="enlace" href="envios.html">Ir a Envíos</a></li>';
  }

  // ---------- Marcar límites ----------
  let marcando = null;

  // Las esquinas viven solo en la página hasta que se guardan.
  const perderEsquinas = async () =>
    !marcando?.puntos.length ||
    confirmar('¿Descartar las esquinas?', 'Todavía no guardaste este límite: se borra lo que marcaste.', 'Descartar');
  window.addEventListener('beforeunload', e => {
    if (marcando?.puntos.length) e.preventDefault();
  });

  async function empezarMarcado() {
    if (!(await perderEsquinas())) return;
    const { fincas, lotes } = estado.datos;
    marcando = { de: `fincas-${fincas[0].id}`, puntos: [] };
    marcando.opciones = [
      ...fincas.map(f => ({ valor: `fincas-${f.id}`, nombre: f.nombre, limite: f.limite })),
      ...lotes.map(l => ({ valor: `lotes-${l.id}`, nombre: `Cuartel ${l.nombre}`, limite: l.limite }))
    ];
    // Si la finca ya está, lo que falta son los cuarteles.
    const falta = marcando.opciones.find(o => !o.limite);
    if (falta) marcando.de = falta.valor;
    dibujar();
    $('mapa').scrollIntoView({ block: 'nearest' });
  }
  function terminarMarcado() {
    marcando = null;
    capas.nuevo.clearLayers();
    $('mapa').classList.remove('marcando');
  }
  function dibujarMarcado() {
    const opcion = marcando.opciones.find(o => o.valor === marcando.de);
    const n = marcando.puntos.length;
    $('mapa').classList.add('marcando');
    $('pie').innerHTML = `<label>Qué vas a marcar<select id="que-marcar">${marcando.opciones
      .map(
        o =>
          `<option value="${o.valor}"${o.valor === marcando.de ? ' selected' : ''}>${escapeHtml(o.nombre)}${o.limite ? ' (ya marcado)' : ''}</option>`
      )
      .join('')}</select></label>
      <p class="nota">Tocá las esquinas en el mapa, en orden. Con «Satélite» se ve el terreno, en una foto de 2016. En el celular también podés pararte en cada una y tocar «Marcar donde estoy». ${n === 1 ? 'Va 1 esquina' : `Van ${n} esquinas`}; hacen falta al menos 3.</p>
      <div class="acciones"><button type="button" class="btn" data-accion="donde-estoy">Marcar donde estoy</button>
      <button type="button" class="btn" data-accion="deshacer"${n ? '' : ' disabled'}>Deshacer</button>
      ${opcion.limite ? '<button type="button" class="btn peligro" data-accion="borrar-limite">Borrar el actual</button>' : ''}
      <button type="button" class="btn" data-accion="cancelar-marcado">Cancelar</button>
      <button type="button" class="btn p" data-accion="guardar-limite"${n < 3 ? ' disabled' : ''}>Guardar</button></div>`;
    capas.nuevo.clearLayers();
    if (n > 1) L.polygon(marcando.puntos, { className: 'g-nuevo', interactive: false }).addTo(capas.nuevo);
    for (const p of marcando.puntos) {
      L.circleMarker(p, { radius: 7, className: 'g-esquina', interactive: false }).addTo(capas.nuevo);
    }
  }
  $('pie').addEventListener('change', async e => {
    if (e.target.id !== 'que-marcar') return;
    const nuevo = e.target.value;
    e.target.value = marcando.de;
    if (!(await perderEsquinas())) return;
    marcando.de = nuevo;
    marcando.puntos = [];
    dibujarMarcado();
  });
  mapa.on('click', e => {
    if (!marcando) return;
    marcando.puntos.push([e.latlng.lat, e.latlng.lng]);
    dibujarMarcado();
  });
  async function guardarLimite(limite) {
    const [tabla, id] = marcando.de.split('-');
    await AgroAPI.guardarLimite(tabla, id, limite);
    terminarMarcado();
    await cargar();
    encuadrar();
    avisar(limite ? 'Límite guardado' : 'Límite borrado');
  }

  // ---------- Formularios ----------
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
        await guardar(form.elements);
      } catch (err) {
        error.textContent = err.message;
        error.scrollIntoView({ block: 'nearest' });
      } finally {
        boton.disabled = false;
      }
    });
  }
  const abrir = id => {
    $(`form-${id}`).querySelector('.error').textContent = '';
    if (!$(`dlg-${id}`).open) $(`dlg-${id}`).showModal();
    $(`dlg-${id}`).scrollTop = 0;
  };

  const FE = $('form-equipo').elements;
  let actual = null;
  function abrirEquipo(e) {
    actual = e || null;
    $('form-equipo').reset();
    $('titulo-equipo').textContent = actual ? actual.vehiculo : 'Agregar equipo';
    $('btn-guardar-equipo').textContent = actual ? 'Guardar cambios' : 'Agregar';
    $('btn-borrar-equipo').hidden = !actual;
    $('caja-vehiculo').hidden = !!actual;
    FE.vehiculo.replaceChildren(
      ...estado.datos.vehiculosSinEquipo.map(v => new Option(v.nombre, v.id)),
      new Option('El camión de un transportista', '')
    );
    if (actual) {
      FE.vehiculo.value = '';
      FE.nombre.value = actual.bien_id ? '' : actual.vehiculo;
      FE.tipo.value = actual.tipo;
      FE.avisar.value = actual.avisar;
      FE.imei.value = actual.tipo === 'rastreador' ? actual.codigo : '';
    }
    actualizarEquipo();
    abrir('equipo');
  }
  function actualizarEquipo() {
    const tercero = actual ? !actual.bien_id : FE.vehiculo.value === '';
    const celular = FE.tipo.value === 'celular';
    $('caja-nombre').hidden = !tercero;
    $('caja-avisar').hidden = tercero;
    $('caja-imei').hidden = celular;
    // El código recién existe cuando el equipo está guardado.
    const conCodigo = celular && actual && actual.tipo === 'celular';
    $('pasos-celular').hidden = !celular;
    $('pasos-celular').innerHTML = conCodigo
      ? `<b>En el celular</b><ol><li>Instalar «Traccar Client», de Google Play o App Store.</li>
        <li>URL del servidor: ${estado.datos.servidor ? `<code>${escapeHtml(estado.datos.servidor)}</code>` : 'todavía no está configurada'}</li>
        <li>Identificador del dispositivo: <code>${escapeHtml(actual.codigo)}</code></li>
        <li>Permitir la ubicación «todo el tiempo» y sacarle el ahorro de batería.</li><li>Prender el seguimiento.</li></ol>`
      : '<p class="nota">Al guardar te da el código para cargar en la app del celular.</p>';
    FE.texto.value = tercero
      ? 'Durante este viaje, AgroTech registra la ubicación del camión desde que sale hasta que llega. Fuera del viaje no se guarda nada. Los puntos se borran a los 90 días. Podés pedir ver tus datos cuando quieras.'
      : 'AgroTech registra la ubicación de este vehículo mientras el equipo está prendido, para controlar recorridos y combustible. Los puntos se borran a los 90 días. Podés pedir ver tus datos cuando quieras.';
  }
  $('form-equipo').addEventListener('input', actualizarEquipo);
  alGuardar('equipo', async F => {
    const datos = { tipo: F.tipo.value };
    const tercero = actual ? !actual.bien_id : F.vehiculo.value === '';
    if (tercero) {
      if (!F.nombre.value.trim()) throw new Error('Poné un nombre para reconocerlo.');
      datos.nombre = F.nombre.value;
    } else {
      datos.avisar = F.avisar.value;
      if (!actual) datos.bienId = Number(F.vehiculo.value);
    }
    if (datos.tipo === 'rastreador') {
      if (!/^\d{10,15}$/.test(F.imei.value.replace(/\s/g, ''))) {
        throw new Error('El IMEI son 15 números y está en la etiqueta.');
      }
      datos.imei = F.imei.value;
    }
    const nuevo = !actual || (datos.tipo === 'celular' && actual.tipo !== 'celular');
    const { id } = actual ? await AgroAPI.corregirEquipo(actual.id, datos) : await AgroAPI.crearEquipo(datos);
    await cargar();
    avisar('Equipo guardado');
    // Un celular recién cargado sigue abierto, para copiar su código.
    if (nuevo && datos.tipo === 'celular') abrirEquipo(equipo(id));
    else $('dlg-equipo').close();
  });

  alGuardar('horario', async F => {
    if (!F.desde.value || !F.hasta.value) throw new Error('Faltan las horas.');
    await AgroAPI.guardarHorarioGps({ desde: F.desde.value, hasta: F.hasta.value, domingos: F.domingos.checked });
    $('dlg-horario').close();
    await cargar();
    avisar('Horario guardado');
  });

  // ---------- Botones ----------
  const acciones = {
    ver: b => elegir(b.dataset.id),
    equipo: b => abrirEquipo(b.dataset.id ? equipo(b.dataset.id) : null),
    async 'borrar-equipo'() {
      if (!(await confirmar('¿Borrar este equipo?', 'También se borran sus recorridos y su resumen.', 'Borrar')))
        return;
      await AgroAPI.borrarEquipo(actual.id);
      $('dlg-equipo').close();
      await cargar();
      avisar('Borrado');
    },
    async copiar() {
      await navigator.clipboard.writeText(FE.texto.value);
      avisar('Texto copiado');
    },
    horario() {
      const F = $('form-horario').elements;
      const { desde, hasta, domingos } = estado.datos.horario;
      [F.desde.value, F.hasta.value, F.domingos.checked] = [desde, hasta, domingos];
      abrir('horario');
    },
    marcar: () => (estado.datos.fincas.length ? empezarMarcado() : avisar('Primero creá tu finca en Inicio', 'error')),
    'donde-estoy'(b) {
      if (!navigator.geolocation) return avisar('Este navegador no da la ubicación', 'error');
      b.disabled = true;
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          b.disabled = false;
          if (!marcando) return;
          if (coords.accuracy > 30) {
            avisar(
              `El GPS tiene ${Math.round(coords.accuracy)} m de error. Esperá un momento al aire libre y probá de nuevo.`,
              'error'
            );
            return;
          }
          const punto = [coords.latitude, coords.longitude];
          marcando.puntos.push(punto);
          mapa.setView(punto, Math.max(mapa.getZoom(), 16));
          dibujarMarcado();
        },
        () => {
          b.disabled = false;
          avisar('No se pudo leer la ubicación. Revisá el permiso del navegador.', 'error');
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
    },
    deshacer() {
      marcando.puntos.pop();
      dibujarMarcado();
    },
    async 'cancelar-marcado'() {
      if (!(await perderEsquinas())) return;
      terminarMarcado();
      dibujar();
    },
    'guardar-limite': () => guardarLimite(marcando.puntos),
    async 'borrar-limite'() {
      if (await confirmar('¿Borrar este límite?', 'Se puede volver a marcar.', 'Borrar')) await guardarLimite(null);
    },
    viaje(b) {
      const v = envio(b.dataset.id);
      return elegir(v.equipo_gps_id, v.id);
    },
    async salida(b) {
      const equipoId = Number(b.closest('li').querySelector('select').value);
      await AgroAPI.salidaEnvio(b.dataset.id, equipoId);
      [estado.elegido, estado.envio] = [equipoId, Number(b.dataset.id)];
      await cargar();
      avisar('Envío en camino');
    },
    async llegada(b) {
      if (!(await confirmar('¿Llegó el envío?', 'Se deja de seguir. Los kg de balanza se cargan en Envíos.', 'Llegó')))
        return;
      await AgroAPI.llegadaEnvio(b.dataset.id);
      await cargar();
      avisar('Llegada registrada');
    },
    async planilla() {
      const { celda, texto, importe } = Archivos;
      const mes = dia().slice(0, 7);
      const hasta = new Date(Date.parse(`${correr(mes, 1)}-01`) - 86400000).toISOString().slice(0, 10);
      const uso = await AgroAPI.getUsoGps(`${mes}-01`, hasta);
      const filas = [['Fecha', 'Vehículo', 'Km', 'Horas en movimiento', 'Horas sin señal', 'Cuarteles'].map(celda)];
      for (const u of uso) {
        filas.push([
          celda(AT.formatDate(u.dia)),
          texto(u.vehiculo),
          importe(u.km),
          importe(u.minutos / 60),
          importe(u.minutos_sin_senal / 60),
          texto(u.lotes.map(l => `${l.nombre} (${duracion(l.minutos)})`).join(', '))
        ]);
      }
      Archivos.guardar(Archivos.planilla(filas), `gps-${mes}.csv`);
    }
  };

  document.addEventListener('click', async e => {
    const boton = e.target.closest('button');
    if (!boton) return;
    if ('cerrar' in boton.dataset) boton.closest('dialog').close();
    else if (boton.dataset.accion) {
      try {
        await acciones[boton.dataset.accion](boton);
      } catch (err) {
        avisar(err.message, 'error');
      }
    }
  });

  $('dia').value = hoy();
  $('dia').max = hoy();
  $('dia').addEventListener('change', async () => {
    estado.envio = null;
    await cargar();
    encuadrar();
  });

  // Se actualiza sola mientras se la mira, sin tocar lo que se está haciendo.
  setInterval(() => {
    const ocupado =
      marcando || document.querySelector('dialog[open]') || document.activeElement.closest('#envios select');
    if (document.visibilityState === 'visible' && estado.datos && !ocupado) cargar();
  }, CADA);

  AT.ready.then(async () => {
    await cargar();
    if (estado.datos) encuadrar();
  });
})();
