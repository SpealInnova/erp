async function listarActivos(pool) {
  const [filas] = await pool.query(
    `SELECT id, nombre, correo, cedula, rol, cargo, activo
     FROM usuarios WHERE deleted_at IS NULL AND activo = 1 ORDER BY nombre`
  );
  return filas;
}

async function buscarPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM usuarios WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [id]
  );
  return filas[0] || null;
}

async function buscarPorCorreo(pool, correo) {
  const [filas] = await pool.query(
    "SELECT * FROM usuarios WHERE correo = ? AND deleted_at IS NULL LIMIT 1",
    [correo]
  );
  return filas[0] || null;
}

async function buscarPorCedula(pool, cedula) {
  const [filas] = await pool.query(
    "SELECT * FROM usuarios WHERE cedula = ? AND deleted_at IS NULL LIMIT 1",
    [cedula]
  );
  return filas[0] || null;
}

// Login con el documento (Fase 8a): se compara sin puntos, espacios ni guiones, porque
// las cédulas se guardaron como cada quien las escribió. Más de una coincidencia no
// inicia sesión (no se sabe de quién es).
async function buscarPorDocumento(pool, documentoNormalizado) {
  const [filas] = await pool.query(
    `SELECT * FROM usuarios
     WHERE deleted_at IS NULL
       AND REPLACE(REPLACE(REPLACE(UPPER(cedula), '.', ''), ' ', ''), '-', '') = ?
     LIMIT 2`,
    [documentoNormalizado]
  );
  return filas.length === 1 ? filas[0] : null;
}

// Cuántos usuarios (sin contar a uno) tienen ese documento, escrito de cualquier forma.
async function contarPorDocumento(pool, documentoNormalizado, exceptoId = 0) {
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM usuarios
     WHERE deleted_at IS NULL AND id <> ?
       AND REPLACE(REPLACE(REPLACE(UPPER(cedula), '.', ''), ' ', ''), '-', '') = ?`,
    [exceptoId, documentoNormalizado]
  );
  return Number(total);
}

// Operarios activos e inactivos (Producción › Operarios), sin datos de acceso.
async function listarPorCargos(pool, cargos) {
  const [filas] = await pool.query(
    `SELECT id, nombre, correo, cedula, rol, cargo, activo
     FROM usuarios WHERE deleted_at IS NULL AND cargo IN (?) ORDER BY activo DESC, nombre`,
    [cargos]
  );
  return filas;
}

// Usuarios activos con su cargo y rol (sin correo ni documento): para saber a quién avisar
// por cargo, comparando con normalizarCargo (Fase 8a).
async function listarActivosConCargo(pool) {
  const [filas] = await pool.query(
    `SELECT id, nombre, rol, cargo, activo FROM usuarios
      WHERE deleted_at IS NULL AND activo = 1 ORDER BY nombre`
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
  await pool.query(`UPDATE usuarios SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO usuarios (nombre, correo, cedula, password_hash, rol, cargo, activo)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [datos.nombre, datos.correo, datos.cedula, datos.password_hash, datos.rol, datos.cargo]
  );
  return resultado.insertId;
}

async function buscarPorTokenRecuperacion(pool, token) {
  const [filas] = await pool.query(
    "SELECT * FROM usuarios WHERE token_recuperacion = ? AND deleted_at IS NULL LIMIT 1",
    [token]
  );
  return filas[0] || null;
}

async function registrarIntentoFallido(pool, id, intentosFallidos, bloqueadoHasta) {
  await pool.query("UPDATE usuarios SET intentos_fallidos = ?, bloqueado_hasta = ? WHERE id = ?", [
    intentosFallidos,
    bloqueadoHasta,
    id,
  ]);
}

async function restablecerIntentosFallidos(pool, id) {
  await pool.query(
    "UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?",
    [id]
  );
}

async function guardarTokenRecuperacion(pool, id, token, expira) {
  await pool.query(
    "UPDATE usuarios SET token_recuperacion = ?, token_recuperacion_expira = ? WHERE id = ?",
    [token, expira, id]
  );
}

async function actualizarPassword(pool, id, passwordHash) {
  await pool.query(
    `UPDATE usuarios
     SET password_hash = ?, token_recuperacion = NULL, token_recuperacion_expira = NULL,
         intentos_fallidos = 0, bloqueado_hasta = NULL
     WHERE id = ?`,
    [passwordHash, id]
  );
}

module.exports = {
  listarActivos,
  buscarPorId,
  buscarPorCorreo,
  buscarPorCedula,
  buscarPorDocumento,
  contarPorDocumento,
  listarPorCargos,
  listarActivosConCargo,
  crear,
  actualizar,
  buscarPorTokenRecuperacion,
  registrarIntentoFallido,
  restablecerIntentosFallidos,
  guardarTokenRecuperacion,
  actualizarPassword,
};
