const { notificarSistemaN8N, notificarN8N } = require('../src/services/n8n');
const db = require('../src/db');

const CLAVE = 'clave-de-prueba';
const VARIABLES = ['N8N_SYSTEM_WEBHOOK_URL', 'N8N_DEFAULT_WEBHOOK_URL', 'N8N_CLAVE_WEBHOOK'];
const fetchOriginal = global.fetch;
let pedidos;

beforeEach(() => {
  pedidos = [];
  global.fetch = jest.fn(async (url, opciones) => {
    pedidos.push({ url, ...opciones });
    return { ok: true, status: 200 };
  });
  process.env.N8N_SYSTEM_WEBHOOK_URL = 'https://n8n.propio.example/webhook/sistema';
  process.env.N8N_CLAVE_WEBHOOK = CLAVE;
});

afterEach(() => {
  global.fetch = fetchOriginal;
  VARIABLES.forEach(v => delete process.env[v]);
  jest.restoreAllMocks();
});

afterAll(() => db.pool.end());

async function avisarA(webhook) {
  const { rows } = await db.query(
    `INSERT INTO productores (nombre, email, password_hash, email_verificado)
     VALUES ('Prueba', $1, 'x', true) RETURNING id`,
    [`n8n-${Date.now()}-${Math.random()}@test.example`]
  );
  await db.query('INSERT INTO config_n8n (productor_id, webhook_url, habilitado) VALUES ($1, $2, true)', [
    rows[0].id,
    webhook
  ]);
  return notificarN8N(rows[0].id, 'gasto', {});
}

describe('clave de los webhooks de N8N', () => {
  test('los avisos del sistema llevan la clave y no siguen redirecciones', async () => {
    await notificarSistemaN8N('verificar_email', {});
    expect(pedidos[0].headers['X-AgroTech-Clave']).toBe(CLAVE);
    expect(pedidos[0].redirect).toBe('error');
  });

  test('el aviso de un productor lleva la clave si va al N8N propio', async () => {
    await avisarA('https://n8n.propio.example/webhook/unificado');
    expect(pedidos[0].headers['X-AgroTech-Clave']).toBe(CLAVE);
  });

  test.each([
    'https://otro.example/webhook/unificado',
    'https://n8n.propio.example.malo.example/webhook',
    'https://n8n.propio.example@malo.example/webhook',
    'http://n8n.propio.example/webhook'
  ])('nunca manda la clave a otra dirección: %s', async webhook => {
    await avisarA(webhook);
    expect(pedidos).toHaveLength(1);
    expect(JSON.stringify(pedidos)).not.toContain(CLAVE);
  });

  test('sin la variable, avisa igual y sin clave', async () => {
    delete process.env.N8N_CLAVE_WEBHOOK;
    expect(await notificarSistemaN8N('verificar_email', {})).toEqual({ success: true, status: 200 });
    expect(pedidos[0].headers).toEqual({ 'Content-Type': 'application/json' });
  });

  test('si N8N rechaza la clave, lo informa sin mostrarla', async () => {
    global.fetch = async () => ({ ok: false, status: 403 });
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await notificarSistemaN8N('verificar_email', {})).toEqual({ success: false, status: 403 });
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls.join()).not.toContain(CLAVE);
  });
});
