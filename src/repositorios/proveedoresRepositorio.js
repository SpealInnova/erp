const { listarPaginado } = require("./consultaListado");
const { totalSql } = require("./valorOrdenCompra");

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO proveedores
      (nit_cc, razon_social, tipo_persona, origen, clasificacion,
       contacto_comercial_nombre, contacto_comercial_telefono, contacto_comercial_email,
       contacto_pagos_nombre, contacto_pagos_telefono, contacto_pagos_email,
       contacto_tecnico_nombre, contacto_tecnico_telefono, contacto_tecnico_email,
       documentacion_estado, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.nit_cc,
      datos.razon_social,
      datos.tipo_persona,
      datos.origen,
      datos.clasificacion,
      datos.contacto_comercial_nombre || null,
      datos.contacto_comercial_telefono || null,
      datos.contacto_comercial_email || null,
      datos.contacto_pagos_nombre || null,
      datos.contacto_pagos_telefono || null,
      datos.contacto_pagos_email || null,
      datos.contacto_tecnico_nombre || null,
      datos.contacto_tecnico_telefono || null,
      datos.contacto_tecnico_email || null,
      datos.documentacion_estado ? JSON.stringify(datos.documentacion_estado) : null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function buscarPorNitCc(pool, nitCc, excluirId = null) {
  const params = [nitCc];
  let sql = "SELECT id FROM proveedores WHERE nit_cc = ? AND deleted_at IS NULL";
  if (excluirId) {
    sql += " AND id != ?";
    params.push(excluirId);
  }
  const [filas] = await pool.query(sql, params);
  return filas[0] || null;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM proveedores WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto;
// trae resueltos los nombres que la tabla muestra. Devuelve { filas, total }.
// Para las tarjetas: cuántas OC tiene, cuánto se le ha comprado y su última OC.
const DE_SUS_OC = "FROM ordenes_compra oc WHERE oc.proveedor_id = p.id AND oc.deleted_at IS NULL";
const COLUMNAS_TARJETA = [
  `(SELECT COUNT(*) ${DE_SUS_OC}) AS oc_total`,
  `(SELECT COALESCE(SUM(${totalSql("i")}), 0)
      FROM orden_compra_items i JOIN ordenes_compra oc ON oc.id = i.orden_compra_id
     WHERE oc.proveedor_id = p.id AND oc.deleted_at IS NULL) AS oc_valor`,
  `(SELECT oc.id ${DE_SUS_OC} ORDER BY oc.id DESC LIMIT 1) AS ultima_oc_id`,
  `(SELECT oc.numero_oc ${DE_SUS_OC} ORDER BY oc.id DESC LIMIT 1) AS ultima_oc_numero`,
  `(SELECT oc.estado ${DE_SUS_OC} ORDER BY oc.id DESC LIMIT 1) AS ultima_oc_estado`,
].join(", ");

async function listar(pool, { limite, offset, q }) {
  return listarPaginado(pool, {
    columnas: `p.*, ${COLUMNAS_TARJETA}`,
    desde: "FROM proveedores p",
    condiciones: ["p.deleted_at IS NULL"],
    q,
    buscarEn: ["p.razon_social", "p.nit_cc"],
    orden: "p.id DESC",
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
    campo === "documentacion_estado" ? JSON.stringify(datos[campo]) : datos[campo]
  );
  await pool.query(`UPDATE proveedores SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE proveedores SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = {
  crear,
  buscarPorNitCc,
  obtenerPorId,
  listar,
  actualizar,
  softDelete,
};
