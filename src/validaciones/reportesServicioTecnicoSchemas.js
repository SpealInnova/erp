const { z } = require("zod");
const { esquemaListado } = require("./listados");
const { CLAVES_CAUSAS } = require("../dominio/evaluacionFalla");

const TIPOS_SERVICIO = [
  "instalacion",
  "inspeccion",
  "asistencia",
  "mantenimiento_preventivo",
  "mantenimiento_correctivo",
  "garantia",
  "validacion",
];

const crearReporteSchema = z.object({
  equipo_numero_serie: z.string().min(1),
  cliente_id: z.coerce.number().int().positive(),
  proyecto_id: z.coerce.number().int().positive().optional(),
  tipo_servicio: z.enum(TIPOS_SERVICIO),
  en_garantia: z.boolean().optional().default(false),
  // sin técnico, queda quien crea el reporte
  tecnico_responsable_id: z.coerce.number().int().positive().optional(),
  motivo: z.string().optional(),
  hallazgos: z.string().optional(),
  recomendaciones: z.string().optional(),
  // Desde la 7b "afecta el diseño" no se envía: sale de la evaluación de la falla.
  fecha_servicio: z.string().optional(),
  hora_inicio: z.string().optional(),
  hora_fin: z.string().optional(),
});

const actualizarReporteSchema = crearReporteSchema.partial();

const listarReportesQuerySchema = esquemaListado();

// Evaluación técnica de la falla (Fase 7b): causa y análisis.
const evaluarFallaSchema = z.object({
  causa_falla: z.enum(CLAVES_CAUSAS),
  analisis_falla: z.string().trim().min(1, "Escribe el análisis técnico").max(5000),
});

module.exports = {
  crearReporteSchema,
  actualizarReporteSchema,
  listarReportesQuerySchema,
  evaluarFallaSchema,
};
