// Documentación de la API en formato OpenAPI 3. Se escribe a mano (no se genera desde comentarios)
// para que las rutas queden limpias; se ve en /api/docs y el JSON crudo en /api/docs/openapi.json.
// Si se agrega o cambia un endpoint, hay que actualizarlo acá: el test docs.test.js revisa que
// todas las rutas montadas en la app estén documentadas.

const { version } = require('../../package.json');

const ref = nombre => ({ $ref: `#/components/schemas/${nombre}` });
const json = schema => ({ 'application/json': { schema } });
const ok = (descripcion, schema) => ({ description: descripcion, content: json(schema) });
const lista = nombre => ({ type: 'array', items: ref(nombre) });
const cuerpo = (schema, requerido = true) => ({ required: requerido, content: json(schema) });

const error = descripcion => ({ description: descripcion, content: json(ref('Error')) });
const E400 = error('Datos inválidos');
const E401 = error('Falta el token o venció');
const E404 = error('No existe o es de otro productor');
const E429 = error('Demasiados intentos; esperá un rato');

const idPath = { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } };
const fincaIdQuery = {
  name: 'fincaId',
  in: 'query',
  required: false,
  schema: { type: 'integer', minimum: 1 },
  description: 'Filtra por finca'
};
const zonaQuery = {
  name: 'zona',
  in: 'query',
  required: false,
  schema: { type: 'string' },
  description: 'Filtra por zona'
};

const filaPath = { name: 'fila', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } };
const parteLuz = {
  type: 'object',
  properties: { loteId: { type: 'integer' }, nombre: { type: 'string' }, monto: { type: 'number' } }
};
const E409Carga = error('El vehículo está de baja, el gasto ya está unido a otra cosa o el mes contable está cerrado');
const E409Riego = error('Se superpone con otro, la bomba ya está andando o la luz de esa fecha ya está facturada');

const mensaje = { type: 'object', properties: { message: { type: 'string' } } };
const fecha = { type: 'string', format: 'date', example: '2026-11-15' };
const monto = { type: 'number', minimum: 0, exclusiveMinimum: true, example: 150000 };

// Campos que se cargan en un envío (alta y edición).
const envioCuerpo = {
  type: 'object',
  properties: {
    loteId: { type: 'integer', description: 'Cuartel de origen' },
    fecha,
    producto: { type: 'string', maxLength: 60 },
    kg: { type: 'number', minimum: 0, exclusiveMinimum: true, description: 'Kg estimados', example: 12000 },
    bins: { type: 'integer', minimum: 0 },
    tipoBinId: {
      type: 'integer',
      nullable: true,
      description: 'De qué fábrica son los bins (si no viene, se busca por el destino)'
    },
    destinoNombre: { type: 'string', maxLength: 120, description: 'Fábrica o bodega' },
    destinoCuit: { type: 'string', description: 'CUIT con dígito verificador válido', example: '30-71234567-1' },
    transportistaNombre: { type: 'string', maxLength: 120 },
    transportistaCuit: { type: 'string' },
    chofer: { type: 'string', maxLength: 120 },
    patenteCamion: { type: 'string', description: 'AAA123 o AA123BB', example: 'AB 123 CD' },
    patenteAcoplado: { type: 'string' },
    observaciones: { type: 'string', maxLength: 500 }
  }
};

const compradorCuerpo = {
  type: 'object',
  properties: {
    nombre: { type: 'string', maxLength: 120 },
    empresa: { type: 'string', maxLength: 120 },
    telefono: { type: 'string', maxLength: 30 },
    email: { type: 'string', format: 'email' },
    ciudad: { type: 'string', maxLength: 80 },
    interes: { type: 'string', maxLength: 160 },
    estado: { type: 'string', enum: ['a_contactar', 'contactado', 'cotizado', 'cerrado', 'descartado'] },
    productoId: { type: 'integer' },
    precioCotizado: { type: 'number' },
    notas: { type: 'string', maxLength: 1000 },
    ultimoContacto: fecha
  }
};
const productoCuerpo = {
  type: 'object',
  properties: {
    nombre: { type: 'string', maxLength: 120 },
    descripcion: { type: 'string', maxLength: 500 },
    presentacion: { type: 'string', maxLength: 80 },
    cantidadDisponible: { type: 'integer', minimum: 0 },
    unidadVenta: { type: 'string', maxLength: 40 },
    precio: { type: 'number', description: 'Vacío = a convenir' },
    lote: { type: 'string', maxLength: 40 },
    fechaElaboracion: fecha,
    fechaVencimiento: fecha,
    loteId: { type: 'integer', description: 'Cuartel de origen' },
    publicado: { type: 'boolean' }
  }
};
const slugPath = { name: 'slug', in: 'path', required: true, schema: { type: 'string' }, example: 'finca-los-alamos' };

const registroCuerpo = {
  type: 'object',
  properties: {
    loteIds: { type: 'array', items: { type: 'integer' }, description: 'Se crea un registro por cuartel' },
    fecha,
    tipo: {
      type: 'string',
      enum: ['aplicacion', 'fertilizacion', 'riego', 'poda', 'raleo', 'cosecha', 'labor', 'analisis']
    },
    producto: { type: 'string', maxLength: 120, description: 'Obligatorio en las aplicaciones' },
    principioActivo: { type: 'string', maxLength: 120 },
    dosis: { type: 'number' },
    unidadDosis: { type: 'string', maxLength: 20 },
    cantidad: { type: 'number' },
    unidadCantidad: { type: 'string', maxLength: 20 },
    motivo: { type: 'string', maxLength: 160 },
    operador: { type: 'string', maxLength: 120 },
    equipo: { type: 'string', maxLength: 120 },
    carenciaDias: { type: 'integer', minimum: 0 },
    reingresoHoras: { type: 'integer', minimum: 0 },
    analisis: {
      type: 'string',
      enum: ['suelo', 'agua', 'foliar', 'residuos'],
      description: 'Obligatorio en los análisis'
    },
    laboratorio: { type: 'string', maxLength: 120 },
    ph: { type: 'number', minimum: 0, maximum: 14 },
    conductividad: { type: 'number', minimum: 0, description: 'dS/m' },
    materiaOrganica: { type: 'number', minimum: 0, maximum: 100, description: '%' },
    apto: { type: 'boolean', nullable: true, description: 'Resultado según el laboratorio' },
    documentoUrl: { type: 'string', maxLength: 500, description: 'Enlace al informe del laboratorio' },
    insumoId: { type: 'integer', description: 'Insumo del stock (aplicación o fertilización): se descuenta' },
    cantidadInsumo: { type: 'number', description: 'Cuánto se usó del insumo en cada cuartel' },
    observaciones: { type: 'string', maxLength: 500 }
  }
};
const certificacionCuerpo = {
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: ['bpa', 'globalgap', 'organica', 'comercio_justo', 'otra'] },
    nombre: { type: 'string', maxLength: 120 },
    certificador: { type: 'string', maxLength: 120 },
    numero: { type: 'string', maxLength: 60 },
    alcance: { type: 'string', maxLength: 300 },
    fechaEmision: fecha,
    vencimiento: fecha,
    proximaAuditoria: fecha,
    estado: { type: 'string', enum: ['en_tramite', 'vigente', 'vencida', 'suspendida'] },
    documentoUrl: { type: 'string', description: 'Enlace al certificado (por ejemplo, en Drive)' },
    publica: { type: 'boolean' },
    notas: { type: 'string', maxLength: 1000 }
  }
};
const requisitoCuerpo = {
  type: 'object',
  properties: {
    texto: { type: 'string', maxLength: 300 },
    area: { type: 'string', maxLength: 80 },
    cumplido: { type: 'boolean' },
    evidencia: {
      type: 'string',
      enum: [
        'aplicacion',
        'fertilizacion',
        'riego',
        'cosecha',
        'analisis_suelo',
        'analisis_agua',
        'analisis_foliar',
        'analisis_residuos'
      ]
    },
    nota: { type: 'string', maxLength: 300 },
    orden: { type: 'integer', minimum: 0 }
  }
};
const requisitoPath = { name: 'requisito', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } };

// Las rutas públicas son las de /api/auth salvo las que llevan requireAuth; el resto exige el token.
const modalidad = { type: 'string', enum: ['tacho', 'bin', 'kg', 'jornal'] };
const cosecheroCuerpo = {
  type: 'object',
  properties: {
    nombre: { type: 'string', maxLength: 120 },
    dni: { type: 'string', description: '7 u 8 números (opcional)' },
    telefono: { type: 'string', maxLength: 30 },
    activo: { type: 'boolean', description: 'false = dado de baja' }
  }
};
const rangoQuery = [
  { name: 'desde', in: 'query', required: true, schema: fecha },
  { name: 'hasta', in: 'query', required: true, schema: fecha }
];
const pagoCuerpo = {
  type: 'object',
  required: ['desde', 'hasta'],
  properties: {
    desde: fecha,
    hasta: fecha,
    cosecheroIds: { type: 'array', items: { type: 'integer' }, description: 'Si no viene, todos' }
  }
};
const borrado = { type: 'object', properties: { id: { type: 'integer' } } };
const gastoDeCompra = {
  type: 'object',
  description:
    'A dónde va la plata de la compra: un cuartel, repartida por hectárea entre los cuarteles (de la finca, si viene fincaId) o un gasto ya cargado',
  properties: {
    modo: { type: 'string', enum: ['ninguno', 'cuartel', 'repartir', 'existente'] },
    loteId: { type: 'integer' },
    fincaId: { type: 'integer' },
    gastoId: { type: 'integer' },
    estado: { type: 'string', enum: ['pagado', 'programado'] },
    vence: fecha
  }
};
const bienCuerpo = {
  type: 'object',
  properties: {
    nombre: { type: 'string', maxLength: 120, example: 'Tractor Deutz A-55' },
    tipo: { type: 'string', enum: ['tractor', 'implemento', 'vehiculo', 'herramienta', 'instalacion', 'otro'] },
    marca: { type: 'string', maxLength: 80 },
    modelo: { type: 'string', maxLength: 80 },
    anio: { type: 'integer', minimum: 1900, maximum: 2100 },
    serie: { type: 'string', maxLength: 60, description: 'N.º de serie, de motor o patente' },
    cantidad: { type: 'integer', minimum: 1, description: 'Para lo que hay varios iguales (escaleras, bins)' },
    estado: { type: 'string', enum: ['bueno', 'reparacion', 'baja'] },
    fincaId: { type: 'integer', nullable: true },
    fechaCompra: fecha,
    valorCompra: { type: 'number' },
    serviceCadaMeses: { type: 'integer', minimum: 1, maximum: 60 },
    mideUso: {
      type: 'string',
      enum: ['horas', 'km'],
      nullable: true,
      description: 'Vacío: km un vehículo y horas el resto'
    },
    capacidadTanque: { type: 'number', nullable: true, description: 'Litros' },
    serviceCadaHoras: { type: 'integer', minimum: 1, description: 'Horas de bombeo, para la bomba de un pozo' },
    ultimoService: fecha,
    seguroVence: fecha,
    patenteVence: fecha,
    notas: { type: 'string', maxLength: 500 }
  }
};
const tipoBinCuerpo = {
  type: 'object',
  properties: {
    fabricaNombre: { type: 'string', maxLength: 120 },
    fabricaCuit: { type: 'string', description: 'Si está, el envío a esa fábrica la reconoce sola' },
    descripcion: { type: 'string', maxLength: 120, example: 'Bins plásticos Wenco' },
    marca: { type: 'string', maxLength: 60, example: 'Ava' },
    color: { type: 'string', maxLength: 40 },
    activo: { type: 'boolean' }
  }
};
const insumoCuerpo = {
  type: 'object',
  properties: {
    nombre: { type: 'string', maxLength: 120 },
    categoria: {
      type: 'string',
      enum: ['fitosanitario', 'fertilizante', 'combustible', 'repuesto', 'envase', 'otro']
    },
    unidad: { type: 'string', enum: ['kg', 'l', 'un'] },
    maquina: { type: 'string', maxLength: 80, description: 'Para qué máquina es (repuestos)' },
    bienId: { type: 'integer', nullable: true, description: 'Bien de la maquinaria (completa maquina)' },
    principioActivo: { type: 'string', maxLength: 120 },
    carenciaDias: { type: 'integer', minimum: 0 },
    capacidad: { type: 'number', nullable: true, description: 'Cuánto entra, si es el tanque de la finca' },
    stockMinimo: { type: 'number', minimum: 0, description: 'Avisa por N8N al llegar a este stock' },
    activo: { type: 'boolean' }
  }
};

const publica = { security: [] };

const E409Iva = error('No se puede: mes cerrado, comprobante repetido o faltan los datos fiscales');
const periodoTexto = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', example: '2026-12' };
const periodoQuery = { name: 'periodo', in: 'query', required: true, schema: periodoTexto };
const periodoPath = { name: 'periodo', in: 'path', required: true, schema: periodoTexto };
const E409Contable = error('No se puede: mes contable cerrado, algo sin clasificar o falta elegir el primer mes');
const E409Factura = error(
  'No se puede: falta configurar algo, mes cerrado, factura pendiente o corresponde otro comprobante'
);
const E422Factura = error('ARCA rechazó la factura; `error` trae el motivo');
const E409Documento = error('No se puede: archivo repetido, sin espacio o movimiento de un mes cerrado');
const E503Archivos = error('No se pudo usar el almacenamiento, o el servidor no lo tiene configurado');
const E503Arca = error('No se pudo conectar con ARCA');
const ambiente = { type: 'string', enum: ['prueba', 'produccion'] };
const importeIva = { type: 'number', minimum: 0, example: 0 };
const comprobanteCuerpo = {
  type: 'object',
  required: ['operacion', 'tipo', 'puntoVenta', 'numero', 'fecha', 'razonSocial', 'detalle'],
  properties: {
    operacion: { type: 'string', enum: ['compra', 'venta'] },
    tipo: { type: 'string', enum: ['FA', 'FB', 'FC', 'NCA', 'NCB', 'NCC', 'NDA', 'NDB', 'NDC'] },
    puntoVenta: { type: 'integer', example: 3 },
    numero: { type: 'integer', example: 1234 },
    fecha,
    periodo: { ...periodoTexto, description: 'Mes en que se registra; si no viene, el de la fecha' },
    cuit: { type: 'string', description: 'Obligatorio en compras y en comprobantes A' },
    razonSocial: { type: 'string', maxLength: 120 },
    detalle: { type: 'string', maxLength: 120 },
    alicuotas: {
      type: 'array',
      items: {
        type: 'object',
        required: ['alicuota', 'neto'],
        properties: {
          alicuota: { type: 'number', enum: [0, 2.5, 5, 10.5, 21, 27] },
          neto: { type: 'number', example: 100000 },
          iva: { type: 'number', description: 'Si no viene se calcula; puede diferir hasta $ 1' }
        }
      }
    },
    noGravado: { ...importeIva, description: 'No gravado y exento; el total en compras con comprobante B o C' },
    percepcionIva: importeIva,
    otrosTributos: importeIva,
    computable: { type: 'boolean', default: true, description: 'false: la compra no suma crédito fiscal' }
  }
};

const comprobantePropiedades = {
  id: { type: 'integer' },
  operacion: { type: 'string' },
  tipo: { type: 'string' },
  punto_venta: { type: 'integer' },
  numero: { type: 'integer' },
  fecha,
  periodo: periodoTexto,
  cuit: { type: 'string', nullable: true },
  razon_social: { type: 'string' },
  detalle: { type: 'string' },
  no_gravado: { type: 'number' },
  percepcion_iva: { type: 'number' },
  otros_tributos: { type: 'number' },
  total: { type: 'number' },
  anulado_en: { type: 'string', format: 'date-time', nullable: true },
  alicuotas: { type: 'array', items: { type: 'object' } },
  movimientos: { type: 'integer', description: 'Gastos o ingresos unidos' }
};

const schemas = {
  Comprobante: { type: 'object', properties: comprobantePropiedades },
  ConexionArca: {
    type: 'object',
    description: 'Las claves privadas y el permiso de ARCA se guardan cifrados y no se devuelven',
    properties: {
      puntoVenta: { type: 'integer', nullable: true },
      pedido: { type: 'string', nullable: true, description: 'Pedido de certificado (CSR) para subir a ARCA' },
      certificado: { type: 'boolean' },
      cuit: { type: 'string', nullable: true },
      venceEn: { type: 'string', format: 'date-time', nullable: true },
      probadaEn: { type: 'string', format: 'date-time', nullable: true }
    }
  },
  ConfigFacturacion: {
    type: 'object',
    properties: {
      disponible: { type: 'boolean', description: 'El servidor tiene la llave de cifrado' },
      fiscal: { type: 'object', nullable: true },
      emisor: { type: 'object', nullable: true },
      ambiente,
      conexiones: { type: 'object', properties: { prueba: ref('ConexionArca'), produccion: ref('ConexionArca') } },
      facturaDePrueba: { type: 'boolean' },
      fechas: { type: 'object', properties: { desde: fecha, hasta: fecha } },
      topes: {
        type: 'object',
        properties: { credito: { type: 'number' }, sinIdentificar: { type: 'number' } }
      }
    }
  },
  ClienteFiscal: {
    type: 'object',
    required: ['razonSocial', 'documento', 'condicion'],
    properties: {
      id: { type: 'integer', readOnly: true },
      razonSocial: { type: 'string', maxLength: 120 },
      documento: { type: 'string', description: 'CUIT, o DNI si es consumidor final', example: '30-71234567-1' },
      condicion: { type: 'string', enum: ['responsable_inscripto', 'monotributo', 'exento', 'consumidor_final'] },
      domicilio: { type: 'string', maxLength: 160, nullable: true },
      empresaGrande: { type: 'boolean', description: 'Según ARCA: puede corresponder Factura de Crédito Electrónica' },
      activo: { type: 'boolean' }
    }
  },
  DatosDocumento: {
    type: 'object',
    required: ['tipo', 'fecha', 'nombre'],
    properties: {
      tipo: {
        type: 'string',
        enum: ['factura', 'remito', 'dtv', 'certificado', 'contrato', 'extracto', 'otro']
      },
      fecha,
      cuit: { type: 'string', nullable: true },
      nombre: { type: 'string', maxLength: 120, description: 'De quién es' },
      detalle: { type: 'string', maxLength: 160, nullable: true },
      vinculo: {
        type: 'object',
        nullable: true,
        description: 'Un gasto o un ingreso con comprobante se une a su comprobante',
        properties: {
          tipo: { type: 'string', enum: ['comprobante', 'gasto', 'ingreso', 'envio', 'certificacion'] },
          id: { type: 'integer' }
        }
      }
    }
  },
  DatosPozo: {
    type: 'object',
    required: ['nombre', 'fincaId', 'kw'],
    properties: {
      nombre: { type: 'string', maxLength: 80 },
      fincaId: { type: 'integer' },
      bienId: { type: 'integer', nullable: true, description: 'La bomba, en Máquinas' },
      kw: { type: 'number', description: 'Lo que toma la bomba de la red' },
      caudal: { type: 'number', nullable: true, description: 'm³ por hora' },
      perforacion: { type: 'string', maxLength: 40, nullable: true }
    }
  },
  Pozo: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      finca_id: { type: 'integer' },
      nombre: { type: 'string' },
      kw: { type: 'number' },
      caudal: { type: 'number', nullable: true },
      bomba: { type: 'string', nullable: true },
      horas_uso: { type: 'number', description: 'Horas de bombeo desde el último service' },
      service_cada_horas: { type: 'integer', nullable: true },
      tarifas: { type: 'array', items: { type: 'object' } },
      mediciones: { type: 'array', items: { type: 'object' } },
      consumo: { type: 'object', nullable: true, description: 'kW del último riego medido contra el promedio' }
    }
  },
  DatosRiego: {
    type: 'object',
    required: ['pozoId', 'loteIds', 'inicio'],
    properties: {
      pozoId: { type: 'integer' },
      loteIds: { type: 'array', items: { type: 'integer' } },
      inicio: { type: 'string', format: 'date-time' },
      fin: { type: 'string', format: 'date-time', nullable: true, description: 'Vacío: la bomba está andando' },
      lecturaInicial: { type: 'number', nullable: true, description: 'Lectura del medidor, en kWh' },
      lecturaFinal: { type: 'number', nullable: true },
      notas: { type: 'string', maxLength: 300, nullable: true }
    }
  },
  Riego: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      pozo_id: { type: 'integer' },
      inicio: { type: 'string', format: 'date-time' },
      fin: { type: 'string', format: 'date-time', nullable: true },
      lotes: { type: 'array', items: { type: 'object' } },
      factura_id: { type: 'integer', nullable: true },
      horas: { type: 'number', description: 'Desde acá, solo en GET /riego y con el riego terminado' },
      horasCaras: { type: 'number' },
      kwh: { type: 'number' },
      m3: { type: 'number', nullable: true },
      costo: { type: 'number', nullable: true, description: 'Estimado, sin impuestos ni cargos fijos' },
      ahorro: { type: 'number', nullable: true, description: 'Lo que costaba menos en el horario barato' }
    }
  },
  DatosEquipoGps: {
    type: 'object',
    properties: {
      bienId: { type: 'integer', description: 'El vehículo, en Máquinas. Solo al agregar' },
      nombre: { type: 'string', maxLength: 80, description: 'En vez de bienId, si es de un transportista' },
      tipo: { type: 'string', enum: ['celular', 'rastreador'] },
      imei: { type: 'string', description: 'Del rastreador. Al celular se le genera un código' },
      avisar: { type: 'string', enum: ['siempre', 'fuera_horario', 'nunca'], description: 'Si sale de la finca' }
    }
  },
  PuntoGps: {
    type: 'object',
    required: ['codigo', 'momento', 'latitud', 'longitud'],
    properties: {
      codigo: { type: 'string' },
      momento: { type: 'string', format: 'date-time' },
      latitud: { type: 'number' },
      longitud: { type: 'number' },
      velocidad: { type: 'number', description: 'km/h' },
      error: { type: 'number', description: 'Metros. Con más de 100 no se usa' },
      bateria: { type: 'number', description: 'Porcentaje' }
    }
  },
  RecorridoGps: {
    type: 'object',
    properties: {
      km: { type: 'number' },
      minutos: { type: 'number', description: 'En movimiento: no son horas de motor' },
      minutosSinSenal: { type: 'number' },
      puntos: { type: 'array', items: { type: 'object' }, description: 'hueco: true si antes estuvo sin señal' }
    }
  },
  DiaGps: {
    type: 'object',
    properties: {
      equipo_id: { type: 'integer' },
      bien_id: { type: 'integer' },
      vehiculo: { type: 'string' },
      dia: fecha,
      km: { type: 'number' },
      minutos: { type: 'number' },
      minutos_sin_senal: { type: 'number' },
      lotes: { type: 'array', items: { type: 'object' } }
    }
  },
  DatosCarga: {
    type: 'object',
    required: ['bienId', 'fecha', 'litros'],
    properties: {
      bienId: { type: 'integer', description: 'El vehículo, en Máquinas' },
      fecha,
      litros: { type: 'number' },
      insumoId: { type: 'integer', nullable: true, description: 'El tanque de la finca. Vacío: estación de servicio' },
      importe: { ...monto, description: 'Lo pagado en la estación: crea un gasto por cuartel' },
      estadoPago: { type: 'string', enum: ['pagado', 'programado'] },
      fechaPago: fecha,
      gastoIds: { type: 'array', items: { type: 'integer' }, description: 'Gastos ya cargados, en vez de importe' },
      lectura: { type: 'number', nullable: true, description: 'Horómetro o cuentakilómetros' },
      origenLectura: { type: 'string', enum: ['tablero', 'gps'], default: 'tablero' },
      lleno: { type: 'boolean', default: true, description: 'El tanque del vehículo quedó lleno' },
      reinicia: { type: 'boolean', default: false, description: 'Se cambió el horómetro' },
      loteIds: {
        type: 'array',
        items: { type: 'integer' },
        description: 'Dónde trabajó desde la carga anterior. Vacío: todos los de la finca'
      },
      notas: { type: 'string', maxLength: 300, nullable: true }
    }
  },
  Carga: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      bien_id: { type: 'integer' },
      vehiculo: { type: 'string' },
      mide: { type: 'string', enum: ['horas', 'km'] },
      fecha,
      litros: { type: 'number' },
      insumo_id: { type: 'integer', nullable: true },
      lectura: { type: 'number', nullable: true },
      lleno: { type: 'boolean' },
      origen_lectura: { type: 'string', enum: ['tablero', 'gps'] },
      sin_movimiento: { type: 'boolean', description: 'Según el GPS, casi no se movió desde la carga anterior' },
      costo: { type: 'number', nullable: true, description: 'Del tanque: litros por el precio de la última compra' },
      lotes: { type: 'array', items: { type: 'object' } },
      medicion: {
        type: 'object',
        nullable: true,
        description: 'Desde la carga anterior con tanque lleno',
        properties: {
          consumo: { type: 'number', description: 'Litros por hora o cada 100 km' },
          habitual: { type: 'number', nullable: true, description: 'Valor del medio de las 5 mediciones anteriores' },
          desvio: { type: 'number', nullable: true },
          raro: { type: 'boolean', description: 'Más de 20 % arriba o abajo de lo habitual' }
        }
      }
    }
  },
  CompraCombustible: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      fecha,
      litros: { type: 'number' },
      total: { type: 'number' },
      actual: { type: 'array', items: { type: 'object' }, description: 'Cuánto tiene hoy cada cuartel' },
      segunUso: { type: 'array', items: { type: 'object' }, description: 'Cuánto le toca según las cargas' },
      repartida: { type: 'boolean' }
    }
  },
  DatosFacturaLuz: {
    type: 'object',
    required: ['pozoId', 'desde', 'hasta', 'kwh'],
    properties: { pozoId: { type: 'integer' }, desde: fecha, hasta: fecha, kwh: { type: 'number' } }
  },
  FacturaLuz: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      pozo_id: { type: 'integer' },
      desde: fecha,
      hasta: fecha,
      kwh: { type: 'number' },
      total: { type: 'number' },
      comprobante_id: { type: 'integer', nullable: true },
      creo_gastos: { type: 'boolean' },
      partes: { type: 'array', items: parteLuz }
    }
  },
  Documento: {
    allOf: [
      ref('DatosDocumento'),
      {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          periodo: { ...periodoTexto, description: 'El mes del comprobante o, si no tiene, el de la fecha' },
          archivo: { type: 'string' },
          formato: { type: 'string', example: 'application/pdf' },
          tamano: { type: 'integer', description: 'En bytes' },
          cerrado: { type: 'boolean', description: 'El movimiento es de un mes cerrado: no se puede borrar' }
        }
      }
    ]
  },
  Factura: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      ambiente,
      estado: { type: 'string', enum: ['pendiente', 'autorizada', 'rechazada', 'descartada'] },
      tipo: { type: 'string', enum: ['FA', 'FB', 'NCA', 'NCB'] },
      puntoVenta: { type: 'integer' },
      numero: { type: 'integer' },
      fecha,
      emisor: { type: 'object' },
      cliente: { type: 'object' },
      renglones: { type: 'array', items: { type: 'object' } },
      alicuotas: { type: 'array', items: { type: 'object' } },
      neto: { type: 'number' },
      iva: { type: 'number' },
      total: { type: 'number' },
      cae: { type: 'string', nullable: true },
      caeVencimiento: { ...fecha, nullable: true },
      motivo: { type: 'string', nullable: true },
      consultable: { type: 'boolean', description: 'Pendiente, y ya pasó la espera para consultarla' },
      envioId: { type: 'integer', nullable: true },
      comprobanteId: { type: 'integer', nullable: true, description: 'Su renglón en el libro IVA' },
      acreditado: { type: 'number', description: 'Neto ya corregido con notas de crédito' },
      asociada: { type: 'object', nullable: true, description: 'La factura que corrige' },
      qr: { type: 'string', nullable: true, description: 'Texto del QR fiscal; vacío en modo prueba' }
    }
  },
  ConfigFiscal: {
    type: 'object',
    required: ['cuit', 'razonSocial', 'condicion', 'periodoInicial'],
    properties: {
      cuit: { type: 'string' },
      razonSocial: { type: 'string', maxLength: 120 },
      condicion: { type: 'string', enum: ['responsable_inscripto', 'monotributo', 'exento'] },
      pagoAnual: { type: 'boolean' },
      periodoInicial: periodoTexto,
      saldoTecnicoInicial: importeIva,
      saldoLibreInicial: importeIva
    }
  },
  PosicionIva: {
    type: 'object',
    properties: {
      periodo: periodoTexto,
      debito: { type: 'number' },
      credito: { type: 'number' },
      saldoTecnicoAnterior: { type: 'number' },
      determinado: { type: 'number' },
      percepciones: { type: 'number' },
      retenciones: { type: 'number' },
      saldoLibreAnterior: { type: 'number' },
      aPagar: { type: 'number' },
      saldoTecnico: { type: 'number' },
      saldoLibre: { type: 'number' },
      cerradoEn: { type: 'string', format: 'date-time', nullable: true }
    }
  },
  ConfigContable: {
    type: 'object',
    required: ['periodoInicial'],
    properties: {
      periodoInicial: periodoTexto,
      medioHabitual: { type: 'string', enum: ['banco', 'efectivo'], default: 'banco' },
      ultimoCerrado: { ...periodoTexto, nullable: true, readOnly: true }
    }
  },
  Cuenta: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      codigo: { type: 'string', example: '5.01' },
      nombre: { type: 'string', maxLength: 60 },
      grupo: { type: 'string', enum: ['activo', 'pasivo', 'patrimonio', 'ingreso', 'egreso'] },
      fija: { type: 'boolean', description: 'La usa la app: se renombra, no se desactiva' },
      aClasificar: { type: 'boolean' },
      activa: { type: 'boolean' }
    }
  },
  ReglaCuenta: {
    type: 'object',
    required: ['palabra', 'cuentaId'],
    properties: {
      id: { type: 'integer', readOnly: true },
      palabra: { type: 'string', maxLength: 40, example: 'gasoil' },
      cuentaId: { type: 'integer' },
      cuenta: { type: 'string', readOnly: true }
    }
  },
  Asiento: {
    type: 'object',
    required: ['fecha', 'detalle', 'lineas'],
    properties: {
      id: { type: 'integer', nullable: true, readOnly: true, description: 'null si todavía se calcula' },
      numero: { type: 'integer', readOnly: true, description: 'Provisorio hasta cerrar el mes' },
      fecha,
      detalle: { type: 'string', maxLength: 200 },
      origen: { type: 'string', readOnly: true, example: 'manual' },
      origenId: { type: 'integer', nullable: true, readOnly: true },
      lineas: {
        type: 'array',
        minItems: 2,
        items: {
          type: 'object',
          required: ['cuentaId'],
          properties: {
            cuentaId: { type: 'integer' },
            loteId: { type: 'integer', nullable: true },
            debe: { type: 'number' },
            haber: { type: 'number' }
          }
        }
      }
    }
  },
  RetencionIva: {
    type: 'object',
    required: ['fecha', 'cuit', 'agente', 'certificado', 'importe'],
    properties: {
      fecha,
      cuit: { type: 'string' },
      agente: { type: 'string', maxLength: 120, description: 'Quién retuvo' },
      certificado: { type: 'string', maxLength: 40 },
      importe: monto
    }
  },
  Error: { type: 'object', properties: { error: { type: 'string', example: 'Lote no encontrado' } } },
  Productor: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string' },
      email: { type: 'string', format: 'email' },
      zona: { type: 'string', nullable: true },
      telefono: { type: 'string', nullable: true },
      emailVerificado: { type: 'boolean' }
    }
  },
  Sesion: { type: 'object', properties: { token: { type: 'string' }, productor: ref('Productor') } },
  Finca: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string' },
      ubicacion: { type: 'string', nullable: true },
      creado_en: { type: 'string', format: 'date-time' },
      lotes: { type: 'integer', description: 'Cantidad de cuarteles' }
    }
  },
  Lote: {
    type: 'object',
    description: 'Cuartel de una finca',
    properties: {
      id: { type: 'integer' },
      finca_id: { type: 'integer' },
      nombre: { type: 'string' },
      color: { type: 'string', enum: ['blue', 'green', 'red', 'yellow', 'orange', 'purple', 'teal'] },
      area: { type: 'number', description: 'Hectáreas' },
      cultivo: { type: 'string', nullable: true },
      riego: { type: 'string', enum: ['goteo', 'aspersion', 'surco', 'ninguno'], nullable: true },
      malla_antigranizo: { type: 'boolean' },
      terreno: { type: 'string', enum: ['propio', 'arrendado'], nullable: true },
      activo: { type: 'boolean', description: 'false = archivado' }
    }
  },
  Gasto: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      lote_id: { type: 'integer' },
      concepto: { type: 'string' },
      monto: { type: 'string', description: 'NUMERIC de Postgres, llega como texto', example: '150000.00' },
      estado: { type: 'string', enum: ['pagado', 'programado'] },
      fecha: { type: 'string', format: 'date-time', nullable: true },
      movimiento_stock_id: { type: 'integer', nullable: true, description: 'Compra del stock de la que salió' }
    }
  },
  Ingreso: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      lote_id: { type: 'integer' },
      monto: { type: 'string', example: '800000.00' },
      monto_neto: { type: 'string', nullable: true, description: 'Lo cobrado si se descontó el cheque' },
      tipo: { type: 'string', enum: ['contado', 'transferencia', 'fisico', 'echeq'] },
      estado: { type: 'string', enum: ['normal', 'rechazado'] },
      con_descuento: { type: 'boolean' },
      costo_financiero: { type: 'string' },
      fecha_cobro: { type: 'string', format: 'date-time', nullable: true }
    }
  },
  Cheque: {
    type: 'object',
    description: 'Cheque en cartera (se crea solo al registrar un ingreso en cheque)',
    properties: {
      id: { type: 'integer' },
      tipo: { type: 'string', enum: ['fisico', 'echeq'] },
      monto: { type: 'string' },
      estado: { type: 'string', enum: ['normal', 'descontado', 'cobrado'] },
      fecha: { type: 'string', format: 'date-time', description: 'Fecha de cobro' }
    }
  },
  Inversion: {
    type: 'object',
    description: 'Compra de Obligaciones Negociables',
    properties: {
      id: { type: 'integer' },
      ticker: { type: 'string', example: 'YMCXO' },
      monto: { type: 'string' },
      fecha: { type: 'string', format: 'date-time' },
      estado: { type: 'string', enum: ['activa', 'vendida'] },
      monto_venta: { type: 'string', nullable: true },
      fecha_venta: { type: 'string', format: 'date-time', nullable: true }
    }
  },
  Resumen: {
    type: 'object',
    properties: {
      totalIngresos: { type: 'number' },
      totalGastos: { type: 'number' },
      totalInvertido: { type: 'number' },
      totalRecuperadoVentas: { type: 'number' },
      margenBruto: { type: 'number' },
      saldoNeto: { type: 'number' },
      resultadoNeto: { type: 'number' }
    }
  },
  Proyeccion: {
    type: 'object',
    description: 'Saldo proyectado con cheques a cobrar y gastos programados',
    properties: {
      saldoNeto: { type: 'number' },
      eventos: { type: 'array', items: { type: 'object' } },
      ruptura: { type: 'object', nullable: true, description: 'Primer día en que el saldo quedaría negativo' }
    }
  },
  ConfigN8N: {
    type: 'object',
    properties: { webhookUrl: { type: 'string', format: 'uri', nullable: true }, habilitado: { type: 'boolean' } }
  },
  Alerta: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      tipo: { type: 'string', enum: ['plaga', 'clima', 'precio', 'maquinaria', 'otro'] },
      zona: { type: 'string' },
      cultivo: { type: 'string', nullable: true },
      descripcion: { type: 'string' },
      estado: { type: 'string', enum: ['pendiente', 'resuelta'] },
      creado_en: { type: 'string', format: 'date-time' },
      autor: { type: 'string' }
    }
  },
  Trueque: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      tipo: { type: 'string', enum: ['maquinaria', 'mano_obra', 'insumo'] },
      titulo: { type: 'string' },
      descripcion: { type: 'string', nullable: true },
      zona: { type: 'string' },
      creado_en: { type: 'string', format: 'date-time' },
      autor: { type: 'string' }
    }
  },
  Notificacion: {
    type: 'object',
    description: 'Resultado del aviso a los productores de la zona',
    properties: { success: { type: 'boolean' }, avisados: { type: 'integer' } }
  },
  Evento: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      tipo: { type: 'string', example: 'gasto_registrado' },
      datos: { type: 'object' },
      fecha: { type: 'string', format: 'date-time' }
    }
  },
  Envio: {
    type: 'object',
    description: 'Envío de materia prima a la fábrica o la bodega',
    properties: {
      id: { type: 'integer' },
      gps_salida: { type: 'string', format: 'date-time', nullable: true, description: 'Si se siguió con GPS' },
      gps_llegada: { type: 'string', format: 'date-time', nullable: true },
      gps_km: { type: 'string', nullable: true },
      lote_id: { type: 'integer', description: 'Cuartel de origen' },
      fecha: { type: 'string', format: 'date-time' },
      producto: { type: 'string', nullable: true, example: 'Durazno para industria' },
      kg: { type: 'string', description: 'Kg estimados (NUMERIC, llega como texto)', example: '12000.00' },
      bins: { type: 'integer' },
      tipo_bin_id: { type: 'integer', nullable: true, description: 'Bins en comodato de esa fábrica' },
      destino_nombre: { type: 'string', example: 'Conservera del Valle S.A.' },
      destino_cuit: { type: 'string', nullable: true, example: '30712345671' },
      transportista_nombre: { type: 'string', nullable: true },
      transportista_cuit: { type: 'string', nullable: true },
      chofer: { type: 'string', nullable: true },
      patente_camion: { type: 'string', nullable: true, example: 'AB123CD' },
      patente_acoplado: { type: 'string', nullable: true, example: 'ABC123' },
      observaciones: { type: 'string', nullable: true },
      estado: { type: 'string', enum: ['cargado', 'dtv_registrado', 'entregado', 'anulado'] },
      dtv_numero: { type: 'string', nullable: true, description: 'Número del DTV-e emitido en ARCA' },
      dtv_vencimiento: { type: 'string', format: 'date-time', nullable: true },
      kg_balanza: { type: 'string', nullable: true, description: 'Kg del ticket de balanza en destino' },
      entregado_en: { type: 'string', format: 'date-time', nullable: true },
      anulado_motivo: { type: 'string', nullable: true },
      creado_en: { type: 'string', format: 'date-time' }
    }
  },
  Remito: {
    type: 'object',
    description: 'Remito R emitido por autoimpresor. `datos` es la copia de lo que se imprimió.',
    properties: {
      id: { type: 'integer' },
      envio_id: { type: 'integer' },
      numero: { type: 'integer', example: 1 },
      fecha: { type: 'string', format: 'date-time' },
      estado: { type: 'string', enum: ['emitido', 'anulado'] },
      datos: {
        type: 'object',
        description: 'Punto de venta, número, fecha, CAI, emisor, destino, transporte y detalle'
      },
      anulado_motivo: { type: 'string', nullable: true },
      creado_en: { type: 'string', format: 'date-time' }
    }
  },
  Talonario: {
    type: 'object',
    properties: {
      talonario: { type: 'object', nullable: true, description: 'null mientras no se cargue el CAI' },
      proximoNumero: { type: 'integer' },
      restantes: { type: 'integer' },
      diasParaVencer: { type: 'integer' },
      avisos: { type: 'array', items: { type: 'string' }, example: ['El CAI vence en 12 día(s).'] }
    }
  },
  Comprador: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string' },
      empresa: { type: 'string', nullable: true },
      telefono: { type: 'string', nullable: true },
      email: { type: 'string', nullable: true },
      ciudad: { type: 'string', nullable: true },
      interes: { type: 'string', nullable: true, example: 'Durazno en mitades x 820 g' },
      estado: { type: 'string', enum: ['a_contactar', 'contactado', 'cotizado', 'cerrado', 'descartado'] },
      origen: { type: 'string', enum: ['manual', 'vitrina'] },
      producto_id: { type: 'integer', nullable: true },
      precio_cotizado: { type: 'string', nullable: true },
      notas: { type: 'string', nullable: true },
      ultimo_contacto: { type: 'string', format: 'date-time', nullable: true },
      creado_en: { type: 'string', format: 'date-time' }
    }
  },
  Vitrina: {
    type: 'object',
    properties: {
      slug: { type: 'string', example: 'finca-los-alamos', description: 'Dirección pública' },
      nombre_publico: { type: 'string' },
      descripcion: { type: 'string', nullable: true },
      zona: { type: 'string', nullable: true },
      whatsapp: { type: 'string', nullable: true },
      email: { type: 'string', nullable: true },
      publicada: { type: 'boolean' }
    }
  },
  ProductoVitrina: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      codigo: { type: 'string', example: 'K7Q2M9XP', description: 'Va en el QR de la etiqueta' },
      nombre: { type: 'string' },
      descripcion: { type: 'string', nullable: true },
      presentacion: { type: 'string', nullable: true, example: 'Lata x 820 g' },
      cantidad_disponible: { type: 'integer', nullable: true },
      unidad_venta: { type: 'string', nullable: true, example: 'cajas de 12' },
      precio: { type: 'string', nullable: true, description: 'Vacío = a convenir' },
      lote: { type: 'string', nullable: true },
      fecha_elaboracion: { type: 'string', format: 'date-time', nullable: true },
      fecha_vencimiento: { type: 'string', format: 'date-time', nullable: true },
      lote_id: { type: 'integer', nullable: true, description: 'Cuartel de origen' },
      publicado: { type: 'boolean' }
    }
  },
  PrecioInsumo: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string', example: 'Azúcar' },
      unidad: { type: 'string', enum: ['kg', 'un', 'l'] },
      precio: { type: 'string', description: 'Precio por kg, por unidad o por litro', example: '1100.0000' },
      presentacion: { type: 'string', nullable: true, example: 'Bolsa 50 kg' },
      precio_presentacion: { type: 'string', nullable: true, example: '55000.00' },
      proveedor: { type: 'string', nullable: true },
      fecha: { type: 'string', format: 'date-time' },
      iva_incluido: { type: 'boolean', nullable: true },
      origen: { type: 'string', enum: ['manual', 'ia'] },
      creado_en: { type: 'string', format: 'date-time' }
    }
  },
  RegistroCampo: {
    type: 'object',
    description: 'Registro del cuaderno de campo de un cuartel',
    properties: {
      id: { type: 'integer' },
      lote_id: { type: 'integer' },
      fecha: { type: 'string', format: 'date-time' },
      tipo: {
        type: 'string',
        enum: ['aplicacion', 'fertilizacion', 'riego', 'poda', 'raleo', 'cosecha', 'labor', 'analisis']
      },
      producto: { type: 'string', nullable: true },
      principio_activo: { type: 'string', nullable: true },
      dosis: { type: 'string', nullable: true },
      unidad_dosis: { type: 'string', nullable: true, example: 'cc/hl' },
      cantidad: { type: 'string', nullable: true, description: 'Volumen de caldo, horas de riego, kg cosechados...' },
      unidad_cantidad: { type: 'string', nullable: true },
      motivo: { type: 'string', nullable: true, example: 'Grafolita' },
      operador: { type: 'string', nullable: true },
      equipo: { type: 'string', nullable: true },
      carencia_dias: { type: 'integer', nullable: true },
      reingreso_horas: { type: 'integer', nullable: true },
      analisis: { type: 'string', nullable: true, enum: ['suelo', 'agua', 'foliar', 'residuos'] },
      laboratorio: { type: 'string', nullable: true },
      ph: { type: 'string', nullable: true },
      conductividad: { type: 'string', nullable: true, description: 'dS/m' },
      materia_organica: { type: 'string', nullable: true, description: '%' },
      apto: { type: 'boolean', nullable: true },
      documento_url: { type: 'string', nullable: true },
      insumo_id: { type: 'integer', nullable: true },
      cantidad_insumo: { type: 'string', nullable: true, description: 'Lo usado del insumo en este cuartel' },
      observaciones: { type: 'string', nullable: true }
    }
  },
  Certificacion: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      tipo: { type: 'string', enum: ['bpa', 'globalgap', 'organica', 'comercio_justo', 'otra'] },
      nombre: { type: 'string' },
      certificador: { type: 'string', nullable: true },
      numero: { type: 'string', nullable: true },
      alcance: { type: 'string', nullable: true },
      fecha_emision: { type: 'string', format: 'date-time', nullable: true },
      vencimiento: { type: 'string', format: 'date-time', nullable: true },
      proxima_auditoria: { type: 'string', format: 'date-time', nullable: true },
      estado: { type: 'string', enum: ['en_tramite', 'vigente', 'vencida', 'suspendida'] },
      documento_url: { type: 'string', nullable: true },
      publica: { type: 'boolean', description: 'Se muestra en la vitrina mientras está vigente' },
      cumplimiento: { type: 'integer', nullable: true, description: '% de requisitos cumplidos' },
      requisitos: { type: 'array', items: ref('Requisito') }
    }
  },
  Requisito: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      orden: { type: 'integer' },
      area: { type: 'string', nullable: true },
      texto: { type: 'string' },
      cumplido: { type: 'boolean' },
      evidencia: {
        type: 'string',
        nullable: true,
        enum: [
          'aplicacion',
          'fertilizacion',
          'riego',
          'cosecha',
          'analisis_suelo',
          'analisis_agua',
          'analisis_foliar',
          'analisis_residuos'
        ]
      },
      nota: { type: 'string', nullable: true },
      registros: {
        type: 'object',
        nullable: true,
        description: 'Registros del cuaderno de ese tipo en los últimos 12 meses',
        properties: { registros: { type: 'integer' }, ultimo: { type: 'string', nullable: true } }
      }
    }
  },
  Cosechero: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string' },
      dni: { type: 'string', nullable: true },
      telefono: { type: 'string', nullable: true },
      activo: { type: 'boolean' }
    }
  },
  TarifaCosecha: {
    type: 'object',
    properties: {
      modalidad,
      precio: { type: 'string', nullable: true, description: 'Precio por tacho, bin, kilo o jornal' },
      kg_por_unidad: { type: 'string', nullable: true, description: 'Kilos que entran en un tacho o un bin' }
    }
  },
  Tarja: {
    type: 'object',
    description: 'Lo que hizo un cosechero en un cuartel en un día',
    properties: {
      id: { type: 'integer' },
      cosechero_id: { type: 'integer' },
      cosechero: { type: 'string' },
      lote_id: { type: 'integer' },
      cuartel: { type: 'string' },
      fecha: { type: 'string', format: 'date-time' },
      modalidad,
      cantidad: { type: 'string' },
      precio_unidad: { type: 'string' },
      kg_por_unidad: { type: 'string', nullable: true },
      importe: { type: 'string' },
      kg: { type: 'string', nullable: true },
      pagado_en: { type: 'string', format: 'date-time', nullable: true }
    }
  },
  Insumo: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string', example: 'Insecticida X 25 EC' },
      categoria: {
        type: 'string',
        enum: ['fitosanitario', 'fertilizante', 'combustible', 'repuesto', 'envase', 'otro']
      },
      unidad: { type: 'string', enum: ['kg', 'l', 'un'] },
      maquina: { type: 'string', nullable: true },
      bien_id: { type: 'integer', nullable: true },
      principio_activo: { type: 'string', nullable: true },
      carencia_dias: { type: 'integer', nullable: true },
      stock_minimo: { type: 'string', nullable: true },
      activo: { type: 'boolean' },
      stock: { type: 'string', description: 'Suma de los movimientos' },
      ultimo_precio: { type: 'string', nullable: true, description: 'Precio por unidad de la última compra' },
      ultimo_movimiento: { type: 'string', format: 'date-time', nullable: true },
      bajo: { type: 'boolean', description: 'Stock en el mínimo o debajo' }
    }
  },
  MovimientoStock: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      fecha: { type: 'string', format: 'date-time' },
      tipo: { type: 'string', enum: ['compra', 'uso', 'ajuste'] },
      cantidad: { type: 'string', description: 'Positiva entra, negativa sale' },
      precio_unitario: { type: 'string', nullable: true },
      proveedor: { type: 'string', nullable: true },
      nota: { type: 'string', nullable: true },
      cuaderno_id: { type: 'integer', nullable: true, description: 'Uso cargado desde el cuaderno de campo' },
      gastos: { type: 'integer', description: 'Gastos unidos a la compra' },
      importe_gastos: { type: 'string', nullable: true },
      cuartel: { type: 'string', nullable: true }
    }
  },
  DiaClima: {
    type: 'object',
    properties: {
      fecha: { type: 'string', example: '2026-10-21' },
      codigo: { type: 'integer', nullable: true, description: 'Código WMO de Open-Meteo' },
      descripcion: { type: 'string', example: 'Despejado' },
      minima: { type: 'number', nullable: true },
      maxima: { type: 'number', nullable: true },
      lluvia: { type: 'number', nullable: true, description: 'mm' },
      probLluvia: { type: 'number', nullable: true, description: '%' },
      viento: { type: 'number', nullable: true, description: 'km/h' },
      rafagas: { type: 'number', nullable: true, description: 'km/h' },
      helada: { type: 'boolean', description: 'Mínima igual o menor al umbral' },
      granizo: { type: 'boolean' },
      tormenta: { type: 'boolean' }
    }
  },
  ConfigClima: {
    type: 'object',
    properties: {
      umbralHelada: { type: 'number', description: '°C, entre -15 y 10', example: 0 },
      avisar: { type: 'boolean', description: 'Avisos de helada y granizo por N8N' }
    }
  },
  Bien: {
    type: 'object',
    description: 'Maquinaria, herramienta o bien de uso',
    properties: {
      id: { type: 'integer' },
      finca_id: { type: 'integer', nullable: true },
      finca: { type: 'string', nullable: true },
      nombre: { type: 'string' },
      tipo: { type: 'string', enum: ['tractor', 'implemento', 'vehiculo', 'herramienta', 'instalacion', 'otro'] },
      marca: { type: 'string', nullable: true },
      modelo: { type: 'string', nullable: true },
      anio: { type: 'integer', nullable: true },
      serie: { type: 'string', nullable: true },
      cantidad: { type: 'integer' },
      estado: { type: 'string', enum: ['bueno', 'reparacion', 'baja'] },
      fecha_compra: { type: 'string', format: 'date-time', nullable: true },
      valor_compra: { type: 'string', nullable: true },
      notas: { type: 'string', nullable: true },
      service_cada_meses: { type: 'integer', nullable: true },
      ultimo_service: { type: 'string', format: 'date-time', nullable: true },
      proximo_service: { type: 'string', format: 'date-time', nullable: true },
      seguro_vence: { type: 'string', format: 'date-time', nullable: true },
      patente_vence: { type: 'string', format: 'date-time', nullable: true },
      gasto_repuestos: { type: 'string', description: 'Compras de repuestos del bien, últimos 12 meses' },
      gasto_services: { type: 'string', description: 'Costo de los services, últimos 12 meses' }
    }
  },
  ServiceBien: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      fecha: { type: 'string', format: 'date-time' },
      descripcion: { type: 'string' },
      taller: { type: 'string', nullable: true },
      costo: { type: 'string', nullable: true },
      gastos: { type: 'integer', description: 'Gastos que armó' }
    }
  },
  TipoBin: {
    type: 'object',
    description: 'Bins en comodato de una fábrica, con el saldo en la finca',
    properties: {
      id: { type: 'integer' },
      fabrica_nombre: { type: 'string' },
      fabrica_cuit: { type: 'string', nullable: true },
      descripcion: { type: 'string' },
      marca: { type: 'string', nullable: true },
      color: { type: 'string', nullable: true },
      activo: { type: 'boolean' },
      entregados: { type: 'integer', description: 'Vacíos que trajo la fábrica' },
      enviados: { type: 'integer', description: 'Volvieron llenos con los envíos (sin anulados)' },
      retirados: { type: 'integer', description: 'Vacíos que se llevó la fábrica' },
      rotos: { type: 'integer' },
      ajustes: { type: 'integer' },
      saldo: { type: 'integer', description: 'Bins de esa fábrica en la finca' },
      ultimo_movimiento: { type: 'string', format: 'date-time', nullable: true }
    }
  },
  Imagen: {
    type: 'object',
    required: ['imagenBase64'],
    properties: {
      imagenBase64: { type: 'string', description: 'Foto en base64, sin el prefijo data:' },
      mediaType: { type: 'string', example: 'image/jpeg' }
    }
  }
};

const paths = {
  // ---------- Auth ----------
  '/auth/register': {
    post: {
      tags: ['Auth'],
      summary: 'Crear una cuenta',
      description: 'Crea el productor con una finca y un cuartel iniciales y manda el email de verificación.',
      ...publica,
      requestBody: cuerpo({
        type: 'object',
        required: ['nombre', 'email', 'password'],
        properties: {
          nombre: { type: 'string', maxLength: 120 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 6 },
          telefono: { type: 'string', maxLength: 30 },
          zona: { type: 'string', maxLength: 60 },
          cultivoPrincipal: { type: 'string', maxLength: 60 }
        }
      }),
      responses: { 201: ok('Cuenta creada', ref('Sesion')), 400: E400, 409: error('El email ya existe'), 429: E429 }
    }
  },
  '/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Iniciar sesión',
      ...publica,
      requestBody: cuerpo({
        type: 'object',
        required: ['email', 'password'],
        properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } }
      }),
      responses: {
        200: ok('Token JWT (30 días)', ref('Sesion')),
        400: E400,
        401: error('Email o contraseña incorrectos'),
        429: E429
      }
    }
  },
  '/auth/forgot-password': {
    post: {
      tags: ['Auth'],
      summary: 'Pedir el link para recuperar la contraseña',
      description: 'Responde lo mismo exista o no la cuenta, para no revelar qué emails están registrados.',
      ...publica,
      requestBody: cuerpo({ type: 'object', required: ['email'], properties: { email: { type: 'string' } } }),
      responses: { 200: ok('Respuesta genérica', mensaje), 400: E400, 429: E429 }
    }
  },
  '/auth/reset-password': {
    post: {
      tags: ['Auth'],
      summary: 'Poner una contraseña nueva con el token del email',
      ...publica,
      requestBody: cuerpo({
        type: 'object',
        required: ['token', 'password'],
        properties: { token: { type: 'string' }, password: { type: 'string', minLength: 6 } }
      }),
      responses: { 200: ok('Contraseña actualizada', mensaje), 400: error('Token inválido o vencido'), 429: E429 }
    }
  },
  '/auth/verificar-email': {
    post: {
      tags: ['Auth'],
      summary: 'Confirmar el email con el token del link',
      ...publica,
      requestBody: cuerpo({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }),
      responses: { 200: ok('Email confirmado', mensaje), 400: error('Token inválido o vencido'), 429: E429 }
    }
  },
  '/auth/reenviar-verificacion': {
    post: {
      tags: ['Auth'],
      summary: 'Reenviar el email de verificación',
      responses: {
        200: ok('Enviado, o la cuenta ya estaba verificada', {
          type: 'object',
          properties: { yaVerificado: { type: 'boolean' }, message: { type: 'string' } }
        }),
        401: E401,
        429: E429
      }
    }
  },
  '/auth/perfil': {
    get: {
      tags: ['Auth'],
      summary: 'Datos del productor logueado',
      responses: { 200: ok('Perfil', ref('Productor')), 401: E401 }
    },
    put: {
      tags: ['Auth'],
      summary: 'Actualizar el teléfono (WhatsApp)',
      requestBody: cuerpo({ type: 'object', properties: { telefono: { type: 'string', maxLength: 30 } } }),
      responses: { 200: ok('Perfil actualizado', ref('Productor')), 400: E400, 401: E401 }
    }
  },
  '/auth/password': {
    put: {
      tags: ['Auth'],
      summary: 'Cambiar la contraseña',
      requestBody: cuerpo({
        type: 'object',
        required: ['passwordActual', 'passwordNueva'],
        properties: { passwordActual: { type: 'string' }, passwordNueva: { type: 'string', minLength: 6 } }
      }),
      responses: {
        200: ok('Contraseña actualizada', mensaje),
        400: E400,
        401: E401,
        403: error('La contraseña actual no es correcta'),
        429: E429
      }
    }
  },

  // ---------- Mis datos ----------
  '/cuenta/exportar': {
    get: {
      tags: ['Mis datos'],
      summary: 'Descargar todos mis datos en JSON',
      responses: { 200: ok('Todas las tablas del productor', { type: 'object' }), 401: E401 }
    }
  },
  '/cuenta': {
    delete: {
      tags: ['Mis datos'],
      summary: 'Eliminar la cuenta y todos sus datos',
      requestBody: cuerpo({ type: 'object', required: ['password'], properties: { password: { type: 'string' } } }),
      responses: {
        200: ok('Cuenta eliminada', mensaje),
        400: E400,
        401: E401,
        403: error('Contraseña incorrecta'),
        429: E429
      }
    }
  },

  // ---------- Fincas y lotes ----------
  '/fincas': {
    get: {
      tags: ['Fincas y cuarteles'],
      summary: 'Listar fincas',
      responses: { 200: ok('Fincas', lista('Finca')), 401: E401 }
    },
    post: {
      tags: ['Fincas y cuarteles'],
      summary: 'Crear una finca',
      requestBody: cuerpo({
        type: 'object',
        required: ['nombre'],
        properties: { nombre: { type: 'string' }, ubicacion: { type: 'string' } }
      }),
      responses: { 201: ok('Finca creada', ref('Finca')), 400: E400, 401: E401 }
    }
  },
  '/lotes': {
    get: {
      tags: ['Fincas y cuarteles'],
      summary: 'Listar cuarteles',
      parameters: [fincaIdQuery],
      responses: { 200: ok('Cuarteles', lista('Lote')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Fincas y cuarteles'],
      summary: 'Crear un cuartel',
      requestBody: cuerpo({
        type: 'object',
        required: ['nombre', 'fincaId'],
        properties: {
          nombre: { type: 'string' },
          fincaId: { type: 'integer' },
          area: { type: 'number', description: 'Hectáreas' },
          color: schemas.Lote.properties.color,
          cultivo: { type: 'string' },
          riego: schemas.Lote.properties.riego,
          mallaAntigranizo: { type: 'boolean' },
          terreno: schemas.Lote.properties.terreno
        }
      }),
      responses: { 201: ok('Cuartel creado', ref('Lote')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/lotes/{id}/archivar': {
    patch: {
      tags: ['Fincas y cuarteles'],
      summary: 'Archivar un cuartel (conserva su historia)',
      parameters: [idPath],
      responses: {
        200: ok('Archivado', { type: 'object', properties: { id: { type: 'integer' }, activo: { type: 'boolean' } } }),
        401: E401,
        404: E404,
        409: error('Es el único cuartel activo de la finca')
      }
    }
  },
  '/lotes/{id}/restaurar': {
    patch: {
      tags: ['Fincas y cuarteles'],
      summary: 'Volver a activar un cuartel archivado',
      parameters: [idPath],
      responses: {
        200: ok('Restaurado', { type: 'object', properties: { id: { type: 'integer' }, activo: { type: 'boolean' } } }),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Gastos ----------
  '/gastos': {
    get: {
      tags: ['Gastos'],
      summary: 'Listar gastos',
      parameters: [
        fincaIdQuery,
        { name: 'loteId', in: 'query', schema: { type: 'integer' } },
        { name: 'estado', in: 'query', schema: { type: 'string', enum: ['pagado', 'programado'] } }
      ],
      responses: { 200: ok('Gastos, del más nuevo al más viejo', lista('Gasto')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Gastos'],
      summary: 'Registrar un gasto',
      description: 'Si el productor tiene N8N habilitado, el backend avisa por WhatsApp/email.',
      requestBody: cuerpo({
        type: 'object',
        required: ['loteId', 'concepto', 'monto', 'estado'],
        properties: {
          loteId: { type: 'integer' },
          concepto: { type: 'string', maxLength: 120 },
          monto,
          estado: { type: 'string', enum: ['pagado', 'programado'] },
          fecha: { ...fecha, description: 'Obligatoria si el gasto es programado' },
          medioPago: { type: 'string', enum: ['banco', 'efectivo'], description: 'Si no viene, el medio habitual' }
        }
      }),
      responses: { 201: ok('Gasto creado', ref('Gasto')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/gastos/programados': {
    get: {
      tags: ['Gastos'],
      summary: 'Gastos programados (a pagar), por fecha',
      responses: { 200: ok('Gastos programados', lista('Gasto')), 401: E401 }
    }
  },
  '/gastos/{id}': {
    patch: {
      tags: ['Gastos'],
      summary: 'Editar un gasto',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        properties: {
          loteId: { type: 'integer' },
          concepto: { type: 'string' },
          monto,
          estado: { type: 'string', enum: ['pagado', 'programado'] },
          fecha
        }
      }),
      responses: { 200: ok('Gasto editado', ref('Gasto')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Gastos'],
      summary: 'Borrar un gasto',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },
  '/gastos/extraer-factura': {
    post: {
      tags: ['Gastos'],
      summary: 'Leer una factura por foto con IA (Claude)',
      requestBody: cuerpo(ref('Imagen')),
      responses: {
        200: ok('Ítems detectados', {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  concepto: { type: 'string' },
                  monto: { type: 'number' },
                  cantidad: { type: 'number', nullable: true, description: 'Si figura: para sumarlo al stock' },
                  unidad: { type: 'string', nullable: true, enum: ['l', 'kg', 'un'] }
                }
              }
            }
          }
        }),
        400: E400,
        401: E401,
        422: error('No se detectaron ítems'),
        429: E429,
        502: error('Falló la IA')
      }
    }
  },

  // ---------- Ingresos ----------
  '/ingresos': {
    get: {
      tags: ['Ingresos'],
      summary: 'Listar ingresos',
      parameters: [fincaIdQuery],
      responses: { 200: ok('Ingresos', lista('Ingreso')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Ingresos'],
      summary: 'Registrar un ingreso',
      description: 'Si es un cheque (físico o echeq) se agrega solo a la cartera de cheques.',
      requestBody: cuerpo({
        type: 'object',
        required: ['loteId', 'monto', 'tipo'],
        properties: {
          loteId: { type: 'integer' },
          monto,
          tipo: { type: 'string', enum: ['contado', 'transferencia', 'fisico', 'echeq'] },
          estado: { type: 'string', enum: ['normal', 'rechazado'], default: 'normal' },
          conDescuento: { type: 'boolean', description: 'El cheque se descontó en el banco' },
          montoNeto: { type: 'number', description: 'Lo cobrado al descontarlo' },
          fechaCobro: fecha
        }
      }),
      responses: { 201: ok('Ingreso creado', ref('Ingreso')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/ingresos/{id}': {
    patch: {
      tags: ['Ingresos'],
      summary: 'Editar un ingreso',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        properties: { loteId: { type: 'integer' }, monto, fechaCobro: fecha }
      }),
      responses: {
        200: ok('Ingreso editado', ref('Ingreso')),
        400: E400,
        401: E401,
        404: E404,
        409: error('Un ingreso con descuento no puede cambiar de monto')
      }
    },
    delete: {
      tags: ['Ingresos'],
      summary: 'Borrar un ingreso (y su cheque en cartera)',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Cartera ----------
  '/cartera': {
    get: {
      tags: ['Cartera de cheques'],
      summary: 'Cheques en cartera',
      responses: { 200: ok('Cheques', lista('Cheque')), 401: E401 }
    }
  },
  '/cartera/sincronizar': {
    post: {
      tags: ['Cartera de cheques'],
      summary: 'Mandar a N8N los cheques pendientes de cobro',
      responses: { 200: ok('Resultado del envío', { type: 'object' }), 401: E401 }
    }
  },
  '/cartera/{id}/cobrar': {
    patch: {
      tags: ['Cartera de cheques'],
      summary: 'Marcar un cheque como cobrado',
      parameters: [idPath],
      responses: { 200: ok('Cheque cobrado', ref('Cheque')), 401: E401, 404: error('No existe o ya estaba cobrado') }
    }
  },

  // ---------- Inversiones ----------
  '/inversiones': {
    get: {
      tags: ['Inversiones'],
      summary: 'Listar inversiones',
      responses: { 200: ok('Inversiones', lista('Inversion')), 401: E401 }
    },
    post: {
      tags: ['Inversiones'],
      summary: 'Registrar la compra de una ON',
      requestBody: cuerpo({
        type: 'object',
        required: ['ticker', 'monto'],
        properties: { ticker: { type: 'string' }, monto }
      }),
      responses: { 201: ok('Inversión creada', ref('Inversion')), 400: E400, 401: E401 }
    }
  },
  '/inversiones/{id}/vender': {
    patch: {
      tags: ['Inversiones'],
      summary: 'Registrar la venta de una ON',
      parameters: [idPath],
      requestBody: cuerpo({ type: 'object', required: ['montoVenta'], properties: { montoVenta: monto } }),
      responses: { 200: ok('Vendida', ref('Inversion')), 400: E400, 401: E401, 404: error('No existe o ya se vendió') }
    }
  },

  // ---------- Resumen ----------
  '/resumen': {
    get: {
      tags: ['Resumen'],
      summary: 'Totales del estado de resultados',
      parameters: [fincaIdQuery],
      responses: { 200: ok('Resumen', ref('Resumen')), 400: E400, 401: E401 }
    }
  },
  '/resumen/proyeccion': {
    get: {
      tags: ['Resumen'],
      summary: 'Proyección de liquidez',
      parameters: [fincaIdQuery],
      responses: { 200: ok('Proyección', ref('Proyeccion')), 400: E400, 401: E401 }
    }
  },

  // ---------- Config N8N ----------
  '/config/n8n': {
    get: {
      tags: ['N8N'],
      summary: 'Ver la configuración del webhook',
      responses: { 200: ok('Config', ref('ConfigN8N')), 401: E401 }
    },
    put: {
      tags: ['N8N'],
      summary: 'Guardar la configuración del webhook',
      requestBody: cuerpo(ref('ConfigN8N')),
      responses: { 200: ok('Config guardada', ref('ConfigN8N')), 401: E401 }
    }
  },
  '/config/n8n/test': {
    post: {
      tags: ['N8N'],
      summary: 'Mandar un evento de prueba al webhook',
      responses: { 200: ok('Resultado del envío', { type: 'object' }), 401: E401 }
    }
  },

  // ---------- Red de Productores ----------
  '/red/resumen': {
    get: {
      tags: ['Red de Productores'],
      summary: 'Cantidad de productores en la red y en mi zona',
      description: 'Solo devuelve cantidades, ningún dato de otros productores.',
      responses: {
        200: ok('Resumen de la red', {
          type: 'object',
          properties: {
            productores: { type: 'integer', description: 'Productores registrados en AgroTech' },
            zona: { type: 'string', nullable: true, description: 'Zona del productor que consulta' },
            enTuZona: { type: 'integer', description: 'Productores de esa zona, incluido el que consulta' }
          }
        }),
        401: E401
      }
    }
  },
  '/red/alertas': {
    get: {
      tags: ['Red de Productores'],
      summary: 'Alertas de la red',
      parameters: [zonaQuery],
      responses: { 200: ok('Alertas', lista('Alerta')), 401: E401 }
    },
    post: {
      tags: ['Red de Productores'],
      summary: 'Publicar una alerta y avisar a la zona',
      requestBody: cuerpo({
        type: 'object',
        required: ['tipo', 'zona', 'descripcion'],
        properties: {
          tipo: schemas.Alerta.properties.tipo,
          zona: { type: 'string' },
          cultivo: { type: 'string' },
          descripcion: { type: 'string' }
        }
      }),
      responses: {
        201: ok('Alerta creada', {
          type: 'object',
          properties: { alerta: ref('Alerta'), notificacion: ref('Notificacion') }
        }),
        400: E400,
        401: E401
      }
    }
  },
  '/red/escanear-planta': {
    post: {
      tags: ['Red de Productores'],
      summary: 'Diagnosticar una plaga por foto con IA',
      requestBody: cuerpo(ref('Imagen')),
      responses: {
        200: ok('Diagnóstico', { type: 'object' }),
        400: E400,
        401: E401,
        429: E429,
        502: error('Falló la IA')
      }
    }
  },
  '/red/alertas/{id}/resolver': {
    patch: {
      tags: ['Red de Productores'],
      summary: 'Marcar una alerta propia como resuelta',
      parameters: [idPath],
      responses: {
        200: ok('Resuelta', { type: 'object', properties: { id: { type: 'integer' }, estado: { type: 'string' } } }),
        401: E401,
        404: E404
      }
    }
  },
  '/red/trueques': {
    get: {
      tags: ['Red de Productores'],
      summary: 'Ofertas de trueque',
      parameters: [zonaQuery],
      responses: { 200: ok('Ofertas', lista('Trueque')), 401: E401 }
    },
    post: {
      tags: ['Red de Productores'],
      summary: 'Publicar una oferta de trueque',
      requestBody: cuerpo({
        type: 'object',
        required: ['tipo', 'titulo', 'zona'],
        properties: {
          tipo: schemas.Trueque.properties.tipo,
          titulo: { type: 'string' },
          descripcion: { type: 'string' },
          zona: { type: 'string' }
        }
      }),
      responses: {
        201: ok('Oferta creada', {
          type: 'object',
          properties: { trueque: ref('Trueque'), notificacion: ref('Notificacion') }
        }),
        400: E400,
        401: E401
      }
    }
  },
  '/red/trueques/{id}/contactar': {
    post: {
      tags: ['Red de Productores'],
      summary: 'Avisar por WhatsApp al autor de una oferta',
      parameters: [idPath],
      responses: {
        200: ok('Aviso enviado', {
          type: 'object',
          properties: { success: { type: 'boolean' }, autor: { type: 'string' } }
        }),
        400: error('Es una oferta propia o falta tu teléfono'),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Envíos ----------
  '/envios': {
    get: {
      tags: ['Envíos'],
      summary: 'Listar envíos, del más nuevo al más viejo',
      parameters: [
        {
          name: 'estado',
          in: 'query',
          schema: { type: 'string', enum: ['cargado', 'dtv_registrado', 'entregado', 'anulado'] }
        },
        { name: 'loteId', in: 'query', schema: { type: 'integer' } }
      ],
      responses: { 200: ok('Envíos', lista('Envio')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Envíos'],
      summary: 'Cargar un envío',
      description: 'Queda en estado `cargado`. Con estos datos se emite después el DTV-e en ARCA.',
      requestBody: cuerpo({ ...envioCuerpo, required: ['loteId', 'fecha', 'kg', 'destinoNombre'] }),
      responses: { 201: ok('Envío cargado', ref('Envio')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/envios/{id}': {
    get: {
      tags: ['Envíos'],
      summary: 'Ver un envío',
      parameters: [idPath],
      responses: { 200: ok('Envío', ref('Envio')), 401: E401, 404: E404 }
    },
    patch: {
      tags: ['Envíos'],
      summary: 'Editar un envío (solo mientras está cargado)',
      description:
        'Con el DTV-e registrado los datos ya se declararon en ARCA: si cambió algo, se anula y se carga de nuevo.',
      parameters: [idPath],
      requestBody: cuerpo(envioCuerpo),
      responses: {
        200: ok('Envío editado', ref('Envio')),
        400: E400,
        401: E401,
        404: E404,
        409: error('El envío ya no está cargado')
      }
    }
  },
  '/envios/{id}/dtv': {
    patch: {
      tags: ['Envíos'],
      summary: 'Registrar el DTV-e emitido en ARCA',
      description: 'AgroTech no emite el DTV-e ni pide la clave fiscal: solo guarda su número y vencimiento.',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['numero', 'vencimiento'],
        properties: { numero: { type: 'string', maxLength: 40 }, vencimiento: fecha }
      }),
      responses: {
        200: ok('DTV-e registrado', ref('Envio')),
        400: E400,
        401: E401,
        404: E404,
        409: error('El envío está entregado o anulado')
      }
    }
  },
  '/envios/{id}/entregar': {
    patch: {
      tags: ['Envíos'],
      summary: 'Marcar la llegada con los kg del ticket de balanza',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['kgBalanza'],
        properties: { kgBalanza: { type: 'number', minimum: 0, exclusiveMinimum: true } }
      }),
      responses: {
        200: ok('Entregado', ref('Envio')),
        400: E400,
        401: E401,
        404: E404,
        409: error('Falta el DTV-e o el envío ya está cerrado')
      }
    }
  },
  '/envios/{id}/anular': {
    patch: {
      tags: ['Envíos'],
      summary: 'Anular un envío (nunca se borra)',
      parameters: [idPath],
      requestBody: cuerpo({ type: 'object', properties: { motivo: { type: 'string', maxLength: 200 } } }, false),
      responses: {
        200: ok('Anulado', ref('Envio')),
        400: E400,
        401: E401,
        404: E404,
        409: error('El envío ya está entregado o anulado')
      }
    }
  },

  // ---------- Remitos ----------
  '/remitos/talonario': {
    get: {
      tags: ['Remitos'],
      summary: 'Talonario vigente (CAI de autoimpresor) y su estado',
      description: 'Devuelve `talonario: null` mientras no se cargue el CAI: el remito está apagado.',
      responses: { 200: ok('Talonario', ref('Talonario')), 401: E401 }
    },
    post: {
      tags: ['Remitos'],
      summary: 'Cargar el CAI de autoimpresor (activa el remito)',
      description: 'Si había un talonario, queda inactivo y el nuevo pasa a ser el vigente.',
      requestBody: cuerpo({
        type: 'object',
        required: [
          'puntoVenta',
          'numeroDesde',
          'numeroHasta',
          'cai',
          'caiVencimiento',
          'emisorRazonSocial',
          'emisorCuit',
          'emisorDomicilio',
          'emisorCondicionIva'
        ],
        properties: {
          puntoVenta: { type: 'integer', minimum: 1, maximum: 99999, example: 2 },
          numeroDesde: { type: 'integer', minimum: 1, example: 1 },
          numeroHasta: { type: 'integer', example: 500 },
          cai: { type: 'string', pattern: '^[0-9]{14}$', example: '12345678901234' },
          caiVencimiento: fecha,
          emisorRazonSocial: { type: 'string', maxLength: 120 },
          emisorCuit: { type: 'string', example: '20-12345678-6' },
          emisorDomicilio: { type: 'string', maxLength: 160 },
          emisorCondicionIva: { type: 'string', enum: ['responsable_inscripto', 'monotributo', 'exento'] },
          emisorIibb: { type: 'string', maxLength: 30 },
          emisorInicioActividades: fecha
        }
      }),
      responses: {
        201: ok('Talonario cargado', ref('Talonario')),
        400: E400,
        401: E401,
        409: error('El rango ya se usó en ese punto de venta')
      }
    },
    patch: {
      tags: ['Remitos'],
      summary: 'Corregir los datos del emisor (membrete) sin tocar el CAI',
      description: 'Vale para los remitos que se emitan desde ahora; los ya emitidos guardan su copia.',
      requestBody: cuerpo({
        type: 'object',
        required: ['emisorRazonSocial', 'emisorCuit', 'emisorDomicilio', 'emisorCondicionIva'],
        properties: {
          emisorRazonSocial: { type: 'string', maxLength: 120 },
          emisorCuit: { type: 'string', example: '20-12345678-6' },
          emisorDomicilio: { type: 'string', maxLength: 160, example: 'Calle 1 123, Tunuyán, Mendoza' },
          emisorCondicionIva: { type: 'string', enum: ['responsable_inscripto', 'monotributo', 'exento'] },
          emisorIibb: { type: 'string', maxLength: 30 },
          emisorInicioActividades: fecha
        }
      }),
      responses: {
        200: ok('Membrete actualizado', ref('Talonario')),
        400: E400,
        401: E401,
        404: error('Todavía no se cargó el CAI')
      }
    }
  },
  '/remitos': {
    get: {
      tags: ['Remitos'],
      summary: 'Listar remitos',
      responses: { 200: ok('Remitos', lista('Remito')), 401: E401 }
    },
    post: {
      tags: ['Remitos'],
      summary: 'Emitir el remito R de un envío',
      description:
        'El envío tiene que tener el DTV-e registrado. Toma el próximo número del talonario y controla CAI vigente, rango y fecha correlativa.',
      requestBody: cuerpo({
        type: 'object',
        required: ['envioId'],
        properties: {
          envioId: { type: 'integer' },
          fecha: { ...fecha, description: 'Por defecto, hoy (hora argentina)' },
          destinoDomicilio: { type: 'string', maxLength: 160 },
          destinoCondicionIva: { type: 'string', enum: ['responsable_inscripto', 'monotributo', 'exento'] }
        }
      }),
      responses: {
        201: ok('Remito emitido', ref('Remito')),
        400: E400,
        401: E401,
        404: E404,
        409: error('Sin CAI, CAI vencido, rango agotado, fecha anterior, envío sin DTV-e o con remito vigente')
      }
    }
  },
  '/remitos/{id}': {
    get: {
      tags: ['Remitos'],
      summary: 'Ver un remito',
      parameters: [idPath],
      responses: { 200: ok('Remito', ref('Remito')), 401: E401, 404: E404 }
    }
  },
  '/remitos/{id}/anular': {
    patch: {
      tags: ['Remitos'],
      summary: 'Anular un remito (el número queda usado)',
      parameters: [idPath],
      requestBody: cuerpo({ type: 'object', properties: { motivo: { type: 'string', maxLength: 200 } } }, false),
      responses: { 200: ok('Anulado', ref('Remito')), 400: E400, 401: E401, 404: error('No existe o ya está anulado') }
    }
  },

  // ---------- Compradores ----------
  '/compradores': {
    get: {
      tags: ['Compradores'],
      summary: 'Agenda de compradores',
      parameters: [
        {
          name: 'estado',
          in: 'query',
          schema: { type: 'string', enum: ['a_contactar', 'contactado', 'cotizado', 'cerrado', 'descartado'] }
        }
      ],
      responses: { 200: ok('Compradores', lista('Comprador')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Compradores'],
      summary: 'Agregar un comprador',
      requestBody: cuerpo({ ...compradorCuerpo, required: ['nombre'] }),
      responses: { 201: ok('Comprador agregado', ref('Comprador')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/compradores/{id}': {
    patch: {
      tags: ['Compradores'],
      summary: 'Editar un comprador (estado, cotización, notas)',
      parameters: [idPath],
      requestBody: cuerpo(compradorCuerpo),
      responses: { 200: ok('Comprador editado', ref('Comprador')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Compradores'],
      summary: 'Borrar un comprador de la agenda',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Vitrina (privada) ----------
  '/vitrina': {
    get: {
      tags: ['Vitrina'],
      summary: 'Mi vitrina (null si todavía no la armé)',
      responses: { 200: ok('Vitrina', ref('Vitrina')), 401: E401 }
    },
    put: {
      tags: ['Vitrina'],
      summary: 'Crear o actualizar mi vitrina',
      description: 'El slug se arma solo desde el nombre si no se manda. `publicada: false` la oculta.',
      requestBody: cuerpo({
        type: 'object',
        required: ['nombrePublico'],
        properties: {
          nombrePublico: { type: 'string', maxLength: 120 },
          slug: { type: 'string', maxLength: 60 },
          descripcion: { type: 'string', maxLength: 500 },
          zona: { type: 'string', maxLength: 60 },
          whatsapp: { type: 'string', maxLength: 30 },
          email: { type: 'string', format: 'email' },
          publicada: { type: 'boolean' }
        }
      }),
      responses: {
        200: ok('Vitrina guardada', ref('Vitrina')),
        400: E400,
        401: E401,
        409: error('Esa dirección ya la usa otro productor')
      }
    }
  },
  '/vitrina/productos': {
    get: {
      tags: ['Vitrina'],
      summary: 'Mis productos por lote',
      responses: { 200: ok('Productos', lista('ProductoVitrina')), 401: E401 }
    },
    post: {
      tags: ['Vitrina'],
      summary: 'Publicar un producto (se genera su código para el QR)',
      requestBody: cuerpo({ ...productoCuerpo, required: ['nombre'] }),
      responses: { 201: ok('Producto creado', ref('ProductoVitrina')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/vitrina/productos/{id}': {
    patch: {
      tags: ['Vitrina'],
      summary: 'Editar un producto o despublicarlo',
      parameters: [idPath],
      requestBody: cuerpo(productoCuerpo),
      responses: { 200: ok('Producto editado', ref('ProductoVitrina')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Vitrina'],
      summary: 'Borrar un producto (su QR deja de funcionar)',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Vitrina pública (sin login) ----------
  '/vitrina-publica/{slug}': {
    get: {
      tags: ['Vitrina pública'],
      summary: 'Página pública del productor con sus productos',
      ...publica,
      parameters: [slugPath],
      responses: {
        200: ok('Vitrina', {
          allOf: [ref('Vitrina'), { type: 'object', properties: { productos: lista('ProductoVitrina') } }]
        }),
        404: error('No existe o no está publicada')
      }
    }
  },
  '/vitrina-publica/{slug}/productos/{codigo}': {
    get: {
      tags: ['Vitrina pública'],
      summary: 'Lo que abre el QR: trazabilidad del lote',
      ...publica,
      parameters: [slugPath, { name: 'codigo', in: 'path', required: true, schema: { type: 'string' } }],
      responses: {
        200: ok('Producto', {
          type: 'object',
          properties: { vitrina: ref('Vitrina'), producto: ref('ProductoVitrina') }
        }),
        404: E404
      }
    }
  },
  '/vitrina-publica/{slug}/consultas': {
    post: {
      tags: ['Vitrina pública'],
      summary: 'Mandar una consulta al productor',
      description: 'Entra en su agenda de compradores y le llega un aviso por N8N. Máximo 5 por hora por conexión.',
      ...publica,
      parameters: [slugPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['nombre', 'mensaje'],
        properties: {
          nombre: { type: 'string', maxLength: 120 },
          empresa: { type: 'string', maxLength: 120 },
          telefono: { type: 'string', maxLength: 30 },
          email: { type: 'string', format: 'email' },
          ciudad: { type: 'string', maxLength: 80 },
          mensaje: { type: 'string', maxLength: 1000 },
          codigo: { type: 'string', description: 'Código del producto, si consulta por uno' }
        }
      }),
      responses: {
        201: ok('Consulta enviada', { type: 'object', properties: { ok: { type: 'boolean' } } }),
        400: E400,
        404: error('Vitrina no encontrada'),
        429: E429
      }
    }
  },

  // ---------- Precios de insumos ----------
  '/insumos/precios': {
    get: {
      tags: ['Insumos'],
      summary: 'Mi lista de precios de insumos (del más nuevo al más viejo)',
      responses: { 200: ok('Precios', lista('PrecioInsumo')), 401: E401 }
    },
    post: {
      tags: ['Insumos'],
      summary: 'Guardar uno o varios precios',
      description: 'Manda un precio suelto o `{ precios: [...] }` (hasta 100). La fecha por defecto es hoy.',
      requestBody: cuerpo({
        type: 'object',
        properties: {
          precios: {
            type: 'array',
            items: {
              type: 'object',
              required: ['nombre', 'unidad', 'precio'],
              properties: {
                nombre: { type: 'string', maxLength: 120 },
                unidad: { type: 'string', enum: ['kg', 'un', 'l'] },
                precio: { type: 'number', description: 'Por kg, unidad o litro' },
                presentacion: { type: 'string', maxLength: 80 },
                precioPresentacion: { type: 'number' },
                proveedor: { type: 'string', maxLength: 120 },
                fecha,
                ivaIncluido: { type: 'boolean' },
                origen: { type: 'string', enum: ['manual', 'ia'] }
              }
            }
          }
        }
      }),
      responses: { 201: ok('Precios guardados', lista('PrecioInsumo')), 400: E400, 401: E401 }
    }
  },
  '/insumos/precios/{id}': {
    delete: {
      tags: ['Insumos'],
      summary: 'Borrar un precio',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },
  '/insumos/extraer-cotizacion': {
    post: {
      tags: ['Insumos'],
      summary: 'Leer una cotización (foto o PDF) con IA',
      description:
        'Devuelve los precios por kg, unidad o litro para revisar. No guarda nada. Acepta JPG, PNG, WebP y PDF.',
      requestBody: cuerpo({
        type: 'object',
        required: ['archivoBase64', 'mediaType'],
        properties: {
          archivoBase64: { type: 'string', description: 'Archivo en base64, sin el prefijo data:' },
          mediaType: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] }
        }
      }),
      responses: {
        200: ok('Precios leídos', {
          type: 'object',
          properties: {
            proveedor: { type: 'string', nullable: true },
            fecha: { type: 'string', nullable: true },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  descripcion: { type: 'string' },
                  presentacion: { type: 'string', nullable: true },
                  unidad: { type: 'string', enum: ['kg', 'un', 'l'] },
                  precioPresentacion: { type: 'number' },
                  precio: { type: 'number', description: 'Por kg, unidad o litro' },
                  ivaIncluido: { type: 'boolean', nullable: true }
                }
              }
            }
          }
        }),
        400: E400,
        401: E401,
        422: error('No se encontraron precios'),
        429: E429,
        502: error('Falló la IA')
      }
    }
  },

  // ---------- Cuaderno de campo ----------
  '/cuaderno': {
    get: {
      tags: ['Cuaderno de campo'],
      summary: 'Registros del cuaderno (hasta 1000, del más nuevo al más viejo)',
      parameters: [
        { name: 'loteId', in: 'query', schema: { type: 'integer' } },
        {
          name: 'tipo',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['aplicacion', 'fertilizacion', 'riego', 'poda', 'raleo', 'cosecha', 'labor', 'analisis']
          }
        },
        { name: 'desde', in: 'query', schema: fecha },
        { name: 'hasta', in: 'query', schema: fecha }
      ],
      responses: { 200: ok('Registros', lista('RegistroCampo')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Cuaderno de campo'],
      summary: 'Cargar un registro en uno o varios cuarteles',
      description: 'La fecha no puede ser futura. En las aplicaciones el producto es obligatorio.',
      requestBody: cuerpo({ ...registroCuerpo, required: ['loteIds', 'fecha', 'tipo'] }),
      responses: { 201: ok('Registros creados', lista('RegistroCampo')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/cuaderno/carencias': {
    get: {
      tags: ['Cuaderno de campo'],
      summary: 'Cuarteles dentro del período de carencia (no se pueden cosechar)',
      responses: {
        200: ok('Carencias vigentes', {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              lote_id: { type: 'integer' },
              cuartel: { type: 'string' },
              producto: { type: 'string' },
              fecha: { type: 'string', format: 'date-time' },
              carencia_dias: { type: 'integer' },
              cosecha_desde: { type: 'string', format: 'date-time' }
            }
          }
        }),
        401: E401
      }
    }
  },
  '/cuaderno/{id}': {
    patch: {
      tags: ['Cuaderno de campo'],
      summary: 'Editar un registro',
      parameters: [idPath],
      requestBody: cuerpo(registroCuerpo),
      responses: { 200: ok('Registro editado', ref('RegistroCampo')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Cuaderno de campo'],
      summary: 'Borrar un registro',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Certificaciones ----------
  '/certificaciones/plantillas': {
    get: {
      tags: ['Certificaciones'],
      summary: 'Plantillas de checklist disponibles (orientativas)',
      responses: { 200: ok('Plantillas', { type: 'array', items: { type: 'object' } }), 401: E401 }
    }
  },
  '/certificaciones': {
    get: {
      tags: ['Certificaciones'],
      summary: 'Mis certificaciones con su checklist, cumplimiento y evidencia',
      responses: { 200: ok('Certificaciones', lista('Certificacion')), 401: E401 }
    },
    post: {
      tags: ['Certificaciones'],
      summary: 'Agregar una certificación (copia el checklist de la plantilla del tipo)',
      requestBody: cuerpo({
        ...certificacionCuerpo,
        required: ['tipo'],
        properties: {
          ...certificacionCuerpo.properties,
          conPlantilla: { type: 'boolean', description: 'false = sin checklist inicial' }
        }
      }),
      responses: { 201: ok('Certificación creada', ref('Certificacion')), 400: E400, 401: E401 }
    }
  },
  '/certificaciones/{id}': {
    patch: {
      tags: ['Certificaciones'],
      summary: 'Editar una certificación',
      description: 'Si cambia el vencimiento o la próxima auditoría, el aviso por N8N vuelve a programarse.',
      parameters: [idPath],
      requestBody: cuerpo(certificacionCuerpo),
      responses: { 200: ok('Certificación editada', ref('Certificacion')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Certificaciones'],
      summary: 'Borrar una certificación y su checklist',
      parameters: [idPath],
      responses: {
        200: ok('Borrada', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },
  '/certificaciones/{id}/requisitos': {
    post: {
      tags: ['Certificaciones'],
      summary: 'Agregar un requisito al checklist',
      parameters: [idPath],
      requestBody: cuerpo({ ...requisitoCuerpo, required: ['texto'] }),
      responses: { 201: ok('Requisito agregado', ref('Requisito')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/certificaciones/{id}/requisitos/{requisito}': {
    patch: {
      tags: ['Certificaciones'],
      summary: 'Editar un requisito o marcarlo cumplido',
      parameters: [idPath, requisitoPath],
      requestBody: cuerpo(requisitoCuerpo),
      responses: { 200: ok('Requisito editado', ref('Requisito')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Certificaciones'],
      summary: 'Quitar un requisito del checklist',
      parameters: [idPath, requisitoPath],
      responses: {
        200: ok('Quitado', { type: 'object', properties: { id: { type: 'integer' } } }),
        401: E401,
        404: E404
      }
    }
  },

  // ---------- Cosecha a destajo ----------
  '/cosecha/cosecheros': {
    get: {
      tags: ['Cosecha a destajo'],
      summary: 'Cosecheros (activos primero)',
      responses: { 200: ok('Cosecheros', lista('Cosechero')), 401: E401 }
    },
    post: {
      tags: ['Cosecha a destajo'],
      summary: 'Agregar un cosechero',
      requestBody: cuerpo({ ...cosecheroCuerpo, required: ['nombre'] }),
      responses: { 201: ok('Cosechero', ref('Cosechero')), 400: E400, 401: E401 }
    }
  },
  '/cosecha/cosecheros/{id}': {
    patch: {
      tags: ['Cosecha a destajo'],
      summary: 'Editar un cosechero o darlo de baja',
      parameters: [idPath],
      requestBody: cuerpo(cosecheroCuerpo),
      responses: { 200: ok('Cosechero', ref('Cosechero')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Cosecha a destajo'],
      summary: 'Borrar un cosechero sin tarjas',
      parameters: [idPath],
      responses: {
        200: ok('Borrado', borrado),
        401: E401,
        404: E404,
        409: error('Tiene tarjas: hay que darlo de baja')
      }
    }
  },
  '/cosecha/tarifas': {
    get: {
      tags: ['Cosecha a destajo'],
      summary: 'Precio por defecto de cada modalidad y kilos por tacho o bin',
      responses: { 200: ok('Tarifas', lista('TarifaCosecha')), 401: E401 }
    },
    put: {
      tags: ['Cosecha a destajo'],
      summary: 'Guardar tarifas',
      requestBody: cuerpo({
        type: 'array',
        items: {
          type: 'object',
          required: ['modalidad', 'precio'],
          properties: { modalidad, precio: { type: 'number', minimum: 0 }, kgPorUnidad: { type: 'number' } }
        }
      }),
      responses: { 200: ok('Tarifas', lista('TarifaCosecha')), 400: E400, 401: E401 }
    }
  },
  '/cosecha/tarjas': {
    get: {
      tags: ['Cosecha a destajo'],
      summary: 'Tarjas cargadas (hasta 2000)',
      parameters: [
        { name: 'fecha', in: 'query', schema: fecha },
        { name: 'desde', in: 'query', schema: fecha },
        { name: 'hasta', in: 'query', schema: fecha },
        { name: 'loteId', in: 'query', schema: { type: 'integer' } },
        { name: 'cosecheroId', in: 'query', schema: { type: 'integer' } }
      ],
      responses: { 200: ok('Tarjas', lista('Tarja')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['Cosecha a destajo'],
      summary: 'Cargar la tarja del día de un cuartel',
      description:
        'Una fila por cosechero. Reemplaza la tarja que ya tenía ese día en ese cuartel con la misma modalidad; ' +
        'con cantidad 0 la borra. Lo ya pagado no se puede cambiar (409). Sin precioUnidad usa la tarifa guardada.',
      requestBody: cuerpo({
        type: 'object',
        required: ['fecha', 'loteId', 'modalidad', 'filas'],
        properties: {
          fecha,
          loteId: { type: 'integer' },
          modalidad,
          precioUnidad: { type: 'number', minimum: 0 },
          kgPorUnidad: { type: 'number' },
          filas: {
            type: 'array',
            items: {
              type: 'object',
              properties: { cosecheroId: { type: 'integer' }, cantidad: { type: 'number', minimum: 0 } }
            }
          }
        }
      }),
      responses: {
        201: ok('Guardada', {
          type: 'object',
          properties: { guardadas: { type: 'integer' }, borradas: { type: 'integer' } }
        }),
        400: E400,
        401: E401,
        404: E404,
        409: error('Alguna ya está pagada')
      }
    }
  },
  '/cosecha/tarjas/{id}': {
    delete: {
      tags: ['Cosecha a destajo'],
      summary: 'Borrar una tarja sin pagar',
      parameters: [idPath],
      responses: { 200: ok('Borrada', borrado), 401: E401, 404: E404, 409: error('Ya está pagada') }
    }
  },
  '/cosecha/liquidacion': {
    get: {
      tags: ['Cosecha a destajo'],
      summary: 'Liquidación del período por cosechero (unidades, kilos, importe, pagado y pendiente)',
      parameters: rangoQuery,
      responses: { 200: ok('Liquidación', { type: 'object' }), 400: E400, 401: E401 }
    }
  },
  '/cosecha/liquidacion/pagar': {
    post: {
      tags: ['Cosecha a destajo'],
      summary: 'Marcar como pagado lo pendiente del período',
      description: 'Con registrarGasto (por defecto true) carga el pago como gasto pagado en cada cuartel.',
      requestBody: cuerpo({
        ...pagoCuerpo,
        properties: { ...pagoCuerpo.properties, fechaPago: fecha, registrarGasto: { type: 'boolean' } }
      }),
      responses: {
        200: ok('Pagado', {
          type: 'object',
          properties: { tarjas: { type: 'integer' }, importe: { type: 'number' }, gastos: { type: 'integer' } }
        }),
        400: E400,
        401: E401
      }
    }
  },
  '/cosecha/liquidacion/deshacer-pago': {
    post: {
      tags: ['Cosecha a destajo'],
      summary: 'Volver a pendiente lo marcado como pagado (el gasto se borra a mano)',
      requestBody: cuerpo(pagoCuerpo),
      responses: {
        200: ok('Deshecho', { type: 'object', properties: { tarjas: { type: 'integer' } } }),
        400: E400,
        401: E401
      }
    }
  },
  '/cosecha/rendimiento': {
    get: {
      tags: ['Cosecha a destajo'],
      summary: 'Kilos cosechados por cuartel y por hectárea en el período',
      parameters: rangoQuery,
      responses: { 200: ok('Rendimiento', { type: 'array', items: { type: 'object' } }), 400: E400, 401: E401 }
    }
  },

  // ---------- Stock de insumos ----------
  '/stock': {
    get: {
      tags: ['Stock de insumos'],
      summary: 'Insumos con su stock, último precio y si están bajo el mínimo',
      responses: { 200: ok('Insumos', lista('Insumo')), 401: E401 }
    }
  },
  '/stock/insumos': {
    post: {
      tags: ['Stock de insumos'],
      summary: 'Agregar un insumo',
      requestBody: cuerpo({ ...insumoCuerpo, required: ['nombre', 'unidad'] }),
      responses: { 201: ok('Insumo', ref('Insumo')), 400: E400, 401: E401, 409: error('Ya hay uno con ese nombre') }
    }
  },
  '/stock/insumos/{id}': {
    patch: {
      tags: ['Stock de insumos'],
      summary: 'Editar un insumo o darlo de baja',
      parameters: [idPath],
      requestBody: cuerpo(insumoCuerpo),
      responses: { 200: ok('Insumo', ref('Insumo')), 400: E400, 401: E401, 404: E404, 409: error('Nombre repetido') }
    },
    delete: {
      tags: ['Stock de insumos'],
      summary: 'Borrar un insumo sin movimientos',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: error('Tiene movimientos: darlo de baja') }
    }
  },
  '/stock/insumos/{id}/movimientos': {
    get: {
      tags: ['Stock de insumos'],
      summary: 'Movimientos de un insumo (hasta 500)',
      parameters: [idPath],
      responses: { 200: ok('Movimientos', lista('MovimientoStock')), 401: E401 }
    }
  },
  '/stock/movimientos': {
    post: {
      tags: ['Stock de insumos'],
      summary: 'Cargar una compra, un uso o un ajuste por inventario',
      description:
        'La compra suma (con precioUnitario o precioTotal; guardarPrecio la agrega a la lista de precios), el uso resta ' +
        'y el ajuste recibe stockContado. Si el insumo queda en el mínimo, avisa por N8N (evento stock_bajo).',
      requestBody: cuerpo({
        type: 'object',
        required: ['insumoId', 'tipo'],
        properties: {
          insumoId: { type: 'integer' },
          tipo: { type: 'string', enum: ['compra', 'uso', 'ajuste'] },
          fecha,
          cantidad: { type: 'number', description: 'Compra o uso, siempre positiva' },
          stockContado: { type: 'number', description: 'Ajuste: lo que hay en el depósito' },
          precioUnitario: { type: 'number' },
          precioTotal: { type: 'number' },
          guardarPrecio: { type: 'boolean' },
          gasto: gastoDeCompra,
          proveedor: { type: 'string', maxLength: 120 },
          nota: { type: 'string', maxLength: 300 }
        }
      }),
      responses: {
        201: ok('Movimiento', {
          type: 'object',
          properties: {
            movimiento: ref('MovimientoStock'),
            gastos: { type: 'array', items: { type: 'object' } },
            insumo: ref('Insumo')
          }
        }),
        400: E400,
        401: E401,
        404: E404
      }
    }
  },
  '/stock/movimientos/{id}/gasto': {
    post: {
      tags: ['Stock de insumos'],
      summary: 'Unir una compra ya cargada a su gasto (o armárselo)',
      description: 'Para corregir lo que quedó cargado dos veces, en Gastos y en Stock.',
      parameters: [idPath],
      requestBody: cuerpo(gastoDeCompra),
      responses: {
        200: ok('Gastos', { type: 'object', properties: { gastos: { type: 'array', items: { type: 'object' } } } }),
        400: E400,
        401: E401,
        404: E404,
        409: error('La compra o el gasto ya están unidos')
      }
    }
  },
  '/stock/maquinas': {
    get: {
      tags: ['Stock de insumos'],
      summary: 'Lo comprado para cada máquina en los últimos 12 meses',
      responses: { 200: ok('Máquinas', { type: 'array', items: { type: 'object' } }), 401: E401 }
    }
  },
  '/stock/movimientos/{id}': {
    delete: {
      tags: ['Stock de insumos'],
      summary: 'Borrar un movimiento (los usos del cuaderno se borran desde el cuaderno)',
      description: 'Los gastos que armó la compra se borran con ella; un gasto que ya existía queda desvinculado.',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: error('Viene del cuaderno') }
    }
  },

  // ---------- Clima ----------
  '/clima/fincas': {
    get: {
      tags: ['Clima'],
      summary: 'Fincas con su ubicación y la configuración de avisos',
      responses: { 200: ok('Fincas', { type: 'object' }), 401: E401 }
    }
  },
  '/clima/fincas/{id}/ubicacion': {
    put: {
      tags: ['Clima'],
      summary: 'Ubicar una finca (latitud y longitud en null la borra)',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['latitud', 'longitud'],
        properties: {
          latitud: { type: 'number', nullable: true, example: -33.57 },
          longitud: { type: 'number', nullable: true, example: -69.02 },
          lugar: { type: 'string', maxLength: 120, example: 'Tunuyán, Mendoza' }
        }
      }),
      responses: { 200: ok('Finca', { type: 'object' }), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/clima/buscar': {
    get: {
      tags: ['Clima'],
      summary: 'Buscar un lugar de la Argentina por nombre (Open-Meteo)',
      parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 80 } }],
      responses: {
        200: ok('Lugares', { type: 'array', items: { type: 'object' } }),
        400: E400,
        401: E401,
        502: error('Open-Meteo no respondió')
      }
    }
  },
  '/clima/pronostico': {
    get: {
      tags: ['Clima'],
      summary: 'Pronóstico de 7 días de una finca ubicada',
      parameters: [{ name: 'fincaId', in: 'query', required: true, schema: { type: 'integer' } }],
      responses: {
        200: ok('Pronóstico', {
          type: 'object',
          properties: {
            finca: { type: 'object' },
            umbralHelada: { type: 'number' },
            dias: lista('DiaClima'),
            fuente: { type: 'string', example: 'Open-Meteo' }
          }
        }),
        400: E400,
        401: E401,
        404: E404,
        409: error('La finca no está ubicada'),
        502: error('Open-Meteo no respondió')
      }
    }
  },
  '/clima/config': {
    get: {
      tags: ['Clima'],
      summary: 'Umbral de helada y si se avisa por N8N',
      responses: { 200: ok('Configuración', ref('ConfigClima')), 401: E401 }
    },
    put: {
      tags: ['Clima'],
      summary: 'Cambiar el umbral de helada o apagar los avisos',
      requestBody: cuerpo(ref('ConfigClima')),
      responses: { 200: ok('Configuración', ref('ConfigClima')), 400: E400, 401: E401 }
    }
  },

  // ---------- Maquinaria ----------
  '/bienes': {
    get: {
      tags: ['Maquinaria'],
      summary: 'Maquinaria, herramientas y bienes de uso, con el próximo service y lo gastado',
      responses: { 200: ok('Bienes', lista('Bien')), 401: E401 }
    },
    post: {
      tags: ['Maquinaria'],
      summary: 'Agregar un bien',
      requestBody: cuerpo({ ...bienCuerpo, required: ['nombre'] }),
      responses: { 201: ok('Bien', ref('Bien')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/bienes/{id}': {
    patch: {
      tags: ['Maquinaria'],
      summary: 'Editar un bien (o darlo de baja con estado baja)',
      parameters: [idPath],
      requestBody: cuerpo(bienCuerpo),
      responses: { 200: ok('Bien', ref('Bien')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Maquinaria'],
      summary: 'Borrar un bien con su historial de services',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404 }
    }
  },
  '/bienes/{id}/services': {
    get: {
      tags: ['Maquinaria'],
      summary: 'Historial de services y arreglos',
      parameters: [idPath],
      responses: { 200: ok('Services', lista('ServiceBien')), 401: E401, 404: E404 }
    },
    post: {
      tags: ['Maquinaria'],
      summary: 'Registrar un service o arreglo',
      description:
        'Pasa a ser el último service si es el más nuevo. Con costo, gasto.modo cuartel o repartir lo carga en Gastos.',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['descripcion'],
        properties: {
          fecha,
          descripcion: { type: 'string', maxLength: 300, example: 'Cambio de aceite y filtros' },
          taller: { type: 'string', maxLength: 120 },
          costo: { type: 'number' },
          gasto: {
            ...gastoDeCompra,
            properties: {
              ...gastoDeCompra.properties,
              modo: { type: 'string', enum: ['ninguno', 'cuartel', 'repartir'] }
            }
          }
        }
      }),
      responses: {
        201: ok('Service', {
          type: 'object',
          properties: {
            service: ref('ServiceBien'),
            gastos: { type: 'array', items: { type: 'object' } },
            bien: ref('Bien')
          }
        }),
        400: E400,
        401: E401,
        404: E404
      }
    }
  },
  '/bienes/{id}/services/{service}': {
    delete: {
      tags: ['Maquinaria'],
      summary: 'Borrar un service (y los gastos que armó)',
      parameters: [idPath, { name: 'service', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404 }
    }
  },

  // ---------- Bins en comodato ----------
  '/bins': {
    get: {
      tags: ['Bins en comodato'],
      summary: 'Los bins de cada fábrica con el saldo en la finca',
      responses: { 200: ok('Bins', lista('TipoBin')), 401: E401 }
    }
  },
  '/bins/tipos': {
    post: {
      tags: ['Bins en comodato'],
      summary: 'Agregar los bins de una fábrica',
      requestBody: cuerpo({ ...tipoBinCuerpo, required: ['fabricaNombre', 'descripcion'] }),
      responses: { 201: ok('Bins', ref('TipoBin')), 400: E400, 401: E401 }
    }
  },
  '/bins/tipos/{id}': {
    patch: {
      tags: ['Bins en comodato'],
      summary: 'Editar o dar de baja',
      parameters: [idPath],
      requestBody: cuerpo(tipoBinCuerpo),
      responses: { 200: ok('Bins', ref('TipoBin')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Bins en comodato'],
      summary: 'Borrar (solo sin movimientos ni envíos)',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: error('Tiene movimientos') }
    }
  },
  '/bins/tipos/{id}/movimientos': {
    get: {
      tags: ['Bins en comodato'],
      summary: 'Historial: entregas, retiros, rotos, ajustes y los envíos que se los llevaron',
      parameters: [idPath],
      responses: { 200: ok('Movimientos', { type: 'array', items: { type: 'object' } }), 401: E401, 404: E404 }
    }
  },
  '/bins/movimientos': {
    post: {
      tags: ['Bins en comodato'],
      summary: 'Anotar una entrega o un retiro de vacíos, rotos o perdidos, o un conteo',
      requestBody: cuerpo({
        type: 'object',
        required: ['tipoBinId', 'tipo'],
        properties: {
          tipoBinId: { type: 'integer' },
          tipo: { type: 'string', enum: ['entrega', 'retiro', 'rotura', 'ajuste'] },
          fecha,
          cantidad: { type: 'integer', minimum: 1 },
          binsContados: { type: 'integer', minimum: 0, description: 'Ajuste: los que hay en la finca' },
          remitoFabrica: { type: 'string', maxLength: 40 },
          nota: { type: 'string', maxLength: 300 }
        }
      }),
      responses: {
        201: ok('Movimiento', { type: 'object', properties: { movimiento: { type: 'object' }, bins: ref('TipoBin') } }),
        400: E400,
        401: E401,
        404: E404
      }
    }
  },
  '/bins/movimientos/{id}': {
    delete: {
      tags: ['Bins en comodato'],
      summary: 'Borrar un movimiento',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404 }
    }
  },

  // ---------- IVA ----------
  '/comprobantes': {
    get: {
      tags: ['IVA'],
      summary: 'Libro IVA de un mes: comprobantes con sus alícuotas (incluye los anulados)',
      parameters: [
        periodoQuery,
        { name: 'operacion', in: 'query', schema: { type: 'string', enum: ['compra', 'venta'] } }
      ],
      responses: { 200: ok('Comprobantes', lista('Comprobante')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['IVA'],
      summary: 'Cargar un comprobante',
      description:
        'Una compra puede crear un gasto por cuartel (`reparto`) o unirse a gastos ya cargados (`gastoIds`). Una venta se une a ingresos (`ingresoIds`).',
      requestBody: cuerpo({
        ...comprobanteCuerpo,
        properties: {
          ...comprobanteCuerpo.properties,
          reparto: {
            type: 'array',
            items: { type: 'object', properties: { loteId: { type: 'integer' }, monto } },
            description: 'Tiene que sumar el total'
          },
          riego: { ...ref('DatosFacturaLuz'), description: 'Si es la luz de un pozo: el reparto queda en Riego' },
          estadoPago: { type: 'string', enum: ['pagado', 'programado'] },
          fechaPago: fecha,
          gastoIds: { type: 'array', items: { type: 'integer' } },
          ingresoIds: { type: 'array', items: { type: 'integer' } }
        }
      }),
      responses: { 201: ok('Creado', ref('Comprobante')), 400: E400, 401: E401, 404: E404, 409: E409Iva }
    }
  },
  '/comprobantes/leer': {
    post: {
      tags: ['IVA'],
      summary: 'Leer una factura con IA (no guarda nada)',
      requestBody: cuerpo({
        type: 'object',
        required: ['archivoBase64', 'mediaType'],
        properties: {
          archivoBase64: { type: 'string' },
          mediaType: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] }
        }
      }),
      responses: {
        200: ok('Datos leídos y avisos de lo que hay que revisar', {
          ...comprobanteCuerpo,
          required: undefined,
          properties: { ...comprobanteCuerpo.properties, avisos: { type: 'array', items: { type: 'string' } } }
        }),
        400: E400,
        401: E401,
        422: error('No se reconoció una factura'),
        429: E429,
        502: error('La IA no respondió')
      }
    }
  },
  '/comprobantes/{id}': {
    put: {
      tags: ['IVA'],
      summary: 'Corregir un comprobante (se manda completo)',
      parameters: [idPath],
      requestBody: cuerpo(comprobanteCuerpo),
      responses: { 200: ok('Corregido', ref('Comprobante')), 400: E400, 401: E401, 404: E404, 409: E409Iva }
    }
  },
  '/comprobantes/{id}/anular': {
    post: {
      tags: ['IVA'],
      summary: 'Anular un comprobante; los gastos que creó se quitan',
      parameters: [idPath],
      responses: { 200: ok('Anulado', ref('Comprobante')), 401: E401, 404: E404, 409: E409Iva }
    }
  },
  '/iva/config': {
    get: {
      tags: ['IVA'],
      summary: 'Datos fiscales (null si no se cargaron)',
      responses: { 200: ok('Datos fiscales', ref('ConfigFiscal')), 401: E401 }
    },
    put: {
      tags: ['IVA'],
      summary: 'Guardar los datos fiscales y los saldos iniciales',
      requestBody: cuerpo(ref('ConfigFiscal')),
      responses: { 200: ok('Datos fiscales', ref('ConfigFiscal')), 400: E400, 401: E401, 409: E409Iva }
    }
  },
  '/iva/posicion': {
    get: {
      tags: ['IVA'],
      summary: 'Posición estimada del mes, con resumen por alícuota y pendientes',
      parameters: [periodoQuery],
      responses: { 200: ok('Posición', ref('PosicionIva')), 400: E400, 401: E401, 409: E409Iva }
    }
  },
  '/iva/retenciones': {
    get: {
      tags: ['IVA'],
      summary: 'Retenciones de IVA sufridas en el mes',
      parameters: [periodoQuery],
      responses: { 200: ok('Retenciones', lista('RetencionIva')), 400: E400, 401: E401 }
    },
    post: {
      tags: ['IVA'],
      summary: 'Cargar una retención',
      requestBody: cuerpo(ref('RetencionIva')),
      responses: { 201: ok('Creada', ref('RetencionIva')), 400: E400, 401: E401, 409: E409Iva }
    }
  },
  '/iva/retenciones/{id}': {
    delete: {
      tags: ['IVA'],
      summary: 'Borrar una retención de un mes abierto',
      parameters: [idPath],
      responses: { 200: ok('Borrada', borrado), 401: E401, 404: E404, 409: E409Iva }
    }
  },
  '/iva/periodos/{periodo}/cerrar': {
    post: {
      tags: ['IVA'],
      summary: 'Cerrar el mes: ya no admite cambios',
      parameters: [periodoPath],
      responses: { 200: ok('Posición guardada', ref('PosicionIva')), 400: E400, 401: E401, 409: E409Iva }
    }
  },
  '/iva/periodos/{periodo}/reabrir': {
    post: {
      tags: ['IVA'],
      summary: 'Reabrir el último mes cerrado',
      parameters: [periodoPath],
      responses: {
        200: ok('Reabierto', { type: 'object', properties: { periodo: { type: 'string' } } }),
        400: E400,
        401: E401,
        409: E409Iva
      }
    }
  },

  // ---------- Contabilidad ----------
  '/contabilidad/config': {
    get: {
      tags: ['Contabilidad'],
      summary: 'Primer mes y medio de pago habitual (null si no se empezó)',
      responses: { 200: ok('Configuración', ref('ConfigContable')), 401: E401 }
    },
    put: {
      tags: ['Contabilidad'],
      summary: 'Empezar la contabilidad: la primera vez crea el plan de cuentas',
      requestBody: cuerpo(ref('ConfigContable')),
      responses: { 200: ok('Configuración', ref('ConfigContable')), 400: E400, 401: E401, 409: E409Contable }
    }
  },
  '/contabilidad/cuentas': {
    get: {
      tags: ['Contabilidad'],
      summary: 'Plan de cuentas',
      responses: { 200: ok('Cuentas', lista('Cuenta')), 401: E401, 409: E409Contable }
    },
    post: {
      tags: ['Contabilidad'],
      summary: 'Agregar una cuenta',
      requestBody: cuerpo({
        type: 'object',
        required: ['nombre', 'grupo'],
        properties: {
          nombre: { type: 'string', maxLength: 60 },
          grupo: { type: 'integer', minimum: 1, maximum: 5 },
          codigo: { type: 'string', description: 'Si no viene, el primero libre del grupo' }
        }
      }),
      responses: { 201: ok('Creada', ref('Cuenta')), 400: E400, 401: E401, 409: E409Contable }
    }
  },
  '/contabilidad/cuentas/{id}': {
    patch: {
      tags: ['Contabilidad'],
      summary: 'Renombrar, recodificar o desactivar una cuenta',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        properties: { nombre: { type: 'string' }, codigo: { type: 'string' }, activa: { type: 'boolean' } }
      }),
      responses: { 200: ok('Cuenta', ref('Cuenta')), 400: E400, 401: E401, 404: E404, 409: E409Contable }
    }
  },
  '/contabilidad/reglas': {
    get: {
      tags: ['Contabilidad'],
      summary: 'Qué palabra del concepto va a qué cuenta',
      responses: { 200: ok('Reglas', lista('ReglaCuenta')), 401: E401 }
    },
    post: {
      tags: ['Contabilidad'],
      summary: 'Agregar o cambiar una regla',
      requestBody: cuerpo(ref('ReglaCuenta')),
      responses: { 201: ok('Regla', ref('ReglaCuenta')), 400: E400, 401: E401, 404: E404, 409: E409Contable }
    }
  },
  '/contabilidad/reglas/{id}': {
    delete: {
      tags: ['Contabilidad'],
      summary: 'Borrar una regla',
      parameters: [idPath],
      responses: { 200: ok('Borrada', borrado), 401: E401, 404: E404 }
    }
  },
  '/contabilidad/diario': {
    get: {
      tags: ['Contabilidad'],
      summary: 'Libro diario del mes y lista para revisar',
      parameters: [periodoQuery],
      responses: {
        200: ok('Diario', {
          type: 'object',
          properties: {
            periodo: periodoTexto,
            cerrado: { type: 'boolean' },
            siguiente: { ...periodoTexto, description: 'El primer mes que falta cerrar' },
            asientos: lista('Asiento'),
            totales: { type: 'object', properties: { debe: { type: 'number' }, haber: { type: 'number' } } },
            revisar: { type: 'object' }
          }
        }),
        400: E400,
        401: E401,
        409: E409Contable
      }
    }
  },
  '/contabilidad/asientos': {
    post: {
      tags: ['Contabilidad'],
      summary: 'Cargar un asiento manual (tiene que balancear)',
      requestBody: cuerpo(ref('Asiento')),
      responses: { 201: ok('Creado', ref('Asiento')), 400: E400, 401: E401, 404: E404, 409: E409Contable }
    }
  },
  '/contabilidad/asientos/{id}': {
    put: {
      tags: ['Contabilidad'],
      summary: 'Corregir un asiento manual de un mes abierto',
      parameters: [idPath],
      requestBody: cuerpo(ref('Asiento')),
      responses: { 200: ok('Corregido', ref('Asiento')), 400: E400, 401: E401, 404: E404, 409: E409Contable }
    },
    delete: {
      tags: ['Contabilidad'],
      summary: 'Borrar un asiento manual de un mes abierto',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: E409Contable }
    }
  },
  '/contabilidad/clasificar': {
    post: {
      tags: ['Contabilidad'],
      summary: 'Elegir la cuenta de un gasto, un ingreso o una factura',
      requestBody: cuerpo({
        type: 'object',
        required: ['origen', 'id', 'cuentaId'],
        properties: {
          origen: { type: 'string', enum: ['gasto', 'ingreso', 'comprobante'] },
          id: { type: 'integer' },
          cuentaId: { type: 'integer' },
          medioPago: { type: 'string', enum: ['banco', 'efectivo'], description: 'Solo para gastos' },
          palabra: { type: 'string', description: 'Si viene, se recuerda la cuenta para esa palabra' }
        }
      }),
      responses: { 200: ok('Clasificado', { type: 'object' }), 400: E400, 401: E401, 404: E404, 409: E409Contable }
    }
  },
  '/contabilidad/mayor': {
    get: {
      tags: ['Contabilidad'],
      summary: 'Movimientos y saldo de una cuenta',
      parameters: [
        { name: 'cuenta', in: 'query', required: true, schema: { type: 'integer' } },
        { name: 'desde', in: 'query', required: true, schema: periodoTexto },
        { name: 'hasta', in: 'query', required: true, schema: periodoTexto }
      ],
      responses: { 200: ok('Mayor', { type: 'object' }), 400: E400, 401: E401, 404: E404, 409: E409Contable }
    }
  },
  '/contabilidad/sumas-y-saldos': {
    get: {
      tags: ['Contabilidad'],
      summary: 'Balance de sumas y saldos, acumulado desde el primer mes',
      parameters: [periodoQuery],
      responses: { 200: ok('Sumas y saldos', { type: 'object' }), 400: E400, 401: E401, 409: E409Contable }
    }
  },
  '/contabilidad/periodos/{periodo}/cerrar': {
    post: {
      tags: ['Contabilidad'],
      summary: 'Cerrar el mes: guarda y numera los asientos',
      parameters: [periodoPath],
      responses: { 200: ok('Cerrado', { type: 'object' }), 400: E400, 401: E401, 409: E409Contable }
    }
  },
  '/contabilidad/periodos/{periodo}/reabrir': {
    post: {
      tags: ['Contabilidad'],
      summary: 'Reabrir el último mes cerrado',
      parameters: [periodoPath],
      responses: { 200: ok('Reabierto', { type: 'object' }), 400: E400, 401: E401, 409: E409Contable }
    }
  },

  // ---------- Facturación ARCA ----------
  '/facturacion/config': {
    get: {
      tags: ['Facturación'],
      summary: 'Emisor, modo de trabajo y estado de la conexión con ARCA',
      responses: { 200: ok('Configuración', ref('ConfigFacturacion')), 401: E401 }
    },
    put: {
      tags: ['Facturación'],
      summary: 'Guardar los datos del emisor que lleva la factura',
      requestBody: cuerpo({
        type: 'object',
        required: ['domicilio', 'ingresosBrutos', 'inicioActividades'],
        properties: {
          domicilio: { type: 'string', maxLength: 160 },
          ingresosBrutos: { type: 'string', maxLength: 30 },
          inicioActividades: fecha
        }
      }),
      responses: { 200: ok('Configuración', ref('ConfigFacturacion')), 400: E400, 401: E401, 409: E409Factura }
    }
  },
  '/facturacion/ambiente': {
    put: {
      tags: ['Facturación'],
      summary: 'Pasar a prueba o a producción',
      description: 'A producción se pasa con una factura de prueba emitida, la conexión probada y `confirmar: true`.',
      requestBody: cuerpo({
        type: 'object',
        required: ['ambiente'],
        properties: { ambiente, confirmar: { type: 'boolean' } }
      }),
      responses: { 200: ok('Configuración', ref('ConfigFacturacion')), 400: E400, 401: E401, 409: E409Factura }
    }
  },
  '/facturacion/conexion': {
    put: {
      tags: ['Facturación'],
      summary: 'Guardar el punto de venta de un modo',
      requestBody: cuerpo({
        type: 'object',
        required: ['ambiente', 'puntoVenta'],
        properties: { ambiente, puntoVenta: { type: 'integer', minimum: 1, maximum: 99998 } }
      }),
      responses: { 200: ok('Configuración', ref('ConfigFacturacion')), 400: E400, 401: E401, 409: E409Factura }
    }
  },
  '/facturacion/conexion/pedido': {
    post: {
      tags: ['Facturación'],
      summary: 'Generar la clave privada y el pedido de certificado',
      requestBody: cuerpo({ type: 'object', required: ['ambiente'], properties: { ambiente } }),
      responses: { 201: ok('Configuración', ref('ConfigFacturacion')), 400: E400, 401: E401, 409: E409Factura }
    }
  },
  '/facturacion/conexion/certificado': {
    put: {
      tags: ['Facturación'],
      summary: 'Subir el certificado que emitió ARCA para el último pedido',
      requestBody: cuerpo({
        type: 'object',
        required: ['ambiente', 'certificado'],
        properties: { ambiente, certificado: { type: 'string', description: 'Contenido del archivo .crt' } }
      }),
      responses: { 200: ok('Configuración', ref('ConfigFacturacion')), 400: E400, 401: E401, 409: E409Factura }
    }
  },
  '/facturacion/conexion/probar': {
    post: {
      tags: ['Facturación'],
      summary: 'Probar la conexión con ARCA; sin certificado, solo si sus servidores responden',
      requestBody: cuerpo({ type: 'object', required: ['ambiente'], properties: { ambiente } }),
      responses: {
        200: ok('Resultado', {
          type: 'object',
          properties: {
            servidores: { type: 'boolean' },
            lista: { type: 'boolean' },
            puntoVenta: { type: 'integer' },
            ultimaFacturaA: { type: 'integer' }
          }
        }),
        400: E400,
        401: E401,
        409: E409Factura,
        503: E503Arca
      }
    }
  },
  '/facturacion/clientes': {
    get: {
      tags: ['Facturación'],
      summary: 'Clientes a los que se factura',
      responses: { 200: ok('Clientes', lista('ClienteFiscal')), 401: E401 }
    },
    post: {
      tags: ['Facturación'],
      summary: 'Agregar un cliente',
      requestBody: cuerpo(ref('ClienteFiscal')),
      responses: { 201: ok('Creado', ref('ClienteFiscal')), 400: E400, 401: E401, 409: E409Factura }
    }
  },
  '/facturacion/clientes/{id}': {
    put: {
      tags: ['Facturación'],
      summary: 'Corregir o desactivar un cliente (las facturas emitidas no cambian)',
      parameters: [idPath],
      requestBody: cuerpo(ref('ClienteFiscal')),
      responses: { 200: ok('Cliente', ref('ClienteFiscal')), 400: E400, 401: E401, 404: E404, 409: E409Factura }
    }
  },
  '/facturas': {
    get: {
      tags: ['Facturación'],
      summary: 'Facturas del mes, las que quedaron sin respuesta y los envíos sin facturar',
      parameters: [periodoQuery],
      responses: {
        200: ok('Facturas', {
          type: 'object',
          properties: { ambiente, facturas: lista('Factura'), envios: { type: 'array', items: { type: 'object' } } }
        }),
        400: E400,
        401: E401
      }
    },
    post: {
      tags: ['Facturación'],
      summary: 'Emitir una factura A o B',
      description:
        'La letra sale de la condición del cliente. En producción entra sola en IVA ventas y en el libro diario.',
      requestBody: cuerpo({
        type: 'object',
        required: ['renglones'],
        properties: {
          clienteId: { type: 'integer', nullable: true, description: 'Vacío: consumidor final sin identificar' },
          fecha: { ...fecha, description: 'Hasta 5 días antes o después de hoy. Si no viene, hoy' },
          envioId: { type: 'integer', nullable: true },
          renglones: {
            type: 'array',
            items: {
              type: 'object',
              required: ['descripcion', 'cantidad', 'precio', 'alicuota'],
              properties: {
                descripcion: { type: 'string', maxLength: 120 },
                cantidad: { type: 'number' },
                unidad: { type: 'string', example: 'kg' },
                precio: { type: 'number', description: 'Sin IVA' },
                alicuota: { type: 'number', example: 10.5 }
              }
            }
          }
        }
      }),
      responses: {
        201: ok('Autorizada', ref('Factura')),
        202: ok('ARCA no respondió: quedó pendiente', ref('Factura')),
        400: E400,
        401: E401,
        404: E404,
        409: E409Factura,
        422: E422Factura,
        503: E503Arca
      }
    }
  },
  '/facturas/{id}/nota-de-credito': {
    post: {
      tags: ['Facturación'],
      summary: 'Corregir una factura, entera o en parte',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['motivo'],
        properties: {
          motivo: { type: 'string', maxLength: 120 },
          netos: {
            type: 'array',
            description: 'Cuánto acreditar de cada alícuota, sin IVA. Si no viene, todo lo que falte',
            items: { type: 'object', properties: { alicuota: { type: 'number' }, neto: { type: 'number' } } }
          }
        }
      }),
      responses: {
        201: ok('Autorizada', ref('Factura')),
        202: ok('ARCA no respondió: quedó pendiente', ref('Factura')),
        400: E400,
        401: E401,
        404: E404,
        409: E409Factura,
        422: E422Factura,
        503: E503Arca
      }
    }
  },
  '/facturas/{id}/consultar': {
    post: {
      tags: ['Facturación'],
      summary: 'Preguntar a ARCA si autorizó una factura sin respuesta',
      parameters: [idPath],
      responses: {
        200: ok('Resultado', { type: 'object', properties: { enArca: { type: 'boolean' }, factura: ref('Factura') } }),
        401: E401,
        404: E404,
        409: E409Factura,
        503: E503Arca
      }
    }
  },
  '/facturas/{id}/reintentar': {
    post: {
      tags: ['Facturación'],
      summary: 'Volver a enviar una factura que ARCA no tiene',
      parameters: [idPath],
      responses: {
        201: ok('Autorizada', ref('Factura')),
        202: ok('ARCA no respondió: sigue pendiente', ref('Factura')),
        401: E401,
        404: E404,
        409: E409Factura,
        422: E422Factura,
        503: E503Arca
      }
    }
  },
  '/facturas/{id}/descartar': {
    post: {
      tags: ['Facturación'],
      summary: 'Abandonar una factura sin respuesta, si ARCA no la tiene',
      parameters: [idPath],
      responses: { 200: ok('Factura', ref('Factura')), 401: E401, 404: E404, 409: E409Factura, 503: E503Arca }
    }
  },

  // ---------- Documentos ----------
  '/riego': {
    get: {
      tags: ['Riego'],
      summary: 'Pozos, riegos, facturas de luz y costo por cuartel de una temporada',
      parameters: [
        { name: 'desde', in: 'query', schema: fecha, description: 'Si no viene, la temporada actual (1/7 al 30/6)' },
        { name: 'hasta', in: 'query', schema: fecha }
      ],
      responses: {
        200: ok('Riego', {
          type: 'object',
          properties: {
            desde: fecha,
            hasta: fecha,
            pozos: lista('Pozo'),
            enCurso: lista('Riego'),
            riegos: lista('Riego'),
            facturas: lista('FacturaLuz'),
            cuarteles: {
              type: 'array',
              items: { type: 'object' },
              description:
                'Horas, kWh, m³ y costo de cada cuartel: `facturado` más `estimado` (lo que no tiene factura)'
            }
          }
        }),
        400: E400,
        401: E401
      }
    }
  },
  '/riego/pozos': {
    post: {
      tags: ['Riego'],
      summary: 'Agregar un pozo',
      description: 'Sin bienId crea la bomba en Máquinas, donde van su service y sus avisos.',
      requestBody: cuerpo(ref('DatosPozo')),
      responses: { 201: ok('Pozo', ref('Pozo')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/riego/pozos/{id}': {
    put: {
      tags: ['Riego'],
      summary: 'Corregir un pozo',
      description: 'Los kW y el caudal nuevos valen también para los riegos sin factura.',
      parameters: [idPath],
      requestBody: cuerpo(ref('DatosPozo')),
      responses: { 200: ok('Pozo', ref('Pozo')), 400: E400, 401: E401, 404: E404 }
    },
    delete: {
      tags: ['Riego'],
      summary: 'Borrar un pozo sin riegos ni facturas',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: error('Tiene riegos o facturas') }
    }
  },
  '/riego/pozos/{id}/tarifas': {
    post: {
      tags: ['Riego'],
      summary: 'Cargar el precio de la luz desde una fecha (o corregir el de esa fecha)',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['desde', 'precioAlta', 'precioBaja', 'altaDesde', 'altaHasta'],
        properties: {
          desde: fecha,
          precioAlta: { type: 'number', description: '$ por kWh en el horario caro' },
          precioBaja: { type: 'number' },
          altaDesde: { type: 'integer', minimum: 0, maximum: 23, example: 14 },
          altaHasta: { type: 'integer', minimum: 1, maximum: 24, example: 23 }
        }
      }),
      responses: { 201: ok('Pozo', ref('Pozo')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/riego/pozos/{id}/tarifas/{fila}': {
    delete: {
      tags: ['Riego'],
      summary: 'Borrar una tarifa',
      parameters: [idPath, filaPath],
      responses: { 200: ok('Pozo', ref('Pozo')), 401: E401, 404: E404 }
    }
  },
  '/riego/pozos/{id}/mediciones': {
    post: {
      tags: ['Riego'],
      summary: 'Anotar nivel del agua, caudal o amperes',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        required: ['fecha'],
        properties: {
          fecha,
          nivelParada: { type: 'number', description: 'Metros hasta el agua con la bomba parada' },
          nivelAndando: { type: 'number', description: 'Metros hasta el agua con la bomba andando' },
          caudal: { type: 'number', description: 'm³ por hora' },
          amperes: { type: 'number' }
        }
      }),
      responses: { 201: ok('Pozo', ref('Pozo')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/riego/pozos/{id}/mediciones/{fila}': {
    delete: {
      tags: ['Riego'],
      summary: 'Borrar una medición',
      parameters: [idPath, filaPath],
      responses: { 200: ok('Pozo', ref('Pozo')), 401: E401, 404: E404 }
    }
  },
  '/riego/riegos': {
    post: {
      tags: ['Riego'],
      summary: 'Empezar un riego (sin fin) o anotar uno terminado',
      description: 'Al terminar queda también en el Cuaderno de campo.',
      requestBody: cuerpo(ref('DatosRiego')),
      responses: { 201: ok('Riego', ref('Riego')), 400: E400, 401: E401, 404: E404, 409: E409Riego }
    }
  },
  '/riego/riegos/{id}': {
    put: {
      tags: ['Riego'],
      summary: 'Terminar o corregir un riego: se manda completo',
      parameters: [idPath],
      requestBody: cuerpo(ref('DatosRiego')),
      responses: { 200: ok('Riego', ref('Riego')), 400: E400, 401: E401, 404: E404, 409: E409Riego }
    },
    delete: {
      tags: ['Riego'],
      summary: 'Borrar un riego sin factura',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: E409Riego }
    }
  },
  '/riego/reparto': {
    get: {
      tags: ['Riego'],
      summary: 'Cuánto le toca a cada cuartel de una factura de luz: no guarda nada',
      parameters: [
        { name: 'pozoId', in: 'query', required: true, schema: { type: 'integer' } },
        { name: 'desde', in: 'query', required: true, schema: fecha },
        { name: 'hasta', in: 'query', required: true, schema: fecha },
        { name: 'total', in: 'query', required: true, schema: monto }
      ],
      responses: {
        200: ok('Reparto', {
          type: 'object',
          properties: {
            base: { type: 'string', enum: ['riego', 'superficie'], description: 'superficie si no hay riegos' },
            kwhRegistrados: { type: 'number' },
            partes: { type: 'array', items: parteLuz }
          }
        }),
        400: E400,
        401: E401,
        404: E404,
        409: error('Hay un riego en curso en ese período')
      }
    }
  },
  '/riego/facturas': {
    post: {
      tags: ['Riego'],
      summary: 'Cargar la factura de luz y repartirla',
      description: 'Crea un gasto por cuartel. Con gastoIds se une a gastos ya cargados y el total sale de ellos.',
      requestBody: cuerpo({
        allOf: [
          ref('DatosFacturaLuz'),
          {
            type: 'object',
            properties: {
              total: monto,
              estadoPago: { type: 'string', enum: ['pagado', 'programado'] },
              fechaPago: fecha,
              gastoIds: { type: 'array', items: { type: 'integer' } }
            }
          }
        ]
      }),
      responses: {
        201: ok('Factura', ref('FacturaLuz')),
        400: E400,
        401: E401,
        404: E404,
        409: error('Se superpone con otra, hay un riego en curso o el mes contable está cerrado')
      }
    }
  },
  '/riego/facturas/{id}': {
    delete: {
      tags: ['Riego'],
      summary: 'Borrar una factura de luz y los gastos que creó',
      parameters: [idPath],
      responses: {
        200: ok('Borrada', borrado),
        401: E401,
        404: E404,
        409: error('Sus gastos están en un comprobante o en un mes contable cerrado')
      }
    }
  },
  '/gps': {
    get: {
      tags: ['GPS'],
      summary: 'Equipos con su última posición, límites, horario y envíos para seguir',
      responses: { 200: ok('Todo lo de la pantalla GPS', { type: 'object' }), 401: E401 }
    }
  },
  '/gps/uso': {
    get: {
      tags: ['GPS'],
      summary: 'Kilómetros, minutos en movimiento y cuarteles de cada vehículo por día',
      parameters: [
        { name: 'desde', in: 'query', required: true, schema: fecha },
        { name: 'hasta', in: 'query', required: true, schema: fecha }
      ],
      responses: { 200: ok('Un elemento por vehículo y día', lista('DiaGps')), 400: E400, 401: E401 }
    }
  },
  '/gps/vehiculos/{id}/trabajo': {
    get: {
      tags: ['GPS'],
      summary: 'Cuánto y dónde anduvo un vehículo entre dos días',
      description: 'Se usa al anotar una carga de combustible.',
      parameters: [
        idPath,
        { name: 'desde', in: 'query', required: true, schema: fecha },
        { name: 'hasta', in: 'query', required: true, schema: fecha }
      ],
      responses: { 200: ok('Listo', { type: 'object' }), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/gps/equipos': {
    post: {
      tags: ['GPS'],
      summary: 'Agregar un equipo',
      requestBody: cuerpo(ref('DatosEquipoGps')),
      responses: {
        201: ok('Equipo, con el código para el celular', { type: 'object' }),
        400: E400,
        401: E401,
        404: E404,
        409: error('El vehículo ya tiene equipo o el IMEI ya está cargado')
      }
    }
  },
  '/gps/equipos/{id}': {
    patch: {
      tags: ['GPS'],
      summary: 'Cambiar un equipo. Conserva sus recorridos',
      parameters: [idPath],
      requestBody: cuerpo(ref('DatosEquipoGps')),
      responses: {
        200: ok('Listo', { type: 'object' }),
        400: E400,
        401: E401,
        404: E404,
        409: error('El IMEI ya está cargado')
      }
    },
    delete: {
      tags: ['GPS'],
      summary: 'Borrar un equipo y sus recorridos',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404 }
    }
  },
  '/gps/equipos/{id}/recorrido': {
    get: {
      tags: ['GPS'],
      summary: 'Recorrido de un día',
      parameters: [idPath, { name: 'dia', in: 'query', schema: fecha, description: 'Si no viene, hoy' }],
      responses: { 200: ok('Recorrido', ref('RecorridoGps')), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/gps/horario': {
    put: {
      tags: ['GPS'],
      summary: 'Horario de trabajo: fuera de él se avisan las salidas',
      requestBody: cuerpo({
        type: 'object',
        required: ['desde', 'hasta'],
        properties: {
          desde: { type: 'string', example: '07:00' },
          hasta: { type: 'string', example: '20:00' },
          domingos: { type: 'boolean' }
        }
      }),
      responses: { 200: ok('Listo', { type: 'object' }), 400: E400, 401: E401 }
    }
  },
  '/gps/fincas/{id}/limite': {
    put: {
      tags: ['GPS'],
      summary: 'Marcar el límite de una finca',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        properties: {
          limite: {
            type: 'array',
            nullable: true,
            minItems: 3,
            maxItems: 200,
            description: 'Esquinas en orden, como [latitud, longitud]. null lo borra',
            items: { type: 'array', items: { type: 'number' } }
          }
        }
      }),
      responses: { 200: ok('Listo', { type: 'object' }), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/gps/lotes/{id}/limite': {
    put: {
      tags: ['GPS'],
      summary: 'Marcar el límite de un cuartel',
      parameters: [idPath],
      requestBody: cuerpo({
        type: 'object',
        properties: {
          limite: {
            type: 'array',
            nullable: true,
            minItems: 3,
            maxItems: 200,
            description: 'Esquinas en orden, como [latitud, longitud]. null lo borra',
            items: { type: 'array', items: { type: 'number' } }
          }
        }
      }),
      responses: { 200: ok('Listo', { type: 'object' }), 400: E400, 401: E401, 404: E404 }
    }
  },
  '/gps/envios/{id}/salida': {
    post: {
      tags: ['GPS'],
      summary: 'Empezar a seguir un envío',
      parameters: [idPath],
      requestBody: cuerpo({ type: 'object', required: ['equipoId'], properties: { equipoId: { type: 'integer' } } }),
      responses: {
        200: ok('Listo', { type: 'object' }),
        400: E400,
        401: E401,
        404: E404,
        409: error('Falta el DTV-e, ya salió o el equipo sigue otro envío')
      }
    }
  },
  '/gps/envios/{id}/llegada': {
    post: {
      tags: ['GPS'],
      summary: 'Terminar el seguimiento de un envío',
      parameters: [idPath],
      responses: {
        200: ok('Listo', { type: 'object' }),
        401: E401,
        404: E404,
        409: error('No salió con GPS o ya llegó')
      }
    }
  },
  '/gps/envios/{id}/recorrido': {
    get: {
      tags: ['GPS'],
      summary: 'Recorrido de un envío',
      parameters: [idPath],
      responses: { 200: ok('Recorrido', ref('RecorridoGps')), 401: E401, 404: E404 }
    }
  },
  '/gps-posiciones': {
    post: {
      tags: ['GPS'],
      summary: 'Recibir puntos del servidor de rastreo',
      description:
        'No usa el login: lleva la clave compartida en el encabezado X-AgroTech-Clave. Ignora equipos desconocidos y puntos que no sirven.',
      security: [],
      requestBody: cuerpo({
        type: 'object',
        required: ['puntos'],
        properties: { puntos: { type: 'array', maxItems: 500, items: ref('PuntoGps') } }
      }),
      responses: {
        200: ok('Cuántos se recibieron y cuántos eran nuevos', { type: 'object' }),
        400: E400,
        401: error('Clave incorrecta'),
        503: error('Falta GPS_CLAVE en el servidor')
      }
    }
  },
  '/combustible': {
    get: {
      tags: ['Combustible'],
      summary: 'Tanques, vehículos con su consumo, cargas, costo por cuartel y compras de un período',
      parameters: [
        { name: 'desde', in: 'query', schema: fecha, description: 'Si no viene, el mes actual' },
        { name: 'hasta', in: 'query', schema: fecha }
      ],
      responses: {
        200: ok('Combustible', {
          type: 'object',
          properties: {
            desde: fecha,
            hasta: fecha,
            tanques: { type: 'array', items: { type: 'object' } },
            vehiculos: { type: 'array', items: { type: 'object' } },
            cargas: lista('Carga'),
            cuarteles: { type: 'array', items: { type: 'object' } },
            compras: lista('CompraCombustible')
          }
        }),
        400: E400,
        401: E401
      }
    }
  },
  '/combustible/cargas': {
    post: {
      tags: ['Combustible'],
      summary: 'Anotar una carga',
      description: 'Del tanque solo descuenta stock: el gasto es la compra. De una estación crea o une su gasto.',
      requestBody: cuerpo(ref('DatosCarga')),
      responses: { 201: ok('Carga', ref('Carga')), 400: E400, 401: E401, 404: E404, 409: E409Carga }
    }
  },
  '/combustible/cargas/{id}': {
    put: {
      tags: ['Combustible'],
      summary: 'Corregir una carga: se manda completa',
      parameters: [idPath],
      requestBody: cuerpo(ref('DatosCarga')),
      responses: { 200: ok('Carga', ref('Carga')), 400: E400, 401: E401, 404: E404, 409: E409Carga }
    },
    delete: {
      tags: ['Combustible'],
      summary: 'Borrar una carga y el gasto que creó',
      parameters: [idPath],
      responses: { 200: ok('Borrada', borrado), 401: E401, 404: E404, 409: E409Carga }
    }
  },
  '/combustible/compras/{id}/reparto': {
    post: {
      tags: ['Combustible'],
      summary: 'Repartir el gasto de una compra entre los cuarteles donde se usó',
      description: 'Cuenta las cargas del tanque desde esa compra hasta la siguiente. El total no cambia.',
      parameters: [idPath],
      responses: {
        200: ok('Compra', ref('CompraCombustible')),
        401: E401,
        404: E404,
        409: error('No tiene gasto, no hay cargas o el mes contable está cerrado')
      }
    }
  },
  '/documentos': {
    get: {
      tags: ['Documentos'],
      summary: 'Documentos de un mes o de un movimiento, compras sin archivo y espacio usado',
      parameters: [
        { ...periodoQuery, required: false, description: 'Si no viene, todos los meses' },
        {
          name: 'vinculo',
          in: 'query',
          schema: { type: 'string', example: 'envio-12' },
          description: 'Los de un movimiento: comprobante, gasto, ingreso, envio o certificacion, y su id'
        }
      ],
      responses: {
        200: ok('Documentos', {
          type: 'object',
          properties: {
            documentos: lista('Documento'),
            faltan: { type: 'array', items: { type: 'object' }, description: 'Solo si viene periodo' },
            movimiento: { type: 'object', nullable: true, description: 'Solo si viene vinculo' },
            espacio: {
              type: 'object',
              properties: { usado: { type: 'integer' }, limite: { type: 'integer' } },
              description: 'En bytes'
            },
            disponible: { type: 'boolean', description: 'false si el servidor no tiene almacenamiento' }
          }
        }),
        400: E400,
        401: E401,
        404: E404
      }
    },
    post: {
      tags: ['Documentos'],
      summary: 'Subir una foto o un PDF',
      description: 'Hasta 10 MB por archivo y 300 MB por productor. El formato se reconoce por el contenido.',
      requestBody: cuerpo({
        allOf: [
          ref('DatosDocumento'),
          {
            type: 'object',
            required: ['archivoBase64'],
            properties: {
              archivoBase64: { type: 'string', format: 'byte' },
              archivo: { type: 'string', maxLength: 160, description: 'Nombre original' }
            }
          }
        ]
      }),
      responses: {
        201: ok('Guardado', ref('Documento')),
        400: E400,
        401: E401,
        404: E404,
        409: E409Documento,
        413: error('Pesa más de 10 MB'),
        503: E503Archivos
      }
    }
  },
  '/documentos/movimientos': {
    get: {
      tags: ['Documentos'],
      summary: 'Últimos movimientos a los que se puede unir un documento',
      responses: { 200: ok('Movimientos', { type: 'array', items: { type: 'object' } }), 401: E401 }
    }
  },
  '/documentos/{id}': {
    put: {
      tags: ['Documentos'],
      summary: 'Corregir los datos o el movimiento de un documento',
      parameters: [idPath],
      requestBody: cuerpo(ref('DatosDocumento')),
      responses: { 200: ok('Corregido', ref('Documento')), 400: E400, 401: E401, 404: E404, 409: E409Documento }
    },
    delete: {
      tags: ['Documentos'],
      summary: 'Borrar un documento y su archivo',
      parameters: [idPath],
      responses: { 200: ok('Borrado', borrado), 401: E401, 404: E404, 409: E409Documento, 503: E503Archivos }
    }
  },
  '/documentos/{id}/enlace': {
    get: {
      tags: ['Documentos'],
      summary: 'Dirección para abrir el archivo, que vence a los 5 minutos',
      parameters: [idPath],
      responses: {
        200: ok('Enlace', { type: 'object', properties: { url: { type: 'string' }, segundos: { type: 'integer' } } }),
        401: E401,
        404: E404,
        503: E503Archivos
      }
    }
  },

  // ---------- Historial ----------
  '/historial': {
    get: {
      tags: ['Historial'],
      summary: 'Auditoría de movimientos del productor',
      responses: { 200: ok('Eventos', lista('Evento')), 401: E401 }
    }
  }
};

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'AgroTech API',
    version,
    description:
      'API REST de AgroTech: gestión financiera por lote para productores de San Rafael y Valle de Uco.\n\n' +
      'Para probar los endpoints protegidos: `POST /auth/login`, copiá el `token` y pegalo en **Authorize**.'
  },
  servers: [{ url: '/api', description: 'Este servidor' }],
  security: [{ bearerAuth: [] }],
  tags: [
    { name: 'Auth', description: 'Registro, login y contraseña' },
    { name: 'Mis datos' },
    { name: 'Fincas y cuarteles' },
    { name: 'Gastos' },
    { name: 'Ingresos' },
    { name: 'Cartera de cheques' },
    { name: 'Inversiones' },
    { name: 'Resumen' },
    { name: 'N8N', description: 'Avisos por WhatsApp y email' },
    { name: 'Red de Productores' },
    { name: 'Envíos', description: 'Envíos de materia prima con DTV-e' },
    { name: 'Remitos', description: 'Remito R por autoimpresor (se activa con el CAI)' },
    { name: 'Compradores', description: 'Agenda privada de compradores del producto elaborado' },
    { name: 'Vitrina', description: 'Mi página pública y mis productos por lote' },
    { name: 'Vitrina pública', description: 'Sin login: lo que ven los compradores y el QR' },
    {
      name: 'Cuaderno de campo',
      description: 'Aplicaciones, fertilización, riego, labores, cosecha y análisis por cuartel'
    },
    { name: 'Certificaciones', description: 'BPA, GlobalG.A.P. y otras: vencimientos, auditorías y checklist' },
    {
      name: 'Clima',
      description: 'Pronóstico por finca (Open-Meteo) y avisos de helada y granizo por N8N'
    },
    {
      name: 'Bins en comodato',
      description: 'Los bins que presta cada fábrica: entregas, envíos, retiros y saldo en la finca'
    },
    {
      name: 'Maquinaria',
      description: 'Tractores, implementos y herramientas: service por fecha, seguro y patente con aviso por N8N'
    },
    {
      name: 'Stock de insumos',
      description: 'Compras, usos y ajustes; las aplicaciones del cuaderno descuentan solas'
    },
    {
      name: 'Cosecha a destajo',
      description: 'Cosecheros, tarja diaria, liquidación y kilos por cuartel (no reemplaza RENATRE ni el recibo)'
    },
    { name: 'Insumos', description: 'Precios de insumos para el simulador (a mano o leyendo una cotización con IA)' },
    { name: 'IVA', description: 'Comprobantes, posición mensual estimada y cierre de períodos' },
    { name: 'Contabilidad', description: 'Plan de cuentas, libro diario, mayor, sumas y saldos y cierre mensual' },
    { name: 'Documentos', description: 'Fotos y PDF de comprobantes, contratos y extractos' },
    { name: 'GPS', description: 'Dónde está cada vehículo, recorridos, límites de la finca y seguimiento de envíos' },
    { name: 'Combustible', description: 'Cargas, consumo por vehículo, costo por cuartel y tanque de la finca' },
    { name: 'Riego', description: 'Riegos por pozo, costo por cuartel, factura de luz y estado del pozo' },
    { name: 'Historial' }
  ],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas
  },
  paths
};
