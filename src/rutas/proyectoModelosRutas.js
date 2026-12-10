const express = require("express");
const { crearProyectoModelosControlador } = require("../controladores/proyectoModelosControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// /proyectos/:proyectoId/modelos ("Equipos a fabricar", Fase 3a).
function crearProyectoModelosRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearProyectoModelosControlador(pool);

  router.get("/", envolverAsync(controlador.listar));
  router.post("/", envolverAsync(controlador.agregar));
  router.put("/:id", envolverAsync(controlador.cambiarCantidad));
  router.delete("/:id", envolverAsync(controlador.quitar));
  router.post("/:id/equipos", envolverAsync(controlador.registrarEquipo));

  return router;
}

module.exports = { crearProyectoModelosRutas };
