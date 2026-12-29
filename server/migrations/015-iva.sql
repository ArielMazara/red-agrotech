-- Módulo IVA: comprobantes con sus alícuotas, retenciones y cierre mensual (ver docs/adr/0010).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 014.
-- Solo agrega tablas y columnas: no cambia los montos de los gastos ni de los ingresos ya cargados.

BEGIN;

-- Datos fiscales del productor y saldos con los que arranca en AgroTech.
CREATE TABLE config_fiscal (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  cuit VARCHAR(11) NOT NULL,
  razon_social VARCHAR(120) NOT NULL,
  condicion VARCHAR(25) NOT NULL CHECK (condicion IN ('responsable_inscripto', 'monotributo', 'exento')),
  -- Opción de pago anual para actividad exclusivamente agropecuaria: el libro sigue siendo mensual.
  pago_anual BOOLEAN NOT NULL DEFAULT false,
  periodo_inicial CHAR(7) NOT NULL CHECK (periodo_inicial ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  saldo_tecnico_inicial NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (saldo_tecnico_inicial >= 0),
  saldo_libre_inicial NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (saldo_libre_inicial >= 0),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una fila por factura o nota. FA = factura A, NC = nota de crédito, ND = nota de débito.
CREATE TABLE comprobantes (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  operacion VARCHAR(10) NOT NULL CHECK (operacion IN ('compra', 'venta')),
  tipo VARCHAR(3) NOT NULL CHECK (tipo IN ('FA', 'FB', 'FC', 'NCA', 'NCB', 'NCC', 'NDA', 'NDB', 'NDC')),
  punto_venta INTEGER NOT NULL CHECK (punto_venta BETWEEN 1 AND 99999),
  numero INTEGER NOT NULL CHECK (numero BETWEEN 1 AND 99999999),
  fecha DATE NOT NULL,
  -- Mes en que se registra: puede ser posterior al de la fecha.
  periodo CHAR(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  -- Vacío solo en ventas a consumidor final (factura B)
  cuit VARCHAR(11),
  razon_social VARCHAR(120) NOT NULL,
  detalle VARCHAR(120) NOT NULL,
  no_gravado NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (no_gravado >= 0),
  percepcion_iva NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (percepcion_iva >= 0),
  otros_tributos NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (otros_tributos >= 0),
  total NUMERIC(14,2) NOT NULL CHECK (total > 0),
  -- Un comprobante cargado no se borra: se anula.
  anulado_en TIMESTAMPTZ,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_comprobantes_periodo ON comprobantes(productor_id, periodo, operacion);
-- El mismo comprobante no se carga dos veces. En ventas la numeración es propia: el CUIT no cuenta.
CREATE UNIQUE INDEX idx_comprobantes_unico ON comprobantes
  (productor_id, operacion, tipo, punto_venta, numero, (CASE WHEN operacion = 'compra' THEN cuit ELSE '' END))
  WHERE anulado_en IS NULL;

CREATE TABLE comprobante_alicuotas (
  id SERIAL PRIMARY KEY,
  comprobante_id INTEGER NOT NULL REFERENCES comprobantes(id) ON DELETE CASCADE,
  alicuota NUMERIC(4,1) NOT NULL CHECK (alicuota IN (0, 2.5, 5, 10.5, 21, 27)),
  neto NUMERIC(14,2) NOT NULL CHECK (neto > 0),
  iva NUMERIC(14,2) NOT NULL CHECK (iva >= 0),
  -- Lo que entra en la posición: 0 si la compra no da crédito fiscal
  iva_computable NUMERIC(14,2) NOT NULL CHECK (iva_computable >= 0),
  UNIQUE (comprobante_id, alicuota)
);

-- Retenciones de IVA que le hicieron al productor al pagarle.
CREATE TABLE retenciones_iva (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  periodo CHAR(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  cuit VARCHAR(11) NOT NULL,
  agente VARCHAR(120) NOT NULL,
  certificado VARCHAR(40) NOT NULL,
  importe NUMERIC(14,2) NOT NULL CHECK (importe > 0),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (productor_id, cuit, certificado)
);

CREATE INDEX idx_retenciones_iva_periodo ON retenciones_iva(productor_id, periodo);

-- Una fila por mes cerrado, con la posición tal como quedó al cerrar.
CREATE TABLE periodos_iva (
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  periodo CHAR(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  debito NUMERIC(14,2) NOT NULL,
  credito NUMERIC(14,2) NOT NULL,
  percepciones NUMERIC(14,2) NOT NULL,
  retenciones NUMERIC(14,2) NOT NULL,
  saldo_tecnico_anterior NUMERIC(14,2) NOT NULL,
  saldo_libre_anterior NUMERIC(14,2) NOT NULL,
  a_pagar NUMERIC(14,2) NOT NULL,
  saldo_tecnico NUMERIC(14,2) NOT NULL,
  saldo_libre NUMERIC(14,2) NOT NULL,
  cerrado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (productor_id, periodo)
);

-- Una factura puede repartirse en varios cuarteles: un comprobante, varios gastos.
ALTER TABLE gastos ADD COLUMN comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE SET NULL;
ALTER TABLE gastos ADD COLUMN creado_por_comprobante BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ingresos ADD COLUMN comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE SET NULL;
CREATE INDEX idx_gastos_comprobante ON gastos(comprobante_id);
CREATE INDEX idx_ingresos_comprobante ON ingresos(comprobante_id);

ALTER TABLE config_fiscal ENABLE ROW LEVEL SECURITY;
ALTER TABLE comprobantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE comprobante_alicuotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE retenciones_iva ENABLE ROW LEVEL SECURITY;
ALTER TABLE periodos_iva ENABLE ROW LEVEL SECURITY;

COMMIT;
