const { listarPaginado } = require("./consultaListado");

async function contarPorAnio(pool, anio) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM reportes_servicio_tecnico WHERE numero_reporte LIKE ?",
    [`RST-${anio}-%`]
  );
  return filas[0].total;
}

async function buscarPorNumero(pool, numero) {
  const [filas] = await pool.query(
    "SELECT id FROM reportes_servicio_tecnico WHERE numero_reporte = ?",
    [numero]
  );
  return filas[0] || null;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO reportes_servicio_tecnico
      (numero_reporte, equipo_numero_serie, cliente_id, proyecto_id, tipo_servicio, en_garantia,
       tecnico_responsable_id, motivo, hallazgos, recomendaciones, afecta_diseno, fecha_servicio,
       hora_inicio, hora_fin, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.numero_reporte,
      datos.equipo_numero_serie,
      datos.cliente_id,
      datos.proyecto_id || null,
      datos.tipo_servicio,
      datos.en_garantia ? 1 : 0,
      datos.tecnico_responsable_id,
      datos.motivo || null,
      datos.hallazgos || null,
      datos.recomendaciones || null,
      datos.afecta_diseno === undefined ? null : Number(Boolean(datos.afecta_diseno)),
      datos.fecha_servicio || null,
      datos.hora_inicio || null,
      datos.hora_fin || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM reportes_servicio_tecnico WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto;
// trae resueltos los nombres que la tabla muestra. Devuelve { filas, total }.
async function listar(pool, { limite, offset, q }) {
  return listarPaginado(pool, {
    columnas: "r.*, p.codigo_pry AS proyecto_codigo, c.nombre_razon_social AS cliente_nombre",
    desde: `FROM reportes_servicio_tecnico r
       JOIN proyectos p ON p.id = r.proyecto_id
       JOIN clientes c ON c.id = r.cliente_id`,
    condiciones: ["r.deleted_at IS NULL"],
    q,
    buscarEn: [
      "r.numero_reporte",
      "r.equipo_numero_serie",
      "c.nombre_razon_social",
      "p.codigo_pry",
    ],
    orden: "r.id DESC",
    limite,
    offset,
  });
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) =>
    ["en_garantia", "afecta_diseno"].includes(campo) ? (datos[campo] ? 1 : 0) : datos[campo]
  );
  await pool.query(`UPDATE reportes_servicio_tecnico SET ${asignaciones} WHERE id = ?`, [
    ...valores,
    id,
  ]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE reportes_servicio_tecnico SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = {
  contarPorAnio,
  buscarPorNumero,
  crear,
  obtenerPorId,
  listar,
  actualizar,
  softDelete,
};
