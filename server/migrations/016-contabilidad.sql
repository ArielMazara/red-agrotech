-- Contabilidad: plan de cuentas, asientos y cierre mensual (ver docs/adr/0012).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 015.
-- Solo agrega tablas, columnas y controles: no cambia ningún monto ni movimiento ya cargado.

BEGIN;

-- Plan de cuentas. El primer número del código dice el grupo: 1 activo, 2 pasivo, 3 patrimonio,
-- 4 ingresos, 5 egresos. `funcion` marca las cuentas que usa la app para armar los asientos.
CREATE TABLE cuentas (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  codigo VARCHAR(5) NOT NULL CHECK (codigo ~ '^[1-5]\.\d{2,3}$'),
  nombre VARCHAR(60) NOT NULL,
  funcion VARCHAR(20),
  activa BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (productor_id, codigo),
  UNIQUE (productor_id, funcion)
);

-- Qué palabra del concepto manda un gasto a qué cuenta (en minúscula y sin tildes).
CREATE TABLE reglas_cuenta (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  palabra VARCHAR(40) NOT NULL,
  cuenta_id INTEGER NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
  UNIQUE (productor_id, palabra)
);

CREATE TABLE config_contable (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  periodo_inicial CHAR(7) NOT NULL CHECK (periodo_inicial ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  -- De dónde sale la plata de un gasto que no dice cómo se pagó.
  medio_habitual VARCHAR(10) NOT NULL DEFAULT 'banco' CHECK (medio_habitual IN ('banco', 'efectivo'))
);

-- Con el mes abierto solo están los asientos manuales, sin número. Al cerrarlo se guardan todos.
CREATE TABLE asientos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  periodo CHAR(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  fecha DATE NOT NULL CHECK (to_char(fecha, 'YYYY-MM') = periodo),
  numero INTEGER,
  detalle VARCHAR(250) NOT NULL,
  -- manual, comprobante, gasto, pago, ingreso, cheque, retencion, inversion, venta_inversion o iva
  origen VARCHAR(20) NOT NULL,
  origen_id INTEGER,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (productor_id, numero)
);
CREATE INDEX idx_asientos_periodo ON asientos(productor_id, periodo);

CREATE TABLE lineas_asiento (
  id SERIAL PRIMARY KEY,
  asiento_id INTEGER NOT NULL REFERENCES asientos(id) ON DELETE CASCADE,
  -- Se controla al final de la transacción: al borrar la cuenta del productor caen juntas.
  cuenta_id INTEGER NOT NULL REFERENCES cuentas(id) DEFERRABLE INITIALLY DEFERRED,
  lote_id INTEGER REFERENCES lotes(id) ON DELETE SET NULL,
  debe NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (debe >= 0),
  haber NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (haber >= 0),
  CHECK ((debe > 0) <> (haber > 0))
);
CREATE INDEX idx_lineas_asiento ON lineas_asiento(asiento_id);

CREATE TABLE periodos_contables (
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  periodo CHAR(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  cerrado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (productor_id, periodo)
);

-- Lo que pide un asiento y los movimientos no guardaban. Todo opcional: lo ya cargado sigue igual.
ALTER TABLE gastos ADD COLUMN medio_pago VARCHAR(10) CHECK (medio_pago IN ('banco', 'efectivo'));
-- Día en que se pagó un gasto que estaba programado (`fecha` es el vencimiento).
ALTER TABLE gastos ADD COLUMN pagado_en DATE;
ALTER TABLE gastos ADD COLUMN cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL;
ALTER TABLE ingresos ADD COLUMN fecha DATE;
ALTER TABLE ingresos ADD COLUMN cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL;
ALTER TABLE comprobantes ADD COLUMN cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL;
ALTER TABLE cheques_cartera ADD COLUMN cobrado_en DATE;

-- ---------- Fechas contables ----------
CREATE FUNCTION fecha_local(t TIMESTAMPTZ) RETURNS DATE LANGUAGE sql STABLE AS
$$ SELECT (t AT TIME ZONE 'America/Argentina/Mendoza')::date $$;

-- Un gasto programado es una deuda desde que se carga; uno pagado, un gasto de su fecha.
CREATE FUNCTION fecha_del_gasto(estado TEXT, fecha DATE, pagado_en DATE, creado_en TIMESTAMPTZ)
RETURNS DATE LANGUAGE sql STABLE AS
$$ SELECT CASE WHEN estado = 'programado' OR pagado_en IS NOT NULL THEN fecha_local(creado_en)
               ELSE COALESCE(fecha, fecha_local(creado_en)) END $$;

-- ---------- Un mes contable cerrado no cambia ----------
-- La plata se escribe desde varias rutas (gastos, stock, cosecha, máquinas, comprobantes...). El control
-- va en la base para que ninguna, ni las que vengan, pueda cambiar un mes cerrado.
-- Devuelve qué aporta una fila a cada fecha; si en un mes cerrado cambia, el cambio se rechaza.
CREATE FUNCTION aporte_contable(tabla TEXT, f JSONB)
RETURNS TABLE (dia DATE, aporte JSONB) LANGUAGE plpgsql STABLE AS $$
DECLARE
  creado DATE := fecha_local((f->>'creado_en')::timestamptz);
  a_plazo BOOLEAN;
BEGIN
  IF tabla = 'gastos' THEN
    a_plazo := f->>'estado' = 'programado' OR f->>'pagado_en' IS NOT NULL;
    IF f->>'comprobante_id' IS NULL THEN
      RETURN QUERY SELECT
        fecha_del_gasto(f->>'estado', (f->>'fecha')::date, (f->>'pagado_en')::date, (f->>'creado_en')::timestamptz),
        jsonb_build_array('gasto', f->'lote_id', f->'concepto', f->'monto', f->'cuenta_id',
                          CASE WHEN a_plazo THEN '"a plazo"'::jsonb ELSE f->'medio_pago' END);
    END IF;
    IF f->>'estado' = 'pagado' AND (a_plazo OR f->>'comprobante_id' IS NOT NULL) THEN
      RETURN QUERY SELECT COALESCE((f->>'pagado_en')::date, (f->>'fecha')::date, creado),
        jsonb_build_array('pago', f->'concepto', f->'monto', f->'medio_pago', f->'comprobante_id');
    END IF;
  ELSIF tabla = 'ingresos' THEN
    RETURN QUERY SELECT COALESCE((f->>'fecha')::date, creado), f - 'fecha_cobro';
  ELSIF tabla = 'cheques_cartera' THEN
    IF f->>'estado' = 'cobrado' AND f->>'ingreso_id' IS NOT NULL THEN
      RETURN QUERY SELECT COALESCE((f->>'cobrado_en')::date, (f->>'fecha_cobro')::date), f->'monto';
    END IF;
  ELSIF tabla = 'inversiones' THEN
    RETURN QUERY SELECT fecha_local((f->>'fecha')::timestamptz), jsonb_build_array(f->'ticker', f->'monto');
    IF f->>'estado' = 'vendida' THEN
      RETURN QUERY SELECT fecha_local((f->>'fecha_venta')::timestamptz),
        jsonb_build_array(f->'ticker', f->'monto', f->'monto_venta');
    END IF;
  END IF;
END $$;

CREATE FUNCTION proteger_mes_cerrado() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  antes JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  despues JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  dueno INTEGER := COALESCE(despues, antes)->>'productor_id';
  mes TEXT;
BEGIN
  -- Espera si justo se está cerrando un mes. Si el productor ya no está, se está borrando su cuenta.
  PERFORM 1 FROM productores WHERE id = dueno FOR KEY SHARE;
  IF FOUND AND EXISTS (SELECT 1 FROM periodos_contables WHERE productor_id = dueno) THEN
    WITH viejo AS (SELECT * FROM aporte_contable(TG_TABLE_NAME, antes) WHERE antes IS NOT NULL),
         nuevo AS (SELECT * FROM aporte_contable(TG_TABLE_NAME, despues) WHERE despues IS NOT NULL),
         cambios AS ((SELECT * FROM viejo EXCEPT SELECT * FROM nuevo) UNION ALL
                     (SELECT * FROM nuevo EXCEPT SELECT * FROM viejo))
    SELECT p.periodo INTO mes FROM cambios c
    JOIN periodos_contables p ON p.productor_id = dueno AND p.periodo = to_char(c.dia, 'YYYY-MM') LIMIT 1;
    IF mes IS NOT NULL THEN
      RAISE EXCEPTION 'El mes contable % está cerrado: reabrilo en Contabilidad o cargá un asiento de ajuste', mes
        USING ERRCODE = 'AG001';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON gastos
  FOR EACH ROW EXECUTE FUNCTION proteger_mes_cerrado();
CREATE TRIGGER mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON ingresos
  FOR EACH ROW EXECUTE FUNCTION proteger_mes_cerrado();
CREATE TRIGGER mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON cheques_cartera
  FOR EACH ROW EXECUTE FUNCTION proteger_mes_cerrado();
CREATE TRIGGER mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON inversiones
  FOR EACH ROW EXECUTE FUNCTION proteger_mes_cerrado();

ALTER TABLE cuentas ENABLE ROW LEVEL SECURITY;
ALTER TABLE reglas_cuenta ENABLE ROW LEVEL SECURITY;
ALTER TABLE config_contable ENABLE ROW LEVEL SECURITY;
ALTER TABLE asientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lineas_asiento ENABLE ROW LEVEL SECURITY;
ALTER TABLE periodos_contables ENABLE ROW LEVEL SECURITY;

COMMIT;
