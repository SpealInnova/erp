const { z } = require("zod");

// Parámetros comunes de las listas: página, tamaño (máximo 100, el que usan
// los selectores) y texto de búsqueda. Un texto vacío equivale a no buscar.
const vacioComoAusente = (valor) => (valor === "" ? undefined : valor);

const CAMPOS_LISTADO = {
  pagina: z.coerce.number().int().min(1).optional().default(1),
  tamanoPagina: z.coerce.number().int().min(1).max(100).optional().default(20),
  q: z.preprocess(vacioComoAusente, z.string().trim().max(100).optional()),
};

function esquemaListado(extra = {}) {
  return z.object({ ...CAMPOS_LISTADO, ...extra });
}

// Filtro opcional por estado, limitado a los valores del dominio.
function filtroEstado(ESTADOS) {
  return { estado: z.preprocess(vacioComoAusente, z.enum(Object.values(ESTADOS)).optional()) };
}

// Filtros de Clientes y Cotizaciones: solo los que tienen datos obligatorios
// por completar, y los de un cliente.
const FILTRO_FALTANTES = {
  faltantes: z
    .enum(["0", "1"])
    .optional()
    .transform((v) => v === "1"),
};
const FILTRO_CLIENTE = { cliente_id: z.coerce.number().int().positive().optional() };

module.exports = { esquemaListado, filtroEstado, FILTRO_FALTANTES, FILTRO_CLIENTE };
