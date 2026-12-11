// Configuración del módulo lógico del expediente (Fase 6d, decisiones del 2026-12-10;
// FO-ID-001, hoja "Configuración módulo"). Las reglas están en src/dominio/moduloLogico.js.
//
// Se edita como el resto del expediente: cualquiera con sesión, mientras está pendiente (si
// no, 409). Se guarda por partes, con el expediente bloqueado, y queda auditada.
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const repositorio = require("../repositorios/moduloLogicoRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const moduloLogico = require("../dominio/moduloLogico");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
  ErrorResponsableNoExiste,
} = require("../dominio/erroresExpedientesDiseno");

const TABLA = "configuraciones_modulo_logico";

async function obtenerModulo(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  const configuracion = await repositorio.obtener(pool, expedienteId);
  return {
    configuracion,
    ...moduloLogico.evaluar(configuracion),
    editable: expediente.estado_liberacion === ESTADOS.PENDIENTE,
  };
}

async function guardarModulo(pool, expedienteId, datos, usuarioId) {
  if (
    datos.responsable_id &&
    !(await usuariosRepositorio.buscarPorId(pool, datos.responsable_id))
  ) {
    throw new ErrorResponsableNoExiste();
  }
  await enTransaccion(pool, async (conexion) => {
    if (!(await expedientesDisenoRepositorio.bloquear(conexion, expedienteId))) {
      throw new ErrorExpedienteNoEncontrado();
    }
    const expediente = await expedientesDisenoRepositorio.obtenerPorId(conexion, expedienteId);
    if (!expediente) throw new ErrorExpedienteNoEncontrado();
    if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) throw new ErrorExpedienteNoEditable();
    const anterior = await repositorio.obtener(conexion, expedienteId);
    await repositorio.guardar(conexion, expedienteId, moduloLogico.normalizar(datos), usuarioId);
    const nuevo = await repositorio.obtener(conexion, expedienteId);
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: nuevo.id,
      accion: anterior ? "actualizar" : "crear",
      usuarioId,
      datosAnteriores: anterior,
      datosNuevos: nuevo,
    });
  });
  return obtenerModulo(pool, expedienteId);
}

module.exports = { obtenerModulo, guardarModulo };
