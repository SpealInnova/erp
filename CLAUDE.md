# CLAUDE.md — SPEAL Project Control (ERP)

Contexto obligatorio para cualquier agente (Claude Code u otro) que trabaje en este repositorio.

## Qué es esto

ERP interno para SPEAL S.A.S. Monolito modular: Node.js + Express + MySQL. Reemplaza formatos
Excel/Word dispersos (ver diccionario de datos en el repo de documentación, fuera de este repo).

## Arquitectura (no negociable)

- Capas: rutas → controlador → servicio → repositorio. Solo la capa de servicio escribe en BD.
- Wrapper de auditoría genérico en cada escritura (quién, cuándo, qué cambió).
- Soft-delete + `created_by`/`updated_by` en toda tabla de negocio.
- Flujos de aprobación como máquina de estados explícita.
  Ejemplo de referencia: `src/dominio/estadoProyecto.js`.
- Validación de entrada con Zod en cada endpoint. Nunca confiar en el frontend.
- "Hoy" es el día de Colombia, no el del servidor (staging y producción corren en UTC). En SQL se
  usa `HOY_COLOMBIA_SQL` y en JavaScript `hoyEnColombia()`, los dos de
  `src/dominio/fechaColombia.js`. Nunca `CURDATE()` ni `new Date()` para saber qué día es.
- Proyecto activo = ni `cerrado` ni `cancelado` (`esActivo` en `src/dominio/estadoProyecto.js`).
  Los documentos nuevos, o los que cambian de proyecto, solo se ligan a un proyecto activo
  (`exigirProyectoActivo` en `src/servicios/coherenciaProyecto.js`); editar los demás datos de uno
  ya cerrado sí se puede. Los selectores de los formularios piden `GET /proyectos?activos=1` (más
  `incluir=<id>` con el proyecto actual del documento). Un proyecto pasa a `cerrado` solo con todas
  sus actividades completadas y el cierre verificado (Fase 7a); cancelar se puede con pendientes.
- Datos obligatorios de cliente y cotización: `src/dominio/datosObligatorios.js` es la única fuente
  (dato, cómo afecta que falte y a quién). La API los devuelve en `faltantes` (listas y detalle) y
  el front solo los pinta. Crear un cliente exige los 6 datos (Zod); editar se puede por partes, sin
  vaciar ninguno. Pasar una cotización a `enviada` con faltantes da 409 (`ErrorDatosIncompletos`);
  desde la 7d, también pasarla a `aprobacion` sin el costo de todos sus ítems.
- Liberación del expediente de diseño: `src/dominio/liberacionExpediente.js` es la única fuente (los
  9 puntos más, desde la 6a, la gestión de riesgos y, desde la 6d, la planificación y el módulo
  lógico; los datos de cada registro, cómo afecta que
  falten, qué hace el ERP al completarlos y a quién afecta). La usan el bloqueo, la lista, la ficha
  y el Resumen de Diseño; la API la devuelve en `pasos` y `faltantes`. Con faltantes solo se
  bloquea `aprobado` (409, `ErrorExpedienteIncompleto`); `aprobado_con_restricciones` y `rechazado`
  siguen permitidos. Con un incumplimiento crítico (Fase 7b) tampoco se aprueba con restricciones. Un
  expediente liberado acepta cambios de diseño (crear, editar y decidir, no eliminar); lo demás es de
  solo lectura. El modelo ya guardado no se vacía; el serial ya no vive en el expediente (Fase 3a).
- Expediente por modelo (Fase 3a, decisiones del 2026-12-09): `src/dominio/modelosProyecto.js` es
  la única fuente de las reglas.
  - El expediente es de un modelo y se reutiliza: el modelo es obligatorio al crear y no se repite
    (409 con el expediente existente; se compara con `claveModelo`, sin mayúsculas, tildes ni
    espacios de más; un expediente rechazado no cuenta). Crear un expediente desde un proyecto lo agrega a
    ese proyecto con 1 equipo.
  - "Equipos a fabricar" del proyecto (`proyecto_modelos`, `src/servicios/proyectoModelos.js`,
    `/proyectos/:id/modelos`): qué modelos lleva y cuántos equipos de cada uno. La cantidad no baja
    de los equipos registrados; una línea con equipos o con requisiciones de su BOM no se quita
    (409). Lo hace cualquiera con sesión, igual que editar el proyecto.
  - Cada equipo se registra con su serial en el registro de equipos (`POST
    /proyectos/:id/modelos/:lineaId/equipos`), solo con el expediente liberado y hasta la cantidad,
    con la línea bloqueada (`FOR UPDATE`). Un modelo con equipos fabricados no se elimina.
  - FAT por equipo (`pruebas_fat`, `POST /equipos/:id/fat`, evidencias con la tabla
    `pruebas_fat`): repetir la prueba es otra FAT y cuenta la última. Desde la 7b se registra por
    criterios y el resultado lo calcula el ERP (ver "Diseño, FAT y fallas en campo").
  - Fases: Diseño → Compras exige al menos un modelo y todos sus expedientes liberados
    (`expediente_liberado`); Producción → Calidad/FAT, todos los equipos registrados (`equipo`);
    Calidad/FAT → Logística, la última FAT de cada equipo conforme (`fat_conforme`). Cambiar
    modelos, equipos o FAT, o el estado de un expediente, vuelve a sincronizar las actividades que
    se marcan solas de los proyectos afectados.
- Trazabilidad del diseño (Fase 3b, decisiones del 2026-12-09): `src/dominio/trazabilidadDiseno.js`
  es la única fuente (versión, listas del FO-ID-001, restricciones y recibido).
  - Versión numerada (`expedientes_diseno.version_diseno`, empieza en 1): sube al pasar un cambio a
    `aprobado`, una sola vez (`cambios_diseno.version_nueva`), en una transacción con el expediente
    bloqueado. Las líneas de requisición de la BOM y los equipos guardan su `version_diseno`; la
    lista de cambios devuelve `con_version_anterior` (requisiciones y equipos de una versión menor).
  - Verificaciones: `requisito_id` obligatorio al crear (400 si es de otro expediente). Sin él
    quedan "por revisar"; en un expediente liberado solo se puede ligar (PUT con solo ese dato).
  - Transferencias: `area` y `metodo` de listas cerradas; sin `area` y con `area_receptora` (texto
    anterior) quedan "por revisar" y se ligan igual. `POST .../transferencias/:id/recibido` lo hace
    cualquiera con sesión, una vez (409); quedan `recibido_por` y `recibido_en`.
  - Aprobar con restricciones exige `restricciones_liberacion` (400). Las listas llegan en
    `catalogos` del expediente y en `GET /expedientes-diseno/catalogos`.
- Comercial, entrega y servicio (Fase 4, decisiones del 2026-12-10): `src/dominio/comercialEntrega.js`
  es la única fuente de las reglas.
  - Cotizaciones del proyecto (`cotizaciones.proyecto_id`): cada cotización es de un solo proyecto y
    un proyecto puede tener varias; `proyectos.cotizacion_id` sigue marcando la de origen. Solo se
    liga una aceptada del mismo cliente a un proyecto activo (409 si es de otro proyecto o de otro
    cliente); la de origen no se quita. Rutas `/proyectos/:id/cotizaciones` (`src/servicios/
    proyectoCotizaciones.js`): GET, POST (ligar), DELETE `/:cotizacionId` (quitar) y POST
    `/presupuesto` ("Usar el valor de las cotizaciones"); las usa cualquiera con sesión, igual que
    editar el proyecto. Crear una cotización con `proyecto_id` es la cotización adicional.
  - Presupuesto automático: la suma, antes de IVA, de las cotizaciones aceptadas ligadas. Se
    recalcula al ligar, aceptar, versionar o quitar una cotización (`recalcularPresupuesto`). Con
    cotizaciones aceptadas, enviar otro `presupuesto_estimado` da 400; sin ellas sigue siendo
    manual. `GET /proyectos/:id` devuelve `presupuesto_automatico`. Un presupuesto anterior que no
    cuadra no se toca: queda por revisar.
  - Acta de entrega: cada ítem es un equipo del registro del proyecto (`equipo_id`, o su serial; la
    descripción, la marca, el modelo, el serial y el expediente salen del equipo) o un ítem
    `no_serializado` con su descripción. Serial desconocido, equipo de otro proyecto o equipo
    repetido: 409. Un ítem sin equipo y con `no_serializado` NULL es anterior y queda por revisar.
  - Acta de cierre: `acta_entrega_id` obligatorio al crear (400).
  - Falla en campo: `reportes_servicio_tecnico.afecta_diseno` (NULL = sin decidir). Desde la 7b
    no se envía: lo calcula la evaluación técnica (causa "diseño"). Con `true` se valida (equipo
    con expediente y hallazgos: 400; expediente rechazado: 409) y se crea un cambio de diseño
    pendiente en el expediente (`cambios_diseno.reporte_servicio_id`), uno por reporte; después
    se decide en el expediente.
- Personas y datos (Fase 5, decisiones del 2026-12-10): `src/dominio/personasProyecto.js` es la
  única fuente de las reglas.
  - La etapa a la que entra un proyecto (al crearlo, al pasarlo de fase o al devolverlo) tiene quién
    responda: si no tiene responsables de etapa, queda el responsable del proyecto, si está activo
    (`asegurarResponsableDeEtapa`, con auditoría; no bloquea). El último responsable de la etapa
    actual de un proyecto activo no se quita (409, `ErrorUltimoResponsableEtapa`).
  - El "equipo del proyecto" (`proyecto_equipo`) se retiró: no hay rutas ni muestra proyectos en
    Inicio. La tabla queda como historial (línea de tiempo y auditoría la siguen leyendo).
  - Un cliente con proyectos, cotizaciones o equipos vivos no se elimina (409 con
    `detalle.documentos`). Eliminar un proyecto (sin documentos) deja sin proyecto sus
    cotizaciones, con auditoría.
  - Las tareas sin proyecto son válidas (internas o personales).
  - Inventario de datos: `npm run inventariar -- local|staging|produccion`
    (`scripts/inventariar-datos.js`, solo lectura con `scripts/desconexiones/lectura.js`). Clasifica
    cada registro en ficticio, de prueba o posible real y guarda el detalle en
    `evaluacion-resultados/`, sin correos ni números de identificación. No copia ni borra: el
    usuario decide registro por registro.
- Gestión de riesgos y control de diseño (Fase 6, decisiones del 2026-12-10; se entrega en 6a–6d).
  6a, gestión de riesgos: `src/dominio/gestionRiesgos.js` es la única fuente (catálogos del
  FO-ID-009, los 13 criterios del FO-ID-010 y el resultado).
  - Paso `gestion_riesgos` de la liberación, después de `riesgos`; solo bloquea `aprobado`. Pide
    el plan FO-ID-009 aprobado (`planes_gestion_riesgos`, uno por expediente), los 13 criterios
    cumplidos y `expedientes_diseno.resultado_preliberacion = 'aprobada'`. Cada riesgo pide además
    `verificacion_control` y `aceptable`.
  - 8 criterios los calcula el ERP con el plan y los riesgos; 5 se marcan a mano con "cumple" y
    evidencia (`preliberacion_criterios`; "no aplica" solo en beneficio-riesgo). "aprobada" exige
    los 13 y ningún riesgo no aceptable (409, `ErrorPreliberacionIncompleta`).
  - Rutas `/expedientes-diseno/:id/gestion-riesgos` (`src/servicios/gestionRiesgos.js`): GET, PUT
    `/plan`, POST `/plan/aprobacion`, PUT `/criterios/:criterio` y PUT `/resultado`. Editar el plan
    y los criterios: cualquiera con sesión, con el expediente pendiente. Aprobar el plan y fijar el
    resultado: `aprobar_diseno` y otra persona (`exigirOtroAprobador`).
  - Cambiar el plan, un criterio o un riesgo borra el resultado, con auditoría
    (`invalidarResultado`); editar el plan borra también su aprobación.
  - Los expedientes aprobados antes no se tocan: el auditor los muestra en D16.
  6b, archivos del expediente: `src/dominio/archivosExpediente.js` es la única fuente (tipos,
  tamaños y cuándo se suben).
  - `archivos_adjuntos` acepta además `expedientes_diseno`, `salidas_diseno`, `verificaciones`,
    `validaciones` y `cambios_diseno`, por las mismas rutas `/archivos-adjuntos`.
  - Esas tablas aceptan, por extensión y tipo, PDF, imágenes, DOCX, XLSX, DWG, DXF, STEP/STP y ZIP
    hasta 25 MB; las demás siguen con PDF e imágenes hasta 10 MB (400). `multer` admite 25 MB y el
    servicio aplica el límite de cada tabla.
  - Se suben y se quitan solo con el expediente pendiente; en un cambio, con el cambio pendiente
    (también en un expediente liberado). Si no, 409 (`ErrorArchivoNoEditable`). `GET
    /archivos-adjuntos` devuelve además `editable`, `solo_lectura`, `accept` y `limite_mb`.
  - Van a una carpeta de Drive por expediente ("EXP-… modelo", `expedientes_diseno.drive_folder_id`,
    dentro de `DRIVE_FOLDER_ID`), creada con el primer archivo y el expediente bloqueado
    (`src/servicios/expedienteCarpetaDrive.js`).
  - Las listas de salidas, verificaciones, validaciones y cambios traen `archivos` (cuántos tiene
    cada registro).
  6c, evaluación de impacto de los cambios: `src/dominio/impactoCambio.js` es la única fuente (las
  preguntas del FO-ID-001, hoja Cambios, qué exige aprobar y cuándo se edita).
  - Son 11 preguntas (`cambios_diseno_impacto`, una fila por pregunta, Sí/No y observaciones); la
    última del formato, "¿Requiere nueva validación?", es `requiere_validacion` del cambio. El
    cambio guarda además `documentos_afectados`, `requiere_verificacion` y `riesgo_id` (opcional,
    un riesgo del mismo expediente; si no, 400).
  - Pasar un cambio a `aprobado` (también al crearlo) exige la evaluación completa: las 11
    respondidas, los documentos afectados (puede ser "Ninguno") y los dos "requiere" (409,
    `ErrorImpactoIncompleto`, con `detalle.faltan`). Rechazar no la pide.
  - `GET` y `PUT /expedientes-diseno/:id/cambios-diseno/:cambioId/impacto`
    (`src/servicios/impactoCambio.js`): la edita cualquiera con sesión, por partes, mientras el
    cambio está pendiente (también en un expediente liberado); decidido o con el expediente
    rechazado, 409. Aprobar y editar la evaluación bloquean el cambio (`FOR UPDATE`): no se
    cruzan. La lista de cambios trae `impacto` (`completo`, `faltan`, `editable`).
  - Los cambios aprobados antes no se tocan: el auditor los muestra en D17.
  6d, módulo lógico, planificación y datos del FO-ID-001: `src/dominio/moduloLogico.js` (hoja
  Configuración módulo) y `src/dominio/plantillaFoId001.js` (textos de la planificación y filas
  típicas del formato) son las únicas fuentes.
  - Pasos nuevos de la liberación: `planificacion` (el primero: responsable, fecha de inicio y los
    4 textos, en `expedientes_diseno`) y `modulo_logico` (después de `validaciones`;
    `configuraciones_modulo_logico`, una por expediente). Son 12 pasos con Liberación.
  - Módulo lógico: "no aplica" basta. Si aplica, pide los 7 datos, respaldo "si" con ubicación,
    control de acceso respondido (método si es "si"), prueba de secuencia "si" con registro y
    resultado `conforme`. El detalle de una respuesta que no es "si" se guarda vacío. `GET` y `PUT
    /expedientes-diseno/:id/modulo-logico` (`src/servicios/moduloLogico.js`): cualquiera con
    sesión, por partes, con el expediente pendiente (409 si no).
  - Planificación: se edita con el expediente (`PUT /expedientes-diseno/:id`). Los expedientes
    nuevos traen los 4 textos del formato; los anteriores no se rellenan (el formulario ofrece
    "Usar los del FO-ID-001").
  - Se exigen además responsable y fecha en las verificaciones, y criterio, evidencia, responsable
    y fecha en las validaciones. Son opcionales `salidas_diseno.relacion_entrada` y
    `verificaciones.salida_id` (una salida del mismo expediente; si no, 400,
    `ErrorSalidaInvalida`).
  - Precarga: `POST /expedientes-diseno/:id/plantilla/:seccion` (`requisitos`, `salidas`,
    `validaciones`, `riesgos`, `transferencias`; `src/servicios/plantillaFoId001.js`). Todo o nada
    en una transacción con el expediente bloqueado, auditoría por fila y el responsable de diseño
    como responsable; solo con el expediente pendiente y la sección vacía (409,
    `ErrorSeccionConRegistros`). Cargar riesgos borra el resultado FO-ID-010
    (`invalidarResultado`). Las verificaciones no se precargan.
  6e, pruebas y aprobación del módulo lógico y justificación de los cambios (decisiones del
  2026-12-12):
  - Si el equipo lleva módulo lógico, el paso pide además las 6 pruebas de funciones del formato
    (`pruebas_modulo_logico`, una fila por función; método y resultado esperado en
    `moduloLogico.PRUEBAS`) con resultado obtenido y "Cumple: Sí", y la aprobación
    (`configuraciones_modulo_logico.aprobado_por`/`aprobado_en`). Las pruebas llegan en `pruebas`
    del mismo `PUT .../modulo-logico`.
  - `POST /expedientes-diseno/:id/modulo-logico/aprobacion`: permiso `aprobar_modulo_logico`
    (Director de Operaciones y Producción; admin y Gerente General), distinto de quien registró
    la configuración (`exigirOtroAprobador`), con el expediente pendiente y todo lo demás
    completo (409, `ErrorModuloIncompleto`, con `detalle.faltan`). Cambiar la configuración o
    una prueba borra la aprobación (guardar lo mismo no), con auditoría.
  - Cambios: aprobar exige además `justificacion_tecnica` (parte de la evaluación de impacto,
    `impactoCambio.DATOS`); `observaciones` es opcional. Las dos se editan en el diálogo de
    impacto. D17 muestra los aprobados antes sin ella.
  - Las firmas por cargo del FO-ID-001 (4 en Cambios, 3 en Liberación) no se modelan: cuenta la
    aprobación única del ERP (quién y cuándo).
- Actividades críticas, causas de retraso y cierre verificado (Fase 7a, decisiones del 2026-12-15,
  retroalimentación de Calidad): `src/dominio/actividadesCriticas.js` (lista, causas, estado
  `por_aprobar`) y `src/dominio/cierreProyecto.js` (cierre verificado) son las únicas fuentes.
  - Crítica (`proyecto_actividades.es_critica`): las 15 de la lista nacen críticas al sembrar la
    fase (la migración 120 marcó las abiertas de los proyectos activos; la prueba unitaria compara
    las dos listas). Las que se marcan solas con su documento no pueden ser críticas (409).
  - Pedir "completada" de una crítica (a mano, no por documento) exige al menos una evidencia
    (409) y la deja `por_aprobar`, con `completada_por`/`completada_en` de quien la pidió; avisa
    al responsable del proyecto y a los responsables de la etapa con el permiso. `POST
    /proyectos/:id/actividades/:id/aprobacion` (`{ aprobar, motivo }`): permiso
    `aprobar_actividad_critica` (Jefe de Proyectos y Director de Operaciones y Producción; admin y
    Gerente General) y otra persona que quien la finalizó (`exigirOtroAprobador`). Aprobar la deja
    `completada` con `aprobada_por`/`aprobada_en` (pide que siga con evidencia); devolver pide el
    motivo (400) y la deja `en_curso`. Solo cambia si sigue por aprobar (`actualizarSiEstado`; si
    otra persona ya la decidió, 409). Reabrir o pausar borra finalización, aprobación y causa.
  - Marcar o desmarcar una crítica (`es_critica` en el PUT) y quitarla piden el mismo permiso;
    no se marca ni desmarca una finalizada o por aprobar (409).
  - Causa de retraso: finalizar a mano después de la fecha de fin (`hoyEnColombia()` mayor que
    `fecha_fin` anterior) pide `causa_retraso` (cliente, proveedor, diseño, producción, logística,
    interna u otra; "otra" pide `causa_retraso_detalle`): 409 con `requiere`. El front
    (`actividadesCriticas.js`, `guardar`) la pide en un diálogo y reintenta. A tiempo no se guarda.
    Tiempos y KPI la suma en "Retrasos por causa".
  - Cierre verificado: pasar a Cerrado exige, después de todas las actividades completadas, lo
    técnico (FAT conforme de cada equipo si hay modelos, y acta de entrega), lo documental
    (críticas aprobadas), lo administrativo (OC del proyecto pagadas o contabilizadas y
    requisiciones cerradas) y lo contractual (acta de cierre). 409 `ErrorFaseSinDocumento` con
    `faltantes`; `GET /proyectos/:id/fase` los devuelve desde Seguimiento. Los proyectos cerrados
    antes no se tocan: el auditor los muestra en D18.
- Diseño, FAT y fallas en campo (Fase 7b, decisiones del 2026-12-16, retroalimentación de
  Calidad):
  - Incumplimientos críticos (`incumplimientosCriticos` en `liberacionExpediente.js`): un riesgo
    con `aceptable = 'no'`, una validación no conforme, el módulo lógico `no_conforme` o una
    prueba de función con "no", y `resultado_preliberacion = 'no_aprobada'`. Con uno, ni
    `aprobado` ni `aprobado_con_restricciones` (409, `ErrorIncumplimientoCritico`, con
    `incumplimientos`); `rechazado` sí. La API los devuelve en `incumplimientos_criticos`.
  - Código del diseño (`expedientes_diseno.codigo_diseno`, VARCHAR(40), índice único; se compara
    sin mayúsculas, tildes ni espacios de más con `claveCodigoDiseno`): dato de "Datos del modelo",
    se exige para aprobar; repetido 409 (`ErrorCodigoDisenoRepetido`). Un expediente liberado sin
    código lo recibe una vez (PUT con solo ese dato). Eliminar el expediente libera el código.
    `identificacionDiseno` ("código · modelo · Rev. N", `trazabilidadDiseno.js`) lo muestran la
    lista, los equipos, la BOM y las requisiciones. `codigoUnico.indiceDuplicado` compara el
    nombre exacto del índice (`uq_expedientes_codigo` es prefijo de `uq_expedientes_codigo_diseno`).
  - FAT por criterios (`src/dominio/fatCriterios.js`, tabla `pruebas_fat_criterios`): el protocolo
    son los requisitos de entrada y las validaciones del expediente del modelo (`GET
    /equipos/:id/fat/protocolo`). `POST /equipos/:id/fat` pide `criterios` (cada fila del protocolo
    una vez: valor medido y `cumple` si/no/no_aplica; "si" y "no" piden el valor, "no_aplica"
    observaciones; 400 `ErrorFatCriterios` con `problemas`). El resultado lo calcula el ERP
    (`no_conforme` si alguno es "no"; `conforme` si ninguno y al menos uno "si"); el `resultado`
    enviado se ignora. Sin requisitos ni validaciones, 409 (`ErrorFatSinCriterios`). La FAT y sus
    criterios van en una transacción. `GET /equipos/:id/fat` las lista con sus criterios.
  - Falla evaluada (`src/dominio/evaluacionFalla.js`): `POST /reportes-servicio-tecnico/:id/
    evaluacion` (`causa_falla` de 7 causas y `analisis_falla`), permiso `evaluar_falla` (Jefe de
    Soporte Tecnico y mantenimiento y Jefe de I+D+i; admin y Gerente General). Pide hallazgos
    (400). Guarda `evaluado_por`/`evaluado_en` y `afecta_diseno` = causa "diseño"; solo esa causa
    crea el cambio (con el análisis en el motivo). Se corrige hasta que exista el cambio; con él,
    quitar la causa "diseño" da 409 (`ErrorFallaYaEnDiseno`). `GET` del reporte trae
    `evaluacion` y `catalogos.causas_falla`.
  - Lo anterior no se toca: el auditor muestra D19 (liberados sin código o con incumplimiento
    crítico) y D20 (fallas llevadas a diseño sin evaluación).
- Compras y almacén (Fase 7c, decisiones del 2026-12-16, retroalimentación de Calidad):
  `src/dominio/tiposRequisicion.js`, `src/dominio/cuarentena.js` y
  `src/dominio/nivelesAprobacion.js` son las únicas fuentes.
  - Tipo de requisición (`requisiciones.tipo`): `proyecto`, `reposicion`, `mantenimiento` o
    `administrativa`. La de proyecto lleva el proyecto (que hace de centro de costo) y no lleva
    centro; las otras tres llevan `centro_costo_id` activo y no llevan proyecto (400,
    `problemasCabecera`). `reposicion: true` sigue valiendo como atajo de `tipo: "reposicion"`.
    La BOM y `motivo_fuera_bom` son solo de las de proyecto. La reposición no se entrega; la de
    mantenimiento y la administrativa sí, y la salida guarda el centro
    (`inventario_movimientos.centro_costo_id`). Las anteriores sin proyecto quedaron reposición
    con ALM (migración 127).
  - Centros de costo (`centros_costo`, `/centros-costo`: GET, POST, PUT `/:id`; no se eliminan,
    se desactivan): los administra el Director Administrativo y Financiero
    (`gestionar_centros_costo`). Arrancan ALM, MTO y ADM; código único (409).
  - Inspección al recibir: `inventario_items.requiere_inspeccion` (la marcan almacén con su
    permiso del tipo o Calidad con `liberar_cuarentena`). Recibir una línea de esos ítems no
    entra al kardex: crea una fila en `recepciones_oc_cuarentena` al neto sin IVA y avisa a
    Calidad. Cuenta como recibida para la OC (`RECIBIDO_LINEA_OC_SQL` en
    `src/repositorios/recibidoOc.js` = kardex + cuarentena sin decidir) pero no está disponible
    ni se entrega. `POST /inventario/cuarentena/:id/decision` (`cantidad_aceptada`,
    `cantidad_rechazada`, `motivo_rechazo`): permiso `liberar_cuarentena` (Jefe SIG; admin y
    Gerente General), otra persona que quien recibió, una sola vez (409), y las dos cantidades
    suman lo recibido (400; rechazar pide motivo). Lo aceptado entra al kardex a su costo
    (`movimiento_id`); lo rechazado vuelve a quedar pendiente en la OC, se lista en "Por
    devolver al proveedor" (`GET /inventario/cuarentena?estado=rechazada`) y se avisa a quien
    creó la OC. Con cuarentena, las líneas de la OC no se editan como recibidas.
  - Niveles de aprobación de OC (`niveles_aprobacion`, `/niveles-aprobacion`: GET, POST, PUT y
    DELETE `/:id`): `monto_desde` (total con IVA) y `cargo`; la OC la aprueba el cargo del nivel
    de mayor monto que no pase su total (`nivelPara`), siempre otra persona que quien la creó;
    admin y Gerente General aprueban cualquiera. Un paso. Los configura solo
    `configurar_aprobaciones` (admin y Gerente General); el nivel de $0 no se quita ni cambia de
    monto (409). Arranca uno: desde $0, Director Administrativo y Financiero. `aprobar_oc` ya no
    existe: el detalle de la OC trae `aprobacion` (`nivel`, `puede_aprobar`) y la lista de
    pendientes, `nivel_cargo`.
  - Lo anterior no se toca: el auditor muestra D21 (cuarentena sin decidir de más de 15 días y
    OC aprobadas por un cargo distinto del de su nivel).
- Comercial, costos y rentabilidad (Fase 7d, decisiones del 2026-12-17, retroalimentación de
  Calidad): `src/dominio/margenCotizacion.js` (venta, costo, margen y rentabilidad),
  `src/dominio/nivelesAprobacion.js` (niveles de OC y de cotización) y
  `src/dominio/requisitosCotizacion.js` son las únicas fuentes.
  - Costo (`cotizacion_items.costo_unitario`, sin IVA; NULL = sin costo): venta neta = Σ cantidad
    × valor × (1 − descuento %), antes de IVA; margen = (venta − costo) / venta, `null` si falta
    algún costo o no hay venta. "N ítems sin costo" es un faltante en borrador, revisión y
    aprobación (`ESTADOS_CON_COSTO` en `datosObligatorios.js`): pasar a aprobación o enviar da
    409 (`ErrorDatosIncompletos`). Una nueva versión de una cotización en aprobación no deja ítems
    sin costo (409). Las listas traen `items_sin_costo`, `venta_neta`, `costo_estimado` y
    `descuento_max`.
  - Niveles de cotización (`niveles_aprobacion.documento = 'cotizacion'`, más `descuento_desde` y
    `margen_hasta`, solo por encima de $0; en OC y en el de $0, 400): un nivel aplica si el total
    con IVA llega a su monto, si algún descuento es mayor a su límite o si el margen, cuando se
    conoce, es menor al suyo (estricto); decide el de mayor monto que aplique (`nivelCotizacion`,
    `motivosNivel`). Sacarla de aprobación (enviar o devolver) la hace el cargo del nivel o admin
    y Gerente General (`exigirAprobadorDeCotizacion`, 403 con el cargo y los motivos); no se exige
    otra persona. Arranca uno: desde $0, Gerente Comercial. `aprobar_cotizacion` ya no existe: la
    cotización (lista y detalle) trae `aprobacion` (`nivel`, `motivos`, `resumen`,
    `puede_aprobar`) y "Cotizaciones en aprobación" del tablero general cuenta las que el usuario
    puede decidir. Los niveles se piden con `GET /niveles-aprobacion?documento=`.
  - Requisitos del cliente (`cotizacion_requisitos`: `tecnico`, `comercial` o `contractual`, hasta
    50): llegan en `requisitos` al crear y editar (reemplazan los anteriores) y con cada versión.
    `GET /proyectos/:id/cotizaciones` trae `requisitos` (de las cotizaciones del proyecto, sin las
    rechazadas). `GET` y `POST /expedientes-diseno/:id/requisitos-cotizacion`
    (`src/servicios/requisitosCotizacionExpediente.js`): los técnicos de las cotizaciones
    aceptadas del proyecto del expediente que aún no están (se comparan sin mayúsculas, tildes ni
    espacios de más) pasan a `requisitos_entrada` con fuente "cliente", con auditoría, en una
    transacción con el expediente bloqueado; solo pendiente (409) y con algo nuevo (409,
    `ErrorSinRequisitosCotizacion`).
  - Rentabilidad, antes de IVA y sin cambios en la base: `GET /proyectos/:id` trae `rentabilidad`
    (`venta` de las aceptadas ligadas, `presupuesto_costos`, `margen_estimado`, `costo_real`,
    `rentabilidad_real` = venta − costo real, `margen_real`; `null` sin aceptadas) y el tablero
    gerencial, `rentabilidad` por proyecto (todos menos los cancelados, con `comprometido`).
  - Lo anterior no se toca: el auditor muestra D22 (enviadas o aceptadas con ítems sin costo y
    cotizaciones decididas en aprobación por un cargo distinto del de su nivel).
- Integridad de la auditoría (Fase 7e, 2026-12-18, retroalimentación de Calidad):
  `src/dominio/cadenaAuditoria.js` es la única fuente (sello, cadena y problemas).
  - La auditoría solo la escribe `auditoria.registrar`. Nunca se edita ni se borra, tampoco desde
    una migración o phpMyAdmin: un error se corrige con otro cambio en el ERP.
  - Cada registro nace con la huella de su contenido en `auditoria.hash` (`HUELLA_SQL`, en
    `src/repositorios/cadenaAuditoriaRepositorio.js`; la migración 138 usa la misma) y sin
    `hash_anterior`. `programarSellado` (`src/servicios/integridadAuditoria.js`, cada minuto) lo
    encadena: `hash` = SHA-256 de (hash anterior, id, fecha y huella). No se sella al escribir
    porque las transacciones se bloquearían entre sí; por eso el orden de la cadena puede no ser el
    de los ids. `uq_auditoria_hash_anterior` impide dos cadenas.
  - La cadena empieza en el registro "Inicio de la cadena de integridad" (migración 138: tabla
    `auditoria`, registro 0); los anteriores se sellan después de él.
  - `GET /auditoria/integridad` (permiso `ver_auditoria`, solo lectura) y `npm run
    verificar-auditoria -- local|staging|produccion [--sello <hash>]` dicen si está íntegra y qué
    no cuadra: `alterado`, `eslabon` (falta el anterior), `ajeno` (no lo escribió el ERP) o
    `sin_inicio`. No detecta que se borren los últimos registros ni que se rehaga la cadena
    completa: para eso, `--sello` con el sello anotado en la prueba de recuperación.
  - Una tabla nueva que se audite necesita su nombre en `MODULOS` (`auditoriaConsulta.js`); la
    prueba unitaria lo exige. Las pruebas borran sus filas de auditoría: en `erp_test` la cadena
    siempre está rota y la prueba de integración usa su propia base.
  - Si se vuelve a desplegar una versión anterior a la 7e, lo que escriba queda sin huella y
    saldrá como `ajeno`.
- Tareas de producción de los operarios (Fase 8a, decisiones del 2026-12-28): `src/dominio/
  operarios.js` (cargos y rutas permitidas), `asignacionOperarios.js` (quién asigna),
  `tiempoTrabajado.js` (periodos y límites de hora) y `novedadesActividad.js` (tipos y a quién se
  avisa) son las únicas fuentes. El líder técnico es el Director de Operaciones y Producción; en
  pantalla, "Director de Operaciones" o "Producción". Campo (instalación, SAT) queda fuera.
  - Operarios = cargos "Operario de Planta" y "Técnico Mantenimiento y Ensamble". Los crean,
    editan y desactivan el Director de Operaciones y el Jefe SIG (`gestionar_operarios`), solo con
    esos cargos; no se escribe contraseña: les llega "Crea tu contraseña" (72 h) y se puede
    reenviar. Entran con el correo o el documento (sin puntos ni espacios). El documento nunca va
    en el token, avisos, correos ni logs.
  - `src/middlewares/restringirPerfil.js` (antes de las rutas): lee cargo y `activo` con caché de
    60 s; un usuario desactivado queda fuera (401) y un operario solo usa `GET /auth/perfil`,
    `/notificaciones`, `/produccion/mis-tareas…` y sus mensajes de difusión (`RUTAS_OPERARIO`,
    que acepta `exacta`, `prefijo` o `patron`; 403 lo demás).
  - Asignar un operario como responsable de una actividad: el Director de Operaciones (desde la
    8a-2, los 4 supervisores de producción) en cualquier etapa (`asignar_operarios`), el responsable de esa etapa en la suya, admin y Gerente General
    (403 con quién puede). La actividad suma `instrucciones`, `tiempo_estimado_min` y `equipo_id`
    (equipo del mismo proyecto, si no 400) y archivos de referencia (`archivos_adjuntos`, tabla
    `actividad_instrucciones`). Al asignar o cambiar fechas, aviso en el ERP y por correo con
    enlace a `/operario#/produccion/tarea/:id`.
  - Operario (`src/servicios/produccionOperario.js`, `/produccion/mis-tareas`): iniciar y pausar
    abren y cierran periodos (`actividad_periodos_trabajo`; "en pausa" = en curso sin periodo
    abierto), fotos (`/fotos`, también de una novedad), novedades (`actividad_novedades`; si
    detiene, cierra el periodo) y finalizar (pide al menos una evidencia, 409; vencida pide la
    causa; crítica queda por aprobar). Ve solo sus tareas (404 lo ajeno), sin cliente ni valores;
    los archivos se descargan por el ERP. Cambiar el responsable o sacar la actividad de "en
    curso" cierra el periodo abierto.
  - Sin señal: cada registro lleva `id_cliente` (UUID del celular, índice único); repetido, el
    servidor devuelve el que ya existe (también en `archivos_adjuntos.id_cliente`). La hora del
    celular (`registrado_en`) se acota: no futura, no de hace más de 7 días ni anterior al
    periodo previo; queda también `recibido_en` y `sin_conexion`.
  - Novedades (`src/servicios/novedades.js`): avisan al Director de Operaciones (desde la 8a-2, a
    los 4 supervisores de producción) y a los responsables de la etapa; material no conforme y seguridad, también al Jefe SIG. Responde quien
    puede asignar o gestionar operarios, una sola vez (409), y avisa al operario.
  - Producción (`src/servicios/tableroProduccion.js`): `GET /produccion/tablero` (por operario y
    "Por asignar": etapa actual, sin responsable, proyectos activos), `/asignables`,
    `/actividades/:id/resumen`, `/novedades` y `POST /novedades/:id/respuesta`.
- Panel de cumplimiento técnico (Fase 8a-2, decisiones del 2026-12-29; sin cambios en la base):
  `src/dominio/jornadaLaboral.js` (jornada y festivos de Colombia) y
  `src/dominio/cumplimientoOperarios.js` (disponibilidad, avance, en riesgo, ocupado hasta, carga,
  indicadores y Mi semana) son las únicas fuentes; `asignacionOperarios.js` suma quién ve el panel.
  - Jornada igual para todos: lunes a viernes, 7:30–12:00 y 14:00–17:30 (8 h, 40 h a la semana).
    Los festivos se calculan (fijos, trasladables al lunes por la Ley 51 de 1983 y los de la
    Pascua); la prueba unitaria los compara con la lista oficial de 2026 y 2027.
  - Supervisores (`SUPERVISORES_PRODUCCION` en `permisos.js`): Director de Operaciones y
    Producción, Jefe Produccion de Equipos, Jefe de Produccion e Instalaciones y Jefe de Soporte
    Tecnico y mantenimiento. Los 4 tienen `asignar_operarios` (asignan, reasignan, aplazan y
    responden novedades) y reciben los avisos de las novedades. `ver_panel_produccion`: los 4 y el
    Jefe SIG.
  - Alcance (`alcanceProduccion`, `GET /auth/perfil` lo devuelve en `alcance_produccion`):
    `completo` (con el permiso: todo, con indicadores por persona), `etapas` (responsable de una
    etapa de un proyecto activo: solo los operarios y tareas de sus etapas, sin indicadores) o
    `null` (403 en `/produccion/tablero`, `/asignables`, `/novedades` y las fotos; el menú
    Producción se oculta salvo con `gestionar_operarios`).
  - Fechas: asignar o reasignar a un operario con `fecha_fin` anterior a hoy da 409
    (`ErrorFechaAsignacion`, `exigirFechaDeAsignacion` en `proyectoActividades.js`).
  - Tablero (`?periodo=semana|mes`): alertas (periodo abierto fuera de horario, vencida, en riesgo),
    y por operario disponibilidad, tarea actual, ocupado hasta, carga de 7 días, horas de hoy y de
    la semana, último registro desde el celular, indicadores (plazo, plan, eficiencia,
    utilización, fuera de jornada, tiempo detenido, devoluciones) y sus tareas con avance y
    miniaturas (`GET /produccion/actividades/:id/fotos/:archivoId`). "Plan" cuenta las tareas que
    vencían en el periodo hasta ayer; las de hoy, solo si ya se finalizaron.
  - Avisos (`src/servicios/avisosProduccion.js`, cada 10 min): periodo abierto fuera de la jornada,
    al operario y a los 4 supervisores, solo en el ERP y sin repetir en el día para la misma tarea
    (`existeReciente`). No lo cierra.
  - Operario: `GET /produccion/mi-semana` (horas por día frente a 8 h, total, finalizadas y a
    tiempo).
  - Conexiones: Resumen por etapa (`mano_de_obra`: horas reales frente a estimadas y "Trabajando
    ahora"), ficha del equipo (`fabricacion`: tareas, operario y horas) y Tiempos y KPI
    (`mano_de_obra` por etapa y `detenido` por tipo de novedad).
- Atrasos, ausencias y corrección de tiempos (Fase 8a-3, decisiones del 2026-12-29; migraciones
  143-146): `src/dominio/decisionesTarea.js` (atrasos, acciones y fechas) y
  `src/dominio/ausencias.js` (tipos, reglas y quién ve el soporte) son las únicas fuentes.
  - Atraso (`actividad_atrasos`, `POST /produccion/mis-tareas/:id/atrasos`): el responsable de
    la tarea, con causa (las 7 de la 7a), fecha de fin propuesta (desde hoy y posterior a la
    actual) y justificación de al menos 20 caracteres (400 con `problemas`). Uno pendiente por
    tarea (409); no en una finalizada ni suspendida. `id_cliente` como en la 8a. Avisa a los 4
    supervisores y a los responsables de la etapa (`destinatariosSolicitud`).
  - Decidir (`POST /produccion/atrasos/:id/decision`): aplazar (fin posterior al actual y desde
    hoy), reasignar (otra persona activa; fechas desde hoy), suspender hasta una fecha (regreso
    después de hoy, motivo y fin igual o posterior al regreso) o rechazar (con respuesta). Lo
    hacen los supervisores o el responsable de la etapa (`exigirQuienDecide`); en una
    transacción con el atraso y la actividad bloqueados; si ya se decidió, 409. Reasignar o
    suspender cierra el periodo abierto. `POST /produccion/actividades/:id/decision` hace lo
    mismo sin atraso (aplazar, reasignar, suspender o reanudar).
  - Suspendida (`proyecto_actividades.suspendida_hasta` mayor que hoy; queda
    `suspension_motivo`, `suspendida_por`, `suspendida_en`): el operario no la inicia ni la
    finaliza (409, `ErrorTareaSuspendida`); no cuenta como vencida (`vencida` del repositorio de
    producción) ni en riesgo, ni ocupa al operario. Ese día vuelve sola y `avisosProduccion`
    avisa al responsable y a quien la suspendió (`tarea_reanudada`, una vez). Reanudar la pone en
    NULL. Como su fecha de fin es igual o posterior al regreso, tampoco sale vencida en el resto
    del ERP.
  - Ausencias (`ausencias`, con soft-delete; `gestionar_ausencias`: los 4 supervisores, el Jefe
    SIG y el Coordinador de Talento Humano): el operario la pide (`POST
    /produccion/mis-ausencias`, hasta 7 días atrás) y la anula mientras esté por decidir; quien
    gestiona ausencias la registra (queda aprobada; solo de operarios), la decide una vez (409)
    y la anula. Avisos a los supervisores, Talento Humano, SST y los responsables de las etapas
    de sus tareas. Las aprobadas descuentan la capacidad: disponibilidad "Ausente", ocupado
    hasta, carga, en riesgo y utilización. `GET /produccion/fuera-de-jornada?mes=` da las horas
    fuera de la jornada por operario, para la nómina.
  - Soporte de la ausencia: `archivos_adjuntos` con tabla `ausencias` (`TABLAS_RESERVADAS` en
    `archivosAdjuntos.js`), en la raíz de `DRIVE_FOLDER_ID`; solo por las rutas de Producción
    (las generales dan 400). Lo ven el operario, Talento Humano y SST (`puedeVerSoporte`); a los
    demás, 403.
  - Corrección de tiempo (`periodo_correcciones`, `POST
    /produccion/mis-tareas/:id/periodos/:pid/correccion`): nuevo inicio y fin (no en el futuro,
    hasta 24 h, últimos 31 días) y justificación; una pendiente por periodo (409). Aprobada,
    corrige el periodo con auditoría; si se cruza con otro periodo, 400. La deciden los
    supervisores o el responsable de la etapa.
  - Panel: alertas por decidir (atrasos y correcciones del alcance; ausencias solo con
    `gestionar_ausencias`) y "Afectada por una ausencia". `GET /produccion/atrasos` y
    `/correcciones` filtran con el alcance del panel. El operario ve sus solicitudes en Mi semana
    (`solicitudes`) y en la tarea (`atrasos`, `periodos` con `correccion`, `suspension`).
- Mensajes de difusión (decisiones del 2026-12-30; migraciones 147-148): `src/dominio/difusiones.js`
  es la única fuente de las reglas.
  - Los envían Calidad (Jefe SIG), Gerencia (admin y Gerente General) y los Directores
    (Administrativo y Financiero; de Operaciones y Producción): permiso `enviar_difusiones`.
    `POST /difusiones` (`titulo`, `mensaje`, `destino` `todos` o `cargos` con `cargos` del
    catálogo, `enviar_correo`); 400 con `problemas` (`ErrorDatosDifusion`), también si nadie lo
    recibiría. `GET /difusiones/cargos` da los cargos con cuántas personas activas tienen.
  - Los destinatarios se fijan al enviar, en la misma transacción (`difusion_destinatarios`):
    usuarios activos con esos cargos, sin quien envía (operarios incluidos). Los que se crean
    después no lo reciben. Con `enviar_correo`, un correo por persona después del commit, sin
    bloquear (un fallo queda en el log).
  - Cualquiera con sesión: `GET /difusiones/pendientes` (vigentes sin "Entendido", del más
    antiguo al más nuevo) y `POST /difusiones/:id/entendido` (solo un destinatario, si no 404;
    una sola vez: repetirlo devuelve la misma hora y no audita de nuevo). `registrado_en` del
    celular se acota entre el envío y ahora (`horaEntendido`).
  - Constancia (`GET /difusiones/:id`, quién dio "Entendido" y cuándo) y retiro (`POST
    /difusiones/:id/retiro` con `motivo`; 409 si ya se retiró): el Jefe SIG y Gerencia, de
    todos; quien envía, de los suyos (`puedeVerConstancia`; 403 a los demás). `GET /difusiones`
    lista según eso (`ve_todas`). Retirado, deja de salir a quien no lo había visto; la
    constancia queda. Enviar, retirar y cada "Entendido" van a la auditoría.
- Almacén (FO-AM-001, Fase 2a): `src/dominio/inventario.js` es la única fuente de las reglas. El
  kardex (`inventario_movimientos`) no se edita ni se borra: los errores se corrigen con un ajuste.
  Costo por promedio ponderado, sin IVA. Cada movimiento va en una transacción con el ítem
  bloqueado (`FOR UPDATE`, `src/servicios/transaccion.js`). Registran `registrar_inventario`
  (almacén) y `registrar_inventario_gases` (solo ítems de gas); consulta cualquiera con sesión.
  Desde la 7c la requisición tiene tipo y centro de costo (ver "Compras y almacén").
  "Consumido de almacén" del proyecto = salidas menos lo que el proyecto devuelve (entradas con
  el proyecto), al costo de cada movimiento.
- Carga inicial del almacén (decisiones del 2026-12-10): `src/dominio/cargaInventario.js` (lectura
  del Excel) y `src/servicios/cargaInventario.js`.
  - Excel FO-AM-001: hojas MATERIALES, EQUIPOS y HERRAMIENTA, más GASES; las columnas se buscan por
    su título (sirve el formato oficial) y la plantilla agrega COSTO UNITARIO (SIN IVA).
  - `POST /inventario/carga-inicial/revision` revisa sin guardar; `POST /inventario/carga-inicial`
    carga todo o nada en una transacción: cada ítem con su auditoría y, si trae cantidad, una
    entrada "Carga inicial (archivo)" a su costo. Sin avisos de stock mínimo.
  - Error (bloquea): código repetido en el archivo o que ya existe, vivo o eliminado; datos que
    faltan; ubicación fuera de las listas. Advertencia (no bloquea): sin cantidad o sin costo.
  - La hace `registrar_inventario`; `registrar_inventario_gases` solo carga gases.
  - Se lee con `read-excel-file`. La plantilla (`src/public/plantillas/carga-inicial-inventario.xlsx`)
    y el inventario ficticio (códigos FIC-I…, solo local y staging) salen de
    `scripts/plantilla-carga-inventario.js`, con `write-excel-file` (dependencia de desarrollo).
- Compras conectadas (Fase 2b): requisición → OC → recepción → entrega.
  - Una línea de requisición es ítem del inventario (`inventario_item_id`), servicio
    (`no_inventariable`) o material nuevo (sin código, solo en la requisición).
  - Cada línea de OC va ligada a su línea de requisición (`requisicion_item_id`) con el mismo código;
    si era material nuevo, la OC le pone el código. Los cargos adicionales (flete) van sin
    requisición y siempre son no inventariables.
  - La OC no pasa lo pedido (409): se crea y edita con la requisición bloqueada (`FOR UPDATE`). Las
    líneas se actualizan por id; no se quita ni se baja de lo recibido una línea recibida.
  - Una requisición con OC o entregas no cambia sus líneas ni se elimina (409).
  - Valor de la OC: una sola regla, `src/dominio/valorOrdenCompra.js` (JS) y
    `src/repositorios/valorOrdenCompra.js` (SQL). Neto = precio × (1 − descuento %); subtotal =
    cantidad × neto; total = subtotal + IVA. Lo que se le debe al proveedor va con IVA; el costo
    del proyecto, sin IVA.
  - Recepción (`src/servicios/recepcionesOc.js`, `POST /ordenes-compra/:id/recepciones`): solo OC
    aprobadas y líneas con código; una entrada por línea al neto sin IVA, sin proyecto (o, si el
    ítem pide inspección, una línea en cuarentena; Fase 7c). No se edita.
  - Entrega (`src/servicios/entregasRequisicion.js`, `POST /requisiciones/:id/entregas`): salida al
    proyecto (o al centro de costo, 7c) al promedio ponderado, ligada a la línea. Una requisición
    de procedencia almacén se cierra sola al entregarse toda. La reposición no se entrega.
  - `crear_item_inventario` (Coordinador de Compras) crea ítems, sin cantidad inicial (403).
  - Costo del proyecto, antes de IVA: comprometido = líneas de OC aprobadas; pagado = OC pagadas;
    compras directas = líneas aprobadas sin código; **costo real = consumido de almacén + compras
    directas**; diferencia = presupuesto − costo real.
- Lista de materiales (BOM, Fase 2c): `src/dominio/bom.js` es la única fuente de las reglas.
  - Cada línea de `bom_items` es un ítem del inventario o un material nuevo (sin código), con
    cantidad por equipo. Desde la 3a se pide por proyecto: requerido = cantidad por equipo × los
    equipos del modelo en el proyecto; pedido = sus líneas de requisición ligadas (`bom_item_id`);
    por pedir = requerido − pedido. En el expediente se ve lo pedido por cada proyecto que usa el
    modelo, y "por pedir" suma solo los proyectos activos.
  - Expediente pendiente: la BOM se edita libremente. Liberado: crear, editar o quitar una línea
    exige `cambio_id` de un cambio de diseño aprobado del mismo expediente (409). Nunca se baja de
    lo pedido por ningún proyecto ni se quita una línea pedida.
  - Una línea de requisición ligada a la BOM toma código, descripción y unidad de ella y llega
    hasta lo que falta por pedir en ese proyecto (409); solo de expedientes liberados de los modelos
    del proyecto (400 si el modelo no está en el proyecto). Crear y editar la requisición bloquea
    esas líneas (`FOR UPDATE`, primera lectura de la transacción).
  - En un proyecto con BOM, un material fuera de ella lleva `motivo_fuera_bom` (400); los
    servicios no. Cuando la OC le pone código a un material nuevo, su línea de la BOM lo toma.
  - Datos ficticios para probar: `npm run datos-ficticios -- local|staging [--borrar]`
    (`docs/EVALUACION.md`). En staging solo se cargan cuando el usuario lo pide; las credenciales
    están en `~/.erp-datos-ficticios.env` y un agente nunca abre ni repite ese archivo.
- Dónde se hace cada actividad ("Ir a…"): `src/dominio/destinosActividades.js` es la única fuente.
  Mapea las 177 actividades de la plantilla, por fase y descripción, a un lugar del ERP (campo de
  la ficha, responsables de la etapa, paso del expediente, requisición, OC, almacén filtrado por el
  proyecto, serial, actas, reporte de servicio, Evidencias) o al Gantt (`null`: no tienen registro
  en el ERP). `GET /proyectos/:id/actividades` devuelve `destino` (`tipo`, `texto`, `enlace`,
  `seMarcaSola`); los ids salen de `destinosDelProyecto` (`proyectoDocumentosRepositorio.js`). Una
  actividad nueva en la plantilla necesita su entrada (la prueba unitaria lo exige).
- Actividades que se marcan solas: las de `ACTIVIDADES_CON_DOCUMENTO` en
  `src/dominio/requisitosDeFase.js` (10 desde el 2026-12-07; "Aprobar prueba FAT" se marca con la
  FAT conforme de cada equipo desde la 3a). Las 3 de creación del proyecto
  ("Crear proyecto en el sistema", "Asignar código del proyecto", "Registrar cliente / área
  solicitante") tienen como documento el propio proyecto (`documento_tipo = 'proyecto'`).

## Pruebas (no negociable)

- Unitarias: lógica pura (servicios, máquinas de estado). Meta: 80%+ cobertura en la capa de
  servicios.
- Integración: endpoints contra una BD de prueba real (no mocks), verificando también que
  auditoría y permisos quedaron escritos.
- E2E (Playwright, `tests/e2e/`): flujos críticos completos. Corren contra un servidor local +
  BD de prueba (Docker), no contra `staging` real — esa BD está conectada a la cuenta real de
  soluctiasas.com y no se usa para generar datos de prueba. Wireados en CI tras los tests de Jest.
- Revisión de sitio (`npm run revisar:staging`, `scripts/revisar-sitio.js`,
  `docs/REVISION_DE_SITIO.md`): es lo único que corre contra `staging`, porque es de solo lectura.
  Bloquea en el navegador toda petición que no sea GET y la reporta como falla. Se corre después de
  cada redespliegue. Las credenciales están en `~/.erp-revision.env`, en el equipo del usuario; un
  agente nunca abre ni repite ese archivo.
- CI (`.github/workflows/ci.yml`) corre lint + test en cada push/PR a `staging` y `main`.
  Un PR no se aprueba si CI falla. Sin excepciones.

## Ramas = entornos

- `develop` ya no se usa (decisión del usuario, 2026-12-09): erp-dev.soluctiasas.com y su BD se
  eliminaron el 2026-11-13 y la carpeta local de `develop` se borró para ahorrar espacio. Se
  trabaja en el clon local `Proyectos/ERP/erp` con `staging` y `main`.
- `staging` → erp-test.speal-pad.com (pruebas — app y BD en la cuenta de Hostinger de
  speal-pad.com, `DB_HOST=localhost`; desde 2026-12-03, antes la BD estaba en la cuenta de
  soluctiasas.com). Las variables de entorno se configuran en la plataforma: la app no lee `.env`.
- `main` → erp.soluctiasas.com (producción)

Flujo: los cambios se prueban en local (Docker + Jest + Playwright) y van a `staging`, donde se hace
la revisión visual (`npm run revisar:staging`). De `staging` a `main` solo con el "sí" del usuario y
una copia de producción; nunca directo a `main`.

## Estilo

- ESLint + Prettier. Antes de cualquier commit: `npm run lint` y `npm test` deben pasar en local.
- Conventional Commits: `feat:`, `fix:`, `test:`, `refactor:`, `chore:`.

## Seguridad

- Nunca comitear `.env` ni secretos. `.env.example` solo con claves, sin valores reales.
- Toda consulta parametrizada, nunca concatenar SQL.
- Validar permisos en el servidor, no solo ocultar botones en el frontend.

## Google: correo, evidencias y copias de seguridad

- Correo, evidencias/adjuntos (`src/servicios/archivosDrive.js`) y copias de seguridad
  (`src/servicios/copiasSeguridad.js`, `docs/COPIAS_DE_SEGURIDAD.md`) usan el mismo
  `GMAIL_REFRESH_TOKEN`. Desde el 2026-11-23 ese token tiene los scopes `gmail.send` y
  `drive.file` en `staging` y en `main`.
- Con `drive.file`, la aplicación solo escribe en las carpetas que ella misma creó. Esas carpetas
  están en el Drive de innova@speal-intl.com, dentro de "SPEAL ERP":
  - "Evidencias - producción": `DRIVE_FOLDER_ID` de `main`.
  - "Evidencias - pruebas": `DRIVE_FOLDER_ID` de `staging`.
  - "Copias de seguridad": `DRIVE_COPIAS_FOLDER_ID` de ambos.
- Para regenerar el token, el usuario corre `scripts/autorizar-gmail.js` en su equipo y pega el
  token directo en hPanel. El script usa el redirect `http://localhost:53682/callback`, que ya
  está registrado en el cliente OAuth. Un agente nunca debe ver, guardar ni repetir ese token.
- Las pruebas nunca suben a Drive real: Jest usa Drive simulado y Playwright, el Drive local
  (`DRIVE_LOCAL_DIR` en `playwright.config.js`, carpeta temporal del sistema). Si el puerto 3100
  está ocupado, las E2E se corren con `E2E_PORT=3101`.

- Copia diaria automática: activa en producción desde el 2026-11-24 (`COPIAS_DIARIAS=1`,
  `COPIAS_HORA=3`, hora de Colombia). En `staging` solo se usa la copia manual.

## Front-end (`src/public/`)

- `inicio.html` carga primero los módulos en IIFE que exponen `window.*` (`tableros.js`,
  `tablerosOperacion.js`, `gantt.js`, `fichaProyecto.js`, `tareas.js`, `auditoria.js`…). Después
  carga la aplicación, dividida en scripts clásicos que comparten sus nombres globales y van en
  este orden: `nucleo.js` (api, perfil, piezas de interfaz, menú), `formulariosComunes.js`,
  `clientes.js`, `proyectosComun.js`, `documentos.js`, `proyectos.js`, `cotizaciones.js`,
  `proveedores.js`, `requisiciones.js`, `ordenesCompra.js`, `expedientes.js`, `soporte.js`,
  `actas.js`, `usuarios.js` e `inicio.js` (enrutador y arranque, siempre al final).
- Cada script lleva `/* global */` (lo que usa de otros) y `/* exported */` (lo que otros usan
  de él); ESLint los exige.
- El código que corre al cargar un script (fuera de funciones) no puede usar nombres de un
  script que carga después: da ReferenceError. Si hace falta, se envuelve en una función o se
  espera a `DOMContentLoaded`.
- Lista de Proyectos: una fila compacta por proyecto (`proyectosTarjetas.js`) que se expande en un
  panel editable (`proyectosDetalle.js`). Solo hay un panel abierto a la vez porque usa los mismos
  `id` de campo que la ficha. El formulario de datos y el cambio de fase son los de la ficha
  (`formularioDatosProyecto` y `bloqueFaseProyecto`, en `proyectos.js`).
- Clientes, Cotizaciones y Expedientes de diseño usan la misma fila (`clientesLista.js`,
  `cotizacionesLista.js`, `expedientesLista.js`), con los formularios de su ficha. El panel del
  expediente usa el expediente guiado (`expedienteGuiado.js`) en versión compacta. Lo común a las tres listas (abrir y cerrar, una a la vez, cambios sin
  guardar) está en `filasExpandibles.js`, y el bloque "Falta por completar", en `datosFaltantes.js`;
  los dos cargan antes que las listas.
- Las pestañas de un módulo (`SECCIONES_POR_MODULO` en `nucleo.js`) pueden pedir un `permiso`.
- Secciones del expediente (`renderSeccionSubrecurso`, `expedientes.js`): un campo puede traer
  `mostrar(registro)` (texto o `{ texto, tipo }`) y `ligar` (elegirlo de la lista aunque la sección
  no sea editable, solo si falta: "por revisar"); una calculada puede dar `elemento(registro,
  { base, recargar, mensaje })`, p. ej. "Confirmar recibido". La tabla lleva `tabla-subrecurso`
  (6c): cada columna toma el ancho de su contenido y, si no caben, la tarjeta se desplaza.
- Permisos que solo tienen el rol admin y el Gerente General: `gestionar_copias` y
  `ver_auditoria` (pantalla `#/auditoria`, `GET /auditoria`). Arriba de los filtros, la pantalla
  dice si la auditoría está íntegra (`[data-destino="integridad"]`, Fase 7e).
- Almacén (`almacen.js`, carga con los módulos en IIFE): `#/almacen` (Inventario, filas
  expandibles), `#/almacen/items/<id>`, `#/almacen/movimientos` (`?proyecto=ID` o `?item=ID`),
  `#/almacen/prestamos` y `#/almacen/carga-inicial` (subir, revisar y cargar el Excel).
  `montarListado` acepta `filtroEstado` (otro parámetro en lugar de `estado`) y `extra`
  (parámetros fijos).
- Compras conectadas (cargan después de `almacen.js`): `selectorInventario.js` (buscar un ítem por
  código o descripción, tipo de línea, diálogo "Crear ítem") y `almacenCompras.js` (diálogos de
  recepción y entrega, `#/almacen/por-recibir` y `#/almacen/por-entregar`).
- Compras y almacén (Fase 7c; cargan después de `almacenCompras.js`): `cuarentena.js` (IIFE
  `window.vistaAlmacenCuarentena`, pestaña `#/almacen/cuarentena` con el filtro "Qué mostrar" y
  el diálogo "Decidir", solo con `puede("liberar_cuarentena")`) y `configuracionCompras.js`
  (`window.vistaCentrosCosto` y `window.vistaNivelesAprobacion`, pestañas de Compras
  `#/compras/centros-costo` y `#/compras/niveles-aprobacion`; los niveles usan `CARGOS` de
  `usuarios.js`). La requisición elige el tipo (`#tipo`) y muestra el proyecto o el centro
  (`#centro_costo_id`); `?reposicion=1` deja reposición con ALM. La ficha del ítem trae la casilla
  "Requiere inspección al recibir" (`[data-destino="inspeccion"]`). La ficha de la OC muestra
  quién la aprueba (`[data-destino="nivel_aprobacion"]`) con `aprobacion` del servidor; la lista
  de pendientes del tablero usa `puedeAprobarOc(nivelCargo, creadoPor)` (`nucleo.js`).
- Comercial, costos y rentabilidad (Fase 7d): la cotización (`cotizaciones.js`) trae la columna
  "Costo unitario" (vacío: "Sin costo", `.item-sin-costo`), el resumen de venta, costo y margen
  (`[data-destino="margen"]`, misma cuenta que el dominio), los requisitos del cliente
  (`[data-destino="requisitos_cliente"]`) y quién la decide (`[data-destino="nivel_aprobacion"]`,
  con `aprobacion` del servidor). La pestaña Comercial › Niveles de aprobación
  (`#/comercial/niveles-aprobacion`) es `window.vistaNivelesAprobacion("cotizacion")`
  (`configuracionCompras.js`), con los límites de descuento y margen. La ficha del proyecto muestra
  la rentabilidad en Presupuesto (`bloqueRentabilidadProyecto`, `proyectosComun.js`) y los
  requisitos del cliente en Cotizaciones (`cotizacionesProyecto.js`); el tablero gerencial,
  "Rentabilidad por proyecto" (`#tb-rentabilidad`). En el expediente, "Cargar los de la
  cotización" (`accionRequisitosCotizacion` en `expedientes.js`, `config.accionExtra` de
  `renderSeccionSubrecurso`) solo aparece si hay técnicos por cargar. `resaltarFaltantes`
  (`datosFaltantes.js`) ignora los datos de los ítems (son listas de controles).
- BOM (Fase 2c): `bomExpediente.js` (carga después de `selectorInventario.js`) expone
  `window.seccionBomExpediente`, que el expediente guiado pinta en el paso Salidas. La requisición
  se llena desde la BOM con `#/requisiciones/nuevo?proyecto=ID&expediente=ID` (la BOM de un
  modelo, un botón por proyecto que lo usa), `?proyecto=ID&bom=1` (toda la BOM del proyecto) o
  eligiendo el proyecto.
- Gestión de riesgos (Fase 6a, `gestionRiesgos.js`, IIFE `window.seccionGestionRiesgos`, carga
  después de `bomExpediente.js`): el expediente guiado la pinta en el paso "Gestión de riesgos"
  (no es una sección de `subrecursosExpediente`); `enfocar(campo)` lleva al bloque del plan, los
  criterios o el resultado desde "Falta por completar".
- Archivos del expediente (Fase 6b, `archivosExpediente.js`, IIFE `window.archivosExpediente`,
  carga después de `gestionRiesgos.js`): `botonArchivos` es la columna "Archivos (n)" de Salidas,
  Verificaciones, Validaciones y Cambios (abre un diálogo) y `bloqueArchivos`, "Archivos del
  expediente" en el paso Liberación. Los dos usan `contenidoEvidencias(tabla, id, alCargar,
  { archivos: true })` (`proyectosComun.js`), que toma del servidor qué acepta y si es editable.
- Evaluación de impacto (Fase 6c, `impactoCambio.js`, IIFE `window.impactoCambio`, carga después
  de `archivosExpediente.js`): `celdaImpacto` es la columna "Impacto" de Cambios (Completo o Falta
  y el botón "Evaluar impacto" o "Ver impacto", que abre el diálogo con las preguntas).
- Control de diseño (Fase 6d, `controlDiseno.js`, IIFE `window.controlDiseno`, carga después de
  `impactoCambio.js`): `seccionPlanificacion` y `seccionModuloLogico`, que el expediente guiado
  pinta en sus pasos (`MONTAR_ESPECIAL` en `expedienteGuiado.js`, junto con Gestión de riesgos);
  los dos exponen `enfocar(campo)` (también `prueba_<función>` y `aprobacion`, 6e). El módulo
  lógico trae la tabla de pruebas y el botón "Aprobar módulo lógico" (con
  `puede("aprobar_modulo_logico")` y nada más por completar). El botón "Cargar los del FO-ID-001"
  es la `accionVacia` de `renderSeccionSubrecurso` (`accionPlantillaFoId001` en `expedientes.js`):
  sale con la sección vacía y editable.
- "Equipos a fabricar" (`equiposAFabricar.js`, IIFE `window.seccionEquiposAFabricar`, carga después
  de `almacenCompras.js`): sección de la pestaña "Datos y versiones" de la ficha del proyecto
  (`data-destino="modelos"`), con los diálogos Agregar modelo, Cambiar cantidad, Registrar equipo,
  Registrar FAT y Evidencias de la FAT. Desde la 7b, Registrar FAT pinta el protocolo (una fila
  por criterio: valor medido, ¿cumple? y observaciones) y anticipa el resultado
  (`[data-resultado-fat]`); Evidencias muestra además los criterios de la última FAT. "Diseñar un modelo nuevo" abre
  `#/expedientes-diseno/nuevo?proyecto=ID`.
- Cotizaciones del proyecto (Fase 4, `cotizacionesProyecto.js`, carga después de
  `equiposAFabricar.js`):
  - `window.seccionCotizacionesProyecto`: sección de "Datos y versiones" de la ficha
    (`data-destino="cotizaciones"`), con Ligar cotización, Nueva cotización adicional
    (`#/cotizaciones/nuevo?proyecto=ID`), Quitar y "Usar el valor de las cotizaciones". Con
    presupuesto automático, el campo de la ficha es de solo lectura.
  - `window.bloqueProyectoCotizacion`: bloque "Proyecto" de la cotización. Una aceptada sin
    proyecto ofrece "Crear proyecto" (`#/proyectos/nuevo?cotizacion=ID`: cliente, nombre y
    presupuesto salen de ella) o "Ligar a un proyecto del cliente".
- Fase 7b en el front: `identificacionDiseno(x, prefijo)` (en `expedientes.js`, global) arma
  "código · modelo · Rev. N" para la lista de expedientes, "Equipos a fabricar", la ficha del
  equipo y las líneas de la BOM en requisiciones (`bom_codigo_diseno`, `bom_modelo`). La lista
  marca "Incumplimiento crítico" y la ficha los muestra en Liberación. El reporte de servicio ya
  no tiene la casilla "afecta el diseño": con el reporte guardado se pinta "Evaluación de la
  falla" (`bloqueEvaluacionFalla` en `soporte.js`, `[data-destino="evaluacion_falla"]`), con el
  formulario solo con `puede("evaluar_falla")` y sin cambio creado.
- Actividades críticas (Fase 7a, `actividadesCriticas.js`, IIFE `window.actividadesCriticas`, carga
  antes de `gantt.js`): `guardar`/`guardarEnRuta` (PUT que pide la causa del retraso y reintenta;
  lo usan el Gantt, "Ir a…", Mis tareas y el panel de la lista de proyectos), `botonesDecision`
  ("✓ Aprobar" y "↩ Devolver" en la tarjeta del Gantt) y las marcas "Crítica" y "Por aprobar".
  La ventana del Gantt trae la casilla "Actividad crítica" (con el permiso).
- "Ir a…" (`destinos.js`, IIFE `window.destinos`, carga después de `cotizacionesProyecto.js`):
  `irADestino` guarda la actividad de origen en `sessionStorage` y navega al `enlace`; el enrutador
  llama `alLlegar` después de pintar. Con `?resaltar=` busca `[data-destino]`, un id de campo o un
  `name`, abre su pestaña o `<details>`, lo resalta (`.destino-resaltado`) y pinta el aviso
  "Actividad de la que vienes" con "Marcar como finalizada" y "Volver al proyecto". Las vistas
  aceptan `?pestana=` (ficha del proyecto), `?paso=` (expediente), `?q=` (listas a pantalla
  completa) y `?evidencias=1` (actividad). En el Gantt, la ventana de la actividad muestra "Dónde se
  hace" o "Se hace fuera del ERP" con el botón Evidencias.
- Producción (Fase 8a):
  - Página del operario `/operario` (`operario.html`, primero el celular; no carga el resto del
    ERP): `produccionOperario.js` (barra de abajo Hoy/Todas/Mi semana desde la 8a-2, "Hoy llevas X
    de 8 h", detalle con la barra de acciones fija abajo: Iniciar o Pausar, Foto, Novedad,
    Finalizar y "Más" con Elegir archivo; campana), `colaSinConexion.js`
    (IndexedDB "erp-operario": la cola de cada usuario y lo guardado para ver sin señal; se envía
    en orden al volver la señal, al abrir o con "Sincronizar"; un registro rechazado se muestra
    con "Reintentar" o "Descartar") y `fotos.js` (JPEG de máximo 1600 px). `sw.js` (caché `erp-operario-v5` desde las difusiones) guarda la
    página (primero la red) y `manifest.webmanifest` permite instalarla. La sesión del operario
    queda en `localStorage` (`erp_token_operario`, vence en 8 h; Salir la borra, no la cola; un
    401 también). El login y `inicio.js` llevan al operario a `/operario`; el enlace de un aviso
    (`#/produccion/tarea/…`, también el del correo) lo lleva directo a su tarea si esa sesión
    sigue en el equipo, y sin ese enlace el login se muestra como siempre. Desde la 8a-3:
    "🚫 No disponible" en la lista, "⏰ Reportar atraso" en "Más", "Mi tiempo" con "Corregir",
    el aviso de la tarea suspendida (sin botones de trabajo) y "Mis solicitudes" en Mi semana;
    la cola suma los registros `atraso`, `ausencia`, `soporte` (espera el id de su ausencia) y
    `correccion`. Desde el 2026-12-30, los mensajes de difusión: se guardan en el celular y
    "Entendido" va a la cola (registro `entendido`); ya no vuelven a salir aunque siga sin señal.
  - Módulo Producción del ERP (`produccion.js`): pestañas Tablero (`#/produccion`, con "Por
    asignar" y el diálogo "Asignar"; desde la 8a-2, alertas, filtros de proyecto, etapa, operario
    y periodo, tarjetas con disponibilidad e indicadores, y Reasignar y Aplazar en cada tarea con
    `abrirDialogoTarea`; `?operario=&tarea=` resalta la tarjeta, como el enlace del aviso), Novedades (`#/produccion/novedades`, responder) y Operarios
    (`#/produccion/operarios`, con `gestionar_operarios`). Desde la 8a-3: "Decidir" en las
    alertas (`abrirDialogoDecision` para atrasos, `abrirDialogoAprobar` para correcciones y
    ausencias), Suspender o Reanudar en cada tarea, y la pestaña Ausencias
    (`#/produccion/ausencias`, `gestionar_ausencias`: lista, Registrar, Decidir, Anular,
    soporte y horas fuera de la jornada). Tablero y Novedades salen solo con
    `alcance_produccion` (`mostrar` en `SECCIONES_POR_MODULO`); Talento Humano y SST entran por
    el menú directo a Ausencias.
  - Ventana de la actividad del Gantt: "Para el operario" (`produccionActividad.js`, IIFE
    `window.produccionActividad.seccion`, carga después de `produccion.js`): instrucciones,
    tiempo estimado, equipo, archivos de referencia, tiempo trabajado y novedades.
- Mensajes de difusión (2026-12-30): `ventanaDifusion.js` (IIFE `window.ventanaDifusion`, sin
  dependencias; lo cargan `inicio.html` y `operario.html`) es la ventana encima de todo que solo
  se cierra con "Entendido" (Esc no la cierra y, si el navegador la cierra igual, se vuelve a
  abrir; el botón se activa a 1 s), uno a la vez con "1 de N". `difusiones.js` (IIFE, carga
  después de `produccionActividad.js`): `window.difusiones.iniciar()` (lo llama `inicio.js` con
  el perfil; revisa al entrar, cada 45 s y al volver a la pestaña) y las vistas de Control ›
  Difusiones (`enviar_difusiones`): `#/difusiones` (lista con "N de M"), `#/difusiones/nuevo`
  (todos o cargos con cuántas personas, "Le llegará a N personas", correo, Vista previa y
  confirmación) y `#/difusiones/<id>` (constancia y "Retirar mensaje"). La revisión de sitio
  responde `GET /difusiones/pendientes` con una lista vacía: la ventana no tapa las pantallas.
- Actividades del proyecto: `origen` es `plantilla` (catálogo de la fase) o `manual`
  (subactividad). Las manuales no impiden sembrar la plantilla de su fase y se listan al final.
- Responsables por etapa (`proyecto_fase_responsables`, varios por fase; los asigna cualquiera con
  sesión, igual que editar el proyecto). Reciben los avisos de las actividades sin responsable de su
  etapa, además del responsable del proyecto. Esas actividades les aparecen en "Actividades
  pendientes", el proyecto les aparece en su inicio, y reciben un aviso cuando el proyecto entra a su
  etapa. Se muestran en la pestaña Actividades de la ficha y en Resumen por etapa. Desde la Fase 5,
  la etapa actual tiene al menos uno, salvo que el responsable del proyecto esté inactivo (ver
  "Personas y datos").

## Pendientes conocidos (no asumir que ya existen)

- Catálogos cerrados (productos, clientes, proveedores) aún no entregados por el usuario.
- El diccionario de datos vive en `documentacion/DICCIONARIO_DE_DATOS.txt`, en el repo de
  documentación del proyecto (no en este repo de código).
- Mejoras visuales: el usuario las pedirá después del rediseño de 2026-11-24.

## Qué puede resolver un agente sin supervisión directa

- CRUD de una entidad que ya esté definida en el diccionario de datos, con sus pruebas.
- Migraciones de esquema ya aprobadas/documentadas.
- Componentes de frontend que sigan el prototipo ya existente (`PropuestaWeb.html`).
- Refactors acotados a un solo módulo, con pruebas verdes antes y después del cambio.

## Qué requiere revisión humana antes de aplicarse

- Cualquier cambio de arquitectura o de esquema que no esté ya en el diccionario de datos.
- Merge a `staging` o `main`.
- Manejo de credenciales o variables de entorno.
- Cualquier decisión de negocio ambigua (p. ej. el caso del Acta de Entrega con Comercial).
