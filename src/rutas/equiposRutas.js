const express = require("express");
const { crearEquiposControlador } = require("../controladores/equiposControlador");
const { crearProyectoModelosControlador } = require("../controladores/proyectoModelosControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Registro de equipos instalados. Aquí se registran los equipos históricos (sin expediente);
// los fabricados se registran en "Equipos a fabricar" del proyecto. De ambos se corrigen datos
// aquí, y a los fabricados se les registra la prueba FAT (POST /equipos/:id/fat).
function crearEquiposRutas(pool) {
  const router = express.Router();
  const controlador = crearEquiposControlador(pool);
  const modelos = crearProyectoModelosControlador(pool);

  router.get("/", envolverAsync(controlador.listar));
  router.get("/:id", envolverAsync(controlador.obtener));
  router.post("/", envolverAsync(controlador.crear));
  router.put("/:id", envolverAsync(controlador.actualizar));
  router.post("/:id/fat", envolverAsync(modelos.registrarFat));

  return router;
}

module.exports = { crearEquiposRutas };
