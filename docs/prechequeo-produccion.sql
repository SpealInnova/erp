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
