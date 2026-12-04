// Borra usuarios de prueba con sus avisos. Los avisos a los cargos de almacén
// (requisición desde almacén, stock mínimo) los puede crear otra suite que corre
// en paralelo: bloquear antes a los usuarios (FOR UPDATE) hace que ese aviso
// espere a que el usuario ya no exista, y entonces no se crea (el servicio lo
// anota y sigue, src/servicios/inventario.js).
async function borrarUsuariosConAvisos(pool, ids) {
  if (!ids.length) return;
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    await conexion.query("SELECT id FROM usuarios WHERE id IN (?) FOR UPDATE", [ids]);
    await conexion.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [ids]);
    await conexion.query("DELETE FROM usuarios WHERE id IN (?)", [ids]);
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

module.exports = { borrarUsuariosConAvisos };
