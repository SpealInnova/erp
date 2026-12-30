const express = require("express");
const { crearDifusionesControlador } = require("../controladores/difusionesControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Mensajes de difusión. /pendientes y /:id/entendido los usa cualquiera con sesión (también el
// operario, ver RUTAS_OPERARIO); lo demás pide enviar_difusiones (en el servicio).
function crearDifusionesRutas(pool) {
  const router = express.Router();
  const controlador = crearDifusionesControlador(pool);

  router.get("/pendientes", envolverAsync(controlador.pendientes));
  router.get("/cargos", envolverAsync(controlador.cargos));
  router.get("/", envolverAsync(controlador.listar));
  router.post("/", envolverAsync(controlador.crear));
  router.get("/:id", envolverAsync(controlador.obtener));
  router.post("/:id/entendido", envolverAsync(controlador.entendido));
  router.post("/:id/retiro", envolverAsync(controlador.retirar));

  return router;
}

module.exports = { crearDifusionesRutas };
