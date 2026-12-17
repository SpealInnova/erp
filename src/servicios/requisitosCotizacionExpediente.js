// "Cargar los de la cotización" (Fase 7d, decisiones del usuario del 2026-12-17; fila 3.1): los
// requisitos técnicos que el cliente pidió en las cotizaciones aceptadas del proyecto que creó el
// expediente pasan a sus requisitos de entrada (fuente "cliente"), sin repetir los que ya están
// (src/dominio/requisitosCotizacion.js).
//
// Todo o nada, en una transacción con el expediente bloqueado: solo con el expediente pendiente
// (409) y con algo nuevo que cargar (409). Cada fila queda auditada. Lo hace cualquiera con
// sesión, igual que editar el expediente.
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const requisitosEntradaRepositorio = require("../repositorios/requisitosEntradaRepositorio");
const cotizacionRequisitosRepositorio = require("../repositorios/cotizacionRequisitosRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { requisitosPorCargar } = require("../dominio/requisitosCotizacion");
const { ESTADOS: ESTADOS_COTIZACION } = require("../dominio/estadoCotizacion");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
} = require("../dominio/erroresExpedientesDiseno");
const { ErrorSinRequisitosCotizacion } = require("../dominio/erroresControlDiseno");

const TABLA = "requisitos_entrada";

async function pendientesDe(conexion, expediente) {
  const deCotizacion = await cotizacionRequisitosRepositorio.listarDeProyecto(
    conexion,
    expediente.proyecto_id,
    { estados: [ESTADOS_COTIZACION.ACEPTADA] }
  );
  const existentes = await requisitosEntradaRepositorio.listarPorExpediente(
    conexion,
    expediente.id
  );
  return requisitosPorCargar(deCotizacion, existentes);
}

// Lo que se cargaría: { por_cargar: [{ requisito, fuente }], editable }.
async function porCargar(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  return {
    por_cargar: await pendientesDe(pool, expediente),
    editable: expediente.estado_liberacion === ESTADOS.PENDIENTE,
  };
}

async function cargar(pool, expedienteId, usuarioId) {
  const creados = await enTransaccion(pool, async (conexion) => {
    if (!(await expedientesDisenoRepositorio.bloquear(conexion, expedienteId))) {
      throw new ErrorExpedienteNoEncontrado();
    }
    const expediente = await expedientesDisenoRepositorio.obtenerPorId(conexion, expedienteId);
    if (!expediente) throw new ErrorExpedienteNoEncontrado();
    if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) throw new ErrorExpedienteNoEditable();
    const nuevos = await pendientesDe(conexion, expediente);
    if (nuevos.length === 0) throw new ErrorSinRequisitosCotizacion();
    for (const fila of nuevos) {
      const id = await requisitosEntradaRepositorio.crear(conexion, expedienteId, {
        ...fila,
        created_by: usuarioId,
      });
      await auditoria.registrar(conexion, {
        tabla: TABLA,
        registroId: id,
        accion: "crear",
        usuarioId,
        datosAnteriores: null,
        datosNuevos: await requisitosEntradaRepositorio.obtenerPorId(conexion, id),
      });
    }
    return nuevos.length;
  });
  return { creados };
}

module.exports = { porCargar, cargar };
