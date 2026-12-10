-- Documento con el que se completó una actividad de la plantilla (Fase 1 del
-- plan de desconexiones, aprobada el 2026-12-03). Las 7 actividades ligadas a
-- un documento se marcan solas cuando el documento existe; aquí queda cuál fue.
-- documento_tipo: cotizacion, expediente_diseno, requisicion, orden_compra,
-- acta_entrega o acta_cierre (ver src/dominio/requisitosDeFase.js).
-- Aditiva y opcional: las actividades que ya existen quedan sin documento.
ALTER TABLE proyecto_actividades
  ADD COLUMN IF NOT EXISTS documento_tipo VARCHAR(30) NULL AFTER origen,
  ADD COLUMN IF NOT EXISTS documento_id INT UNSIGNED NULL AFTER documento_tipo;
