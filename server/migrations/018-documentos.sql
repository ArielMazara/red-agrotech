-- Documentos: fotos y PDF de comprobantes, contratos y extractos (ver docs/adr/0014).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 017.
-- Solo agrega una tabla: no cambia ningún dato ya cargado.

BEGIN;

CREATE TABLE documentos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  tipo VARCHAR(12) NOT NULL
    CHECK (tipo IN ('factura', 'remito', 'dtv', 'certificado', 'contrato', 'extracto', 'otro')),
  fecha DATE NOT NULL,
  cuit VARCHAR(11),
  nombre VARCHAR(120) NOT NULL,
  detalle VARCHAR(160),
  -- El archivo está en el almacenamiento privado; acá va su nombre original y dónde quedó.
  archivo VARCHAR(160) NOT NULL,
  formato VARCHAR(20) NOT NULL
    CHECK (formato IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  tamano INTEGER NOT NULL CHECK (tamano > 0),
  huella CHAR(64) NOT NULL,
  ruta VARCHAR(80) NOT NULL UNIQUE,
  -- El movimiento al que corresponde: uno solo, o ninguno
  comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE SET NULL,
  gasto_id INTEGER REFERENCES gastos(id) ON DELETE SET NULL,
  ingreso_id INTEGER REFERENCES ingresos(id) ON DELETE SET NULL,
  envio_id INTEGER REFERENCES envios(id) ON DELETE SET NULL,
  certificacion_id INTEGER REFERENCES certificaciones(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(comprobante_id, gasto_id, ingreso_id, envio_id, certificacion_id) <= 1),
  -- El mismo archivo no se guarda dos veces
  CONSTRAINT documentos_huella UNIQUE (productor_id, huella)
);

CREATE INDEX idx_documentos_fecha ON documentos(productor_id, fecha);
CREATE INDEX idx_documentos_comprobante ON documentos(comprobante_id);
CREATE INDEX idx_documentos_gasto ON documentos(gasto_id);
CREATE INDEX idx_documentos_ingreso ON documentos(ingreso_id);
CREATE INDEX idx_documentos_envio ON documentos(envio_id);
CREATE INDEX idx_documentos_certificacion ON documentos(certificacion_id);

ALTER TABLE documentos ENABLE ROW LEVEL SECURITY;

COMMIT;
