const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const { exigirProyectoActivo } = require("./coherenciaProyecto");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { insertarConCodigoUnico, indiceDuplicado } = require("./codigoUnico");
const equiposRepositorio = require("../repositorios/equiposRepositorio");
const proyectoModelosRepositorio = require("../repositorios/proyectoModelosRepositorio");
const { claveModelo } = require("../dominio/modelosProyecto");
const { ErrorModeloRepetido, ErrorModeloNoCabe } = require("../dominio/erroresModelos");
const bomItemsRepositorio = require("../repositorios/bomItemsRepositorio");
const { exigirPermiso } = require("./autorizacion");
const { formatearCodigoExp } = require("../dominio/codigoExpedienteDiseno");
const { transicionar, ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const { evaluarExpediente, EFECTOS_AL_COMPLETAR } = require("../dominio/liberacionExpediente");
const trazabilidad = require("../dominio/trazabilidadDiseno");
const plantilla = require("../dominio/plantillaFoId001");
const {
  ErrorExpedienteNoEncontrado,
  ErrorProyectoNoExiste,
  ErrorResponsableNoExiste,
  ErrorExpedienteNoEditable,
  ErrorExpedienteIncompleto,
  ErrorIncumplimientoCritico,
  ErrorCodigoDisenoRepetido,
} = require("../dominio/erroresExpedientesDiseno");
const proyectoActividades = require("./proyectoActividades");

const TABLA = "expedientes_diseno";
const MAX_INTENTOS_CODIGO = 3;
const SIN_LIMITE = 1000000;

async function generarCodigoExpediente(pool) {
  const anio = new Date().getFullYear();
  const cantidadBase = await expedientesDisenoRepositorio.contarPorAnio(pool, anio);

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const candidato = formatearCodigoExp(anio, cantidadBase + 1 + intento);
    const existente = await expedientesDisenoRepositorio.buscarPorCodigo(pool, candidato);
    if (!existente) {
      return candidato;
    }
  }
  throw new Error("No se pudo generar un código de expediente único");
}

// Un modelo tiene un solo expediente vigente (Fase 3a, decisión del usuario del 2026-12-09):
// si ya existe uno no rechazado, se agrega ese al proyecto en vez de diseñarlo otra vez.
async function exigirModeloLibre(pool, modelo, excluirId = null) {
  const clave = claveModelo(modelo);
  const existente = (await expedientesDisenoRepositorio.listarModelos(pool, excluirId)).find(
    (e) => claveModelo(e.modelo) === clave && e.estado_liberacion !== ESTADOS.RECHAZADO
  );
  if (existente) {
    throw new ErrorModeloRepetido(existente);
  }
}

// El código del diseño no se repite (Fase 7b), ni con un expediente eliminado (el índice único
// lo cuenta).
async function exigirCodigoLibre(pool, codigo, excluirId = null) {
  const clave = trazabilidad.claveCodigoDiseno(codigo);
  const existente = (await expedientesDisenoRepositorio.listarCodigosDiseno(pool, excluirId)).find(
    (e) => trazabilidad.claveCodigoDiseno(e.codigo_diseno) === clave
  );
  if (existente) throw new ErrorCodigoDisenoRepetido(existente);
}

// Dos personas guardando el mismo código a la vez: el índice único rechaza a la segunda.
async function conCodigoUnico(accion) {
  try {
    return await accion();
  } catch (error) {
    if (indiceDuplicado(error) === "uq_expedientes_codigo_diseno") {
      throw new ErrorCodigoDisenoRepetido(null);
    }
    throw error;
  }
}

async function crearExpediente(pool, datos, usuarioId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, datos.proyecto_id);
  if (!proyecto) {
    throw new ErrorProyectoNoExiste();
  }
  exigirProyectoActivo(proyecto);
  const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_diseno_id);
  if (!responsable) {
    throw new ErrorResponsableNoExiste();
  }
  await exigirModeloLibre(pool, datos.modelo);
  if (datos.codigo_diseno) await exigirCodigoLibre(pool, datos.codigo_diseno);

  const id = await conCodigoUnico(() =>
    insertarConCodigoUnico(
      "uq_expedientes_codigo",
      () => generarCodigoExpediente(pool),
      (codigo) =>
        expedientesDisenoRepositorio.crear(pool, {
          ...datos,
          // Fase 6d: la planificación llega con los textos del FO-ID-001.
          ...plantilla.PLANIFICACION,
          codigo_expediente: codigo,
          estado_liberacion: ESTADOS.PENDIENTE,
          created_by: usuarioId,
        })
    )
  );
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: expediente,
  });

  // El proyecto donde se diseña lleva el modelo, con un equipo (se cambia en su ficha).
  const lineaId = await proyectoModelosRepositorio.crear(pool, {
    proyectoId: expediente.proyecto_id,
    expedienteId: id,
    cantidad: 1,
    usuarioId,
  });
  await auditoria.registrar(pool, {
    tabla: "proyecto_modelos",
    registroId: lineaId,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: await proyectoModelosRepositorio.obtener(pool, expediente.proyecto_id, lineaId),
  });

  return expediente;
}

async function obtenerExpediente(pool, id) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, id);
  if (!expediente) {
    throw new ErrorExpedienteNoEncontrado();
  }
  return expediente;
}

// Cada expediente con sus pasos y lo que le falta para liberarse.
async function conFaltantes(pool, filas) {
  const pasos = await expedientesDisenoRepositorio.listarPasos(
    pool,
    filas.map((f) => f.id)
  );
  return filas.map((fila) => ({ ...fila, ...evaluarExpediente(fila, pasos) }));
}

async function obtenerConFaltantes(pool, id) {
  const fila = await expedientesDisenoRepositorio.obtenerFila(pool, id);
  if (!fila) {
    throw new ErrorExpedienteNoEncontrado();
  }
  const [expediente] = await conFaltantes(pool, [fila]);
  // Resumen de la lista de materiales (Fase 2c): líneas y cuántas faltan por pedir.
  const bom = await bomItemsRepositorio.resumenPorExpediente(pool, id);
  // El modelo en los proyectos (Fase 3a): dónde se usa y los equipos fabricados.
  const [proyectos, equipos] = await Promise.all([
    proyectoModelosRepositorio.listarProyectosDeExpediente(pool, id),
    equiposRepositorio.listarPorExpediente(pool, id),
  ]);
  return {
    ...expediente,
    bom,
    proyectos,
    equipos,
    efectos: EFECTOS_AL_COMPLETAR,
    catalogos: CATALOGOS,
  };
}

// Listas del FO-ID-001 que el front muestra (Fase 3b): una sola fuente, en el dominio.
const CATALOGOS = {
  areas: trazabilidad.AREAS_TRANSFERENCIA,
  metodos: trazabilidad.METODOS_TRANSFERENCIA,
  etapas: trazabilidad.ETAPAS_REVISION,
  tecnologias: trazabilidad.TECNOLOGIAS,
  // Fase 6d: los textos de la planificación ("Usar los del FO-ID-001") y las secciones con
  // "Cargar los del FO-ID-001".
  plantilla: { planificacion: plantilla.PLANIFICACION, secciones: plantilla.CLAVES_SECCIONES },
};

// Capacidad y tecnología (Fase 3b) y la planificación (Fase 6d) son opcionales al guardar:
// vaciarlas las deja sin dato.
const OPCIONALES = [
  "capacidad_nominal",
  "tecnologia",
  "responsable_planificacion_id",
  "fecha_inicio_documentacion",
  ...plantilla.CAMPOS_PLANIFICACION,
];
const sinVacios = (datos) =>
  Object.fromEntries(
    Object.entries(datos).map(([campo, valor]) => [
      campo,
      OPCIONALES.includes(campo) && valor === "" ? null : valor,
    ])
  );

// Página de la lista con búsqueda y filtro; devuelve { filas, total }.
// "faltantes": solo los pendientes con algo por completar. Se evalúan en
// memoria (son decenas) para no repetir la regla en SQL.
async function listarExpedientes(pool, { pagina, tamanoPagina, q, estado, faltantes }) {
  const { limite, offset } = aLimites({ pagina, tamanoPagina });
  if (!faltantes) {
    const { filas, total } = await expedientesDisenoRepositorio.listar(pool, {
      limite,
      offset,
      q,
      estado,
    });
    return { filas: await conFaltantes(pool, filas), total };
  }
  if (estado && estado !== ESTADOS.PENDIENTE) return { filas: [], total: 0 };
  const { filas } = await expedientesDisenoRepositorio.listar(pool, {
    limite: SIN_LIMITE,
    offset: 0,
    q,
    estado: ESTADOS.PENDIENTE,
  });
  const incompletos = (await conFaltantes(pool, filas)).filter((f) => f.faltantes.length > 0);
  return { filas: incompletos.slice(offset, offset + limite), total: incompletos.length };
}

async function actualizarExpediente(pool, id, datos, usuarioId) {
  const anterior = await obtenerExpediente(pool, id);
  // Un expediente ya liberado sin código del diseño (anterior a la 7b) puede recibirlo una vez,
  // solo ese dato.
  const soloCodigo =
    anterior.estado_liberacion !== ESTADOS.RECHAZADO &&
    trazabilidad.soloLigaPorRevisar(datos, anterior, "codigo_diseno");
  if (anterior.estado_liberacion !== ESTADOS.PENDIENTE && !soloCodigo) {
    throw new ErrorExpedienteNoEditable();
  }
  if (
    datos.codigo_diseno &&
    trazabilidad.claveCodigoDiseno(datos.codigo_diseno) !==
      trazabilidad.claveCodigoDiseno(anterior.codigo_diseno)
  ) {
    await exigirCodigoLibre(pool, datos.codigo_diseno, id);
  }

  for (const campo of ["responsable_diseno_id", "responsable_planificacion_id"]) {
    if (datos[campo] && !(await usuariosRepositorio.buscarPorId(pool, datos[campo]))) {
      throw new ErrorResponsableNoExiste();
    }
  }
  if (datos.modelo && claveModelo(datos.modelo) !== claveModelo(anterior.modelo)) {
    await exigirModeloLibre(pool, datos.modelo, id);
  }

  await conCodigoUnico(() => expedientesDisenoRepositorio.actualizar(pool, id, sinVacios(datos)));
  const actualizado = await expedientesDisenoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });

  return actualizado;
}

// restricciones: obligatorias al aprobar con restricciones (Fase 3b, FO-ID-001 Liberación).
async function cambiarEstadoExpediente(pool, id, estadoDestino, usuarioId, restricciones) {
  const anterior = await obtenerExpediente(pool, id);
  transicionar(anterior.estado_liberacion, estadoDestino);
  // Toda transición sale de "pendiente" hacia una decisión final (liberar o rechazar).
  await exigirPermiso(pool, usuarioId, "aprobar_diseno");
  const textoRestricciones = trazabilidad.restriccionesPara(estadoDestino, restricciones);
  // Con un incumplimiento crítico no se libera, ni con restricciones (Fase 7b); incompleto
  // solo puede quedar aprobado con restricciones o rechazado.
  if (estadoDestino !== ESTADOS.RECHAZADO) {
    const [{ faltantes, incumplimientos_criticos: criticos }] = await conFaltantes(pool, [
      anterior,
    ]);
    if (criticos.length > 0) throw new ErrorIncumplimientoCritico(criticos);
    if (estadoDestino === ESTADOS.APROBADO && faltantes.length > 0) {
      throw new ErrorExpedienteIncompleto(faltantes);
    }
  }

  await expedientesDisenoRepositorio.actualizarEstado(pool, id, estadoDestino, textoRestricciones);
  const actualizado = await expedientesDisenoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });

  // Marca las actividades ligadas a este documento (requisitosDeFase.js) en cada proyecto
  // que usa el modelo (Fase 3a).
  const usos = await proyectoModelosRepositorio.listarProyectosDeExpediente(pool, id);
  const proyectos = new Set([actualizado.proyecto_id, ...usos.map((u) => u.proyecto_id)]);
  for (const proyectoId of [...proyectos].filter(Boolean)) {
    await proyectoActividades.sincronizarConDocumentos(pool, proyectoId, usuarioId);
  }

  return actualizado;
}

// Un modelo con equipos fabricados o usado en otro proyecto no se elimina (Fase 3a).
async function eliminarExpediente(pool, id, usuarioId) {
  const anterior = await obtenerExpediente(pool, id);
  const equipos = await equiposRepositorio.listarPorExpediente(pool, id);
  if (equipos.length > 0) {
    throw new ErrorModeloNoCabe(
      `${anterior.codigo_expediente} tiene ${equipos.length} equipos fabricados: no se puede eliminar.`
    );
  }
  const proyectos = await proyectoModelosRepositorio.listarProyectosDeExpediente(pool, id);
  const otros = proyectos.filter((p) => Number(p.proyecto_id) !== Number(anterior.proyecto_id));
  if (otros.length > 0) {
    throw new ErrorModeloNoCabe(
      `${anterior.codigo_expediente} se usa en ${otros
        .map((p) => p.codigo_pry)
        .join(", ")}: quítalo de esos proyectos antes de eliminarlo.`
    );
  }
  await expedientesDisenoRepositorio.softDelete(pool, id);
  for (const linea of proyectos) {
    await proyectoModelosRepositorio.softDelete(pool, linea.id, usuarioId);
  }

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
  CATALOGOS,
  crearExpediente,
  obtenerConFaltantes,
  listarExpedientes,
  actualizarExpediente,
  cambiarEstadoExpediente,
  eliminarExpediente,
};
