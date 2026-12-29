-- Fase 8a (tareas de producción de los operarios), aprobada por el usuario el 2026-12-28.
-- instrucciones: el detalle técnico que el operario ve en su tarea.
-- tiempo_estimado_min: el tiempo previsto, frente al trabajado (actividad_periodos_trabajo).
-- equipo_id: el equipo (serial) al que corresponde la tarea, opcional, cuando el proyecto
-- lleva varios. Aditiva y reintentable.
ALTER TABLE proyecto_actividades
  ADD COLUMN IF NOT EXISTS instrucciones TEXT NULL AFTER descripcion,
  ADD COLUMN IF NOT EXISTS tiempo_estimado_min SMALLINT UNSIGNED NULL AFTER instrucciones,
  ADD COLUMN IF NOT EXISTS equipo_id INT UNSIGNED NULL AFTER tiempo_estimado_min,
  ADD CONSTRAINT fk_proyecto_actividades_equipo
    FOREIGN KEY IF NOT EXISTS (equipo_id) REFERENCES equipos(id);
