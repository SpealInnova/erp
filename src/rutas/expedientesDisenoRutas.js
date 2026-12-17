const express = require("express");
const {
  crearExpedientesDisenoControlador,
} = require("../controladores/expedientesDisenoControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

function crearExpedientesDisenoRutas(pool) {
  const router = express.Router();
  const controlador = crearExpedientesDisenoControlador(pool);

  router.post("/", envolverAsync(controlador.crear));
  router.get("/", envolverAsync(controlador.listar));
  router.get("/catalogos", envolverAsync(controlador.catalogos));
  router.get("/:id", envolverAsync(controlador.obtener));
  router.put("/:id", envolverAsync(controlador.actualizar));
  router.patch("/:id/estado", envolverAsync(controlador.cambiarEstado));
  // "Cargar los del FO-ID-001" en una sección vacía (Fase 6d).
  router.post("/:id/plantilla/:seccion", envolverAsync(controlador.cargarPlantilla));
  // "Cargar los de la cotización" (Fase 7d): los requisitos técnicos del cliente.
  router.get("/:id/requisitos-cotizacion", envolverAsync(controlador.requisitosCotizacion));
  router.post("/:id/requisitos-cotizacion", envolverAsync(controlador.cargarRequisitosCotizacion));
  router.delete("/:id", envolverAsync(controlador.eliminar));

  return router;
}

module.exports = { crearExpedientesDisenoRutas };
