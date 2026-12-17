const express = require("express");
const multer = require("multer");
const { crearInventarioControlador } = require("../controladores/inventarioControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

// Almacén (FO-AM-001). Consulta cualquiera con sesión; registrar pide permiso
// (lo exige el servicio).

// Carga inicial: un Excel de hasta 5 MB, en memoria (no se guarda en disco).
const subirExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single("archivo");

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
  router.get("/cuarentena", envolverAsync(controlador.listarCuarentena));
  router.get("/cuarentena/:id", envolverAsync(controlador.obtenerCuarentena));
  router.post("/cuarentena/:id/decision", envolverAsync(controlador.decidirCuarentena));
  router.post("/carga-inicial/revision", subirExcel, envolverAsync(controlador.revisarCarga));
  router.post("/carga-inicial", subirExcel, envolverAsync(controlador.cargarInicial));

  return router;
}

module.exports = { crearInventarioRutas };
