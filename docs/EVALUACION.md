# Evaluación de desconexiones de datos (Fase 0)

Mide, antes de corregir nada, cuánto se desconectan los datos de un proyecto entre sus documentos
(cotización → proyecto → expediente → compras → equipo → entrega → servicio → cierre). Las fases 1
a 5 del plan de corrección se comparan contra esta línea base.

Los resultados van a `evaluacion-resultados/`, que git ignora (no a `test-results/`, que Playwright
vacía en cada corrida). Llevan conteos y códigos
(PRY-, COT-, REQ-, OC-…), nunca datos personales.

## Scripts

| Comando | Dónde corre | Qué hace |
|---|---|---|
| `npm run auditar -- local` | base de `DB_*` | Mide D1 a D22 (solo lectura) |
| `npm run auditar -- staging` | base de staging | Igual, con `AUDITORIA_STAGING_*` |
| `npm run auditar -- produccion` | base de producción | Igual, con `AUDITORIA_PROD_*` |
| `npm run verificar-auditoria -- local\|staging\|produccion [--sello <hash>]` | igual que el auditor | Dice si alguien cambió la auditoría por fuera del ERP (solo lectura, Fase 7e) |
| `npm run escenario [-- --evidencia <pdf>]` | solo `erp_eval` local | Proyecto ficticio completo por la API |
| `npm run volumen [-- --proyectos N]` | solo `erp_eval` local | Repite el escenario N veces (50 por omisión) |
| `npm run rendimiento [-- --veces N]` | solo `erp_eval` local | p50/p95 de listas, tableros y la BOM (20 por omisión) |
| `npm run datos-ficticios -- local\|staging [--borrar]` | `erp_eval` o `erp-test.speal-pad.com` | Carga (o quita) los datos ficticios de la BOM (Fase 2c) |
| `npm run inventariar -- local\|staging\|produccion` | igual que el auditor | Clasifica cada registro en ficticio, de prueba o posible real (solo lectura, Fase 5) |
| `node scripts/plantilla-carga-inventario.js plantilla\|ficticio` | archivo local | Escribe la plantilla de la carga inicial del almacén o un inventario ficticio de 70 ítems `FIC-I…` (`evaluacion-resultados/inventario-ficticio.xlsx`) para subirlo en Almacén → Carga inicial (local o staging, nunca producción); `datos-ficticios --borrar` lo quita mientras solo tenga su carga |

### Auditor (`scripts/auditar-desconexiones.js`)

- **Solo lectura, en dos capas:**
  - abre la sesión con `SET SESSION TRANSACTION READ ONLY`, así que la base rechaza cualquier
    escritura;
  - `leer()` solo envía una sentencia `SELECT` o `WITH`, y rechaza cualquier otra antes de
    mandarla (`scripts/desconexiones/lectura.js`).
- **Credenciales remotas:** van en `~/.erp-auditoria.env`, en el equipo del usuario y fuera del
  repositorio. `AUDITORIA_ARCHIVO` cambia la ruta. Un agente nunca abre ni repite ese archivo.

  ```
  AUDITORIA_PROD_HOST=      AUDITORIA_STAGING_HOST=
  AUDITORIA_PROD_PORT=3306  AUDITORIA_STAGING_PORT=3306
  AUDITORIA_PROD_USER=      AUDITORIA_STAGING_USER=
  AUDITORIA_PROD_PASSWORD=  AUDITORIA_STAGING_PASSWORD=
  AUDITORIA_PROD_NAME=      AUDITORIA_STAGING_NAME=
  ```

- **Remote MySQL en hPanel:** déjalo restringido a tu IP y quítalo al terminar la medición.
- **Dónde están las reglas:** en `scripts/desconexiones/consultas.js`. Reutiliza las del código
  (`normal` de la liberación, las fases de `estadoProyecto`, el gasto real de
  `proyectosRepositorio`, `estadoDeModelos` y `claveModelo` de `src/dominio/modelosProyecto.js`
  y, para D12 y D13, `src/dominio/requisitosDeFase.js`) en vez de repetirlas.
- **Salida:** una tabla en consola y el archivo `linea-base-<entorno>-<fecha>.json` (en local lleva también el nombre de la base).

### Escenario, volumen y rendimiento

- **Solo local:** se niegan si la base no es `erp_eval` en `127.0.0.1` o `localhost`. No leen
  `.env`, borran del proceso las variables `GMAIL_*` y `DRIVE_*`, y por eso nunca envían correo ni
  suben a Google.
- **Arranque:** levantan la aplicación en `127.0.0.1`, en un puerto libre, y entran con un usuario
  admin local (`evaluacion@speal.local`). Antes crean la base, si falta, y la migran.
- **Base:** usan el contenedor de pruebas (`erp-test-db-3309`). `EVAL_DB_*` cambia la conexión.
- **Evidencias:** van al **Drive local** (`src/servicios/driveLocal.js`), en
  `evaluacion-resultados/drive-local/`, y se ven en `/evidencias-locales/…`.
  - El modo se activa solo con `DRIVE_LOCAL_DIR` y una base local; en los sitios publicados nunca.
  - El PDF de `--evidencia` se sube como `evidencia-instalacion.pdf` y no se copia al repositorio.
- **Qué registra el escenario:**
  - peticiones;
  - campos digitados y campos elegidos (los `*_id` y las listas cerradas);
  - cuántas veces se escribe o se elige el mismo dato: producto, seriales, materiales, cantidades,
    cliente y proyecto;
  - lo que hoy no se puede registrar.
- **Desconexiones provocadas:** el escenario provoca cuatro a propósito (D2.c, D3.c, D4.c y D6.b;
  hasta la 3b también D1.a y D10.a, que la Fase 4 ya no deja hacer). Si el auditor no encuentra
  alguna, el script sale con código 1.
- **Acciones prevenidas (desde la 2b):** el escenario intenta tres cosas que antes se podían y
  comprueba que el ERP las rechaza: OC sin enlace a la requisición (antes D4.a, 400), OC que pasa
  lo pedido (D4.c, 409) y recibir una OC sin aprobar (D5.a, 409). Si alguna no se rechaza, o el
  costo real no cuadra con consumido + compras directas, sale con código 1. Desde la 2c intenta
  tres más: una requisición que pasa la BOM (409), cambiar la BOM liberada sin cambio de diseño
  (409) y un material fuera de la BOM sin motivo (400). Desde la 3a, tres más: otro expediente del
  mismo modelo (409), un equipo más de los que lleva el proyecto (409) y pasar a Logística sin la
  FAT del equipo (409). Desde la 3b, cuatro más (ver la Fase 3b). Desde la 4, dos más: un serial
  mal digitado en el acta de entrega (409) y un acta de cierre sin acta de entrega (400).
- **Modelo reutilizado (desde la 3a):** al final, un segundo proyecto lleva el mismo modelo con 2
  equipos, sin rediseñarlo. El informe compara los campos que digita con los del expediente
  completo del primero.
- **Al repetir el escenario:** el modelo lleva el sufijo de la corrida (`PSA-30-<sufijo>`), así
  que cada corrida diseña uno nuevo y D6.a no aparece (hasta la 3a, cada unidad del mismo modelo
  abría otro expediente y D6.a aparecía desde la segunda corrida).

## Qué mide cada desconexión

Las marcadas **[E]** son estructurales: el ERP no tiene dónde registrar el dato, así que se
cuentan todos los registros y no suman al total de casos. Las marcadas **[I]** son informativas
(desde la Fase 5): el dato es válido, se muestra y tampoco suma.

| Clave | Indicadores |
|---|---|
| D1 Cotización y proyecto | a. Aceptadas sin proyecto · b. En marcha sin cotización aceptada ligada · c. En marcha sin presupuesto · d. Presupuesto distinto de la suma de las aceptadas, antes de IVA (hasta la 4: del valor cotizado, con y sin IVA) · e. Cotización de origen de varios proyectos, por revisar |
| D2 Producto en texto libre | a. Producto del expediente que no está en la cotización · b. Equipo entregado que no nombra el producto · c. Requisiciones y OC con líneas sin código (sin contar servicios) |
| D3 BOM y requisiciones | a. Requisición sin expediente liberado · b. Requisición creada antes de liberar · c. Requisición de proyecto con materiales fuera de la BOM, con o sin motivo (estructural hasta la 2b) · d. Proyecto en Producción o después con líneas de la BOM por pedir |
| D4 Requisición, OC y recepción | a. OC con líneas sin enlace a su requisición (sin contar cargos adicionales) · b. Requisición convertida o cerrada sin OC · c. Requisición con varias OC · d. OC aprobada hace más de 30 días con líneas por recibir |
| D5 Costos (costo real) | a. Costo con OC sin aprobar (0 desde la 2b) · b. Costo real mayor al presupuesto · c. Costo real sin presupuesto |
| D6 Modelo y unidad | a. Expediente que repite un modelo (los de antes de la 3a; los nuevos dan 409) · b. Equipo sin expediente · c. Proyecto en Calidad/FAT o después con equipos por registrar (hasta la 3a: expediente liberado sin serial) |
| D7 Verificaciones | a. Verificación por revisar, sin un requisito de la lista (hasta la 3b: que no coincide por nombre) |
| D8 Versión del diseño | a. Requisición con materiales de una versión anterior · b. Equipo fabricado con una versión anterior (hasta la 3b: cambio aprobado después de comprar o de entregar) |
| D9 Transferencias | a. Sin área receptora · b. Área en texto anterior, por revisar (hasta la 3b: escrita de varias formas) · c. Sin confirmación de recibido (estructural hasta la 3b) |
| D10 Entrega y equipos | a. Ítem con serial sin equipo del registro ni marca de no serializado · b. Ítem sin serial ni marca · c. Acta de cierre sin acta de entrega (desde la 4 solo los datos anteriores) |
| D11 Servicio y diseño | a. Reporte en un proyecto distinto al del equipo · b. Hallazgos de un equipo con expediente sin decidir si afectan el diseño, o marcados sin su cambio (estructural hasta la 3b) |
| D12 Fase sin documento | a–g. Diseño o después sin cotización aceptada · Compras sin los expedientes de sus modelos liberados · Producción sin OC aprobada · Calidad/FAT sin todos los equipos registrados con su serial · Logística sin FAT conforme de cada equipo (hasta la 3a: validación conforme del expediente) · Instalación sin acta de entrega · Seguimiento sin acta de cierre |
| D13 Actividades y documentos | a. Completada sin su documento · b. Documento hecho y actividad sin marcar · c. "Recibir materiales" completada sin recepción en el almacén (estructural hasta la 2b) |
| D14 Personas | a. Proyectos activos con responsable inactivo (hasta la 5: filas en el "equipo del proyecto" oculto) · b. Tareas sin proyecto, **[I]** desde la 5 · c. Actividades de la fase actual sin responsable ni responsable de etapa (desde la 5 solo los datos anteriores) |
| D15 Datos eliminados | a. Documentos de un proyecto eliminado (desde la 5 también cotizaciones) · b. Proyectos de un cliente eliminado |
| D16 Gestión de riesgos | a. Expediente aprobado sin plan FO-ID-009 aprobado o sin la lista FO-ID-010 "aprobada" · b. Expediente aprobado con riesgos sin verificación del control o sin "aceptable" (desde la 6a solo los datos anteriores) |
| D17 Cambios de diseño | a. Cambio aprobado sin la evaluación de impacto completa (desde la 6c solo los datos anteriores) |
| D18 Cierre verificado | Proyecto cerrado sin lo a. técnico (FAT conforme y acta de entrega), b. documental (críticas aprobadas), c. administrativo (OC pagadas y requisiciones cerradas) o d. contractual (acta de cierre) del cierre (desde la 7a solo los datos anteriores) |
| D19 Identificación y liberación del diseño | a. Expediente liberado sin código del diseño · b. Expediente liberado con un incumplimiento crítico: riesgo no aceptable, validación o módulo lógico no conforme, o pre-liberación "no aprobada" (desde la 7b solo los datos anteriores) |
| D20 Fallas en campo | a. Falla llevada a diseño sin evaluación técnica (causa y análisis) (desde la 7b solo los datos anteriores) |
| D21 Inspección al recibir y niveles de aprobación de OC | a. Recibido en cuarentena hace más de 15 días sin la decisión de Calidad · b. OC aprobada por un cargo distinto del de su nivel (ni admin ni Gerente General) |
| D22 Costo, margen y aprobación de las cotizaciones | a. Cotización enviada o aceptada con ítems sin costo (sin margen) · b. Cotización decidida en aprobación por un cargo distinto del de su nivel (ni admin ni Gerente General) (desde la 7d solo los datos anteriores) |

Cada indicador tiene un id estable (`D4.c`), que sirve para comparar mediciones entre fases.

## Fase 1: fases y actividades atadas a documentos (D12 y D13)

- **La regla vive en `src/dominio/requisitosDeFase.js`** (una sola fuente; la usan el servidor, la
  pantalla y el auditor):
  - pasar a Diseño exige cotización aceptada; a Compras, expediente liberado; a Producción, OC
    aprobada; a Calidad / FAT, equipo; a Logística, validación conforme; a Instalación, acta de
    entrega; a Seguimiento, acta de cierre. Si falta, la API responde 409 con `faltantes`;
  - las 7 actividades de la plantilla ligadas a un documento (10 desde el 2026-12-07) se marcan
    solas al existir el documento (`documento_tipo` y `documento_id`, migración 064) y no se
    completan, reabren ni renombran a mano;
  - devolver a una fase anterior exige motivo y lo hacen solo el responsable del proyecto y el
    Gerente General (o el rol admin). Al volver a avanzar se exige otra vez el documento.
- **Los proyectos que ya existen no se corrigen hacia atrás:** sus casos se tratan en la Fase 5.
- **Medición (2026-12-04, `erp_eval` recreada, escenario + 50 proyectos):**
  - el escenario avanza cada fase después de crear su documento, sigue encontrando sus 6
    desconexiones provocadas y reporta "Actividades ligadas a un documento marcadas solas: 7 de 7";
  - D12 = 0 y D13 = 0, igual que en la línea base de `erp_eval` (allí el escenario ya creaba todos
    los documentos antes de auditar). Total sin cambio: 407 casos. Lo que cambia es que hoy no se
    puede llegar a un caso nuevo de D12 o D13 por la API.
- **Rendimiento:** `/tableros/tiempos` calculaba el día de Colombia una vez por actividad (unas
  9.000 en `erp_eval`); ahora una vez por petición, y las transiciones salen con un JOIN en vez de
  un `IN` con miles de ids. El servicio pasó de 133 ms a 53 ms (p50, medido directo).
- **`/actividades/pendientes` paginada** (`pagina`, `tamanoPagina` hasta 200, 50 por omisión, y
  `periodo` con las mismas reglas de las tareas, `src/repositorios/periodoTrabajo.js`). Va en orden
  de urgencia, como Mis tareas, y trae `total` y un `resumen` (vencidas, por vencer, otras) que
  cuenta todas, así los contadores no dependen de la página. Mis tareas muestra "Ver más
  actividades"; la ventana de avisos e Inicio piden una página de 200. En `erp_eval` pasó de 80 ms
  a 21 ms (p50).

## Fase 2a: Almacén (FO-AM-001)

- **La regla vive en `src/dominio/inventario.js`** (pura): tipos de ítem (material, equipo,
  herramienta, gas), las ubicaciones de la hoja CONFIGURACION y los movimientos:
  - entrada: suma y recalcula el **promedio ponderado, sin IVA**; sin costo entra al promedio;
    con proyecto es lo que el proyecto devuelve;
  - salida: resta al promedio del momento; nunca deja el stock en negativo (409). Sin proyecto
    exige observación (consumo interno);
  - ajuste: suma o resta con motivo; no cambia el promedio;
  - préstamo (solo herramientas) y devolución, parcial o total.
- **El kardex no se edita:** cada movimiento guarda el saldo y el promedio que dejó. Se registra
  en una transacción con el ítem bloqueado (`FOR UPDATE`): dos salidas a la vez no dejan el stock
  en negativo.
- **Permisos:** registran el Coordinador de Almacén / Almacenista y el Auxiliar de compras y
  almacén (`registrar_inventario`); el Coordinador de Inventarios de gases, solo gases
  (`registrar_inventario_gases`). Los demás consultan.
- **Stock mínimo:** al cruzarlo, aviso en la campana a almacén y al Coordinador de Compras (y al
  de gases si es gas) con una requisición de reposición ya llena. Una requisición sin proyecto es
  una **reposición de almacén** (migración 067) y hay que marcarla; el auditor (D3) no la cuenta.
- **Costo del proyecto:** la ficha muestra "Consumido de almacén". En la 2a aún no entraba en la
  diferencia del presupuesto: lo comprado por OC y luego entregado contaba dos veces (resuelto en
  la 2b).
- **Medición (2026-12-04, `erp_eval`):**
  - el escenario crea dos ítems, registra lo comprado a mano y lo saca al proyecto: consumido
    $10.234.285,72, que cuadra con el promedio ponderado. Siguen las 6 desconexiones provocadas.
    "Registrar entradas y salidas de almacén" sale de lo no soportado; la recepción de la OC sigue
    pendiente (2b);
  - "Materiales de la BOM" sube de 9 a 11 veces: el ítem se escribe una vez en el inventario. Se
    reduce cuando la requisición y la BOM usen los ítems (2b y 2c);
  - rendimiento con 300 ítems y 3.300 movimientos (p50): inventario 4 ms, movimientos 19 ms,
    préstamos 5 ms. Las demás rutas siguen en su línea base;
  - revisión de sitio en local: 59 de 59 pantallas OK (se agregaron las cuatro de Almacén y la
    ficha de un ítem).

## Fase 2b: Compras conectadas

- **Requisición → OC → recepción → entrega** (migraciones 068 a 071):
  - la línea de requisición es ítem del inventario, servicio o material nuevo (sin código);
  - cada línea de OC va ligada a su línea de requisición y no pasa lo pedido (409; la requisición
    se bloquea con `FOR UPDATE`). Un material nuevo toma su código en la OC; lo crean almacén o el
    Coordinador de Compras (este, sin cantidad). Los cargos adicionales (flete) van sin requisición;
  - la recepción (solo OC aprobadas) crea una entrada por línea al neto sin IVA; la entrega crea la
    salida al proyecto al promedio ponderado. Almacén tiene las pestañas "Por recibir" y "Por
    entregar".
- **Valor de la OC:** una sola regla (`src/dominio/valorOrdenCompra.js` y su par en SQL) con
  descuento e IVA por línea. Las OC anteriores quedan con descuento e IVA en 0: su valor no cambia.
- **Costo del proyecto (antes de IVA):** comprometido = líneas de OC aprobadas; pagado = OC pagadas;
  compras directas = líneas aprobadas sin código; **costo real = consumido de almacén + compras
  directas**; diferencia = presupuesto − costo real. D5 usa el costo real.
- **Desvío del plan:** D4.a y D5.a ya no se pueden provocar por la API, así que el escenario
  comprueba que se rechazan (ver "Acciones prevenidas") y provoca D2.c en su lugar (un material
  nuevo que no se compra).
- **Medición (2026-12-04, `erp_eval`):**
  - escenario: consumido $38.212.571,44 (200 kg de tamiz a $44.000, 4 válvulas a $353.142,86 y el
    compresor a $28.000.000), compras directas $1.850.000, costo real $40.062.571,44, comprometido
    $40.294.000 y pagado $10.444.000; cuadran con el cálculo a mano. Aparecen las 5 provocadas y
    se rechazan las 3 prevenidas. 60 peticiones, 193 campos digitados y 94 elegidos;
  - "Materiales de la BOM" baja de 11 a 7 veces: la requisición elige el ítem y la OC lo hereda.
    Se reduce de nuevo cuando la BOM use los ítems (2c);
  - "Ligar cada ítem de la OC con su requisición", "Registrar que la OC es parcial" y "Registrar la
    recepción" salen de lo no soportado;
  - rendimiento (p50): `/proyectos` 27 → 29-30 ms (suma las subconsultas de costo),
    `/tableros/gerencial` 42 → 42-48 ms, `/tableros/compras` 10 → 9 ms, `/inventario/por-recibir`
    8 ms, `/inventario/por-entregar` 11 ms. `/tableros/general` (32 → 42 ms) y
    `/actividades/pendientes` (19 → 23 ms) subieron sin cambios de código en la 2b: los datos de
    `erp_eval` crecen con cada corrida del escenario (avisos y actividades);
  - revisión de sitio en local: 61 de 61 pantallas OK (se agregaron "Por recibir" y "Por
    entregar").

## Fase 2c: BOM con ítems

- **La lista de materiales del expediente** (migraciones 072 y 073):
  - cada línea es un ítem del inventario o un material nuevo (sin código: lo toma cuando la OC le
    pone el código a su línea de requisición); cantidad por equipo; lo pedido y lo que falta por
    pedir salen de las requisiciones ligadas;
  - con el expediente pendiente se edita libremente; liberado, solo con un cambio de diseño
    aprobado del mismo expediente, sin bajar de lo pedido ni quitar lo pedido (409). La pantalla
    está en el paso Salidas del expediente.
- **Requisición desde la BOM:** sus líneas llegan hasta lo que falta por pedir (409), solo de
  expedientes liberados del mismo proyecto. Se crea y edita con las líneas de la BOM bloqueadas
  (`FOR UPDATE`): dos requisiciones a la vez no pasan la BOM. En un proyecto con BOM, un material
  fuera de ella lleva motivo (400); los servicios no.
- **Auditor:** D3.c deja de ser estructural (requisiciones con materiales fuera de la BOM, con o
  sin motivo) y se agrega D3.d (proyectos en Producción o después con líneas por pedir).
- **Datos ficticios** (`npm run datos-ficticios`, `scripts/datos-ficticios/`): 144 ítems `FIC-…`
  (71 con existencias) de las dos líneas de SPEAL, equipos y gases medicinales e industriales
  (cilindros y válvulas CGA, red de gases medicinales, criogenia, llenado de cilindros, soldadura y
  oxigenoterapia). 4 clientes "[Ficticio] …" (hospital, IPS domiciliaria, metalmecánica y
  distribuidora de gases) con 9 proyectos y su expediente:
  - liberados: generador de oxígeno PSA 10 Nm³/h (con un cambio de diseño aprobado) y red de gases
    medicinales de 24 camas (aprobados); PSA 30 Nm³/h, estación de llenado de cilindros de 10
    puestos y kit de oxigenoterapia domiciliaria (con restricciones);
  - pendientes: generador de nitrógeno PSA 20 Nm³/h, analizador de oxígeno, central criogénica de
    3000 L y red de gases industriales de 8 puestos.
  - 169 líneas de BOM, 20 de ellas materiales nuevos.
  - Sin correos ni avisos a otras personas: todo responsable es el usuario que carga y los
    proyectos quedan en Prospecto (cambiar de fase envía correo).
  - No duplica: si los proyectos ficticios existen, no carga. `--borrar` los quita (BOM,
    expedientes, proyectos, cliente e ítems); lo que el equipo usó (requisiciones de esos proyectos,
    ítems con movimientos o en una requisición o BOM) se informa y no se toca.
  - `staging` solo apunta a `https://erp-test.speal-pad.com` y entra con una cuenta admin de
    `~/.erp-datos-ficticios.env` (`DATOS_CORREO`, `DATOS_PASSWORD`). Excepción autorizada por el
    usuario el 2026-12-04, solo para estos datos.
- **Medición (2026-12-04, `erp_eval`):**
  - escenario: aparecen las 6 provocadas y se rechazan las 6 prevenidas; el compresor toma en la
    BOM el código que le pone la OC. 65 peticiones, 204 campos digitados y 99 elegidos (la 2b: 60,
    193 y 94): la BOM se escribe una vez (5 peticiones, 13 campos) y la requisición baja de 17 a 15
    campos digitados;
  - "Materiales de la BOM" baja de 7 a 6 veces. Quedan dos: el compresor y el tablero se escriben
    en la BOM como materiales nuevos y otra vez cuando Compras crea su ítem;
  - "Ligar la lista de materiales (BOM) del expediente con la requisición" sale de lo no
    soportado;
  - datos ficticios: cargar, volver a cargar (no duplica), borrar y cargar otra vez, sin errores;
    `--borrar` deja lo que una requisición de prueba usaba;
  - rendimiento (p50, 60 peticiones por ruta, 68 proyectos): `/expedientes-diseno/:id/bom` 3 ms,
    `/proyectos/:id/bom` 3 ms, `/requisiciones` 3 ms (igual), `/proyectos` 29 → 23 ms. Sin cambios
    de código en los tableros: gerencial 42 → 49 ms, tiempos 23 → 28 ms y compras 9 → 12 ms crecen
    con los datos (53 → 68 proyectos);
  - en la primera medición, `/inventario/por-recibir` y `/inventario/por-entregar` dieron 70 y 107
    ms: MariaDB tenía desactualizadas las estadísticas del índice de `inventario_movimientos`
    (cardinalidad 4 con 3.900 filas, casi todas sin requisición) y recorría la tabla completa. Con
    `ANALYZE TABLE` volvieron a 4 ms. No es un cambio de la 2c;
  - revisión de sitio en local: 62 de 62 pantallas OK (se agregó el paso Salidas del expediente,
    que trae la BOM).

## "Ir a…": dónde se hace cada actividad (2026-12-07)

- **El mapa vive en `src/dominio/destinosActividades.js`** (una sola fuente): cada una de las 177
  actividades de la plantilla, por fase, va a un campo de la ficha, a los responsables de la etapa,
  a un paso del expediente, a la requisición, a la OC, al almacén filtrado por el proyecto, al
  serial del expediente, a las actas, a un reporte de servicio de su tipo, a Evidencias o al Gantt
  (las que no tienen registro en el ERP). `GET /proyectos/:id/actividades` devuelve `destino`
  (`tipo`, `texto`, `enlace`, `seMarcaSola`) o `null`. Si el documento aún no existe, el enlace
  lleva a crearlo.
- **Las 3 de creación del proyecto se marcan solas** ("Crear proyecto en el sistema", "Asignar
  código del proyecto" y "Registrar cliente / área solicitante"; decisión del usuario del
  2026-12-07): el documento es el propio proyecto (`documento_tipo = 'proyecto'`). Las migraciones
  074 (transición) y 075 (estado) las completan en los proyectos activos que ya las tenían
  abiertas; solo datos, se pueden repetir.
- **Auditor:** D13.c deja de ser estructural: cuenta "Recibir materiales" completada sin recepción
  en el almacén (`recepciones_oc` de una OC de una requisición del proyecto).
- **Medición (2026-12-07, `erp_eval`):**
  - escenario: "Actividades ligadas a un documento marcadas solas: 10 de 10" (antes 7 de 7); siguen
    las 6 provocadas y las 6 prevenidas;
  - auditor: D12 = 0 y D13 = 0 con 650 actividades ligadas en 65 proyectos (los anteriores
    quedaron marcados por 074 y 075); D13.c, 0 de 0 (el escenario no marca "Recibir materiales").

## Fase 3a: expediente por modelo, equipos y FAT por equipo (2026-12-09)

- **Un expediente por modelo** (decisiones del usuario del 2026-12-09; reglas en
  `src/dominio/modelosProyecto.js`):
  - el modelo es obligatorio y no se repite (409 con el expediente existente);
  - el proyecto dice qué modelos lleva y cuántos equipos de cada uno ("Equipos a fabricar",
    `proyecto_modelos`);
  - cada equipo se registra con su serial en el registro de equipos, solo con el expediente
    liberado y hasta la cantidad;
  - cada equipo tiene su FAT y cuenta la última.
- **Fases:** Diseño → Compras exige los expedientes de sus modelos liberados; Producción →
  Calidad/FAT, todos los equipos registrados; Calidad/FAT → Logística, la FAT conforme de cada
  equipo. "Aprobar prueba FAT" se marca sola con ella.
- **BOM por proyecto:** requerido = cantidad por equipo × equipos del modelo en el proyecto; lo
  pedido es de cada proyecto.
- **Migraciones 076 a 083.** 077, 081 y 083 son solo datos y se pueden repetir:
  - 077: una línea por expediente con su proyecto (cantidad = sus equipos, mínimo 1);
  - 081: el serial del expediente que no estaba en el registro de equipos entra a él;
  - 083: en los proyectos que ya pasaron Calidad/FAT, cada equipo con validación conforme recibe
    una FAT conforme "tomada de la validación del expediente".
- **Auditor:** D6.c pasa a "proyectos en Calidad/FAT o después con equipos por registrar"; D12.d y
  D12.e salen de las reglas nuevas.
- **Medición (2026-12-09, `erp_eval`):**
  - migraciones sobre lo existente (74 proyectos, 70 expedientes con serial): 74 líneas de modelo,
    70 equipos al registro y 65 FAT tomadas de la validación. D6.c, D12 y D13 quedan en 0 en los
    65 proyectos ya en Calidad/FAT o después (650 actividades ligadas);
  - escenario: siguen las 6 provocadas, se rechazan las 9 prevenidas (3 nuevas: otro expediente
    del mismo modelo, un equipo de más y Logística sin FAT) y se marcan solas 10 de 10 actividades.
    69 peticiones, 211 campos digitados y 103 elegidos (antes 65, 204 y 99): el expediente baja de
    3 a 2 campos (sin serial); son nuevos el equipo (2 campos), su FAT (3 y 1 elegido) y el segundo
    proyecto;
  - segundo proyecto del mismo modelo: 1 campo digitado para llevar el modelo (la cantidad), frente
    a 64 del expediente completo;
  - "Serial de la planta" sigue 3 veces, ahora en el registro de equipos en vez del expediente. El
    acta de entrega todavía lo digita (sigue en lo no soportado);
  - auditor después del escenario y 50 proyectos más (125 en marcha): D6.a = 64, los mismos de antes
    de la 3a (ninguno nuevo); D6.c, D12 y D13 en 0 (1.247 actividades ligadas);
  - volumen: la carga se detuvo en la corrida 21 por un NIT de proveedor repetido. El escenario lo
    sacaba al azar con 6 cifras y chocó con uno de los 189 proveedores (falla del script desde la
    2b, no de la 3a). Ahora el NIT sale del sufijo de la corrida; se completaron los 50 (30 en
    61,7 s, 2.070 peticiones);
  - rendimiento (p50, 20 peticiones por ruta, 193 proyectos): `/proyectos/:id/modelos` 8 ms,
    `/expedientes-diseno/:id` 9 ms, la BOM 7 y 8 ms, `/equipos` 12 ms. Sin cambios de código en
    los tableros ni en las actividades pendientes, crecen con los datos (68 → 193 proyectos, 22.000
    actividades): general 42 → 110 ms, gerencial 49 → 169 ms, tiempos 28 → 118 ms y
    `/actividades/pendientes` 23 → 51 ms. Producción tiene muchos menos proyectos; se revisa si
    crece;
  - el escenario tardó 4,1 s en la primera corrida después de migrar (arranque en frío) y 1,3 s al
    repetirlo;
  - datos ficticios: los 9 proyectos ya cargados los cubrió la 077. `--borrar` dejó 5, porque la
    081 les creó el equipo con el serial de su expediente y un proyecto con equipos fabricados no
    se borra. En staging pasará lo mismo. Con esos equipos eliminados en `erp_eval`, borrar, cargar
    (cada proyecto con su modelo × 1 y sin equipos) y volver a cargar (no duplica) funcionan;
  - revisión de sitio en local: 62 de 62 pantallas OK.

## Fase 3b: trazabilidad del diseño (2026-12-09)

- **Versión del diseño** (decisión del usuario del 2026-12-09; reglas en
  `src/dominio/trazabilidadDiseno.js`):
  - empieza en v1 y sube al aprobar un cambio, una sola vez (reenviar la aprobación, o rechazarlo y
    volverlo a aprobar, no la sube otra vez). Va en una transacción con el expediente bloqueado:
    dos aprobaciones a la vez dejan versiones distintas;
  - la línea de la requisición que sale de la BOM y el equipo guardan la versión con la que se
    hicieron. El cambio aprobado lista "Quedaron con la versión anterior" (requisiciones y equipos,
    con enlace) y esos registros llevan la marca "v1 (anterior)";
  - los cambios aprobados antes de la 3b no tienen versión: el expediente queda en v1.
- **Verificaciones:** el requisito se elige de la lista (`requisito_id`). Las anteriores cuyo nombre
  no coincide quedan "por revisar"; se ligan con un selector aunque el expediente esté liberado.
- **Transferencias:** área y método de una lista cerrada (FO-ID-001). "Confirmar recibido" lo hace
  cualquiera con sesión, una vez (409 si ya estaba), y quedan quién y cuándo.
- **FO-ID-001:** capacidad nominal y tecnología (sugerencias del listado maestro de seriales),
  etapa revisada y fecha compromiso en las revisiones, y restricciones de la liberación:
  obligatorias al aprobar con restricciones (400) y visibles en "Equipos a fabricar".
- **Migraciones 084 a 094.** 087, 089, 091 y 094 son solo datos y se pueden repetir:
  - 087 y 089: lo pedido de la BOM y los equipos con expediente quedan en v1;
  - 091: liga cada verificación al requisito con el mismo nombre (la intercalación de la base no
    distingue mayúsculas ni tildes); lo demás queda por revisar;
  - 094: toma el área de la lista cuando el texto coincide; el texto se conserva.
- **Auditor:** D7, D8 y D9 cambian de indicadores (tabla de arriba). D9.c deja de ser estructural:
  ahora el recibido se registra.
- **Medición (2026-12-09, `erp_eval`):**
  - antes de la 3b: D7.a 0 de 382, D8 0, D9.a y D9.b 0 y D9.c 127 [E];
  - migraciones: la 091 ligó 424 de 424 verificaciones (0 por revisar) y la 094 dio área a 140 de
    140 transferencias. Quedan en v1 361 líneas de la BOM pedidas y 145 equipos. Hay 24 cambios
    aprobados de antes, sin versión;
  - escenario: siguen las 6 provocadas y se rechazan las 13 prevenidas (4 nuevas: verificación sin
    elegir el requisito, área escrita a mano, recibido dos veces y aprobar con restricciones sin
    escribirlas). Un cambio aprobado antes de comprar sube el diseño a v2 y nada queda en la
    versión anterior. 71 peticiones, 215 campos digitados y 107 elegidos (antes 69, 211 y 103): el
    requisito de la verificación ahora se elige (3 campos menos digitados); son nuevos la capacidad
    y la tecnología, la etapa revisada, el método de la transferencia, el recibido y el cambio;
  - segundo proyecto del mismo modelo: 1 campo digitado, frente a 65 del expediente completo;
  - auditor después del escenario y 30 proyectos más: D7 0 de 478, D8 0 (206 requisiciones y 156
    equipos), D9.a y D9.b 0 y D9.c 128 de 159: las anteriores a la 3b; las 31 nuevas tienen su
    recibido;
  - volumen: 30 proyectos y 2.130 peticiones en 60,1 s;
  - rendimiento (p50): `/expedientes-diseno/:id` 7 ms, `/proyectos/:id/modelos` 5 ms, las BOM 4 y
    5 ms. Los tableros siguen creciendo con los datos (general 115 ms, gerencial 143 ms, tiempos
    124 ms) sin cambios de código;
  - datos ficticios: `--borrar` y cargar funcionan; las 3 liberaciones con restricciones las
    escriben;
  - revisión de sitio en local: 62 de 62 pantallas OK.

## Fase 4: comercial, entrega y servicio (2026-12-10)

- **Cotizaciones del proyecto** (decisiones del usuario del 2026-12-10; reglas en
  `src/dominio/comercialEntrega.js`):
  - cada cotización es de un solo proyecto y un proyecto puede tener varias: la de origen y las
    adicionales. La adicional se crea desde la ficha ("Nueva cotización adicional") o se liga una
    aceptada del mismo cliente ("Ligar cotización"); la de origen no se quita;
  - una aceptada sin proyecto muestra "Crear proyecto" (cliente, nombre y presupuesto salen de
    ella) o "Ligar a un proyecto del cliente".
- **Presupuesto automático:** la suma, antes de IVA, de las cotizaciones aceptadas del proyecto. Se
  recalcula al ligar, aceptar, versionar o quitar una cotización y no se edita a mano (400). Sin
  cotizaciones sigue siendo manual. Un presupuesto anterior que no cuadra queda "por revisar", con
  el botón "Usar el valor de las cotizaciones".
- **Acta de entrega:** cada ítem es un equipo del registro del proyecto (se elige; descripción,
  marca, modelo y serial salen del equipo) o un ítem "No serializado". Un serial que no está en el
  registro da 409. El acta de cierre exige el acta de entrega; si el proyecto tiene una, se elige
  sola.
- **Falla en campo:** la casilla "La falla afecta el diseño del modelo" (solo si el equipo tiene
  expediente) crea un cambio propuesto en el expediente, con los hallazgos y el motivo. El reporte
  enlaza el cambio y el cambio dice de qué reporte viene. I+D lo decide como cualquier cambio.
- **Migraciones 095 a 102.** 096, 098, 099 y 102 son solo datos y se pueden repetir; lo que no se
  puede decidir solo queda por revisar (`docs/prechequeo-produccion.sql`, secciones 4 a 9, lo lista
  antes de desplegar):
  - 096: la cotización de origen queda ligada a su proyecto si es origen de uno solo;
  - 098: el ítem del acta se liga al equipo con su serial, si es del mismo cliente;
  - 099: el acta de cierre toma el acta de entrega cuando el proyecto tiene una sola;
  - 102: el presupuesto vacío se llena con la suma de las aceptadas. Uno cargado no se toca.
- **Auditor:** D1, D10 y D11 cambian de indicadores (tabla de arriba). D1.e es nuevo. D11.b deja de
  ser estructural: ya no quedan indicadores estructurales.
- **Medición (2026-12-10, `erp_eval`):**
  - después de las migraciones y el escenario: D1.b, D1.c, D1.d y D1.e en 0 de 158 proyectos;
    D10.b y D10.c en 0. Quedan por revisar los datos anteriores que las corridas pasadas
    provocaron a propósito: D1.a 157 cotizaciones adicionales sin proyecto, D10.a 156 ítems con
    el serial mal digitado y D11.b 156 reportes con hallazgos sin decidir;
  - escenario: 4 provocadas (D1.a y D10.a ya no se pueden provocar) y se rechazan las 15
    prevenidas (2 nuevas: serial mal digitado en el acta, 409, y acta de cierre sin acta de
    entrega, 400). El presupuesto sale solo: 170.000.000 antes de IVA, igual a la suma de las 2
    cotizaciones. La falla crea el cambio N° 2, pendiente. 71 peticiones, 208 campos digitados y
    113 elegidos (antes 71, 215 y 107): el acta elige los equipos en lugar de digitar su serial,
    marca y modelo. El serial de la planta se digita 2 veces (equipo y reporte);
  - auditor después del escenario y 50 proyectos más: D1.a, D10.a y D11.b siguen en 157, 156 y
    156 (ningún caso nuevo); lo demás de D1, D10 y D11 en 0 de 208 proyectos;
  - volumen: 50 proyectos y 3.550 peticiones en 52,5 s;
  - rendimiento (p50): `/proyectos` 25 ms, `/cotizaciones` 4 ms, `/actas-entrega-equipos` 4 ms,
    `/reportes-servicio-tecnico` 5 ms. Los tableros siguen creciendo con los datos (general 125
    ms, gerencial 171 ms, tiempos 118 ms) sin cambios de código;
  - datos ficticios: `--borrar` y cargar funcionan (proyectos sin cotización, con presupuesto
    manual);
  - revisión de sitio en local: 62 de 62 pantallas OK.

## Fase 5: personas y datos reales (2026-12-10)

- **Responsables por etapa por omisión** (decisiones del usuario del 2026-12-10; reglas en
  `src/dominio/personasProyecto.js`): al crear un proyecto, pasarlo de fase o devolverlo, si la
  etapa a la que entra no tiene responsables queda el responsable del proyecto (si está activo; si
  no, no bloquea). El último responsable de la etapa actual no se quita (409).
- **Equipo oculto retirado:** sin rutas (`/proyectos/:id/equipo` da 404) y sin mostrar proyectos
  en Inicio. La tabla `proyecto_equipo` queda como historial: la línea de tiempo y la auditoría
  siguen mostrando sus eventos.
- **Borrar sin dejar huérfanos:** un cliente con proyectos, cotizaciones o equipos vivos no se
  elimina (409 con la lista). Eliminar un proyecto deja sin proyecto sus cotizaciones (auditado),
  que se pueden ligar a otro.
- **Tareas sin proyecto:** son válidas (internas o personales). D14.b pasa a informativo.
- **Migración 103** (solo datos, se puede repetir): pone al responsable del proyecto en la fase
  actual de cada proyecto activo que no tiene responsable de etapa. Reactiva una asignación
  quitada en lugar de duplicarla. Un responsable inactivo queda por revisar (D14.a).
  `docs/prechequeo-produccion.sql`, secciones 10 a 14, lista lo que queda por revisar.
- **Inventario de datos** (`npm run inventariar`, solo lectura): por tabla, cada registro vivo
  queda como ficticio (`[Ficticio]` o `FIC-`, él o lo que lo contiene), de prueba (prueba, test,
  demo, QA, E2E, EVAL o "ficticio" sin corchetes) o posible real. Da código, nombre, quién lo creó
  (o su responsable o solicitante) y cuándo; nunca correos, teléfonos ni números de
  identificación. No copia ni borra: el usuario decide registro por registro.
- **Auditor:** D14.a = proyectos activos con responsable inactivo; D14.b informativo; D15.a cuenta
  también las cotizaciones de un proyecto eliminado. Los totales ya no suman los informativos.
- **Avisos de vencimiento:** con un responsable de etapa en cada proyecto, la consulta de avisos
  pasó de 12 a 90 ms en `erp_eval` porque empezaba por los responsables y leía todas las
  actividades de cada proyecto. Ahora empieza por las actividades de la ventana (`STRAIGHT_JOIN`
  en `listarParaAviso`).
- **Medición (2026-12-10, `erp_eval`):**
  - después de la 103: 0 proyectos activos sin responsable en su fase actual;
  - escenario: D14.c ya no aparece en el proyecto (ninguna "otra desconexión"); 4 provocadas, 15
    prevenidas; 71 peticiones, 208 campos digitados y 113 elegidos (igual que la 4);
  - auditor después del escenario y 50 proyectos más: D14 y D15 en 0 de 461 proyectos. D1.a,
    D10.a y D11.b siguen en 157, 156 y 156 (datos anteriores); el total sube solo por las 4
    provocadas de cada corrida;
  - volumen: 50 proyectos y 3.550 peticiones en 52,1 s;
  - rendimiento (p50): `/proyectos` 18 ms, `/actividades/pendientes` 85 ms (172 ms antes de
    ajustar los avisos; 59 ms en la 4 con 408 proyectos: crece con las 43.125 pendientes del
    usuario de la evaluación), tableros general 145 ms, gerencial 195 ms y tiempos 129 ms;
  - inventario local: los 9 proyectos ficticios y sus 4 clientes, ficticios; lo del escenario y
    el volumen, de prueba; quedan como posibles reales los ítems de almacén del volumen y el
    usuario de la evaluación;
  - datos ficticios: `--borrar` (los clientes ficticios se eliminan después de sus proyectos) y
    cargar funcionan; cada proyecto ficticio queda con quien lo carga como responsable de
    Prospecto;
  - revisión de sitio en local: 62 de 62 pantallas OK.

## Fase 6a: gestión de riesgos FO-ID-009 y FO-ID-010 (2026-12-10)

- **Regla única:** `src/dominio/gestionRiesgos.js` (catálogos, los 13 criterios del FO-ID-010 y
  qué exige el resultado "aprobada"). La liberación la usa como paso `gestion_riesgos`, después de
  Riesgos; como los demás, solo bloquea "Aprobado".
- **Migraciones 104 a 107** (aditivas, se pueden repetir): verificación del control y "aceptable"
  en cada riesgo; `planes_gestion_riesgos` (uno por expediente); `preliberacion_criterios` (los 5
  manuales); resultado de la lista en el expediente. No cambian datos: los expedientes aprobados
  antes quedan en D16 por revisar. `docs/prechequeo-produccion.sql`, secciones 15 y 16.
- **Escenario y datos ficticios:** llenan el plan, los criterios y el resultado
  (`scripts/evaluacion/gestionRiesgos.js`) y se siguen liberando como Aprobado. La revisión de
  sitio visita el paso "Gestión de riesgos".
- **Pool de conexiones:** `listarPasos` hacía sus 11 consultas a la vez y tomaba las 10 conexiones
  del pool en cada petición (en local, Jest daba "Too many connections"). Ahora van una tras otra.
- **Medición (2026-12-10, `erp_eval`):**
  - escenario: 4 provocadas, 15 prevenidas; 79 peticiones, 230 campos digitados y 119 elegidos
    (71, 208 y 113 en la 5: la gestión de riesgos agrega 8 peticiones y 22 campos);
  - auditor: D16 en 522 casos, todos expedientes aprobados antes de la 6a (datos anteriores);
  - revisión de sitio local: 64 de 64 pantallas.

## Fase 6b: archivos del expediente (2026-12-11)

- **Regla única:** `src/dominio/archivosExpediente.js` (tipos por extensión y tipo, 25 MB en el
  expediente y 10 MB en lo demás, y cuándo se pueden subir o quitar).
- **Migración 108** (aditiva, se puede repetir): `expedientes_diseno.drive_folder_id`. No cambia
  datos.
- **Drive:** una carpeta por expediente dentro de `DRIVE_FOLDER_ID`, creada con el primer archivo
  con el expediente bloqueado: dos archivos a la vez no crean dos carpetas (prueba de integración
  con Drive simulado).
- **Pruebas de punta a punta con archivos:** el servidor de Playwright usa el Drive local
  (`DRIVE_LOCAL_DIR`, carpeta temporal del sistema); `global-teardown` borra los adjuntos de los
  usuarios de prueba.
- **Medición (2026-12-11, `erp_eval`):** escenario igual que en la 6a (no sube archivos);
  revisión de sitio local 65 de 65 (visita Salidas, Gestión de riesgos y Liberación).

## Fase 6c: evaluación de impacto de los cambios (2026-12-11)

- **Regla única:** `src/dominio/impactoCambio.js` (las preguntas del FO-ID-001, hoja Cambios; qué
  exige aprobar un cambio y cuándo se edita la evaluación).
- **Las preguntas:** el formato trae 12. Las 11 primeras van en `cambios_diseno_impacto`; la
  última, "¿Requiere nueva validación?", es el dato "Requiere validación" del cambio, para no
  preguntarla dos veces.
- **Migraciones 109 y 110** (aditivas, se pueden repetir): documentos afectados, riesgo afectado y
  si requiere verificación y validación en `cambios_diseno`; tabla `cambios_diseno_impacto`. No
  cambian datos: los cambios aprobados antes quedan en D17 por revisar.
  `docs/prechequeo-produccion.sql`, secciones 17 y 18.
- **Aprobar exige la evaluación:** se revisa dentro de la transacción que aprueba, con el cambio
  bloqueado; editar la evaluación también lo bloquea. Una prueba de integración aprueba y borra
  una respuesta a la vez: nunca queda un cambio aprobado con la evaluación incompleta.
- **Escenario y datos ficticios:** crean el cambio pendiente, llenan su evaluación y lo aprueban
  (`scripts/evaluacion/impactoCambio.js`). El escenario prueba además que crear un cambio ya
  aprobado sin evaluación da 409 (D17.a, prevenida). La revisión de sitio visita el paso Cambios.
- **Tablas de las secciones del expediente:** pasaron a ancho por contenido (`tabla-subrecurso`).
  Con la columna Impacto, la tabla de Cambios ya no cabía con columnas de ancho fijo.
- **Medición (2026-12-11, `erp_eval`):**
  - escenario: 4 provocadas, 16 prevenidas; 81 peticiones, 266 campos digitados y 120 elegidos
    (79, 230 y 119 en la 6b: la evaluación agrega 2 peticiones y 36 campos);
  - auditor: D17 en 136 de 138 cambios aprobados, todos anteriores a la 6c (los 2 completos son
    de las corridas del escenario);
  - revisión de sitio local: 66 de 66 pantallas.

## Fase 6d: módulo lógico, planificación y datos del FO-ID-001 (2026-12-11)

- **Reglas únicas:** `src/dominio/moduloLogico.js` (qué pide la hoja Configuración módulo) y
  `src/dominio/plantillaFoId001.js` (los textos de la planificación y las filas típicas del
  formato). La liberación suma dos pasos: Planificación (el primero) y Módulo lógico (después de
  Validaciones); son 12 con Liberación. Como los demás, solo bloquean "Aprobado".
- **Módulo lógico:** si el equipo no lo lleva, basta con decirlo. Si lo lleva, pide sus 7 datos,
  el respaldo del programa ("Sí" y dónde está), el control de acceso (y el método si es "Sí"), la
  prueba de secuencia ("Sí" y su registro) y la prueba funcional conforme. Respaldo y prueba en
  "Sí" salen del criterio de liberación del formato ("respaldada y probada").
- **Planificación:** responsable, fecha de inicio y 4 textos. Los expedientes nuevos traen los
  textos del formato; a los anteriores no se les rellenan: el formulario ofrece "Usar los del
  FO-ID-001".
- **Precarga "Cargar los del FO-ID-001":** solo con el expediente pendiente y la sección vacía
  (409), todo o nada en una transacción, con auditoría por fila y el responsable de diseño como
  responsable. El formato trae 18 requisitos (14 de Entradas y 4 de Identificación sin más datos),
  12 salidas, 6 validaciones, 10 riesgos y 8 transferencias. Las verificaciones no se precargan:
  cada una se liga a un requisito.
- **Datos que se exigen:** responsable y fecha en las verificaciones; criterio, evidencia,
  responsable y fecha en las validaciones. Opcionales: la relación con la entrada de la salida y
  la salida relacionada de la verificación (si es de otro expediente, 400).
- **Migraciones 111 a 115** (aditivas, se pueden repetir): `configuraciones_modulo_logico` (una
  por expediente), planificación en `expedientes_diseno`, `salidas_diseno.relacion_entrada` y los
  datos nuevos de verificaciones y validaciones. No cambian datos. El auditor no suma casos: los
  expedientes aprobados antes ya quedan por revisar en D16. `docs/prechequeo-produccion.sql`,
  sección 19.
- **Escenario y datos ficticios:** llenan la planificación y el módulo lógico
  (`scripts/evaluacion/controlDiseno.js`) y los datos nuevos, y se siguen liberando como Aprobado.
  El escenario prueba además que precargar una sección con registros da 409 (prevenida). La
  revisión de sitio visita los pasos Planificación y Módulo lógico.
- **No entra (no estaba en el plan):** la tabla de pruebas de funciones del módulo lógico (6 filas)
  y la firma de aprobación del Director.
- **Medición (2026-12-11, `erp_eval`):**
  - escenario: 4 provocadas, 17 prevenidas; 83 peticiones, 283 campos digitados y 130 elegidos
    (81, 266 y 120 en la 6c: la planificación y el módulo lógico agregan 2 peticiones y 27
    campos);
  - revisión de sitio local: 68 de 68 pantallas.

## Fase 6e: pruebas y aprobación del módulo lógico, justificación de los cambios (2026-12-12)

- **Reglas:** `src/dominio/moduloLogico.js` (las 6 pruebas de funciones del FO-ID-001 y qué
  falta para aprobar) e `src/dominio/impactoCambio.js` (la justificación técnica entra en la
  evaluación de impacto).
- **Módulo lógico:** si el equipo lo lleva, se piden además las 6 pruebas (arranque, ciclo PSA,
  parada, falla de alimentación, alarmas y recuperación) con su resultado obtenido y "Cumple:
  Sí", y la aprobación del Director de Operaciones y Producción (permiso nuevo
  `aprobar_modulo_logico`), distinto de quien registró la configuración y con todo lo demás
  completo (409). Cambiar la configuración o una prueba borra la aprobación; guardar lo mismo no.
- **Cambios:** aprobar exige además la justificación técnica; el registro de observaciones es
  opcional. Las firmas por cargo del formato no se modelan: cuenta la aprobación del ERP.
- **Migraciones 116 a 118** (aditivas, se pueden repetir): `pruebas_modulo_logico`, aprobación
  en `configuraciones_modulo_logico` y justificación y observaciones en `cambios_diseno`. No
  cambian datos. D17 suma los cambios aprobados con la evaluación de la 6c pero sin
  justificación (anteriores). `docs/prechequeo-produccion.sql`, secciones 20 y 21.
- **Escenario y datos ficticios:** llenan las pruebas, aprueban el módulo y escriben la
  justificación de los cambios (`scripts/evaluacion/controlDiseno.js` e `impactoCambio.js`).
- **Medición (2026-12-12, `erp_eval`):**
  - escenario: 4 provocadas, 17 prevenidas; 84 peticiones, 296 campos digitados y 136 elegidos
    (83, 283 y 130 en la 6d: la aprobación agrega 1 petición y las pruebas y la justificación,
    19 campos);
  - auditor: D17 en 141 de 143 cambios aprobados (los 2 completos son de las corridas del
    escenario y de los datos ficticios);
  - revisión de sitio local: 68 de 68 pantallas.

## Fase 7a: actividades críticas, causas de retraso y cierre verificado (2026-12-15)

Primera etapa de los ajustes pedidos por Calidad (SIG-HSEQ, filas 3.4 y 6.8).

- **Reglas:** `src/dominio/actividadesCriticas.js` (las 15 críticas, las causas de retraso y el
  estado `por_aprobar`) y `src/dominio/cierreProyecto.js` (el cierre verificado).
- **Actividad crítica:** finalizarla pide al menos una evidencia y la deja "Por aprobar"; la
  aprueba o la devuelve (con motivo) otra persona con el permiso nuevo
  `aprobar_actividad_critica` (Jefe de Proyectos y Director de Operaciones y Producción). El Jefe
  de Proyectos marca o desmarca las críticas de cada proyecto; quitar una crítica pide el mismo
  permiso. Las que se marcan solas con su documento no pueden ser críticas.
- **Causa de retraso:** finalizar después de la fecha de fin pide la causa (cliente, proveedor,
  diseño, producción, logística, interna u otra con su detalle). Tiempos y KPI muestra "Retrasos
  por causa".
- **Cierre verificado:** pasar a Cerrado pide además la FAT conforme de cada equipo y el acta de
  entrega, las críticas aprobadas, las OC pagadas o contabilizadas, las requisiciones cerradas y
  el acta de cierre. La ficha lo muestra en "Falta por completar" desde Seguimiento.
- **Migraciones 119 y 120:** columnas nuevas en `proyecto_actividades` (aditiva) y, solo datos,
  las críticas de la lista abiertas en los proyectos activos (las completadas no se tocan). Se
  pueden repetir. `docs/prechequeo-produccion.sql`, secciones 22 a 25.
- **Escenario:** prueba que una crítica no se finaliza sin evidencia (409) y cuenta las críticas
  del proyecto. Los datos ficticios no cambian: sus proyectos ya traen las críticas al sembrar
  cada fase.
- **Medición (2026-12-15, `erp_eval`):**
  - migraciones 119 y 120: 4.011 actividades marcadas como críticas de 47.303;
  - escenario: 4 provocadas, 18 prevenidas (17 en la 6e); 84 peticiones, 296 campos digitados
    y 136 elegidos (sin cambio: la crítica se prueba con un intento rechazado);
  - auditor: D18 en 0 (no hay proyectos cerrados en `erp_eval`);
  - revisión de sitio local: 68 de 68 pantallas.

## Fase 7b: diseño, FAT y fallas en campo (2026-12-16)

Segunda etapa de los ajustes pedidos por Calidad (SIG-HSEQ, filas 4.2, 4.7, 6.3 y 6.5).

- **Liberación con incumplimientos críticos (4.7):** `incumplimientosCriticos` en
  `src/dominio/liberacionExpediente.js`. Un riesgo no aceptable, una validación no conforme, el
  módulo lógico no conforme (o una prueba de función que no cumple) o el resultado del FO-ID-010
  "no aprobada" impiden "Aprobado" y también "Aprobado con restricciones" (409 con
  `incumplimientos`); rechazar sigue permitido. La lista y la ficha los muestran.
- **Código del diseño (4.2):** `expedientes_diseno.codigo_diseno`, único sin distinguir
  mayúsculas, texto libre mientras SPEAL define el esquema. Es un dato de "Datos del modelo" y se
  exige para aprobar. Un expediente ya liberado sin código lo recibe una vez. La lista, los
  equipos, la BOM y las requisiciones muestran "código · modelo · Rev. N".
- **FAT por criterios (6.3):** `src/dominio/fatCriterios.js`. El protocolo sale de los requisitos
  de entrada y las validaciones del expediente (`GET /equipos/:id/fat/protocolo`). Cada FAT guarda
  sus criterios (`pruebas_fat_criterios`) con el valor medido y si cumple; "no aplica" pide decir
  por qué. El resultado lo calcula el ERP (no conforme si alguno no cumple); sin criterios, 409.
  Las FAT anteriores no se tocan.
- **Falla evaluada (6.5):** `src/dominio/evaluacionFalla.js`. `POST
  /reportes-servicio-tecnico/:id/evaluacion` con la causa y el análisis, permiso nuevo
  `evaluar_falla` (Jefe de Soporte Técnico y mantenimiento y Jefe de I+D+i). Solo la causa
  "diseño" crea el cambio de diseño (la casilla `afecta_diseno` ya no se marca a mano). Se corrige
  hasta que exista el cambio; con él, la causa ya no deja de ser el diseño (409).
- **Migraciones 121 a 123:** aditivas y repetibles (columna con índice único, tabla nueva y 4
  columnas en los reportes). `docs/prechequeo-produccion.sql`, secciones 26 a 29.
- **Escenario:** el expediente lleva su código; prueba la liberación con una validación no
  conforme (409), la FAT con el resultado elegido a mano (400) y la causa de una falla que ya es
  un cambio (409). La FAT se registra con el protocolo y la falla se evalúa. Los datos ficticios
  traen el código del diseño.
- **Medición (2026-12-16, `erp_eval`):**
  - escenario: 4 provocadas, 21 prevenidas (18 en la 7a); 85 peticiones, 302 campos digitados y
    147 elegidos (84, 296 y 136 en la 7a: el protocolo, sus 4 criterios y la evaluación);
  - auditor: D19.a en 274 de 277 expedientes liberados, D19.b en 0, D20.a en 112 de 115 fallas
    llevadas a diseño;
  - revisión de sitio local: 68 de 68 pantallas.

## Fase 7c: compras y almacén (2026-12-16)

Tercera etapa de los ajustes pedidos por Calidad (SIG-HSEQ, filas 5.2 y 5.6, y niveles de
aprobación de OC por monto).

- **Tipo de requisición y centro de costo (5.2):** `src/dominio/tiposRequisicion.js`. Proyecto,
  reposición de almacén, mantenimiento o administrativa. La de proyecto lleva el proyecto; las
  otras tres, un centro de costo activo y ningún proyecto (400). La BOM solo aplica a las de
  proyecto. Mantenimiento y administrativa se entregan y la salida guarda el centro; la
  reposición no se entrega. Centros de costo nuevos (`centros_costo`, ALM, MTO y ADM al
  arrancar), que administra el Director Administrativo y Financiero (permiso
  `gestionar_centros_costo`). Las requisiciones anteriores sin proyecto quedan reposición con ALM.
- **Inspección al recibir (5.6):** `src/dominio/cuarentena.js`. Un ítem marcado "Requiere
  inspección" se recibe en cuarentena (`recepciones_oc_cuarentena`): cuenta como recibido para la
  OC pero no está disponible. Calidad (permiso nuevo `liberar_cuarentena`, Jefe SIG), otra
  persona que quien recibió, acepta y rechaza por partes, una sola vez; rechazar pide motivo. Lo
  aceptado entra al kardex al neto sin IVA; lo rechazado vuelve a quedar pendiente en la OC y se
  lista como "por devolver al proveedor". Pestaña Almacén › Cuarentena.
- **Niveles de aprobación de OC:** `src/dominio/nivelesAprobacion.js`. Tabla de montos (total con
  IVA) y cargos (`niveles_aprobacion`), que configuran solo el admin y el Gerente General
  (`configurar_aprobaciones`). Arranca con un nivel igual a lo de antes: desde $0, Director
  Administrativo y Financiero. Aprueba el cargo del nivel, nunca quien creó la OC; admin y
  Gerente General aprueban cualquiera. El permiso `aprobar_oc` se retiró.
- **Migraciones 124 a 132:** aditivas y repetibles (3 tablas nuevas, 4 columnas y 3 de datos: los
  centros iniciales, el tipo de las requisiciones anteriores y el nivel inicial).
  `docs/prechequeo-produccion.sql`, secciones 30 a 32.
- **Escenario:** una requisición de mantenimiento (centro MTO) con un filtro que pide inspección,
  su OC aprobada por nivel, recibida en cuarentena, 3 aceptadas y 1 rechazada, y la entrega
  cargada al centro. Prevenidas nuevas: mantenimiento sin centro o con proyecto (400), entregar
  lo que está en cuarentena (409), aceptar más de lo recibido y rechazar sin motivo (400). Los
  datos ficticios traen 8 ítems que piden inspección.
- **Medición (2026-12-16, `erp_eval`):**
  - escenario: 4 provocadas, 26 prevenidas (21 en la 7b); 93 peticiones, 323 campos digitados y
    156 elegidos (85, 302 y 147 en la 7b: la requisición de mantenimiento, su OC, la recepción,
    la decisión y la entrega);
  - auditor: D21.a en 0 de 2 líneas en cuarentena, D21.b en 0 de 548 OC aprobadas;
  - revisión de sitio local: 71 de 71 pantallas (68 más Cuarentena, Centros de costo y Niveles
    de aprobación).

## Fase 7d: comercial, costos y rentabilidad (2026-12-17)

Cuarta etapa de los ajustes pedidos por Calidad (SIG-HSEQ, filas 2.5, 2.6, 3.1 y 7.2). Lo de la
fila 2.1 (prospecto, cliente y facturable) y la 2.3 (monedas e impuestos por país) queda para la
7d-2.

- **Costo y margen (2.6):** `src/dominio/margenCotizacion.js`. Cada ítem de la cotización lleva
  su costo unitario estimado sin IVA (`cotizacion_items.costo_unitario`; vacío = sin costo).
  Venta neta = Σ cantidad × valor × (1 − descuento %), antes de IVA; margen = (venta − costo) /
  venta. Pasar a aprobación exige el costo de todos los ítems (409, "N ítems sin costo" en "Falta
  por completar", también en borrador y revisión); una nueva versión de una cotización en
  aprobación no puede dejar ítems sin costo (409).
- **Aprobación por nivel (2.5):** `src/dominio/nivelesAprobacion.js`. Los niveles de la 7c sirven
  también para las cotizaciones (`documento = 'cotizacion'`), con dos límites opcionales por
  encima de $0: "descuento mayor a" y "margen menor a". Un nivel aplica si el total con IVA llega
  a su monto, si algún descuento pasa su límite o si el margen (cuando se conoce) queda por debajo
  del suyo; decide el nivel de mayor monto que aplique, y admin y Gerente General deciden
  cualquiera. Arranca uno: desde $0, Gerente Comercial (lo de antes). El permiso
  `aprobar_cotizacion` se retiró. Pestaña Comercial › Niveles de aprobación.
- **Requisitos del cliente (3.1):** `src/dominio/requisitosCotizacion.js`. La cotización registra
  requisitos técnicos, comerciales y contractuales (`cotizacion_requisitos`; se guardan con cada
  versión). La ficha del proyecto muestra los de sus cotizaciones (origen y ligadas, sin las
  rechazadas). En el expediente, "Cargar los de la cotización" pasa los técnicos de las
  cotizaciones aceptadas del proyecto a los requisitos de entrada (fuente "cliente"), sin repetir
  los que ya están; solo con el expediente pendiente (409).
- **Rentabilidad (7.2):** sin cambios en la base. La ficha del proyecto (Presupuesto) y el tablero
  gerencial muestran la venta (cotizaciones aceptadas, antes de IVA), el presupuesto de costos (su
  costo estimado), lo comprometido, el costo real y la rentabilidad real (venta − costo real) con
  su margen. El tablero lista todos los proyectos con cotizaciones aceptadas, menos los cancelados.
- **Migraciones 133 a 136:** aditivas y repetibles (1 tabla nueva, 3 columnas, el documento en
  `niveles_aprobacion` y 1 de datos: el nivel inicial de cotizaciones).
  `docs/prechequeo-produccion.sql`, secciones 33 y 34.
- **Escenario:** la cotización principal y la adicional llevan su costo; la principal, 5
  requisitos del cliente, y sus 3 técnicos pasan al expediente con "Cargar los de la cotización".
  Prevenidas nuevas: cotización sin costo a aprobación (409), nivel de $0 con límite (400) y
  cargar los requisitos en un expediente liberado (409). Los datos ficticios no crean
  cotizaciones (el equipo las crea al probar).
- **Medición (2026-12-17, `erp_eval`):**
  - escenario: 4 provocadas, 29 prevenidas (26 en la 7c); 96 peticiones, 334 campos digitados y
    159 elegidos (93, 323 y 156 en la 7c: los costos, los requisitos y la cotización sin costo);
    venta $170.000.000, presupuesto de costos $117.000.000, margen de la principal 30,86 %;
  - auditor: D22.a en 548 de 550 cotizaciones enviadas o aceptadas (las de antes de la 7d),
    D22.b en 0 de 550 decididas en aprobación;
  - revisión de sitio local: 72 de 72 pantallas (71 más Comercial › Niveles de aprobación).

## Fase 7e: auditoría íntegra y prueba de recuperación (2026-12-18)

Quinta etapa de los ajustes pedidos por Calidad (SIG-HSEQ, fila 7.6).

- **Cadena de integridad:** `src/dominio/cadenaAuditoria.js`. Cada registro de `auditoria` lleva su
  sello (`hash`) y el del anterior (`hash_anterior`). Cambiar, borrar o agregar un registro directo
  en la base rompe la cadena.
  - El registro nace con la huella de su contenido y el servidor lo encadena en el siguiente
    minuto. Sellarlo al escribir haría que dos personas trabajando a la vez se bloquearan.
  - Empieza en "Inicio de la cadena de integridad" (migración 138). Lo anterior también se sella,
    en el primer minuto: desde ahí se detecta si cambia, pero no si ya había cambiado antes.
- **Dónde se ve:** Usuarios › Auditoría dice "Íntegra" o muestra la alerta con los registros que no
  cuadran. `npm run verificar-auditoria` hace lo mismo desde el equipo y da el último sello.
- **Límite:** la cadena sola no descubre que se borren los últimos registros ni que alguien la
  rehaga completa. Por eso la prueba de recuperación anota el último sello y la siguiente comprueba
  que siga ahí (`--sello`).
- **Historial:** la pantalla ya mostraba el antes y el después campo por campo. Ahora también
  nombra y enlaza lo de almacén, recepciones, cuarentena, lista de materiales, gestión de riesgos,
  módulo lógico, centros de costo y niveles de aprobación (salía el nombre de la tabla), y muestra
  bien los datos de sí o no.
- **Prueba de recuperación trimestral:** `docs/COPIAS_DE_SEGURIDAD.md`.
- **Error corregido:** la copia de seguridad reescribía los datos JSON (cambiaban sus espacios) y no
  los copiaba tal cual. No se perdían datos, pero al restaurar, el sello no habría cuadrado.
- **Migraciones 137 y 138:** aditivas (2 columnas y su índice único; 1 registro, el de inicio). No
  cambian los datos de los registros anteriores. `docs/prechequeo-produccion.sql`, sección 35.
- **Medición (2026-12-18, `erp_eval`):**
  - primer sellado: 66.264 registros en 61 s, en segundo plano; comprobar la cadena, 0,5 s;
  - escenario: 29 prevenidas, como en la 7d; sus 139 registros se sellaron solos;
  - después de recargar los datos ficticios: 67.472 sellados, íntegra; un registro con la fecha
    cambiada a mano se detectó y, al devolverla, volvió a quedar íntegra;
  - auditor: D22 sin cambios; revisión de sitio local: 72 de 72 pantallas.

## Fase 8a: tareas de producción de los operarios (2026-12-28)

Primera etapa del proceso de fabricación pedido por Calidad (SIG-HSEQ, sección 4: asignación de
personal y tiempos, registro de tiempos de mano de obra).

- **Operarios:** "Operario de Planta" y "Técnico Mantenimiento y Ensamble". Los crean el Director
  de Operaciones y el Jefe SIG (Producción › Operarios), sin contraseña: les llega el enlace para
  crearla. Entran con el correo o el documento y solo ven su página `/operario`; el servidor les
  niega lo demás (403). Un usuario desactivado queda fuera en un minuto (antes, hasta 8 horas).
- **Asignación:** el Director de Operaciones en cualquier etapa y el responsable de cada etapa en
  la suya (403 para los demás). La actividad suma instrucciones, tiempo estimado, equipo (serial) y
  archivos de referencia. Al asignar o cambiar fechas, aviso en el ERP y por correo.
- **Operario:** Iniciar y Pausar (periodos de trabajo), fotos desde la cámara o la galería,
  novedades (si detiene la tarea, cierra el periodo) y Finalizar (pide una evidencia; vencida pide
  la causa; crítica queda por aprobar).
- **Sin señal:** lo hecho queda en el celular y sube en orden al volver la señal. Cada registro
  lleva su identificador: si llega dos veces cuenta una. La hora del celular se acota (no futura, no
  de hace más de 7 días ni anterior al periodo previo).
- **Producción:** Tablero (por operario y "Por asignar"), Novedades (responder) y, en la ventana de
  la actividad, "Para el operario" con el tiempo trabajado frente al estimado.
- **Migraciones 139 a 142:** aditivas y repetibles (3 columnas en `proyecto_actividades`, 2 tablas
  nuevas y `id_cliente` en `archivos_adjuntos`). `docs/prechequeo-produccion.sql`, secciones 36 a 38.
- **Escenario:** Producción crea 2 operarios y les asigna una tarea de la etapa a cada uno (con
  instrucciones, tiempo estimado y el equipo); el primero inicia (el mismo inicio enviado dos veces
  cuenta uno), sube una foto, pausa, reporta una novedad y finaliza, y Producción la responde.
  Prevenidas nuevas: un operario consulta los clientes (403) y finalizar sin evidencia (409).
- **Medición (2026-12-28, `erp_eval`):**
  - migraciones 139 a 142 ejecutadas otra vez a mano, sin error;
  - escenario: 31 prevenidas (29 en la 7e); 106 peticiones, 354 campos digitados y 163 elegidos
    (96, 334 y 159 en la 7d); ninguna desconexión nueva del proyecto;
  - revisión de sitio local: 75 de 75 pantallas (72 más Producción › Tablero, Novedades y
    Operarios).

## Fase 8a-2: panel de cumplimiento técnico (2026-12-29)

Segunda etapa de producción (SIG-HSEQ, sección 4). Sin cambios en la base. Los atrasos, la no
disponibilidad y la corrección de tiempos van en la 8a-3 (migraciones 143 a 146).

- **Jornada:** igual para todos, lunes a viernes de 7:30 a 12:00 y de 14:00 a 17:30 (8 h al día,
  40 h a la semana), sin los festivos de Colombia. `src/dominio/jornadaLaboral.js`.
- **Supervisores:** el Director de Operaciones y Producción, el Jefe Produccion de Equipos, el Jefe
  de Produccion e Instalaciones y el Jefe de Soporte Tecnico y mantenimiento asignan, reasignan,
  aplazan y responden novedades, y reciben sus avisos. Ninguna tarea se asigna con fecha de fin
  anterior a hoy (409).
- **Quién ve el panel:** los 4 supervisores, Calidad (Jefe SIG) y Gerencia lo ven completo, con los
  indicadores por persona; el responsable de una etapa ve solo los operarios y tareas de sus
  etapas, sin indicadores; los demás reciben 403 y no ven el menú Producción.
- **Panel (Producción › Tablero):** alertas (periodo abierto fuera de la jornada, vencidas y en
  riesgo, con «Ver operario»); por operario, disponibilidad, tarea y proyecto actuales, «Ocupado
  hasta», carga de 7 días, horas de hoy y de la semana, último registro desde el celular e
  indicadores de la semana o el mes (plazo, plan, eficiencia, utilización, fuera de jornada, tiempo
  detenido y devoluciones); cada tarea con avance, miniaturas de las fotos, Reasignar y Aplazar.
  Filtros de proyecto, etapa, operario y periodo. `src/dominio/cumplimientoOperarios.js`.
- **Operario (celular):** barra de abajo «Hoy», «Todas» y «Mi semana»; «Hoy llevas X de 8 h»; «Mi
  semana» (horas por día, total y finalizadas a tiempo, también sin señal); en la tarea, la barra
  de acciones fija abajo con botones de 48 px o más.
- **Avisos:** periodo abierto fuera de la jornada, al operario y a los 4 supervisores, sin cerrarlo
  (`src/servicios/avisosProduccion.js`, cada 10 minutos).
- **Conexiones:** Resumen por etapa (horas reales frente a estimadas y «Trabajando ahora»), ficha
  del equipo («Fabricación»: tareas, operario y horas) y Tiempos y KPI (mano de obra por etapa y
  tiempo detenido por novedades).
- **Prechequeo:** `docs/prechequeo-produccion.sql`, sección 39 (usuarios con los cargos de los
  supervisores y del Coordinador de Talento Humano).
- **Medición (2026-12-29, `erp_eval`):**
  - escenario sin cambios: 31 prevenidas, 106 peticiones, 354 campos digitados y 163 elegidos;
    ninguna desconexión nueva; el operario finaliza su tarea;
  - revisión de sitio local: 75 de 75 pantallas.

## Fase 8a-3: atrasos, ausencias y corrección de tiempos (2026-12-30)

Tercera etapa de producción (SIG-HSEQ, sección 4). Migraciones 143 a 146, confirmadas por el
usuario el 2026-12-30: aditivas y repetibles.

- **Base:**
  - 143: `proyecto_actividades` suma `suspendida_hasta`, `suspension_motivo`, `suspendida_por` y
    `suspendida_en`.
  - 144: `actividad_atrasos` (causa, justificación, fecha propuesta, estado y decisión).
  - 145: `ausencias` (tipo, desde y hasta, origen, estado, decisión; con soft-delete).
  - 146: `periodo_correcciones` (inicio y fin propuestos, justificación y decisión). Suma
    `recibido_en`, que el plan no tenía, para saber cuándo llegó una solicitud hecha sin señal.
- **Operario (celular, también sin señal):**
  - «⏰ Reportar atraso» (en «Más»): causa con botones, fecha de fin propuesta (desde hoy y
    posterior a la actual) y justificación de al menos 20 caracteres. Uno pendiente por tarea.
  - «🚫 No disponible» (en la lista): Hoy, Mañana u Otro rango, tipo, justificación y soporte
    opcional (foto o archivo), con el aviso de no escribir diagnósticos.
  - «Mi tiempo» en la tarea: cada periodo con «Corregir» (nuevo inicio y fin, con justificación).
  - Tarea suspendida: aviso «Suspendida hasta…» con el motivo, sin botones de trabajo; iniciar o
    finalizar da 409.
  - «Mis solicitudes» en Mi semana: atrasos, ausencias y correcciones con su estado y respuesta;
    las ausencias por decidir se pueden anular.
- **Supervisores (los 4) y responsables de etapa:**
  - Alertas por decidir (atrasos y correcciones; ausencias solo con `gestionar_ausencias`) y
    «Afectada por una ausencia», con «Decidir».
  - Decidir un atraso: aplazar (la fecha propuesta por defecto), reasignar, suspender hasta una
    fecha o rechazar. Nunca una fecha anterior a hoy. Decidir dos veces da 409.
  - Suspender, Aplazar, Reasignar y Reanudar en cualquier tarea del panel. La tarea suspendida
    vuelve sola su día, con aviso al responsable y a quien la suspendió.
  - Las ausencias aprobadas descuentan la capacidad: «Ausente», ocupado hasta, carga, en riesgo y
    utilización. Las suspendidas no cuentan como vencidas ni en riesgo.
- **Producción › Ausencias** (`gestionar_ausencias`: los 4 supervisores, Jefe SIG y Coordinador de
  Talento Humano): lista con filtros, Registrar (queda aprobada), Decidir, Anular, soporte y horas
  fuera de la jornada por operario y mes (para la nómina). Talento Humano y SST entran por el menú
  directo a esta pestaña; no ven el Tablero ni las Novedades.
- **Soporte de la ausencia:** lo ven solo el operario, Talento Humano y SST; a los demás, 403. Va a
  la raíz de la carpeta de evidencias de Drive y solo por las rutas de Producción.
- **Auditoría:** las tres tablas nuevas tienen nombre en la pantalla de auditoría; cada decisión
  queda con quién y cuándo.
- **Prechequeo:** `docs/prechequeo-produccion.sql`, sección 40 (columnas y tablas de las
  migraciones 143 a 146, usuarios con los cargos de Talento Humano y del Jefe SIG).
- **Medición (2026-12-30, `erp_eval`):**
  - escenario: un atraso aplazado a la fecha propuesta, una ausencia aprobada y una corrección de
    tiempo aprobada; 33 prevenidas (suma «Reportar un atraso sin justificarlo» 400 y «Decidir dos
    veces el mismo atraso» 409), 112 peticiones, 371 campos digitados y 163 elegidos; ninguna
    desconexión nueva;
  - revisión de sitio local: 76 de 76 pantallas, con la pestaña Ausencias (se suma a
    `scripts/revisar-sitio.js`).

## Mensajes de difusión (2026-12-30)

Pedido del usuario: un mensaje de Calidad o de Gerencia sale en la pantalla de cada persona y no
se quita hasta que da «Entendido»; quien no tenía la sesión abierta lo ve al entrar. No es un chat.
Migraciones 147 y 148, confirmadas por el usuario el 2026-12-30: aditivas y repetibles.

- **Base:**
  - 147: `difusiones` (título, mensaje, a todos o a cargos, correo, estado y retiro).
  - 148: `difusion_destinatarios` (a quién le llegó y cuándo dio «Entendido»; una fila por
    persona).
- **Quién envía:** Calidad (Jefe SIG), Gerencia (admin y Gerente General) y los Directores
  (Administrativo y Financiero; de Operaciones y Producción), en Control › Difusiones. A todos o a
  uno o varios cargos, con «Enviar también por correo» opcional. Antes de enviar dice «Le llegará a
  N personas» y pide confirmarlo; «Vista previa» muestra la ventana tal como la verán.
- **Quién lo recibe:** los usuarios activos de esos cargos al momento de enviar (sin quien envía),
  también los operarios en su página del celular. Los que se crean después no lo reciben.
- **La ventana:** encima de todo, con el fondo oscuro; no se cierra con Esc ni con un clic afuera,
  solo con «Entendido» (se activa al segundo de aparecer). Varios mensajes, uno a la vez y del más
  antiguo («1 de 3»). Con la sesión abierta sale en menos de un minuto; sin sesión, al entrar. En
  el celular del operario, «Entendido» sin señal queda en la cola y sube al volver la señal.
- **Constancia:** cuántos dieron «Entendido» («12 de 15») y quién y cuándo; el Jefe SIG y Gerencia
  ven todos los mensajes, cada Director los suyos. Los mismos pueden retirar un mensaje vigente
  con un motivo: deja de salirle a quien no lo había visto y la constancia queda.
- **Auditoría:** enviar, retirar y cada «Entendido» (una sola vez) quedan con quién y cuándo.
- **Prechequeo:** `docs/prechequeo-produccion.sql`, sección 41 (las tablas de las migraciones 147
  y 148 aún no existen; usuarios activos con los cargos que envían).
- **Medición (2026-12-30, `erp_eval`):**
  - escenario: Gerencia envía a los técnicos de mantenimiento, el segundo operario lo ve y da
    «Entendido» (repetido: 200, cuenta una vez) y se retira con su motivo; 35 prevenidas (suma
    «Un operario abre la constancia» 403 y «Retirar sin motivo» 400), 115 peticiones, 376 campos
    digitados y 163 elegidos; ninguna desconexión nueva;
  - revisión de sitio local: 79 de 79 pantallas, con la lista, el formulario y la constancia de
    Difusiones. La revisión responde `GET /difusiones/pendientes` con una lista vacía, para que la
    ventana no tape las pantallas ni se marque nada como visto.

## Pruebas

- `tests/unit/difusiones.test.js`, `tests/integration/difusiones.test.js` y
  `tests/e2e/difusiones.spec.js`: los mensajes de difusión (quién envía y quién ve la constancia;
  título, mensaje y cargos del catálogo; cargos sin personas activas 400; a todos y por cargos sin
  quien envía ni los inactivos; correo a cada uno; «Entendido» una sola vez con una fila de
  auditoría; quien no lo recibió 404; hora del celular acotada; rutas del operario; lista y
  constancia según quién; retirar sin motivo 400 y dos veces 409; en el navegador, Esc no cierra
  la ventana y no vuelve a salir; en el celular, «Entendido» sin señal sube al volver la señal).

- `tests/unit/solicitudesProduccion.test.js`, `tests/integration/produccionSolicitudes.test.js` y
  `tests/e2e/produccionSolicitudes.spec.js`: la Fase 8a-3 (reglas de fechas de cada decisión;
  justificación corta 400; el mismo atraso dos veces queda uno; decidir dos veces 409; suspendida:
  iniciar 409, no vencida ni en riesgo y aviso el día que vuelve; ausencia: el soporte solo lo ven
  el operario, Talento Humano y SST, y descuenta la capacidad; anular la propia; horas fuera de la
  jornada; corrección aprobada y cruzada 400; Mis solicitudes; en el celular, sin señal, «No
  disponible» y el atraso suben una vez; en el panel, Decidir suspende, se aprueba la ausencia y se
  reanuda).

- `tests/unit/cumplimientoOperarios.test.js`, `tests/integration/produccionOperario.test.js`
  (describe «panel de cumplimiento (8a-2)») y `tests/e2e/produccionOperario.spec.js`: la Fase 8a-2
  (festivos 2026 y 2027 contra la lista oficial; minutos laborables y ocupado hasta cruzando el
  almuerzo, el fin de semana y un festivo, también con TZ de Bogotá y Tokio; disponibilidad, en
  riesgo, carga e indicadores; los 3 jefes asignan y Comercial recibe 403; alcance por etapas;
  fecha pasada 409; periodo `anio` 400; fotos de otra tarea 404; avisos de periodo abierto una
  vez y sin cerrarlo; conexiones con etapas, equipo y Tiempos; en el celular, barra de acciones
  y de secciones, Mi semana sin señal; en el panel, la alerta, «Ver operario» y Aplazar).

- `tests/unit/operarios.test.js`, `tests/unit/produccionOperarios.test.js`,
  `tests/integration/operarios.test.js`, `tests/integration/produccionOperario.test.js`,
  `tests/e2e/operarios.spec.js` y `tests/e2e/produccionOperario.spec.js`: la Fase 8a (login con
  documento con y sin puntos; operario con 403 fuera de su módulo; usuario desactivado fuera;
  Calidad no crea otros cargos; quién asigna; equipo de otro proyecto 400; aviso por asignación y
  por cambio de fechas; el operario solo ve lo suyo; el mismo registro dos veces cuenta uno; hora
  futura acotada; finalizar sin evidencia 409; novedad que detiene; responder una vez; en el
  celular, con y sin señal, con la respuesta del servidor perdida y reenviada).

- `tests/unit/cadenaAuditoria.test.js`, `tests/integration/integridadAuditoria.test.js` y
  `tests/e2e/auditoria.spec.js`: la Fase 7e (sello que depende del anterior, del id, la fecha y el
  contenido; registro cambiado, borrado, agregado a mano y tabla vaciada; registros de antes de la
  migración; transacción que se confirma tarde o se deshace; sellados a la vez; copia restaurada en
  otra zona horaria; permiso 403; toda tabla auditada con su nombre; el aviso en la pantalla).
- `tests/unit/personasProyecto.test.js`, `tests/integration/personasProyecto.test.js`,
  `tests/integration/migracionResponsablesEtapa.test.js`, `tests/unit/inventarioDatos.test.js`,
  `tests/integration/inventarioDatos.test.js` y `tests/e2e/fase-responsables.spec.js`: la Fase 5
  (responsable de etapa al crear, pasar y devolver, sin duplicar y sin bloquear con un responsable
  inactivo; el último de la etapa actual no se quita; rutas del equipo retiradas y Inicio sin el
  equipo; cliente con proyectos, cotizaciones o equipos 409; proyecto eliminado que libera sus
  cotizaciones con auditoría; 103 acotada y repetible; inventario de solo lectura que clasifica y
  no saca correos ni identificaciones).
- `tests/unit/comercialEntrega.test.js`, `tests/integration/comercialEntrega.test.js`,
  `tests/integration/migracionComercialEntrega.test.js` y `tests/e2e/comercial-entrega.spec.js`: la
  Fase 4 (presupuesto antes de IVA que se recalcula al ligar, aceptar, versionar y quitar, y 400 al
  editarlo a mano; cotización de otro proyecto o cliente 409 y origen protegido; ítems del acta con
  equipo o no serializados, serial desconocido y equipo de otro proyecto 409; cierre sin acta de
  entrega 400; falla en campo que crea un solo cambio y no se desmarca; migraciones acotadas y
  repetibles; y en la pantalla "Crear proyecto", la cotización adicional, el acta y el cambio en el
  expediente).
- `tests/unit/trazabilidadDiseno.test.js`, `tests/integration/cambiosDiseno.test.js`,
  `tests/integration/migracionTrazabilidad.test.js` y `tests/e2e/trazabilidad-diseno.spec.js`: la
  Fase 3b (versión que sube una vez y dos aprobaciones a la vez, lo que quedó con la versión
  anterior, verificación ligada al requisito y "por revisar", recibido una vez y dos a la vez,
  restricciones obligatorias, migraciones acotadas y repetibles).
- `tests/integration/auditoriaDesconexiones.test.js`:
  - arma en `erp_test` un caso de cada indicador y verifica que el auditor lo encuentre;
  - comprueba que un proyecto en regla no aparezca en ninguno;
  - comprueba que la sesión sea de solo lectura.
- `tests/unit/requisitosDeFase.test.js` y `tests/integration/faseProyecto.test.js`: la regla de
  la Fase 1 (bloqueo con 409, actividades que se marcan solas, devolución con motivo y permiso).
  Las demás pruebas que avanzan fases crean los documentos mínimos con `tests/helpers/fase.js`.
- `tests/unit/inventario.test.js`, `tests/integration/inventario.test.js` y
  `tests/e2e/almacen.spec.js`: la Fase 2a (promedio ponderado, stock que no baja de cero, dos
  salidas a la vez, permisos por cargo, aviso de stock mínimo una sola vez, préstamos y
  reposición sin proyecto).
- `tests/unit/comprasConectadas.test.js`, `tests/integration/comprasConectadas.test.js` y
  `tests/e2e/compras-conectadas.spec.js`: la Fase 2b (valor de la OC con descuento e IVA, OC que
  pasa lo pedido y dos OC a la vez, código distinto al de la línea, recepción parcial y de más,
  permisos de Compras y de gases, versiones que conservan enlaces, entrega y cierre automático,
  costo real del proyecto).
- `tests/unit/bom.test.js`, `tests/integration/bom.test.js` y `tests/e2e/bom.spec.js`: la Fase 2c
  (saldos y tipo de línea, BOM liberada que solo cambia con un cambio aprobado, no bajar de lo
  pedido, requisición que pasa la BOM y dos a la vez, línea de otro proyecto o de un expediente sin
  liberar, extra sin motivo, proyecto sin BOM igual que antes, el código de la OC que llega a la
  BOM y la auditoría escrita).
- `tests/unit/destinosActividades.test.js`, `tests/integration/faseProyecto.test.js`,
  `tests/integration/migracionActividadesCreacion.test.js` y `tests/e2e/destinos-actividades.spec.js`:
  "Ir a…" (las 177 actividades con un destino válido, enlaces con y sin documento, las 3 de
  creación marcadas solas y sin reabrir, 074 y 075 solo en proyectos activos y repetibles, y en la
  pantalla el campo resaltado, el aviso con "Marcar como finalizada" y Evidencias en el Gantt).
- `tests/unit/modelosProyecto.test.js`, `tests/integration/proyectoModelos.test.js`,
  `tests/integration/migracionModelos.test.js` y `tests/e2e/equipos-a-fabricar.spec.js`: la Fase
  3a (un expediente por modelo y 409 al repetirlo, el modelo reutilizado en otro proyecto, la
  cantidad que no baja de los equipos, equipos hasta la cantidad y dos a la vez, FAT por equipo y
  la última que cuenta, el paso a Calidad/FAT y a Logística, la BOM por proyecto con 2 equipos y
  dos proyectos del mismo modelo, la auditoría escrita, y 077, 081 y 083 acotadas y repetibles).
- `tests/unit/gestionRiesgos.test.js`, `tests/integration/gestionRiesgos.test.js` y
  `tests/e2e/gestion-riesgos.spec.js`: la Fase 6a (los 8 criterios calculados y los 5 manuales,
  "no aplica" solo en beneficio-riesgo, plan incompleto que no se aprueba, permiso y otra persona
  para aprobar y fijar el resultado, "aprobada" con faltantes da 409, cambiar el plan, un criterio
  o un riesgo borra el resultado con auditoría, y liberar como Aprobado después de completarla).
- `tests/unit/archivosExpediente.test.js`, `tests/integration/archivosExpediente.test.js` y
  `tests/e2e/archivos-expediente.spec.js`: la Fase 6b (tipos por extensión y tipo, 25 y 10 MB, una
  sola carpeta aunque lleguen dos archivos a la vez, 409 con el expediente liberado o rechazado y
  con el cambio decidido, cambio pendiente de un expediente liberado que sí acepta, conteo en las
  listas, auditoría al subir y quitar, y en la pantalla el diálogo de la fila y el bloque de
  Liberación de solo lectura después de liberar).
- `tests/unit/impactoCambio.test.js`, `tests/integration/impactoCambio.test.js` y
  `tests/e2e/impacto-cambio.spec.js`: la Fase 6c (las 11 preguntas, aprobar sin la evaluación da
  409 con lo que falta, se guarda por partes con auditoría, riesgo afectado de otro expediente da
  400, cambio de otro expediente da 404, decidido o con el expediente rechazado da 409, rechazar
  no la pide, aprobar y editar a la vez no dejan un aprobado incompleto, y en la pantalla la
  columna Impacto, el diálogo por partes y de solo lectura después de aprobar).
- `tests/unit/moduloLogico.test.js`, `tests/unit/plantillaFoId001.test.js`,
  `tests/integration/controlDiseno.test.js` y `tests/e2e/expediente-guiado.spec.js`: la Fase 6d
  (módulo lógico que no aplica o completo, respaldo y prueba de secuencia en "Sí", resultado no
  conforme que no libera, planificación con responsable inexistente 400, precarga todo o nada,
  solo en una sección vacía y con el expediente pendiente, riesgos precargados que borran el
  resultado FO-ID-010, salida de otro expediente 400, auditoría escrita, y sin decir si lleva
  módulo lógico o con una verificación sin responsable no se aprueba; en la pantalla, la planificación, la precarga de Salidas, el módulo
  lógico y los 12 pasos).
- `tests/unit/moduloLogico.test.js`, `tests/unit/impactoCambio.test.js`,
  `tests/integration/controlDiseno.test.js`, `tests/integration/impactoCambio.test.js`,
  `tests/e2e/expediente-guiado.spec.js` y `tests/e2e/impacto-cambio.spec.js`: la Fase 6e (las 6
  pruebas con resultado y "Cumple: Sí", sin módulo no se aprueba, aprobar sin todo lo demás da
  409, el Jefe de I+D+i no aprueba (403) ni quien registró la configuración, cambiar algo borra
  la aprobación y guardar lo mismo no, auditoría con las pruebas, justificación obligatoria para
  aprobar un cambio y observaciones opcionales; en la pantalla, la tabla de pruebas, "Aprobar
  módulo lógico" y la justificación en el diálogo de impacto).
- `tests/unit/actividadesCriticas.test.js`, `tests/unit/cierreProyecto.test.js`,
  `tests/integration/actividadesCriticas.test.js` y `tests/e2e/actividades-criticas.spec.js`: la
  Fase 7a (las críticas existen en la plantilla, ninguna se marca sola y la migración 120 tiene
  la misma lista; nacen críticas al sembrar la fase; sin evidencia 409; por aprobar con aviso al
  responsable; sin el permiso 403; quien la finalizó no la aprueba; devolver sin motivo 400;
  transición y auditoría; marcar, desmarcar y quitar con permiso; causa de retraso con 409 y
  `requiere`, "otra" con detalle; cierre verificado con lo técnico, documental, administrativo y
  contractual; en la pantalla, el diálogo de la causa, "Por aprobar" y "✓ Aprobar"). D18 en
  `tests/integration/auditoriaDesconexiones.test.js` y "Retrasos por causa" en
  `tests/unit/tiemposProcesos.test.js`.
- `tests/unit/fatCriterios.test.js`, `tests/unit/evaluacionFalla.test.js`,
  `tests/unit/liberacionExpediente.test.js`, `tests/unit/trazabilidadDiseno.test.js`,
  `tests/unit/codigoUnico.test.js`, `tests/integration/calidadDiseno.test.js`,
  `tests/integration/comercialEntrega.test.js`, `tests/e2e/equipos-a-fabricar.spec.js` y
  `tests/e2e/comercial-entrega.spec.js`: la Fase 7b (código único sin mayúsculas ni espacios,
  caracteres no válidos 400, repetido 409, una vez en un expediente liberado y libre al eliminar;
  los 4 incumplimientos críticos bloquean también con restricciones y rechazar sí se puede;
  protocolo con la identificación, resultado calculado, 400 por cada problema, "no aplica"
  justificado y sin criterios 409; evaluación con permiso, hallazgos y análisis, el cambio una
  sola vez con el análisis en el motivo, 409 después del cambio; en la pantalla, el diálogo de la
  FAT por criterios y el bloque "Evaluación de la falla"). D19 y D20 en
  `tests/integration/auditoriaDesconexiones.test.js`.
- `tests/unit/comprasCalidad.test.js`, `tests/integration/comprasCalidad.test.js` y
  `tests/e2e/compras-calidad.spec.js`: la Fase 7c (centros de costo con permiso, código repetido
  409, inactivo 400 y auditoría; requisición de mantenimiento con centro y entrega cargada al
  centro, de proyecto con centro 400; niveles con permiso, monto repetido 409 y el de $0 que no
  se quita; OC por nivel, cargo distinto 403 con el cargo en el mensaje, la propia 403 y el
  Gerente General sí; marcar la inspección con permiso; cuarentena con permiso, otra persona,
  cantidades 400, una sola vez 409, costo neto, pendiente en la OC, "por devolver", auditoría y
  avisos; en la pantalla, la casilla del ítem, el tipo y el centro de la requisición, quién
  aprueba la OC y el diálogo "Decidir"). D21 en `tests/integration/auditoriaDesconexiones.test.js`.
- `tests/unit/comercialCostos.test.js`, `tests/integration/comercialCostos.test.js` y
  `tests/e2e/comercial-costos.spec.js`: la Fase 7d (venta, costo, margen y descuento; el margen
  cuenta solo si se conoce; nivel por monto, descuento o margen, con sus motivos; límites solo en
  cotizaciones y por encima de $0, 400; sin costo no pasa a aprobación 409 ni una versión lo
  quita; el cargo del nivel decide y otro 403; requisitos que se reemplazan al editar, tipo
  inválido 400; rentabilidad en la ficha y el tablero; "Cargar los de la cotización" sin repetir,
  una vez y solo pendiente, con auditoría; en la pantalla, la columna de costo, el margen, los
  requisitos, quién la decide, la ficha del proyecto, el expediente, el tablero y los niveles de
  Comercial). D22 en `tests/integration/auditoriaDesconexiones.test.js`.
- `tests/unit/archivosDriveLocal.test.js`: el Drive local solo se activa con una base local y no
  escribe fuera de su carpeta.
