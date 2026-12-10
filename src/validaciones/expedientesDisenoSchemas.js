const { z } = require("zod");
const { esquemaListado, filtroEstado, FILTRO_FALTANTES } = require("./listados");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");

const crearExpedienteSchema = z.object({
  proyecto_id: z.coerce.number().int().positive(),
  producto_nombre: z.string().min(1),
  // El expediente es del modelo (Fase 3a): obligatorio y sin repetir. El serial es de cada
  // equipo, en el registro de equipos: ya no va aquí.
  modelo: z.string().trim().min(1, "Escribe el modelo"),
  responsable_diseno_id: z.coerce.number().int().positive(),
});

// El modelo es obligatorio: al editar no se vacía.
const noVacio = z.string().trim().min(1, "No se puede dejar vacío").optional();

const actualizarExpedienteSchema = z.object({
  producto_nombre: z.string().min(1).optional(),
  modelo: noVacio,
  responsable_diseno_id: z.coerce.number().int().positive().optional(),
});

const cambiarEstadoSchema = z.object({
  estado: z.nativeEnum(ESTADOS),
});

const listarExpedientesQuerySchema = esquemaListado({
  ...filtroEstado(ESTADOS),
  ...FILTRO_FALTANTES,
});

module.exports = {
  crearExpedienteSchema,
  actualizarExpedienteSchema,
  cambiarEstadoSchema,
  listarExpedientesQuerySchema,
};
