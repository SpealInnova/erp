const archivosDrive = require("./archivosDrive");
const { enTransaccion } = require("./transaccion");

// Carpeta de Drive del expediente de diseño (Fase 6b): una por expediente, "EXP-… modelo", dentro
// de DRIVE_FOLDER_ID, igual que las de los proyectos. Se crea con el primer archivo, con el
// expediente bloqueado (FOR UPDATE): dos archivos a la vez no crean dos carpetas.
async function carpetaDelExpediente(pool, expedienteId) {
  return enTransaccion(pool, async (conexion) => {
    const [[expediente]] = await conexion.query(
      `SELECT id, codigo_expediente, modelo, drive_folder_id FROM expedientes_diseno
       WHERE id = ? FOR UPDATE`,
      [expedienteId]
    );
    if (expediente.drive_folder_id) return expediente.drive_folder_id;
    const carpeta = await archivosDrive.crearCarpeta({
      nombre: [expediente.codigo_expediente, expediente.modelo].filter(Boolean).join(" "),
      parentId: process.env.DRIVE_FOLDER_ID,
    });
    await conexion.query("UPDATE expedientes_diseno SET drive_folder_id = ? WHERE id = ?", [
      carpeta.id,
      expedienteId,
    ]);
    return carpeta.id;
  });
}

module.exports = { carpetaDelExpediente };
