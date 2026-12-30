const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const notificacionesServicio = require("./notificaciones");
const { obtenerActividadesPorFase } = require("../dominio/actividadesCatalogoProyecto");
const {
  ErrorProyectoNoEncontrado,
  ErrorResponsableInvalido,
} = require("../dominio/erroresProyectos");
const {
  ErrorActividadNoEncontrada,
  ErrorActividadConDocumento,
  ErrorActividadCritica,
  ErrorCausaRetraso,
  ErrorDevolucionSinMotivo,
} = require("../dominio/erroresProyectoActividades");
const proyectoDocumentosRepositorio = require("../repositorios/proyectoDocumentosRepositorio");
const {
  actividadConDocumento,
  enlaceDocumento,
  DOCUMENTOS,
} = require("../dominio/requisitosDeFase");
const { destinoDe } = require("../dominio/destinosActividades");
const transiciones = require("./transiciones");
const { ESTADOS_TRABAJO, PRIORIDADES, TEXTO_PRIORIDAD } = require("../dominio/trabajo");
const criticas = require("../dominio/actividadesCriticas");
const { hoyEnColombia } = require("../dominio/fechaColombia");
const { tienePermiso } = require("../dominio/permisos");
const { exigirPermiso, exigirOtroAprobador } = require("./autorizacion");
const equiposRepositorio = require("../repositorios/equiposRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const { esOperario } = require("../dominio/operarios");
const asignacionOperarios = require("../dominio/asignacionOperarios");
const { horaAceptada } = require("../dominio/tiempoTrabajado");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const { ErrorEquipoInvalido, ErrorFechaAsignacion } = require("../dominio/erroresProduccion");
const { hoyClave } = require("../dominio/jornadaLaboral");

const TABLA = "proyecto_actividades";
const TABLA_PERIODOS = "actividad_periodos_trabajo";

// Fase 8a: poner a un operario como responsable lo hace el Director de Operaciones (en
// cualquier etapa) o el responsable de esa etapa en el proyecto (dominio/asignacionOperarios.js).
// Asignar a quien no es operario sigue igual. Un operario inactivo no se asigna.
async function exigirAsignacionAOperario(pool, { proyectoId, fase }, responsable, usuarioId) {
  if (!esOperario(responsable)) return;
  if (!responsable.activo) throw new ErrorResponsableInvalido();
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    proyectoId,
    fase
  );
  const esResponsableDeEtapa = deEtapa.some((u) => Number(u.id) === Number(usuarioId));
  if (!asignacionOperarios.puedeAsignarOperario(usuario, { esResponsableDeEtapa })) {
    throw new ErrorSinPermiso(asignacionOperarios.MENSAJE_SIN_PERMISO);
  }
}

// El equipo (serial) de la actividad tiene que ser del mismo proyecto (400).
async function exigirEquipoDelProyecto(pool, equipoId, proyectoId) {
  if (!equipoId) return;
  const equipo = await equiposRepositorio.obtenerPorId(pool, equipoId);
  if (!equipo || Number(equipo.proyecto_id) !== Number(proyectoId)) {
    throw new ErrorEquipoInvalido();
  }
}

// Cierra el periodo de trabajo abierto de la actividad (al finalizarla, pausarla, devolverla o
// cambiar de responsable). cierre { fin, idClienteFin, sinConexion }: la hora del celular cuando
// la finaliza el operario; si no, ahora.
async function cerrarPeriodoAbierto(pool, actividadId, cierre, usuarioId) {
  const abierto = await periodosTrabajoRepositorio.obtenerAbierto(pool, actividadId);
  if (!abierto) return;
  const fin = horaAceptada(cierre && cierre.fin, { desde: abierto.inicio });
  await periodosTrabajoRepositorio.cerrar(pool, abierto.id, {
    fin,
    idClienteFin: cierre && cierre.idClienteFin,
    sinConexion: cierre && cierre.sinConexion,
  });
  await auditoria.registrar(pool, {
    tabla: TABLA_PERIODOS,
    registroId: abierto.id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: abierto,
    datosNuevos: await periodosTrabajoRepositorio.obtenerPorId(pool, abierto.id),
  });
}

// 'AAAA-MM-DD' de una columna DATE (medianoche local) o de un texto.
function diaISO(fecha) {
  if (!fecha) return null;
  if (fecha instanceof Date) {
    const mes = String(fecha.getMonth() + 1).padStart(2, "0");
    const dia = String(fecha.getDate()).padStart(2, "0");
    return `${fecha.getFullYear()}-${mes}-${dia}`;
  }
  return String(fecha).slice(0, 10);
}

function cambianFechas(anterior, datos) {
  return ["fecha_inicio", "fecha_fin"].some(
    (campo) => datos[campo] !== undefined && datos[campo] !== diaISO(anterior[campo])
  );
}

// Fase 8a-2: a un operario no se le asigna una tarea con fecha de fin anterior a hoy, ni al
// asignarla o reasignarla ni al cambiarle las fechas (409). Una finalizada o por aprobar no se
// revisa. responsableNuevo: el usuario de datos.responsable_id, si viene.
async function exigirFechaDeAsignacion(pool, anterior, datos, responsableNuevo) {
  const cambiaResponsable =
    Boolean(datos.responsable_id) && datos.responsable_id !== anterior.responsable_id;
  if (!cambiaResponsable && !cambianFechas(anterior, datos)) return;
  const estadoFinal = datos.estado || anterior.estado;
  if (
    estadoFinal === ESTADOS_TRABAJO.COMPLETADA ||
    criticas.estaFinalizadaOPorAprobar(estadoFinal)
  ) {
    return;
  }
  let responsable = null;
  if (cambiaResponsable) responsable = responsableNuevo;
  else if (anterior.responsable_id) {
    responsable = await usuariosRepositorio.buscarPorId(pool, anterior.responsable_id);
  }
  if (!esOperario(responsable)) return;
  const fechaFin = datos.fecha_fin !== undefined ? datos.fecha_fin : diaISO(anterior.fecha_fin);
  if (!asignacionOperarios.fechaFinPermitida(fechaFin, hoyClave())) {
    throw new ErrorFechaAsignacion(asignacionOperarios.MENSAJE_FECHA_PASADA);
  }
}

function textoFechas(actividad) {
  const inicio = diaISO(actividad.fecha_inicio);
  const fin = diaISO(actividad.fecha_fin);
  if (inicio && fin) return ` Fechas: ${inicio} a ${fin}.`;
  if (fin) return ` Fecha de fin: ${fin}.`;
  if (inicio) return ` Fecha de inicio: ${inicio}.`;
  return "";
}

// Aviso al nuevo responsable. Al operario le llega también por correo y lo lleva a su tarea.
async function avisarAsignacion(pool, actividad, responsable, proyecto) {
  const operario = esOperario(responsable);
  await notificacionesServicio.notificar(pool, {
    usuarioId: actividad.responsable_id,
    tipo: "actividad_asignada",
    mensaje: operario
      ? `Te asignaron la tarea "${actividad.descripcion}" del proyecto ${proyecto.codigo_pry}.${textoFechas(actividad)}`
      : `Te asignaron la actividad "${actividad.descripcion}" en el proyecto ${proyecto.codigo_pry}.`,
    enlace: operario
      ? asignacionOperarios.enlaceActividad(actividad, responsable)
      : `#/proyectos/${actividad.proyecto_id}`,
    enviarCorreo: operario,
  });
}

async function obtenerProyectoExistente(pool, proyectoId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  if (!proyecto) {
    throw new ErrorProyectoNoEncontrado();
  }
  return proyecto;
}

// Se llama desde proyectosServicio.cambiarEstadoProyecto al entrar a una fase
// nueva: siembra las actividades preestablecidas del catálogo para esa fase,
// una sola vez por proyecto+fase. Las subactividades agregadas a mano antes
// de llegar a la fase no lo impiden.
async function generarActividadesParaFase(pool, proyectoId, fase, usuarioId) {
  const plantillas = obtenerActividadesPorFase(fase);
  if (plantillas.length === 0) {
    return;
  }
  const yaGeneradas = await proyectoActividadesRepositorio.contarPlantillaPorProyectoYFase(
    pool,
    proyectoId,
    fase
  );
  if (yaGeneradas > 0) {
    return;
  }
  // Las de la lista de actividades críticas nacen críticas (Fase 7a).
  const conCriticas = plantillas.map((p) => ({
    ...p,
    es_critica: criticas.esCriticaDePlantilla(p),
  }));
  await proyectoActividadesRepositorio.crearMuchas(pool, proyectoId, conCriticas, usuarioId);
}

// documento: { texto, enlace } en las actividades que se marcan solas con su
// documento (la pantalla bloquea su estado y enlaza el documento); null en las demás.
function conDocumento(actividad) {
  const regla = actividadConDocumento(actividad);
  return {
    ...actividad,
    documento: regla
      ? {
          texto: DOCUMENTOS[regla.clave].texto,
          enlace: enlaceDocumento(actividad.documento_tipo, actividad.documento_id),
        }
      : null,
  };
}

// destino: { tipo, texto, enlace, seMarcaSola } de dominio/destinosActividades.js, o null si
// la actividad no tiene registro en el ERP y se marca en el Gantt.
async function listarActividades(pool, proyectoId) {
  const proyecto = await obtenerProyectoExistente(pool, proyectoId);
  const actividades = await proyectoActividadesRepositorio.listarPorProyecto(pool, proyectoId);
  const [hechos, destinos] = await Promise.all([
    proyectoDocumentosRepositorio.documentosDelProyecto(pool, proyectoId),
    proyectoDocumentosRepositorio.destinosDelProyecto(pool, proyectoId),
  ]);
  const ids = { ...hechos, ...destinos };
  return actividades.map((actividad) => {
    const completa = conDocumento(actividad);
    return {
      ...completa,
      destino: destinoDe(actividad, { proyecto, ids, seMarcaSola: Boolean(completa.documento) }),
    };
  });
}

async function agregarActividad(pool, proyectoId, datos, usuarioId) {
  const proyecto = await obtenerProyectoExistente(pool, proyectoId);
  // Subactividad agregada a mano: al final de su fase y marcada como manual
  const fase = datos.fase || proyecto.estado;
  let responsable = null;
  if (datos.responsable_id) {
    responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
    if (!responsable) {
      throw new ErrorResponsableInvalido();
    }
    await exigirAsignacionAOperario(pool, { proyectoId, fase }, responsable, usuarioId);
  }

  const id = await proyectoActividadesRepositorio.crear(pool, proyectoId, {
    fase,
    categoria: datos.categoria,
    descripcion: datos.descripcion,
    responsable_id: datos.responsable_id,
    orden: await proyectoActividadesRepositorio.siguienteOrden(pool, proyectoId, fase),
    origen: "manual",
    created_by: usuarioId,
  });
  const actividad = await proyectoActividadesRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: actividad,
  });

  if (actividad.responsable_id) {
    await avisarAsignacion(pool, actividad, responsable, proyecto);
  }

  return actividad;
}

async function obtenerActividad(pool, id) {
  const actividad = await proyectoActividadesRepositorio.obtenerPorId(pool, id);
  if (!actividad) {
    throw new ErrorActividadNoEncontrada();
  }
  return actividad;
}

// Las 10 actividades ligadas a un documento (dominio/requisitosDeFase.js) se
// marcan solas: a mano no se completan sin su documento ni se reabren mientras
// el documento exista.
async function exigirDocumentoDeActividad(pool, anterior, { estado: estadoNuevo, descripcion }) {
  const regla = actividadConDocumento(anterior);
  if (!regla) return;
  // Renombrarla la desligaría de su documento.
  if (descripcion && descripcion !== anterior.descripcion) {
    throw new ErrorActividadConDocumento(
      `"${anterior.descripcion}" se marca sola con su documento; su nombre no se cambia.`
    );
  }
  if (!estadoNuevo || estadoNuevo === anterior.estado) return;
  const completar = estadoNuevo === ESTADOS_TRABAJO.COMPLETADA;
  const reabrir = anterior.estado === ESTADOS_TRABAJO.COMPLETADA;
  if (!completar && !reabrir) return;
  const hechos = await proyectoDocumentosRepositorio.documentosDelProyecto(
    pool,
    anterior.proyecto_id
  );
  const documento = DOCUMENTOS[regla.clave].texto;
  if (completar && !hechos[regla.clave]) {
    throw new ErrorActividadConDocumento(
      `"${anterior.descripcion}" se marca sola cuando el proyecto tenga ${documento}.`
    );
  }
  if (reabrir && hechos[regla.clave]) {
    throw new ErrorActividadConDocumento(
      `"${anterior.descripcion}" está completada porque el proyecto tiene ${documento}; no se reabre mientras exista.`
    );
  }
}

// Marcar o desmarcar una actividad como crítica (Fase 7a): con el permiso, sin que esté
// finalizada o por aprobar y nunca en las que se marcan solas con su documento.
async function exigirCambioDeCritica(pool, anterior, usuarioId) {
  await exigirPermiso(pool, usuarioId, criticas.PERMISO_CRITICAS);
  if (!criticas.puedeSerCritica(anterior)) {
    throw new ErrorActividadCritica(
      `"${anterior.descripcion}" se marca sola con su documento, que es su evidencia: no puede ser crítica.`
    );
  }
  if (criticas.estaFinalizadaOPorAprobar(anterior.estado)) {
    throw new ErrorActividadCritica(
      `"${anterior.descripcion}" ya está finalizada o por aprobar: reábrela antes de cambiar si es crítica.`
    );
  }
}

const textoDia = (fecha) =>
  new Date(fecha).toLocaleDateString("es-CO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

// Finalizar a mano (Fase 7a): después de la fecha de fin pide la causa del retraso; si es
// crítica pide al menos una evidencia y queda por aprobar. Devuelve los cambios a guardar.
async function cambiosAlFinalizar(pool, anterior, datos, esCritica) {
  const cambios = { causa_retraso: null, causa_retraso_detalle: null };
  if (criticas.estaAtrasada(anterior.fecha_fin, hoyEnColombia())) {
    const falta = criticas.faltaCausa(datos);
    if (falta) {
      throw new ErrorCausaRetraso(
        `"${anterior.descripcion}" se finaliza después de su fecha de fin (${textoDia(anterior.fecha_fin)}): indica ${falta}.`,
        falta === "la causa del retraso" ? "causa_retraso" : "causa_retraso_detalle"
      );
    }
    cambios.causa_retraso = datos.causa_retraso;
    const detalle = String(datos.causa_retraso_detalle || "").trim();
    cambios.causa_retraso_detalle = detalle || null;
  }
  if (esCritica) {
    const evidencias = await proyectoActividadesRepositorio.contarEvidencias(pool, anterior.id);
    if (evidencias === 0) {
      throw new ErrorActividadCritica(
        `"${anterior.descripcion}" es crítica: para finalizarla sube al menos una evidencia.`
      );
    }
  }
  cambios.estado = esCritica ? criticas.POR_APROBAR : ESTADOS_TRABAJO.COMPLETADA;
  return cambios;
}

// opciones.porDocumento { tipo, id }: la completa el sistema con su documento
// (sincronizarConDocumentos); queda la misma transición y auditoría.
// datos.estado "completada" de una crítica la deja por aprobar (aprobarActividad la finaliza).
// opciones.cierrePeriodo { fin, idClienteFin, sinConexion } (Fase 8a): la hora del celular con la
// que se cierra el periodo de trabajo abierto cuando el operario la finaliza.
async function actualizarActividad(
  pool,
  id,
  datos,
  usuarioId,
  { porDocumento, cierrePeriodo } = {}
) {
  const anterior = await obtenerActividad(pool, id);
  if (!porDocumento) await exigirDocumentoDeActividad(pool, anterior, datos);

  // La causa del retraso solo se guarda al finalizar (cambiosAlFinalizar).
  const pedidos = { ...datos };
  delete pedidos.causa_retraso;
  delete pedidos.causa_retraso_detalle;
  const cambiaCritica =
    datos.es_critica !== undefined && Boolean(datos.es_critica) !== Boolean(anterior.es_critica);
  if (cambiaCritica) await exigirCambioDeCritica(pool, anterior, usuarioId);
  if (datos.es_critica !== undefined) pedidos.es_critica = datos.es_critica ? 1 : 0;
  const esCritica = Boolean(cambiaCritica ? datos.es_critica : anterior.es_critica);

  let responsable = null;
  if (datos.responsable_id) {
    responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
    if (!responsable) {
      throw new ErrorResponsableInvalido();
    }
    if (datos.responsable_id !== anterior.responsable_id) {
      await exigirAsignacionAOperario(
        pool,
        { proyectoId: anterior.proyecto_id, fase: anterior.fase },
        responsable,
        usuarioId
      );
    }
  }
  await exigirFechaDeAsignacion(pool, anterior, datos, responsable);
  // Fase 8a: detalle técnico, tiempo estimado y equipo (serial) del proyecto.
  if (datos.equipo_id) await exigirEquipoDelProyecto(pool, datos.equipo_id, anterior.proyecto_id);
  if (datos.instrucciones !== undefined) {
    pedidos.instrucciones = String(datos.instrucciones || "").trim() || null;
  }

  const cambios = { ...pedidos, updated_by: usuarioId };
  // Pedir finalizar una que ya está finalizada o por aprobar no cambia su estado.
  if (
    datos.estado === ESTADOS_TRABAJO.COMPLETADA &&
    criticas.estaFinalizadaOPorAprobar(anterior.estado)
  ) {
    delete cambios.estado;
  } else if (datos.estado === ESTADOS_TRABAJO.COMPLETADA) {
    Object.assign(
      cambios,
      porDocumento
        ? { documento_tipo: porDocumento.tipo, documento_id: porDocumento.id }
        : await cambiosAlFinalizar(pool, anterior, datos, esCritica)
    );
    cambios.completada_por = usuarioId;
    cambios.completada_en = new Date();
  } else if (datos.estado && datos.estado !== anterior.estado) {
    // Reabrir, pausar o retirar el pedido de aprobación: se borra lo de la finalización.
    Object.assign(cambios, {
      completada_por: null,
      completada_en: null,
      documento_tipo: null,
      documento_id: null,
      aprobada_por: null,
      aprobada_en: null,
      causa_retraso: null,
      causa_retraso_detalle: null,
    });
  }
  const cambiaEstado = Boolean(cambios.estado) && cambios.estado !== anterior.estado;
  // iniciada_en guarda el primer arranque: el tiempo de espera va hasta ahí.
  if (cambiaEstado && cambios.estado === ESTADOS_TRABAJO.EN_CURSO && !anterior.iniciada_en) {
    cambios.iniciada_en = new Date();
  }

  await proyectoActividadesRepositorio.actualizar(pool, id, cambios);
  const actualizada = await proyectoActividadesRepositorio.obtenerPorId(pool, id);

  // Fase 8a: el periodo de trabajo abierto se cierra si la actividad deja de estar en curso
  // (finalizada, por aprobar o devuelta a pendiente) o cambia de responsable.
  const cambiaResponsable =
    datos.responsable_id !== undefined &&
    (datos.responsable_id || null) !== (anterior.responsable_id || null);
  if (cambiaResponsable || (cambiaEstado && actualizada.estado !== ESTADOS_TRABAJO.EN_CURSO)) {
    await cerrarPeriodoAbierto(pool, id, cierrePeriodo, usuarioId);
  }

  if (cambiaEstado) {
    await transiciones.registrar(pool, {
      entidad: "actividad",
      registroId: id,
      proyectoId: actualizada.proyecto_id,
      estadoAnterior: anterior.estado,
      estadoNuevo: actualizada.estado,
      usuarioId,
    });
  }

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });

  if (datos.responsable_id && datos.responsable_id !== anterior.responsable_id) {
    const proyecto = await proyectosRepositorio.obtenerPorId(pool, actualizada.proyecto_id);
    await avisarAsignacion(pool, actualizada, responsable, proyecto);
  } else if (actualizada.responsable_id && cambianFechas(anterior, datos)) {
    await avisarCambioDeFechas(pool, actualizada, usuarioId);
  }

  if (
    datos.prioridad &&
    datos.prioridad !== anterior.prioridad &&
    datos.prioridad !== PRIORIDADES.NORMAL
  ) {
    await avisarPrioridad(pool, actualizada, usuarioId);
  }

  if (cambiaEstado && actualizada.estado === criticas.POR_APROBAR) {
    await avisarPorAprobar(pool, actualizada, usuarioId);
  }

  return conDocumento(actualizada);
}

// A quién se avisa que una crítica quedó por aprobar: al responsable del proyecto y a los
// responsables de su etapa que pueden aprobarla. Aprueba cualquiera con el permiso
// (aprobar_actividad_critica), pero el aviso se queda en las personas del proyecto.
async function avisadosPorAprobar(pool, proyecto, fase) {
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    proyecto.id,
    fase
  );
  const conPermiso = deEtapa
    .filter((u) => tienePermiso(u, criticas.PERMISO_CRITICAS))
    .map((u) => u.id);
  return [proyecto.responsable_id, ...conPermiso].filter(Boolean);
}

async function avisarPorAprobar(pool, actividad, usuarioId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, actividad.proyecto_id);
  const destinatarios = new Set(await avisadosPorAprobar(pool, proyecto, actividad.fase));
  destinatarios.delete(usuarioId);
  for (const destinatario of destinatarios) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: destinatario,
      tipo: "actividad_por_aprobar",
      mensaje: `La actividad crítica "${actividad.descripcion.slice(0, 120)}" del proyecto ${proyecto.codigo_pry} está por aprobar.`,
      enlace: `#/proyectos/${actividad.proyecto_id}/actividades/${actividad.id}`,
    });
  }
}

// Aprobar o devolver una actividad crítica por aprobar (Fase 7a): con el permiso y otra persona
// que quien la finalizó. Aprobar pide que siga teniendo evidencia; devolver, el motivo, y la deja
// en curso. Solo cambia si sigue por aprobar (si otra persona ya la decidió, 409).
async function decidirActividad(pool, id, { aprobar, motivo }, usuarioId) {
  const anterior = await obtenerActividad(pool, id);
  if (anterior.estado !== criticas.POR_APROBAR) {
    throw new ErrorActividadCritica(`"${anterior.descripcion}" no está por aprobar.`);
  }
  const usuario = await exigirPermiso(pool, usuarioId, criticas.PERMISO_CRITICAS);
  exigirOtroAprobador(usuario, anterior.completada_por);
  const texto = String(motivo || "").trim();
  if (!aprobar && !texto) throw new ErrorDevolucionSinMotivo();
  if (aprobar && (await proyectoActividadesRepositorio.contarEvidencias(pool, id)) === 0) {
    throw new ErrorActividadCritica(
      `"${anterior.descripcion}" ya no tiene evidencias: devuélvela para que las suban.`
    );
  }

  const cambios = aprobar
    ? {
        estado: ESTADOS_TRABAJO.COMPLETADA,
        aprobada_por: usuarioId,
        aprobada_en: new Date(),
        updated_by: usuarioId,
      }
    : {
        estado: ESTADOS_TRABAJO.EN_CURSO,
        completada_por: null,
        completada_en: null,
        causa_retraso: null,
        causa_retraso_detalle: null,
        updated_by: usuarioId,
      };
  const cambiadas = await proyectoActividadesRepositorio.actualizarSiEstado(
    pool,
    id,
    criticas.POR_APROBAR,
    cambios
  );
  if (cambiadas === 0) {
    throw new ErrorActividadCritica(`Otra persona ya decidió "${anterior.descripcion}".`);
  }
  const actualizada = await proyectoActividadesRepositorio.obtenerPorId(pool, id);

  await transiciones.registrar(pool, {
    entidad: "actividad",
    registroId: id,
    proyectoId: actualizada.proyecto_id,
    estadoAnterior: anterior.estado,
    estadoNuevo: actualizada.estado,
    usuarioId,
  });
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: aprobar ? actualizada : { ...actualizada, motivo_devolucion: texto },
  });

  const proyecto = await proyectosRepositorio.obtenerPorId(pool, actualizada.proyecto_id);
  if (anterior.completada_por && anterior.completada_por !== usuarioId) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: anterior.completada_por,
      tipo: aprobar ? "actividad_aprobada" : "actividad_devuelta",
      mensaje: aprobar
        ? `Aprobaron la actividad "${actualizada.descripcion.slice(0, 120)}" del proyecto ${proyecto.codigo_pry}.`
        : `Devolvieron la actividad "${actualizada.descripcion.slice(0, 120)}" del proyecto ${proyecto.codigo_pry}: ${texto.slice(0, 300)}`,
      enlace: `#/proyectos/${actualizada.proyecto_id}/actividades/${id}`,
    });
  }

  return conDocumento(actualizada);
}

// Al marcar una actividad Alta o Urgente se avisa a su responsable, a los
// responsables de las demás actividades de la misma fase y al responsable del
// proyecto (nunca a quien hizo el cambio).
// Fase 8a: al operario se le avisa (ERP y correo) si cambian las fechas de su tarea.
async function avisarCambioDeFechas(pool, actividad, usuarioId) {
  if (Number(actividad.responsable_id) === Number(usuarioId)) return;
  const responsable = await usuariosRepositorio.buscarPorId(pool, actividad.responsable_id);
  if (!esOperario(responsable)) return;
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, actividad.proyecto_id);
  await notificacionesServicio.notificar(pool, {
    usuarioId: actividad.responsable_id,
    tipo: "actividad_fechas",
    mensaje: `Cambiaron las fechas de la tarea "${actividad.descripcion.slice(0, 120)}" del proyecto ${proyecto.codigo_pry}.${textoFechas(actividad)}`,
    enlace: asignacionOperarios.enlaceActividad(actividad, responsable),
    enviarCorreo: true,
  });
}

async function avisarPrioridad(pool, actividad, usuarioId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, actividad.proyecto_id);
  const deLaFase = await proyectoActividadesRepositorio.listarResponsablesDeFase(
    pool,
    actividad.proyecto_id,
    actividad.fase
  );
  const destinatarios = new Set(
    [actividad.responsable_id, proyecto && proyecto.responsable_id, ...deLaFase].filter(Boolean)
  );
  destinatarios.delete(usuarioId);
  const prioridad = TEXTO_PRIORIDAD[actividad.prioridad];
  for (const destinatario of destinatarios) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: destinatario,
      tipo: "actividad_prioridad",
      mensaje: `La actividad "${actividad.descripcion.slice(0, 120)}" del proyecto ${proyecto.codigo_pry} pasó a prioridad ${prioridad}.`,
      enlace: `#/proyectos/${actividad.proyecto_id}/actividades/${actividad.id}`,
    });
  }
}

// Completa las actividades abiertas ligadas a un documento que el proyecto ya
// tiene. Se llama al entrar a una fase y después de crear o aprobar los
// documentos de requisitosDeFase.js. Es idempotente; si falla no tumba el
// documento que la llamó: la próxima sincronización lo corrige.
async function sincronizarConDocumentos(pool, proyectoId, usuarioId) {
  try {
    const actividades = await proyectoActividadesRepositorio.listarPorProyecto(pool, proyectoId);
    const abiertas = actividades.filter(
      (a) => a.estado !== ESTADOS_TRABAJO.COMPLETADA && actividadConDocumento(a)
    );
    if (abiertas.length === 0) return;
    const hechos = await proyectoDocumentosRepositorio.documentosDelProyecto(pool, proyectoId);
    for (const actividad of abiertas) {
      const { clave } = actividadConDocumento(actividad);
      if (!hechos[clave]) continue;
      await actualizarActividad(
        pool,
        actividad.id,
        { estado: ESTADOS_TRABAJO.COMPLETADA },
        usuarioId,
        { porDocumento: { tipo: DOCUMENTOS[clave].tipo, id: hechos[clave] } }
      );
    }
  } catch (error) {
    console.error(
      `No se pudieron marcar las actividades del proyecto ${proyectoId} con sus documentos:`,
      error
    );
  }
}

// Quitar una actividad crítica pide el mismo permiso que desmarcarla (Fase 7a): si no, quitarla
// saltaría su aprobación.
async function eliminarActividad(pool, id, usuarioId) {
  const anterior = await obtenerActividad(pool, id);
  if (anterior.es_critica) await exigirPermiso(pool, usuarioId, criticas.PERMISO_CRITICAS);
  await proyectoActividadesRepositorio.softDelete(pool, id);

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
  generarActividadesParaFase,
  listarActividades,
  agregarActividad,
  obtenerActividad,
  actualizarActividad,
  decidirActividad,
  eliminarActividad,
  sincronizarConDocumentos,
  // Fase 8a-3: las decisiones sobre la tarea de un operario (servicios/decisionesTarea.js).
  cerrarPeriodoAbierto,
  avisarAsignacion,
  avisarCambioDeFechas,
  textoFechas,
};
