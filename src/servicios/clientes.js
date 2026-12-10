const clientesRepositorio = require("../repositorios/clientesRepositorio");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { faltantesCliente } = require("../dominio/datosObligatorios");
const { ErrorClienteNoEncontrado, ErrorIdentificacionDuplicada } = require("../dominio/erroresClientes");
const { ErrorEliminacionBloqueada } = require("../dominio/erroresVersiones");

const TABLA = "clientes";

async function crearCliente(pool, datos, usuarioId) {
  const existente = await clientesRepositorio.buscarPorNumeroIdentificacion(
    pool,
    datos.numero_identificacion
  );
  if (existente) {
    throw new ErrorIdentificacionDuplicada();
  }

  const id = await clientesRepositorio.crear(pool, { ...datos, created_by: usuarioId });
  const cliente = await clientesRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: cliente,
  });

  return cliente;
}

async function obtenerCliente(pool, id) {
  const cliente = await clientesRepositorio.obtenerPorId(pool, id);
  if (!cliente) {
    throw new ErrorClienteNoEncontrado();
  }
  return cliente;
}

const conFaltantes = (cliente) => ({ ...cliente, faltantes: faltantesCliente(cliente) });

// Para mostrarlo: con los datos obligatorios que le faltan (la auditoría usa
// obtenerCliente, sin ellos).
async function obtenerClienteConFaltantes(pool, id) {
  return conFaltantes(await obtenerCliente(pool, id));
}

// Página de la lista con búsqueda y filtro; devuelve { filas, total }.
async function listarClientes(pool, { pagina, tamanoPagina, q, faltantes }) {
  const { filas, total } = await clientesRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    conFaltantes: faltantes,
  });
  return {
    total,
    filas: filas.map((c) => ({ ...conFaltantes(c), valor_aceptado: Number(c.valor_aceptado) })),
  };
}

async function actualizarCliente(pool, id, datos, usuarioId) {
  const clienteAnterior = await obtenerCliente(pool, id);

  if (datos.numero_identificacion) {
    const existente = await clientesRepositorio.buscarPorNumeroIdentificacion(
      pool,
      datos.numero_identificacion,
      id
    );
    if (existente) {
      throw new ErrorIdentificacionDuplicada();
    }
  }

  await clientesRepositorio.actualizar(pool, id, datos);
  const clienteActualizado = await clientesRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: clienteAnterior,
    datosNuevos: clienteActualizado,
  });

  return clienteActualizado;
}

const NOMBRES_DOCUMENTOS = { proyectos: "proyectos", cotizaciones: "cotizaciones", equipos: "equipos" };

// Un cliente con proyectos, cotizaciones o equipos no se elimina (Fase 5, D15.b): quedarían
// apuntando a un cliente borrado.
async function exigirSinDocumentos(pool, cliente) {
  const conteo = await clientesRepositorio.contarDocumentos(pool, cliente.id);
  const presentes = Object.entries(conteo).filter(([, n]) => n > 0);
  if (presentes.length === 0) return;
  const lista = presentes.map(([clave, n]) => `${n} ${NOMBRES_DOCUMENTOS[clave]}`).join(", ");
  throw new ErrorEliminacionBloqueada(
    `El cliente ${cliente.nombre_razon_social} no se puede eliminar porque tiene ${lista}.`,
    { documentos: conteo }
  );
}

async function eliminarCliente(pool, id, usuarioId) {
  const clienteAnterior = await obtenerCliente(pool, id);
  await exigirSinDocumentos(pool, clienteAnterior);
  await clientesRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: clienteAnterior,
    datosNuevos: null,
  });
}

module.exports = {
  crearCliente,
  obtenerCliente,
  obtenerClienteConFaltantes,
  listarClientes,
  actualizarCliente,
  eliminarCliente,
};
