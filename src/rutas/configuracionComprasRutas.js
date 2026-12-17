const express = require("express");
const {
  crearConfiguracionComprasControlador,
} = require("../controladores/configuracionComprasControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Fase 7c. /centros-costo: los consulta cualquiera con sesión; crear y editar,
// gestionar_centros_costo. /niveles-aprobacion: los consulta cualquiera con sesión;
// configurarlos, configurar_aprobaciones (solo admin y Gerente General).
function crearCentrosCostoRutas(pool) {
  const router = express.Router();
  const controlador = crearConfiguracionComprasControlador(pool);
  router.get("/", envolverAsync(controlador.listarCentros));
  router.post("/", envolverAsync(controlador.crearCentro));
  router.put("/:id", envolverAsync(controlador.actualizarCentro));
  return router;
}

function crearNivelesAprobacionRutas(pool) {
  const router = express.Router();
  const controlador = crearConfiguracionComprasControlador(pool);
  router.get("/", envolverAsync(controlador.listarNiveles));
  router.post("/", envolverAsync(controlador.crearNivel));
  router.put("/:id", envolverAsync(controlador.actualizarNivel));
  router.delete("/:id", envolverAsync(controlador.eliminarNivel));
  return router;
}

module.exports = { crearCentrosCostoRutas, crearNivelesAprobacionRutas };
