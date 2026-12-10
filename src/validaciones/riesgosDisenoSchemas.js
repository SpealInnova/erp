const { z } = require("zod");

const crearRiesgoSchema = z.object({
  peligro: z.string().min(1),
  situacion_peligrosa: z.string().optional(),
  dano_potencial: z.string().optional(),
  severidad: z.string().optional(),
  probabilidad: z.string().optional(),
  control: z.string().optional(),
  // Fase 6a (FO-ID-001, Riesgos; FO-ID-010): cómo se verificó el control y si el riesgo que
  // queda es aceptable.
  verificacion_control: z.string().max(255).optional(),
  aceptable: z.enum(["si", "no"]).optional(),
  responsable_id: z.coerce.number().int().positive(),
});

const actualizarRiesgoSchema = crearRiesgoSchema.partial();

module.exports = { crearRiesgoSchema, actualizarRiesgoSchema };
