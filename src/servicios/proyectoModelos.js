const proyectoModelosRepositorio = require("../repositorios/proyectoModelosRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const equiposRepositorio = require("../repositorios/equiposRepositorio");
const pruebasFatRepositorio = require("../repositorios/pruebasFatRepositorio");
const pruebasFatCriteriosRepositorio = require("../repositorios/pruebasFatCriteriosRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const coherencia = require("./coherenciaProyecto");
const equiposServicio = require("./equipos");
const proyectoActividades = require("./proyectoActividades");
const { enTransaccion } = require("./transaccion");
const modelos = require("../dominio/modelosProyecto");
const fatCriterios = require("../dominio/fatCriterios");
const { identificacionDiseno } = require("../dominio/trazabilidadDiseno");
const { ErrorProyectoNoEncontrado } = require("../dominio/erroresProyectos");
const { ErrorExpedienteNoEncontrado } = require("../dominio/erroresExpedientesDiseno");
const { ErrorEquipoNoEncontrado } = require("../dominio/erroresEquipos");
const {
  ErrorLineaModeloNoEncontrada,
  ErrorModeloNoCabe,
  ErrorResponsableFatInvalido,
} = require("../dominio/erroresModelos");

/* "Equipos a fabricar" de un proyecto (Fase 3a): qué modelos lleva (expedientes de diseño,
   uno por modelo y reutilizables), cuántos equipos de cada uno, los equipos registrados con
   su serial y la prueba FAT de cada equipo. Las reglas están en dominio/modelosProyecto.js.
   Lo hace cualquiera con sesión, igual que editar el proyecto (decisión del 2026-12-09). */

const TABLA = "proyecto_modelos";
const TABLA_FAT = "pruebas_fat";

// Las actividades que se marcan solas ("Liberar información para compras", "Aprobar prueba
// FAT") dependen de los modelos, los equipos y su FAT (requisitosDeFase.js).
const sincronizar = (pool, proyectoId, usuarioId) =>
  proyectoActividades.sincronizarConDocumentos(pool, proyectoId, usuarioId);

async function obtenerProyecto(pool, proyectoId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  if (!proyecto) throw new ErrorProyectoNoEncontrado();
  return proyecto;
}

async function obtenerLinea(pool, proyectoId, lineaId) {
  const linea = await proyectoModelosRepositorio.obtener(pool, proyectoId, lineaId);
  if (!linea) throw new ErrorLineaModeloNoEncontrada();
  return linea;
}

// Los modelos del proyecto con sus equipos, la última FAT de cada uno y el avance; más los
// hechos de las fases (expediente_liberado, equipo, fat_conforme).
async function listarModelos(pool, proyectoId) {
  await obtenerProyecto(pool, proyectoId);
  const lineas = await proyectoModelosRepositorio.listarDeProyecto(pool, proyectoId);
  const equipos = (await equiposRepositorio.listarDeProyecto(pool, proyectoId)).filter(
    (e) => e.expediente_id
  );
  const fats = await pruebasFatRepositorio.listarPorEquipos(
    pool,
    equipos.map((e) => e.id)
  );
  const estado = modelos.estadoDeModelos({ lineas, equipos, fats });
  const ultimas = modelos.ultimaFatPorEquipo(fats);
  const filas = lineas.map((linea, i) => ({
    ...linea,
    ...estado.avance[i],
    liberado: modelos.estaLiberado(linea.estado_liberacion),
    equipos: equipos
      .filter((e) => Number(e.expediente_id) === Number(linea.expediente_id))
      .map((e) => ({
        ...e,
        fat: ultimas.get(Number(e.id)) || null,
        pruebas_fat: fats.filter((f) => Number(f.equipo_id) === Number(e.id)).length,
      })),
  }));
  return {
    modelos: filas,
    hechos: {
      expediente_liberado: estado.expediente_liberado,
      equipo: estado.equipo,
      fat_conforme: estado.fat_conforme,
    },
  };
}

// Agrega un modelo (expediente existente) al proyecto. El expediente no puede estar
// rechazado ni repetido en el proyecto.
async function agregarModelo(
  pool,
  proyectoId,
  { expediente_id: expedienteId, cantidad },
  usuarioId
) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  coherencia.exigirProyectoActivo(proyecto);
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  modelos.exigirExpedienteUsable(expediente);
  if (await proyectoModelosRepositorio.buscarPorExpediente(pool, proyectoId, expedienteId)) {
    throw new ErrorModeloNoCabe(
      `${expediente.codigo_expediente} ya está en el proyecto: cambia su cantidad en vez de agregarlo otra vez.`
    );
  }
  const id = await proyectoModelosRepositorio.crear(pool, {
    proyectoId,
    expedienteId,
    cantidad,
    usuarioId,
  });
  const linea = await proyectoModelosRepositorio.obtener(pool, proyectoId, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: linea,
  });
  await sincronizar(pool, proyectoId, usuarioId);
  return linea;
}

// Cambia cuántos equipos del modelo lleva el proyecto; no baja de los ya registrados.
async function cambiarCantidad(pool, proyectoId, lineaId, { cantidad }, usuarioId) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  coherencia.exigirProyectoActivo(proyecto);
  const resultado = await enTransaccion(pool, async (conexion) => {
    await proyectoModelosRepositorio.bloquear(conexion, lineaId);
    const anterior = await obtenerLinea(conexion, proyectoId, lineaId);
    const registrados = await equiposRepositorio.contarDeLinea(
      conexion,
      proyectoId,
      anterior.expediente_id
    );
    modelos.exigirCantidad(anterior, cantidad, registrados);
    await proyectoModelosRepositorio.actualizarCantidad(conexion, lineaId, cantidad, usuarioId);
    const linea = await proyectoModelosRepositorio.obtener(conexion, proyectoId, lineaId);
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: lineaId,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: anterior,
      datosNuevos: linea,
    });
    return linea;
  });
  await sincronizar(pool, proyectoId, usuarioId);
  return resultado;
}

// Quita un modelo del proyecto, si no tiene equipos registrados ni compras de su BOM.
async function quitarModelo(pool, proyectoId, lineaId, usuarioId) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  coherencia.exigirProyectoActivo(proyecto);
  await enTransaccion(pool, async (conexion) => {
    await proyectoModelosRepositorio.bloquear(conexion, lineaId);
    const linea = await obtenerLinea(conexion, proyectoId, lineaId);
    const registrados = await equiposRepositorio.contarDeLinea(
      conexion,
      proyectoId,
      linea.expediente_id
    );
    const pedidas = await proyectoModelosRepositorio.contarPedidas(
      conexion,
      proyectoId,
      linea.expediente_id
    );
    modelos.exigirQuitable(linea, { registrados, pedidas });
    await proyectoModelosRepositorio.softDelete(conexion, lineaId, usuarioId);
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: lineaId,
      accion: "eliminar",
      usuarioId,
      datosAnteriores: linea,
      datosNuevos: null,
    });
  });
  await sincronizar(pool, proyectoId, usuarioId);
}

// Registra un equipo fabricado del modelo, con su serial: el expediente liberado y hasta
// la cantidad. La línea queda bloqueada para que dos registros a la vez no la pasen.
async function registrarEquipo(pool, proyectoId, lineaId, datos, usuarioId) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  coherencia.exigirProyectoActivo(proyecto);
  const equipo = await enTransaccion(pool, async (conexion) => {
    await proyectoModelosRepositorio.bloquear(conexion, lineaId);
    const linea = await obtenerLinea(conexion, proyectoId, lineaId);
    const registrados = await equiposRepositorio.contarDeLinea(
      conexion,
      proyectoId,
      linea.expediente_id
    );
    modelos.exigirPuedeRegistrarEquipo(linea, registrados);
    return equiposServicio.crearEquipoDeModelo(conexion, { proyecto, linea, datos }, usuarioId);
  });
  await sincronizar(pool, proyectoId, usuarioId);
  return equipo;
}

// Un equipo fabricado (con expediente) para su prueba FAT.
async function equipoFabricado(pool, equipoId) {
  const equipo = await equiposRepositorio.obtenerPorId(pool, equipoId);
  if (!equipo) throw new ErrorEquipoNoEncontrado();
  if (!equipo.expediente_id) {
    throw new ErrorModeloNoCabe(
      `El equipo ${equipo.numero_serie} es histórico (sin expediente): la prueba FAT es de los equipos fabricados.`
    );
  }
  return equipo;
}

// El protocolo FAT del equipo (Fase 7b): los requisitos y las validaciones del expediente de
// su modelo, con su identificación (código · modelo · Rev. N).
async function protocoloFat(pool, equipoId) {
  const equipo = await equipoFabricado(pool, equipoId);
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, equipo.expediente_id);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  const criterios = fatCriterios.protocoloFat(
    await pruebasFatCriteriosRepositorio.fuentesDelProtocolo(pool, expediente.id)
  );
  return {
    equipo: { id: equipo.id, numero_serie: equipo.numero_serie, proyecto_id: equipo.proyecto_id },
    expediente: {
      id: expediente.id,
      codigo_expediente: expediente.codigo_expediente,
      identificacion: identificacionDiseno(expediente),
    },
    criterios,
  };
}

// Las pruebas FAT de un equipo, de la más reciente a la más antigua, con sus criterios (las
// anteriores a la 7b no tienen).
async function listarFat(pool, equipoId) {
  const equipo = await equipoFabricado(pool, equipoId);
  const pruebas = await pruebasFatRepositorio.listarPorEquipos(pool, [equipo.id]);
  const criterios = await pruebasFatCriteriosRepositorio.listarPorPruebas(
    pool,
    pruebas.map((p) => p.id)
  );
  return pruebas.map((p) => ({
    ...p,
    criterios: criterios.filter((c) => Number(c.prueba_fat_id) === Number(p.id)),
  }));
}

// Registra una prueba FAT de un equipo fabricado. Repetir la prueba es otra FAT; cuenta la
// última (dominio/modelosProyecto.js). Desde la 7b se registra criterio por criterio y el
// resultado lo calcula el ERP (dominio/fatCriterios.js); la FAT y sus criterios se guardan
// juntos o nada.
async function registrarFat(pool, equipoId, { criterios: respuestas, ...datos }, usuarioId) {
  const equipo = await equipoFabricado(pool, equipoId);
  const proyecto = await obtenerProyecto(pool, equipo.proyecto_id);
  coherencia.exigirProyectoActivo(proyecto);
  const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
  if (!responsable || !responsable.activo) throw new ErrorResponsableFatInvalido();
  const { expediente, criterios: protocolo } = await protocoloFat(pool, equipo.id);
  fatCriterios.exigirProtocolo(protocolo, expediente.codigo_expediente);
  const filas = fatCriterios.armarCriterios(protocolo, respuestas);
  const resultado = fatCriterios.resultadoFat(filas);

  const id = await enTransaccion(pool, async (conexion) => {
    const nuevo = await pruebasFatRepositorio.crear(conexion, {
      ...datos,
      resultado,
      equipo_id: equipo.id,
      created_by: usuarioId,
    });
    await pruebasFatCriteriosRepositorio.crearMuchos(conexion, nuevo, filas, usuarioId);
    return nuevo;
  });
  const fat = await pruebasFatRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA_FAT,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: { ...fat, criterios: filas },
  });
  await sincronizar(pool, equipo.proyecto_id, usuarioId);
  return { ...fat, criterios: filas };
}

module.exports = {
  listarModelos,
  agregarModelo,
  cambiarCantidad,
  quitarModelo,
  registrarEquipo,
  registrarFat,
  protocoloFat,
  listarFat,
};
