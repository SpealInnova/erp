const reportesServicioTecnicoServicio = require("../servicios/reportesServicioTecnico");
const {
  crearReporteSchema,
  actualizarReporteSchema,
  listarReportesQuerySchema,
  evaluarFallaSchema,
} = require("../validaciones/reportesServicioTecnicoSchemas");
const { conMotivo } = require("../validaciones/versionesSchemas");
const { CAUSAS_FALLA } = require("../dominio/evaluacionFalla");

function crearReportesServicioTecnicoControlador(pool) {
  async function crear(req, res) {
    const datos = crearReporteSchema.parse(req.body);
    const reporte = await reportesServicioTecnicoServicio.crearReporte(pool, datos, req.usuario.id);
    res.status(201).json({ reporte });
  }

  async function listar(req, res) {
    const query = listarReportesQuerySchema.parse(req.query);
    const { filas, total } = await reportesServicioTecnicoServicio.listarReportes(pool, query);
    res.status(200).json({
      reportes: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  async function obtener(req, res) {
    const id = Number(req.params.id);
    const reporte = await reportesServicioTecnicoServicio.obtenerReporte(pool, id);
    // Fase 7b: las causas de la evaluación de la falla, para el formulario.
    res.status(200).json({ reporte, catalogos: { causas_falla: CAUSAS_FALLA } });
  }

  async function actualizar(req, res) {
    const id = Number(req.params.id);
    const datos = actualizarReporteSchema.parse(req.body);
    const reporte = await reportesServicioTecnicoServicio.actualizarReporte(
      pool,
      id,
      datos,
      req.usuario.id
    );
    res.status(200).json({ reporte });
  }

  async function eliminar(req, res) {
    const id = Number(req.params.id);
    await reportesServicioTecnicoServicio.eliminarReporte(pool, id, req.usuario.id);
    res.status(204).send();
  }

  async function crearVersion(req, res) {
    const id = Number(req.params.id);
    const datos = conMotivo(actualizarReporteSchema).parse(req.body);
    const reporte = await reportesServicioTecnicoServicio.crearVersionReporte(
      pool,
      id,
      datos,
      req.usuario.id
    );
    res.status(200).json({ reporte });
  }

  // Evaluación técnica de la falla (Fase 7b).
  async function evaluarFalla(req, res) {
    const datos = evaluarFallaSchema.parse(req.body);
    const reporte = await reportesServicioTecnicoServicio.evaluarFalla(
      pool,
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(200).json({ reporte });
  }

  return { crear, listar, obtener, actualizar, eliminar, crearVersion, evaluarFalla };
}

module.exports = { crearReportesServicioTecnicoControlador };
