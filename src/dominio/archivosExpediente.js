// Archivos del expediente de diseño (Fase 6b, decisiones del 2026-12-10): única fuente de qué
// archivos se aceptan, de qué tamaño y cuándo se pueden subir o quitar.
//
// - El expediente y sus salidas, verificaciones, validaciones y cambios aceptan planos y
//   documentos: PDF, imágenes, Word, Excel, CAD (DWG, DXF, STEP) y ZIP, hasta 25 MB.
// - Los demás documentos del ERP siguen con PDF e imágenes, hasta 10 MB.
// - Se suben y se quitan solo mientras el registro se puede editar: el expediente pendiente o,
//   en un cambio, el cambio pendiente (también en un expediente liberado).

const { ESTADOS } = require("./estadoExpedienteDiseno");

const MB = 1024 * 1024;
const LIMITE_GENERAL = 10 * MB;
const LIMITE_EXPEDIENTE = 25 * MB;

const TABLAS_EXPEDIENTE = [
  "expedientes_diseno",
  "salidas_diseno",
  "verificaciones",
  "validaciones",
  "cambios_diseno",
];

// Los programas de CAD y los ZIP no siempre traen un tipo conocido: el navegador manda
// application/octet-stream, así que para ellos cuenta la extensión.
const DESCONOCIDO = "application/octet-stream";
const IMAGENES = {
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  webp: ["image/webp"],
  gif: ["image/gif"],
};
const TIPOS_GENERALES = { pdf: ["application/pdf"], ...IMAGENES };
const TIPOS_EXPEDIENTE = {
  ...TIPOS_GENERALES,
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  dwg: [
    "image/vnd.dwg",
    "image/x-dwg",
    "application/acad",
    "application/x-acad",
    "application/dwg",
    "application/x-dwg",
    "application/autocad_dwg",
    DESCONOCIDO,
  ],
  dxf: [
    "image/vnd.dxf",
    "image/x-dxf",
    "application/dxf",
    "application/x-dxf",
    "text/plain",
    DESCONOCIDO,
  ],
  step: ["model/step", "application/step", "application/x-step", "text/plain", DESCONOCIDO],
  stp: ["model/step", "application/step", "application/x-step", "text/plain", DESCONOCIDO],
  zip: ["application/zip", "application/x-zip-compressed", DESCONOCIDO],
};

const esDelExpediente = (tabla) => TABLAS_EXPEDIENTE.includes(tabla);

function reglaDeTabla(tabla) {
  return esDelExpediente(tabla)
    ? {
        tipos: TIPOS_EXPEDIENTE,
        limite: LIMITE_EXPEDIENTE,
        texto: "PDF, imágenes, Word, Excel, DWG, DXF, STEP o ZIP",
      }
    : { tipos: TIPOS_GENERALES, limite: LIMITE_GENERAL, texto: "imágenes y PDF" };
}

function extensionDe(nombre) {
  const partes = String(nombre || "")
    .toLowerCase()
    .split(".");
  return partes.length > 1 ? partes.pop() : "";
}

// Qué falla del archivo para esa tabla: null si se acepta, o { motivo, mensaje }.
function problemaDelArchivo(tabla, { nombre, mimetype, tamano }) {
  const { tipos, limite, texto } = reglaDeTabla(tabla);
  const extension = extensionDe(nombre);
  // Los documentos generales se revisan por tipo, como siempre; los del expediente, por
  // extensión y tipo.
  const aceptado = esDelExpediente(tabla)
    ? (tipos[extension] || []).includes(mimetype)
    : Object.values(tipos).some((lista) => lista.includes(mimetype));
  if (!aceptado) {
    return { motivo: "tipo", mensaje: `Tipo de archivo no permitido. Solo se aceptan ${texto}.` };
  }
  if (tamano > limite) {
    return {
      motivo: "tamano",
      mensaje: `El archivo pesa más de ${limite / MB} MB, el máximo para este documento.`,
    };
  }
  return null;
}

// Lo que acepta el selector de archivos del navegador (atributo accept).
function acceptDe(tabla) {
  const { tipos } = reglaDeTabla(tabla);
  return Object.keys(tipos)
    .map((extension) => `.${extension}`)
    .join(",");
}

const ADMITEN_CAMBIOS = [ESTADOS.PENDIENTE, ESTADOS.APROBADO, ESTADOS.APROBADO_CON_RESTRICCIONES];

// Si los archivos del registro se pueden subir o quitar: null si sí, o el motivo.
function motivoSoloLectura(tabla, { registro, expediente }) {
  if (tabla === "cambios_diseno") {
    if (registro.estado !== "pendiente") return "El cambio ya se decidió: sus archivos no cambian.";
    if (!ADMITEN_CAMBIOS.includes(expediente.estado_liberacion)) {
      return "El expediente se rechazó: sus archivos no cambian.";
    }
    return null;
  }
  if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) {
    return "El expediente ya se decidió: sus archivos no cambian.";
  }
  return null;
}

module.exports = {
  LIMITE_GENERAL,
  LIMITE_EXPEDIENTE,
  TABLAS_EXPEDIENTE,
  esDelExpediente,
  reglaDeTabla,
  extensionDe,
  problemaDelArchivo,
  acceptDe,
  motivoSoloLectura,
};
