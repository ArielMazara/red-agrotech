// Funciones chicas que usan varias pantallas. Se carga antes que el resto de los scripts.

/* exported escapeHtml */

// Todo texto que escribió una persona pasa por acá antes de ir a un innerHTML o a un atributo.
function escapeHtml(texto) {
  return String(texto ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}
