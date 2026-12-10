const express = require("express");
const {
  crearProyectoCotizacionesControlador,
} = require("../controladores/proyectoCotizacionesControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// /proyectos/:proyectoId/cotizaciones (Fase 4): las cotizaciones del proyecto y su presupuesto.
function crearProyectoCotizacionesRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearProyectoCotizacionesControlador(pool);

  router.get("/", envolverAsync(controlador.listar));
  router.post("/", envolverAsync(controlador.ligar));
  // "Usar el valor de las cotizaciones" (presupuesto por revisar)
  router.post("/presupuesto", envolverAsync(controlador.recalcularPresupuesto));
  router.delete("/:cotizacionId", envolverAsync(controlador.quitar));

  return router;
}

module.exports = { crearProyectoCotizacionesRutas };
