const { z } = require("zod");

const { TABLAS_EXPEDIENTE } = require("../dominio/archivosExpediente");

// Documentos que admiten evidencias. Para agregar uno: aquí, en
// VERIFICADORES_POR_TABLA (servicios/archivosAdjuntos) y en
// resolverProyectoYFase (servicios/proyectoCarpetasDrive). Los del expediente de diseño
// (Fase 6b) van a la carpeta del expediente y siguen dominio/archivosExpediente.js.
const TABLAS_PERMITIDAS = [
  "proyectos",
  "proyecto_actividades",
  "requisiciones",
  "ordenes_compra",
  "reportes_servicio_tecnico",
  "actas_entrega_equipos",
  "actas_cierre_satisfaccion",
  "pruebas_fat",
  ...TABLAS_EXPEDIENTE,
  // Fase 8a: archivos de referencia de la actividad (planos, fotos de cómo debe quedar) y
  // fotos de las novedades del operario.
  "actividad_instrucciones",
  "actividad_novedades",
];

const subirArchivoSchema = z.object({
  tabla: z.enum(TABLAS_PERMITIDAS),
  registro_id: z.coerce.number().int().positive(),
});

const listarArchivosQuerySchema = z.object({
  tabla: z.enum(TABLAS_PERMITIDAS),
  registro_id: z.coerce.number().int().positive(),
});

module.exports = { TABLAS_PERMITIDAS, subirArchivoSchema, listarArchivosQuerySchema };
