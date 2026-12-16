const proyectoModelos = require("../servicios/proyectoModelos");
const {
  agregarModeloSchema,
  cambiarCantidadSchema,
  registrarEquipoSchema,
  registrarFatSchema,
} = require("../validaciones/proyectoModelosSchemas");

function crearProyectoModelosControlador(pool) {
  async function listar(req, res) {
    const resultado = await proyectoModelos.listarModelos(pool, Number(req.params.proyectoId));
    res.status(200).json(resultado);
  }

  async function agregar(req, res) {
    const datos = agregarModeloSchema.parse(req.body);
    const modelo = await proyectoModelos.agregarModelo(
      pool,
      Number(req.params.proyectoId),
      datos,
      req.usuario.id
    );
    res.status(201).json({ modelo });
  }

  async function cambiarCantidad(req, res) {
    const datos = cambiarCantidadSchema.parse(req.body);
    const modelo = await proyectoModelos.cambiarCantidad(
      pool,
      Number(req.params.proyectoId),
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(200).json({ modelo });
  }

  async function quitar(req, res) {
    await proyectoModelos.quitarModelo(
      pool,
      Number(req.params.proyectoId),
      Number(req.params.id),
      req.usuario.id
    );
    res.status(204).send();
  }

  async function registrarEquipo(req, res) {
    const datos = registrarEquipoSchema.parse(req.body);
    const equipo = await proyectoModelos.registrarEquipo(
      pool,
      Number(req.params.proyectoId),
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(201).json({ equipo });
  }

  async function registrarFat(req, res) {
    const datos = registrarFatSchema.parse(req.body);
    const fat = await proyectoModelos.registrarFat(
      pool,
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(201).json({ fat });
  }

  // Fase 7b: el protocolo FAT del equipo y sus pruebas con los criterios.
  async function protocoloFat(req, res) {
    res.status(200).json(await proyectoModelos.protocoloFat(pool, Number(req.params.id)));
  }

  async function listarFat(req, res) {
    res.status(200).json({ pruebas: await proyectoModelos.listarFat(pool, Number(req.params.id)) });
  }

  return {
    listar,
    agregar,
    cambiarCantidad,
    quitar,
    registrarEquipo,
    registrarFat,
    protocoloFat,
    listarFat,
  };
}

module.exports = { crearProyectoModelosControlador };
