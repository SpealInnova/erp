const { z } = require("zod");
const { esquemaListado, filtroEstado, FILTRO_FALTANTES } = require("./listados");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");

const crearExpedienteSchema = z.object({
  proyecto_id: z.coerce.number().int().positive(),
  producto_nombre: z.string().min(1),
  modelo: z.string().optional(),
  numero_serie: z.string().optional(),
  responsable_diseno_id: z.coerce.number().int().positive(),
});

// Modelo y número de serie son obligatorios para liberar: al editar no se vacían.
const noVacio = z.string().trim().min(1, "No se puede dejar vacío").optional();

const actualizarExpedienteSchema = z.object({
  producto_nombre: z.string().min(1).optional(),
  modelo: noVacio,
  numero_serie: noVacio,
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
