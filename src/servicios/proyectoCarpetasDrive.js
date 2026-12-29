const archivosDrive = require("./archivosDrive");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const proyectoDriveCarpetasRepositorio = require("../repositorios/proyectoDriveCarpetasRepositorio");
const { ErrorEnlaceInconsistente } = require("../dominio/erroresEnlaces");

// Un documento antiguo puede apuntar a un proyecto (o requisición) que ya se
// eliminó: sin proyecto no hay carpeta de Drive donde guardar la evidencia.
function exigirProyecto(proyecto) {
  if (proyecto) return proyecto;
  throw new ErrorEnlaceInconsistente(
    "El proyecto de este documento ya no existe. Edítalo, elige un proyecto activo y vuelve a subir la evidencia."
  );
}

async function resolverProyectoYFase(pool, tabla, registro) {
  if (tabla === "proyectos") {
    return { proyectoId: registro.id, fase: registro.estado, proyecto: registro };
  }
  // Las de la actividad, sus archivos de referencia y las novedades (que traen el proyecto y la
  // fase de su actividad) van a la carpeta de la fase de la actividad.
  if (["proyecto_actividades", "actividad_instrucciones", "actividad_novedades"].includes(tabla)) {
    const proyecto = exigirProyecto(
      await proyectosRepositorio.obtenerPorId(pool, registro.proyecto_id)
    );
    return { proyectoId: registro.proyecto_id, fase: registro.fase, proyecto };
  }
  // Requisiciones, reportes de servicio, actas y pruebas FAT (las trae su
  // repositorio con el proyecto del equipo) llevan su proyecto: la evidencia
  // va a la carpeta de la fase en la que está el proyecto.
  if (
    [
      "requisiciones",
      "reportes_servicio_tecnico",
      "actas_entrega_equipos",
      "actas_cierre_satisfaccion",
      "pruebas_fat",
    ].includes(tabla)
  ) {
    const proyecto = exigirProyecto(
      await proyectosRepositorio.obtenerPorId(pool, registro.proyecto_id)
    );
    return { proyectoId: registro.proyecto_id, fase: proyecto.estado, proyecto };
  }
  if (tabla === "ordenes_compra") {
    const requisicion = await requisicionesRepositorio.obtenerPorId(pool, registro.requisicion_id);
    const proyecto = exigirProyecto(
      requisicion && (await proyectosRepositorio.obtenerPorId(pool, requisicion.proyecto_id))
    );
    return { proyectoId: proyecto.id, fase: proyecto.estado, proyecto };
  }
  throw new Error(`Tabla no soportada para carpetas de Drive: ${tabla}`);
}

async function obtenerOCrearCarpetaProyecto(pool, proyecto) {
  if (proyecto.drive_folder_id) {
    return proyecto.drive_folder_id;
  }
  const carpeta = await archivosDrive.crearCarpeta({
    nombre: proyecto.codigo_pry,
    parentId: process.env.DRIVE_FOLDER_ID,
  });
  await proyectosRepositorio.actualizar(pool, proyecto.id, { drive_folder_id: carpeta.id });
  return carpeta.id;
}

async function obtenerOCrearCarpetaFase(pool, proyectoId, fase, carpetaProyectoId) {
  const existente = await proyectoDriveCarpetasRepositorio.obtenerPorProyectoYFase(
    pool,
    proyectoId,
    fase
  );
  if (existente) {
    return existente.drive_folder_id;
  }
  const carpeta = await archivosDrive.crearCarpeta({ nombre: fase, parentId: carpetaProyectoId });
  await proyectoDriveCarpetasRepositorio.crear(pool, {
    proyectoId,
    fase,
    driveFolderId: carpeta.id,
  });
  return carpeta.id;
}

async function obtenerCarpetaParaArchivo(pool, { tabla, registro }) {
  const { proyectoId, fase, proyecto } = await resolverProyectoYFase(pool, tabla, registro);
  const carpetaProyectoId = await obtenerOCrearCarpetaProyecto(pool, proyecto);
  return obtenerOCrearCarpetaFase(pool, proyectoId, fase, carpetaProyectoId);
}

module.exports = { obtenerCarpetaParaArchivo };
