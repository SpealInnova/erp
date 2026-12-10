const { z } = require("zod");
const { CLAVES_AREAS, CLAVES_METODOS } = require("../dominio/trazabilidadDiseno");

// Desde la Fase 3b el área y el método salen de las listas del FO-ID-001
// (dominio/trazabilidadDiseno.js); area_receptora queda solo como el texto anterior.
const crearTransferenciaSchema = z.object({
  elemento_transferido: z.string().min(1),
  area: z.enum(CLAVES_AREAS).optional(),
  metodo: z.enum(CLAVES_METODOS).optional(),
  responsable_id: z.coerce.number().int().positive(),
  fecha: z.string().optional(),
  cumple: z.enum(["si", "no"]).optional(),
});

const actualizarTransferenciaSchema = crearTransferenciaSchema.partial();

module.exports = { crearTransferenciaSchema, actualizarTransferenciaSchema };
