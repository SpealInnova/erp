const express = require("express");
const { crearCambiosDisenoControlador } = require("../controladores/cambiosDisenoControlador");
const { crearImpactoCambioControlador } = require("../controladores/impactoCambioControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

function crearCambiosDisenoRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearCambiosDisenoControlador(pool);
  const impacto = crearImpactoCambioControlador(pool);

  router.post("/", envolverAsync(controlador.crear));
  router.get("/", envolverAsync(controlador.listar));
  router.get("/:id", envolverAsync(controlador.obtener));
  router.put("/:id", envolverAsync(controlador.actualizar));
  router.delete("/:id", envolverAsync(controlador.eliminar));
  // Evaluación de impacto del cambio (Fase 6c).
  router.get("/:id/impacto", envolverAsync(impacto.obtener));
  router.put("/:id/impacto", envolverAsync(impacto.guardar));

  return router;
}

module.exports = { crearCambiosDisenoRutas };
