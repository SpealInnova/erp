const bcrypt = require("bcryptjs");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const clientesRepositorio = require("../repositorios/clientesRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const cotizacionesRepositorio = require("../repositorios/cotizacionesRepositorio");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { insertarConCodigoUnico } = require("./codigoUnico");
const versiones = require("./versiones");
const { exigirPermiso } = require("./autorizacion");
const proyectoDocumentosRepositorio = require("../repositorios/proyectoDocumentosRepositorio");
const { ErrorEliminacionBloqueada } = require("../dominio/erroresVersiones");
const proyectoActividadesServicio = require("./proyectoActividades");
const notificacionesServicio = require("./notificaciones");
const faseResponsables = require("./proyectoFaseResponsables");
const transiciones = require("./transiciones");
const archivosDrive = require("./archivosDrive");
const { formatearCodigoPry } = require("../dominio/codigoProyecto");
const { transicionar, ESTADOS, TEXTO_ESTADO } = require("../dominio/estadoProyecto");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const { ESTADOS: ESTADOS_COTIZACION } = require("../dominio/estadoCotizacion");
const {
  ErrorProyectoNoEncontrado,
  ErrorClienteInvalido,
  ErrorResponsableInvalido,
  ErrorCotizacionInvalida,
  ErrorCodigoPryDuplicado,
  ErrorPasswordInvalida,
  ErrorActividadesPendientes,
} = require("../dominio/erroresProyectos");

const TABLA = "proyectos";
const MAX_INTENTOS_CODIGO = 3;

async function generarCodigoPry(pool) {
  const anio = new Date().getFullYear();
  const cantidadBase = await proyectosRepositorio.contarPorAnio(pool, anio);

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const candidato = formatearCodigoPry(anio, cantidadBase + 1 + intento);
    const existente = await proyectosRepositorio.buscarPorCodigoPry(pool, candidato);
    if (!existente) {
      return candidato;
    }
  }
  throw new Error("No se pudo generar un código de proyecto único");
}

async function validarCotizacion(pool, cotizacionId, clienteId) {
  const cotizacion = await cotizacionesRepositorio.obtenerPorId(pool, cotizacionId);
  if (
    !cotizacion ||
    cotizacion.estado !== ESTADOS_COTIZACION.ACEPTADA ||
    cotizacion.cliente_id !== clienteId
  ) {
    throw new ErrorCotizacionInvalida();
  }
}

async function crearProyecto(pool, datos, usuarioId) {
  const cliente = await clientesRepositorio.obtenerPorId(pool, datos.cliente_id);
  if (!cliente) {
    throw new ErrorClienteInvalido();
  }
  const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
  if (!responsable) {
    throw new ErrorResponsableInvalido();
  }
  if (datos.cotizacion_id) {
    await validarCotizacion(pool, datos.cotizacion_id, datos.cliente_id);
  }

  const id = await insertarConCodigoUnico(
    "uq_proyectos_codigo_pry",
    () => generarCodigoPry(pool),
    (codigoPry) =>
      proyectosRepositorio.crear(pool, {
        ...datos,
        codigo_pry: codigoPry,
        estado: ESTADOS.PROSPECTO,
      })
  );
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: proyecto,
  });
  // Entrada a la primera fase: desde aquí se cuentan los días por fase.
  await transiciones.registrar(pool, {
    entidad: "proyecto",
    registroId: id,
    proyectoId: id,
    estadoAnterior: null,
    estadoNuevo: proyecto.estado,
    usuarioId,
  });

  return proyecto;
}

async function obtenerProyecto(pool, id) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, id);
  if (!proyecto) {
    throw new ErrorProyectoNoEncontrado();
  }
  return proyecto;
}

async function obtenerProyectoConResumen(pool, id) {
  const proyecto = await obtenerProyecto(pool, id);
  const gastoReal = await proyectosRepositorio.obtenerGastoReal(pool, id);
  return { ...proyecto, gasto_real: gastoReal };
}

// Página de la lista con búsqueda y filtro; devuelve { filas, total }.
async function listarProyectos(pool, query) {
  const { pagina, tamanoPagina, q, estado, activos, incluir, cliente_id } = query;
  return proyectosRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    estado,
    soloActivos: activos,
    incluir,
    clienteId: cliente_id,
  });
}

async function actualizarProyecto(pool, id, datos, usuarioId) {
  const anterior = await obtenerProyecto(pool, id);

  if (datos.responsable_id) {
    const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
    if (!responsable) {
      throw new ErrorResponsableInvalido();
    }
  }
  if (datos.cotizacion_id) {
    await validarCotizacion(pool, datos.cotizacion_id, anterior.cliente_id);
  }
  if (datos.codigo_pry && datos.codigo_pry !== anterior.codigo_pry) {
    const existente = await proyectosRepositorio.buscarPorCodigoPry(pool, datos.codigo_pry);
    if (existente && existente.id !== id) {
      throw new ErrorCodigoPryDuplicado();
    }
  }

  await proyectosRepositorio.actualizar(pool, id, datos);
  const actualizado = await proyectosRepositorio.obtenerPorId(pool, id);

  if (datos.codigo_pry && datos.codigo_pry !== anterior.codigo_pry && anterior.drive_folder_id) {
    await archivosDrive.renombrarCarpeta({
      carpetaId: anterior.drive_folder_id,
      nombre: datos.codigo_pry,
    });
  }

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

// Cerrar exige todas las actividades completadas; las que no aplican se
// quitan del Gantt. Cancelar sí se puede con pendientes.
async function exigirActividadesCompletas(pool, proyecto) {
  const pendientes = await proyectoActividadesRepositorio.contarSinCompletarPorFase(
    pool,
    proyecto.id
  );
  const total = Object.values(pendientes).reduce((suma, n) => suma + n, 0);
  if (total === 0) return;
  const detalle = Object.values(ESTADOS)
    .filter((fase) => pendientes[fase])
    .map((fase) => `${TEXTO_ESTADO[fase]} ${pendientes[fase]}`)
    .join(", ");
  throw new ErrorActividadesPendientes(
    `No se puede cerrar ${proyecto.codigo_pry}: ${total === 1 ? "falta 1 actividad" : `faltan ${total} actividades`} por completar (${detalle}). Complétalas o quita las que no apliquen.`,
    pendientes
  );
}

async function cambiarEstadoProyecto(pool, id, estadoDestino, usuarioId, observacion) {
  const anterior = await obtenerProyecto(pool, id);
  transicionar(anterior.estado, estadoDestino);
  if (estadoDestino === ESTADOS.CANCELADO) {
    await exigirPermiso(pool, usuarioId, "cancelar_proyecto");
  }
  if (estadoDestino === ESTADOS.CERRADO) {
    await exigirActividadesCompletas(pool, anterior);
  }

  await proyectosRepositorio.actualizarEstado(pool, id, estadoDestino);
  const actualizado = await proyectosRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: observacion ? { ...actualizado, observacion } : actualizado,
  });

  await transiciones.registrar(pool, {
    entidad: "proyecto",
    registroId: id,
    proyectoId: id,
    estadoAnterior: anterior.estado,
    estadoNuevo: estadoDestino,
    usuarioId,
  });

  await proyectoActividadesServicio.generarActividadesParaFase(pool, id, estadoDestino, usuarioId);

  await notificacionesServicio.notificar(pool, {
    usuarioId: actualizado.responsable_id,
    tipo: "proyecto_cambio_fase",
    mensaje: `El proyecto ${actualizado.codigo_pry} cambió de fase a "${estadoDestino}".`,
    enlace: `#/proyectos/${id}`,
    enviarCorreo: true,
  });
  // y a los responsables de la etapa a la que entra (menos al del proyecto)
  await faseResponsables.avisarEntradaAEtapa(pool, actualizado, estadoDestino, {
    excepto: [actualizado.responsable_id],
  });

  return actualizado;
}

const NOMBRES_DOCUMENTOS = {
  expedientes: "expedientes de diseño",
  requisiciones: "requisiciones",
  ordenes_compra: "órdenes de compra",
  reportes_servicio: "reportes de servicio",
  actas_entrega: "actas de entrega",
  actas_cierre: "actas de cierre",
  equipos: "equipos",
};

// Un proyecto con documentos enlazados no se elimina: se corrige con una
// nueva versión, para no dejar documentos apuntando a un proyecto borrado.
async function exigirSinDocumentos(pool, proyecto) {
  const conteo = await proyectoDocumentosRepositorio.contarDocumentosEnlazados(pool, proyecto.id);
  const presentes = Object.entries(conteo).filter(([, n]) => n > 0);
  if (presentes.length === 0) return;
  const lista = presentes.map(([clave, n]) => `${n} ${NOMBRES_DOCUMENTOS[clave]}`).join(", ");
  throw new ErrorEliminacionBloqueada(
    `El proyecto ${proyecto.codigo_pry} no se puede eliminar porque tiene ${lista}. Para corregirlo, crea una nueva versión.`,
    { documentos: conteo }
  );
}

async function eliminarProyecto(pool, id, { password, justificacion }, usuarioId) {
  const anterior = await obtenerProyecto(pool, id);
  await exigirSinDocumentos(pool, anterior);

  const usuario = await exigirPermiso(pool, usuarioId, "cancelar_proyecto");
  const passwordValida = usuario && (await bcrypt.compare(password, usuario.password_hash));
  if (!passwordValida) {
    throw new ErrorPasswordInvalida();
  }

  await proyectosRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: { justificacion },
  });
}

// Nueva versión: la copia del proyecto tal como está queda en el historial y la
// corrección se aplica con las mismas validaciones de la edición. El cliente no
// cambia: los documentos enlazados están a su nombre.
async function crearVersionProyecto(pool, id, { motivo, ...datos }, usuarioId) {
  await exigirPermiso(pool, usuarioId, "versionar_proyecto");
  await versiones.crearNuevaVersion(pool, {
    tabla: TABLA,
    registroId: id,
    motivo,
    usuarioId,
    obtener: (conexion) => obtenerProyecto(conexion, id),
    actualizar: (conexion) => actualizarProyecto(conexion, id, datos, usuarioId),
  });
  return obtenerProyecto(pool, id);
}

module.exports = {
  crearProyecto,
  crearVersionProyecto,
  obtenerProyecto,
  obtenerProyectoConResumen,
  listarProyectos,
  actualizarProyecto,
  cambiarEstadoProyecto,
  eliminarProyecto,
};
