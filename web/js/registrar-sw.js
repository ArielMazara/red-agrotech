// Registra el service worker y recarga la página cuando se activa una versión nueva.
if ('serviceWorker' in navigator) {
  let recargando = false;
  const recargar = () => {
    if (recargando) return;
    recargando = true;
    window.location.reload();
  };

  navigator.serviceWorker
    .register('sw.js')
    .then(registro => {
      registro.addEventListener('updatefound', () => {
        const nuevo = registro.installing;
        nuevo.addEventListener('statechange', () => {
          if (nuevo.state === 'activated' && navigator.serviceWorker.controller) recargar();
        });
      });
    })
    .catch(err => console.error('No se pudo registrar el service worker:', err));
  navigator.serviceWorker.addEventListener('controllerchange', recargar);
}
