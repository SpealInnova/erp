const { z } = require("zod");
const { CARGOS_OPERARIOS } = require("../dominio/operarios");
const { TIPOS_NOVEDAD } = require("../dominio/novedadesActividad");
const { CAUSAS_RETRASO } = require("../dominio/actividadesCriticas");
const { ACCIONES_ATRASO, ACCIONES_TAREA } = require("../dominio/decisionesTarea");
const { TIPOS_AUSENCIA, ESTADOS_AUSENCIA } = require("../dominio/ausencias");

// Producción › Operarios (Fase 8a): el cargo solo puede ser de operario.
const datosOperario = {
  nombre: z.string().trim().min(1).max(150),
  correo: z.string().trim().email().max(150),
  cedula: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z.\-\s]{3,20}$/, "Escribe el documento sin otros símbolos"),
  cargo: z.enum(CARGOS_OPERARIOS),
};

const crearOperarioSchema = z.object(datosOperario).strict();

const actualizarOperarioSchema = z
  .object({ ...datosOperario, activo: z.boolean() })
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: "No hay cambios" });

// Lo que manda el celular con cada registro (Fase 8a): el código que genera (para no duplicarlo
// si llega dos veces), la hora en que el operario tocó el botón y si fue sin conexión.
const registroCelular = {
  id_cliente: z.string().uuid().optional(),
  registrado_en: z.string().datetime({ offset: true }).optional(),
  sin_conexion: z.boolean().optional(),
};

const misTareasQuerySchema = z.object({
  periodo: z.enum(["hoy", "semana", "todas"]).default("todas"),
});

const registroTareaSchema = z.object(registroCelular).strict();

const finalizarTareaSchema = z
  .object({
    ...registroCelular,
    causa_retraso: z.enum(Object.keys(CAUSAS_RETRASO)).optional(),
    causa_retraso_detalle: z.string().trim().max(500).optional(),
  })
  .strict();

const novedadSchema = z
  .object({
    id_cliente: registroCelular.id_cliente,
    registrada_en: registroCelular.registrado_en,
    sin_conexion: registroCelular.sin_conexion,
    tipo: z.enum(Object.keys(TIPOS_NOVEDAD)),
    descripcion: z.string().trim().min(1, "Describe la novedad").max(1000),
    detiene: z.boolean().default(false),
  })
  .strict();

// Campos del formulario multipart de la foto (llegan como texto).
const fotoSchema = z.object({
  id_cliente: registroCelular.id_cliente,
  novedad_id: z.coerce.number().int().positive().optional(),
});

const novedadesQuerySchema = z.object({
  estado: z.enum(["abiertas", "atendidas", "todas"]).default("abiertas"),
  proyecto_id: z.coerce.number().int().positive().optional(),
  usuario_id: z.coerce.number().int().positive().optional(),
  tipo: z.enum(Object.keys(TIPOS_NOVEDAD)).optional(),
});

// Panel de Producción: indicadores de la semana o del mes.
const tableroQuerySchema = z.object({
  periodo: z.enum(["semana", "mes"]).default("semana"),
});

const responderNovedadSchema = z
  .object({ respuesta: z.string().trim().min(1, "Escribe la respuesta").max(1000) })
  .strict();

// --- Fase 8a-3: atrasos, decisiones, ausencias y correcciones de tiempo ---
// Las reglas (largos mínimos, fechas desde hoy, etc.) las valida el dominio y responde 400 con
// la lista de problemas; aquí solo la forma.
const fechaDia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa una fecha AAAA-MM-DD");
const instante = z.string().datetime({ offset: true });
const textoLargo = z.string().trim().max(1000);

const atrasoSchema = z
  .object({
    ...registroCelular,
    causa: z.enum(Object.keys(CAUSAS_RETRASO)),
    fecha_fin_propuesta: fechaDia,
    justificacion: textoLargo,
  })
  .strict();

const datosDecision = {
  fecha_fin: fechaDia.optional(),
  responsable_id: z.coerce.number().int().positive().optional(),
  suspendida_hasta: fechaDia.optional(),
  respuesta: textoLargo.optional(),
};

const decisionAtrasoSchema = z
  .object({ accion: z.enum(ACCIONES_ATRASO), ...datosDecision })
  .strict();

const decisionTareaSchema = z.object({ accion: z.enum(ACCIONES_TAREA), ...datosDecision }).strict();

const correccionSchema = z
  .object({
    id_cliente: registroCelular.id_cliente,
    inicio: instante,
    fin: instante,
    justificacion: textoLargo,
  })
  .strict();

const decisionSolicitudSchema = z
  .object({ aprobar: z.boolean(), respuesta: textoLargo.optional() })
  .strict();

const datosAusencia = {
  tipo: z.enum(Object.keys(TIPOS_AUSENCIA)),
  desde: instante,
  hasta: instante,
  justificacion: textoLargo,
};

const solicitudAusenciaSchema = z.object({ ...registroCelular, ...datosAusencia }).strict();

const registroAusenciaSchema = z
  .object({ usuario_id: z.coerce.number().int().positive(), ...datosAusencia })
  .strict();

const anulacionAusenciaSchema = z.object({ respuesta: textoLargo.optional() }).strict();

const ausenciasQuerySchema = z.object({
  estado: z.enum(["todas", ...Object.keys(ESTADOS_AUSENCIA)]).default("todas"),
  usuario_id: z.coerce.number().int().positive().optional(),
  desde: fechaDia.optional(),
  hasta: fechaDia.optional(),
});

const solicitudesQuerySchema = z.object({
  estado: z.enum(["pendientes", "decididas", "todas"]).default("pendientes"),
  usuario_id: z.coerce.number().int().positive().optional(),
});

const soporteSchema = z.object({ id_cliente: registroCelular.id_cliente });

const fueraDeJornadaQuerySchema = z.object({
  mes: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Usa el mes AAAA-MM")
    .optional(),
});

module.exports = {
  atrasoSchema,
  decisionAtrasoSchema,
  decisionTareaSchema,
  correccionSchema,
  decisionSolicitudSchema,
  solicitudAusenciaSchema,
  registroAusenciaSchema,
  anulacionAusenciaSchema,
  ausenciasQuerySchema,
  solicitudesQuerySchema,
  soporteSchema,
  fueraDeJornadaQuerySchema,
  crearOperarioSchema,
  actualizarOperarioSchema,
  misTareasQuerySchema,
  registroTareaSchema,
  finalizarTareaSchema,
  novedadSchema,
  fotoSchema,
  novedadesQuerySchema,
  responderNovedadSchema,
  tableroQuerySchema,
};
