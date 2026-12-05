const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const { exigirProyectoActivo } = require("./coherenciaProyecto");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { insertarConCodigoUnico } = require("./codigoUnico");
const equiposServicio = require("./equipos");
const bomItemsRepositorio = require("../repositorios/bomItemsRepositorio");
const { exigirPermiso } = require("./autorizacion");
const { formatearCodigoExp } = require("../dominio/codigoExpedienteDiseno");
const { transicionar, ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const { evaluarExpediente, EFECTOS_AL_COMPLETAR } = require("../dominio/liberacionExpediente");
const {
  ErrorExpedienteNoEncontrado,
  ErrorProyectoNoExiste,
  ErrorResponsableNoExiste,
  ErrorExpedienteNoEditable,
  ErrorNumeroSerieDuplicado,
  ErrorExpedienteIncompleto,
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
  if (datos.numero_serie) {
    const existente = await expedientesDisenoRepositorio.buscarPorNumeroSerie(
      pool,
      datos.numero_serie
    );
    if (existente) {
      throw new ErrorNumeroSerieDuplicado();
    }
    // tampoco puede ser el serial de un equipo histórico ya registrado
    await equiposServicio.validarSerialDeExpediente(pool, null, datos.numero_serie);
  }

  const id = await insertarConCodigoUnico(
    "uq_expedientes_codigo",
    () => generarCodigoExpediente(pool),
    (codigo) =>
      expedientesDisenoRepositorio.crear(pool, {
        ...datos,
        codigo_expediente: codigo,
        estado_liberacion: ESTADOS.PENDIENTE,
        created_by: usuarioId,
      })
  );
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, id);
  await equiposServicio.sincronizarDesdeExpediente(pool, expediente, usuarioId);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: expediente,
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
  return { ...expediente, bom, efectos: EFECTOS_AL_COMPLETAR };
}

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
  if (anterior.estado_liberacion !== ESTADOS.PENDIENTE) {
    throw new ErrorExpedienteNoEditable();
  }

  if (datos.responsable_diseno_id) {
    const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_diseno_id);
    if (!responsable) {
      throw new ErrorResponsableNoExiste();
    }
  }
  if (datos.numero_serie) {
    const existente = await expedientesDisenoRepositorio.buscarPorNumeroSerie(
      pool,
      datos.numero_serie,
      id
    );
    if (existente) {
      throw new ErrorNumeroSerieDuplicado();
    }
  }
  if (datos.numero_serie !== undefined && datos.numero_serie !== anterior.numero_serie) {
    await equiposServicio.validarSerialDeExpediente(pool, id, datos.numero_serie);
  }

  await expedientesDisenoRepositorio.actualizar(pool, id, datos);
  const actualizado = await expedientesDisenoRepositorio.obtenerPorId(pool, id);
  await equiposServicio.sincronizarDesdeExpediente(pool, actualizado, usuarioId);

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

async function cambiarEstadoExpediente(pool, id, estadoDestino, usuarioId) {
  const anterior = await obtenerExpediente(pool, id);
  transicionar(anterior.estado_liberacion, estadoDestino);
  // Toda transición sale de "pendiente" hacia una decisión final (liberar o rechazar).
  await exigirPermiso(pool, usuarioId, "aprobar_diseno");
  // Incompleto solo puede quedar aprobado con restricciones o rechazado.
  if (estadoDestino === ESTADOS.APROBADO) {
    const [{ faltantes }] = await conFaltantes(pool, [anterior]);
    if (faltantes.length > 0) {
      throw new ErrorExpedienteIncompleto(faltantes);
    }
  }

  await expedientesDisenoRepositorio.actualizarEstado(pool, id, estadoDestino);
  const actualizado = await expedientesDisenoRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });

  // Marca las actividades ligadas a este documento (requisitosDeFase.js).
  if (actualizado.proyecto_id) {
    await proyectoActividades.sincronizarConDocumentos(pool, actualizado.proyecto_id, usuarioId);
  }

  return actualizado;
}

async function eliminarExpediente(pool, id, usuarioId) {
  const anterior = await obtenerExpediente(pool, id);
  await expedientesDisenoRepositorio.softDelete(pool, id);
  await equiposServicio.sincronizarDesdeExpediente(
    pool,
    { ...anterior, deleted_at: new Date() },
    usuarioId
  );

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
  crearExpediente,
  obtenerConFaltantes,
  listarExpedientes,
  actualizarExpediente,
  cambiarEstadoExpediente,
  eliminarExpediente,
};
