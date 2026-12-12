// Configuración del módulo lógico del expediente (Fase 6d, decisiones del 2026-12-10;
// FO-ID-001, hoja "Configuración módulo"). Las reglas están en src/dominio/moduloLogico.js.
//
// Se edita como el resto del expediente: cualquiera con sesión, mientras está pendiente (si
// no, 409). Se guarda por partes, con el expediente bloqueado, y queda auditada.
//
// Fase 6e (decisiones del 2026-12-12): las 6 pruebas de funciones se guardan con la
// configuración. La aprueba el Director de Operaciones y Producción (aprobar_modulo_logico),
// distinto de quien la registró, con todo lo demás completo (409). Cambiar la configuración o
// una prueba borra la aprobación.
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const repositorio = require("../repositorios/moduloLogicoRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { exigirPermiso, exigirOtroAprobador } = require("./autorizacion");
const moduloLogico = require("../dominio/moduloLogico");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
  ErrorResponsableNoExiste,
} = require("../dominio/erroresExpedientesDiseno");
const { ErrorModuloIncompleto } = require("../dominio/erroresControlDiseno");

const TABLA = "configuraciones_modulo_logico";

// Las 6 funciones del formato con lo registrado de cada una.
function vistaPruebas(pruebas) {
  const porFuncion = new Map(pruebas.map((p) => [p.funcion, p]));
  return moduloLogico.PRUEBAS.map((p) => ({
    ...p,
    resultado_obtenido: porFuncion.get(p.clave)?.resultado_obtenido ?? null,
    cumple: porFuncion.get(p.clave)?.cumple ?? null,
  }));
}

async function obtenerModulo(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  const configuracion = await repositorio.obtener(pool, expedienteId);
  const pruebas = await repositorio.listarPruebas(pool, expedienteId);
  return {
    configuracion,
    pruebas: vistaPruebas(pruebas),
    ...moduloLogico.evaluar(configuracion, pruebas),
    falta_para_aprobar: moduloLogico.faltaParaAprobar(configuracion, pruebas),
    aprobacion:
      configuracion && configuracion.aprobado_por
        ? { por: configuracion.aprobado_por_nombre, en: configuracion.aprobado_en }
        : null,
    editable: expediente.estado_liberacion === ESTADOS.PENDIENTE,
  };
}

const comoTexto = (v) => (v === null || v === undefined ? "" : String(v));

// ¿Cambió algo de lo que se aprueba? (la configuración o una prueba)
function cambioAlgo(antes, despues, pruebasAntes, pruebasDespues) {
  const configCambio = moduloLogico.CAMPOS.some(
    (campo) => comoTexto(antes?.[campo]) !== comoTexto(despues?.[campo])
  );
  const firma = (pruebas) =>
    JSON.stringify(
      moduloLogico.CLAVES_PRUEBAS.map((clave) => {
        const p = pruebas.find((x) => x.funcion === clave) || {};
        return [comoTexto(p.resultado_obtenido), comoTexto(p.cumple)];
      })
    );
  return configCambio || firma(pruebasAntes) !== firma(pruebasDespues);
}

async function bloquearPendiente(conexion, expedienteId) {
  if (!(await expedientesDisenoRepositorio.bloquear(conexion, expedienteId))) {
    throw new ErrorExpedienteNoEncontrado();
  }
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(conexion, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) throw new ErrorExpedienteNoEditable();
}

async function guardarModulo(pool, expedienteId, datos, usuarioId) {
  if (
    datos.responsable_id &&
    !(await usuariosRepositorio.buscarPorId(pool, datos.responsable_id))
  ) {
    throw new ErrorResponsableNoExiste();
  }
  const { pruebas = [], ...configuracion } = datos;
  await enTransaccion(pool, async (conexion) => {
    await bloquearPendiente(conexion, expedienteId);
    const anterior = await repositorio.obtener(conexion, expedienteId);
    const pruebasAntes = await repositorio.listarPruebas(conexion, expedienteId);
    await repositorio.guardar(
      conexion,
      expedienteId,
      moduloLogico.normalizar(configuracion),
      usuarioId
    );
    for (const prueba of moduloLogico.normalizarPruebas(pruebas)) {
      await repositorio.guardarPrueba(conexion, expedienteId, prueba, usuarioId);
    }
    let nuevo = await repositorio.obtener(conexion, expedienteId);
    const pruebasDespues = await repositorio.listarPruebas(conexion, expedienteId);
    if (nuevo.aprobado_por && cambioAlgo(anterior, nuevo, pruebasAntes, pruebasDespues)) {
      await repositorio.quitarAprobacion(conexion, nuevo.id);
      nuevo = await repositorio.obtener(conexion, expedienteId);
    }
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: nuevo.id,
      accion: anterior ? "actualizar" : "crear",
      usuarioId,
      datosAnteriores: anterior ? { ...anterior, pruebas: pruebasAntes } : null,
      datosNuevos: { ...nuevo, pruebas: pruebasDespues },
    });
  });
  return obtenerModulo(pool, expedienteId);
}

async function aprobarModulo(pool, expedienteId, usuarioId) {
  const usuario = await exigirPermiso(pool, usuarioId, "aprobar_modulo_logico");
  await enTransaccion(pool, async (conexion) => {
    await bloquearPendiente(conexion, expedienteId);
    const configuracion = await repositorio.obtener(conexion, expedienteId);
    const pruebas = await repositorio.listarPruebas(conexion, expedienteId);
    const faltan = moduloLogico.faltaParaAprobar(configuracion, pruebas);
    if (faltan.length) throw new ErrorModuloIncompleto(faltan);
    exigirOtroAprobador(usuario, configuracion.created_by);
    if (configuracion.aprobado_por) return;
    await repositorio.aprobar(conexion, configuracion.id, usuarioId);
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: configuracion.id,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: configuracion,
      datosNuevos: await repositorio.obtener(conexion, expedienteId),
    });
  });
  return obtenerModulo(pool, expedienteId);
}

module.exports = { obtenerModulo, guardarModulo, aprobarModulo };
