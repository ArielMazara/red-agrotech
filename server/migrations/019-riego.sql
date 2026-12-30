-- Riego por pozo: riegos, tarifa de la luz, facturas repartidas y mediciones (ver docs/adr/0015).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 018.
-- Agrega tablas y columnas vacías: no cambia ningún dato ya cargado.

BEGIN;

CREATE TABLE pozos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  finca_id INTEGER NOT NULL REFERENCES fincas(id) ON DELETE CASCADE,
  -- La bomba está en Máquinas: de ahí salen el service, los repuestos y los avisos
  bien_id INTEGER REFERENCES bienes(id) ON DELETE SET NULL,
  nombre VARCHAR(80) NOT NULL,
  -- Lo que toma la bomba de la red, no la potencia de la chapa
  kw NUMERIC(8,2) NOT NULL CHECK (kw > 0),
  caudal NUMERIC(8,2) CHECK (caudal > 0),
  perforacion VARCHAR(40),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Precio de la luz por horario. La hora cara va de alta_desde a alta_hasta; el resto es barata.
CREATE TABLE tarifas_riego (
  id SERIAL PRIMARY KEY,
  pozo_id INTEGER NOT NULL REFERENCES pozos(id) ON DELETE CASCADE,
  desde DATE NOT NULL,
  precio_alta NUMERIC(12,4) NOT NULL CHECK (precio_alta > 0),
  precio_baja NUMERIC(12,4) NOT NULL CHECK (precio_baja > 0),
  alta_desde SMALLINT NOT NULL,
  alta_hasta SMALLINT NOT NULL,
  UNIQUE (pozo_id, desde),
  CHECK (alta_desde >= 0 AND alta_desde < alta_hasta AND alta_hasta <= 24)
);

CREATE TABLE riegos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  pozo_id INTEGER NOT NULL REFERENCES pozos(id) ON DELETE CASCADE,
  inicio TIMESTAMPTZ NOT NULL,
  -- Vacío: la bomba está andando
  fin TIMESTAMPTZ,
  lectura_inicial NUMERIC(12,2) CHECK (lectura_inicial >= 0),
  lectura_final NUMERIC(12,2),
  -- Los del pozo en ese momento: cambiar la bomba no cambia lo ya facturado
  kw NUMERIC(8,2) NOT NULL,
  caudal NUMERIC(8,2),
  notas VARCHAR(300),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (fin > inicio),
  CHECK (lectura_final > lectura_inicial)
);

CREATE INDEX idx_riegos_inicio ON riegos(productor_id, inicio);
CREATE INDEX idx_riegos_pozo ON riegos(pozo_id, inicio);
CREATE UNIQUE INDEX idx_riegos_en_curso ON riegos(pozo_id) WHERE fin IS NULL;

CREATE TABLE riego_lotes (
  riego_id INTEGER NOT NULL REFERENCES riegos(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  superficie NUMERIC(10,2),
  PRIMARY KEY (riego_id, lote_id)
);

CREATE INDEX idx_riego_lotes_lote ON riego_lotes(lote_id);

CREATE TABLE facturas_luz (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  pozo_id INTEGER NOT NULL REFERENCES pozos(id) ON DELETE CASCADE,
  desde DATE NOT NULL,
  hasta DATE NOT NULL,
  kwh NUMERIC(12,2) NOT NULL CHECK (kwh > 0),
  total NUMERIC(14,2) NOT NULL CHECK (total > 0),
  comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE SET NULL,
  -- Si creó sus gastos se borran con ella; si se unió a gastos ya cargados, quedan
  creo_gastos BOOLEAN NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (desde <= hasta)
);

CREATE INDEX idx_facturas_luz_pozo ON facturas_luz(pozo_id, desde);
CREATE INDEX idx_facturas_luz_comprobante ON facturas_luz(comprobante_id);

-- Cuánto le tocó a cada cuartel. Se guarda: corregir una tarifa no cambia una factura ya repartida.
CREATE TABLE factura_luz_lotes (
  factura_id INTEGER NOT NULL REFERENCES facturas_luz(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  monto NUMERIC(14,2) NOT NULL,
  PRIMARY KEY (factura_id, lote_id)
);

CREATE INDEX idx_factura_luz_lotes_lote ON factura_luz_lotes(lote_id);

CREATE TABLE mediciones_pozo (
  id SERIAL PRIMARY KEY,
  pozo_id INTEGER NOT NULL REFERENCES pozos(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  -- Metros hasta el agua, con la bomba parada y andando
  nivel_parada NUMERIC(8,2) CHECK (nivel_parada >= 0),
  nivel_andando NUMERIC(8,2) CHECK (nivel_andando >= 0),
  caudal NUMERIC(8,2) CHECK (caudal > 0),
  amperes NUMERIC(8,2) CHECK (amperes > 0),
  CHECK (num_nonnulls(nivel_parada, nivel_andando, caudal, amperes) > 0)
);

CREATE INDEX idx_mediciones_pozo ON mediciones_pozo(pozo_id, fecha);

ALTER TABLE bienes ADD COLUMN service_cada_horas INTEGER CHECK (service_cada_horas BETWEEN 1 AND 100000);
-- Ya se avisó que se acerca el service por horas; vuelve a false cuando se hace.
ALTER TABLE bienes ADD COLUMN aviso_horas BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE gastos ADD COLUMN factura_luz_id INTEGER REFERENCES facturas_luz(id) ON DELETE SET NULL;
ALTER TABLE cuaderno_campo ADD COLUMN riego_id INTEGER REFERENCES riegos(id) ON DELETE CASCADE;
CREATE INDEX idx_gastos_factura_luz ON gastos(factura_luz_id);
CREATE INDEX idx_cuaderno_riego ON cuaderno_campo(riego_id);

ALTER TABLE pozos ENABLE ROW LEVEL SECURITY;
ALTER TABLE tarifas_riego ENABLE ROW LEVEL SECURITY;
ALTER TABLE riegos ENABLE ROW LEVEL SECURITY;
ALTER TABLE riego_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE facturas_luz ENABLE ROW LEVEL SECURITY;
ALTER TABLE factura_luz_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE mediciones_pozo ENABLE ROW LEVEL SECURITY;

COMMIT;
