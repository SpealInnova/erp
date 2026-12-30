const difusionesServicio = require("../servicios/difusiones");
const {
  crearDifusionSchema,
  retiroDifusionSchema,
  entendidoSchema,
  idDifusionSchema,
} = require("../validaciones/difusionesSchemas");

function crearDifusionesControlador(pool) {
  async function pendientes(req, res) {
    const difusiones = await difusionesServicio.pendientes(pool, req.usuario.id);
    res.status(200).json({ difusiones });
  }

  async function entendido(req, res) {
    const id = idDifusionSchema.parse(req.params.id);
    const datos = entendidoSchema.parse(req.body || {});
    const resultado = await difusionesServicio.marcarEntendido(pool, id, req.usuario.id, datos);
    res.status(200).json(resultado);
  }

  async function cargos(req, res) {
    const resultado = await difusionesServicio.cargosDisponibles(pool, req.usuario.id);
    res.status(200).json(resultado);
  }

  async function listar(req, res) {
    const resultado = await difusionesServicio.listar(pool, req.usuario.id);
    res.status(200).json(resultado);
  }

  async function crear(req, res) {
    const datos = crearDifusionSchema.parse(req.body);
    const difusion = await difusionesServicio.crear(pool, datos, req.usuario.id);
    res.status(201).json({ difusion });
  }

  async function obtener(req, res) {
    const id = idDifusionSchema.parse(req.params.id);
    const resultado = await difusionesServicio.obtenerConstancia(pool, id, req.usuario.id);
    res.status(200).json(resultado);
  }

  async function retirar(req, res) {
    const id = idDifusionSchema.parse(req.params.id);
    const datos = retiroDifusionSchema.parse(req.body);
    const difusion = await difusionesServicio.retirar(pool, id, datos, req.usuario.id);
    res.status(200).json({ difusion });
  }

  return { pendientes, entendido, cargos, listar, crear, obtener, retirar };
}

module.exports = { crearDifusionesControlador };
