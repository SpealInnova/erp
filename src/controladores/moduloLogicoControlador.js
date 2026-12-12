const moduloLogico = require("../servicios/moduloLogico");
const { moduloLogicoSchema } = require("../validaciones/moduloLogicoSchemas");

function crearModuloLogicoControlador(pool) {
  const expedienteDe = (req) => Number(req.params.expedienteId);

  async function obtener(req, res) {
    res.status(200).json({ modulo: await moduloLogico.obtenerModulo(pool, expedienteDe(req)) });
  }

  async function guardar(req, res) {
    const datos = moduloLogicoSchema.parse(req.body);
    const modulo = await moduloLogico.guardarModulo(pool, expedienteDe(req), datos, req.usuario.id);
    res.status(200).json({ modulo });
  }

  async function aprobar(req, res) {
    const modulo = await moduloLogico.aprobarModulo(pool, expedienteDe(req), req.usuario.id);
    res.status(200).json({ modulo });
  }

  return { obtener, guardar, aprobar };
}

module.exports = { crearModuloLogicoControlador };
