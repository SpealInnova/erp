const { z } = require("zod");
const { PERIODOS_TRABAJO } = require("../dominio/trabajo");

// "Actividades pendientes" por páginas (GET /actividades/pendientes). Máximo 200 por
// página: la ventana de avisos pide una sola página grande para sus listas.
const listarPendientesQuerySchema = z.object({
  pagina: z.coerce.number().int().min(1).optional().default(1),
  tamanoPagina: z.coerce.number().int().min(1).max(200).optional().default(50),
  periodo: z.enum(PERIODOS_TRABAJO).optional().default("todas"),
});

module.exports = { listarPendientesQuerySchema };
