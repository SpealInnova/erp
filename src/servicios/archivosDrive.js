const { Readable } = require("stream");
// Solo el cliente de Drive (no todo "googleapis", que pesa ~210 MB).
const { drive: crearDrive, auth } = require("@googleapis/drive");
// En desarrollo, con DRIVE_LOCAL_DIR y base local, las evidencias van a una carpeta del equipo.
const driveLocal = require("./driveLocal");

function crearClienteDrive() {
  const oAuth2Client = new auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET
  );
  oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });
  return crearDrive({ version: "v3", auth: oAuth2Client });
}

async function subirArchivo({ nombre, mimeType, buffer, parentId }) {
  if (driveLocal.activo()) return driveLocal.subirArchivo({ nombre, buffer, parentId });
  const drive = crearClienteDrive();
  const carpetaDestino = parentId || process.env.DRIVE_FOLDER_ID;
  const respuesta = await drive.files.create({
    requestBody: {
      name: nombre,
      parents: carpetaDestino ? [carpetaDestino] : undefined,
    },
    media: {
      mimeType,
      body: Readable.from(buffer),
    },
    fields: "id, webViewLink",
  });
  return { driveFileId: respuesta.data.id, driveEnlace: respuesta.data.webViewLink };
}

async function crearCarpeta({ nombre, parentId }) {
  if (driveLocal.activo()) return driveLocal.crearCarpeta({ nombre, parentId });
  const drive = crearClienteDrive();
  const respuesta = await drive.files.create({
    requestBody: {
      name: nombre,
      mimeType: "application/vnd.google-apps.folder",
      parents: parentId ? [parentId] : undefined,
    },
    fields: "id",
  });
  return { id: respuesta.data.id };
}

async function renombrarCarpeta({ carpetaId, nombre }) {
  if (driveLocal.activo()) return driveLocal.renombrarCarpeta({ carpetaId, nombre });
  const drive = crearClienteDrive();
  await drive.files.update({ fileId: carpetaId, requestBody: { name: nombre } });
}

// Fase 8a: el contenido de un archivo (Buffer), para que el operario vea planos y fotos desde el
// ERP sin tener acceso a la carpeta de Drive.
async function descargarArchivo(driveFileId) {
  if (driveLocal.activo()) return driveLocal.leerArchivo(driveFileId);
  const drive = crearClienteDrive();
  const respuesta = await drive.files.get(
    { fileId: driveFileId, alt: "media" },
    { responseType: "arraybuffer" }
  );
  return Buffer.from(respuesta.data);
}

module.exports = { subirArchivo, crearCarpeta, renombrarCarpeta, descargarArchivo };
