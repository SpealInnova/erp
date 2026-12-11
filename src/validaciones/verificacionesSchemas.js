const { z } = require("zod");

// Desde la Fase 3b la verificación se liga a un requisito de entrada del expediente por su
// id; el nombre (requisito_verificado) lo pone el servidor.
const crearVerificacionSchema = z.object({
  requisito_id: z.coerce.number().int().positive(),
  // Fase 6d (FO-ID-001, Verificación): la salida relacionada (opcional, de este expediente),
  // el responsable y la fecha.
  salida_id: z.coerce.number().int().positive().optional(),
  metodo: z.string().optional(),
  criterio: z.string().optional(),
  resultado: z.string().optional(),
  evidencia: z.string().optional(),
  responsable_id: z.coerce.number().int().positive().optional(),
  fecha: z.string().optional(),
});

const actualizarVerificacionSchema = crearVerificacionSchema.partial();

module.exports = { crearVerificacionSchema, actualizarVerificacionSchema };
