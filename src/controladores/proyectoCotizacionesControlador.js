const { z } = require("zod");
const proyectoCotizaciones = require("../servicios/proyectoCotizaciones");

// Cotizaciones del proyecto y presupuesto automático (Fase 4).
const ligarSchema = z.object({ cotizacion_id: z.coerce.number().int().positive() });

function crearProyectoCotizacionesControlador(pool) {
  async function listar(req, res) {
    const resultado = await proyectoCotizaciones.listarCotizaciones(
      pool,
      Number(req.params.proyectoId)
    );
    res.status(200).json(resultado);
  }

  async function ligar(req, res) {
    const { cotizacion_id: cotizacionId } = ligarSchema.parse(req.body);
    const resultado = await proyectoCotizaciones.ligarCotizacion(
      pool,
      Number(req.params.proyectoId),
      cotizacionId,
      req.usuario.id
    );
    res.status(200).json(resultado);
  }

  async function quitar(req, res) {
    const resultado = await proyectoCotizaciones.quitarCotizacion(
      pool,
      Number(req.params.proyectoId),
      Number(req.params.cotizacionId),
      req.usuario.id
    );
    res.status(200).json(resultado);
  }

  async function recalcularPresupuesto(req, res) {
    const resultado = await proyectoCotizaciones.usarPresupuestoDeCotizaciones(
      pool,
      Number(req.params.proyectoId),
      req.usuario.id
    );
    res.status(200).json(resultado);
  }

  return { listar, ligar, quitar, recalcularPresupuesto };
}

module.exports = { crearProyectoCotizacionesControlador };
