const { z } = require("zod");
const { esquemaListado } = require("./listados");

// Cada ítem es un equipo del registro (equipo_id o numero_serie; la descripción, la marca y el
// modelo salen del equipo) o un ítem no serializado con su descripción (Fase 4).
const itemSchema = z
  .object({
    equipo_id: z.coerce.number().int().positive().optional(),
    no_serializado: z.boolean().optional().default(false),
    descripcion_equipo: z.string().optional(),
    cantidad: z.coerce.number().positive(),
    marca: z.string().optional(),
    modelo: z.string().optional(),
    numero_serie: z.string().optional(),
    cumple: z.enum(["si", "no"]),
  })
  .superRefine((item, ctx) => {
    if (item.no_serializado && !(item.descripcion_equipo || "").trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["descripcion_equipo"],
        message: "Escribe la descripción del ítem no serializado",
      });
    }
    if (!item.no_serializado && !item.equipo_id && !(item.numero_serie || "").trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["equipo_id"],
        message: "Elige el equipo del registro o marca el ítem como no serializado",
      });
    }
  });

const crearActaEntregaSchema = z.object({
  proyecto_id: z.coerce.number().int().positive(),
  cliente_id: z.coerce.number().int().positive(),
  numero_contrato_oc: z.string().optional(),
  objeto: z.string().min(1),
  lugar_entrega: z.string().optional(),
  receptor_nombre: z.string().min(1),
  receptor_identificacion: z.string().optional(),
  receptor_cargo: z.string().optional(),
  observaciones: z.string().optional(),
  fecha_elaboracion: z.string().optional(),
  items: z.array(itemSchema).min(1),
});

const actualizarActaEntregaSchema = z.object({
  proyecto_id: z.coerce.number().int().positive().optional(),
  cliente_id: z.coerce.number().int().positive().optional(),
  numero_contrato_oc: z.string().optional(),
  objeto: z.string().min(1).optional(),
  lugar_entrega: z.string().optional(),
  receptor_nombre: z.string().min(1).optional(),
  receptor_identificacion: z.string().optional(),
  receptor_cargo: z.string().optional(),
  observaciones: z.string().optional(),
  fecha_elaboracion: z.string().optional(),
  items: z.array(itemSchema).optional(),
});

const listarActasEntregaQuerySchema = esquemaListado();

module.exports = {
  crearActaEntregaSchema,
  actualizarActaEntregaSchema,
  listarActasEntregaQuerySchema,
};
