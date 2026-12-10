const { z } = require("zod");

// Desde la Fase 3b la verificación se liga a un requisito de entrada del expediente por su
// id; el nombre (requisito_verificado) lo pone el servidor.
const crearVerificacionSchema = z.object({
  requisito_id: z.coerce.number().int().positive(),
  metodo: z.string().optional(),
  criterio: z.string().optional(),
  resultado: z.string().optional(),
  evidencia: z.string().optional(),
});

const actualizarVerificacionSchema = crearVerificacionSchema.partial();

module.exports = { crearVerificacionSchema, actualizarVerificacionSchema };
