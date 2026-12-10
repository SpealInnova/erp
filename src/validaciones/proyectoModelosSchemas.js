const { z } = require("zod");
const { RESULTADOS_FAT } = require("../dominio/modelosProyecto");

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

const registrarFatSchema = z.object({
  fecha,
  resultado: z.enum(Object.values(RESULTADOS_FAT)),
  responsable_id: z.coerce.number().int().positive(),
  observaciones: z.string().trim().max(2000).optional(),
});

module.exports = {
  agregarModeloSchema,
  cambiarCantidadSchema,
  registrarEquipoSchema,
  registrarFatSchema,
};
