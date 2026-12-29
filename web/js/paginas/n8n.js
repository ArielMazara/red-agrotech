document.addEventListener('DOMContentLoaded', async function () {
  const AT = AgroTech;
  await AT.ready;

  const toggle = document.getElementById('toggle-n8n');
  const panelConfig = document.getElementById('panel-config');
  const inputWebhook = document.getElementById('input-webhook');
  const txtEstado = document.getElementById('txt-estado-conexion');

  const productor = AgroAPI.getProductor();
  const txtWhatsappTelefono = document.getElementById('txt-whatsapp-telefono');
  if (txtWhatsappTelefono) txtWhatsappTelefono.textContent = (productor && productor.telefono) || 'sin cargar todavía';

  const config = await AgroAPI.getConfigN8N();

  if (config.webhookUrl) inputWebhook.value = config.webhookUrl;
  if (config.habilitado) {
    toggle.classList.add('active');
    panelConfig.style.display = 'block';
    txtEstado.textContent = 'Conectado';
    txtEstado.style.color = 'var(--success-500)';
  }

  toggle.addEventListener('click', async function () {
    this.classList.toggle('active');
    const isActive = this.classList.contains('active');
    panelConfig.style.display = isActive ? 'block' : 'none';
    txtEstado.textContent = isActive ? 'Conectado' : 'No configurado';
    txtEstado.style.color = isActive ? 'var(--success-500)' : 'var(--text-muted)';
    await AgroAPI.guardarConfigN8N({ webhookUrl: inputWebhook.value.trim(), habilitado: isActive });
  });

  document.getElementById('btn-guardar-webhook').addEventListener('click', async function () {
    const url = inputWebhook.value.trim();
    if (!url) {
      AT.toast('Ingresá una URL válida', 'error');
      return;
    }
    await AgroAPI.guardarConfigN8N({ webhookUrl: url, habilitado: toggle.classList.contains('active') });
    AT.toast('Webhook guardado correctamente');
  });

  document.getElementById('btn-test-n8n').addEventListener('click', async function () {
    const resultDiv = document.getElementById('test-result');
    resultDiv.innerHTML = '<div class="spinner" style="display:inline-block;margin-right:8px;"></div> Enviando...';
    const res = await AgroAPI.probarN8N();
    if (res.success) {
      resultDiv.innerHTML =
        '<span style="color:var(--success-500);font-weight:600;"><span class="ico" data-icon="check-circle"></span> Conexión exitosa con N8N</span>';
    } else {
      resultDiv.innerHTML = `<span style="color:var(--danger-500);font-weight:600;"><span class="ico" data-icon="x-circle"></span> Error: ${res.error || 'No se pudo conectar'}</span>`;
    }
  });
});
