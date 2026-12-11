// "Cargar los del FO-ID-001" (Fase 6d, decisiones del 2026-12-10): crea en una sección vacía
// del expediente las filas típicas del formato (src/dominio/plantillaFoId001.js).
//
// Todo o nada, en una transacción con el expediente bloqueado: solo con el expediente
// pendiente (409) y la sección sin registros (409). Cada fila queda auditada, con el
// responsable de diseño como responsable. Cargar los riesgos borra el resultado de la lista
// pre-liberación, igual que agregar un riesgo (Fase 6a).
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const requisitosEntradaRepositorio = require("../repositorios/requisitosEntradaRepositorio");
const salidasDisenoRepositorio = require("../repositorios/salidasDisenoRepositorio");
const validacionesRepositorio = require("../repositorios/validacionesRepositorio");
const riesgosDisenoRepositorio = require("../repositorios/riesgosDisenoRepositorio");
const transferenciasRepositorio = require("../repositorios/transferenciasRepositorio");
const repositorio = require("../repositorios/plantillaFoId001Repositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { invalidarResultado } = require("./gestionRiesgos");
const plantilla = require("../dominio/plantillaFoId001");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
} = require("../dominio/erroresExpedientesDiseno");
const { ErrorSeccionConRegistros } = require("../dominio/erroresControlDiseno");

const REPOSITORIOS = {
  requisitos: requisitosEntradaRepositorio,
  salidas: salidasDisenoRepositorio,
  validaciones: validacionesRepositorio,
  riesgos: riesgosDisenoRepositorio,
  transferencias: transferenciasRepositorio,
};

async function cargarSeccion(pool, expedienteId, seccion, usuarioId) {
  const { tabla } = plantilla.SECCIONES[seccion];
  const crud = REPOSITORIOS[seccion];
  const creados = await enTransaccion(pool, async (conexion) => {
    if (!(await expedientesDisenoRepositorio.bloquear(conexion, expedienteId))) {
      throw new ErrorExpedienteNoEncontrado();
    }
    const expediente = await expedientesDisenoRepositorio.obtenerPorId(conexion, expedienteId);
    if (!expediente) throw new ErrorExpedienteNoEncontrado();
    if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) throw new ErrorExpedienteNoEditable();
    if (await repositorio.contarRegistros(conexion, tabla, expedienteId)) {
      throw new ErrorSeccionConRegistros();
    }
    const filas = plantilla.filasDe(seccion, expediente.responsable_diseno_id);
    for (const fila of filas) {
      const id = await crud.crear(conexion, expedienteId, { ...fila, created_by: usuarioId });
      await auditoria.registrar(conexion, {
        tabla,
        registroId: id,
        accion: "crear",
        usuarioId,
        datosAnteriores: null,
        datosNuevos: await crud.obtenerPorId(conexion, id),
      });
    }
    if (seccion === "riesgos") await invalidarResultado(conexion, expediente, usuarioId);
    return filas.length;
  });
  return { seccion, creados };
}

module.exports = { cargarSeccion };
