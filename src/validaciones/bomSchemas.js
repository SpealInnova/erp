const { z } = require("zod");

const idOpcional = z.union([z.null(), z.coerce.number().int().positive()]).optional();

// Una línea de la BOM: un ítem del inventario (descripción y unidad las pone el
// inventario) o un material nuevo (descripción y unidad a mano). Con el
// expediente liberado, cambio_id es el cambio de diseño aprobado (Fase 2c).
const lineaBomSchema = z
  .object({
    inventario_item_id: idOpcional,
    descripcion: z.string().trim().max(255).optional().default(""),
    unidad: z.string().trim().max(30).optional().default(""),
    cantidad: z.coerce.number().positive().multipleOf(0.01),
    observaciones: z.string().trim().max(255).optional().default(""),
    cambio_id: idOpcional,
  })
  .superRefine((linea, ctx) => {
    const problema = (path, message) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (!linea.inventario_item_id) {
      if (!linea.descripcion) problema("descripcion", "Describe el material nuevo.");
      if (!linea.unidad) problema("unidad", "Indica la unidad.");
    }
  });

const eliminarLineaBomSchema = z.object({ cambio_id: idOpcional });

module.exports = { lineaBomSchema, eliminarLineaBomSchema };
