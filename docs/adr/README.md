# Registro de decisiones de arquitectura (ADR)

Cada ADR anota una decisión importante del proyecto: qué se decidió, por qué y qué consecuencias
trae. Sirve para que alguien que llega después (o el equipo dentro de seis meses) entienda por qué
el sistema es como es, sin tener que adivinarlo.

| N.º | Decisión | Estado |
|-----|----------|--------|
| [0001](0001-postgresql.md) | PostgreSQL como base de datos | Aceptada |
| [0002](0002-vite-y-no-react.md) | Modernizar el frontend con Vite y no reescribirlo en React | Aceptada |
| [0003](0003-remito-preimpreso-y-autoimpresor.md) | Remito R: talonario preimpreso primero, autoimpresor después | Reemplazada por 0005 |
| [0004](0004-envios-sin-borrar-y-bloqueados-tras-el-dtv.md) | Los envíos no se borran y se bloquean al registrar el DTV-e | Propuesta |
| [0005](0005-remito-por-autoimpresor-activado-con-el-cai.md) | Remito R por autoimpresor, activado con el CAI | Aceptada |
| [0006](0006-vitrina-publica-solo-lo-publicado.md) | La vitrina pública muestra solo lo publicado y las consultas van a la agenda | Aceptada |
| [0007](0007-cuaderno-de-campo-y-certificaciones.md) | Cuaderno de campo como evidencia y certificaciones con checklist editable | Aceptada |
| [0008](0008-cosecha-stock-y-clima.md) | Cosecha a destajo, stock de insumos y clima, sin volverse un ERP | Aceptada |
| [0009](0009-maquinaria-separada-del-stock.md) | La maquinaria va aparte del stock, sin amortización y con el service por fecha | Aceptada |
| [0010](0010-modulo-iva.md) | El IVA se calcula desde los comprobantes, como estimación, y el mes se cierra | Aceptada |
| [0011](0011-estructura-del-repositorio.md) | El frontend va en `web/`, con el JavaScript y los estilos fuera de los HTML | Aceptada |
| [0012](0012-contabilidad.md) | Los asientos se calculan desde los movimientos y se guardan al cerrar el mes | Aceptada |
| [0013](0013-facturacion-arca.md) | La factura se guarda antes de pedir el CAE, y cada productor usa su propio certificado | Aceptada |
| [0014](0014-documentos.md) | Los documentos van a un almacenamiento privado y la base guarda solo la referencia | Aceptada |
| [0015](0015-riego.md) | El riego da un costo estimado; el gasto lo crea la factura de luz repartida | Aceptada |
| [0016](0016-combustible.md) | El gasto del combustible es la compra; la carga dice quién lo usó y dónde | Aceptada |
| [0017](0017-gps.md) | Traccar entiende los equipos y AgroTech guarda los recorridos | Aceptada |

## Cómo agregar uno

1. Copiá el formato de cualquiera de los existentes con el número siguiente (`0004-titulo-corto.md`).
2. Completá **Contexto**, **Decisión** y **Consecuencias**. Que sea corto: una página alcanza.
3. Sumalo a la tabla de arriba y subilo en el mismo PR que el cambio que explica.

Un ADR no se borra ni se reescribe. Si una decisión cambia, se escribe uno nuevo y el viejo pasa a
estado **Reemplazada por 000N**.
