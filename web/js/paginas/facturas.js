/* ============================================
   AGROTECH - PANTALLA DE FACTURAS (facturas.html)
   El CAE lo pide el servidor. Acá se arma la factura, se muestra y se resuelven las pendientes.
   ============================================ */
(function () {
  'use strict';

  const AT = AgroTech;
  const { numero, pesos, cent, hoy, mayuscula, correr, nombreMes, mesPedido, confirmar } = Contable;
  const { NOMBRES, CODIGOS, CONDICIONES, numeracion, documento, esB } = FacturaPDF;
  const $ = id => document.getElementById(id);
  const avisar = (texto, tipo) => AT.toast(escapeHtml(texto), tipo);
  const MODOS = { prueba: 'prueba', produccion: 'producción' };
  const DIAS_AVISO = 30;

  const estado = { periodo: mesPedido(), config: null, facturas: [], envios: [], clientes: [] };
  const diaMes = f => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
  const letraDe = condicion => (['responsable_inscripto', 'monotributo'].includes(condicion) ? 'A' : 'B');
  const esNota = f => f.tipo.startsWith('NC');
  const conexionActiva = () => estado.config.conexiones[estado.config.ambiente];
  const puedeEmitir = () => {
    const { config } = estado;
    return !!(config.emisor && conexionActiva().certificado && conexionActiva().puntoVenta);
  };
  const enFrase = tipo => NOMBRES[tipo][0].toLowerCase() + NOMBRES[tipo].slice(1);
  const boton = (accion, texto, datos = '') =>
    `<button type="button" class="enlace" data-accion="${accion}" ${datos}>${texto}</button>`;

  // ---------- Carga ----------
  let vuelta = 0;
  async function cargar() {
    const esta = (vuelta += 1);
    $('mes').textContent = mayuscula(nombreMes(estado.periodo));
    history.replaceState(null, '', `?periodo=${estado.periodo}`);
    try {
      const [config, lista, clientes] = await Promise.all([
        AgroAPI.getConfigFacturacion(),
        AgroAPI.getFacturas(estado.periodo),
        AgroAPI.getClientesFiscales()
      ]);
      // Si mientras tanto se cambió de mes, esta respuesta ya no sirve.
      if (esta !== vuelta) return;
      Object.assign(estado, { config, clientes, facturas: lista.facturas, envios: lista.envios });
      $('error-carga').hidden = true;
      dibujar();
    } catch (err) {
      if (esta !== vuelta) return;
      $('error-carga').textContent = `No se pudieron cargar las facturas: ${err.message}`;
      $('error-carga').hidden = false;
      $('contenido').hidden = true;
    }
  }

  let primeraVez = true;
  function dibujar() {
    const { config } = estado;
    const motivo = !config.fiscal
      ? 'Para facturar, primero cargá tu CUIT y tu condición ante el IVA.<br><a class="enlace" href="iva.html">Ir a IVA</a>'
      : config.fiscal.condicion !== 'responsable_inscripto'
        ? 'Por ahora AgroTech emite facturas A y B, que son de un responsable inscripto. La factura C todavía no está.'
        : !config.disponible
          ? 'La facturación todavía no está habilitada en el servidor.'
          : '';
    $('sin-empezar').innerHTML = `<p>${motivo}</p>`;
    $('sin-empezar').hidden = !motivo;
    $('contenido').hidden = !!motivo;
    $('btn-nueva').hidden = !!motivo;
    $('aviso-prueba').hidden = !!motivo || config.ambiente !== 'prueba';
    $('mes-siguiente').disabled = estado.periodo >= hoy().slice(0, 7);
    if (motivo) return;
    const { puntoVenta } = conexionActiva();
    $('estado').textContent = puntoVenta ? `Punto de venta ${String(puntoVenta).padStart(5, '0')}` : '';
    if (primeraVez) {
      $('conexion-de').value = config.ambiente;
      if (!puedeEmitir()) solapa('conexion');
      primeraVez = false;
    }
    dibujarFacturas();
    dibujarPendientes();
    dibujarClientes();
    dibujarConexion();
  }

  // ---------- Emitidas ----------
  function dibujarFacturas() {
    const { facturas } = estado;
    if (!facturas.length) {
      $('tabla-facturas').innerHTML = '<p class="vacio">No hay facturas este mes.</p>';
      return;
    }
    const conCae = facturas.filter(f => f.estado === 'autorizada');
    const suma = campo => conCae.reduce((s, f) => s + (esNota(f) ? -1 : 1) * cent(f[campo]), 0) / 100;
    const fila = f => {
      const listo = f.estado === 'autorizada';
      const nombre = `${NOMBRES[f.tipo]} ${numeracion(f)}`;
      return `<tr><td class="sec">${diaMes(f.fecha)}</td>
        <td>${escapeHtml(f.cliente.razonSocial)}<small>${escapeHtml(f.renglones.map(r => r.descripcion).join(', '))}</small><small class="solo-celular">${nombre}</small></td>
        <td class="sec">${NOMBRES[f.tipo]}<small>${numeracion(f)}</small></td>
        <td class="est"><span class="marca${listo ? '' : ' ojo'}">${listo ? 'Con CAE' : 'Sin respuesta'}</span> ${listo ? boton('ver', 'Ver', `data-id="${f.id}" aria-label="Ver ${nombre}"`) : ''}</td>
        <td class="num">${pesos(esNota(f) ? -f.total : f.total)}</td></tr>`;
    };
    $('tabla-facturas').innerHTML = `<table>
      <thead><tr><th>Fecha</th><th>Cliente</th><th>Comprobante</th><th>Estado</th><th class="num">Total</th></tr></thead>
      <tbody>${facturas.map(fila).join('')}</tbody>
      <tfoot><tr><td class="sec"></td><td>Total con CAE<small>Incluye ${pesos(suma('iva'))} de IVA</small></td><td class="sec"></td><td class="sec"></td><td class="num">${pesos(suma('total'))}</td></tr></tfoot></table>`;
  }

  // Las que ARCA contestó que no tiene: recién ahí se ofrece reintentar o descartar.
  const noEstan = new Set();
  function dibujarPendientes() {
    const { facturas, envios, config } = estado;
    const items = [];
    const item = (titulo, texto, botones) =>
      items.push(`<li><b>${titulo}</b><p>${texto}</p><div class="enlaces">${botones}</div></li>`);
    for (const f of facturas.filter(x => x.estado === 'pendiente')) {
      const id = `data-id="${f.id}"`;
      if (noEstan.has(f.id)) {
        item(
          `${NOMBRES[f.tipo]} para ${escapeHtml(f.cliente.razonSocial)}`,
          `ARCA no la recibió: podés enviarla de nuevo sin riesgo de duplicarla.`,
          boton('reintentar', 'Enviar de nuevo', id) + boton('descartar', 'Descartar', id)
        );
      } else {
        item(
          `${NOMBRES[f.tipo]} ${numeracion(f)} sin respuesta`,
          `Es para ${escapeHtml(f.cliente.razonSocial)}, por ${pesos(f.total)}. Hay que consultar si ARCA la autorizó antes de emitir otra del mismo tipo.`,
          boton('consultar', 'Consultar a ARCA', id)
        );
      }
    }
    const { venceEn } = conexionActiva();
    const dias = venceEn ? Math.floor((Date.parse(venceEn) - Date.now()) / 86400000) : null;
    if (dias !== null && dias <= DIAS_AVISO) {
      item(
        dias < 0 ? 'El certificado de ARCA está vencido' : 'El certificado de ARCA está por vencer',
        `${dias < 0 ? 'Venció' : 'Vence'} el ${AT.formatDate(venceEn.slice(0, 10))}. Sin renovarlo no se puede facturar.`,
        boton('ir-conexion', 'Renovarlo')
      );
    }
    if (!puedeEmitir()) {
      item(
        'Falta conectar con ARCA',
        'Son cinco pasos y se hacen una sola vez.',
        boton('ir-conexion', 'Ver los pasos')
      );
    } else {
      for (const e of envios) {
        item(
          'Envío sin facturar',
          `${diaMes(e.fecha)}, ${escapeHtml(e.destino)}, ${numero(e.kg)} kg${e.deBalanza ? ' de balanza' : ' estimados'}.`,
          boton('nueva', 'Facturar este envío', `data-envio="${e.id}"`)
        );
      }
      if (config.ambiente === 'prueba' && config.facturaDePrueba) {
        item(
          'La prueba salió bien',
          'Cuando tu contador lo revise, podés pasar a producción.',
          boton('ir-conexion', 'Ver qué falta')
        );
      }
    }
    $('pendientes').innerHTML = items.join('') || '<li><p>No hay nada pendiente.</p></li>';
  }

  // ---------- Clientes ----------
  const clienteDe = id => estado.clientes.find(c => c.id === Number(id));
  function dibujarClientes() {
    $('tabla-clientes').innerHTML = !estado.clientes.length
      ? '<p class="vacio">Todavía no hay clientes. A un consumidor final sin identificar le podés facturar igual.</p>'
      : `<table><thead><tr><th>Cliente</th><th>Condición ante el IVA</th><th class="sec">Se le emite</th><th class="sec">Empresa grande</th><th></th></tr></thead><tbody>${estado.clientes
          .map(
            c =>
              `<tr class="${c.activo ? '' : 'apagada'}"><td>${escapeHtml(c.razonSocial)}<small>${documento(c.documento)}${c.activo ? '' : ' (desactivado)'}</small></td><td>${CONDICIONES[c.condicion]}</td><td class="sec">Factura ${letraDe(c.condicion)}</td><td class="sec">${c.empresaGrande ? 'Sí' : 'No'}</td><td class="num">${boton('cliente', 'Editar', `data-id="${c.id}" aria-label="Editar ${escapeHtml(c.razonSocial)}"`)}</td></tr>`
          )
          .join('')}</tbody></table>`;
  }

  // ---------- Conexión ----------
  function dibujarConexion() {
    const { config } = estado;
    const de = $('conexion-de').value;
    const c = config.conexiones[de];
    const fecha = f => AT.formatDate(f.slice(0, 10));
    const pasos = [
      [
        !!config.emisor,
        'Datos del emisor',
        'Domicilio, Ingresos Brutos e inicio de actividades.',
        boton('emisor', config.emisor ? 'Cambiar' : 'Cargar')
      ],
      [
        c.certificado || !!c.pedido,
        'Pedido de certificado',
        'AgroTech lo genera. La clave privada queda cifrada en el servidor.',
        boton('pedido', c.pedido || c.certificado ? 'Generar otro' : 'Generar')
      ],
      [
        c.certificado,
        'Certificado de ARCA',
        c.certificado
          ? `Vence el ${fecha(c.venceEn)}.`
          : 'Llevás el pedido a ARCA, con tu clave fiscal, y subís acá el certificado que te da.',
        c.pedido ? boton('certificado', c.certificado ? 'Subir el nuevo' : 'Ver cómo se hace') : ''
      ],
      [
        !!c.puntoVenta,
        c.puntoVenta ? `Punto de venta ${String(c.puntoVenta).padStart(5, '0')}` : 'Punto de venta',
        'Tiene que ser uno para web services, distinto del de «Comprobantes en línea».',
        boton('punto', c.puntoVenta ? 'Cambiar' : 'Cargar')
      ],
      [
        !!c.probadaEn,
        'Prueba de conexión',
        c.probadaEn
          ? `Última prueba correcta: ${AT.formatDateTime(c.probadaEn)}.`
          : 'Verifica el certificado y el punto de venta.',
        boton('probar', 'Probar ahora')
      ]
    ];
    $('pasos').innerHTML = pasos
      .map(
        ([listo, titulo, texto, b]) =>
          `<li class="${listo ? 'listo' : ''}"><div><b>${titulo}</b><p>${texto}</p></div><div class="enlaces">${b}</div></li>`
      )
      .join('');

    const enProduccion = config.ambiente === 'produccion';
    const falta = [
      !config.facturaDePrueba && 'emitir una factura en modo prueba',
      !config.conexiones.produccion.probadaEn && 'completar los pasos de producción y probar la conexión'
    ].filter(Boolean);
    $('modo').innerHTML = `<li><b>${enProduccion ? 'Producción' : 'Prueba'}</b><p>${
      enProduccion
        ? 'Las facturas tienen validez fiscal y entran en IVA ventas y en Contabilidad.'
        : `Sirve para practicar. Para pasar a producción ${falta.length ? `falta ${falta.join(' y ')}.` : 'está todo listo.'}`
    }</p>${
      enProduccion
        ? boton('ambiente', 'Volver al modo prueba', 'data-a="prueba"')
        : falta.length
          ? ''
          : boton('ambiente', 'Pasar a producción', 'data-a="produccion"')
    }</li><li><b>Tu clave fiscal</b><p>AgroTech no la pide ni la guarda. Se usa solo en la página de ARCA.</p></li>`;
  }

  // ---------- Diálogos ----------
  // `guardar` devuelve el mensaje para avisar, o null si el diálogo sigue abierto. Si falla, queda el motivo.
  function alGuardar(id, guardar) {
    const f = $(id);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const principal = f.querySelector('.pie .p');
      const error = f.querySelector('.error');
      error.textContent = '';
      principal.disabled = true;
      try {
        const mensaje = await guardar(f.elements);
        if (mensaje === null) return;
        f.closest('dialog').close();
        await cargar();
        avisar(...[mensaje].flat());
      } catch (err) {
        error.textContent = err.message;
      } finally {
        principal.disabled = false;
        if (id === 'form-factura') calcular();
      }
    });
  }
  function abrir(id) {
    const f = $(id);
    f.reset();
    f.querySelector('.error').textContent = '';
    f.closest('dialog').showModal();
    f.closest('dialog').scrollTop = 0;
    return f.elements;
  }

  // ---------- Nueva factura ----------
  const F = $('form-factura').elements;
  let revisando = false;
  function agregarRenglon(r = {}) {
    const d = document.createElement('div');
    d.className = 'ren';
    d.innerHTML = `<label>Producto<input class="descripcion" maxlength="120" autocomplete="off"></label>
      <label>Kilos<input class="cantidad" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <label>Precio sin IVA<input class="precio" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <label>IVA<select class="alicuota"><option value="10.5">10,5 %</option><option value="21">21 %</option><option value="0">0 %</option></select></label>
      <button type="button" class="quitar" data-accion="quitar" aria-label="Quitar renglón">×</button>`;
    d.querySelector('.descripcion').value = r.descripcion || '';
    d.querySelector('.cantidad').value = r.cantidad || '';
    $('renglones').append(d);
  }
  const leerRenglones = () =>
    [...document.querySelectorAll('.ren')].map(r => ({
      descripcion: r.querySelector('.descripcion').value.trim(),
      cantidad: Number(r.querySelector('.cantidad').value),
      precio: Number(r.querySelector('.precio').value),
      alicuota: Number(r.querySelector('.alicuota').value)
    }));
  // El mismo cálculo que el servidor, que es el que vale.
  function calcularImportes(lineas) {
    const netos = new Map();
    for (const r of lineas) {
      const neto = Math.round((cent(r.cantidad) * cent(r.precio)) / 100);
      if (neto) netos.set(r.alicuota, (netos.get(r.alicuota) || 0) + neto);
    }
    const alicuotas = [...netos]
      .sort((a, b) => a[0] - b[0])
      .map(([alicuota, neto]) => ({ alicuota, neto, iva: Math.round((neto * Math.round(alicuota * 10)) / 1000) }));
    const neto = alicuotas.reduce((s, a) => s + a.neto, 0);
    return { alicuotas, neto, total: neto + alicuotas.reduce((s, a) => s + a.iva, 0) };
  }
  const condicionElegida = () => (F.cliente.value ? clienteDe(F.cliente.value).condicion : 'consumidor_final');

  function calcular() {
    const cliente = clienteDe(F.cliente.value);
    const letra = letraDe(condicionElegida());
    const { alicuotas, neto, total } = calcularImportes(leerRenglones());
    const { topes } = estado.config;
    $('letra').textContent =
      `Corresponde factura ${letra}: el cliente es ${CONDICIONES[condicionElegida()].toLowerCase()}.`;
    $('sumas').innerHTML = [['Neto gravado', neto], ...alicuotas.map(a => [`IVA ${numero(a.alicuota)} %`, a.iva])]
      .map(([rotulo, c]) => `<div><span>${rotulo}</span><span class="num">${pesos(c / 100)}</span></div>`)
      .join('');
    $('total').textContent = pesos(total / 100);
    const enEspera = estado.facturas.find(f => f.estado === 'pendiente' && f.tipo === `F${letra}`);
    let freno = '';
    if (cliente && cliente.empresaGrande && total >= cent(topes.credito)) {
      freno = `<b>Corresponde Factura de Crédito Electrónica</b>El cliente es empresa grande y el total llega a ${pesos(topes.credito)}. Emitila en la página de ARCA y después cargala en IVA.`;
    } else if (!cliente && total >= cent(topes.sinIdentificar)) {
      freno = `<b>Hay que identificar al cliente</b>Desde ${pesos(topes.sinIdentificar)} hace falta su CUIT o DNI. Agregalo en Clientes.`;
    } else if (enEspera) {
      freno = `<b>Hay una factura ${letra} sin respuesta</b>Primero hay que saber si ARCA la autorizó. Consultala en «Para resolver».`;
    }
    $('freno').innerHTML = freno;
    $('freno').hidden = !freno;
    $('form-factura').querySelector('.pie .p').disabled = !!freno;
  }

  function paso(repasar) {
    revisando = repasar;
    $('datos-factura').hidden = repasar;
    $('repaso').hidden = !repasar;
    $('volver').hidden = !repasar;
    $('titulo-factura').textContent = repasar ? 'Revisar antes de emitir' : 'Nueva factura';
    $('form-factura').querySelector('.pie .p').textContent = repasar ? 'Emitir factura' : 'Revisar factura';
  }

  function traerEnvio() {
    const e = estado.envios.find(x => x.id === Number(F.envio.value));
    $('renglones').replaceChildren();
    agregarRenglon(e ? { descripcion: e.producto || '', cantidad: e.kg } : {});
    const cliente = e && estado.clientes.find(c => c.activo && c.documento === e.cuit);
    if (cliente) F.cliente.value = cliente.id;
    calcular();
  }

  function abrirFactura(envioId) {
    if (!puedeEmitir()) {
      solapa('conexion');
      return avisar('Primero completá la conexión con ARCA', 'info');
    }
    const { envios, clientes, config } = estado;
    abrir('form-factura');
    paso(false);
    F.envio.innerHTML = `<option value="">Sin envío</option>${envios
      .map(e => `<option value="${e.id}">${diaMes(e.fecha)}, ${escapeHtml(e.destino)}, ${numero(e.kg)} kg</option>`)
      .join('')}`;
    $('grupo-envio').hidden = !envios.length;
    F.cliente.innerHTML = `${clientes
      .filter(c => c.activo)
      .map(c => `<option value="${c.id}">${escapeHtml(c.razonSocial)}</option>`)
      .join('')}<option value="">Consumidor final sin identificar</option>`;
    F.fecha.min = config.fechas.desde;
    F.fecha.max = config.fechas.hasta;
    F.fecha.value = hoy();
    F.envio.value = envioId || '';
    traerEnvio();
  }

  F.envio.addEventListener('change', traerEnvio);
  $('form-factura').addEventListener('input', e => {
    $('form-factura').querySelector('.error').textContent = '';
    if (e.target !== F.envio) calcular();
  });

  function repasar(lineas) {
    const cliente = clienteDe(F.cliente.value);
    const envio = estado.envios.find(e => e.id === Number(F.envio.value));
    // El envío dice a quién se entregó: si se eligió otro cliente, conviene mirarlo dos veces.
    const distinto = envio && envio.cuit && (!cliente || cliente.documento !== envio.cuit);
    $('repaso').innerHTML =
      `<p><b>Factura ${letraDe(condicionElegida())}</b> a ${escapeHtml(cliente ? cliente.razonSocial : 'consumidor final')}, con fecha ${AT.formatDate(F.fecha.value)}.</p>
      ${lineas.map(r => `<p>${escapeHtml(r.descripcion)}: ${numero(r.cantidad)} kg a ${pesos(r.precio)}.</p>`).join('')}
      ${distinto ? `<p class="freno">El envío fue a ${escapeHtml(envio.destino)}, que no es el cliente elegido.</p>` : ''}
      <p class="nota">${
        estado.config.ambiente === 'prueba'
          ? 'Es una prueba: no tiene validez fiscal.'
          : 'Una factura emitida no se puede editar ni borrar. Se corrige con una nota de crédito.'
      }</p>`;
    paso(true);
  }

  alGuardar('form-factura', async () => {
    const lineas = leerRenglones();
    const { desde, hasta } = estado.config.fechas;
    if (!lineas.length) throw new Error('Agregá un renglón.');
    if (lineas.some(r => !r.descripcion)) throw new Error('Falta el producto.');
    if (lineas.some(r => !(r.cantidad > 0))) throw new Error('Faltan los kilos.');
    if (lineas.some(r => !(r.precio > 0))) throw new Error('Falta el precio.');
    if (!F.fecha.value || F.fecha.value < desde || F.fecha.value > hasta) {
      throw new Error(`La fecha tiene que estar entre el ${AT.formatDate(desde)} y el ${AT.formatDate(hasta)}.`);
    }
    if (!revisando) {
      repasar(lineas);
      return null;
    }
    const factura = await AgroAPI.emitirFactura({
      clienteId: Number(F.cliente.value) || null,
      envioId: Number(F.envio.value) || null,
      fecha: F.fecha.value,
      renglones: lineas
    });
    return emitida(factura);
  });

  // Después de emitir se muestra la factura; si ARCA no respondió, queda en «Para resolver».
  function emitida(f) {
    estado.periodo = f.fecha.slice(0, 7);
    solapa('emitidas');
    if (f.estado !== 'autorizada') return [f.aviso, 'info'];
    setTimeout(() => mostrar(f));
    return `${NOMBRES[f.tipo]} emitida`;
  }

  // ---------- Ver ----------
  let actual = null;
  const saldo = f => (cent(f.neto) - cent(f.acreditado)) / 100;
  function mostrar(f) {
    actual = f;
    const { emisor: e, cliente: c } = f;
    const plata = n => n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    $('titulo-ver').textContent = `${NOMBRES[f.tipo]} ${numeracion(f)}`;
    $('hoja').classList.toggle('prueba', f.ambiente === 'prueba');
    $('hoja').innerHTML =
      `<div class="sup"><div><b>${escapeHtml(e.razonSocial)}</b><br>${escapeHtml(e.domicilio)}<br>${CONDICIONES[e.condicion]}</div>
      <div class="letra">${f.tipo.slice(-1)}<small>COD. ${CODIGOS[f.tipo]}</small></div>
      <div><b>${esNota(f) ? 'NOTA DE CRÉDITO' : 'FACTURA'}</b><br>N.º ${numeracion(f)}<br>Fecha: ${AT.formatDate(f.fecha)}<br>${documento(e.cuit)}<br>Ing. Brutos: ${escapeHtml(e.ingresosBrutos)}<br>Inicio de act.: ${AT.formatDate(e.inicioActividades)}</div></div>
      <div class="bloque"><b>${escapeHtml(c.razonSocial)}</b>${[
        documento(c.documento),
        CONDICIONES[c.condicion],
        escapeHtml(c.domicilio),
        f.asociada && `Corrige: ${NOMBRES[f.asociada.tipo]} ${numeracion(f.asociada)}`
      ]
        .filter(Boolean)
        .map(t => `<br>${t}`)
        .join('')}</div>
      <table><thead><tr><th>Detalle</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">Importe</th></tr></thead>
      <tbody>${FacturaPDF.renglones(f)
        .map(
          r =>
            `<tr><td>${escapeHtml(r.descripcion)}</td><td class="num">${numero(r.cantidad)}</td><td class="num">${plata(r.precio)}</td><td class="num">${plata(r.importe)}</td></tr>`
        )
        .join('')}${FacturaPDF.totales(f)
        .map(([t, n]) => `<tr><td colspan="2">${t}</td><td class="num" colspan="2"><b>$ ${plata(n)}</b></td></tr>`)
        .join('')}</tbody></table>
      ${esB(f) ? `<div class="bloque">Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)<br>IVA Contenido: $ ${plata(f.iva)}</div>` : ''}
      <div class="bloque">CAE N.º ${f.cae}<br>Vencimiento del CAE: ${AT.formatDate(f.caeVencimiento)}</div>`;
    const acreditada = !esNota(f) && !saldo(f);
    $('registro').textContent =
      f.ambiente === 'prueba'
        ? 'Es una factura de prueba: no entra en IVA ni en Contabilidad.'
        : `Ya está en IVA ventas de ${nombreMes(f.fecha.slice(0, 7))}.${acreditada ? ' Se acreditó por completo.' : ''}`;
    $('btn-corregir').hidden = esNota(f) || acreditada;
    if (!$('dlg-ver').open) $('dlg-ver').showModal();
    $('dlg-ver').scrollTop = 0;
  }

  // ---------- Nota de crédito ----------
  // Lo que queda por acreditar de cada alícuota, según las notas ya emitidas.
  function abrirNota() {
    $('dlg-ver').close();
    abrir('form-nota');
    const f = actual;
    $('nota-de').textContent =
      `Corrige la ${enFrase(f.tipo)} ${numeracion(f)}. Se puede acreditar hasta ${pesos(saldo(f))} sin IVA.`;
    const unica = f.alicuotas.length === 1;
    $('netos').innerHTML = f.alicuotas
      .map(
        a =>
          `<label>Importe sin IVA${unica ? '' : `, de lo gravado al ${numero(a.alicuota)} %`}<input type="number" min="0" step="0.01" inputmode="decimal" data-alicuota="${a.alicuota}" value="${unica ? saldo(f) : ''}"></label>`
      )
      .join('');
    calcularNota();
  }
  const leerNetos = () =>
    [...$('netos').querySelectorAll('input')].map(i => ({
      alicuota: Number(i.dataset.alicuota),
      neto: Number(i.value) || 0
    }));
  const calcularNota = () => {
    const c = calcularImportes(leerNetos().map(n => ({ cantidad: 1, precio: n.neto, alicuota: n.alicuota })));
    $('total-nota').textContent = pesos(c.total / 100);
  };
  $('form-nota').addEventListener('input', calcularNota);
  alGuardar('form-nota', async f => {
    const netos = leerNetos().filter(n => n.neto > 0);
    if (!f.motivo.value.trim()) throw new Error('Falta el motivo.');
    if (!netos.length) throw new Error('Falta el importe.');
    return emitida(await AgroAPI.emitirNotaDeCredito(actual.id, { motivo: f.motivo.value, netos }));
  });

  // ---------- Clientes y emisor ----------
  let clienteEditado = null;
  const C = $('form-cliente').elements;
  const rotularDocumento = () => {
    $('rotulo-documento').textContent = C.condicion.value === 'consumidor_final' ? 'DNI o CUIT' : 'CUIT';
  };
  C.condicion.addEventListener('change', rotularDocumento);
  function abrirCliente(c = null) {
    clienteEditado = c;
    abrir('form-cliente');
    $('titulo-cliente').textContent = c ? 'Editar cliente' : 'Agregar cliente';
    for (const campo of ['condicion', 'razonSocial', 'documento', 'domicilio']) {
      if (c) C[campo].value = c[campo] || '';
    }
    C.empresaGrande.checked = !!(c && c.empresaGrande);
    C.activo.checked = !c || c.activo;
    $('grupo-activo').hidden = !c;
    rotularDocumento();
  }
  alGuardar('form-cliente', async f => {
    if (!f.razonSocial.value.trim()) throw new Error('Falta la razón social.');
    if (!f.documento.value.trim()) throw new Error('Falta el CUIT.');
    const datos = {
      condicion: f.condicion.value,
      razonSocial: f.razonSocial.value,
      documento: f.documento.value,
      domicilio: f.domicilio.value,
      empresaGrande: f.empresaGrande.checked,
      activo: f.activo.checked
    };
    if (clienteEditado) await AgroAPI.corregirClienteFiscal(clienteEditado.id, datos);
    else await AgroAPI.crearClienteFiscal(datos);
    return 'Cliente guardado';
  });

  function abrirEmisor() {
    const f = abrir('form-emisor');
    const { emisor } = estado.config;
    f.inicioActividades.max = hoy();
    if (emisor) for (const campo of Object.keys(emisor)) f[campo].value = emisor[campo];
  }
  alGuardar('form-emisor', async f => {
    if (!f.domicilio.value.trim()) throw new Error('Falta el domicilio.');
    if (!f.ingresosBrutos.value.trim()) throw new Error('Falta el número de Ingresos Brutos.');
    if (!f.inicioActividades.value) throw new Error('Falta el inicio de actividades.');
    await AgroAPI.guardarEmisor({
      domicilio: f.domicilio.value,
      ingresosBrutos: f.ingresosBrutos.value,
      inicioActividades: f.inicioActividades.value
    });
    return 'Datos guardados';
  });

  // ---------- Certificado y punto de venta ----------
  const AYUDA_CERTIFICADO = {
    prueba: [
      'Entrá a ARCA con tu clave fiscal y abrí «WSASS - Autogestión Certificados Homologación». Si no aparece, agregalo desde el Administrador de Relaciones.',
      'Creá un certificado nuevo: poné un nombre y pegá el pedido de abajo.',
      'Copiá el certificado que te muestra y pegalo acá.',
      'En el mismo servicio, creá la autorización de ese certificado para «wsfe».'
    ],
    produccion: [
      'Entrá a ARCA con tu clave fiscal y abrí «Administración de Certificados Digitales».',
      'Tocá «Agregar alias», poné un nombre y subí el archivo del pedido.',
      'Abrí el detalle, descargá el certificado y subilo acá.',
      'En «Administrador de Relaciones», creá una relación nueva con el servicio web «Facturación Electrónica» y elegí ese certificado.'
    ]
  };
  const conexionElegida = () => $('conexion-de').value;
  function abrirCertificado() {
    const de = conexionElegida();
    abrir('form-certificado');
    $('ayuda-certificado').innerHTML =
      `<ol class="nota" style="padding-left:20px;display:grid;gap:8px">${AYUDA_CERTIFICADO[de].map(t => `<li>${t}</li>`).join('')}</ol>`;
    $('texto-pedido').value = estado.config.conexiones[de].pedido;
  }
  alGuardar('form-certificado', async f => {
    const archivo = f.archivo.files[0];
    if (archivo && archivo.size > 20000) throw new Error('Ese archivo es muy grande para ser un certificado.');
    const certificado = archivo ? await archivo.text() : f.certificado.value;
    if (!certificado.trim()) throw new Error('Subí el archivo o pegá el certificado.');
    await AgroAPI.guardarCertificado({ ambiente: conexionElegida(), certificado });
    return 'Certificado guardado';
  });

  function abrirPunto() {
    const de = conexionElegida();
    const f = abrir('form-punto');
    $('ayuda-punto').textContent =
      de === 'prueba'
        ? 'En el ARCA de prueba no hace falta darlo de alta: podés usar el 1.'
        : 'Se da de alta en ARCA, en «Administración de puntos de venta y domicilios», eligiendo el sistema para web services. Pedile ayuda a tu contador.';
    f.puntoVenta.value = estado.config.conexiones[de].puntoVenta || (de === 'prueba' ? 1 : '');
  }
  alGuardar('form-punto', async f => {
    const puntoVenta = Number(f.puntoVenta.value);
    if (!Number.isInteger(puntoVenta) || puntoVenta < 1) throw new Error('Escribí el número del punto de venta.');
    await AgroAPI.guardarPuntoVenta({ ambiente: conexionElegida(), puntoVenta });
    return 'Punto de venta guardado';
  });

  // ---------- Botones ----------
  // Mientras ARCA responde el botón queda apagado: puede tardar.
  async function hacer(b, tarea) {
    if (b) b.disabled = true;
    try {
      const mensaje = await tarea();
      await cargar();
      if (mensaje) avisar(...[mensaje].flat());
    } catch (err) {
      await cargar();
      avisar(err.message, 'error');
    } finally {
      if (b) b.disabled = false;
    }
  }
  const irA = periodo => {
    estado.periodo = periodo;
    cargar();
  };
  function solapa(cual) {
    for (const s of ['emitidas', 'clientes', 'conexion']) $(s).hidden = s !== cual;
    document
      .querySelectorAll('[data-solapa]')
      .forEach(b => b.setAttribute('aria-selected', String(b.dataset.solapa === cual)));
  }
  const facturaDe = b => estado.facturas.find(f => f.id === Number(b.dataset.id));

  const acciones = {
    nueva: b => abrirFactura(b.dataset.envio),
    volver: () => paso(false),
    renglon: () => agregarRenglon(),
    quitar(b) {
      if (document.querySelectorAll('.ren').length > 1) b.closest('.ren').remove();
      calcular();
    },
    ver: b => mostrar(facturaDe(b)),
    pdf() {
      if (!window.jspdf || !window.QRCode) {
        return avisar('No se pudo cargar el generador de PDF. Revisá tu conexión.', 'error');
      }
      FacturaPDF.descargar(actual);
      avisar('PDF descargado');
    },
    corregir: abrirNota,
    cliente: b => abrirCliente(b.dataset.id ? clienteDe(b.dataset.id) : null),
    emisor: abrirEmisor,
    certificado: abrirCertificado,
    punto: abrirPunto,
    'ir-conexion': () => solapa('conexion'),
    async pedido(b) {
      const de = conexionElegida();
      const { pedido } = estado.config.conexiones[de];
      const texto = 'El pedido anterior deja de servir: si ya lo llevaste a ARCA, tendrías que hacerlo de nuevo.';
      if (pedido && !(await confirmar('¿Generar otro pedido?', texto, 'Generar otro'))) return;
      await hacer(b, async () => {
        await AgroAPI.pedirCertificado(de);
        return 'Pedido generado: ahora llevalo a ARCA';
      });
    },
    async 'copiar-pedido'() {
      try {
        await navigator.clipboard.writeText($('texto-pedido').value);
        avisar('Pedido copiado');
      } catch {
        $('texto-pedido').select();
        avisar('Copialo con el menú del navegador', 'info');
      }
    },
    'bajar-pedido'() {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([$('texto-pedido').value], { type: 'application/pkcs10' }));
      a.download = `agrotech-${conexionElegida()}.csr`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    probar: b =>
      hacer(b, async () => {
        const r = await AgroAPI.probarArca(conexionElegida());
        return r.lista
          ? 'Conexión correcta'
          : 'Los servidores de ARCA responden. Faltan el certificado o el punto de venta.';
      }),
    async ambiente(b) {
      const { a: ambiente } = b.dataset;
      const seguro = await confirmar(
        `¿Pasar a ${MODOS[ambiente]}?`,
        ambiente === 'produccion'
          ? 'Desde ahora las facturas son de verdad: tienen validez fiscal y entran en IVA y en Contabilidad.'
          : 'Las facturas nuevas no van a tener validez fiscal. Las ya emitidas no cambian.',
        ambiente === 'produccion' ? 'Pasar a producción' : 'Volver a prueba'
      );
      if (!seguro) return;
      await hacer(b, async () => {
        await AgroAPI.cambiarAmbiente({ ambiente, confirmar: true });
        return `Modo ${MODOS[ambiente]}`;
      });
    },
    consultar: b =>
      hacer(b, async () => {
        const { enArca, factura } = await AgroAPI.consultarFactura(b.dataset.id);
        if (!enArca) noEstan.add(factura.id);
        return enArca ? 'ARCA la había autorizado: ya tiene su CAE' : 'ARCA no la recibió: podés enviarla de nuevo';
      }),
    reintentar: b =>
      hacer(b, async () => {
        noEstan.delete(Number(b.dataset.id));
        const f = await AgroAPI.reintentarFactura(b.dataset.id);
        return emitida(f);
      }),
    async descartar(b) {
      const texto = 'No se emitió, así que no hace falta nota de crédito. Después podés hacerla de nuevo.';
      if (!(await confirmar('¿Descartar esta factura?', texto, 'Descartar'))) return;
      await hacer(b, async () => {
        const f = await AgroAPI.descartarFactura(b.dataset.id);
        return f.estado === 'autorizada' ? 'ARCA sí la había autorizado: quedó con su CAE' : 'Factura descartada';
      });
    }
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.solapa) solapa(b.dataset.solapa);
    else if (b.dataset.accion) acciones[b.dataset.accion](b);
    else if ('cerrar' in b.dataset) b.closest('dialog').close();
  });
  $('mes-anterior').addEventListener('click', () => irA(correr(estado.periodo, -1)));
  $('mes-siguiente').addEventListener('click', () => irA(correr(estado.periodo, 1)));
  $('conexion-de').addEventListener('change', dibujarConexion);

  AT.ready.then(cargar);
})();
