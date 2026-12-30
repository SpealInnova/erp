const archivosAdjuntosRepositorio = require("../repositorios/archivosAdjuntosRepositorio");
const archivosDrive = require("./archivosDrive");
const proyectoCarpetasDrive = require("./proyectoCarpetasDrive");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const ordenesCompraRepositorio = require("../repositorios/ordenesCompraRepositorio");
const reportesServicioTecnicoRepositorio = require("../repositorios/reportesServicioTecnicoRepositorio");
const actasEntregaRepositorio = require("../repositorios/actasEntregaRepositorio");
const actasCierreRepositorio = require("../repositorios/actasCierreRepositorio");
const pruebasFatRepositorio = require("../repositorios/pruebasFatRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const salidasDisenoRepositorio = require("../repositorios/salidasDisenoRepositorio");
const verificacionesRepositorio = require("../repositorios/verificacionesRepositorio");
const validacionesRepositorio = require("../repositorios/validacionesRepositorio");
const cambiosDisenoRepositorio = require("../repositorios/cambiosDisenoRepositorio");
const novedadesRepositorio = require("../repositorios/novedadesRepositorio");
const ausenciasRepositorio = require("../repositorios/ausenciasRepositorio");
const expedienteCarpetaDrive = require("./expedienteCarpetaDrive");
const auditoria = require("./auditoria");
const archivosExpediente = require("../dominio/archivosExpediente");
const {
  ErrorTablaNoPermitida,
  ErrorRegistroNoExiste,
  ErrorArchivoNoEncontrado,
  ErrorTipoArchivoNoPermitido,
  ErrorArchivoMuyGrande,
  ErrorArchivoNoEditable,
} = require("../dominio/erroresArchivosAdjuntos");

const TABLA = "archivos_adjuntos";

const VERIFICADORES_POR_TABLA = {
  proyectos: proyectosRepositorio.obtenerPorId,
  proyecto_actividades: proyectoActividadesRepositorio.obtenerPorId,
  requisiciones: requisicionesRepositorio.obtenerPorId,
  ordenes_compra: ordenesCompraRepositorio.obtenerPorId,
  reportes_servicio_tecnico: reportesServicioTecnicoRepositorio.obtenerPorId,
  actas_entrega_equipos: actasEntregaRepositorio.obtenerPorId,
  actas_cierre_satisfaccion: actasCierreRepositorio.obtenerPorId,
  pruebas_fat: pruebasFatRepositorio.obtenerPorId,
  // Fase 6b: el expediente de diseño y sus registros
  expedientes_diseno: expedientesDisenoRepositorio.obtenerPorId,
  salidas_diseno: salidasDisenoRepositorio.obtenerPorId,
  verificaciones: verificacionesRepositorio.obtenerPorId,
  validaciones: validacionesRepositorio.obtenerPorId,
  cambios_diseno: cambiosDisenoRepositorio.obtenerPorId,
  // Fase 8a: registro_id es la actividad (archivos de referencia) o la novedad.
  actividad_instrucciones: proyectoActividadesRepositorio.obtenerPorId,
  actividad_novedades: novedadesRepositorio.obtenerPorId,
  // Fase 8a-3: soporte de una ausencia. Solo por las rutas de Producción (servicios/ausencias.js),
  // que dejan verlo al operario, a Talento Humano y a SST: las rutas generales no lo aceptan.
  ausencias: ausenciasRepositorio.obtenerPorId,
};

// Tablas cuyos archivos no se listan ni se quitan por las rutas generales (/archivos-adjuntos).
const TABLAS_RESERVADAS = ["ausencias"];

async function verificarRegistroExiste(pool, tabla, registroId) {
  const verificador = VERIFICADORES_POR_TABLA[tabla];
  if (!verificador) {
    throw new ErrorTablaNoPermitida();
  }
  const registroPadre = await verificador(pool, registroId);
  if (!registroPadre) {
    throw new ErrorRegistroNoExiste();
  }
  return registroPadre;
}

// Fase 6b: el expediente del registro y si sus archivos se pueden cambiar
// (dominio/archivosExpediente.js). Los demás documentos no tienen esa regla.
async function edicionDe(pool, tabla, registro) {
  if (!archivosExpediente.esDelExpediente(tabla)) return { expedienteId: null, motivo: null };
  const expediente =
    tabla === "expedientes_diseno"
      ? registro
      : await expedientesDisenoRepositorio.obtenerPorId(pool, registro.expediente_id);
  if (!expediente) throw new ErrorRegistroNoExiste();
  return {
    expedienteId: expediente.id,
    motivo: archivosExpediente.motivoSoloLectura(tabla, { registro, expediente }),
  };
}

function exigirArchivoValido(tabla, archivo, nombre) {
  const problema = archivosExpediente.problemaDelArchivo(tabla, {
    nombre,
    mimetype: archivo.mimetype,
    tamano: archivo.size,
  });
  if (!problema) return;
  if (problema.motivo === "tamano") throw new ErrorArchivoMuyGrande(problema.mensaje);
  throw new ErrorTipoArchivoNoPermitido(problema.mensaje);
}

// idCliente (Fase 8a): código que genera el celular para una foto tomada sin conexión. Si ya
// llegó, devuelve el archivo que ya está y no lo sube otra vez.
// carpetaId (Fase 8a-3): la carpeta de Drive cuando el registro no es de un proyecto (soportes de
// ausencias, en DRIVE_FOLDER_ID).
async function subirArchivo(
  pool,
  { tabla, registroId, archivo, idCliente = null, carpetaId: carpetaFija = null },
  usuarioId
) {
  if (idCliente) {
    const existente = await archivosAdjuntosRepositorio.buscarPorIdCliente(pool, idCliente);
    if (existente) return existente;
  }
  const registroPadre = await verificarRegistroExiste(pool, tabla, registroId);
  const nombreArchivo = Buffer.from(archivo.originalname, "latin1").toString("utf8");
  exigirArchivoValido(tabla, archivo, nombreArchivo);

  const { expedienteId, motivo } = await edicionDe(pool, tabla, registroPadre);
  if (motivo) throw new ErrorArchivoNoEditable(motivo);

  // Los del expediente van a su carpeta; los reservados (soporte de una ausencia, 8a-3), a la
  // que se indique o a la raíz (DRIVE_FOLDER_ID); los demás, a la de la fase de su proyecto.
  const carpetaId =
    carpetaFija || TABLAS_RESERVADAS.includes(tabla)
      ? carpetaFija
      : expedienteId
        ? await expedienteCarpetaDrive.carpetaDelExpediente(pool, expedienteId)
        : await proyectoCarpetasDrive.obtenerCarpetaParaArchivo(pool, {
            tabla,
            registro: registroPadre,
          });

  const { driveFileId, driveEnlace } = await archivosDrive.subirArchivo({
    nombre: nombreArchivo,
    mimeType: archivo.mimetype,
    buffer: archivo.buffer,
    parentId: carpetaId,
  });

  let id;
  try {
    id = await archivosAdjuntosRepositorio.crear(pool, {
      tabla,
      registroId,
      nombreArchivo,
      mimeType: archivo.mimetype,
      tamanoBytes: archivo.size,
      driveFileId,
      driveEnlace,
      subidoPor: usuarioId,
      idCliente,
    });
  } catch (error) {
    // Dos envíos de la misma foto a la vez: queda la primera.
    if (idCliente && error.code === "ER_DUP_ENTRY") {
      return archivosAdjuntosRepositorio.buscarPorIdCliente(pool, idCliente);
    }
    throw error;
  }
  const registro = await archivosAdjuntosRepositorio.obtenerPorId(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: registro,
  });

  return registro;
}

// Con lo que acepta el selector (accept) y si se pueden subir o quitar (Fase 6b).
async function listarArchivos(pool, tabla, registroId) {
  if (TABLAS_RESERVADAS.includes(tabla)) throw new ErrorTablaNoPermitida();
  const registro = await verificarRegistroExiste(pool, tabla, registroId);
  const { motivo } = await edicionDe(pool, tabla, registro);
  return {
    archivos: await archivosAdjuntosRepositorio.listarPorRegistro(pool, tabla, registroId),
    editable: !motivo,
    solo_lectura: motivo,
    accept: archivosExpediente.acceptDe(tabla),
    limite_mb: archivosExpediente.reglaDeTabla(tabla).limite / (1024 * 1024),
  };
}

async function eliminarArchivo(pool, id, usuarioId) {
  const archivo = await archivosAdjuntosRepositorio.obtenerPorId(pool, id);
  if (!archivo || TABLAS_RESERVADAS.includes(archivo.tabla)) {
    throw new ErrorArchivoNoEncontrado();
  }
  if (archivosExpediente.esDelExpediente(archivo.tabla)) {
    const registro = await VERIFICADORES_POR_TABLA[archivo.tabla](pool, archivo.registro_id);
    if (registro) {
      const { motivo } = await edicionDe(pool, archivo.tabla, registro);
      if (motivo) throw new ErrorArchivoNoEditable(motivo);
    }
  }

  await archivosAdjuntosRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: archivo,
    datosNuevos: null,
  });
}

module.exports = { TABLAS_RESERVADAS, subirArchivo, listarArchivos, eliminarArchivo };
