const { z } = require("zod");
const {
  ETAPAS_CUBIERTAS,
  METODOS_ANALISIS,
  RESULTADOS,
  CRITERIOS,
} = require("../dominio/gestionRiesgos");

const claves = (lista) => lista.map((x) => x.clave);
const texto = (max) => z.string().trim().max(max).optional().nullable();
const fecha = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD"), z.literal("")])
  .optional()
  .nullable();

// Plan de gestión de riesgos (FO-ID-009). Todo opcional al guardar (se llena por partes);
// aprobarlo exige los datos completos (dominio/gestionRiesgos.js). Vacío = sin dato.
const planSchema = z
  .object({
    uso_previsto: texto(5000),
    mal_uso_previsible: texto(5000),
    responsable_id: z.coerce.number().int().positive().optional().nullable(),
    fecha_elaboracion: fecha,
    equipo_participante: texto(500),
    etapas_cubiertas: z
      .array(z.enum(claves(ETAPAS_CUBIERTAS)))
      .max(6)
      .optional(),
    metodo_analisis: z
      .union([z.enum(claves(METODOS_ANALISIS)), z.literal("")])
      .optional()
      .nullable(),
    metodo_otro: texto(100),
    criterios_aceptabilidad: texto(5000),
    criterio_residual_global: texto(5000),
    fuentes_posproduccion: texto(5000),
    registros_requeridos: texto(5000),
  })
  .strict();

// Criterio del FO-ID-010 que se marca a mano: "sí" con evidencia, "no" o "no aplica" (solo
// donde se admite; lo revisa el dominio).
const criterioParamsSchema = z.object({ criterio: z.enum(claves(CRITERIOS)) });
const criterioSchema = z
  .object({
    cumple: z.enum(["si", "no", "no_aplica"]).nullable(),
    evidencia: texto(255),
  })
  .strict();

// Resultado de la lista (FO-ID-010); null lo borra.
const resultadoSchema = z.object({ resultado: z.enum(claves(RESULTADOS)).nullable() }).strict();

module.exports = { planSchema, criterioParamsSchema, criterioSchema, resultadoSchema };
