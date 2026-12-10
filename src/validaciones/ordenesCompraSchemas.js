const { z } = require("zod");
const { esquemaListado, filtroEstado } = require("./listados");
const { ESTADOS } = require("../dominio/estadoOrdenCompra");

const idOpcional = z.union([z.null(), z.coerce.number().int().positive()]).optional();
const porcentaje = z.coerce.number().min(0).max(100).optional().default(0);
const cantidad = z.coerce.number().positive().multipleOf(0.01);
const fechaTexto = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD");

// Fase 2b: cada línea va ligada a su línea de requisición (requisicion_item_id)
// o es un cargo adicional no inventariable (flete, transporte). "id" es la
// línea existente al editar: se actualiza en vez de reemplazarse.
const itemSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  requisicion_item_id: idOpcional,
  inventario_item_id: idOpcional,
  no_inventariable: z.boolean().optional().default(false),
  descripcion: z.string().trim().optional().default(""),
  cantidad,
  precio_unitario: z.coerce.number().nonnegative(),
  descuento_pct: porcentaje,
  iva_pct: porcentaje,
});

const crearOrdenCompraSchema = z.object({
  requisicion_id: z.coerce.number().int().positive(),
  proveedor_id: z.coerce.number().int().positive(),
  items: z.array(itemSchema).min(1),
});

const actualizarOrdenCompraSchema = z.object({
  proveedor_id: z.coerce.number().int().positive().optional(),
  items: z.array(itemSchema).optional(),
});

const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
});

const listarOrdenesCompraQuerySchema = esquemaListado(filtroEstado(ESTADOS));

// Recepción en almacén: la cantidad que llega de cada línea con código.
const recibirSchema = z.object({
  fecha: fechaTexto.optional(),
  documento_proveedor: z.string().trim().max(60).optional(),
  observaciones: z.string().trim().max(400).optional(),
  items: z
    .array(
      z.object({
        orden_compra_item_id: z.coerce.number().int().positive(),
        cantidad: z.coerce.number().nonnegative().multipleOf(0.01),
      })
    )
    .min(1),
});

module.exports = {
  crearOrdenCompraSchema,
  actualizarOrdenCompraSchema,
  cambiarEstadoSchema,
  listarOrdenesCompraQuerySchema,
  recibirSchema,
};
