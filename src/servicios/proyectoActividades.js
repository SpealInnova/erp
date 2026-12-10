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

const TABLA = "proyecto_actividades";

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
  await proyectoActividadesRepositorio.crearMuchas(pool, proyectoId, plantillas, usuarioId);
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
  if (datos.responsable_id) {
    const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
    if (!responsable) {
      throw new ErrorResponsableInvalido();
    }
  }

  // Subactividad agregada a mano: al final de su fase y marcada como manual
  const fase = datos.fase || proyecto.estado;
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
    await notificacionesServicio.notificar(pool, {
      usuarioId: actividad.responsable_id,
      tipo: "actividad_asignada",
      mensaje: `Te asignaron la actividad "${actividad.descripcion}" en el proyecto ${proyecto.codigo_pry}.`,
      enlace: `#/proyectos/${proyectoId}`,
    });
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

// opciones.porDocumento { tipo, id }: la completa el sistema con su documento
// (sincronizarConDocumentos); queda la misma transición y auditoría.
async function actualizarActividad(pool, id, datos, usuarioId, { porDocumento } = {}) {
  const anterior = await obtenerActividad(pool, id);
  if (!porDocumento) await exigirDocumentoDeActividad(pool, anterior, datos);

  if (datos.responsable_id) {
    const responsable = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
    if (!responsable) {
      throw new ErrorResponsableInvalido();
    }
  }

  const cambios = { ...datos, updated_by: usuarioId };
  const cambiaEstado = Boolean(datos.estado) && datos.estado !== anterior.estado;
  if (
    datos.estado === ESTADOS_TRABAJO.COMPLETADA &&
    anterior.estado !== ESTADOS_TRABAJO.COMPLETADA
  ) {
    cambios.completada_por = usuarioId;
    cambios.completada_en = new Date();
    if (porDocumento) {
      cambios.documento_tipo = porDocumento.tipo;
      cambios.documento_id = porDocumento.id;
    }
  } else if (datos.estado && datos.estado !== ESTADOS_TRABAJO.COMPLETADA) {
    cambios.completada_por = null;
    cambios.completada_en = null;
    cambios.documento_tipo = null;
    cambios.documento_id = null;
  }
  // iniciada_en guarda el primer arranque: el tiempo de espera va hasta ahí.
  if (cambiaEstado && datos.estado === ESTADOS_TRABAJO.EN_CURSO && !anterior.iniciada_en) {
    cambios.iniciada_en = new Date();
  }

  await proyectoActividadesRepositorio.actualizar(pool, id, cambios);
  const actualizada = await proyectoActividadesRepositorio.obtenerPorId(pool, id);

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
    await notificacionesServicio.notificar(pool, {
      usuarioId: actualizada.responsable_id,
      tipo: "actividad_asignada",
      mensaje: `Te asignaron la actividad "${actualizada.descripcion}" en el proyecto ${proyecto.codigo_pry}.`,
      enlace: `#/proyectos/${actualizada.proyecto_id}`,
    });
  }

  if (
    datos.prioridad &&
    datos.prioridad !== anterior.prioridad &&
    datos.prioridad !== PRIORIDADES.NORMAL
  ) {
    await avisarPrioridad(pool, actualizada, usuarioId);
  }

  return conDocumento(actualizada);
}

// Al marcar una actividad Alta o Urgente se avisa a su responsable, a los
// responsables de las demás actividades de la misma fase y al responsable del
// proyecto (nunca a quien hizo el cambio).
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

async function eliminarActividad(pool, id, usuarioId) {
  const anterior = await obtenerActividad(pool, id);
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
  eliminarActividad,
  sincronizarConDocumentos,
};
