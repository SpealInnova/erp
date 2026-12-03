const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const clientesRepositorio = require("../repositorios/clientesRepositorio");
const { ErrorEnlaceInconsistente } = require("../dominio/erroresEnlaces");
const { esActivo, TEXTO_ESTADO } = require("../dominio/estadoProyecto");

// Reglas que mantienen conectados los documentos con su proyecto: reportes de
// servicio y actas deben quedar a nombre del cliente del proyecto, sus equipos
// deben ser del mismo proyecto y un acta de cierre solo puede cerrar un acta
// de entrega de ese proyecto.

// Los documentos nuevos (o los que cambian de proyecto) solo se ligan a un
// proyecto activo: ni cerrado ni cancelado.
function exigirProyectoActivo(proyecto) {
  if (esActivo(proyecto.estado)) return;
  throw new ErrorEnlaceInconsistente(
    `El proyecto ${proyecto.codigo_pry} está ${TEXTO_ESTADO[proyecto.estado].toLowerCase()}: elige un proyecto activo.`
  );
}

// ¿El documento queda en otro proyecto? (datos.proyecto_id puede venir igual).
function cambiaDeProyecto(datos, anterior) {
  return Boolean(datos.proyecto_id) && Number(datos.proyecto_id) !== Number(anterior.proyecto_id);
}

async function codigoDeProyecto(pool, proyectoId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  return proyecto ? proyecto.codigo_pry : "otro proyecto";
}

async function exigirClienteDelProyecto(pool, proyecto, clienteId) {
  if (Number(clienteId) === Number(proyecto.cliente_id)) return;
  const cliente = await clientesRepositorio.obtenerPorId(pool, proyecto.cliente_id);
  const nombre = cliente ? cliente.nombre_razon_social : "registrado en el proyecto";
  throw new ErrorEnlaceInconsistente(
    `El proyecto ${proyecto.codigo_pry} es del cliente ${nombre}; el documento debe quedar a nombre de ese mismo cliente.`
  );
}

// equipo: fila de expedientes_diseno (al menos id y proyecto_id).
async function exigirEquipoDelProyecto(pool, equipo, numeroSerie, proyecto) {
  if (Number(equipo.proyecto_id) === Number(proyecto.id)) return;
  const codigo = await codigoDeProyecto(pool, equipo.proyecto_id);
  throw new ErrorEnlaceInconsistente(
    `El equipo con número de serie ${numeroSerie} pertenece al proyecto ${codigo}, no al ${proyecto.codigo_pry}.`
  );
}

// equipo: fila del registro de equipos. Un reporte de servicio puede quedar en
// cualquier proyecto del cliente dueño del equipo (p. ej. un contrato de
// mantenimiento posterior), no en uno de otro cliente.
async function exigirEquipoDelCliente(pool, equipo, proyecto) {
  if (Number(equipo.cliente_id) === Number(proyecto.cliente_id)) return;
  const cliente = await clientesRepositorio.obtenerPorId(pool, equipo.cliente_id);
  const nombre = cliente ? cliente.nombre_razon_social : "registrado en el equipo";
  throw new ErrorEnlaceInconsistente(
    `El equipo con número de serie ${equipo.numero_serie} es del cliente ${nombre}; el reporte debe quedar en un proyecto de ese cliente, y el ${proyecto.codigo_pry} es de otro.`
  );
}

async function exigirActaEntregaDelProyecto(pool, actaEntrega, proyecto) {
  if (Number(actaEntrega.proyecto_id) === Number(proyecto.id)) return;
  const codigo = await codigoDeProyecto(pool, actaEntrega.proyecto_id);
  throw new ErrorEnlaceInconsistente(
    `El acta de entrega ${actaEntrega.numero_acta} es del proyecto ${codigo}, no del ${proyecto.codigo_pry}.`
  );
}

module.exports = {
  exigirProyectoActivo,
  cambiaDeProyecto,
  exigirClienteDelProyecto,
  exigirEquipoDelProyecto,
  exigirEquipoDelCliente,
  exigirActaEntregaDelProyecto,
};
