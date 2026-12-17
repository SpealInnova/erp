// Niveles de aprobación por monto (Fase 7c).

const COLUMNAS = "id, documento, monto_desde, cargo, created_at, updated_at";

const aNivel = (f) => ({ ...f, monto_desde: Number(f.monto_desde) });

async function listar(pool, documento) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} FROM niveles_aprobacion
     WHERE documento = ? AND deleted_at IS NULL ORDER BY monto_desde`,
    [documento]
  );
  return filas.map(aNivel);
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} FROM niveles_aprobacion WHERE id = ? AND deleted_at IS NULL`,
    [id]
  );
  return filas[0] ? aNivel(filas[0]) : null;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO niveles_aprobacion (documento, monto_desde, cargo, created_by)
     VALUES (?, ?, ?, ?)`,
    [datos.documento, datos.monto_desde, datos.cargo, datos.created_by]
  );
  return resultado.insertId;
}

async function actualizar(pool, id, datos) {
  await pool.query(
    "UPDATE niveles_aprobacion SET monto_desde = ?, cargo = ?, updated_by = ? WHERE id = ?",
    [datos.monto_desde, datos.cargo, datos.updated_by, id]
  );
}

async function softDelete(pool, id, usuarioId) {
  await pool.query(
    "UPDATE niveles_aprobacion SET deleted_at = NOW(), updated_by = ? WHERE id = ?",
    [usuarioId, id]
  );
}

module.exports = { listar, obtenerPorId, crear, actualizar, softDelete };
