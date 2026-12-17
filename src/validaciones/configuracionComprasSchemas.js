const { z } = require("zod");
const { DOCUMENTOS } = require("../dominio/nivelesAprobacion");

// Centros de costo (Fase 7c): código corto en mayúsculas y nombre.
const codigo = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[A-Za-z0-9._-]+$/, "Solo letras, números, punto, guion y guion bajo, sin espacios")
  .transform((v) => v.toUpperCase());
const nombre = z.string().trim().min(1).max(120);

const crearCentroCostoSchema = z.object({ codigo, nombre, activo: z.boolean().optional() });

const actualizarCentroCostoSchema = z
  .object({ codigo: codigo.optional(), nombre: nombre.optional(), activo: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, "No hay nada que cambiar");

const listarCentrosQuerySchema = z.object({
  activos: z
    .enum(["0", "1"])
    .optional()
    .transform((v) => v === "1"),
});

// Niveles de aprobación (Fase 7c): desde qué monto (total con IVA) y qué cargo aprueba.
const documento = z.enum(Object.values(DOCUMENTOS)).default(DOCUMENTOS.ORDEN_COMPRA);
const montoDesde = z.coerce.number().nonnegative().max(1e13).multipleOf(0.01);
const cargo = z.string().trim().min(1).max(100);
// Fase 7d: límites de los niveles de cotización (null = sin ese límite; "" también).
const limite = (min, max) =>
  z.preprocess(
    (v) => (v === "" ? null : v),
    z.coerce.number().min(min).max(max).multipleOf(0.01).nullable()
  );
const limites = {
  descuento_desde: limite(0, 100).optional(),
  margen_hasta: limite(-100, 100).optional(),
};

const crearNivelSchema = z.object({ documento, monto_desde: montoDesde, cargo, ...limites });

const actualizarNivelSchema = z
  .object({ monto_desde: montoDesde.optional(), cargo: cargo.optional(), ...limites })
  .refine((d) => Object.keys(d).length > 0, "No hay nada que cambiar");

const listarNivelesQuerySchema = z.object({ documento });

module.exports = {
  crearCentroCostoSchema,
  actualizarCentroCostoSchema,
  listarCentrosQuerySchema,
  crearNivelSchema,
  actualizarNivelSchema,
  listarNivelesQuerySchema,
};
