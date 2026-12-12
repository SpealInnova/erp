const { z } = require("zod");
const { CLAVES, RESPUESTAS } = require("../dominio/impactoCambio");

const texto = (max) => z.string().trim().max(max).optional().nullable();
// Vacío = sin dato.
const siNo = z
  .union([z.literal(""), z.enum(RESPUESTAS)])
  .optional()
  .nullable();

const respuestaSchema = z
  .object({
    pregunta: z.enum(CLAVES),
    respuesta: z.union([z.literal(""), z.enum(RESPUESTAS)]).nullable(),
    observaciones: texto(500),
  })
  .strict();

// Evaluación de impacto de un cambio (Fase 6c). Todo opcional: se guarda por partes; aprobar
// el cambio la exige completa (dominio/impactoCambio.js).
const impactoSchema = z
  .object({
    respuestas: z
      .array(respuestaSchema)
      .max(CLAVES.length)
      .refine(
        (lista) => new Set(lista.map((r) => r.pregunta)).size === lista.length,
        "Cada pregunta va una sola vez"
      )
      .optional(),
    documentos_afectados: texto(5000),
    riesgo_id: z
      .union([z.literal(""), z.coerce.number().int().positive()])
      .optional()
      .nullable(),
    requiere_verificacion: siNo,
    requiere_validacion: siNo,
    justificacion_tecnica: texto(5000),
    observaciones: texto(5000),
  })
  .strict();

module.exports = { impactoSchema };
