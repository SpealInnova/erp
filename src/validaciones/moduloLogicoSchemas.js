const { z } = require("zod");
const { SI_NO, RESULTADOS, CLAVES_PRUEBAS } = require("../dominio/moduloLogico");

const texto = (max) => z.string().trim().max(max).optional().nullable();
const opcion = (valores) =>
  z
    .union([z.enum(valores), z.literal("")])
    .optional()
    .nullable();

// Configuración del módulo lógico (Fase 6d, FO-ID-001). Todo opcional al guardar (se llena
// por partes); la liberación la pide completa (dominio/moduloLogico.js). Vacío = sin dato.
const moduloLogicoSchema = z
  .object({
    aplica: opcion(SI_NO),
    marca_modelo: texto(150),
    version_hardware: texto(100),
    version_software: texto(100),
    archivo_programa: texto(255),
    version_programa: texto(100),
    responsable_id: z
      .union([z.literal(""), z.coerce.number().int().positive()])
      .optional()
      .nullable(),
    fecha_carga: z
      .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD")])
      .optional()
      .nullable(),
    respaldo: opcion(SI_NO),
    respaldo_ubicacion: texto(255),
    control_acceso: opcion(SI_NO),
    control_acceso_metodo: texto(255),
    prueba_secuencia: opcion(SI_NO),
    prueba_registro: texto(255),
    resultado: opcion(RESULTADOS),
    // Pruebas de funciones (Fase 6e): solo las que llegan, cada función una vez.
    pruebas: z
      .array(
        z
          .object({
            funcion: z.enum(CLAVES_PRUEBAS),
            resultado_obtenido: texto(255),
            cumple: opcion(SI_NO),
          })
          .strict()
      )
      .max(CLAVES_PRUEBAS.length)
      .refine(
        (lista) => new Set(lista.map((p) => p.funcion)).size === lista.length,
        "Cada función va una sola vez"
      )
      .optional(),
  })
  .strict();

module.exports = { moduloLogicoSchema };
