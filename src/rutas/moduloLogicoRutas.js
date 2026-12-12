const express = require("express");
const { crearModuloLogicoControlador } = require("../controladores/moduloLogicoControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Configuración del módulo lógico del expediente (Fase 6d, FO-ID-001) y su aprobación por el
// Director de Operaciones y Producción (Fase 6e).
function crearModuloLogicoRutas(pool) {
  const router = express.Router({ mergeParams: true });
  const controlador = crearModuloLogicoControlador(pool);

  router.get("/", envolverAsync(controlador.obtener));
  router.put("/", envolverAsync(controlador.guardar));
  router.post("/aprobacion", envolverAsync(controlador.aprobar));

  return router;
}

module.exports = { crearModuloLogicoRutas };
