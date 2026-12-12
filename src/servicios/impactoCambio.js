// Evaluación de impacto de un cambio de diseño (Fase 6c, FO-ID-001 hoja Cambios). Las reglas
// están en src/dominio/impactoCambio.js; aprobar el cambio la exige completa
// (src/servicios/cambiosDiseno.js). La edita cualquiera con sesión mientras el cambio está
// pendiente, también en un expediente liberado.
const cambiosDisenoRepositorio = require("../repositorios/cambiosDisenoRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const riesgosDisenoRepositorio = require("../repositorios/riesgosDisenoRepositorio");
const repositorio = require("../repositorios/impactoCambioRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const impacto = require("../dominio/impactoCambio");
const { ErrorExpedienteNoEncontrado } = require("../dominio/erroresExpedientesDiseno");
const { ErrorCambioNoEncontrado } = require("../dominio/erroresCambiosDiseno");
const {
  ErrorImpactoNoEditable,
  ErrorRiesgoAfectadoInvalido,
} = require("../dominio/erroresImpactoCambio");

const DATOS_DEL_CAMBIO = [
  "documentos_afectados",
  "riesgo_id",
  "requiere_verificacion",
  "requiere_validacion",
  "justificacion_tecnica",
  "observaciones",
];

async function obtenerExpediente(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  return expediente;
}

// El cambio, solo si es de este expediente; bloqueado (FOR UPDATE) cuando se va a editar.
async function cambioDelExpediente(conexion, expedienteId, cambioId, { bloquear = false } = {}) {
  const cambio = bloquear
    ? await cambiosDisenoRepositorio.bloquear(conexion, cambioId)
    : await cambiosDisenoRepositorio.obtenerPorId(conexion, cambioId);
  if (!cambio || cambio.expediente_id !== expedienteId) throw new ErrorCambioNoEncontrado();
  return cambio;
}

// Lo que pinta el diálogo: las preguntas con su respuesta, los datos del cambio, los riesgos
// del expediente para elegir el afectado y si se puede editar.
function vista(cambio, expediente, respuestas, riesgos) {
  const porPregunta = new Map(respuestas.map((r) => [r.pregunta, r]));
  const opciones = riesgos.map((r) => ({ id: r.id, peligro: r.peligro }));
  if (cambio.riesgo_id && !opciones.some((r) => r.id === cambio.riesgo_id)) {
    opciones.push({ id: cambio.riesgo_id, peligro: `Riesgo N.° ${cambio.riesgo_id} (eliminado)` });
  }
  const motivo = impacto.motivoNoEditable(cambio, expediente);
  return {
    cambio_id: cambio.id,
    numero: cambio.numero,
    estado: cambio.estado,
    preguntas: impacto.PREGUNTAS.map((p) => ({
      ...p,
      respuesta: porPregunta.get(p.clave)?.respuesta ?? null,
      observaciones: porPregunta.get(p.clave)?.observaciones ?? null,
    })),
    ...Object.fromEntries(DATOS_DEL_CAMBIO.map((campo) => [campo, cambio[campo] ?? null])),
    riesgos: opciones,
    ...impacto.evaluar(cambio, respuestas),
    editable: !motivo,
    solo_lectura: motivo,
  };
}

async function obtenerImpacto(pool, expedienteId, cambioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const cambio = await cambioDelExpediente(pool, expedienteId, cambioId);
  const respuestas = await repositorio.listarPorCambio(pool, cambioId);
  const riesgos = await riesgosDisenoRepositorio.listarPorExpediente(pool, expedienteId);
  return vista(cambio, expediente, respuestas, riesgos);
}

const sinDato = (v) => (v === "" || v === undefined ? null : v);

// Guarda por partes: solo las preguntas y los datos que llegan. En una transacción con el
// cambio bloqueado, igual que su aprobación (no se cruzan).
async function guardarImpacto(pool, expedienteId, cambioId, datos, usuarioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  if (datos.riesgo_id) {
    const riesgo = await riesgosDisenoRepositorio.obtenerPorId(pool, Number(datos.riesgo_id));
    if (!riesgo || riesgo.expediente_id !== expedienteId) throw new ErrorRiesgoAfectadoInvalido();
  }

  const { antes, despues } = await enTransaccion(pool, async (conexion) => {
    const cambio = await cambioDelExpediente(conexion, expedienteId, cambioId, { bloquear: true });
    const motivo = impacto.motivoNoEditable(cambio, expediente);
    if (motivo) throw new ErrorImpactoNoEditable(motivo);

    const respuestasAntes = await repositorio.listarPorCambio(conexion, cambioId);
    for (const r of datos.respuestas || []) {
      await repositorio.guardarRespuesta(
        conexion,
        cambioId,
        {
          pregunta: r.pregunta,
          respuesta: sinDato(r.respuesta),
          observaciones: sinDato(r.observaciones),
        },
        usuarioId
      );
    }
    const campos = Object.fromEntries(
      DATOS_DEL_CAMBIO.filter((campo) => campo in datos).map((campo) => [
        campo,
        campo === "riesgo_id" && datos[campo] ? Number(datos[campo]) : sinDato(datos[campo]),
      ])
    );
    await cambiosDisenoRepositorio.actualizar(conexion, cambioId, campos);

    return {
      antes: { ...cambio, impacto: respuestasAntes },
      despues: {
        ...(await cambiosDisenoRepositorio.obtenerPorId(conexion, cambioId)),
        impacto: await repositorio.listarPorCambio(conexion, cambioId),
      },
    };
  });

  await auditoria.registrar(pool, {
    tabla: "cambios_diseno",
    registroId: cambioId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: antes,
    datosNuevos: despues,
  });
  return obtenerImpacto(pool, expedienteId, cambioId);
}

module.exports = { obtenerImpacto, guardarImpacto };
