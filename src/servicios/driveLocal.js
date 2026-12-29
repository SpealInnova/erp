// Drive local, SOLO para desarrollo y evaluación (docs/EVALUACION.md).
//
// Se activa si DRIVE_LOCAL_DIR está definida Y la base es local (DB_HOST 127.0.0.1 o localhost).
// En los sitios publicados la base es remota, así que nunca se activa aunque alguien defina la
// variable. Las evidencias quedan en esa carpeta en vez de subir a Google Drive:
//   <DRIVE_LOCAL_DIR>/<carpetaId>/.carpeta.json        nombre y carpeta padre
//   <DRIVE_LOCAL_DIR>/<carpetaId>/<archivoId>__<nombre>
// y app.js las sirve en /evidencias-locales/ (solo en este modo).

const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");

const RUTA_WEB = "/evidencias-locales";
const HOSTS_LOCALES = ["127.0.0.1", "localhost"];

function carpetaRaiz() {
  const dir = process.env.DRIVE_LOCAL_DIR;
  if (!dir || !HOSTS_LOCALES.includes(String(process.env.DB_HOST).trim())) return null;
  return path.resolve(dir);
}

const activo = () => carpetaRaiz() !== null;
const nuevoId = () => `local-${crypto.randomBytes(8).toString("hex")}`;

// El id viene de la base: solo se acepta uno generado aquí, para no salir de la carpeta.
function rutaDe(id) {
  if (!/^local-[0-9a-f]{16}$/.test(String(id))) {
    throw new Error(`Carpeta local no válida: ${id}`);
  }
  return path.join(carpetaRaiz(), id);
}

function nombreSeguro(nombre) {
  const limpio = path
    .basename(String(nombre))
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim();
  return (limpio || "archivo").slice(0, 120);
}

async function crearCarpeta({ nombre, parentId }) {
  const id = nuevoId();
  await fs.mkdir(rutaDe(id), { recursive: true });
  await fs.writeFile(
    path.join(rutaDe(id), ".carpeta.json"),
    JSON.stringify({ nombre, parentId: parentId || null }, null, 2)
  );
  return { id };
}

async function renombrarCarpeta({ carpetaId, nombre }) {
  const archivo = path.join(rutaDe(carpetaId), ".carpeta.json");
  const datos = JSON.parse(await fs.readFile(archivo, "utf8"));
  await fs.writeFile(archivo, JSON.stringify({ ...datos, nombre }, null, 2));
}

async function subirArchivo({ nombre, buffer, parentId }) {
  // Sin carpeta (DRIVE_FOLDER_ID vacía, como en las copias), va a una carpeta "sin-carpeta".
  const carpeta = parentId && /^local-/.test(parentId) ? parentId : null;
  const destino = carpeta ? rutaDe(carpeta) : path.join(carpetaRaiz(), "sin-carpeta");
  await fs.mkdir(destino, { recursive: true });
  const id = nuevoId();
  const archivo = `${id}__${nombreSeguro(nombre)}`;
  await fs.writeFile(path.join(destino, archivo), buffer);
  const enlace = [RUTA_WEB, carpeta || "sin-carpeta", encodeURIComponent(archivo)].join("/");
  return { driveFileId: id, driveEnlace: enlace };
}

// Fase 8a: el contenido de un archivo subido aquí (lo descarga el operario desde su tarea).
async function leerArchivo(id) {
  if (!/^local-[0-9a-f]{16}$/.test(String(id))) throw new Error(`Archivo local no válido: ${id}`);
  const raiz = carpetaRaiz();
  const carpetas = await fs.readdir(raiz, { withFileTypes: true });
  for (const carpeta of carpetas.filter((c) => c.isDirectory())) {
    const archivos = await fs.readdir(path.join(raiz, carpeta.name));
    const nombre = archivos.find((a) => a.startsWith(`${id}__`));
    if (nombre) return fs.readFile(path.join(raiz, carpeta.name, nombre));
  }
  throw new Error(`Archivo local no encontrado: ${id}`);
}

module.exports = {
  activo,
  carpetaRaiz,
  crearCarpeta,
  renombrarCarpeta,
  subirArchivo,
  leerArchivo,
  RUTA_WEB,
};
