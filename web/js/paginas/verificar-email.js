// A diferencia de reset-password, acá no se redirige si ya hay sesión: quien confirma el
// email suele tener la app abierta en el mismo navegador.
(async function () {
  const token = new URLSearchParams(location.search).get('token');
  const desc = document.getElementById('ver-desc');
  const errorEl = document.getElementById('ver-error');
  const successEl = document.getElementById('ver-success');

  if (!token) {
    desc.textContent = 'Este link no es válido. Abrí el link completo del email, o pedí uno nuevo desde la app.';
    return;
  }

  try {
    const { message } = await AgroAPI.verificarEmail(token);
    desc.textContent = 'Listo: ya podés recibir los avisos de AgroTech por email y WhatsApp.';
    successEl.textContent = message;
    successEl.style.display = 'block';

    const productor = AgroAPI.getProductor();
    if (productor) {
      AgroAPI.actualizarProductorLocal({ ...productor, emailVerificado: true });
      document.getElementById('ver-continuar').style.display = 'block';
      document.getElementById('ver-login').style.display = 'none';
    }
  } catch (err) {
    desc.textContent = 'No pudimos confirmar tu email.';
    errorEl.textContent = err.message;
    errorEl.style.display = 'block';
  }
})();
