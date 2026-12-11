const express = require("express");
const multer = require("multer");
const {
  crearArchivosAdjuntosControlador,
} = require("../controladores/archivosAdjuntosControlador");
const { envolverAsync } = require("../middlewares/envolverAsync");

const { LIMITE_EXPEDIENTE } = require("../dominio/archivosExpediente");

// El mayor límite (25 MB, expediente de diseño); el servicio aplica el de cada documento.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITE_EXPEDIENTE },
});

function crearArchivosAdjuntosRutas(pool) {
  const router = express.Router();
  const controlador = crearArchivosAdjuntosControlador(pool);

  router.post("/", upload.single("archivo"), envolverAsync(controlador.subir));
  router.get("/", envolverAsync(controlador.listar));
  router.delete("/:id", envolverAsync(controlador.eliminar));

  return router;
}

module.exports = { crearArchivosAdjuntosRutas };
