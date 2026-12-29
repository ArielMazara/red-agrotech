(async function () {
  const params = new URLSearchParams(location.search);
  const slug = params.get('v');
  const codigo = params.get('p');
  const cont = document.getElementById('vitrina');
  const fecha = f => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '');
  const plata = n =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(Number(n));
  const wa = t => {
    let n = String(t || '').replace(/\D/g, '');
    if (!n) return null;
    // Igual que el workflow de N8N: 54 + 9 + número (sin el 0 de la característica).
    n = n.startsWith('54') ? (n[2] === '9' ? n : '549' + n.slice(2)) : '549' + n.replace(/^0/, '');
    return `https://wa.me/${n}`;
  };
  const noEncontrada = msg => {
    cont.innerHTML = `<div class="empty-state" style="margin-top:60px;"><p class="empty-state-title">${escapeHtml(msg)}</p>
      <p class="empty-state-desc">Revisá el enlace o escaneá de nuevo el código de la etiqueta.</p></div>`;
  };
  if (!slug) return noEncontrada('Falta la dirección de la vitrina');

  let v,
    destacado = null;
  try {
    v = await AgroAPI.vitrinaPublica(slug);
    if (codigo) {
      const r = await AgroAPI.productoPublico(slug, codigo);
      destacado = r.producto;
      v.certificaciones = v.certificaciones || r.vitrina.certificaciones;
    }
  } catch (err) {
    return noEncontrada(
      err.sinConexion
        ? 'Sin conexión'
        : err.message.includes('Producto')
          ? 'Ese producto ya no está publicado'
          : 'Esta vitrina no existe o no está publicada'
    );
  }
  document.title = `${v.nombre_publico} — Vitrina`;

  const filas = p =>
    [
      ['Presentación', p.presentacion],
      ['Lote', p.lote],
      ['Elaborado', fecha(p.fecha_elaboracion)],
      ['Vence', fecha(p.fecha_vencimiento)],
      ['Origen', [p.cuartel && `Cuartel ${p.cuartel}`, v.zona].filter(Boolean).join(' · ')],
      [
        'Disponible',
        p.cantidad_disponible != null ? `${p.cantidad_disponible.toLocaleString('es-AR')} ${p.unidad_venta || ''}` : ''
      ],
      ['Precio', p.precio ? plata(p.precio) : 'A convenir']
    ]
      .filter(([, valor]) => valor)
      .map(([k, valor]) => `<div class="dato"><span>${k}</span><span>${escapeHtml(valor)}</span></div>`)
      .join('');

  const tarjeta = (p, clase = '') => `
    <article class="producto ${clase}">
      <h3>${escapeHtml(p.nombre)}</h3>
      ${p.descripcion ? `<p style="font-size:0.875rem;color:var(--text-secondary);margin:6px 0 8px;">${escapeHtml(p.descripcion)}</p>` : ''}
      ${filas(p)}
      <button type="button" class="btn btn-sm btn-primary btn-full" data-consultar="${escapeHtml(p.codigo)}" style="margin-top:10px;">Consultar por este producto</button>
    </article>`;

  const whatsapp = wa(v.whatsapp);
  const otros = v.productos.filter(p => !destacado || p.codigo !== destacado.codigo);
  cont.innerHTML = `
    <header class="portada">
      <p style="font-size:0.8125rem;font-weight:600;margin:0;">${escapeHtml(v.zona || 'Productor')}</p>
      <h1>${escapeHtml(v.nombre_publico)}</h1>
      ${v.descripcion ? `<p>${escapeHtml(v.descripcion)}</p>` : ''}
      ${(v.certificaciones || []).length ? `<div class="contactos" style="margin-top:10px;">${v.certificaciones.map(c => `<span style="background:#fff;color:#0b6349;border-radius:var(--radio);padding:6px 12px;font-size:0.875rem;font-weight:600;" title="${escapeHtml([c.certificador, c.numero && 'N.º ' + c.numero, c.vencimiento && 'vigente hasta ' + fecha(c.vencimiento)].filter(Boolean).join(' · '))}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-1px;margin-right:4px;"><polyline points="20 6 9 17 4 12"/></svg>${escapeHtml(c.nombre)}</span>`).join('')}</div>` : ''}
      <div class="contactos">
        ${whatsapp ? `<a href="${whatsapp}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${v.email ? `<a href="mailto:${encodeURIComponent(v.email)}">${escapeHtml(v.email)}</a>` : ''}
        <a href="#consulta">Hacer una consulta</a>
      </div>
    </header>
    ${
      destacado
        ? `
      <h2 class="section-title">Este lote</h2>
      <div class="productos" style="margin-bottom:20px;">${tarjeta(destacado, 'destacado')}</div>`
        : ''
    }
    ${otros.length ? `<h2 class="section-title">${destacado ? 'Otros productos' : 'Productos'}</h2><div class="productos">${otros.map(p => tarjeta(p)).join('')}</div>` : ''}
    ${!v.productos.length ? '<div class="empty-state">Todavía no hay productos publicados.</div>' : ''}

    <h2 class="section-title" id="consulta" style="margin-top:28px;">Hacer una consulta</h2>
    <form class="card" id="form-consulta" novalidate>
      <div class="grid-2">
        <div class="form-group"><label class="form-label" for="q-nombre">Nombre</label><input class="form-input" id="q-nombre" maxlength="120" autocomplete="name"></div>
        <div class="form-group"><label class="form-label" for="q-empresa">Empresa o comercio</label><input class="form-input" id="q-empresa" maxlength="120" autocomplete="organization"></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label class="form-label" for="q-telefono">Teléfono / WhatsApp</label><input class="form-input" id="q-telefono" maxlength="30" inputmode="tel" autocomplete="tel"></div>
        <div class="form-group"><label class="form-label" for="q-email">Email</label><input type="email" class="form-input" id="q-email" maxlength="160" autocomplete="email"></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label class="form-label" for="q-ciudad">Ciudad</label><input class="form-input" id="q-ciudad" maxlength="80"></div>
        <div class="form-group">
          <label class="form-label" for="q-producto">Producto</label>
          <select class="form-select" id="q-producto">
            <option value="">Consulta general</option>
            ${v.productos.map(p => `<option value="${escapeHtml(p.codigo)}" ${destacado && destacado.codigo === p.codigo ? 'selected' : ''}>${escapeHtml(p.nombre)}${p.presentacion ? ' — ' + escapeHtml(p.presentacion) : ''}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group"><label class="form-label" for="q-mensaje">Consulta</label><textarea class="form-input" id="q-mensaje" rows="3" maxlength="1000" placeholder="Ej: ¿Precio y entrega para 50 cajas en Mendoza?"></textarea></div>
      <div class="trampa" aria-hidden="true"><label for="q-web">No completar</label><input id="q-web" tabindex="-1" autocomplete="off"></div>
      <p class="form-hint" style="font-size:0.8125rem;color:var(--text-muted);margin-bottom:10px;">Dejá un teléfono o un email para que te respondan. Tus datos solo los ve este productor.</p>
      <button type="submit" class="btn btn-primary btn-full" id="btn-consulta">Enviar consulta</button>
      <p id="resultado-consulta" role="status" style="font-size:0.9375rem;font-weight:600;margin-top:10px;"></p>
    </form>
    <p class="pie">Vitrina hecha con AgroTech</p>`;

  const valor = id => document.getElementById(id).value.trim();
  cont.querySelectorAll('[data-consultar]').forEach(b =>
    b.addEventListener('click', () => {
      document.getElementById('q-producto').value = b.dataset.consultar;
      document.getElementById('consulta').scrollIntoView({ behavior: 'smooth' });
      document.getElementById('q-nombre').focus({ preventScroll: true });
    })
  );
  document.getElementById('form-consulta').addEventListener('submit', async e => {
    e.preventDefault();
    const resultado = document.getElementById('resultado-consulta');
    const btn = document.getElementById('btn-consulta');
    btn.disabled = true;
    resultado.style.color = '';
    try {
      await AgroAPI.enviarConsulta(slug, {
        nombre: valor('q-nombre'),
        empresa: valor('q-empresa'),
        telefono: valor('q-telefono'),
        email: valor('q-email'),
        ciudad: valor('q-ciudad'),
        mensaje: valor('q-mensaje'),
        codigo: valor('q-producto') || undefined,
        web: valor('q-web')
      });
      e.target.reset();
      resultado.textContent = '¡Listo! Tu consulta le llegó al productor. Te va a responder por teléfono o email.';
    } catch (err) {
      resultado.style.color = 'var(--danger-500)';
      resultado.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
})();
