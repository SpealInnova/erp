const { z } = require("zod");
const { esquemaListado, filtroEstado } = require("./listados");
const { ESTADOS } = require("../dominio/estadoRequisicion");
const { TIPOS, problemasCabecera } = require("../dominio/tiposRequisicion");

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

// Fase 7c: el tipo (proyecto, reposición, mantenimiento o administrativa) y su centro de
// costo; las reglas son de dominio/tiposRequisicion.js. Sin tipo se toma "proyecto", o
// "reposicion" con reposicion: true (antes de la 7c la reposición se marcaba así), para que
// olvidar el proyecto no la vuelva reposición.
const crearRequisicionSchema = z
  .object({
    // La columna admite 20 caracteres: más largo era un error 500.
    numero_requisicion: z.string().trim().min(1).max(20),
    tipo: z.enum(Object.values(TIPOS)).optional(),
    proyecto_id: z.union([z.null(), z.coerce.number().int().positive()]).optional(),
    centro_costo_id: idOpcional,
    reposicion: z.boolean().optional().default(false),
    procedencia: z.enum(PROCEDENCIAS),
    items: z.array(itemSchema).min(1),
  })
  .transform(({ reposicion, ...datos }, ctx) => {
    const tipo = datos.tipo || (reposicion ? TIPOS.REPOSICION : TIPOS.PROYECTO);
    if (reposicion && tipo !== TIPOS.REPOSICION) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tipo"],
        message: "Una requisición marcada como reposición es de tipo reposición.",
      });
    }
    problemasCabecera({ ...datos, tipo }).forEach(({ campo, mensaje }) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [campo], message: mensaje })
    );
    return { ...datos, tipo, proyecto_id: datos.proyecto_id || null };
  });

// El tipo y el proyecto no cambian; el centro de costo sí (en las que no son de proyecto).
const actualizarRequisicionSchema = z.object({
  procedencia: z.enum(PROCEDENCIAS).optional(),
  centro_costo_id: z.coerce.number().int().positive().optional(),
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
