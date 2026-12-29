const { z } = require("zod");
const { ESTADOS } = require("../dominio/estadoProyecto");
const { CAUSAS_RETRASO } = require("../dominio/actividadesCriticas");

const FECHA_ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado: AAAA-MM-DD");

const crearActividadSchema = z.object({
  categoria: z.string().min(1),
  descripcion: z.string().min(1),
  responsable_id: z.coerce.number().int().positive().optional(),
  fase: z.nativeEnum(ESTADOS).optional(),
});

const actualizarActividadSchema = z
  .object({
    categoria: z.string().min(1).optional(),
    descripcion: z.string().min(1).optional(),
    // null quita el responsable ("— Sin asignar —").
    responsable_id: z.union([z.null(), z.coerce.number().int().positive()]).optional(),
    // "completada" se muestra como "Finalizado".
    estado: z.enum(["pendiente", "en_curso", "completada"]).optional(),
    prioridad: z.enum(["normal", "alta", "urgente"]).optional(),
    fecha_inicio: FECHA_ISO.optional(),
    fecha_fin: FECHA_ISO.optional(),
    // Fase 7a: marcarla o desmarcarla como crítica (con permiso) y, al finalizarla después de su
    // fecha de fin, la causa del retraso.
    es_critica: z.boolean().optional(),
    causa_retraso: z.enum(Object.keys(CAUSAS_RETRASO)).optional(),
    causa_retraso_detalle: z.string().trim().max(500).optional(),
    // Fase 8a: detalle técnico para el operario, tiempo estimado (minutos) y equipo (serial)
    // del proyecto. null los quita.
    instrucciones: z.union([z.null(), z.string().max(5000)]).optional(),
    tiempo_estimado_min: z.union([z.null(), z.coerce.number().int().min(1).max(60000)]).optional(),
    equipo_id: z.union([z.null(), z.coerce.number().int().positive()]).optional(),
  })
  .superRefine((datos, ctx) => {
    if (datos.fecha_inicio && datos.fecha_fin && datos.fecha_fin < datos.fecha_inicio) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fecha_fin"],
        message: "La fecha final no puede ser anterior a la fecha de inicio",
      });
    }
  });

// Aprobar o devolver una actividad crítica por aprobar (Fase 7a); devolver pide el motivo.
const decidirActividadSchema = z.object({
  aprobar: z.boolean(),
  motivo: z.string().trim().max(1000).optional(),
});

module.exports = { crearActividadSchema, actualizarActividadSchema, decidirActividadSchema };
