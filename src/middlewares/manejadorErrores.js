const { ZodError } = require("zod");
const multer = require("multer");
const {
  ErrorCredencialesInvalidas,
  ErrorUsuarioInactivo,
  ErrorUsuarioBloqueado,
  ErrorTokenInvalido,
} = require("../dominio/erroresAuth");
const {
  ErrorClienteNoEncontrado,
  ErrorIdentificacionDuplicada,
} = require("../dominio/erroresClientes");
const {
  ErrorProyectoNoEncontrado,
  ErrorClienteInvalido,
  ErrorResponsableInvalido,
  ErrorCotizacionInvalida,
  ErrorCodigoPryDuplicado,
  ErrorPasswordInvalida,
  ErrorActividadesPendientes,
  ErrorFaseSinDocumento,
  ErrorRetrocesoSinMotivo,
} = require("../dominio/erroresProyectos");
const { ErrorTransicionInvalida } = require("../dominio/erroresEstado");
const {
  ErrorActividadNoEncontrada,
  ErrorActividadConDocumento,
  ErrorActividadCritica,
  ErrorCausaRetraso,
  ErrorDevolucionSinMotivo,
} = require("../dominio/erroresProyectoActividades");
const {
  ErrorCotizacionNoEncontrada,
  ErrorClienteNoExiste,
  ErrorAsesorNoExiste,
  ErrorCotizacionNoEditable,
  ErrorItemsVacios,
  ErrorDatosIncompletos,
} = require("../dominio/erroresCotizaciones");
const { ErrorProveedorNoEncontrado, ErrorNitDuplicado } = require("../dominio/erroresProveedores");
const {
  ErrorRequisicionNoEncontrada,
  ErrorProyectoNoExiste,
  ErrorRequisicionNoEditable,
  ErrorItemsVacios: ErrorItemsVaciosRequisicion,
  ErrorNumeroRequisicionDuplicado,
} = require("../dominio/erroresRequisiciones");
const {
  ErrorOrdenCompraNoEncontrada,
  ErrorRequisicionNoExiste,
  ErrorProveedorNoExiste,
  ErrorOrdenCompraNoEditable,
  ErrorItemsVacios: ErrorItemsVaciosOC,
} = require("../dominio/erroresOrdenesCompra");
const {
  ErrorExpedienteNoEncontrado,
  ErrorProyectoNoExiste: ErrorProyectoNoExisteExpediente,
  ErrorResponsableNoExiste,
  ErrorExpedienteNoEditable,
  ErrorExpedienteIncompleto,
  ErrorIncumplimientoCritico,
  ErrorCodigoDisenoRepetido,
} = require("../dominio/erroresExpedientesDiseno");
const {
  ErrorLineaModeloNoEncontrada,
  ErrorModeloNoCabe,
  ErrorModeloRepetido,
  ErrorResponsableFatInvalido,
  ErrorFatCriterios,
  ErrorFatSinCriterios,
} = require("../dominio/erroresModelos");
const {
  ErrorRestriccionesFaltantes,
  ErrorTransferenciaYaRecibida,
  ErrorRequisitoInvalido,
} = require("../dominio/erroresTrazabilidad");
const {
  ErrorPlanIncompleto,
  ErrorCriterioInvalido,
  ErrorPreliberacionIncompleta,
} = require("../dominio/erroresGestionRiesgos");
const {
  ErrorImpactoIncompleto,
  ErrorImpactoNoEditable,
  ErrorRiesgoAfectadoInvalido,
} = require("../dominio/erroresImpactoCambio");
const {
  ErrorSeccionConRegistros,
  ErrorSalidaInvalida,
  ErrorModuloIncompleto,
  ErrorSinRequisitosCotizacion,
} = require("../dominio/erroresControlDiseno");
const { ErrorRequisitoNoEncontrado } = require("../dominio/erroresRequisitosEntrada");
const { ErrorSalidaNoEncontrada } = require("../dominio/erroresSalidasDiseno");
const { ErrorVerificacionNoEncontrada } = require("../dominio/erroresVerificaciones");
const { ErrorValidacionNoEncontrada } = require("../dominio/erroresValidaciones");
const { ErrorRevisionNoEncontrada } = require("../dominio/erroresRevisionesDiseno");
const { ErrorRiesgoNoEncontrado } = require("../dominio/erroresRiesgosDiseno");
const { ErrorCambioNoEncontrado } = require("../dominio/erroresCambiosDiseno");
const { ErrorTransferenciaNoEncontrada } = require("../dominio/erroresTransferencias");
const {
  ErrorReporteNoEncontrado,
  ErrorEquipoNoExiste,
  ErrorClienteNoExiste: ErrorClienteNoExisteReporte,
  ErrorProyectoNoExiste: ErrorProyectoNoExisteReporte,
  ErrorTecnicoInvalido,
} = require("../dominio/erroresReportesServicioTecnico");
const { ErrorParametroNoEncontrado } = require("../dominio/erroresParametrosMedidos");
const {
  ErrorActaNoEncontrada,
  ErrorProyectoNoExiste: ErrorProyectoNoExisteActa,
  ErrorClienteNoExiste: ErrorClienteNoExisteActa,
  ErrorItemsVacios: ErrorItemsVaciosActa,
  ErrorActaEntregaNoExiste,
} = require("../dominio/erroresActasCierre");
const {
  ErrorCorreoDuplicado,
  ErrorCedulaDuplicada,
  ErrorUsuarioNoEncontrado,
  ErrorUsuarioDesactivado,
} = require("../dominio/erroresUsuarios");
const { ErrorNotificacionNoEncontrada } = require("../dominio/erroresNotificaciones");
const {
  ErrorUltimoResponsableEtapa,
  ErrorResponsableYaAsignado,
  ErrorResponsableEtapaNoEncontrado,
  ErrorResponsableEtapaInvalido,
} = require("../dominio/erroresFaseResponsables");
const {
  ErrorActaEntregaNoEncontrada,
  ErrorProyectoNoExiste: ErrorProyectoNoExisteActaEntrega,
  ErrorClienteNoExiste: ErrorClienteNoExisteActaEntrega,
  ErrorItemsVacios: ErrorItemsVaciosActaEntrega,
} = require("../dominio/erroresActasEntrega");
const { ErrorEnlaceInconsistente } = require("../dominio/erroresEnlaces");
const {
  ErrorCotizacionNoLigable,
  ErrorCotizacionOrigen,
  ErrorCotizacionNoEsDelProyecto,
  ErrorPresupuestoAutomatico,
  ErrorSerialDesconocido,
  ErrorEquipoRepetidoEnActa,
  ErrorFallaSinDatos,
  ErrorFallaExpedienteRechazado,
  ErrorFallaYaEnDiseno,
} = require("../dominio/erroresComercialEntrega");
const {
  ErrorEliminacionBloqueada,
  ErrorTablaSinVersiones,
} = require("../dominio/erroresVersiones");
const {
  ErrorEquipoNoEncontrado,
  ErrorNumeroSerieEnUso,
  ErrorEquipoDeExpediente,
  ErrorEquipoConReportes,
} = require("../dominio/erroresEquipos");
const {
  ErrorTablaNoPermitida,
  ErrorRegistroNoExiste,
  ErrorArchivoNoEncontrado,
  ErrorArchivoRequerido,
  ErrorTipoArchivoNoPermitido,
  ErrorArchivoMuyGrande,
  ErrorArchivoNoEditable,
} = require("../dominio/erroresArchivosAdjuntos");
const { ErrorSinPermiso, ErrorAutoAprobacion } = require("../dominio/erroresPermisos");
const {
  ErrorTareaNoAsignada,
  ErrorEstadoTarea,
  ErrorTareaSinEvidencia,
  ErrorEquipoInvalido,
  ErrorNovedadNoEncontrada,
  ErrorNovedadAtendida,
  ErrorFechaAsignacion,
  ErrorSolicitudNoEncontrada,
  ErrorSolicitudDecidida,
  ErrorDatosSolicitud,
  ErrorTareaSuspendida,
} = require("../dominio/erroresProduccion");
const {
  ErrorArchivoCarga,
  ErrorCargaConErrores,
  ErrorItemInventarioNoEncontrado,
  ErrorCodigoInventarioDuplicado,
  ErrorMovimientoInventario,
  ErrorMovimientoIncompleto,
  ErrorItemConStock,
} = require("../dominio/erroresInventario");
const {
  ErrorCompraIncompleta,
  ErrorCompraNoCabe,
  ErrorCentroCostoNoEncontrado,
  ErrorNivelNoEncontrado,
  ErrorCuarentenaNoEncontrada,
} = require("../dominio/erroresCompras");
const { ErrorLineaBomNoEncontrada } = require("../dominio/erroresBom");
const { ErrorTareaNoEncontrada } = require("../dominio/erroresTareas");
const { ErrorCopiaEnCurso } = require("../dominio/erroresCopias");
const {
  ErrorDifusionNoEncontrada,
  ErrorDatosDifusion,
  ErrorDifusionRetirada,
} = require("../dominio/erroresDifusiones");

// eslint-disable-next-line no-unused-vars
function manejadorErrores(error, req, res, next) {
  if (error instanceof ZodError) {
    return res.status(400).json({ error: "Datos inválidos", detalles: error.issues });
  }
  if (error instanceof ErrorCredencialesInvalidas) {
    return res.status(401).json({ error: error.message });
  }
  if (error instanceof ErrorUsuarioInactivo) {
    return res.status(403).json({ error: error.message });
  }
  if (error instanceof ErrorUsuarioBloqueado) {
    return res.status(423).json({ error: error.message, bloqueadoHasta: error.bloqueadoHasta });
  }
  if (error instanceof ErrorTokenInvalido) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorClienteNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorIdentificacionDuplicada) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorProyectoNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorClienteInvalido ||
    error instanceof ErrorResponsableInvalido ||
    error instanceof ErrorCotizacionInvalida
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorCodigoPryDuplicado) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorActividadesPendientes) {
    return res.status(409).json({ error: error.message, pendientes: error.pendientes });
  }
  if (error instanceof ErrorFaseSinDocumento) {
    return res.status(409).json({ error: error.message, faltantes: error.faltantes });
  }
  if (error instanceof ErrorRetrocesoSinMotivo) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorActividadConDocumento || error instanceof ErrorActividadCritica) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorCausaRetraso) {
    return res.status(409).json({ error: error.message, requiere: error.requiere });
  }
  if (error instanceof ErrorDevolucionSinMotivo) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorPasswordInvalida) {
    // 403, no 401: el 401 en el frontend fuerza cierre de sesión global y aquí
    // el usuario sigue autenticado, solo falló la confirmación de contraseña.
    return res.status(403).json({ error: error.message });
  }
  if (error instanceof ErrorTareaNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorCopiaEnCurso) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorSinPermiso || error instanceof ErrorAutoAprobacion) {
    // 403 por la misma razón: el usuario sigue autenticado.
    return res.status(403).json({ error: error.message });
  }
  if (error instanceof ErrorActividadNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  // Producción de los operarios (Fase 8a)
  if (
    error instanceof ErrorTareaNoAsignada ||
    error instanceof ErrorNovedadNoEncontrada ||
    error instanceof ErrorSolicitudNoEncontrada
  ) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorDatosSolicitud) {
    return res.status(400).json({ error: error.message, problemas: error.problemas });
  }
  if (
    error instanceof ErrorSolicitudDecidida ||
    error instanceof ErrorTareaSuspendida ||
    error instanceof ErrorEstadoTarea ||
    error instanceof ErrorTareaSinEvidencia ||
    error instanceof ErrorNovedadAtendida ||
    error instanceof ErrorFechaAsignacion
  ) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorEquipoInvalido) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorTransicionInvalida) {
    return res.status(409).json({
      error: error.message,
      estadoActual: error.estadoActual,
      estadoDestino: error.estadoDestino,
    });
  }
  if (error instanceof ErrorCotizacionNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorClienteNoExiste ||
    error instanceof ErrorAsesorNoExiste ||
    error instanceof ErrorItemsVacios
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorCotizacionNoEditable) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorDatosIncompletos) {
    return res.status(409).json({ error: error.message, faltantes: error.faltantes });
  }
  if (error instanceof ErrorProveedorNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorCentroCostoNoEncontrado ||
    error instanceof ErrorNivelNoEncontrado ||
    error instanceof ErrorCuarentenaNoEncontrada
  ) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorNitDuplicado) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorRequisicionNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorProyectoNoExiste || error instanceof ErrorItemsVaciosRequisicion) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorRequisicionNoEditable) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorNumeroRequisicionDuplicado) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorOrdenCompraNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorRequisicionNoExiste ||
    error instanceof ErrorProveedorNoExiste ||
    error instanceof ErrorItemsVaciosOC
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorOrdenCompraNoEditable) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorExpedienteNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorProyectoNoExisteExpediente ||
    error instanceof ErrorResponsableNoExiste
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorExpedienteNoEditable) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorModeloRepetido) {
    return res.status(409).json({ error: error.message, expediente: error.expediente });
  }
  if (error instanceof ErrorModeloNoCabe) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorLineaModeloNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorResponsableFatInvalido) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorFatCriterios) {
    return res.status(400).json({ error: error.message, problemas: error.problemas });
  }
  if (error instanceof ErrorFatSinCriterios) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorRestriccionesFaltantes || error instanceof ErrorRequisitoInvalido) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorTransferenciaYaRecibida) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorPlanIncompleto || error instanceof ErrorPreliberacionIncompleta) {
    return res.status(409).json({ error: error.message, detalle: error.detalle });
  }
  if (error instanceof ErrorCriterioInvalido) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorImpactoIncompleto) {
    return res.status(409).json({ error: error.message, detalle: error.detalle });
  }
  if (error instanceof ErrorImpactoNoEditable) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorRiesgoAfectadoInvalido || error instanceof ErrorSalidaInvalida) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorSeccionConRegistros || error instanceof ErrorSinRequisitosCotizacion) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorModuloIncompleto) {
    return res.status(409).json({ error: error.message, detalle: error.detalle });
  }
  if (error instanceof ErrorIncumplimientoCritico) {
    return res.status(409).json({ error: error.message, incumplimientos: error.incumplimientos });
  }
  if (error instanceof ErrorCodigoDisenoRepetido) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorExpedienteIncompleto) {
    return res.status(409).json({ error: error.message, faltantes: error.faltantes });
  }
  if (error instanceof ErrorRequisitoNoEncontrado || error instanceof ErrorSalidaNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorVerificacionNoEncontrada ||
    error instanceof ErrorValidacionNoEncontrada ||
    error instanceof ErrorRevisionNoEncontrada
  ) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorRiesgoNoEncontrado ||
    error instanceof ErrorCambioNoEncontrado ||
    error instanceof ErrorTransferenciaNoEncontrada
  ) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorReporteNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorEquipoNoExiste ||
    error instanceof ErrorClienteNoExisteReporte ||
    error instanceof ErrorProyectoNoExisteReporte ||
    error instanceof ErrorTecnicoInvalido
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorParametroNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorActaNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorProyectoNoExisteActa ||
    error instanceof ErrorClienteNoExisteActa ||
    error instanceof ErrorItemsVaciosActa ||
    error instanceof ErrorActaEntregaNoExiste
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (
    error instanceof ErrorCorreoDuplicado ||
    error instanceof ErrorCedulaDuplicada ||
    error instanceof ErrorUsuarioDesactivado
  ) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorUsuarioNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorActaEntregaNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorProyectoNoExisteActaEntrega ||
    error instanceof ErrorClienteNoExisteActaEntrega ||
    error instanceof ErrorItemsVaciosActaEntrega
  ) {
    return res.status(400).json({ error: error.message });
  }

  if (error instanceof ErrorEnlaceInconsistente) {
    return res.status(400).json({ error: error.message });
  }
  // Comercial, entrega y servicio (Fase 4)
  if (
    error instanceof ErrorCotizacionNoLigable ||
    error instanceof ErrorCotizacionOrigen ||
    error instanceof ErrorSerialDesconocido ||
    error instanceof ErrorEquipoRepetidoEnActa ||
    error instanceof ErrorFallaExpedienteRechazado ||
    error instanceof ErrorFallaYaEnDiseno
  ) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorCotizacionNoEsDelProyecto) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorPresupuestoAutomatico || error instanceof ErrorFallaSinDatos) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorLineaBomNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorCompraIncompleta) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorCompraNoCabe) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorItemInventarioNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorArchivoCarga) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorCargaConErrores) {
    return res.status(400).json({ error: error.message, detalle: error.detalle });
  }
  if (error instanceof ErrorMovimientoIncompleto) {
    return res.status(400).json({ error: error.message });
  }
  if (
    error instanceof ErrorCodigoInventarioDuplicado ||
    error instanceof ErrorMovimientoInventario ||
    error instanceof ErrorItemConStock
  ) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorEliminacionBloqueada) {
    return res.status(409).json({ error: error.message, detalle: error.detalle });
  }
  if (error instanceof ErrorTablaSinVersiones) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorEquipoNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (
    error instanceof ErrorNumeroSerieEnUso ||
    error instanceof ErrorEquipoDeExpediente ||
    error instanceof ErrorEquipoConReportes
  ) {
    return res.status(409).json({ error: error.message });
  }

  if (error instanceof ErrorNotificacionNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }

  if (error instanceof ErrorDifusionNoEncontrada) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorDatosDifusion) {
    return res.status(400).json({ error: error.message, problemas: error.problemas });
  }
  if (error instanceof ErrorDifusionRetirada) {
    return res.status(409).json({ error: error.message });
  }

  if (error instanceof ErrorResponsableEtapaNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorResponsableYaAsignado || error instanceof ErrorUltimoResponsableEtapa) {
    return res.status(409).json({ error: error.message });
  }
  if (error instanceof ErrorResponsableEtapaInvalido) {
    return res.status(400).json({ error: error.message });
  }

  if (error instanceof ErrorArchivoNoEncontrado) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ErrorRegistroNoExiste) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof ErrorArchivoNoEditable) {
    return res.status(409).json({ error: error.message });
  }
  if (
    error instanceof ErrorTablaNoPermitida ||
    error instanceof ErrorArchivoRequerido ||
    error instanceof ErrorTipoArchivoNoPermitido ||
    error instanceof ErrorArchivoMuyGrande
  ) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof multer.MulterError) {
    const mensaje =
      error.code === "LIMIT_FILE_SIZE" ? "El archivo pesa más de 25 MB, el máximo." : error.message;
    return res.status(400).json({ error: mensaje });
  }

  console.error(error);
  return res.status(500).json({ error: "Error interno" });
}

module.exports = { manejadorErrores };
