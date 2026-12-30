-- Pre-chequeo del paso a producción (SOLO LECTURA: únicamente SELECT).
-- Se ejecuta en phpMyAdmin sobre la base de producción ANTES de desplegar
-- (ver docs/PASO_A_PRODUCCION.md). No modifica nada.

-- 1) Debe dar 0 filas. Reportes sin proyecto que la migración 044 no puede
--    completar: la 045 (proyecto obligatorio) fallaría y la app no arrancaría.
--    Si aparecen, asígnales su proyecto antes de desplegar.
SELECT r.id, r.numero_reporte, r.equipo_numero_serie, r.cliente_id
FROM reportes_servicio_tecnico r
LEFT JOIN expedientes_diseno e ON e.numero_serie = r.equipo_numero_serie
WHERE r.proyecto_id IS NULL AND e.id IS NULL;

-- 2) Debe dar 0 filas. Reportes con serial vacío: no pasan al registro de
--    equipos y la llave de la migración 043 fallaría.
SELECT id, numero_reporte FROM reportes_servicio_tecnico WHERE equipo_numero_serie = '';

-- 3) Usuarios activos con su rol y cargo. De aquí salen los permisos: revisa
--    que cada aprobador tenga el cargo exacto del catálogo (Director
--    Administrativo y Financiero, Gerente Comercial, Jefe de I+D+i, etc.) y
--    quién tiene rol "admin".
SELECT id, nombre, correo, rol, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
ORDER BY cargo, nombre;

-- ---------------------------------------------------------------------------
-- Fase 4: comercial, entrega y servicio (migraciones 095 a 102).
-- No bloquean el despliegue: listan lo que quedará "por revisar" después de
-- migrar (el auditor lo cuenta en D1, D10 y D11). Usan el esquema de hoy, antes
-- de las migraciones.
-- ---------------------------------------------------------------------------

-- 4) Cotizaciones de origen de varios proyectos: la 096 no las liga a ninguno
--    (D1.e). Decide de qué proyecto es cada una.
SELECT p.cotizacion_id, c.numero_cotizacion, COUNT(*) AS proyectos,
  GROUP_CONCAT(p.codigo_pry ORDER BY p.id) AS codigos
FROM proyectos p
JOIN cotizaciones c ON c.id = p.cotizacion_id
WHERE p.deleted_at IS NULL AND p.cotizacion_id IS NOT NULL
GROUP BY p.cotizacion_id, c.numero_cotizacion
HAVING COUNT(*) > 1;

-- 5) Cotizaciones aceptadas sin proyecto (D1.a): se ligan desde la ficha del
--    proyecto ("Ligar cotización") o se crea su proyecto.
SELECT c.id, c.numero_cotizacion, c.cliente_id
FROM cotizaciones c
WHERE c.deleted_at IS NULL AND c.estado = 'aceptada'
  AND NOT EXISTS (SELECT 1 FROM proyectos p
                  WHERE p.cotizacion_id = c.id AND p.deleted_at IS NULL);

-- 6) Presupuestos cargados que no cuadran con su cotización aceptada, antes de
--    IVA (D1.d). La 102 no los toca: en la ficha sale "Usar el valor de las
--    cotizaciones".
SELECT p.codigo_pry, p.presupuesto_estimado,
  ROUND(SUM(i.cantidad * i.valor_unitario * (1 - i.descuento_porcentaje / 100)), 2) AS de_cotizacion
FROM proyectos p
JOIN cotizaciones c ON c.id = p.cotizacion_id AND c.deleted_at IS NULL AND c.estado = 'aceptada'
JOIN cotizacion_items i ON i.cotizacion_id = c.id
WHERE p.deleted_at IS NULL AND p.presupuesto_estimado IS NOT NULL AND p.presupuesto_estimado <> 0
GROUP BY p.id, p.codigo_pry, p.presupuesto_estimado
HAVING ABS(p.presupuesto_estimado - de_cotizacion) >= 1;

-- 7) Ítems de actas de entrega que la 098 no liga a un equipo: sin serial o con
--    un serial que no está en el registro del cliente (D10.a y D10.b). Se
--    corrigen eligiendo el equipo o marcándolos "No serializado".
SELECT a.numero_acta, ai.id AS item_id, ai.descripcion_equipo, ai.numero_serie
FROM acta_entrega_items ai
JOIN actas_entrega_equipos a ON a.id = ai.acta_id AND a.deleted_at IS NULL
LEFT JOIN equipos q ON q.numero_serie = ai.numero_serie AND q.deleted_at IS NULL
  AND q.cliente_id = a.cliente_id
WHERE q.id IS NULL;

-- 8) Actas de cierre sin acta de entrega que la 099 no completa: su proyecto
--    tiene ninguna o varias (D10.c).
SELECT c.id, c.numero_acta, c.proyecto_id,
  (SELECT COUNT(*) FROM actas_entrega_equipos e
   WHERE e.proyecto_id = c.proyecto_id AND e.deleted_at IS NULL) AS actas_entrega
FROM actas_cierre_satisfaccion c
WHERE c.deleted_at IS NULL AND c.acta_entrega_id IS NULL
HAVING actas_entrega <> 1;

-- 9) Reportes con hallazgos de equipos con expediente: quedan "sin decidir"
--    (D11.b) hasta que alguien marque si la falla afecta el diseño.
SELECT r.numero_reporte, r.equipo_numero_serie, e.codigo_expediente
FROM reportes_servicio_tecnico r
JOIN equipos q ON q.numero_serie = r.equipo_numero_serie AND q.deleted_at IS NULL
JOIN expedientes_diseno e ON e.id = q.expediente_id
WHERE r.deleted_at IS NULL AND r.hallazgos IS NOT NULL AND TRIM(r.hallazgos) <> '';

-- ---------------------------------------------------------------------------
-- Fase 5: personas y datos eliminados (migración 103).
-- No bloquean el despliegue. Usan el esquema de hoy, antes de las migraciones.
-- ---------------------------------------------------------------------------

-- 10) Personas en el "equipo del proyecto" (oculto desde el 2026-11-13). Desde
--     la Fase 5 ya no les muestra el proyecto en su Inicio: queda solo como
--     historial. Si alguna debe seguir viendo el proyecto, asígnala como
--     responsable de una etapa.
SELECT p.codigo_pry, p.estado, u.nombre, pe.rol_en_proyecto
FROM proyecto_equipo pe
JOIN proyectos p ON p.id = pe.proyecto_id AND p.deleted_at IS NULL
JOIN usuarios u ON u.id = pe.usuario_id
WHERE pe.deleted_at IS NULL
ORDER BY p.codigo_pry, u.nombre;

-- 11) Proyectos activos cuya fase actual no tiene responsable de etapa. La 103
--     pone al responsable del proyecto si está activo (responsable_activo = 1);
--     los demás quedan sin nadie (ver la 12).
SELECT p.codigo_pry, p.estado, u.nombre AS responsable, u.activo AS responsable_activo
FROM proyectos p
LEFT JOIN usuarios u ON u.id = p.responsable_id AND u.deleted_at IS NULL
WHERE p.deleted_at IS NULL
  AND p.estado NOT IN ('cerrado', 'cancelado')
  AND NOT EXISTS (
    SELECT 1 FROM proyecto_fase_responsables f
    WHERE f.proyecto_id = p.id AND f.fase = p.estado AND f.deleted_at IS NULL
  )
ORDER BY p.codigo_pry;

-- 12) Proyectos activos con el responsable inactivo o eliminado (D14.a): nadie
--     recibe sus avisos. Cámbiale el responsable desde la ficha.
SELECT p.codigo_pry, p.estado, u.nombre AS responsable
FROM proyectos p
JOIN usuarios u ON u.id = p.responsable_id
WHERE p.deleted_at IS NULL
  AND p.estado NOT IN ('cerrado', 'cancelado')
  AND (u.activo = 0 OR u.deleted_at IS NOT NULL);

-- 13) Documentos vivos de un proyecto eliminado (D15.a). Desde la Fase 5 un
--     proyecto con documentos no se elimina; estos son de antes.
SELECT 'requisicion' AS documento, x.numero_requisicion AS codigo, p.codigo_pry
FROM requisiciones x JOIN proyectos p ON p.id = x.proyecto_id
WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL
UNION ALL
SELECT 'expediente', x.codigo_expediente, p.codigo_pry
FROM expedientes_diseno x JOIN proyectos p ON p.id = x.proyecto_id
WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL
UNION ALL
SELECT 'acta de entrega', x.numero_acta, p.codigo_pry
FROM actas_entrega_equipos x JOIN proyectos p ON p.id = x.proyecto_id
WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL
UNION ALL
SELECT 'acta de cierre', x.numero_acta, p.codigo_pry
FROM actas_cierre_satisfaccion x JOIN proyectos p ON p.id = x.proyecto_id
WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL
UNION ALL
SELECT 'reporte de servicio', x.numero_reporte, p.codigo_pry
FROM reportes_servicio_tecnico x JOIN proyectos p ON p.id = x.proyecto_id
WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL
UNION ALL
SELECT 'equipo', x.numero_serie, p.codigo_pry
FROM equipos x JOIN proyectos p ON p.id = x.proyecto_id
WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL;

-- 14) Proyectos vivos de un cliente eliminado (D15.b). Desde la Fase 5 un
--     cliente con proyectos, cotizaciones o equipos no se elimina.
SELECT p.codigo_pry, p.estado, c.nombre_razon_social
FROM proyectos p
JOIN clientes c ON c.id = p.cliente_id
WHERE p.deleted_at IS NULL AND c.deleted_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Fase 6a: gestión de riesgos (migraciones 104 a 107).
-- No bloquean el despliegue. Usan el esquema de hoy, antes de las migraciones.
-- ---------------------------------------------------------------------------

-- 15) Expedientes pendientes y sus riesgos. Desde la 6a, para liberarlos como
--     Aprobado cada riesgo pide además la verificación del control y si es
--     aceptable, y el expediente pide el plan FO-ID-009 aprobado y la lista
--     FO-ID-010 con resultado "aprobada". Con restricciones o rechazado siguen
--     igual.
SELECT e.codigo_expediente, e.modelo, COUNT(r.id) AS riesgos
FROM expedientes_diseno e
LEFT JOIN riesgos_diseno r ON r.expediente_id = e.id AND r.deleted_at IS NULL
WHERE e.deleted_at IS NULL AND e.estado_liberacion = 'pendiente'
GROUP BY e.id, e.codigo_expediente, e.modelo
ORDER BY e.codigo_expediente;

-- 16) Expedientes ya aprobados (D16 del auditor): no tienen plan ni lista
--     pre-liberación porque son de antes. No se tocan; quedan por revisar.
SELECT e.codigo_expediente, e.modelo,
       (SELECT COUNT(*) FROM riesgos_diseno r
        WHERE r.expediente_id = e.id AND r.deleted_at IS NULL) AS riesgos
FROM expedientes_diseno e
WHERE e.deleted_at IS NULL AND e.estado_liberacion = 'aprobado'
ORDER BY e.codigo_expediente;

-- ---------------------------------------------------------------------------
-- Fase 6c: evaluación de impacto de los cambios (migraciones 109 y 110).
-- No bloquean el despliegue. Usan el esquema de hoy, antes de las migraciones.
-- ---------------------------------------------------------------------------

-- 17) Cambios pendientes. Desde la 6c, para aprobarlos hay que llenar antes su
--     evaluación de impacto (preguntas del FO-ID-001, documentos afectados y si
--     requiere verificación y validación). Rechazarlos sigue igual.
SELECT e.codigo_expediente, e.estado_liberacion, c.numero, c.fecha
FROM cambios_diseno c
JOIN expedientes_diseno e ON e.id = c.expediente_id AND e.deleted_at IS NULL
WHERE c.deleted_at IS NULL AND c.estado = 'pendiente'
ORDER BY e.codigo_expediente, c.numero;

-- 18) Cambios ya aprobados (D17 del auditor): no tienen evaluación de impacto
--     porque son de antes. No se tocan; quedan por revisar.
SELECT e.codigo_expediente, c.numero, c.version_nueva, c.aprobado_en
FROM cambios_diseno c
JOIN expedientes_diseno e ON e.id = c.expediente_id AND e.deleted_at IS NULL
WHERE c.deleted_at IS NULL AND c.estado = 'aprobado'
ORDER BY e.codigo_expediente, c.numero;
-- ---------------------------------------------------------------------------
-- Fase 6d: módulo lógico, planificación y datos del FO-ID-001 (migraciones
-- 111 a 115). No bloquean el despliegue. Usan el esquema de hoy, antes de las
-- migraciones.
-- ---------------------------------------------------------------------------

-- 19) Expedientes pendientes. Desde la 6d, para liberarlos como Aprobado piden
--     además la planificación (responsable, fecha de inicio y 4 textos; los
--     anteriores no se rellenan: el formulario ofrece "Usar los del FO-ID-001"),
--     el módulo lógico (si lo lleva, con respaldo, prueba de secuencia y prueba
--     funcional conforme), responsable y fecha en cada verificación, y criterio,
--     evidencia, responsable y fecha en cada validación. Con restricciones o
--     rechazado siguen igual.
SELECT e.codigo_expediente, e.modelo,
       (SELECT COUNT(*) FROM verificaciones v
        WHERE v.expediente_id = e.id AND v.deleted_at IS NULL) AS verificaciones,
       (SELECT COUNT(*) FROM validaciones q
        WHERE q.expediente_id = e.id AND q.deleted_at IS NULL) AS validaciones
FROM expedientes_diseno e
WHERE e.deleted_at IS NULL AND e.estado_liberacion = 'pendiente'
ORDER BY e.codigo_expediente;

-- ---------------------------------------------------------------------------
-- Fase 6e: pruebas de funciones y aprobación del módulo lógico, justificación
-- técnica de los cambios (migraciones 116 a 118). No bloquean el despliegue.
-- Usan el esquema de la 6d (corren después de desplegarla).
-- ---------------------------------------------------------------------------

-- 20) Expedientes pendientes con módulo lógico. Desde la 6e, para liberarlos
--     como Aprobado piden además las 6 pruebas de funciones con "Cumple: Sí" y
--     la aprobación del Director de Operaciones y Producción.
--     Necesita el esquema de la 6e: en una base que aún no la tiene, da error
--     "doesn't exist" o "Unknown column" y se omite (esos datos aún no existen).
SELECT e.codigo_expediente, e.modelo, m.resultado
FROM expedientes_diseno e
JOIN configuraciones_modulo_logico m ON m.expediente_id = e.id AND m.deleted_at IS NULL
WHERE e.deleted_at IS NULL AND e.estado_liberacion = 'pendiente' AND m.aplica = 'si'
ORDER BY e.codigo_expediente;

-- 21) Cambios aprobados con la evaluación de impacto de la 6c. Desde la 6e,
--     aprobar exige además la justificación técnica (los pendientes de la
--     sección 17 la piden): estos no la tienen porque son de antes y el auditor
--     los mostrará en D17. No se tocan; quedan por revisar.
--     Necesita el esquema de la 6e: en una base que aún no la tiene, da error
--     "doesn't exist" o "Unknown column" y se omite (esos datos aún no existen).
SELECT e.codigo_expediente, c.numero, c.aprobado_en
FROM cambios_diseno c
JOIN expedientes_diseno e ON e.id = c.expediente_id AND e.deleted_at IS NULL
WHERE c.deleted_at IS NULL AND c.estado = 'aprobado'
  AND c.documentos_afectados IS NOT NULL
ORDER BY e.codigo_expediente, c.numero;

-- ---------------------------------------------------------------------------
-- Fase 7a: actividades críticas, causas de retraso y cierre verificado
-- (migraciones 119 y 120). No bloquean el despliegue. Usan el esquema de la 6e
-- (corren antes de las migraciones 119 y 120).
-- ---------------------------------------------------------------------------

-- 22) Actividades que la migración 120 marcará como críticas: las de la lista
--     inicial, abiertas, en proyectos activos. Desde la 7a, finalizarlas pide al
--     menos una evidencia y la aprobación del Jefe de Proyectos o del Director
--     de Operaciones y Producción (otra persona que quien la finaliza).
SELECT p.codigo_pry, a.fase, a.descripcion, a.estado,
       (SELECT COUNT(*) FROM archivos_adjuntos aa
        WHERE aa.tabla = 'proyecto_actividades' AND aa.registro_id = a.id
          AND aa.deleted_at IS NULL) AS evidencias
FROM proyecto_actividades a
JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
WHERE a.deleted_at IS NULL AND a.origen = 'plantilla' AND a.estado <> 'completada'
  AND p.estado NOT IN ('cerrado', 'cancelado')
  AND (a.fase, a.descripcion) IN (
    ('planeacion', 'Validar información inicial del proyecto'),
    ('planeacion', 'Definir entregables del proyecto'),
    ('diseno', 'Aprobar diseño final'),
    ('diseno', 'Liberar información para producción'),
    ('compras', 'Inspeccionar materiales recibidos'),
    ('compras', 'Reportar material no conforme'),
    ('produccion', 'Entregar equipo a control de calidad'),
    ('calidad_fat', 'Realizar prueba de presión'),
    ('calidad_fat', 'Realizar prueba de caudal'),
    ('calidad_fat', 'Realizar prueba de pureza'),
    ('calidad_fat', 'Liberar equipo para despacho'),
    ('logistica', 'Tomar evidencia antes del despacho'),
    ('sat', 'Firmar acta de puesta en marcha'),
    ('sat', 'Cargar evidencias SAT'),
    ('sat', 'Liberar equipo en operación')
  )
ORDER BY p.codigo_pry, a.orden;

-- 23) Quién podrá aprobar las críticas: usuarios activos con el cargo exacto
--     (además del Gerente General y el rol admin). Si no hay ninguno, nadie
--     fuera de la gerencia podrá aprobarlas.
SELECT id, nombre, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo IN ('Jefe de Proyectos', 'Director de Operaciones y Producción')
ORDER BY cargo, nombre;

-- 24) Proyectos en Seguimiento: desde la 7a, cerrarlos pide además el cierre
--     verificado (FAT conforme y acta de entrega, críticas aprobadas, OC pagadas
--     o contabilizadas, requisiciones cerradas y acta de cierre). Aquí, lo
--     administrativo que tienen abierto.
SELECT p.codigo_pry,
       (SELECT COUNT(*) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
        WHERE r.proyecto_id = p.id AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
          AND oc.estado NOT IN ('paga', 'contabilizada')) AS oc_sin_pagar,
       (SELECT COUNT(*) FROM requisiciones r
        WHERE r.proyecto_id = p.id AND r.deleted_at IS NULL
          AND r.estado <> 'cerrada') AS requisiciones_abiertas
FROM proyectos p
WHERE p.deleted_at IS NULL AND p.estado = 'seguimiento'
ORDER BY p.codigo_pry;

-- 25) Proyectos ya cerrados: no se tocan. El auditor muestra en D18 los que hoy
--     no pasarían el cierre verificado.
SELECT COUNT(*) AS proyectos_cerrados
FROM proyectos
WHERE deleted_at IS NULL AND estado = 'cerrado';

-- ---------------------------------------------------------------------------
-- Fase 7b: liberación con incumplimientos críticos, código del diseño, FAT por
-- criterios y falla evaluada (migraciones 121 a 123). No bloquean el
-- despliegue. Usan el esquema de la 7a (corren antes de las migraciones 121 a
-- 123).
-- ---------------------------------------------------------------------------

-- 26) Expedientes pendientes con un incumplimiento crítico: desde la 7b no se
--     liberan ni con restricciones (sí se pueden rechazar). Riesgos no
--     aceptables, validaciones no conformes, módulo lógico no conforme (o una
--     prueba de función que no cumple) y pre-liberación "no aprobada".
--     Necesita el esquema de la 6e: en una base que aún no la tiene, da error
--     "doesn't exist" o "Unknown column" y se omite (esos datos aún no existen).
SELECT e.codigo_expediente, e.modelo, e.resultado_preliberacion,
       (SELECT COUNT(*) FROM riesgos_diseno r
        WHERE r.expediente_id = e.id AND r.deleted_at IS NULL
          AND r.aceptable = 'no') AS riesgos_no_aceptables,
       (SELECT COUNT(*) FROM validaciones v
        WHERE v.expediente_id = e.id AND v.deleted_at IS NULL
          AND LOWER(TRIM(v.resultado)) IN ('no_conforme', 'no conforme', 'no cumple', 'no'))
         AS validaciones_no_conformes,
       (SELECT COUNT(*) FROM configuraciones_modulo_logico m
        WHERE m.expediente_id = e.id AND m.deleted_at IS NULL AND m.aplica = 'si'
          AND (m.resultado = 'no_conforme'
               OR EXISTS (SELECT 1 FROM pruebas_modulo_logico pm
                          WHERE pm.expediente_id = e.id AND pm.deleted_at IS NULL
                            AND pm.cumple = 'no'))) AS modulo_no_conforme
FROM expedientes_diseno e
WHERE e.deleted_at IS NULL AND e.estado_liberacion = 'pendiente'
HAVING riesgos_no_aceptables > 0 OR validaciones_no_conformes > 0
    OR modulo_no_conforme > 0 OR e.resultado_preliberacion = 'no_aprobada'
ORDER BY e.codigo_expediente;

-- 27) Expedientes sin código del diseño: desde la 7b, liberarlos lo pide (los
--     pendientes). A los ya liberados se les puede poner una vez; el auditor los
--     muestra en D19. Conteo por estado.
SELECT estado_liberacion, COUNT(*) AS expedientes
FROM expedientes_diseno
WHERE deleted_at IS NULL
GROUP BY estado_liberacion
ORDER BY estado_liberacion;

-- 28) Equipos fabricados sin FAT conforme en proyectos activos: desde la 7b su
--     FAT se registra criterio por criterio con el protocolo del expediente
--     (requisitos de entrada y validaciones). Si el expediente no tiene ninguno,
--     la FAT no se puede registrar (409): aquí sale en 0.
SELECT p.codigo_pry, q.numero_serie, e.codigo_expediente,
       (SELECT COUNT(*) FROM requisitos_entrada r
        WHERE r.expediente_id = e.id AND r.deleted_at IS NULL)
       + (SELECT COUNT(*) FROM validaciones v
          WHERE v.expediente_id = e.id AND v.deleted_at IS NULL) AS criterios_del_protocolo
FROM equipos q
JOIN expedientes_diseno e ON e.id = q.expediente_id AND e.deleted_at IS NULL
JOIN proyectos p ON p.id = q.proyecto_id AND p.deleted_at IS NULL
WHERE q.deleted_at IS NULL
  AND p.estado NOT IN ('cerrado', 'cancelado')
  AND NOT EXISTS (
    SELECT 1 FROM pruebas_fat f
    WHERE f.equipo_id = q.id AND f.deleted_at IS NULL AND f.resultado = 'conforme'
      AND f.id = (SELECT MAX(f2.id) FROM pruebas_fat f2
                  WHERE f2.equipo_id = q.id AND f2.deleted_at IS NULL))
ORDER BY p.codigo_pry, q.numero_serie;

-- 29) Fallas ya llevadas a diseño (Fase 4): desde la 7b la falla se evalúa
--     (causa y análisis) antes de ir a diseño, con el permiso evaluar_falla.
--     Estas no tienen evaluación y no se tocan; el auditor las muestra en D20.
--     Y quién podrá evaluar: usuarios activos con el cargo exacto (además del
--     Gerente General y el rol admin).
SELECT COUNT(*) AS fallas_llevadas_a_diseno
FROM reportes_servicio_tecnico
WHERE deleted_at IS NULL AND afecta_diseno = 1;

SELECT id, nombre, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo IN ('Jefe de Soporte Tecnico y mantenimiento', 'Jefe de I+D+i')
ORDER BY cargo, nombre;

-- 30) Requisiciones sin proyecto (Fase 7c): la migración 127 las vuelve
--     reposiciones de almacén con el centro de costo ALM. Las de proyecto quedan
--     de tipo "proyecto". Aquí, cuántas cambiarán y si alguna está abierta.
SELECT estado, COUNT(*) AS requisiciones_sin_proyecto
FROM requisiciones
WHERE deleted_at IS NULL AND proyecto_id IS NULL
GROUP BY estado
ORDER BY estado;

-- 31) Aprobación de OC por nivel (Fase 7c): el nivel inicial (desde $0) es del
--     Director Administrativo y Financiero, el mismo cargo del permiso anterior
--     aprobar_oc. OC por aprobar hoy (las aprobará ese cargo, el Gerente General
--     o el rol admin, siempre otra persona que quien la creó) y usuarios activos
--     con ese cargo.
SELECT estado, COUNT(*) AS ordenes
FROM ordenes_compra
WHERE deleted_at IS NULL AND aprobado_por IS NULL
GROUP BY estado
ORDER BY estado;

SELECT id, nombre, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo = 'Director Administrativo y Financiero'
ORDER BY nombre;

-- 32) Inspección al recibir (Fase 7c): ningún ítem nace con requiere_inspeccion
--     (lo marcan almacén o Calidad). Quién decidirá la cuarentena
--     (liberar_cuarentena) y quién administrará los centros de costo
--     (gestionar_centros_costo): usuarios activos con el cargo exacto.
SELECT id, nombre, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo IN ('Jefe Sistema Integrado De Gestion', 'Director Administrativo y Financiero')
ORDER BY cargo, nombre;

-- 33) Costo de las cotizaciones (Fase 7d): la migración 133 agrega el costo
--     unitario de cada ítem, vacío en todas las cotizaciones de antes. Las
--     abiertas no pasarán a aprobación ni se enviarán hasta tener el costo de
--     todos sus ítems: las que estén en aprobación se devuelven a borrador o se
--     corrigen con una nueva versión. Aquí, cuántas hay abiertas por estado.
SELECT estado, COUNT(*) AS cotizaciones_abiertas
FROM cotizaciones
WHERE deleted_at IS NULL AND estado IN ('borrador', 'revision', 'aprobacion')
GROUP BY estado
ORDER BY estado;

-- 34) Aprobación de cotizaciones por nivel (Fase 7d): el nivel inicial (desde
--     $0) es del Gerente Comercial, el mismo cargo del permiso anterior
--     aprobar_cotizacion. Usuarios activos con ese cargo.
SELECT id, nombre, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo = 'Gerente Comercial'
ORDER BY nombre;

-- 35) Integridad de la auditoría (Fase 7e): las migraciones 137 y 138 agregan
--     las columnas hash_anterior y hash, y el registro con el que empieza la
--     cadena. Los datos de los registros anteriores no cambian: en el primer
--     minuto se les pone su sello (unos 1.000 por segundo). Aquí, cuántos hay;
--     registros_de_auditoria debe dar 0, porque esa marca es solo del inicio.
SELECT COUNT(*) AS registros, MIN(creado_en) AS desde, MAX(creado_en) AS hasta,
  SUM(tabla = 'auditoria') AS registros_de_auditoria
FROM auditoria;

-- 36) Operarios (Fase 8a): desde la migración 139 los usuarios con cargo
--     "Operario de Planta" o "Técnico Mantenimiento y Ensamble" solo entran a
--     su página /operario (el resto del ERP les responde 403). Aquí, quiénes
--     son hoy, si tienen documento (para entrar con él; sin documento entran
--     con el correo) y cuántas actividades abiertas tienen a su cargo. El
--     documento no se muestra.
SELECT u.id, u.nombre, u.cargo, u.activo,
  (u.cedula IS NOT NULL AND u.cedula <> '') AS tiene_documento,
  (SELECT COUNT(*) FROM proyecto_actividades a
    WHERE a.responsable_id = u.id AND a.deleted_at IS NULL
      AND a.estado <> 'completada') AS actividades_abiertas
FROM usuarios u
WHERE u.deleted_at IS NULL
  AND u.cargo IN ('Operario de Planta', 'Técnico Mantenimiento y Ensamble')
ORDER BY u.cargo, u.nombre;

-- 37) Documento repetido al quitar puntos, espacios y guiones (Fase 8a): el
--     login por documento no entra si dos usuarios comparten el mismo. Debe
--     dar 0 filas; si no, se corrige el documento de uno en Usuarios.
SELECT COUNT(*) AS usuarios_con_el_mismo_documento
FROM usuarios
WHERE deleted_at IS NULL AND cedula IS NOT NULL AND cedula <> ''
GROUP BY REPLACE(REPLACE(REPLACE(UPPER(cedula), '.', ''), ' ', ''), '-', '')
HAVING COUNT(*) > 1;

-- 38) Quién crea operarios y asigna tareas (Fase 8a): Director de Operaciones
--     y Producción (crea, asigna en cualquier etapa y responde novedades) y
--     Jefe SIG (crea operarios y recibe las novedades de material no conforme
--     y seguridad). Usuarios activos con el cargo exacto.
SELECT id, nombre, cargo
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo IN ('Director de Operaciones y Producción', 'Jefe Sistema Integrado De Gestion')
ORDER BY cargo, nombre;

-- 39) Supervisores de producción (Fase 8a-2): los 4 cargos asignan, reasignan,
--     aplazan y responden novedades, y reciben sus avisos; con el Jefe SIG ven
--     el panel completo. Con el Coordinador de Talento Humano, también manejan
--     las ausencias (8a-3). Usuarios activos con el cargo exacto; si un cargo
--     no aparece, nadie cumple ese papel hasta crearlo o corregir el cargo.
SELECT cargo, COUNT(*) AS usuarios_activos
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND cargo IN ('Director de Operaciones y Producción', 'Jefe Produccion de Equipos',
    'Jefe de Produccion e Instalaciones', 'Jefe de Soporte Tecnico y mantenimiento',
    'Jefe Sistema Integrado De Gestion', 'Coordinador de Talento Humano')
GROUP BY cargo
ORDER BY cargo;

-- 40) Atrasos, ausencias y corrección de tiempos (Fase 8a-3): la migración 143
--     agrega 4 columnas a proyecto_actividades y las 144 a 146 crean las tablas
--     actividad_atrasos, ausencias y periodo_correcciones. Debe dar 0 filas: si
--     ya existe una columna o una tabla con ese nombre (creada a mano o por otra
--     aplicación), la migración la saltaría y la app fallaría al usarla.
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND ((table_name = 'proyecto_actividades'
        AND column_name IN ('suspendida_hasta', 'suspension_motivo', 'suspendida_por',
          'suspendida_en'))
    OR table_name IN ('actividad_atrasos', 'ausencias', 'periodo_correcciones'))
ORDER BY table_name, column_name;

-- 41) Mensajes de difusión (2026-12-30): las migraciones 147 y 148 crean las
--     tablas difusiones y difusion_destinatarios. Debe dar 0 filas (como en la
--     40: una tabla con ese nombre haría que la migración la saltara).
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('difusiones', 'difusion_destinatarios');

--     Quién podrá enviarlos: Calidad (Jefe SIG), Gerencia (Gerente General y el
--     rol admin) y los Directores. Usuarios activos con el cargo exacto; un
--     cargo que no aparece no podrá enviar hasta crearlo o corregirlo.
SELECT COALESCE(cargo, '(sin cargo)') AS cargo, rol, COUNT(*) AS usuarios_activos
FROM usuarios
WHERE deleted_at IS NULL AND activo = 1
  AND (rol = 'admin'
    OR cargo IN ('Jefe Sistema Integrado De Gestion', 'Gerente General',
      'Director Administrativo y Financiero', 'Director de Operaciones y Producción'))
GROUP BY cargo, rol
ORDER BY cargo, rol;
