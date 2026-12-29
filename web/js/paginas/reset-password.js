const params = new URLSearchParams(location.search);
const token = params.get('token');
const form = document.getElementById('form-reset');
const errorEl = document.getElementById('reset-error');
const successEl = document.getElementById('reset-success');

if (!token) {
  document.getElementById('reset-desc').textContent =
    'Este link no es válido. Pedí uno nuevo desde "¿Olvidaste tu contraseña?" en el login.';
  form.style.display = 'none';
}

form.addEventListener('submit', async function (e) {
  e.preventDefault();
  errorEl.style.display = 'none';
  successEl.style.display = 'none';

  const password = document.getElementById('reset-password').value;
  const confirm = document.getElementById('reset-password-confirm').value;

  if (password !== confirm) {
    errorEl.textContent = 'Las contraseñas no coinciden.';
    errorEl.style.display = 'block';
    return;
  }

  const btn = document.getElementById('reset-submit');
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    const { message } = await AgroAPI.resetPassword(token, password);
    successEl.textContent = message + ' Redirigiendo al login...';
    successEl.style.display = 'block';
    form.style.display = 'none';
    setTimeout(() => {
      location.href = 'login.html';
    }, 2000);
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.style.display = 'block';
    btn.disabled = false;
    btn.textContent = 'Guardar nueva contraseña';
  }
});

if (AgroAPI.getToken()) location.href = 'index.html';
