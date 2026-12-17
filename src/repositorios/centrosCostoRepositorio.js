// Centros de costo (Fase 7c): no se eliminan, se desactivan.

const COLUMNAS = "id, codigo, nombre, activo, created_at, updated_at";

async function listar(pool, { soloActivos = false } = {}) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} FROM centros_costo
     WHERE deleted_at IS NULL ${soloActivos ? "AND activo = 1" : ""}
     ORDER BY activo DESC, codigo`
  );
  return filas.map((f) => ({ ...f, activo: Boolean(f.activo) }));
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} FROM centros_costo WHERE id = ? AND deleted_at IS NULL`,
    [id]
  );
  return filas[0] ? { ...filas[0], activo: Boolean(filas[0].activo) } : null;
}

async function buscarPorCodigo(pool, codigo) {
  const [filas] = await pool.query(
    "SELECT id, codigo, nombre FROM centros_costo WHERE codigo = ?",
    [codigo]
  );
  return filas[0] || null;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    "INSERT INTO centros_costo (codigo, nombre, activo, created_by) VALUES (?, ?, ?, ?)",
    [datos.codigo, datos.nombre, datos.activo === false ? 0 : 1, datos.created_by]
  );
  return resultado.insertId;
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) return;
  const asignaciones = campos.map((c) => `${c} = ?`).join(", ");
  await pool.query(`UPDATE centros_costo SET ${asignaciones} WHERE id = ?`, [
    ...campos.map((c) => (typeof datos[c] === "boolean" ? Number(datos[c]) : datos[c])),
    id,
  ]);
}

module.exports = { listar, obtenerPorId, buscarPorCodigo, crear, actualizar };
