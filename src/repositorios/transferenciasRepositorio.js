// Transferencias del diseño a otras áreas (FO-ID-001). Desde la Fase 3b: área y método de
// la lista (area, metodo), quién confirmó que la recibió y cuándo (recibido_por, recibido_en).
async function crear(pool, expedienteId, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO transferencias
      (expediente_id, elemento_transferido, area, metodo, responsable_id, fecha, cumple,
       created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      expedienteId,
      datos.elemento_transferido,
      datos.area || null,
      datos.metodo || null,
      datos.responsable_id,
      datos.fecha || null,
      datos.cumple || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

const COLUMNAS = `t.*, DATE_FORMAT(t.recibido_en, '%Y-%m-%d %H:%i') AS recibido_en_texto,
  u.nombre AS recibido_por_nombre`;
const DESDE = "FROM transferencias t LEFT JOIN usuarios u ON u.id = t.recibido_por";

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE t.id = ? AND t.deleted_at IS NULL`,
    [id]
  );
  return filas[0] || null;
}

async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE t.expediente_id = ? AND t.deleted_at IS NULL ORDER BY t.id`,
    [expedienteId]
  );
  return filas;
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) => datos[campo]);
  await pool.query(`UPDATE transferencias SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

// Solo si aún no se confirmó: con dos confirmaciones a la vez, la segunda no cambia nada
// (devuelve false).
async function confirmarRecibido(pool, id, usuarioId) {
  const [resultado] = await pool.query(
    `UPDATE transferencias SET recibido_por = ?, recibido_en = NOW()
     WHERE id = ? AND recibido_en IS NULL AND deleted_at IS NULL`,
    [usuarioId, id]
  );
  return resultado.affectedRows === 1;
}

async function softDelete(pool, id) {
  await pool.query("UPDATE transferencias SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = {
  crear,
  obtenerPorId,
  listarPorExpediente,
  actualizar,
  confirmarRecibido,
  softDelete,
};
