// Corre fn(conexion) en una transacción: si algo falla, no queda nada escrito.
async function enTransaccion(pool, fn) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const resultado = await fn(conexion);
    await conexion.commit();
    return resultado;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

module.exports = { enTransaccion };
