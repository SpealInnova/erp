// Ausencias de los operarios (Fase 8a-3; reglas en dominio/ausencias.js).
//
// - El operario avisa "No disponible" desde el celular (queda solicitada; también sin señal con
//   id_cliente) y puede anular la suya mientras siga por decidir.
// - Los supervisores de producción, Talento Humano y SST (gestionar_ausencias) la deciden, la
//   registran directamente (queda aprobada) y la anulan. Avisos: a los supervisores, a Talento
//   Humano, a SST y a los responsables de las etapas de sus tareas abiertas; la decisión, al
//   operario.
// - El soporte (foto o PDF) va en archivos_adjuntos con la tabla 'ausencias', a DRIVE_FOLDER_ID; lo
//   ven solo el operario, Talento Humano y SST.
// - Horas fuera de la jornada por operario y mes, para la nómina.
const ausenciasRepositorio = require("../repositorios/ausenciasRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const archivosAdjuntosRepositorio = require("../repositorios/archivosAdjuntosRepositorio");
const archivosAdjuntos = require("./archivosAdjuntos");
const archivosDrive = require("./archivosDrive");
const auditoria = require("./auditoria");
const notificacionesServicio = require("./notificaciones");
const { exigirPermiso } = require("./autorizacion");
const reglas = require("../dominio/ausencias");
const jornada = require("../dominio/jornadaLaboral");
const { tienePermiso } = require("../dominio/permisos");
const { esOperario } = require("../dominio/operarios");
const { destinatariosSolicitud } = require("../dominio/asignacionOperarios");
const { horaAceptada } = require("../dominio/tiempoTrabajado");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const { ErrorArchivoNoEncontrado } = require("../dominio/erroresArchivosAdjuntos");
const {
  ErrorSolicitudNoEncontrada,
  ErrorSolicitudDecidida,
  ErrorDatosSolicitud,
} = require("../dominio/erroresProduccion");

const TABLA = "ausencias";

const FORMATO = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function rango(ausencia) {
  return `del ${FORMATO.format(new Date(ausencia.desde))} al ${FORMATO.format(new Date(ausencia.hasta))}`;
}

function esDuplicado(error) {
  return error && error.code === "ER_DUP_ENTRY";
}

function fecha(valor) {
  return valor instanceof Date ? valor : new Date(valor);
}

// Lo que ve quien consulta: sin el detalle del soporte si no puede verlo.
function paraUsuario(ausencia, usuario) {
  return {
    ...ausencia,
    puede_ver_soporte: reglas.puedeVerSoporte(usuario, ausencia),
  };
}

async function auditar(pool, { id, accion, usuarioId, anterior }) {
  const nueva = await ausenciasRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion,
    usuarioId,
    datosAnteriores: anterior || null,
    datosNuevos: nueva,
  });
  return nueva;
}

// A quién se avisa una no disponibilidad: supervisores, Talento Humano, SST y los responsables de
// las etapas de sus tareas abiertas.
async function avisarSolicitud(pool, ausencia, usuarioId) {
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  const tareas = await produccionRepositorio.listarAbiertasDeResponsables(pool, [usuarioId]);
  const etapas = new Map(tareas.map((t) => [`${t.proyecto_id}|${t.fase}`, t]));
  const responsablesEtapa = [];
  for (const tarea of etapas.values()) {
    const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
      pool,
      tarea.proyecto_id,
      tarea.fase
    );
    responsablesEtapa.push(...deEtapa.map((u) => u.id));
  }
  const destinatarios = destinatariosSolicitud({
    usuarios,
    responsablesEtapa,
    cargosExtra: reglas.CARGOS_SOPORTE,
    excluir: usuarioId,
  });
  const mensaje = `${ausencia.usuario_nombre} no estará disponible ${rango(ausencia)} (${reglas.TIPOS_AUSENCIA[ausencia.tipo]}). Está por decidir.`;
  for (const destinatario of destinatarios) {
    try {
      await notificacionesServicio.notificar(pool, {
        usuarioId: destinatario,
        tipo: "ausencia_solicitada",
        mensaje,
        enlace: "#/produccion/ausencias",
        enviarCorreo: true,
      });
    } catch (error) {
      console.error(
        `No se pudo avisar la ausencia ${ausencia.id} al usuario ${destinatario}:`,
        error.message
      );
    }
  }
}

// 🚫 No disponible: el operario la solicita.
async function solicitar(pool, usuarioId, datos, { ahora = new Date() } = {}) {
  const idCliente = datos.id_cliente || null;
  const repetida = await ausenciasRepositorio.buscarPorIdCliente(pool, idCliente);
  if (repetida) return repetida;
  const problemas = reglas.problemasAusencia(datos, { ahora, origen: "solicitud" });
  if (problemas.length) throw new ErrorDatosSolicitud(problemas);
  let id;
  try {
    id = await ausenciasRepositorio.crear(pool, {
      usuarioId,
      tipo: datos.tipo,
      desde: fecha(datos.desde),
      hasta: fecha(datos.hasta),
      justificacion: String(datos.justificacion).trim(),
      origen: "solicitud",
      estado: "solicitada",
      idCliente,
      registradoEn: horaAceptada(datos.registrado_en, { ahora }),
      creadoPor: usuarioId,
    });
  } catch (error) {
    if (idCliente && esDuplicado(error)) {
      return ausenciasRepositorio.buscarPorIdCliente(pool, idCliente);
    }
    throw error;
  }
  const ausencia = await auditar(pool, { id, accion: "crear", usuarioId });
  await avisarSolicitud(pool, ausencia, usuarioId);
  return ausencia;
}

// Un supervisor, Talento Humano o SST la registra (queda aprobada). Solo de operarios.
async function registrar(pool, datos, usuarioId, { ahora = new Date() } = {}) {
  await exigirPermiso(pool, usuarioId, reglas.PERMISO_AUSENCIAS);
  const operario = await usuariosRepositorio.buscarPorId(pool, datos.usuario_id);
  if (!operario || !esOperario(operario)) {
    throw new ErrorDatosSolicitud(["Elige un operario: las ausencias son de los operarios."]);
  }
  const problemas = reglas.problemasAusencia(datos, { ahora, origen: "registro" });
  if (problemas.length) throw new ErrorDatosSolicitud(problemas);
  const id = await ausenciasRepositorio.crear(pool, {
    usuarioId: operario.id,
    tipo: datos.tipo,
    desde: fecha(datos.desde),
    hasta: fecha(datos.hasta),
    justificacion: String(datos.justificacion).trim(),
    origen: "registro",
    estado: "aprobada",
    decididoPor: usuarioId,
    decididoEn: ahora,
    registradoEn: ahora,
    creadoPor: usuarioId,
  });
  const ausencia = await auditar(pool, { id, accion: "crear", usuarioId });
  await notificacionesServicio.notificar(pool, {
    usuarioId: operario.id,
    tipo: "ausencia_registrada",
    mensaje: `Se registró tu ausencia ${rango(ausencia)} (${reglas.TIPOS_AUSENCIA[ausencia.tipo]}).`,
    enlace: "#/produccion/mi-semana",
  });
  return ausencia;
}

async function exigirAusencia(pool, id) {
  const ausencia = await ausenciasRepositorio.obtenerPorId(pool, id);
  if (!ausencia) throw new ErrorSolicitudNoEncontrada("No se encontró la ausencia.");
  return ausencia;
}

// Aprobar o rechazar una solicitada (rechazar pide la respuesta), una sola vez.
async function decidir(pool, id, { aprobar, respuesta }, usuarioId) {
  await exigirPermiso(pool, usuarioId, reglas.PERMISO_AUSENCIAS);
  const anterior = await exigirAusencia(pool, id);
  const texto = String(respuesta || "").trim();
  if (!aprobar && !texto) throw new ErrorDatosSolicitud(["Escribe la respuesta para el operario."]);
  const cambiadas = await ausenciasRepositorio.decidir(pool, id, {
    estado: aprobar ? "aprobada" : "rechazada",
    respuesta: texto,
    decididoPor: usuarioId,
  });
  if (!cambiadas) throw new ErrorSolicitudDecidida("Esta ausencia ya se decidió.");
  const ausencia = await auditar(pool, { id, accion: "actualizar", usuarioId, anterior });
  await notificacionesServicio.notificar(pool, {
    usuarioId: ausencia.usuario_id,
    tipo: "ausencia_decidida",
    mensaje: aprobar
      ? `Aprobaron tu ausencia ${rango(ausencia)}.${texto ? ` ${texto}` : ""}`
      : `No aprobaron tu ausencia ${rango(ausencia)}: ${texto}`,
    enlace: "#/produccion/mi-semana",
    enviarCorreo: true,
  });
  return ausencia;
}

// Anular: el operario, la suya mientras siga por decidir; los que gestionan ausencias, una
// solicitada o aprobada.
async function anular(pool, id, { respuesta }, usuarioId) {
  const anterior = await exigirAusencia(pool, id);
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const esSuya = Number(anterior.usuario_id) === Number(usuarioId);
  const gestiona = tienePermiso(usuario, reglas.PERMISO_AUSENCIAS);
  if (!gestiona && !esSuya) {
    throw new ErrorSinPermiso("Anular ausencias lo hacen los supervisores, Talento Humano o SST.");
  }
  if (!gestiona && anterior.estado !== "solicitada") {
    throw new ErrorSolicitudDecidida(
      "Tu ausencia ya se decidió: pídele a tu supervisor que la anule."
    );
  }
  const cambiadas = await ausenciasRepositorio.anular(pool, id, {
    respuesta: String(respuesta || "").trim(),
    usuarioId,
  });
  if (!cambiadas) throw new ErrorSolicitudDecidida("Esta ausencia ya no se puede anular.");
  const ausencia = await auditar(pool, { id, accion: "actualizar", usuarioId, anterior });
  if (!esSuya) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: ausencia.usuario_id,
      tipo: "ausencia_anulada",
      mensaje: `Se anuló tu ausencia ${rango(ausencia)}.${ausencia.respuesta ? ` ${ausencia.respuesta}` : ""}`,
      enlace: "#/produccion/mi-semana",
    });
  }
  return ausencia;
}

// Pestaña Producción › Ausencias.
async function listar(pool, usuarioId, filtros = {}) {
  await exigirPermiso(pool, usuarioId, reglas.PERMISO_AUSENCIAS);
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const lista = await ausenciasRepositorio.listar(pool, filtros);
  return lista.map((a) => paraUsuario(a, usuario));
}

// Las del operario ("Mis solicitudes").
async function listarDeOperario(pool, usuarioId, { limite = 20 } = {}) {
  return ausenciasRepositorio.listar(pool, { usuarioId, limite });
}

// Soporte: lo sube el operario (la suya) o quien gestiona ausencias.
async function subirSoporte(pool, id, usuarioId, { archivo, idCliente }) {
  if (idCliente) {
    const existente = await archivosAdjuntosRepositorio.buscarPorIdCliente(pool, idCliente);
    if (existente) return existente;
  }
  const ausencia = await exigirAusencia(pool, id);
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const esSuya = Number(ausencia.usuario_id) === Number(usuarioId);
  if (!esSuya && !tienePermiso(usuario, reglas.PERMISO_AUSENCIAS)) {
    throw new ErrorSolicitudNoEncontrada("No se encontró la ausencia.");
  }
  return archivosAdjuntos.subirArchivo(
    pool,
    {
      tabla: TABLA,
      registroId: id,
      archivo,
      idCliente,
      carpetaId: process.env.DRIVE_FOLDER_ID || null,
    },
    usuarioId
  );
}

async function exigirVerSoporte(pool, id, usuarioId) {
  const ausencia = await exigirAusencia(pool, id);
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  if (!reglas.puedeVerSoporte(usuario, ausencia)) {
    throw new ErrorSinPermiso(
      "El soporte de una ausencia lo ven solo Talento Humano, SST y el operario."
    );
  }
  return ausencia;
}

async function listarSoportes(pool, id, usuarioId) {
  await exigirVerSoporte(pool, id, usuarioId);
  const archivos = await archivosAdjuntosRepositorio.listarPorRegistro(pool, TABLA, id);
  return archivos.map((a) => ({
    id: a.id,
    nombre_archivo: a.nombre_archivo,
    mime_type: a.mime_type,
    tamano_bytes: a.tamano_bytes,
    created_at: a.created_at,
  }));
}

async function descargarSoporte(pool, id, archivoId, usuarioId) {
  await exigirVerSoporte(pool, id, usuarioId);
  const archivo = await archivosAdjuntosRepositorio.obtenerPorId(pool, archivoId);
  if (!archivo || archivo.deleted_at || archivo.tabla !== TABLA || archivo.registro_id !== id) {
    throw new ErrorArchivoNoEncontrado();
  }
  return { archivo, contenido: await archivosDrive.descargarArchivo(archivo.drive_file_id) };
}

// Horas fuera de la jornada de cada operario en el mes ('AAAA-MM'), para la nómina: almuerzo,
// antes de las 7:30, después de las 17:30, fines de semana y festivos.
async function horasFueraDeJornada(pool, usuarioId, { mes, ahora = new Date() } = {}) {
  await exigirPermiso(pool, usuarioId, reglas.PERMISO_AUSENCIAS);
  const elMes = /^\d{4}-\d{2}$/.test(String(mes || "")) ? mes : jornada.hoyClave(ahora).slice(0, 7);
  const desde = jornada.inicioDia(`${elMes}-01`);
  const [anio, numero] = elMes.split("-").map(Number);
  const siguiente =
    numero === 12 ? `${anio + 1}-01-01` : `${anio}-${String(numero + 1).padStart(2, "0")}-01`;
  const hasta = jornada.inicioDia(siguiente);
  const tope = hasta < ahora ? hasta : ahora;
  const usuarios = (await usuariosRepositorio.listarActivosConCargo(pool)).filter(esOperario);
  const periodos = await periodosTrabajoRepositorio.listarDeUsuariosEntre(
    pool,
    usuarios.map((u) => u.id),
    desde,
    hasta
  );
  const operarios = usuarios.map((u) => {
    const suyos = periodos.filter((p) => p.usuario_id === u.id);
    const opciones = { desde, hasta: tope, ahora };
    return {
      id: u.id,
      nombre: u.nombre,
      cargo: u.cargo,
      minutos_dentro: jornada.minutosDentroDeJornada(suyos, opciones),
      minutos_fuera: jornada.minutosFueraDeJornada(suyos, opciones),
    };
  });
  return { mes: elMes, operarios };
}

module.exports = {
  solicitar,
  registrar,
  decidir,
  anular,
  listar,
  listarDeOperario,
  subirSoporte,
  listarSoportes,
  descargarSoporte,
  horasFueraDeJornada,
};
