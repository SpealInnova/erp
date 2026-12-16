const reportesServicioTecnicoRepositorio = require("../repositorios/reportesServicioTecnicoRepositorio");
const equiposRepositorio = require("../repositorios/equiposRepositorio");
const clientesRepositorio = require("../repositorios/clientesRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const cambiosDisenoRepositorio = require("../repositorios/cambiosDisenoRepositorio");
const cambiosDiseno = require("./cambiosDiseno");
const comercial = require("../dominio/comercialEntrega");
const evaluacionFalla = require("../dominio/evaluacionFalla");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { insertarConCodigoUnico } = require("./codigoUnico");
const coherencia = require("./coherenciaProyecto");
const versiones = require("./versiones");
const { exigirPermiso } = require("./autorizacion");
const { ErrorEliminacionBloqueada } = require("../dominio/erroresVersiones");
const { formatearCodigoRST } = require("../dominio/codigoReporteServicio");
const {
  ErrorReporteNoEncontrado,
  ErrorEquipoNoExiste,
  ErrorClienteNoExiste,
  ErrorProyectoNoExiste,
  ErrorTecnicoInvalido,
} = require("../dominio/erroresReportesServicioTecnico");
const { ErrorEnlaceInconsistente } = require("../dominio/erroresEnlaces");
const { esActivo, TEXTO_ESTADO } = require("../dominio/estadoProyecto");

const TABLA = "reportes_servicio_tecnico";
const MAX_INTENTOS_CODIGO = 3;

async function generarNumeroReporte(pool) {
  const anio = new Date().getFullYear();
  const cantidadBase = await reportesServicioTecnicoRepositorio.contarPorAnio(pool, anio);

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const candidato = formatearCodigoRST(anio, cantidadBase + 1 + intento);
    const existente = await reportesServicioTecnicoRepositorio.buscarPorNumero(pool, candidato);
    if (!existente) {
      return candidato;
    }
  }
  throw new Error("No se pudo generar un número de reporte único");
}

// Todo reporte queda asociado a un proyecto. El equipo sale del registro de
// equipos (con o sin expediente). Si el reporte no indica proyecto, se toma el
// del equipo; si indica otro, debe ser del mismo cliente del equipo (p. ej. un
// contrato de mantenimiento). El cliente del reporte es el del proyecto.
// El proyecto debe estar activo si es nuevo para el reporte (al crearlo o al
// cambiarlo); proyectoAnteriorId es el que ya tenía al editarlo.
// Devuelve el id del proyecto con el que queda el reporte.
async function resolverReferencias(
  pool,
  { equipo_numero_serie, cliente_id, proyecto_id },
  proyectoAnteriorId = null
) {
  const equipo = await equiposRepositorio.buscarPorNumeroSerie(pool, equipo_numero_serie);
  if (!equipo) {
    throw new ErrorEquipoNoExiste();
  }
  const cliente = await clientesRepositorio.obtenerPorId(pool, cliente_id);
  if (!cliente) {
    throw new ErrorClienteNoExiste();
  }

  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyecto_id || equipo.proyecto_id);
  if (!proyecto) {
    if (proyecto_id) throw new ErrorProyectoNoExiste();
    throw new ErrorEnlaceInconsistente(
      `El proyecto del equipo ${equipo_numero_serie} ya no existe: indica un proyecto del mismo cliente para el reporte.`
    );
  }
  if (Number(proyecto.id) !== Number(proyectoAnteriorId) && !esActivo(proyecto.estado)) {
    if (proyecto_id) coherencia.exigirProyectoActivo(proyecto);
    throw new ErrorEnlaceInconsistente(
      `El proyecto del equipo ${equipo_numero_serie} (${proyecto.codigo_pry}) está ${TEXTO_ESTADO[proyecto.estado].toLowerCase()}: elige un proyecto activo del mismo cliente, p. ej. un contrato de mantenimiento.`
    );
  }
  await coherencia.exigirEquipoDelCliente(pool, equipo, proyecto);
  await coherencia.exigirClienteDelProyecto(pool, proyecto, cliente_id);
  return proyecto.id;
}

// El técnico del reporte debe ser un usuario activo.
async function exigirTecnico(pool, tecnicoId) {
  const tecnico = await usuariosRepositorio.buscarPorId(pool, tecnicoId);
  if (!tecnico || !tecnico.activo) {
    throw new ErrorTecnicoInvalido();
  }
}

// Falla en campo que afecta el diseño (Fase 4, dominio/comercialEntrega.js): el equipo debe
// tener expediente (modelo) que admita cambios y el reporte, hallazgos. Se valida antes de
// escribir el reporte.
async function exigirFallaLlevable(pool, { equipo_numero_serie, hallazgos }) {
  const equipo = await equiposRepositorio.buscarPorNumeroSerie(pool, equipo_numero_serie);
  const expediente =
    equipo && equipo.expediente_id
      ? await expedientesDisenoRepositorio.obtenerPorId(pool, equipo.expediente_id)
      : null;
  comercial.exigirFallaLlevable({ equipo, expediente, hallazgos });
  return expediente;
}

// Crea el cambio propuesto en el expediente del modelo, una sola vez por reporte: si ya
// existe no crea otro (así, guardar otra vez completa un cambio que no se alcanzó a crear).
async function llevarFallaAlExpediente(pool, reporte, usuarioId) {
  if (!reporte.afecta_diseno) return;
  if (await cambiosDisenoRepositorio.buscarPorReporte(pool, reporte.id)) return;
  const expediente = await exigirFallaLlevable(pool, reporte);
  await cambiosDiseno.crearCambio(pool, expediente.id, comercial.cambioPorFalla(reporte), usuarioId);
}

// Desde la 7b la falla no se marca al crear ni al editar: se evalúa (evaluarFalla).
async function crearReporte(pool, datos, usuarioId) {
  const proyectoId = await resolverReferencias(pool, datos);
  const tecnicoId = datos.tecnico_responsable_id || usuarioId;
  if (datos.tecnico_responsable_id) await exigirTecnico(pool, tecnicoId);

  const id = await insertarConCodigoUnico(
    "uq_reportes_servicio_numero",
    () => generarNumeroReporte(pool),
    (numero) =>
      reportesServicioTecnicoRepositorio.crear(pool, {
        ...datos,
        proyecto_id: proyectoId,
        numero_reporte: numero,
        tecnico_responsable_id: tecnicoId,
        created_by: usuarioId,
      })
  );
  const reporte = await reportesServicioTecnicoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: reporte,
  });
  await llevarFallaAlExpediente(pool, reporte, usuarioId);

  return conCambio(pool, reporte);
}

// El cambio propuesto que nació del reporte (Fase 4), o null, y la evaluación de la falla
// (Fase 7b), o null si no se ha evaluado.
async function conCambio(pool, reporte) {
  const evaluador = reporte.evaluado_por
    ? await usuariosRepositorio.buscarPorId(pool, reporte.evaluado_por)
    : null;
  return {
    ...reporte,
    cambio_diseno: await cambiosDisenoRepositorio.buscarPorReporte(pool, reporte.id),
    evaluacion: reporte.causa_falla
      ? {
          causa: reporte.causa_falla,
          texto: evaluacionFalla.textoCausa(reporte.causa_falla),
          analisis: reporte.analisis_falla,
          evaluado_por: reporte.evaluado_por,
          evaluado_por_nombre: evaluador ? evaluador.nombre : null,
          evaluado_en: reporte.evaluado_en,
        }
      : null,
  };
}

// La fila del reporte (auditoría y versiones).
async function obtenerFila(pool, id) {
  const reporte = await reportesServicioTecnicoRepositorio.obtenerPorId(pool, id);
  if (!reporte) {
    throw new ErrorReporteNoEncontrado();
  }
  return reporte;
}

// Para mostrarlo: con el cambio de diseño que nació de él.
async function obtenerReporte(pool, id) {
  return conCambio(pool, await obtenerFila(pool, id));
}

// Página de la lista con búsqueda y filtro; devuelve { filas, total }.
async function listarReportes(pool, { pagina, tamanoPagina, q, estado }) {
  return reportesServicioTecnicoRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    estado,
  });
}

// opciones.enVersion: dentro de la transacción de una nueva versión el cambio de diseño se
// crea después (crearCambio abre su propia transacción).
async function actualizarReporte(pool, id, datos, usuarioId, opciones = {}) {
  const anterior = await obtenerFila(pool, id);
  if (
    datos.tecnico_responsable_id &&
    datos.tecnico_responsable_id !== anterior.tecnico_responsable_id
  ) {
    await exigirTecnico(pool, datos.tecnico_responsable_id);
  }

  // Solo se revisan los enlaces si cambia alguno: editar hallazgos o fechas de
  // un reporte antiguo no debe quedar bloqueado por cómo se registró.
  let cambios = datos;
  if (datos.equipo_numero_serie || datos.cliente_id || datos.proyecto_id) {
    const cambiaEquipo =
      Boolean(datos.equipo_numero_serie) &&
      datos.equipo_numero_serie !== anterior.equipo_numero_serie;
    const proyectoId = await resolverReferencias(
      pool,
      {
        equipo_numero_serie: datos.equipo_numero_serie || anterior.equipo_numero_serie,
        cliente_id: datos.cliente_id || anterior.cliente_id,
        // con otro equipo y sin proyecto indicado, el proyecto sale del equipo nuevo
        proyecto_id: datos.proyecto_id || (cambiaEquipo ? null : anterior.proyecto_id),
      },
      anterior.proyecto_id
    );
    cambios = { ...datos, proyecto_id: proyectoId };
  }
  // Una falla que va a diseño y aún no llegó al expediente sigue pidiendo un equipo con
  // expediente y hallazgos.
  if (anterior.afecta_diseno && !(await cambiosDisenoRepositorio.buscarPorReporte(pool, id))) {
    await exigirFallaLlevable(pool, { ...anterior, ...cambios });
  }

  await reportesServicioTecnicoRepositorio.actualizar(pool, id, cambios);
  const actualizado = await reportesServicioTecnicoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });
  if (!opciones.enVersion) await llevarFallaAlExpediente(pool, actualizado, usuarioId);

  return conCambio(pool, actualizado);
}

// Evaluación técnica de la falla (Fase 7b, dominio/evaluacionFalla.js): la hace quien tiene
// evaluar_falla, sobre los hallazgos del reporte. Solo la causa "diseño" lleva la falla al
// expediente; con el cambio ya creado, la causa no deja de ser "diseño" (409).
async function evaluarFalla(pool, id, { causa_falla: causa, analisis_falla: analisis }, usuarioId) {
  await exigirPermiso(pool, usuarioId, evaluacionFalla.PERMISO_EVALUAR);
  const anterior = await obtenerFila(pool, id);
  evaluacionFalla.exigirEvaluable(anterior);
  const cambio = await cambiosDisenoRepositorio.buscarPorReporte(pool, id);
  evaluacionFalla.exigirCausaCambiable(cambio, causa);
  const afecta = evaluacionFalla.afectaDiseno(causa);
  if (afecta && !cambio) await exigirFallaLlevable(pool, anterior);

  await reportesServicioTecnicoRepositorio.actualizar(pool, id, {
    causa_falla: causa,
    analisis_falla: analisis,
    afecta_diseno: afecta,
    evaluado_por: usuarioId,
    evaluado_en: new Date(),
  });
  const actualizado = await obtenerFila(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });
  await llevarFallaAlExpediente(pool, actualizado, usuarioId);
  return conCambio(pool, actualizado);
}

// Un reporte de servicio es parte de la historia del equipo: no se elimina,
// se corrige con una nueva versión.
async function eliminarReporte(pool, id) {
  const reporte = await obtenerFila(pool, id);
  throw new ErrorEliminacionBloqueada(
    `El reporte ${reporte.numero_reporte} no se puede eliminar. Para corregirlo, crea una nueva versión.`
  );
}

async function crearVersionReporte(pool, id, { motivo, ...datos }, usuarioId) {
  await exigirPermiso(pool, usuarioId, "versionar_reporte");
  await versiones.crearNuevaVersion(pool, {
    tabla: TABLA,
    registroId: id,
    motivo,
    usuarioId,
    obtener: (conexion) => obtenerFila(conexion, id),
    actualizar: (conexion) =>
      actualizarReporte(conexion, id, datos, usuarioId, { enVersion: true }),
  });
  await llevarFallaAlExpediente(pool, await obtenerFila(pool, id), usuarioId);
  return obtenerReporte(pool, id);
}

module.exports = {
  crearReporte,
  crearVersionReporte,
  obtenerReporte,
  listarReportes,
  actualizarReporte,
  evaluarFalla,
  eliminarReporte,
};
