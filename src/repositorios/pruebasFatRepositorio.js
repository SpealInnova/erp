// Pruebas FAT de cada equipo fabricado (Fase 3a). Repetir la prueba es otra fila.

const COLUMNAS = `f.id, f.equipo_id, DATE_FORMAT(f.fecha, '%Y-%m-%d') AS fecha, f.resultado,
  f.responsable_id, u.nombre AS responsable, f.observaciones, f.created_by, f.created_at,
  q.numero_serie, q.proyecto_id`;

const DESDE = `FROM pruebas_fat f
  JOIN equipos q ON q.id = f.equipo_id
  LEFT JOIN usuarios u ON u.id = f.responsable_id`;

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO pruebas_fat (equipo_id, fecha, resultado, responsable_id, observaciones, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.equipo_id,
      datos.fecha,
      datos.resultado,
      datos.responsable_id,
      datos.observaciones || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE f.id = ? AND f.deleted_at IS NULL`,
    [id]
  );
  return filas[0] || null;
}

// Las FAT de varios equipos, de la más reciente a la más antigua.
async function listarPorEquipos(pool, equipoIds) {
  if (equipoIds.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE}
     WHERE f.equipo_id IN (?) AND f.deleted_at IS NULL
     ORDER BY f.fecha DESC, f.id DESC`,
    [equipoIds]
  );
  return filas;
}

module.exports = { crear, obtenerPorId, listarPorEquipos };
