const express = require("express");
const { crearInventarioControlador } = require("../controladores/inventarioControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Almacén (FO-AM-001). Consulta cualquiera con sesión; registrar pide permiso
// (lo exige el servicio).
function crearInventarioRutas(pool) {
  const router = express.Router();
  const controlador = crearInventarioControlador(pool);

  router.get("/ubicaciones", controlador.ubicaciones);
  router.get("/items", envolverAsync(controlador.listarItems));
  router.post("/items", envolverAsync(controlador.crearItem));
  router.get("/items/:id", envolverAsync(controlador.obtenerItem));
  router.put("/items/:id", envolverAsync(controlador.actualizarItem));
  router.delete("/items/:id", envolverAsync(controlador.eliminarItem));
  router.post("/items/:id/movimientos", envolverAsync(controlador.registrarMovimiento));
  router.get("/movimientos", envolverAsync(controlador.listarMovimientos));
  router.get("/prestamos", envolverAsync(controlador.listarPrestamos));
  router.get("/por-recibir", envolverAsync(controlador.porRecibir));
  router.get("/por-entregar", envolverAsync(controlador.porEntregar));

  return router;
}

module.exports = { crearInventarioRutas };
