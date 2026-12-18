const { HUELLA_SQL } = require("../repositorios/cadenaAuditoriaRepositorio");

// Única escritura de la auditoría. `hash` nace con la huella del contenido, que la base calcula
// con los valores ya guardados; después el sellado encadena el registro (integridadAuditoria.js).
async function registrar(
  pool,
  { tabla, registroId, accion, usuarioId, datosAnteriores, datosNuevos }
) {
  await pool.query(
    `INSERT INTO auditoria
       (tabla, registro_id, accion, usuario_id, datos_anteriores, datos_nuevos, hash)
     VALUES (?, ?, ?, ?, ?, ?, ${HUELLA_SQL})`,
    [
      tabla,
      registroId,
      accion,
      usuarioId || null,
      datosAnteriores ? JSON.stringify(datosAnteriores) : null,
      datosNuevos ? JSON.stringify(datosNuevos) : null,
    ]
  );
}

module.exports = { registrar };
