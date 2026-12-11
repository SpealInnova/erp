// Configuración del módulo lógico del expediente (Fase 6d): una por expediente.
const { CAMPOS } = require("../dominio/moduloLogico");

async function obtener(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT m.*, DATE_FORMAT(m.fecha_carga, '%Y-%m-%d') AS fecha_carga,
            u.nombre AS responsable_nombre
       FROM configuraciones_modulo_logico m
       LEFT JOIN usuarios u ON u.id = m.responsable_id
      WHERE m.expediente_id = ? AND m.deleted_at IS NULL`,
    [expedienteId]
  );
  return filas[0] || null;
}

// Una fila por expediente (UNIQUE expediente_id): se crea o se actualiza con los campos que
// llegan.
async function guardar(conexion, expedienteId, datos, usuarioId) {
  const campos = CAMPOS.filter((c) => c in datos);
  const columnas = [...campos, "created_by", "updated_by"];
  const actualizar = [...campos, "updated_by"].map((c) => `${c} = VALUES(${c})`);
  await conexion.query(
    `INSERT INTO configuraciones_modulo_logico (expediente_id, ${columnas.join(", ")})
     VALUES (?, ${columnas.map(() => "?").join(", ")})
     ON DUPLICATE KEY UPDATE ${[...actualizar, "deleted_at = NULL"].join(", ")}`,
    [expedienteId, ...campos.map((c) => datos[c]), usuarioId, usuarioId]
  );
}

module.exports = { obtener, guardar };
