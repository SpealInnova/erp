const { z } = require("zod");
const { esquemaListado, filtroEstado, FILTRO_CLIENTE } = require("./listados");
const { ESTADOS } = require("../dominio/estadoProyecto");

const crearProyectoSchema = z.object({
  cliente_id: z.coerce.number().int().positive(),
  responsable_id: z.coerce.number().int().positive(),
  nombre_proyecto: z.string().min(1),
  linea_negocio: z.string().optional(),
  cotizacion_id: z.coerce.number().int().positive().optional(),
  presupuesto_estimado: z.coerce.number().nonnegative().optional(),
});

const actualizarProyectoSchema = z.object({
  codigo_pry: z
    .string()
    .regex(/^PRY-\d{4}-\d{3}$/, "Formato esperado: PRY-AAAA-NNN")
    .optional(),
  nombre_proyecto: z.string().min(1).optional(),
  linea_negocio: z.string().optional(),
  responsable_id: z.coerce.number().int().positive().optional(),
  cotizacion_id: z.coerce.number().int().positive().optional(),
  presupuesto_estimado: z.coerce.number().nonnegative().optional(),
});

const eliminarProyectoSchema = z.object({
  password: z.string().min(1),
  justificacion: z.string().min(1),
});

const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
  observacion: z.string().min(1).optional(),
});

// activos=1: solo los que no están cerrados ni cancelados (selectores de los
// formularios); incluir: el proyecto actual del documento que se edita, que
// vuelve aunque ya no esté activo.
const listarProyectosQuerySchema = esquemaListado({
  ...filtroEstado(ESTADOS),
  ...FILTRO_CLIENTE,
  activos: z
    .enum(["0", "1"])
    .optional()
    .transform((v) => v === "1"),
  incluir: z.coerce.number().int().positive().optional(),
});

module.exports = {
  crearProyectoSchema,
  actualizarProyectoSchema,
  eliminarProyectoSchema,
  cambiarEstadoSchema,
  listarProyectosQuerySchema,
};
