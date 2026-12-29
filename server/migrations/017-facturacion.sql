-- Facturación electrónica con ARCA: emisor, certificados, clientes y facturas (ver docs/adr/0013).
--
-- Correr UNA vez en Supabase (SQL Editor) ANTES de desplegar el backend que la usa, después de la 016.
-- Solo agrega tablas: no cambia ningún dato ya cargado.

BEGIN;

-- Lo que lleva la factura y no está en config_fiscal (CUIT, razón social y condición).
CREATE TABLE config_facturacion (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  -- En prueba se usa el ARCA de homologación: nada tiene validez ni entra en IVA.
  ambiente VARCHAR(10) NOT NULL DEFAULT 'prueba' CHECK (ambiente IN ('prueba', 'produccion')),
  domicilio VARCHAR(160) NOT NULL,
  ingresos_brutos VARCHAR(30) NOT NULL,
  inicio_actividades DATE NOT NULL
);

-- Certificado y punto de venta, uno por ambiente. Las claves privadas y el ticket van cifrados
-- (services/cifrado.js) y nunca salen en una respuesta.
CREATE TABLE conexiones_arca (
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  ambiente VARCHAR(10) NOT NULL CHECK (ambiente IN ('prueba', 'produccion')),
  punto_venta INTEGER CHECK (punto_venta BETWEEN 1 AND 99998),
  -- El pedido espera su certificado. Hasta que llega, sigue sirviendo el certificado anterior.
  pedido TEXT,
  clave_pedido TEXT,
  certificado TEXT,
  clave_certificado TEXT,
  cuit VARCHAR(11),
  vence_en TIMESTAMPTZ,
  -- Permiso de ARCA: dura 12 horas y hay que reutilizarlo.
  ticket TEXT,
  ticket_vence TIMESTAMPTZ,
  probada_en TIMESTAMPTZ,
  PRIMARY KEY (productor_id, ambiente)
);

CREATE TABLE clientes_fiscales (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  razon_social VARCHAR(120) NOT NULL,
  -- CUIT, o DNI si es consumidor final
  documento VARCHAR(11) NOT NULL CHECK (documento ~ '^(\d{11}|\d{7,8})$'),
  condicion VARCHAR(25) NOT NULL
    CHECK (condicion IN ('responsable_inscripto', 'monotributo', 'exento', 'consumidor_final')),
  domicilio VARCHAR(160),
  -- Según ARCA: desde cierto importe hay que hacerle Factura de Crédito Electrónica.
  empresa_grande BOOLEAN NOT NULL DEFAULT false,
  activo BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (productor_id, documento),
  CHECK (length(documento) = 11 OR condicion = 'consumidor_final')
);

-- Un pedido de CAE por fila. Se guarda antes de enviarlo: si se corta la conexión, queda pendiente
-- y se le pregunta a ARCA por ese número antes de reintentar.
CREATE TABLE facturas (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  ambiente VARCHAR(10) NOT NULL CHECK (ambiente IN ('prueba', 'produccion')),
  estado VARCHAR(12) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'autorizada', 'rechazada', 'descartada')),
  tipo VARCHAR(3) NOT NULL CHECK (tipo IN ('FA', 'FB', 'NCA', 'NCB')),
  punto_venta INTEGER NOT NULL,
  numero INTEGER NOT NULL CHECK (numero BETWEEN 1 AND 99999999),
  fecha DATE NOT NULL,
  neto NUMERIC(14,2) NOT NULL CHECK (neto > 0),
  iva NUMERIC(14,2) NOT NULL CHECK (iva >= 0),
  total NUMERIC(14,2) NOT NULL CHECK (total = neto + iva),
  -- Emisor, cliente, renglones y alícuotas como quedaron al emitir: el PDF viejo no cambia.
  datos JSONB NOT NULL,
  cae VARCHAR(14),
  cae_vencimiento DATE,
  motivo VARCHAR(500),
  enviada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  envio_id INTEGER REFERENCES envios(id) ON DELETE SET NULL,
  -- La factura que corrige una nota de crédito
  asociada_id INTEGER REFERENCES facturas(id) ON DELETE CASCADE,
  comprobante_id INTEGER UNIQUE REFERENCES comprobantes(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (estado <> 'autorizada' OR (cae IS NOT NULL AND cae_vencimiento IS NOT NULL)),
  CHECK ((tipo LIKE 'NC%') = (asociada_id IS NOT NULL))
);

CREATE INDEX idx_facturas_fecha ON facturas(productor_id, ambiente, fecha);
CREATE INDEX idx_facturas_asociada ON facturas(asociada_id);
CREATE INDEX idx_facturas_envio ON facturas(envio_id);
CREATE UNIQUE INDEX idx_facturas_numero ON facturas(productor_id, ambiente, punto_venta, tipo, numero)
  WHERE estado IN ('pendiente', 'autorizada');
-- Hasta saber qué pasó con una, no se envía otra del mismo tipo.
CREATE UNIQUE INDEX idx_facturas_pendiente ON facturas(productor_id, ambiente, punto_venta, tipo)
  WHERE estado = 'pendiente';

ALTER TABLE config_facturacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE conexiones_arca ENABLE ROW LEVEL SECURITY;
ALTER TABLE clientes_fiscales ENABLE ROW LEVEL SECURITY;
ALTER TABLE facturas ENABLE ROW LEVEL SECURITY;

COMMIT;
