// Las llama el onclick del HTML.
/* exported switchTab */

function switchTab(n) {
  document.querySelectorAll('.login-tabs .tab-pill').forEach((t, i) => t.classList.toggle('active', i === n));
  document.querySelectorAll('.panel').forEach((p, i) => p.classList.toggle('active', i === n));
  document.getElementById('login-error').style.display = 'none';
}

function mostrarError(msg) {
  const el = document.getElementById('login-error');
  el.textContent = msg;
  el.style.display = 'block';
}

document.getElementById('form-login').addEventListener('submit', async function (e) {
  e.preventDefault();
  try {
    const { token, productor } = await AgroAPI.login({
      email: document.getElementById('login-email').value.trim(),
      password: document.getElementById('login-password').value
    });
    AgroAPI.setSesion(token, productor);
    location.href = 'index.html';
  } catch (err) {
    mostrarError(err.message);
  }
});

document.getElementById('form-register').addEventListener('submit', async function (e) {
  e.preventDefault();
  try {
    const { token, productor } = await AgroAPI.register({
      nombre: document.getElementById('reg-nombre').value.trim(),
      email: document.getElementById('reg-email').value.trim(),
      password: document.getElementById('reg-password').value,
      telefono: document.getElementById('reg-telefono').value.trim() || undefined,
      zona: document.getElementById('reg-zona').value
    });
    AgroAPI.setSesion(token, productor);
    location.href = 'index.html';
  } catch (err) {
    mostrarError(err.message);
  }
});

if (AgroAPI.getToken()) location.href = 'index.html';
