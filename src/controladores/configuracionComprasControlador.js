const centrosCosto = require("../servicios/centrosCosto");
const nivelesAprobacion = require("../servicios/nivelesAprobacion");
const {
  crearCentroCostoSchema,
  actualizarCentroCostoSchema,
  listarCentrosQuerySchema,
  crearNivelSchema,
  actualizarNivelSchema,
  listarNivelesQuerySchema,
} = require("../validaciones/configuracionComprasSchemas");

// Centros de costo y niveles de aprobación (Fase 7c).
function crearConfiguracionComprasControlador(pool) {
  async function listarCentros(req, res) {
    const { activos } = listarCentrosQuerySchema.parse(req.query);
    res.status(200).json({ centros: await centrosCosto.listar(pool, { activos }) });
  }

  async function crearCentro(req, res) {
    const datos = crearCentroCostoSchema.parse(req.body);
    res.status(201).json({ centro: await centrosCosto.crear(pool, datos, req.usuario.id) });
  }

  async function actualizarCentro(req, res) {
    const datos = actualizarCentroCostoSchema.parse(req.body);
    const centro = await centrosCosto.actualizar(
      pool,
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(200).json({ centro });
  }

  async function listarNiveles(req, res) {
    const { documento } = listarNivelesQuerySchema.parse(req.query);
    res.status(200).json({ niveles: await nivelesAprobacion.listar(pool, documento) });
  }

  async function crearNivel(req, res) {
    const datos = crearNivelSchema.parse(req.body);
    res.status(201).json({ nivel: await nivelesAprobacion.crear(pool, datos, req.usuario.id) });
  }

  async function actualizarNivel(req, res) {
    const datos = actualizarNivelSchema.parse(req.body);
    const nivel = await nivelesAprobacion.actualizar(
      pool,
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(200).json({ nivel });
  }

  async function eliminarNivel(req, res) {
    await nivelesAprobacion.eliminar(pool, Number(req.params.id), req.usuario.id);
    res.status(204).send();
  }

  return {
    listarCentros,
    crearCentro,
    actualizarCentro,
    listarNiveles,
    crearNivel,
    actualizarNivel,
    eliminarNivel,
  };
}

module.exports = { crearConfiguracionComprasControlador };
