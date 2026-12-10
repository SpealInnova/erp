const express = require("express");
const { crearBomControlador } = require("../controladores/bomControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// /expedientes-diseno/:expedienteId/bom (Fase 2c).
function crearBomExpedienteRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearBomControlador(pool);

  router.get("/", envolverAsync(controlador.listar));
  router.post("/", envolverAsync(controlador.crear));
  router.put("/:id", envolverAsync(controlador.actualizar));
  router.delete("/:id", envolverAsync(controlador.eliminar));

  return router;
}

// /proyectos/:proyectoId/bom: lo que el proyecto puede pedir en una requisición.
function crearBomProyectoRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearBomControlador(pool);

  router.get("/", envolverAsync(controlador.deProyecto));

  return router;
}

module.exports = { crearBomExpedienteRutas, crearBomProyectoRutas };
