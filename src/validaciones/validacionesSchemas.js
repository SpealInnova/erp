const { z } = require("zod");

const crearValidacionSchema = z.object({
  aspecto_validado: z.string().min(1),
  metodo: z.string().optional(),
  condicion_prueba: z.string().optional(),
  // Fase 6d (FO-ID-001, Validación).
  criterio_aceptacion: z.string().max(255).optional(),
  resultado: z.string().optional(),
  evidencia: z.string().max(255).optional(),
  responsable_id: z.coerce.number().int().positive().optional(),
  fecha: z.string().optional(),
});

const actualizarValidacionSchema = crearValidacionSchema.partial();

module.exports = { crearValidacionSchema, actualizarValidacionSchema };
