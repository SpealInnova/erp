const { z } = require("zod");
const { CLAVES_ETAPAS } = require("../dominio/trazabilidadDiseno");

// Etapa revisada y fecha compromiso: FO-ID-001, Revisión (Fase 3b). Opcionales.
const crearRevisionSchema = z.object({
  fecha: z.string().optional(),
  etapa_revisada: z.enum(CLAVES_ETAPAS).optional(),
  hallazgos: z.string().optional(),
  acciones: z.string().optional(),
  responsable_id: z.coerce.number().int().positive(),
  fecha_compromiso: z.string().optional(),
  cierre: z.enum(["si", "no"]).optional(),
});

const actualizarRevisionSchema = crearRevisionSchema.partial();

module.exports = { crearRevisionSchema, actualizarRevisionSchema };
