const gestionRiesgos = require("../servicios/gestionRiesgos");
const {
  planSchema,
  criterioParamsSchema,
  criterioSchema,
  resultadoSchema,
} = require("../validaciones/gestionRiesgosSchemas");

function crearGestionRiesgosControlador(pool) {
  const expedienteDe = (req) => Number(req.params.expedienteId);

  async function obtener(req, res) {
    res.status(200).json({ gestion: await gestionRiesgos.obtenerGestion(pool, expedienteDe(req)) });
  }

  async function guardarPlan(req, res) {
    const datos = planSchema.parse(req.body);
    const gestion = await gestionRiesgos.guardarPlan(
      pool,
      expedienteDe(req),
      datos,
      req.usuario.id
    );
    res.status(200).json({ gestion });
  }

  async function aprobarPlan(req, res) {
    const gestion = await gestionRiesgos.aprobarPlan(pool, expedienteDe(req), req.usuario.id);
    res.status(200).json({ gestion });
  }

  async function marcarCriterio(req, res) {
    const { criterio } = criterioParamsSchema.parse(req.params);
    const datos = criterioSchema.parse(req.body);
    const gestion = await gestionRiesgos.marcarCriterio(
      pool,
      expedienteDe(req),
      criterio,
      datos,
      req.usuario.id
    );
    res.status(200).json({ gestion });
  }

  async function fijarResultado(req, res) {
    const { resultado } = resultadoSchema.parse(req.body);
    const gestion = await gestionRiesgos.fijarResultado(
      pool,
      expedienteDe(req),
      resultado,
      req.usuario.id
    );
    res.status(200).json({ gestion });
  }

  return { obtener, guardarPlan, aprobarPlan, marcarCriterio, fijarResultado };
}

module.exports = { crearGestionRiesgosControlador };
