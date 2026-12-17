const { listarPaginado } = require("./consultaListado");

// Ítems del almacén (FO-AM-001). La cantidad, lo prestado y el costo promedio
// solo los cambia fijarSaldo, dentro de la transacción de un movimiento.

const CAMPOS_EDITABLES = [
  "tipo",
  "codigo",
  "categoria",
  "descripcion",
  "marca",
  "unidad",
  "estado",
  "area",
  "bloque",
  "nivel",
  "stock_minimo",
  "novedad",
  "requiere_inspeccion",
];

// Lo recibido que espera la decisión de Calidad (Fase 7c): no está en "cantidad" ni disponible.
const EN_CUARENTENA = `(SELECT COALESCE(SUM(q.cantidad), 0) FROM recepciones_oc_cuarentena q
  WHERE q.inventario_item_id = i.id AND q.decidido_en IS NULL)`;

// "Solicitar": lo que hay en almacén llegó al mínimo (src/dominio/inventario.js).
const POR_SOLICITAR = "(i.stock_minimo > 0 AND i.cantidad <= i.stock_minimo)";

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO inventario_items
       (tipo, codigo, categoria, descripcion, marca, unidad, estado, area, bloque, nivel,
        stock_minimo, novedad, requiere_inspeccion, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.tipo,
      datos.codigo,
      datos.categoria || null,
      datos.descripcion,
      datos.marca || null,
      datos.unidad,
      datos.estado || null,
      datos.area || null,
      datos.bloque || null,
      datos.nivel || null,
      datos.stock_minimo ?? null,
      datos.novedad || null,
      datos.requiere_inspeccion ? 1 : 0,
      datos.created_by,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    `SELECT i.*, ${EN_CUARENTENA} AS en_cuarentena FROM inventario_items i
     WHERE i.id = ? AND i.deleted_at IS NULL`,
    [id]
  );
  return filas[0] || null;
}

// Bloquea el ítem hasta el fin de la transacción: dos salidas a la vez no
// pueden leer el mismo saldo.
async function obtenerParaMovimiento(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM inventario_items WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

// El código es único también entre los eliminados (la tabla lo exige).
async function buscarPorCodigo(pool, codigo, excluirId = null) {
  const [filas] = await pool.query(
    "SELECT id, deleted_at FROM inventario_items WHERE codigo = ? AND id <> ? LIMIT 1",
    [codigo, excluirId || 0]
  );
  return filas[0] || null;
}

async function listar(pool, { limite, offset, q, tipo, porSolicitar }) {
  const condiciones = ["i.deleted_at IS NULL"];
  if (porSolicitar) condiciones.push(POR_SOLICITAR);
  return listarPaginado(pool, {
    columnas: `i.*, ${POR_SOLICITAR} AS por_solicitar, ${EN_CUARENTENA} AS en_cuarentena`,
    desde: "FROM inventario_items i",
    condiciones,
    q,
    buscarEn: ["i.codigo", "i.descripcion", "i.marca", "i.categoria"],
    filtros: { "i.tipo": tipo },
    orden: `${POR_SOLICITAR} DESC, i.codigo`,
    limite,
    offset,
  });
}

async function contarPorSolicitar(pool) {
  const [filas] = await pool.query(
    `SELECT COUNT(*) AS total FROM inventario_items i WHERE i.deleted_at IS NULL AND ${POR_SOLICITAR}`
  );
  return Number(filas[0].total);
}

async function actualizar(pool, id, datos, usuarioId) {
  const campos = CAMPOS_EDITABLES.filter((campo) => datos[campo] !== undefined);
  if (campos.length === 0) return;
  const asignaciones = [...campos.map((campo) => `${campo} = ?`), "updated_by = ?"].join(", ");
  await pool.query(`UPDATE inventario_items SET ${asignaciones} WHERE id = ?`, [
    ...campos.map((campo) => {
      if (typeof datos[campo] === "boolean") return datos[campo] ? 1 : 0;
      return datos[campo] === "" ? null : datos[campo];
    }),
    usuarioId,
    id,
  ]);
}

async function fijarSaldo(conexion, id, { cantidad, prestada, costo_promedio }, usuarioId) {
  await conexion.query(
    "UPDATE inventario_items SET cantidad = ?, prestada = ?, costo_promedio = ?, updated_by = ? WHERE id = ?",
    [cantidad, prestada, costo_promedio, usuarioId, id]
  );
}

async function softDelete(pool, id, usuarioId) {
  await pool.query("UPDATE inventario_items SET deleted_at = NOW(), updated_by = ? WHERE id = ?", [
    usuarioId,
    id,
  ]);
}

// Los ítems (vivos o eliminados) que ya usan alguno de esos códigos: la clave única incluye
// los eliminados. De a 500 códigos por consulta.
async function buscarCodigos(pool, codigos) {
  const encontrados = [];
  for (let i = 0; i < codigos.length; i += 500) {
    const [filas] = await pool.query(
      "SELECT codigo, deleted_at FROM inventario_items WHERE codigo IN (?)",
      [codigos.slice(i, i + 500)]
    );
    encontrados.push(...filas);
  }
  return encontrados;
}

module.exports = {
  crear,
  obtenerPorId,
  obtenerParaMovimiento,
  buscarPorCodigo,
  buscarCodigos,
  listar,
  contarPorSolicitar,
  actualizar,
  fijarSaldo,
  softDelete,
};
