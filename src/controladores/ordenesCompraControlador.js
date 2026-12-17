const ordenesCompraServicio = require("../servicios/ordenesCompra");
const recepcionesOc = require("../servicios/recepcionesOc");
const {
  crearOrdenCompraSchema,
  actualizarOrdenCompraSchema,
  cambiarEstadoSchema,
  listarOrdenesCompraQuerySchema,
  recibirSchema,
} = require("../validaciones/ordenesCompraSchemas");
const { conMotivo } = require("../validaciones/versionesSchemas");

function crearOrdenesCompraControlador(pool) {
  async function crear(req, res) {
    const datos = crearOrdenCompraSchema.parse(req.body);
    const orden = await ordenesCompraServicio.crearOrdenCompra(pool, datos, req.usuario.id);
    res.status(201).json({ orden });
  }

  async function listar(req, res) {
    const query = listarOrdenesCompraQuerySchema.parse(req.query);
    const { filas, total } = await ordenesCompraServicio.listarOrdenesCompra(pool, query);
    res.status(200).json({
      ordenes: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  async function obtener(req, res) {
    const id = Number(req.params.id);
    const orden = await ordenesCompraServicio.obtenerDetalle(pool, id, req.usuario.id);
    res.status(200).json({ orden });
  }

  async function actualizar(req, res) {
    const id = Number(req.params.id);
    const datos = actualizarOrdenCompraSchema.parse(req.body);
    const orden = await ordenesCompraServicio.actualizarOrdenCompra(
      pool,
      id,
      datos,
      req.usuario.id
    );
    res.status(200).json({ orden });
  }

  async function cambiarEstado(req, res) {
    const id = Number(req.params.id);
    const { estado } = cambiarEstadoSchema.parse(req.body);
    const orden = await ordenesCompraServicio.cambiarEstadoOrdenCompra(
      pool,
      id,
      estado,
      req.usuario.id
    );
    res.status(200).json({ orden });
  }

  async function eliminar(req, res) {
    const id = Number(req.params.id);
    await ordenesCompraServicio.eliminarOrdenCompra(pool, id, req.usuario.id);
    res.status(204).send();
  }

  async function crearVersion(req, res) {
    const id = Number(req.params.id);
    const datos = conMotivo(actualizarOrdenCompraSchema).parse(req.body);
    const orden = await ordenesCompraServicio.crearVersionOrdenCompra(
      pool,
      id,
      datos,
      req.usuario.id
    );
    res.status(200).json({ orden });
  }

  // Recepción en almacén (Fase 2b): la exige el permiso de almacén en el servicio.
  async function recibir(req, res) {
    const id = Number(req.params.id);
    const datos = recibirSchema.parse(req.body);
    const resultado = await recepcionesOc.recibir(pool, id, datos, req.usuario.id);
    res.status(201).json(resultado);
  }

  return { crear, listar, obtener, actualizar, cambiarEstado, eliminar, crearVersion, recibir };
}

module.exports = { crearOrdenesCompraControlador };
