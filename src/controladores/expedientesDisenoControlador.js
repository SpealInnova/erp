const expedientesDisenoServicio = require("../servicios/expedientesDiseno");
const plantillaFoId001 = require("../servicios/plantillaFoId001");
const requisitosCotizacionExpediente = require("../servicios/requisitosCotizacionExpediente");
const {
  crearExpedienteSchema,
  actualizarExpedienteSchema,
  cambiarEstadoSchema,
  listarExpedientesQuerySchema,
  plantillaParamsSchema,
} = require("../validaciones/expedientesDisenoSchemas");

function crearExpedientesDisenoControlador(pool) {
  async function crear(req, res) {
    const datos = crearExpedienteSchema.parse(req.body);
    const expediente = await expedientesDisenoServicio.crearExpediente(pool, datos, req.usuario.id);
    res.status(201).json({ expediente });
  }

  async function listar(req, res) {
    const query = listarExpedientesQuerySchema.parse(req.query);
    const { filas, total } = await expedientesDisenoServicio.listarExpedientes(pool, query);
    res.status(200).json({
      expedientes: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  // Listas del FO-ID-001 (Fase 3b), también para el formulario de un expediente nuevo.
  async function catalogos(req, res) {
    res.status(200).json({ catalogos: expedientesDisenoServicio.CATALOGOS });
  }

  async function obtener(req, res) {
    const id = Number(req.params.id);
    const expediente = await expedientesDisenoServicio.obtenerConFaltantes(pool, id);
    res.status(200).json({ expediente });
  }

  async function actualizar(req, res) {
    const id = Number(req.params.id);
    const datos = actualizarExpedienteSchema.parse(req.body);
    const expediente = await expedientesDisenoServicio.actualizarExpediente(
      pool,
      id,
      datos,
      req.usuario.id
    );
    res.status(200).json({ expediente });
  }

  async function cambiarEstado(req, res) {
    const id = Number(req.params.id);
    const { estado, restricciones_liberacion: restricciones } = cambiarEstadoSchema.parse(req.body);
    const expediente = await expedientesDisenoServicio.cambiarEstadoExpediente(
      pool,
      id,
      estado,
      req.usuario.id,
      restricciones
    );
    res.status(200).json({ expediente });
  }

  async function cargarPlantilla(req, res) {
    const { id, seccion } = plantillaParamsSchema.parse(req.params);
    const resultado = await plantillaFoId001.cargarSeccion(pool, id, seccion, req.usuario.id);
    res.status(201).json(resultado);
  }

  // Fase 7d: los requisitos técnicos de las cotizaciones aceptadas que faltan en el expediente.
  async function requisitosCotizacion(req, res) {
    const id = Number(req.params.id);
    res.status(200).json(await requisitosCotizacionExpediente.porCargar(pool, id));
  }

  async function cargarRequisitosCotizacion(req, res) {
    const id = Number(req.params.id);
    res.status(201).json(await requisitosCotizacionExpediente.cargar(pool, id, req.usuario.id));
  }

  async function eliminar(req, res) {
    const id = Number(req.params.id);
    await expedientesDisenoServicio.eliminarExpediente(pool, id, req.usuario.id);
    res.status(204).send();
  }

  return {
    crear,
    listar,
    catalogos,
    obtener,
    actualizar,
    cambiarEstado,
    cargarPlantilla,
    requisitosCotizacion,
    cargarRequisitosCotizacion,
    eliminar,
  };
}

module.exports = { crearExpedientesDisenoControlador };
