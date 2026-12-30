-- ============================================
-- AGROTECH MVP - ESQUEMA DE BASE DE DATOS (PostgreSQL)
-- Metodología de Sistemas II - UTN FRSR 2025/2026
-- ============================================

CREATE TABLE productores (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  email VARCHAR(160) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  telefono VARCHAR(30),
  zona VARCHAR(60),
  cultivo_principal VARCHAR(60),
  reset_token_hash VARCHAR(64),
  reset_token_expira TIMESTAMPTZ,
  -- Hasta confirmar el email no se mandan avisos por email ni WhatsApp (ver migrations/001).
  email_verificado BOOLEAN NOT NULL DEFAULT false,
  verificacion_token_hash VARCHAR(64),
  verificacion_token_expira TIMESTAMPTZ,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una finca agrupa varios lotes/cuarteles. Un productor puede tener varias fincas.
CREATE TABLE fincas (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  ubicacion VARCHAR(120),
  -- Ubicación para el pronóstico del clima (ver migrations/010)
  latitud NUMERIC(8,5) CHECK (latitud BETWEEN -90 AND 90),
  longitud NUMERIC(8,5) CHECK (longitud BETWEEN -180 AND 180),
  lugar VARCHAR(120),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE lotes (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  finca_id INTEGER NOT NULL REFERENCES fincas(id) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  color VARCHAR(20) NOT NULL DEFAULT 'blue',
  area NUMERIC(8,2) NOT NULL DEFAULT 0,
  cultivo VARCHAR(80),
  riego VARCHAR(30),
  malla_antigranizo BOOLEAN NOT NULL DEFAULT false,
  terreno VARCHAR(20),
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE gastos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  concepto VARCHAR(120) NOT NULL,
  monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  estado VARCHAR(20) NOT NULL CHECK (estado IN ('pagado', 'programado')),
  fecha DATE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ingresos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  monto_neto NUMERIC(14,2),
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('contado', 'transferencia', 'fisico', 'echeq')),
  estado VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (estado IN ('normal', 'rechazado')),
  con_descuento BOOLEAN NOT NULL DEFAULT false,
  costo_financiero NUMERIC(14,2) NOT NULL DEFAULT 0,
  fecha_cobro DATE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cheques físicos/echeq pendientes de cobro (se generan al registrar un ingreso sin descuento)
CREATE TABLE cheques_cartera (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  ingreso_id INTEGER REFERENCES ingresos(id) ON DELETE SET NULL,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('fisico', 'echeq')),
  monto NUMERIC(14,2) NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (estado IN ('normal', 'descontado', 'cobrado')),
  fecha_cobro DATE NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE inversiones (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  ticker VARCHAR(20) NOT NULL,
  monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
  estado VARCHAR(20) NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'vendida')),
  monto_venta NUMERIC(14,2),
  fecha_venta TIMESTAMPTZ
);

CREATE TABLE historial_eventos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  tipo VARCHAR(40) NOT NULL,
  datos JSONB NOT NULL DEFAULT '{}',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE config_n8n (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  webhook_url TEXT,
  habilitado BOOLEAN NOT NULL DEFAULT false,
  whatsapp_telefono VARCHAR(20),
  whatsapp_apikey VARCHAR(20),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Red de Productores: alertas colaborativas (plagas, clima, precios)
CREATE TABLE alertas_red (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('plaga', 'clima', 'precio', 'maquinaria', 'otro')),
  zona VARCHAR(60) NOT NULL,
  cultivo VARCHAR(40),
  descripcion TEXT NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'resuelta')),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Red de Productores: ofertas de trueque (maquinaria / mano de obra / insumos)
CREATE TABLE trueques (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('maquinaria', 'mano_obra', 'insumo')),
  titulo VARCHAR(160) NOT NULL,
  descripcion TEXT,
  zona VARCHAR(60) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Envíos de materia prima a la fábrica o la bodega (ver migrations/002). El DTV-e se emite en
-- ARCA: acá solo se guarda su número y vencimiento. Un envío nunca se borra: se anula.
CREATE TABLE envios (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  producto VARCHAR(60),
  kg NUMERIC(10,2) NOT NULL CHECK (kg > 0),
  bins INTEGER NOT NULL DEFAULT 0 CHECK (bins >= 0),
  destino_nombre VARCHAR(120) NOT NULL,
  destino_cuit VARCHAR(11),
  transportista_nombre VARCHAR(120),
  transportista_cuit VARCHAR(11),
  chofer VARCHAR(120),
  patente_camion VARCHAR(7),
  patente_acoplado VARCHAR(7),
  observaciones VARCHAR(500),
  estado VARCHAR(20) NOT NULL DEFAULT 'cargado'
    CHECK (estado IN ('cargado', 'dtv_registrado', 'entregado', 'anulado')),
  dtv_numero VARCHAR(40),
  dtv_vencimiento DATE,
  kg_balanza NUMERIC(10,2) CHECK (kg_balanza > 0),
  entregado_en TIMESTAMPTZ,
  anulado_motivo VARCHAR(200),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Remito R por autoimpresor (ver migrations/003). Sin talonario con CAI, el módulo está apagado.
CREATE TABLE talonarios_remito (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  punto_venta INTEGER NOT NULL CHECK (punto_venta BETWEEN 1 AND 99999),
  numero_desde INTEGER NOT NULL CHECK (numero_desde BETWEEN 1 AND 99999999),
  numero_hasta INTEGER NOT NULL CHECK (numero_hasta BETWEEN 1 AND 99999999),
  cai VARCHAR(14) NOT NULL CHECK (cai ~ '^[0-9]{14}$'),
  cai_vencimiento DATE NOT NULL,
  emisor_razon_social VARCHAR(120) NOT NULL,
  emisor_cuit VARCHAR(11) NOT NULL,
  emisor_domicilio VARCHAR(160) NOT NULL,
  emisor_condicion_iva VARCHAR(30) NOT NULL,
  emisor_iibb VARCHAR(30),
  emisor_inicio_actividades DATE,
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (numero_hasta >= numero_desde)
);

-- Un solo talonario activo por productor: al cargar un CAI nuevo, el anterior se desactiva.
CREATE UNIQUE INDEX idx_talonario_activo ON talonarios_remito(productor_id) WHERE activo;

CREATE TABLE remitos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  talonario_id INTEGER NOT NULL REFERENCES talonarios_remito(id) ON DELETE CASCADE,
  envio_id INTEGER NOT NULL REFERENCES envios(id) ON DELETE CASCADE,
  punto_venta INTEGER NOT NULL,
  numero INTEGER NOT NULL,
  fecha DATE NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'emitido' CHECK (estado IN ('emitido', 'anulado')),
  -- Copia de los datos tal como se imprimieron (emisor, destino, transporte, detalle y CAI).
  datos JSONB NOT NULL,
  anulado_motivo VARCHAR(200),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Un número nunca se repite en el mismo punto de venta, aunque se cargue otra vez el mismo CAI.
  UNIQUE (productor_id, punto_venta, numero)
);

-- Un envío tiene a lo sumo un remito vigente (los anulados quedan como registro).
CREATE UNIQUE INDEX idx_remito_vigente_envio ON remitos(envio_id) WHERE estado = 'emitido';
CREATE INDEX idx_remitos_productor ON remitos(productor_id, numero DESC);

-- Venta del producto elaborado (ver migrations/004).
-- Página pública del productor. Nada de lo financiero se publica: solo lo que se carga acá.
CREATE TABLE vitrinas (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  slug VARCHAR(60) UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre_publico VARCHAR(120) NOT NULL,
  descripcion VARCHAR(500),
  zona VARCHAR(60),
  whatsapp VARCHAR(30),
  email VARCHAR(160),
  publicada BOOLEAN NOT NULL DEFAULT false,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Producto terminado por lote. El código va en el QR de la etiqueta.
CREATE TABLE productos_vitrina (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  codigo VARCHAR(12) UNIQUE NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  descripcion VARCHAR(500),
  presentacion VARCHAR(80),
  cantidad_disponible INTEGER CHECK (cantidad_disponible >= 0),
  unidad_venta VARCHAR(40),
  precio NUMERIC(14,2) CHECK (precio > 0),
  lote VARCHAR(40),
  fecha_elaboracion DATE,
  fecha_vencimiento DATE,
  lote_id INTEGER REFERENCES lotes(id) ON DELETE SET NULL,
  publicado BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Agenda privada de compradores. Las consultas que llegan desde la vitrina entran acá solas.
CREATE TABLE compradores (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  empresa VARCHAR(120),
  telefono VARCHAR(30),
  email VARCHAR(160),
  ciudad VARCHAR(80),
  interes VARCHAR(160),
  estado VARCHAR(20) NOT NULL DEFAULT 'a_contactar'
    CHECK (estado IN ('a_contactar', 'contactado', 'cotizado', 'cerrado', 'descartado')),
  origen VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual', 'vitrina')),
  producto_id INTEGER REFERENCES productos_vitrina(id) ON DELETE SET NULL,
  precio_cotizado NUMERIC(14,2) CHECK (precio_cotizado > 0),
  notas VARCHAR(1000),
  ultimo_contacto DATE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_productos_vitrina_productor ON productos_vitrina(productor_id);
CREATE INDEX idx_compradores_productor ON compradores(productor_id, creado_en DESC);

-- Precios de insumos para el simulador (ver migrations/005).
CREATE TABLE precios_insumos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  unidad VARCHAR(10) NOT NULL CHECK (unidad IN ('kg', 'un', 'l')),
  -- Precio por unidad (por kg, por unidad o por litro), ya dividido por la presentación.
  precio NUMERIC(16,4) NOT NULL CHECK (precio > 0),
  presentacion VARCHAR(80),
  precio_presentacion NUMERIC(14,2) CHECK (precio_presentacion > 0),
  proveedor VARCHAR(120),
  fecha DATE NOT NULL,
  iva_incluido BOOLEAN,
  origen VARCHAR(10) NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual', 'ia')),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_precios_insumos_productor ON precios_insumos(productor_id, fecha DESC);

-- Cuaderno de campo y certificaciones (ver migrations/006).
CREATE TABLE cuaderno_campo (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  tipo VARCHAR(20) NOT NULL
    CHECK (tipo IN ('aplicacion', 'fertilizacion', 'riego', 'poda', 'raleo', 'cosecha', 'labor', 'analisis')),
  -- Producto comercial (fitosanitario o fertilizante) o descripción de la labor
  producto VARCHAR(120),
  principio_activo VARCHAR(120),
  dosis NUMERIC(12,3) CHECK (dosis > 0),
  unidad_dosis VARCHAR(20),
  cantidad NUMERIC(12,2) CHECK (cantidad > 0),
  unidad_cantidad VARCHAR(20),
  motivo VARCHAR(160),
  operador VARCHAR(120),
  equipo VARCHAR(120),
  -- Aplicaciones: días que hay que esperar para cosechar y horas para volver a entrar al cuartel
  carencia_dias INTEGER CHECK (carencia_dias >= 0),
  reingreso_horas INTEGER CHECK (reingreso_horas >= 0),
  -- Análisis de laboratorio (ver migrations/007): qué se analizó, dónde, los valores y el informe
  analisis VARCHAR(10) CHECK (analisis IN ('suelo', 'agua', 'foliar', 'residuos')),
  laboratorio VARCHAR(120),
  ph NUMERIC(4,2) CHECK (ph BETWEEN 0 AND 14),
  conductividad NUMERIC(8,3) CHECK (conductividad >= 0),
  materia_organica NUMERIC(5,2) CHECK (materia_organica BETWEEN 0 AND 100),
  -- Resultado según el laboratorio: apto / dentro de los límites (true), no apto (false) o sin dato
  apto BOOLEAN,
  documento_url VARCHAR(500),
  observaciones VARCHAR(500),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cuaderno_campo_analisis_tipo_check CHECK (tipo <> 'analisis' OR analisis IS NOT NULL)
);

CREATE INDEX idx_cuaderno_productor ON cuaderno_campo(productor_id, fecha DESC);
CREATE INDEX idx_cuaderno_lote ON cuaderno_campo(lote_id, fecha DESC);

CREATE TABLE certificaciones (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('bpa', 'globalgap', 'organica', 'comercio_justo', 'otra')),
  nombre VARCHAR(120) NOT NULL,
  certificador VARCHAR(120),
  numero VARCHAR(60),
  alcance VARCHAR(300),
  fecha_emision DATE,
  vencimiento DATE,
  proxima_auditoria DATE,
  estado VARCHAR(20) NOT NULL DEFAULT 'en_tramite'
    CHECK (estado IN ('en_tramite', 'vigente', 'vencida', 'suspendida')),
  documento_url VARCHAR(500),
  -- Si se muestra en la vitrina pública (solo cuando está vigente)
  publica BOOLEAN NOT NULL DEFAULT false,
  notas VARCHAR(1000),
  -- Avisos por N8N ya enviados, para no repetirlos (se borran si cambia la fecha)
  aviso_vencimiento VARCHAR(10),
  aviso_auditoria VARCHAR(10),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_certificaciones_productor ON certificaciones(productor_id);

-- Checklist editable de cada certificación. `evidencia` enlaza el requisito con un tipo de registro
-- del cuaderno: la app muestra cuántos hay en los últimos 12 meses.
CREATE TABLE requisitos_certificacion (
  id SERIAL PRIMARY KEY,
  certificacion_id INTEGER NOT NULL REFERENCES certificaciones(id) ON DELETE CASCADE,
  orden INTEGER NOT NULL DEFAULT 0,
  area VARCHAR(80),
  texto VARCHAR(300) NOT NULL,
  cumplido BOOLEAN NOT NULL DEFAULT false,
  evidencia VARCHAR(20) CHECK (evidencia IN ('aplicacion', 'fertilizacion', 'riego', 'cosecha',
    'analisis_suelo', 'analisis_agua', 'analisis_foliar', 'analisis_residuos')),
  nota VARCHAR(300)
);

CREATE INDEX idx_requisitos_certificacion ON requisitos_certificacion(certificacion_id, orden);

CREATE INDEX idx_fincas_productor ON fincas(productor_id);
CREATE INDEX idx_lotes_productor ON lotes(productor_id);
CREATE INDEX idx_lotes_finca ON lotes(finca_id);
CREATE INDEX idx_gastos_productor ON gastos(productor_id);
CREATE INDEX idx_gastos_lote ON gastos(lote_id);
CREATE INDEX idx_ingresos_productor ON ingresos(productor_id);
CREATE INDEX idx_ingresos_lote ON ingresos(lote_id);
CREATE INDEX idx_cheques_productor ON cheques_cartera(productor_id);
CREATE INDEX idx_inversiones_productor ON inversiones(productor_id);
CREATE INDEX idx_historial_productor ON historial_eventos(productor_id, creado_en DESC);
CREATE INDEX idx_alertas_zona ON alertas_red(zona, estado);
CREATE INDEX idx_trueques_zona ON trueques(zona) WHERE activo;
CREATE INDEX idx_envios_productor ON envios(productor_id, fecha DESC);

-- Cosecha a destajo (ver migrations/008). Control de la cosecha y los pagos: no reemplaza RENATRE ni el recibo.
CREATE TABLE cosecheros (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  dni VARCHAR(12),
  telefono VARCHAR(30),
  -- Los que ya no trabajan se dan de baja (no se borran si tienen tarjas)
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_cosecheros_productor ON cosecheros(productor_id);

-- Precio por defecto de cada modalidad y kilos que entran en un tacho o un bin.
CREATE TABLE tarifas_cosecha (
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  modalidad VARCHAR(10) NOT NULL CHECK (modalidad IN ('tacho', 'bin', 'kg', 'jornal')),
  precio NUMERIC(12,2) NOT NULL CHECK (precio >= 0),
  kg_por_unidad NUMERIC(8,2) CHECK (kg_por_unidad > 0),
  PRIMARY KEY (productor_id, modalidad)
);

-- Tarja: lo que hizo cada cosechero en un cuartel en un día. El precio y los kilos por unidad se
-- copian al cargarla, así un cambio de tarifa no altera lo que ya se trabajó.
CREATE TABLE tarjas (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  -- Sin CASCADE: un cosechero con tarjas no se puede borrar (se da de baja)
  cosechero_id INTEGER NOT NULL REFERENCES cosecheros(id),
  lote_id INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  modalidad VARCHAR(10) NOT NULL CHECK (modalidad IN ('tacho', 'bin', 'kg', 'jornal')),
  -- Tachos, bins, kilos o jornales (1 = día completo, 0,5 = medio día)
  cantidad NUMERIC(10,2) NOT NULL CHECK (cantidad > 0),
  precio_unidad NUMERIC(12,2) NOT NULL CHECK (precio_unidad >= 0),
  kg_por_unidad NUMERIC(8,2) CHECK (kg_por_unidad > 0),
  -- Fecha en que se le pagó; null = pendiente
  pagado_en DATE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cosechero_id, lote_id, fecha, modalidad)
);

CREATE INDEX idx_tarjas_productor ON tarjas(productor_id, fecha DESC);

-- Stock de insumos (ver migrations/009).
CREATE TABLE insumos (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  categoria VARCHAR(20) NOT NULL DEFAULT 'otro'
    CHECK (categoria IN ('fitosanitario', 'fertilizante', 'combustible', 'repuesto', 'envase', 'otro')),
  -- Repuestos: para qué máquina son (tractor, pulverizadora...) (ver migrations/011)
  maquina VARCHAR(80),
  -- Las mismas unidades que la lista de precios, para poder guardar ahí el precio de cada compra
  unidad VARCHAR(10) NOT NULL CHECK (unidad IN ('kg', 'l', 'un')),
  -- Para completar solo el cuaderno al elegir el insumo en una aplicación
  principio_activo VARCHAR(120),
  carencia_dias INTEGER CHECK (carencia_dias >= 0),
  stock_minimo NUMERIC(14,3) CHECK (stock_minimo >= 0),
  activo BOOLEAN NOT NULL DEFAULT true,
  -- Ya se avisó por N8N que está bajo el mínimo (se borra cuando se repone)
  aviso_stock BOOLEAN NOT NULL DEFAULT false,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_insumos_nombre ON insumos(productor_id, lower(nombre));

-- Cada entrada (+) o salida (−) de un insumo. El stock es la suma.
CREATE TABLE movimientos_stock (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  insumo_id INTEGER NOT NULL REFERENCES insumos(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('compra', 'uso', 'ajuste')),
  cantidad NUMERIC(14,3) NOT NULL CHECK (cantidad <> 0),
  -- Compras: precio por kg, litro o unidad, y a quién se le compró
  precio_unitario NUMERIC(16,4) CHECK (precio_unitario > 0),
  proveedor VARCHAR(120),
  -- Usos cargados desde el cuaderno: si se borra el registro, el insumo vuelve al stock
  cuaderno_id INTEGER REFERENCES cuaderno_campo(id) ON DELETE CASCADE,
  nota VARCHAR(300),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_movimientos_stock_insumo ON movimientos_stock(insumo_id, fecha DESC);
CREATE INDEX idx_movimientos_stock_cuaderno ON movimientos_stock(cuaderno_id);

-- El cuaderno guarda qué insumo del stock se usó y cuánto en ese cuartel.
ALTER TABLE cuaderno_campo ADD COLUMN insumo_id INTEGER REFERENCES insumos(id) ON DELETE SET NULL;
ALTER TABLE cuaderno_campo ADD COLUMN cantidad_insumo NUMERIC(14,3) CHECK (cantidad_insumo > 0);

-- Clima por finca (ver migrations/010): umbral de helada y avisos ya mandados.
CREATE TABLE config_clima (
  productor_id INTEGER PRIMARY KEY REFERENCES productores(id) ON DELETE CASCADE,
  -- Se avisa si la mínima pronosticada es igual o menor (°C)
  umbral_helada NUMERIC(4,1) NOT NULL DEFAULT 0 CHECK (umbral_helada BETWEEN -15 AND 10),
  avisar BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE avisos_clima (
  finca_id INTEGER NOT NULL REFERENCES fincas(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('helada', 'granizo')),
  enviado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (finca_id, fecha, tipo)
);

-- Gasto que salió de una compra del stock (ver migrations/011). creado_por_stock: lo creó la compra y
-- se borra con ella; si es false, era un gasto que ya existía y solo se desvincula.
ALTER TABLE gastos ADD COLUMN movimiento_stock_id INTEGER REFERENCES movimientos_stock(id) ON DELETE SET NULL;
ALTER TABLE gastos ADD COLUMN creado_por_stock BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX idx_gastos_movimiento_stock ON gastos(movimiento_stock_id);

-- Maquinaria, herramientas y bienes de uso (ver migrations/012).
CREATE TABLE bienes (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  finca_id INTEGER REFERENCES fincas(id) ON DELETE SET NULL,
  nombre VARCHAR(120) NOT NULL,
  tipo VARCHAR(20) NOT NULL DEFAULT 'otro'
    CHECK (tipo IN ('tractor', 'implemento', 'vehiculo', 'herramienta', 'instalacion', 'otro')),
  marca VARCHAR(80),
  modelo VARCHAR(80),
  anio INTEGER CHECK (anio BETWEEN 1900 AND 2100),
  -- Número de serie, de motor o patente
  serie VARCHAR(60),
  -- Para lo que hay varios iguales (20 escaleras, 300 bins)
  cantidad INTEGER NOT NULL DEFAULT 1 CHECK (cantidad >= 1),
  estado VARCHAR(12) NOT NULL DEFAULT 'bueno' CHECK (estado IN ('bueno', 'reparacion', 'baja')),
  fecha_compra DATE,
  valor_compra NUMERIC(14,2) CHECK (valor_compra > 0),
  notas VARCHAR(500),
  -- Service por fecha: cada cuántos meses y cuándo fue el último
  service_cada_meses INTEGER CHECK (service_cada_meses BETWEEN 1 AND 60),
  ultimo_service DATE,
  seguro_vence DATE,
  patente_vence DATE,
  -- Fecha que ya se avisó por N8N (si la fecha cambia, se vuelve a avisar)
  aviso_service DATE,
  aviso_seguro DATE,
  aviso_patente DATE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_bienes_productor ON bienes(productor_id);

-- Historial de services y arreglos de cada bien.
CREATE TABLE services_bien (
  id SERIAL PRIMARY KEY,
  bien_id INTEGER NOT NULL REFERENCES bienes(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  descripcion VARCHAR(300) NOT NULL,
  taller VARCHAR(120),
  costo NUMERIC(14,2) CHECK (costo > 0),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_services_bien ON services_bien(bien_id, fecha DESC);

-- Repuestos de un bien y gasto del costo de un service (se borra con el service).
ALTER TABLE insumos ADD COLUMN bien_id INTEGER REFERENCES bienes(id) ON DELETE SET NULL;
ALTER TABLE gastos ADD COLUMN service_bien_id INTEGER REFERENCES services_bien(id) ON DELETE CASCADE;

-- Bins en comodato de cada fábrica (ver migrations/013).
-- Los bins de cada fábrica (ej: "Bins plásticos Wenco, marca Ava").
CREATE TABLE tipos_bin (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  fabrica_nombre VARCHAR(120) NOT NULL,
  fabrica_cuit VARCHAR(11),
  descripcion VARCHAR(120) NOT NULL,
  marca VARCHAR(60),
  color VARCHAR(40),
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tipos_bin_productor ON tipos_bin(productor_id);

-- Entregas de vacíos (+), retiros de vacíos (−), rotos o perdidos (−) y ajustes por conteo (±).
-- Los que vuelven llenos salen de los envíos.
CREATE TABLE movimientos_bins (
  id SERIAL PRIMARY KEY,
  productor_id INTEGER NOT NULL REFERENCES productores(id) ON DELETE CASCADE,
  tipo_bin_id INTEGER NOT NULL REFERENCES tipos_bin(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('entrega', 'retiro', 'rotura', 'ajuste')),
  cantidad INTEGER NOT NULL CHECK (cantidad <> 0),
  -- Número del remito o la nota con que la fábrica trajo o retiró los bins
  remito_fabrica VARCHAR(40),
  nota VARCHAR(300),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_movimientos_bins ON movimientos_bins(tipo_bin_id, fecha DESC);

-- De qué fábrica son los bins que salen en el envío.
ALTER TABLE envios ADD COLUMN tipo_bin_id INTEGER REFERENCES tipos_bin(id) ON DELETE SET NULL;

-- Módulo IVA (ver migrations/015)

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

-- ---------- Contabilidad (ver migrations/016) ----------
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

-- ---------- Facturación ARCA (ver migrations/017) ----------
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

-- ---------- Documentos (ver migrations/018) ----------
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

-- ---------- Riego por pozo (ver migrations/019) ----------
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

-- ---------- Rastreo GPS (ver migrations/021) ----------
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

-- ---------- Control de combustible (ver migrations/020) ----------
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

-- Row Level Security en todas las tablas (ver migrations/014): la API pública de Supabase no ve
-- ninguna fila; el backend se conecta como postgres (BYPASSRLS) y no se ve afectado.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
