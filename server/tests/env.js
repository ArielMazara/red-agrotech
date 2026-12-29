// Variables de entorno para los tests (se cargan antes de requerir la app).
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-tests';
delete process.env.N8N_DEFAULT_WEBHOOK_URL;
delete process.env.N8N_CLAVE_WEBHOOK;
process.env.ARCA_CLAVE_CIFRADO = 'clave-de-cifrado-solo-para-los-tests';
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SECRET_KEY;
