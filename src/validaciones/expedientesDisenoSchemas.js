const { z } = require("zod");
const { esquemaListado, filtroEstado, FILTRO_FALTANTES } = require("./listados");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const { CLAVES_SECCIONES } = require("../dominio/plantillaFoId001");

// Código del diseño (Fase 7b, FO-ID-001 Identificación): texto libre hasta que SPEAL entregue su
// esquema; letras, números y . _ / - (sin repetir: lo revisa el servicio). No se vacía.
const codigoDiseno = z
  .string()
  .trim()
  .min(1, "Escribe el código del diseño")
  .max(40, "Máximo 40 caracteres")
  .regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, "Usa letras, números, espacios y . _ / -")
  .optional();

const crearExpedienteSchema = z.object({
  proyecto_id: z.coerce.number().int().positive(),
  producto_nombre: z.string().min(1),
  // El expediente es del modelo (Fase 3a): obligatorio y sin repetir. El serial es de cada
  // equipo, en el registro de equipos: ya no va aquí.
  modelo: z.string().trim().min(1, "Escribe el modelo"),
  codigo_diseno: codigoDiseno,
  responsable_diseno_id: z.coerce.number().int().positive(),
  // FO-ID-001, Identificación (Fase 3b): opcionales; vacío = sin dato.
  capacidad_nominal: z.string().trim().max(100).optional(),
  tecnologia: z.string().trim().max(50).optional(),
});

// El modelo es obligatorio: al editar no se vacía.
const noVacio = z.string().trim().min(1, "No se puede dejar vacío").optional();

// Planificación (Fase 6d, FO-ID-001): se llena por partes; vacío = sin dato. La liberación
// la pide completa (dominio/liberacionExpediente.js).
const textoPlan = z.string().trim().max(5000).optional().nullable();
const planificacion = {
  responsable_planificacion_id: z
    .union([z.literal(""), z.coerce.number().int().positive()])
    .optional()
    .nullable(),
  fecha_inicio_documentacion: z
    .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD")])
    .optional()
    .nullable(),
  motivo_documentacion: textoPlan,
  etapas_aplicables: textoPlan,
  recursos_requeridos: textoPlan,
  criterios_aceptacion_generales: textoPlan,
};

const actualizarExpedienteSchema = z.object({
  producto_nombre: z.string().min(1).optional(),
  modelo: noVacio,
  codigo_diseno: codigoDiseno,
  responsable_diseno_id: z.coerce.number().int().positive().optional(),
  capacidad_nominal: z.string().trim().max(100).optional(),
  tecnologia: z.string().trim().max(50).optional(),
  ...planificacion,
});

// Aprobar con restricciones exige escribirlas (dominio/trazabilidadDiseno.js).
const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
  restricciones_liberacion: z.string().max(5000).optional(),
});

const listarExpedientesQuerySchema = esquemaListado({
  ...filtroEstado(ESTADOS),
  ...FILTRO_FALTANTES,
});

// "Cargar los del FO-ID-001" (Fase 6d): solo las secciones con plantilla.
const plantillaParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  seccion: z.enum(CLAVES_SECCIONES),
});

module.exports = {
  plantillaParamsSchema,
  crearExpedienteSchema,
  actualizarExpedienteSchema,
  cambiarEstadoSchema,
  listarExpedientesQuerySchema,
};
