const express = require("express");
const { crearEquiposControlador } = require("../controladores/equiposControlador");
const { crearProyectoModelosControlador } = require("../controladores/proyectoModelosControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Registro de equipos instalados. Aquí se registran los equipos históricos (sin expediente);
// los fabricados se registran en "Equipos a fabricar" del proyecto. De ambos se corrigen datos
// aquí, y a los fabricados se les registra la prueba FAT (POST /equipos/:id/fat), criterio por
// criterio desde la Fase 7b (GET /equipos/:id/fat/protocolo).
function crearEquiposRutas(pool) {
  const router = express.Router();
  const controlador = crearEquiposControlador(pool);
  const modelos = crearProyectoModelosControlador(pool);

  router.get("/", envolverAsync(controlador.listar));
  router.get("/:id", envolverAsync(controlador.obtener));
  router.post("/", envolverAsync(controlador.crear));
  router.put("/:id", envolverAsync(controlador.actualizar));
  router.get("/:id/fat", envolverAsync(modelos.listarFat));
  router.get("/:id/fat/protocolo", envolverAsync(modelos.protocoloFat));
  router.post("/:id/fat", envolverAsync(modelos.registrarFat));

  return router;
}

module.exports = { crearEquiposRutas };
