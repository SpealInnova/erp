// Configuración del módulo lógico del expediente (Fase 6d): una por expediente, con sus pruebas
// de funciones y la aprobación del Director (Fase 6e).
const { CAMPOS } = require("../dominio/moduloLogico");

async function obtener(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT m.*, DATE_FORMAT(m.fecha_carga, '%Y-%m-%d') AS fecha_carga,
            u.nombre AS responsable_nombre, a.nombre AS aprobado_por_nombre
       FROM configuraciones_modulo_logico m
       LEFT JOIN usuarios u ON u.id = m.responsable_id
       LEFT JOIN usuarios a ON a.id = m.aprobado_por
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

async function listarPruebas(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT id, expediente_id, funcion, resultado_obtenido, cumple
       FROM pruebas_modulo_logico
      WHERE expediente_id = ? AND deleted_at IS NULL
      ORDER BY id`,
    [expedienteId]
  );
  return filas;
}

// Una fila por función (UNIQUE expediente_id, funcion): se crea o se actualiza.
async function guardarPrueba(conexion, expedienteId, prueba, usuarioId) {
  await conexion.query(
    `INSERT INTO pruebas_modulo_logico
       (expediente_id, funcion, resultado_obtenido, cumple, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE resultado_obtenido = VALUES(resultado_obtenido),
       cumple = VALUES(cumple), updated_by = VALUES(updated_by), deleted_at = NULL`,
    [expedienteId, prueba.funcion, prueba.resultado_obtenido, prueba.cumple, usuarioId, usuarioId]
  );
}

async function quitarAprobacion(conexion, configuracionId) {
  await conexion.query(
    `UPDATE configuraciones_modulo_logico SET aprobado_por = NULL, aprobado_en = NULL
      WHERE id = ?`,
    [configuracionId]
  );
}

async function aprobar(conexion, configuracionId, usuarioId) {
  await conexion.query(
    `UPDATE configuraciones_modulo_logico SET aprobado_por = ?, aprobado_en = NOW()
      WHERE id = ?`,
    [usuarioId, configuracionId]
  );
}

module.exports = { obtener, guardar, listarPruebas, guardarPrueba, quitarAprobacion, aprobar };
