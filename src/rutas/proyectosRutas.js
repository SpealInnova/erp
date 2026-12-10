const express = require("express");
const { crearProyectosControlador } = require("../controladores/proyectosControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

function crearProyectosRutas(pool) {
  const router = express.Router();
  const controlador = crearProyectosControlador(pool);

  router.post("/", envolverAsync(controlador.crear));
  router.get("/", envolverAsync(controlador.listar));
  router.get("/:id", envolverAsync(controlador.obtener));
  router.put("/:id", envolverAsync(controlador.actualizar));
  router.post("/:id/versiones", envolverAsync(controlador.crearVersion));
  router.patch("/:id/estado", envolverAsync(controlador.cambiarEstado));
  // Siguiente fase, lo que le falta y a cuáles se puede devolver (requisitosDeFase.js)
  router.get("/:id/fase", envolverAsync(controlador.obtenerFase));
  router.delete("/:id", envolverAsync(controlador.eliminar));

  return router;
}

module.exports = { crearProyectosRutas };
