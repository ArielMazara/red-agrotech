# 0011. El frontend va en `web/`, con el JavaScript y los estilos fuera de los HTML

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

La raíz tenía mezcladas las pantallas, los estilos, los workflows de N8N, los documentos y la
configuración. Además, cada HTML llevaba su JavaScript adentro (unas 3.700 líneas en total), donde
ESLint y Prettier no lo revisan, y había funciones copiadas en varias pantallas: `escapeHtml` estaba
12 veces y no protegía las comillas dentro de un atributo.

## Decisión

- El frontend vive en `web/`: los HTML en su raíz (las direcciones no cambian), `css/`, `js/` para lo
  compartido y `js/paginas/` con un archivo por pantalla.
- Un HTML no lleva `<script>` ni `<style>` con código adentro.
- Lo que usan varias pantallas va una sola vez en `js/util.js`; en el servidor, en `server/src/services/`.
- Los workflows de N8N van en `n8n/`.

## Consecuencias

- El lint revisa todo el JavaScript.
- Al conectar Render, el Static Site tiene que publicar la carpeta `web` (Publish Directory).
- Es un paso previo a Vite ([0002](0002-vite-y-no-react.md)): faltan los módulos y sacar los
  `style="..."` que quedan en los HTML.
