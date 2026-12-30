// ESLint (flat config) para todo AgroTech: backend (Node, CommonJS) y frontend (scripts del navegador).
// El formato lo resuelve Prettier; eslint-config-prettier apaga las reglas de estilo que chocarían con él.
const js = require('@eslint/js');
const globals = require('globals');
const prettier = require('eslint-config-prettier');

module.exports = [
  { ignores: ['**/node_modules/**', 'server/coverage/**', 'web/vendor/**'] },

  js.configs.recommended,

  // Backend: Node + CommonJS.
  {
    files: ['server/**/*.js', 'scripts/**/*.js', 'nube/**/*.js', 'eslint.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } }
  },
  {
    files: ['server/tests/**/*.js'],
    languageOptions: { globals: { ...globals.jest } }
  },

  // Frontend: scripts clásicos del navegador (sin módulos todavía; eso llega con Vite).
  // Cada archivo compartido deja un objeto global y lo marca con "exported"; acá se declaran para
  // los que los usan.
  {
    files: ['web/js/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } }
  },
  {
    files: ['web/js/**/*.js'],
    ignores: [
      'web/js/api.js',
      'web/js/icons.js',
      'web/js/util.js',
      'web/js/simulador.js',
      'web/js/contable.js',
      'web/js/archivos.js',
      'web/js/factura-pdf.js',
      'web/js/shared.js'
    ],
    languageOptions: {
      globals: {
        AgroAPI: 'readonly',
        AgroIcons: 'readonly',
        AgroTech: 'readonly',
        AgroSimulador: 'readonly',
        Archivos: 'readonly',
        Contable: 'readonly',
        FacturaPDF: 'readonly',
        escapeHtml: 'readonly',
        // Librerías de CDN
        Chart: 'readonly',
        JSZip: 'readonly',
        QRCode: 'readonly',
        // En web/vendor
        L: 'readonly'
      }
    }
  },
  {
    files: ['web/js/shared.js'],
    languageOptions: { globals: { AgroAPI: 'readonly', AgroIcons: 'readonly' } }
  },
  {
    files: ['web/js/factura-pdf.js'],
    languageOptions: { globals: { AgroTech: 'readonly', Contable: 'readonly', QRCode: 'readonly' } }
  },
  {
    files: ['web/sw.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker } }
  },

  {
    rules: {
      // `_` al principio marca a propósito un parámetro que no se usa (ej. el `next` de Express).
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }]
    }
  },

  prettier
];
