const { z } = require("zod");
const { esquemaListado, filtroEstado } = require("./listados");
const { ESTADOS } = require("../dominio/estadoRequisicion");

const idOpcional = z.union([z.null(), z.coerce.number().int().positive()]).optional();
const cantidad = z.coerce.number().positive().multipleOf(0.01);
const fechaTexto = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD");

// Fase 2b: una línea es un ítem del inventario (inventario_item_id: la
// descripción y la unidad las pone el inventario), un servicio o compra no
// inventariable, o un material nuevo sin código (descripción y unidad a mano).
// Fase 2c: una línea de la BOM (bom_item_id) toma todo de la BOM; un material
// fuera de la BOM, en un proyecto con BOM, lleva motivo_fuera_bom.
const itemSchema = z
  .object({
    inventario_item_id: idOpcional,
    no_inventariable: z.boolean().optional().default(false),
    bom_item_id: idOpcional,
    descripcion: z.string().trim().optional().default(""),
    cantidad,
    unidad: z.string().trim().optional().default(""),
    motivo_fuera_bom: z.string().trim().max(255).optional().default(""),
  })
  .superRefine((item, ctx) => {
    const problema = (path, message) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (item.inventario_item_id && item.no_inventariable) {
      problema("no_inventariable", "Una línea del inventario no es un servicio.");
    }
    if (item.bom_item_id && item.no_inventariable) {
      problema("no_inventariable", "Una línea de la lista de materiales no es un servicio.");
    }
    if (!item.inventario_item_id && !item.bom_item_id) {
      if (!item.descripcion) problema("descripcion", "Describe la línea.");
      if (!item.unidad) problema("unidad", "Indica la unidad.");
    }
  });

const PROCEDENCIAS = ["nacional", "importacion", "almacen"];

// Sin proyecto es una reposición de almacén (la que propone el stock mínimo):
// hay que marcarla, para que olvidar el proyecto no la vuelva reposición.
const crearRequisicionSchema = z
  .object({
    // La columna admite 20 caracteres: más largo era un error 500.
    numero_requisicion: z.string().trim().min(1).max(20),
    proyecto_id: z.union([z.null(), z.coerce.number().int().positive()]).optional(),
    reposicion: z.boolean().optional().default(false),
    procedencia: z.enum(PROCEDENCIAS),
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
    if (datos.reposicion && datos.procedencia === "almacen") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["procedencia"],
        message: "Una reposición de almacén se compra: no puede salir del almacén.",
      });
    }
  });

const actualizarRequisicionSchema = z.object({
  procedencia: z.enum(PROCEDENCIAS).optional(),
  items: z.array(itemSchema).optional(),
});

const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
});

const listarRequisicionesQuerySchema = esquemaListado(filtroEstado(ESTADOS));

// Entrega desde almacén al proyecto de la requisición (Fase 2b).
const entregarSchema = z.object({
  fecha: fechaTexto.optional(),
  entregado_a_id: z.coerce.number().int().positive().optional(),
  entregado_a: z.string().trim().max(150).optional(),
  observaciones: z.string().trim().max(400).optional(),
  items: z
    .array(
      z.object({
        requisicion_item_id: z.coerce.number().int().positive(),
        cantidad: z.coerce.number().nonnegative().multipleOf(0.01),
      })
    )
    .min(1),
});

module.exports = {
  crearRequisicionSchema,
  actualizarRequisicionSchema,
  cambiarEstadoSchema,
  listarRequisicionesQuerySchema,
  entregarSchema,
};
