const bomServicio = require("../servicios/bomExpediente");
const { lineaBomSchema, eliminarLineaBomSchema } = require("../validaciones/bomSchemas");

// Lista de materiales (BOM) del expediente y la del proyecto (Fase 2c).
function crearBomControlador(pool) {
  async function listar(req, res) {
    const bom = await bomServicio.listarBom(pool, Number(req.params.expedienteId));
    res.status(200).json(bom);
  }

  async function crear(req, res) {
    const datos = lineaBomSchema.parse(req.body);
    const linea = await bomServicio.crearLinea(
      pool,
      Number(req.params.expedienteId),
      datos,
      req.usuario.id
    );
    res.status(201).json({ linea });
  }

  async function actualizar(req, res) {
    const datos = lineaBomSchema.parse(req.body);
    const linea = await bomServicio.actualizarLinea(
      pool,
      Number(req.params.expedienteId),
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(200).json({ linea });
  }

  async function eliminar(req, res) {
    const datos = eliminarLineaBomSchema.parse(req.query);
    await bomServicio.eliminarLinea(
      pool,
      Number(req.params.expedienteId),
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(204).send();
  }

  async function deProyecto(req, res) {
    const bom = await bomServicio.listarBomDeProyecto(pool, Number(req.params.proyectoId));
    res.status(200).json(bom);
  }

  return { listar, crear, actualizar, eliminar, deProyecto };
}

module.exports = { crearBomControlador };
