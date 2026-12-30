const path = require("path");
const express = require("express");
const { crearPool } = require("./config/db");
const { verificarConexion } = require("./servicios/estadoBaseDatos");
const driveLocal = require("./servicios/driveLocal");
const { crearAuthRutas } = require("./rutas/authRutas");
const { crearClientesRutas } = require("./rutas/clientesRutas");
const { crearProyectosRutas } = require("./rutas/proyectosRutas");
const { crearProyectoCotizacionesRutas } = require("./rutas/proyectoCotizacionesRutas");
const { crearProyectoActividadesRutas } = require("./rutas/proyectoActividadesRutas");
const { crearLineaTiempoRutas } = require("./rutas/lineaTiempoRutas");
const { crearProyectoFaseResponsablesRutas } = require("./rutas/proyectoFaseResponsablesRutas");
const { crearProyectoDocumentosRutas } = require("./rutas/proyectoDocumentosRutas");
const { crearResumenEtapasRutas } = require("./rutas/resumenEtapasRutas");
const { crearCotizacionesRutas } = require("./rutas/cotizacionesRutas");
const { crearProveedoresRutas } = require("./rutas/proveedoresRutas");
const { crearRequisicionesRutas } = require("./rutas/requisicionesRutas");
const { crearOrdenesCompraRutas } = require("./rutas/ordenesCompraRutas");
const { crearExpedientesDisenoRutas } = require("./rutas/expedientesDisenoRutas");
const { crearRequisitosEntradaRutas } = require("./rutas/requisitosEntradaRutas");
const { crearSalidasDisenoRutas } = require("./rutas/salidasDisenoRutas");
const { crearBomExpedienteRutas, crearBomProyectoRutas } = require("./rutas/bomRutas");
const { crearVerificacionesRutas } = require("./rutas/verificacionesRutas");
const { crearValidacionesRutas } = require("./rutas/validacionesRutas");
const { crearRevisionesDisenoRutas } = require("./rutas/revisionesDisenoRutas");
const { crearRiesgosDisenoRutas } = require("./rutas/riesgosDisenoRutas");
const { crearCambiosDisenoRutas } = require("./rutas/cambiosDisenoRutas");
const { crearGestionRiesgosRutas } = require("./rutas/gestionRiesgosRutas");
const { crearModuloLogicoRutas } = require("./rutas/moduloLogicoRutas");
const { crearTransferenciasRutas } = require("./rutas/transferenciasRutas");
const { crearReportesServicioTecnicoRutas } = require("./rutas/reportesServicioTecnicoRutas");
const { crearParametrosMedidosRutas } = require("./rutas/parametrosMedidosRutas");
const { crearActasCierreRutas } = require("./rutas/actasCierreRutas");
const { crearActasEntregaRutas } = require("./rutas/actasEntregaRutas");
const { crearUsuariosRutas } = require("./rutas/usuariosRutas");
const { crearNotificacionesRutas } = require("./rutas/notificacionesRutas");
const { crearDifusionesRutas } = require("./rutas/difusionesRutas");
const { crearMisActividadesRutas } = require("./rutas/misActividadesRutas");
const { crearTareasRutas } = require("./rutas/tareasRutas");
const { crearCopiasRutas } = require("./rutas/copiasRutas");
const { crearAuditoriaRutas } = require("./rutas/auditoriaRutas");
const {
  crearCentrosCostoRutas,
  crearNivelesAprobacionRutas,
} = require("./rutas/configuracionComprasRutas");
const { crearListadoMaestroServiciosRutas } = require("./rutas/listadoMaestroServiciosRutas");
const { crearArchivosAdjuntosRutas } = require("./rutas/archivosAdjuntosRutas");
const { crearTablerosRutas } = require("./rutas/tablerosRutas");
const { crearEquiposRutas } = require("./rutas/equiposRutas");
const { crearProyectoModelosRutas } = require("./rutas/proyectoModelosRutas");
const { crearVersionesRutas } = require("./rutas/versionesRutas");
const { crearInventarioRutas } = require("./rutas/inventarioRutas");
const { crearProduccionRutas } = require("./rutas/produccionRutas");
const { requireAuth } = require("./middlewares/requireAuth");
const { crearRestriccionPorPerfil } = require("./middlewares/restringirPerfil");
const { manejadorErrores } = require("./middlewares/manejadorErrores");

function crearApp() {
  const app = express();
  const APP_ENV = process.env.APP_ENV || "desconocido";
  const pool = crearPool();
  // index.js lo usa para los avisos periódicos de vencimiento.
  app.locals.pool = pool;

  app.use(express.json());

  app.get("/", (req, res) => {
    res.redirect("/login");
  });

  app.get("/estado", (req, res) => {
    res.json({
      proyecto: "SPEAL Project Control",
      estado: "funcionando",
      entorno: APP_ENV,
      hora_servidor: new Date().toISOString(),
    });
  });

  app.get("/health", (req, res) => {
    res.status(200).send("ok");
  });

  const carpetaPublica = path.join(__dirname, "public");
  app.use(express.static(carpetaPublica));
  // Evidencias del Drive local: solo en desarrollo, con DRIVE_LOCAL_DIR y base local.
  if (driveLocal.activo()) {
    app.use(driveLocal.RUTA_WEB, express.static(driveLocal.carpetaRaiz()));
  }
  app.get("/login", (req, res) => res.sendFile(path.join(carpetaPublica, "login.html")));
  app.get("/restablecer-password", (req, res) =>
    res.sendFile(path.join(carpetaPublica, "restablecer-password.html"))
  );
  app.get("/inicio", (req, res) => res.sendFile(path.join(carpetaPublica, "inicio.html")));
  // Fase 8a: página del operario (primero el celular, funciona sin señal).
  app.get("/operario", (req, res) => res.sendFile(path.join(carpetaPublica, "operario.html")));

  app.get("/health/db", async (req, res) => {
    try {
      await verificarConexion(pool);
      res.status(200).json({ estado: "ok" });
    } catch (error) {
      res.status(503).json({ estado: "error", mensaje: error.message });
    }
  });

  // Usuario desactivado fuera y operarios solo en su módulo (Fase 8a).
  app.use(crearRestriccionPorPerfil(pool));
  app.use("/auth", crearAuthRutas(pool));
  app.use("/clientes", requireAuth, crearClientesRutas(pool));
  app.use("/proyectos", requireAuth, crearProyectosRutas(pool));
  app.use("/proyectos/:proyectoId/actividades", requireAuth, crearProyectoActividadesRutas(pool));
  app.use("/proyectos/:proyectoId/linea-tiempo", requireAuth, crearLineaTiempoRutas(pool));
  app.use(
    "/proyectos/:proyectoId/fase-responsables",
    requireAuth,
    crearProyectoFaseResponsablesRutas(pool)
  );
  app.use("/proyectos/:proyectoId/documentos", requireAuth, crearProyectoDocumentosRutas(pool));
  app.use("/proyectos/:proyectoId/resumen-etapas", requireAuth, crearResumenEtapasRutas(pool));
  app.use("/proyectos/:proyectoId/bom", requireAuth, crearBomProyectoRutas(pool));
  app.use("/proyectos/:proyectoId/modelos", requireAuth, crearProyectoModelosRutas(pool));
  app.use("/proyectos/:proyectoId/cotizaciones", requireAuth, crearProyectoCotizacionesRutas(pool));
  app.use("/cotizaciones", requireAuth, crearCotizacionesRutas(pool));
  app.use("/proveedores", requireAuth, crearProveedoresRutas(pool));
  app.use("/requisiciones", requireAuth, crearRequisicionesRutas(pool));
  app.use("/ordenes-compra", requireAuth, crearOrdenesCompraRutas(pool));
  app.use("/expedientes-diseno", requireAuth, crearExpedientesDisenoRutas(pool));
  app.use(
    "/expedientes-diseno/:expedienteId/requisitos-entrada",
    requireAuth,
    crearRequisitosEntradaRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/salidas-diseno",
    requireAuth,
    crearSalidasDisenoRutas(pool)
  );
  app.use("/expedientes-diseno/:expedienteId/bom", requireAuth, crearBomExpedienteRutas(pool));
  app.use(
    "/expedientes-diseno/:expedienteId/verificaciones",
    requireAuth,
    crearVerificacionesRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/validaciones",
    requireAuth,
    crearValidacionesRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/revisiones-diseno",
    requireAuth,
    crearRevisionesDisenoRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/riesgos-diseno",
    requireAuth,
    crearRiesgosDisenoRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/gestion-riesgos",
    requireAuth,
    crearGestionRiesgosRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/modulo-logico",
    requireAuth,
    crearModuloLogicoRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/cambios-diseno",
    requireAuth,
    crearCambiosDisenoRutas(pool)
  );
  app.use(
    "/expedientes-diseno/:expedienteId/transferencias",
    requireAuth,
    crearTransferenciasRutas(pool)
  );
  app.use("/reportes-servicio-tecnico", requireAuth, crearReportesServicioTecnicoRutas(pool));
  app.use(
    "/reportes-servicio-tecnico/:reporteId/parametros-medidos",
    requireAuth,
    crearParametrosMedidosRutas(pool)
  );
  app.use("/actas-cierre-satisfaccion", requireAuth, crearActasCierreRutas(pool));
  app.use("/actas-entrega-equipos", requireAuth, crearActasEntregaRutas(pool));
  app.use("/usuarios", requireAuth, crearUsuariosRutas(pool));
  app.use("/notificaciones", requireAuth, crearNotificacionesRutas(pool));
  app.use("/difusiones", requireAuth, crearDifusionesRutas(pool));
  app.use("/actividades", requireAuth, crearMisActividadesRutas(pool));
  app.use("/tareas", requireAuth, crearTareasRutas(pool));
  app.use("/copias", requireAuth, crearCopiasRutas(pool));
  app.use("/auditoria", requireAuth, crearAuditoriaRutas(pool));
  app.use("/listado-maestro-servicios", requireAuth, crearListadoMaestroServiciosRutas(pool));
  app.use("/archivos-adjuntos", requireAuth, crearArchivosAdjuntosRutas(pool));
  app.use("/tableros", requireAuth, crearTablerosRutas(pool));
  app.use("/equipos", requireAuth, crearEquiposRutas(pool));
  app.use("/versiones", requireAuth, crearVersionesRutas(pool));
  app.use("/inventario", requireAuth, crearInventarioRutas(pool));
  app.use("/produccion", requireAuth, crearProduccionRutas(pool));
  app.use("/centros-costo", requireAuth, crearCentrosCostoRutas(pool));
  app.use("/niveles-aprobacion", requireAuth, crearNivelesAprobacionRutas(pool));

  app.use(manejadorErrores);

  return app;
}

module.exports = { crearApp };
