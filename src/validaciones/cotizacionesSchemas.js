const { z } = require("zod");
const { esquemaListado, filtroEstado, FILTRO_FALTANTES, FILTRO_CLIENTE } = require("./listados");
const { ESTADOS } = require("../dominio/estadoCotizacion");
const { TIPOS_REQUISITO } = require("../dominio/requisitosCotizacion");

const itemSchema = z.object({
  descripcion: z.string().min(1),
  cantidad: z.coerce.number().positive(),
  valor_unitario: z.coerce.number().nonnegative(),
  // Fase 7d: costo unitario estimado, sin IVA (null o "" = sin costo; pasar a aprobación lo pide).
  costo_unitario: z
    .preprocess((v) => (v === "" ? null : v), z.coerce.number().nonnegative().max(1e10).nullable())
    .optional()
    .default(null),
  descuento_porcentaje: z.coerce.number().min(0).max(100).optional().default(0),
  iva_porcentaje: z.coerce.number().min(0).max(100).optional().default(19),
});

// Fase 7d: requisitos del cliente (técnico, comercial o contractual). Se reemplazan completos.
const requisitoSchema = z.object({
  tipo: z.enum(TIPOS_REQUISITO),
  descripcion: z.string().trim().min(1).max(255),
});
const requisitosSchema = z.array(requisitoSchema).max(50);

const crearCotizacionSchema = z.object({
  cliente_id: z.coerce.number().int().positive(),
  // cotización adicional de un proyecto (Fase 4)
  proyecto_id: z.coerce.number().int().positive().optional(),
  asesor_comercial_id: z.coerce.number().int().positive(),
  fecha_validez: z.string().optional(),
  items: z.array(itemSchema).min(1),
  requisitos: requisitosSchema.optional(),
});

const actualizarCotizacionSchema = z.object({
  asesor_comercial_id: z.coerce.number().int().positive().optional(),
  fecha_validez: z.string().optional(),
  items: z.array(itemSchema).optional(),
  requisitos: requisitosSchema.optional(),
});

const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
});

const listarCotizacionesQuerySchema = esquemaListado({
  ...filtroEstado(ESTADOS),
  ...FILTRO_FALTANTES,
  ...FILTRO_CLIENTE,
});

module.exports = {
  crearCotizacionSchema,
  actualizarCotizacionSchema,
  cambiarEstadoSchema,
  listarCotizacionesQuerySchema,
};
