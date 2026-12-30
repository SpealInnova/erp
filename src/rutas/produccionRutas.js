const express = require("express");
const multer = require("multer");
const { envolverAsync } = require("../middlewares/envolverAsync");
const operarios = require("../servicios/operarios");
const produccionOperario = require("../servicios/produccionOperario");
const novedades = require("../servicios/novedades");
const tableroProduccion = require("../servicios/tableroProduccion");
const { LIMITE_EXPEDIENTE } = require("../dominio/archivosExpediente");
const { ErrorArchivoRequerido } = require("../dominio/erroresArchivosAdjuntos");
const {
  crearOperarioSchema,
  actualizarOperarioSchema,
  misTareasQuerySchema,
  registroTareaSchema,
  finalizarTareaSchema,
  novedadSchema,
  fotoSchema,
  novedadesQuerySchema,
  responderNovedadSchema,
  tableroQuerySchema,
} = require("../validaciones/produccionSchemas");

// El servicio aplica el límite de la tabla (10 MB para fotos); multer, el mayor del ERP.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITE_EXPEDIENTE },
});

const ID = "(\\d+)";

// Módulo Producción (Fase 8a). Los operarios solo llegan a /produccion/mis-tareas
// (middlewares/restringirPerfil.js); lo demás es de Producción y Calidad.
function crearProduccionRutas(pool) {
  const router = express.Router();

  // --- Mis tareas (el operario) ---
  router.get(
    "/mis-tareas",
    envolverAsync(async (req, res) => {
      const { periodo } = misTareasQuerySchema.parse(req.query);
      const tareas = await produccionOperario.listarMisTareas(pool, req.usuario.id, { periodo });
      res.status(200).json({ tareas });
    })
  );
  router.get(
    `/mis-tareas/:id${ID}`,
    envolverAsync(async (req, res) => {
      const tarea = await produccionOperario.obtenerMiTarea(
        pool,
        Number(req.params.id),
        req.usuario.id
      );
      res.status(200).json({ tarea });
    })
  );
  router.post(
    `/mis-tareas/:id${ID}/iniciar`,
    envolverAsync(async (req, res) => {
      const datos = registroTareaSchema.parse(req.body || {});
      const tarea = await produccionOperario.iniciar(
        pool,
        Number(req.params.id),
        req.usuario.id,
        datos
      );
      res.status(200).json({ tarea });
    })
  );
  router.post(
    `/mis-tareas/:id${ID}/pausar`,
    envolverAsync(async (req, res) => {
      const datos = registroTareaSchema.parse(req.body || {});
      const tarea = await produccionOperario.pausar(
        pool,
        Number(req.params.id),
        req.usuario.id,
        datos
      );
      res.status(200).json({ tarea });
    })
  );
  router.post(
    `/mis-tareas/:id${ID}/fotos`,
    upload.single("archivo"),
    envolverAsync(async (req, res) => {
      const { id_cliente: idCliente, novedad_id: novedadId } = fotoSchema.parse(req.body || {});
      if (!req.file) throw new ErrorArchivoRequerido();
      const archivo = await produccionOperario.subirFoto(
        pool,
        Number(req.params.id),
        req.usuario.id,
        { archivo: req.file, idCliente, novedadId }
      );
      res.status(201).json({ archivo });
    })
  );
  router.get(
    `/mis-tareas/:id${ID}/archivos/:archivoId${ID}`,
    envolverAsync(async (req, res) => {
      const { archivo, contenido } = await produccionOperario.descargarArchivo(
        pool,
        Number(req.params.id),
        Number(req.params.archivoId),
        req.usuario.id
      );
      res.set("Content-Type", archivo.mime_type || "application/octet-stream");
      res.set(
        "Content-Disposition",
        `inline; filename*=UTF-8''${encodeURIComponent(archivo.nombre_archivo)}`
      );
      res.set("Cache-Control", "private, max-age=3600");
      res.status(200).send(contenido);
    })
  );
  router.post(
    `/mis-tareas/:id${ID}/novedades`,
    envolverAsync(async (req, res) => {
      const datos = novedadSchema.parse(req.body || {});
      const resultado = await produccionOperario.reportarNovedad(
        pool,
        Number(req.params.id),
        req.usuario.id,
        datos
      );
      res.status(201).json(resultado);
    })
  );
  router.post(
    `/mis-tareas/:id${ID}/finalizar`,
    envolverAsync(async (req, res) => {
      const datos = finalizarTareaSchema.parse(req.body || {});
      const tarea = await produccionOperario.finalizar(
        pool,
        Number(req.params.id),
        req.usuario.id,
        datos
      );
      res.status(200).json({ tarea });
    })
  );

  // "Mi semana" del operario: horas por día y lo que finalizó.
  router.get(
    "/mi-semana",
    envolverAsync(async (req, res) => {
      res.status(200).json({ semana: await produccionOperario.miSemana(pool, req.usuario.id) });
    })
  );

  // --- Producción (supervisores, Calidad y responsables de etapa; el servicio da 403 al resto) ---
  router.get(
    "/tablero",
    envolverAsync(async (req, res) => {
      const { periodo } = tableroQuerySchema.parse(req.query);
      res
        .status(200)
        .json(await tableroProduccion.obtenerTablero(pool, { usuarioId: req.usuario.id, periodo }));
    })
  );
  // Operarios activos para asignar (sin correo ni documento), con disponibilidad y ocupado hasta.
  router.get(
    "/asignables",
    envolverAsync(async (req, res) => {
      res
        .status(200)
        .json({ operarios: await tableroProduccion.listarAsignables(pool, req.usuario.id) });
    })
  );
  // Tiempo trabajado y novedades de una actividad (ventana de la actividad en la ficha).
  router.get(
    `/actividades/:id${ID}/resumen`,
    envolverAsync(async (req, res) => {
      res.status(200).json(await tableroProduccion.resumenActividad(pool, Number(req.params.id)));
    })
  );
  // Foto de una tarea (miniaturas del panel).
  router.get(
    `/actividades/:id${ID}/fotos/:archivoId${ID}`,
    envolverAsync(async (req, res) => {
      const { archivo, contenido } = await tableroProduccion.descargarFotoDeTarea(
        pool,
        Number(req.params.id),
        Number(req.params.archivoId),
        req.usuario.id
      );
      res.set("Content-Type", archivo.mime_type || "application/octet-stream");
      res.set("Cache-Control", "private, max-age=3600");
      res.status(200).send(contenido);
    })
  );
  router.get(
    "/novedades",
    envolverAsync(async (req, res) => {
      const filtros = novedadesQuerySchema.parse(req.query);
      const lista = await novedades.listarNovedades(pool, {
        estado: filtros.estado,
        proyectoId: filtros.proyecto_id,
        usuarioId: filtros.usuario_id,
        tipo: filtros.tipo,
      });
      res.status(200).json({
        novedades: await tableroProduccion.filtrarNovedades(pool, req.usuario.id, lista),
      });
    })
  );
  router.post(
    `/novedades/:id${ID}/respuesta`,
    envolverAsync(async (req, res) => {
      const datos = responderNovedadSchema.parse(req.body || {});
      const novedad = await novedades.responderNovedad(
        pool,
        Number(req.params.id),
        datos,
        req.usuario.id
      );
      res.status(200).json({ novedad });
    })
  );

  // --- Operarios (Calidad y Director de Operaciones) ---
  router.get(
    "/operarios",
    envolverAsync(async (req, res) => {
      res.status(200).json({ operarios: await operarios.listarOperarios(pool, req.usuario.id) });
    })
  );
  router.post(
    "/operarios",
    envolverAsync(async (req, res) => {
      const datos = crearOperarioSchema.parse(req.body);
      res.status(201).json(await operarios.crearOperario(pool, datos, req.usuario.id));
    })
  );
  router.put(
    `/operarios/:id${ID}`,
    envolverAsync(async (req, res) => {
      const datos = actualizarOperarioSchema.parse(req.body);
      const operario = await operarios.actualizarOperario(
        pool,
        Number(req.params.id),
        datos,
        req.usuario.id
      );
      res.status(200).json({ operario });
    })
  );
  router.post(
    `/operarios/:id${ID}/enlace`,
    envolverAsync(async (req, res) => {
      res
        .status(200)
        .json(await operarios.reenviarEnlace(pool, Number(req.params.id), req.usuario.id));
    })
  );

  return router;
}

module.exports = { crearProduccionRutas };
