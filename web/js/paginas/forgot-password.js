document.getElementById('form-forgot').addEventListener('submit', async function (e) {
  e.preventDefault();
  const errorEl = document.getElementById('forgot-error');
  const successEl = document.getElementById('forgot-success');
  const btn = document.getElementById('forgot-submit');
  errorEl.style.display = 'none';
  successEl.style.display = 'none';

  const email = document.getElementById('forgot-email').value.trim();
  btn.disabled = true;
  btn.textContent = 'Enviando...';

  try {
    const { message } = await AgroAPI.forgotPassword(email);
    successEl.textContent = message;
    successEl.style.display = 'block';
    document.getElementById('form-forgot').reset();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enviar link de recuperación';
  }
});

if (AgroAPI.getToken()) location.href = 'index.html';
