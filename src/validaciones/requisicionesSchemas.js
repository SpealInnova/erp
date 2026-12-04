const { z } = require("zod");
const { esquemaListado, filtroEstado } = require("./listados");
const { ESTADOS } = require("../dominio/estadoRequisicion");

const itemSchema = z.object({
  descripcion: z.string().min(1),
  cantidad: z.coerce.number().int().positive(),
  unidad: z.string().min(1),
});

// Sin proyecto es una reposición de almacén (la que propone el stock mínimo):
// hay que marcarla, para que olvidar el proyecto no la vuelva reposición.
const crearRequisicionSchema = z
  .object({
    numero_requisicion: z.string().min(1),
    proyecto_id: z.union([z.null(), z.coerce.number().int().positive()]).optional(),
    reposicion: z.boolean().optional().default(false),
    procedencia: z.enum(["nacional", "importacion", "almacen"]),
    items: z.array(itemSchema).min(1),
  })
  .superRefine((datos, ctx) => {
    if (datos.reposicion && datos.proyecto_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["proyecto_id"],
        message: "Una reposición de almacén no lleva proyecto.",
      });
    }
    if (!datos.reposicion && !datos.proyecto_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["proyecto_id"],
        message: "Elige el proyecto o marca la requisición como reposición de almacén.",
      });
    }
  });

const actualizarRequisicionSchema = z.object({
  procedencia: z.enum(["nacional", "importacion", "almacen"]).optional(),
  items: z.array(itemSchema).optional(),
});

const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
});

const listarRequisicionesQuerySchema = esquemaListado(filtroEstado(ESTADOS));

module.exports = {
  crearRequisicionSchema,
  actualizarRequisicionSchema,
  cambiarEstadoSchema,
  listarRequisicionesQuerySchema,
};
