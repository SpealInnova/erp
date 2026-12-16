const { z } = require("zod");
const { ORIGENES, CUMPLE } = require("../dominio/fatCriterios");

// Modelos del proyecto, equipos fabricados y FAT por equipo (Fase 3a).
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha con formato AAAA-MM-DD");
const cantidad = z.coerce.number().int().min(1, "Al menos 1 equipo").max(999);

const agregarModeloSchema = z.object({
  expediente_id: z.coerce.number().int().positive(),
  cantidad: cantidad.default(1),
});

const cambiarCantidadSchema = z.object({ cantidad });

const registrarEquipoSchema = z.object({
  numero_serie: z.string().trim().min(1, "Escribe el número de serie").max(60),
  fecha_fabricacion: fecha.optional(),
});

// Fase 7b: la FAT se registra criterio por criterio (el protocolo de GET
// /equipos/:id/fat/protocolo) y el resultado lo calcula el ERP; ya no se envía.
const criterioFatSchema = z.object({
  origen: z.enum(Object.values(ORIGENES)),
  origen_id: z.coerce.number().int().positive(),
  valor_medido: z.string().trim().max(255).optional().nullable(),
  cumple: z.enum(Object.values(CUMPLE)),
  observaciones: z.string().trim().max(500).optional().nullable(),
});

const registrarFatSchema = z.object({
  fecha,
  responsable_id: z.coerce.number().int().positive(),
  observaciones: z.string().trim().max(2000).optional(),
  criterios: z.array(criterioFatSchema).min(1, "Registra los criterios del protocolo FAT").max(500),
});

module.exports = {
  agregarModeloSchema,
  cambiarCantidadSchema,
  registrarEquipoSchema,
  registrarFatSchema,
};
