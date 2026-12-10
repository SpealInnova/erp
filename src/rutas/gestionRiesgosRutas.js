const express = require("express");
const { crearGestionRiesgosControlador } = require("../controladores/gestionRiesgosControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Gestión de riesgos del expediente (Fase 6a): plan FO-ID-009, lista FO-ID-010 y resultado.
function crearGestionRiesgosRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearGestionRiesgosControlador(pool);

  router.get("/", envolverAsync(controlador.obtener));
  router.put("/plan", envolverAsync(controlador.guardarPlan));
  router.post("/plan/aprobacion", envolverAsync(controlador.aprobarPlan));
  router.put("/criterios/:criterio", envolverAsync(controlador.marcarCriterio));
  router.put("/resultado", envolverAsync(controlador.fijarResultado));

  return router;
}

module.exports = { crearGestionRiesgosRutas };
