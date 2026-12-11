const verificacionesRepositorio = require("../repositorios/verificacionesRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const requisitosEntradaRepositorio = require("../repositorios/requisitosEntradaRepositorio");
const salidasDisenoRepositorio = require("../repositorios/salidasDisenoRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const { soloLigaPorRevisar } = require("../dominio/trazabilidadDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
  ErrorResponsableNoExiste,
} = require("../dominio/erroresExpedientesDiseno");
const { ErrorSalidaInvalida } = require("../dominio/erroresControlDiseno");
const { ErrorVerificacionNoEncontrada } = require("../dominio/erroresVerificaciones");
const { ErrorRequisitoInvalido } = require("../dominio/erroresTrazabilidad");

const TABLA = "verificaciones";

// Fase 6d: la salida relacionada es de este expediente (400) y el responsable existe.
async function exigirVinculos(pool, expedienteId, datos) {
  if (datos.salida_id) {
    const salida = await salidasDisenoRepositorio.obtenerPorId(pool, datos.salida_id);
    if (!salida || Number(salida.expediente_id) !== Number(expedienteId)) {
      throw new ErrorSalidaInvalida();
    }
  }
  if (
    datos.responsable_id &&
    !(await usuariosRepositorio.buscarPorId(pool, datos.responsable_id))
  ) {
    throw new ErrorResponsableNoExiste();
  }
}

// La verificación se liga a un requisito de este expediente por su id (Fase 3b); su nombre
// queda en requisito_verificado.
async function conRequisito(pool, expedienteId, datos) {
  await exigirVinculos(pool, expedienteId, datos);
  if (!datos.requisito_id) return datos;
  const requisito = await requisitosEntradaRepositorio.obtenerPorId(pool, datos.requisito_id);
  if (!requisito || Number(requisito.expediente_id) !== Number(expedienteId)) {
    throw new ErrorRequisitoInvalido();
  }
  return { ...datos, requisito_verificado: requisito.requisito };
}

async function obtenerExpediente(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) {
    throw new ErrorExpedienteNoEncontrado();
  }
  return expediente;
}

function asegurarEditable(expediente) {
  if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) {
    throw new ErrorExpedienteNoEditable();
  }
}

async function crearVerificacion(pool, expedienteId, datos, usuarioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  asegurarEditable(expediente);

  const id = await verificacionesRepositorio.crear(pool, expedienteId, {
    ...(await conRequisito(pool, expedienteId, datos)),
    created_by: usuarioId,
  });
  const verificacion = await verificacionesRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: verificacion,
  });

  return verificacion;
}

async function listarVerificaciones(pool, expedienteId) {
  await obtenerExpediente(pool, expedienteId);
  return verificacionesRepositorio.listarPorExpediente(pool, expedienteId);
}

async function obtenerVerificacion(pool, id) {
  const verificacion = await verificacionesRepositorio.obtenerPorId(pool, id);
  if (!verificacion) {
    throw new ErrorVerificacionNoEncontrada();
  }
  return verificacion;
}

async function actualizarVerificacion(pool, id, datos, usuarioId) {
  const anterior = await obtenerVerificacion(pool, id);
  const expediente = await obtenerExpediente(pool, anterior.expediente_id);
  // Una verificación anterior a la 3b sin requisito ("por revisar") se puede ligar aunque el
  // expediente ya esté liberado; lo demás, solo en pendiente.
  if (!soloLigaPorRevisar(datos, anterior, "requisito_id")) asegurarEditable(expediente);

  await verificacionesRepositorio.actualizar(
    pool,
    id,
    await conRequisito(pool, anterior.expediente_id, datos)
  );
  const actualizada = await verificacionesRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });

  return actualizada;
}

async function eliminarVerificacion(pool, id, usuarioId) {
  const anterior = await obtenerVerificacion(pool, id);
  const expediente = await obtenerExpediente(pool, anterior.expediente_id);
  asegurarEditable(expediente);

  await verificacionesRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

module.exports = {
  crearVerificacion,
  listarVerificaciones,
  obtenerVerificacion,
  actualizarVerificacion,
  eliminarVerificacion,
};
