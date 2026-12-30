-- Control de combustible: cargas por vehículo, con su consumo y su costo (ver docs/adr/0016).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 019.
-- Agrega tablas y columnas vacías: no cambia ningún dato ya cargado.

BEGIN;

CREATE TABLE cargas_combustible (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  bien_id INTEGER NOT NULL REFERENCES bienes(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  litros NUMERIC(10,2) NOT NULL CHECK (litros > 0),
  -- Del tanque de la finca (un insumo del stock) o de una estación de servicio, con lo que se pagó
  insumo_id INTEGER REFERENCES insumos(id) ON DELETE CASCADE,
  importe NUMERIC(14,2) CHECK (importe > 0),
  -- Horómetro o cuentakilómetros. Con el GPS, la lectura va a poder venir de ahí.
  lectura NUMERIC(12,1) CHECK (lectura >= 0),
  origen_lectura VARCHAR(10) NOT NULL DEFAULT 'tablero' CHECK (origen_lectura IN ('tablero', 'gps')),
  lleno BOOLEAN NOT NULL DEFAULT true,
  -- Se cambió el horómetro: la lectura vuelve a empezar
  reinicia BOOLEAN NOT NULL DEFAULT false,
  cargada_por VARCHAR(10) NOT NULL DEFAULT 'productor' CHECK (cargada_por IN ('productor', 'chofer')),
  -- Si creó sus gastos se borran con ella; si se unió a gastos ya cargados, quedan
  creo_gastos BOOLEAN NOT NULL DEFAULT false,
  -- Ya se avisó por N8N que su consumo es raro
  avisado BOOLEAN NOT NULL DEFAULT false,
  notas VARCHAR(300),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((insumo_id IS NULL) = (importe IS NOT NULL))
);

CREATE INDEX idx_cargas_combustible_fecha ON cargas_combustible(productor_id, fecha);
CREATE INDEX idx_cargas_combustible_bien ON cargas_combustible(bien_id, fecha);
CREATE INDEX idx_cargas_combustible_insumo ON cargas_combustible(insumo_id, fecha);

-- Dónde trabajó el vehículo desde la carga anterior, con la superficie de ese momento.
CREATE TABLE carga_combustible_lotes (
  carga_id INTEGER NOT NULL REFERENCES cargas_combustible(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  superficie NUMERIC(10,2),
  PRIMARY KEY (carga_id, lote_id)
);

CREATE INDEX idx_carga_combustible_lotes_lote ON carga_combustible_lotes(lote_id);

-- Vacío: un vehículo se mide en km y lo demás en horas.
ALTER TABLE bienes ADD COLUMN mide_uso VARCHAR(5) CHECK (mide_uso IN ('horas', 'km'));
ALTER TABLE bienes ADD COLUMN capacidad_tanque NUMERIC(8,1) CHECK (capacidad_tanque > 0);
-- Cuánto entra en el tanque de la finca
ALTER TABLE insumos ADD COLUMN capacidad NUMERIC(14,3) CHECK (capacidad > 0);
ALTER TABLE movimientos_stock ADD COLUMN carga_id INTEGER REFERENCES cargas_combustible(id) ON DELETE CASCADE;
ALTER TABLE gastos ADD COLUMN carga_combustible_id INTEGER REFERENCES cargas_combustible(id) ON DELETE SET NULL;
CREATE INDEX idx_movimientos_stock_carga ON movimientos_stock(carga_id);
CREATE INDEX idx_gastos_carga_combustible ON gastos(carga_combustible_id);

ALTER TABLE cargas_combustible ENABLE ROW LEVEL SECURITY;
ALTER TABLE carga_combustible_lotes ENABLE ROW LEVEL SECURITY;

COMMIT;
