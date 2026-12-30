-- Rastreo GPS: equipos, posiciones, resumen por día, límites de fincas y cuarteles (ver docs/adr/0017).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 020.
-- Agrega tablas y columnas vacías: no cambia ningún dato ya cargado.

BEGIN;

CREATE TABLE equipos_gps (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  -- De un vehículo propio (de Máquinas) o, con nombre, del transportista de un envío
  bien_id INTEGER UNIQUE REFERENCES bienes(id) ON DELETE CASCADE,
  nombre VARCHAR(80),
  tipo VARCHAR(12) NOT NULL CHECK (tipo IN ('celular', 'rastreador')),
  -- Con esto se presenta ante Traccar: un código al azar o el IMEI
  codigo VARCHAR(15) NOT NULL UNIQUE,
  avisar VARCHAR(15) NOT NULL DEFAULT 'fuera_horario' CHECK (avisar IN ('siempre', 'fuera_horario', 'nunca')),
  ultimo_momento TIMESTAMPTZ,
  latitud DOUBLE PRECISION,
  longitud DOUBLE PRECISION,
  velocidad REAL,
  bateria SMALLINT CHECK (bateria BETWEEN 0 AND 100),
  -- Puntos seguidos fuera de la finca: con dos se considera que salió
  puntos_afuera SMALLINT NOT NULL DEFAULT 0,
  salio_en TIMESTAMPTZ,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((bien_id IS NULL) = (nombre IS NOT NULL))
);

CREATE INDEX idx_equipos_gps_productor ON equipos_gps(productor_id);

-- Se borran a los 90 días. La clave evita guardar dos veces el mismo punto.
CREATE TABLE posiciones_gps (
  equipo_id INTEGER NOT NULL REFERENCES equipos_gps(id) ON DELETE CASCADE,
  momento TIMESTAMPTZ NOT NULL,
  latitud DOUBLE PRECISION NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud DOUBLE PRECISION NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  -- Metros de error, si el equipo lo informa
  error_m REAL,
  PRIMARY KEY (equipo_id, momento)
);

CREATE INDEX idx_posiciones_gps_momento ON posiciones_gps(momento);

-- Resumen de cada día. Queda aunque se borren los puntos.
CREATE TABLE dias_gps (
  equipo_id INTEGER NOT NULL REFERENCES equipos_gps(id) ON DELETE CASCADE,
  dia DATE NOT NULL,
  km NUMERIC(8,2) NOT NULL DEFAULT 0,
  minutos NUMERIC(6,1) NOT NULL DEFAULT 0,
  minutos_sin_senal NUMERIC(6,1) NOT NULL DEFAULT 0,
  -- Llegaron puntos nuevos: se vuelve a calcular la próxima vez que se consulte
  pendiente BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (equipo_id, dia)
);

CREATE TABLE dia_gps_lotes (
  equipo_id INTEGER NOT NULL,
  dia DATE NOT NULL,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  minutos NUMERIC(6,1) NOT NULL,
  PRIMARY KEY (equipo_id, dia, lote_id),
  FOREIGN KEY (equipo_id, dia) REFERENCES dias_gps(equipo_id, dia) ON DELETE CASCADE
);

CREATE INDEX idx_dia_gps_lotes_lote ON dia_gps_lotes(lote_id);

-- Horario de trabajo: afuera de él, una salida se avisa.
CREATE TABLE config_gps (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  desde TIME NOT NULL DEFAULT '07:00',
  hasta TIME NOT NULL DEFAULT '20:00',
  domingos BOOLEAN NOT NULL DEFAULT false,
  CHECK (desde < hasta)
);

-- Esquinas en orden: [[latitud, longitud], ...]
ALTER TABLE fincas ADD COLUMN limite JSONB;
ALTER TABLE lotes ADD COLUMN limite JSONB;
-- Seguimiento de un envío, desde que sale hasta que llega
ALTER TABLE envios ADD COLUMN equipo_gps_id INTEGER REFERENCES equipos_gps(id) ON DELETE SET NULL;
ALTER TABLE envios ADD COLUMN gps_salida TIMESTAMPTZ;
ALTER TABLE envios ADD COLUMN gps_llegada TIMESTAMPTZ;
ALTER TABLE envios ADD COLUMN gps_km NUMERIC(8,2);
CREATE INDEX idx_envios_equipo_gps ON envios(equipo_gps_id);

ALTER TABLE equipos_gps ENABLE ROW LEVEL SECURITY;
ALTER TABLE posiciones_gps ENABLE ROW LEVEL SECURITY;
ALTER TABLE dias_gps ENABLE ROW LEVEL SECURITY;
ALTER TABLE dia_gps_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE config_gps ENABLE ROW LEVEL SECURITY;

COMMIT;
