const impactoCambio = require("../servicios/impactoCambio");
const { impactoSchema } = require("../validaciones/impactoCambioSchemas");

// Evaluación de impacto de un cambio de diseño (Fase 6c).
function crearImpactoCambioControlador(pool) {
  const ids = (req) => [Number(req.params.expedienteId), Number(req.params.id)];

  async function obtener(req, res) {
    res.status(200).json({ impacto: await impactoCambio.obtenerImpacto(pool, ...ids(req)) });
  }

  async function guardar(req, res) {
    const datos = impactoSchema.parse(req.body);
    const impacto = await impactoCambio.guardarImpacto(pool, ...ids(req), datos, req.usuario.id);
    res.status(200).json({ impacto });
  }

  return { obtener, guardar };
}

module.exports = { crearImpactoCambioControlador };
