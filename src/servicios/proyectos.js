const bcrypt = require("bcryptjs");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const { obtenerCosto } = require("../repositorios/costoProyecto");
const clientesRepositorio = require("../repositorios/clientesRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const cotizacionesRepositorio = require("../repositorios/cotizacionesRepositorio");
const cotizacionItemsRepositorio = require("../repositorios/cotizacionItemsRepositorio");
const proyectoCotizaciones = require("./proyectoCotizaciones");
const { presupuestoDeCotizaciones } = require("../dominio/comercialEntrega");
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
const {
  transicionar,
  puedeRetroceder,
  fasesAnteriores,
  faseSiguiente,
  ESTADOS,
  TEXTO_ESTADO,
} = require("../dominio/estadoProyecto");
const { faltantesParaPasar, requisitoDeFase } = require("../dominio/requisitosDeFase");
const { faltantesParaCerrar } = require("../dominio/cierreProyecto");
const { esSuperusuario } = require("../dominio/permisos");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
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
  ErrorFaseSinDocumento,
  ErrorRetrocesoSinMotivo,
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
  // Con cotización de origen (aceptada, del cliente y sin otro proyecto), el presupuesto sale
  // de ella, antes de IVA (Fase 4, dominio/comercialEntrega.js).
  let cotizacion = null;
  let presupuesto = datos.presupuesto_estimado;
  if (datos.cotizacion_id) {
    await validarCotizacion(pool, datos.cotizacion_id, datos.cliente_id);
    cotizacion = await proyectoCotizaciones.exigirLigable(pool, datos.cotizacion_id, {
      id: null,
      cliente_id: datos.cliente_id,
      codigo_pry: "proyecto nuevo",
    });
    const items = await cotizacionItemsRepositorio.listarPorCotizacion(pool, cotizacion.id);
    presupuesto = presupuestoDeCotizaciones([{ estado: cotizacion.estado, items }]);
    proyectoCotizaciones.exigirPresupuestoNoManual(datos.presupuesto_estimado, true, presupuesto);
  }

  const id = await insertarConCodigoUnico(
    "uq_proyectos_codigo_pry",
    () => generarCodigoPry(pool),
    (codigoPry) =>
      proyectosRepositorio.crear(pool, {
        ...datos,
        presupuesto_estimado: presupuesto,
        codigo_pry: codigoPry,
        estado: ESTADOS.PROSPECTO,
      })
  );
  if (cotizacion) await proyectoCotizaciones.fijarProyecto(pool, cotizacion, id, usuarioId);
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
  // La primera etapa tiene quién responda: el responsable del proyecto (Fase 5).
  await faseResponsables.asegurarResponsableDeEtapa(pool, proyecto, proyecto.estado, usuarioId);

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
  // Costo antes de IVA (Fase 2b): comprometido, pagado, consumido de almacén,
  // compras directas y costo real (src/repositorios/costoProyecto.js).
  // presupuesto_automatico (Fase 4): con cotizaciones aceptadas no se edita a mano.
  // rentabilidad (Fase 7d, fila 7.2): venta, presupuesto de costos y rentabilidad real (null
  // sin cotizaciones aceptadas; src/dominio/margenCotizacion.js).
  const costo = await obtenerCosto(pool, id);
  return {
    ...proyecto,
    ...costo,
    presupuesto_automatico: (await proyectoCotizaciones.presupuestoCalculado(pool, id)) !== null,
    rentabilidad: await proyectoCotizaciones.rentabilidad(pool, id, costo.costo_real),
  };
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
  let cotizacion = null;
  if (datos.cotizacion_id) {
    await validarCotizacion(pool, datos.cotizacion_id, anterior.cliente_id);
    cotizacion = await proyectoCotizaciones.exigirLigable(pool, datos.cotizacion_id, anterior);
  }
  // Con cotizaciones aceptadas el presupuesto es automático (Fase 4): se recalcula abajo.
  if (datos.presupuesto_estimado !== undefined) {
    const automatico =
      Boolean(cotizacion) || (await proyectoCotizaciones.presupuestoCalculado(pool, id)) !== null;
    proyectoCotizaciones.exigirPresupuestoNoManual(
      datos.presupuesto_estimado,
      automatico,
      anterior.presupuesto_estimado
    );
    if (automatico) {
      datos = { ...datos };
      delete datos.presupuesto_estimado;
    }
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
  // Ligar la cotización aceptada completa "Revisar cotización / OC / contrato" y fija el
  // presupuesto en la suma de las cotizaciones (Fase 4).
  if (cotizacion) {
    await proyectoCotizaciones.fijarProyecto(pool, cotizacion, id, usuarioId);
    await proyectoCotizaciones.recalcularPresupuesto(pool, id, usuarioId);
    await proyectoActividadesServicio.sincronizarConDocumentos(pool, id, usuarioId);
    return proyectosRepositorio.obtenerPorId(pool, id);
  }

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

// Cierre verificado (Fase 7a, dominio/cierreProyecto.js): lo técnico, lo documental, lo
// administrativo y lo contractual. Va después de exigir todas las actividades completadas.
async function exigirCierreVerificado(pool, proyecto) {
  const hechos = await proyectoDocumentosRepositorio.hechosParaCierre(pool, proyecto.id);
  const faltantes = faltantesParaCerrar(hechos, proyecto.id);
  if (faltantes.length === 0) return;
  const lista = faltantes.map((f) => f.etiqueta).join("; ");
  throw new ErrorFaseSinDocumento(
    `No se puede cerrar ${proyecto.codigo_pry}: falta ${lista}.`,
    faltantes
  );
}

// Pasar a una fase exige su documento (dominio/requisitosDeFase.js). Solo el de
// la fase a la que se pasa: los proyectos que ya avanzaron no se bloquean.
async function exigirDocumentoDeFase(pool, proyecto, destino) {
  if (!requisitoDeFase(destino)) return;
  const hechos = await proyectoDocumentosRepositorio.documentosDelProyecto(pool, proyecto.id);
  const faltantes = faltantesParaPasar(destino, hechos, proyecto.id);
  if (faltantes.length === 0) return;
  const lista = faltantes.map((f) => f.etiqueta.toLowerCase()).join(", ");
  throw new ErrorFaseSinDocumento(
    `No se puede pasar ${proyecto.codigo_pry} a ${TEXTO_ESTADO[destino]}: falta ${lista}.`,
    faltantes
  );
}

// Devolver a una fase anterior: el responsable del proyecto y el Gerente General
// (o el rol admin), decisión del usuario del 2026-12-03.
async function puedeDevolver(pool, proyecto, usuarioId) {
  if (Number(proyecto.responsable_id) === Number(usuarioId)) return true;
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  return Boolean(usuario && usuario.activo && esSuperusuario(usuario));
}

async function exigirDevolucion(pool, proyecto, observacion, usuarioId) {
  if (!observacion || !observacion.trim()) {
    throw new ErrorRetrocesoSinMotivo();
  }
  if (!(await puedeDevolver(pool, proyecto, usuarioId))) {
    throw new ErrorSinPermiso(
      "Devolver el proyecto a una fase anterior solo lo pueden hacer su responsable y el Gerente General."
    );
  }
}

async function cambiarEstadoProyecto(pool, id, estadoDestino, usuarioId, observacion) {
  const anterior = await obtenerProyecto(pool, id);
  const devolucion = puedeRetroceder(anterior.estado, estadoDestino);
  if (devolucion) {
    await exigirDevolucion(pool, anterior, observacion, usuarioId);
  } else {
    transicionar(anterior.estado, estadoDestino);
    if (estadoDestino === ESTADOS.CANCELADO) {
      await exigirPermiso(pool, usuarioId, "cancelar_proyecto");
    }
    if (estadoDestino === ESTADOS.CERRADO) {
      await exigirActividadesCompletas(pool, anterior);
      await exigirCierreVerificado(pool, anterior);
    }
    await exigirDocumentoDeFase(pool, anterior, estadoDestino);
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
  // Las actividades de la fase cuyo documento ya existe quedan completadas.
  await proyectoActividadesServicio.sincronizarConDocumentos(pool, id, usuarioId);
  // La etapa a la que entra tiene quién responda (Fase 5): si no, el responsable del proyecto.
  await faseResponsables.asegurarResponsableDeEtapa(pool, actualizado, estadoDestino, usuarioId);

  await notificacionesServicio.notificar(pool, {
    usuarioId: actualizado.responsable_id,
    tipo: "proyecto_cambio_fase",
    mensaje: devolucion
      ? `El proyecto ${actualizado.codigo_pry} volvió a la fase "${TEXTO_ESTADO[estadoDestino]}": ${observacion.trim()}`
      : `El proyecto ${actualizado.codigo_pry} cambió de fase a "${estadoDestino}".`,
    enlace: `#/proyectos/${id}`,
    enviarCorreo: true,
  });
  // y a los responsables de la etapa a la que entra (menos al del proyecto)
  await faseResponsables.avisarEntradaAEtapa(pool, actualizado, estadoDestino, {
    excepto: [actualizado.responsable_id],
  });

  return actualizado;
}

// Lo que la pantalla necesita para cambiar de fase: la siguiente, lo que le
// falta, las anteriores a las que se puede devolver y si el usuario puede.
async function obtenerFaseProyecto(pool, id, usuarioId) {
  const proyecto = await obtenerProyecto(pool, id);
  const siguiente = faseSiguiente(proyecto.estado);
  let faltantes = [];
  if (siguiente && requisitoDeFase(siguiente)) {
    const hechos = await proyectoDocumentosRepositorio.documentosDelProyecto(pool, id);
    faltantes = faltantesParaPasar(siguiente, hechos, id);
  }
  // Seguimiento solo pasa a Cerrado: lo que falta es el cierre verificado (Fase 7a).
  if (proyecto.estado === ESTADOS.SEGUIMIENTO) {
    const hechos = await proyectoDocumentosRepositorio.hechosParaCierre(pool, id);
    faltantes = faltantesParaCerrar(hechos, id);
  }
  const anteriores = fasesAnteriores(proyecto.estado);
  const puede = anteriores.length > 0 && (await puedeDevolver(pool, proyecto, usuarioId));
  return {
    actual: proyecto.estado,
    siguiente,
    faltantes,
    anteriores: puede ? anteriores : [],
    puede_retroceder: puede,
  };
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

  await proyectoCotizaciones.liberarCotizaciones(pool, id, usuarioId);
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
  obtenerFaseProyecto,
  eliminarProyecto,
};
