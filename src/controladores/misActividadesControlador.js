const avisosActividades = require("../servicios/avisosActividades");
const { listarPendientesQuerySchema } = require("../validaciones/misActividadesSchemas");

function crearMisActividadesControlador(pool) {
  async function pendientes(req, res) {
    const consulta = listarPendientesQuerySchema.parse(req.query);
    const resultado = await avisosActividades.listarMisActividades(pool, req.usuario.id, consulta);
    res.status(200).json(resultado);
  }

  return { pendientes };
}

module.exports = { crearMisActividadesControlador };
