const cambiosDisenoRepositorio = require("../repositorios/cambiosDisenoRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const requisicionItemsRepositorio = require("../repositorios/requisicionItemsRepositorio");
const equiposRepositorio = require("../repositorios/equiposRepositorio");
const impactoCambioRepositorio = require("../repositorios/impactoCambioRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const trazabilidad = require("../dominio/trazabilidadDiseno");
const impacto = require("../dominio/impactoCambio");
const { exigirPermiso, exigirOtroAprobador } = require("./autorizacion");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
} = require("../dominio/erroresExpedientesDiseno");
const { ErrorCambioNoEncontrado } = require("../dominio/erroresCambiosDiseno");
const { ErrorImpactoIncompleto } = require("../dominio/erroresImpactoCambio");

const TABLA = "cambios_diseno";

async function obtenerExpediente(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) {
    throw new ErrorExpedienteNoEncontrado();
  }
  return expediente;
}

// Los ajustes a un diseño ya liberado se registran y se deciden como cambio.
const ADMITEN_CAMBIOS = [ESTADOS.PENDIENTE, ESTADOS.APROBADO, ESTADOS.APROBADO_CON_RESTRICCIONES];

function asegurarAdmiteCambios(expediente) {
  if (!ADMITEN_CAMBIOS.includes(expediente.estado_liberacion)) {
    throw new ErrorExpedienteNoEditable();
  }
}

// Ya liberado, un cambio no se elimina: queda su trazabilidad.
function asegurarEditable(expediente) {
  if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) {
    throw new ErrorExpedienteNoEditable();
  }
}

const DECISIONES = ["aprobado", "rechazado"];

// Decidir un cambio (aprobarlo o rechazarlo) exige el permiso aprobar_diseno y
// que lo decida alguien distinto de quien lo creó. Modificar uno ya decidido
// también exige el permiso. "anterior" es null en un alta (el creador es el
// propio usuario).
async function exigirPermisoDeDecision(pool, datos, anterior, usuarioId) {
  const estadoAnterior = anterior ? anterior.estado : "pendiente";
  const decide = DECISIONES.includes(datos.estado) && datos.estado !== estadoAnterior;
  const tocaDecidido = DECISIONES.includes(estadoAnterior);
  if (!decide && !tocaDecidido) {
    return;
  }
  const usuario = await exigirPermiso(pool, usuarioId, "aprobar_diseno");
  if (decide) {
    exigirOtroAprobador(usuario, anterior ? anterior.created_by : usuarioId);
  }
}

// Quién aprobó y cuándo se registra solo al pasar a "aprobado" (reenviar el
// mismo estado no lo cambia); al salir de "aprobado" se limpia.
function conAprobacionAutomatica(datos, usuarioId, estadoAnterior = null) {
  if (!datos.estado || datos.estado === estadoAnterior) {
    return datos;
  }
  if (datos.estado === "aprobado") {
    return { ...datos, aprobado_por: usuarioId, aprobado_en: new Date() };
  }
  return { ...datos, aprobado_por: null, aprobado_en: null };
}

// Fase 6c: aprobar exige la evaluación de impacto completa (dominio/impactoCambio.js). Se lee
// dentro de la transacción, con el cambio bloqueado: no se cruza con una edición de la
// evaluación (src/servicios/impactoCambio.js también lo bloquea).
async function exigirImpactoCompleto(conexion, cambioId) {
  const cambio = await cambiosDisenoRepositorio.obtenerPorId(conexion, cambioId);
  const respuestas = await impactoCambioRepositorio.listarPorCambio(conexion, cambioId);
  const { completo, faltan } = impacto.evaluar(cambio, respuestas);
  if (!completo) throw new ErrorImpactoIncompleto(faltan);
}

// Escribe el cambio (escribir(conexion) devuelve su id) y, si pasa a "aprobado", exige la
// evaluación de impacto (Fase 6c) y sube la versión del diseño (Fase 3b,
// dominio/trazabilidadDiseno.js). Todo en una transacción con el expediente y el cambio
// bloqueados: dos aprobaciones a la vez no dejan la misma versión y la misma aprobación no la
// sube dos veces. Devuelve { id, version } (version: la nueva o null).
async function escribirConVersion(pool, expedienteId, estadoNuevo, escribir, cambioId = null) {
  return enTransaccion(pool, async (conexion) => {
    const expediente = await expedientesDisenoRepositorio.bloquear(conexion, expedienteId);
    const antes = cambioId ? await cambiosDisenoRepositorio.bloquear(conexion, cambioId) : null;
    const id = await escribir(conexion);
    if (impacto.exigeEvaluacion(antes ? antes.estado : null, estadoNuevo)) {
      await exigirImpactoCompleto(conexion, id);
    }
    const version = trazabilidad.versionAlDecidir({
      estadoAnterior: antes ? antes.estado : null,
      estadoNuevo,
      versionDelCambio: antes ? antes.version_nueva : null,
      versionVigente: expediente.version_diseno,
    });
    if (version) {
      await cambiosDisenoRepositorio.fijarVersion(conexion, id, version);
      await expedientesDisenoRepositorio.fijarVersion(conexion, expedienteId, version);
    }
    return { id, version };
  });
}

// La versión nueva del expediente queda en la auditoría.
async function auditarVersion(pool, expedienteAntes, usuarioId) {
  const despues = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteAntes.id);
  await auditoria.registrar(pool, {
    tabla: "expedientes_diseno",
    registroId: expedienteAntes.id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: expedienteAntes,
    datosNuevos: despues,
  });
}

async function crearCambio(pool, expedienteId, datos, usuarioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  asegurarAdmiteCambios(expediente);
  await exigirPermisoDeDecision(pool, datos, null, usuarioId);

  const cantidadActual = await cambiosDisenoRepositorio.contarPorExpediente(pool, expedienteId);
  const numero = cantidadActual + 1;

  const datosCompletos = conAprobacionAutomatica(
    { ...datos, estado: datos.estado || "pendiente", numero },
    usuarioId
  );

  const { id, version } = await escribirConVersion(pool, expedienteId, datosCompletos.estado, (c) =>
    cambiosDisenoRepositorio.crear(c, expedienteId, { ...datosCompletos, created_by: usuarioId })
  );
  const cambio = await cambiosDisenoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: cambio,
  });
  if (version) await auditarVersion(pool, expediente, usuarioId);

  return cambio;
}

// Cada cambio trae cómo va su evaluación de impacto (Fase 6c: completo, faltan y si se puede
// editar). Cada cambio aprobado con versión dice qué quedó con la versión anterior (Fase 3b):
// requisiciones (por sus líneas de la BOM) y equipos hechos antes de esa versión.
async function listarCambios(pool, expedienteId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const filas = await cambiosDisenoRepositorio.listarPorExpediente(pool, expedienteId);
  const respuestas = await impactoCambioRepositorio.listarPorExpediente(pool, expedienteId);
  const cambios = filas.map((c) => ({
    ...c,
    impacto: {
      ...impacto.evaluar(
        c,
        respuestas.filter((r) => r.cambio_id === c.id)
      ),
      editable: !impacto.motivoNoEditable(c, expediente),
    },
  }));
  if (!cambios.some((c) => c.version_nueva)) return cambios;
  const [lineas, equipos] = await Promise.all([
    requisicionItemsRepositorio.listarDeBomExpediente(pool, expedienteId),
    equiposRepositorio.listarPorExpediente(pool, expedienteId),
  ]);
  const deEquipos = equipos.map((q) => ({ ...q, codigo_pry: q.proyecto_codigo }));
  return cambios.map((c) =>
    c.version_nueva
      ? {
          ...c,
          con_version_anterior: trazabilidad.conVersionAnterior(c.version_nueva, {
            lineas,
            equipos: deEquipos,
          }),
        }
      : c
  );
}

async function obtenerCambio(pool, id) {
  const cambio = await cambiosDisenoRepositorio.obtenerPorId(pool, id);
  if (!cambio) {
    throw new ErrorCambioNoEncontrado();
  }
  return cambio;
}

async function actualizarCambio(pool, id, datos, usuarioId) {
  const anterior = await obtenerCambio(pool, id);
  const expediente = await obtenerExpediente(pool, anterior.expediente_id);
  asegurarAdmiteCambios(expediente);
  await exigirPermisoDeDecision(pool, datos, anterior, usuarioId);

  const datosCompletos = conAprobacionAutomatica(datos, usuarioId, anterior.estado);

  const { version } = await escribirConVersion(
    pool,
    anterior.expediente_id,
    datosCompletos.estado || anterior.estado,
    async (c) => {
      await cambiosDisenoRepositorio.actualizar(c, id, datosCompletos);
      return id;
    },
    id
  );
  const actualizado = await cambiosDisenoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });
  if (version) await auditarVersion(pool, expediente, usuarioId);

  return actualizado;
}

async function eliminarCambio(pool, id, usuarioId) {
  const anterior = await obtenerCambio(pool, id);
  const expediente = await obtenerExpediente(pool, anterior.expediente_id);
  asegurarEditable(expediente);

  await cambiosDisenoRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

module.exports = { crearCambio, listarCambios, obtenerCambio, actualizarCambio, eliminarCambio };
