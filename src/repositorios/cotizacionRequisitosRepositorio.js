// Requisitos del cliente en la cotización (Fase 7d, src/dominio/requisitosCotizacion.js). Se
// guardan y se reemplazan con la cotización, igual que sus ítems.

async function insertarMuchos(pool, cotizacionId, requisitos) {
  if (!requisitos || requisitos.length === 0) return;
  await pool.query(
    "INSERT INTO cotizacion_requisitos (cotizacion_id, tipo, descripcion) VALUES ?",
    [requisitos.map((r) => [cotizacionId, r.tipo, r.descripcion])]
  );
}

async function listarPorCotizacion(pool, cotizacionId) {
  const [filas] = await pool.query(
    `SELECT id, cotizacion_id, tipo, descripcion FROM cotizacion_requisitos
     WHERE cotizacion_id = ? ORDER BY id`,
    [cotizacionId]
  );
  return filas;
}

async function eliminarPorCotizacion(pool, cotizacionId) {
  await pool.query("DELETE FROM cotizacion_requisitos WHERE cotizacion_id = ?", [cotizacionId]);
}

// Los de las cotizaciones del proyecto (la de origen y las ligadas), sin las rechazadas ni las
// eliminadas, con el número y el estado de su cotización. estados: solo esos (opcional).
async function listarDeProyecto(pool, proyectoId, { estados = null } = {}) {
  const condiciones = [
    "q.deleted_at IS NULL",
    "q.estado <> 'rechazada'",
    "(q.proyecto_id = ? OR q.id = (SELECT p.cotizacion_id FROM proyectos p WHERE p.id = ?))",
  ];
  const parametros = [proyectoId, proyectoId];
  if (estados) {
    condiciones.push("q.estado IN (?)");
    parametros.push(estados);
  }
  const [filas] = await pool.query(
    `SELECT r.id, r.cotizacion_id, r.tipo, r.descripcion, q.numero_cotizacion, q.estado
     FROM cotizacion_requisitos r
     JOIN cotizaciones q ON q.id = r.cotizacion_id
     WHERE ${condiciones.join(" AND ")}
     ORDER BY FIELD(r.tipo, 'tecnico', 'comercial', 'contractual'), q.id, r.id`,
    parametros
  );
  return filas;
}

module.exports = { insertarMuchos, listarPorCotizacion, eliminarPorCotizacion, listarDeProyecto };
