const { sufijoUnico } = require("./unico");

// Compras conectadas (Fase 2b): un ítem del inventario y una línea de
// requisición con su código, para ligar a ellas las líneas de la OC.

async function crearItemInventario(pool, datos = {}) {
  const [r] = await pool.query("INSERT INTO inventario_items SET ?", {
    tipo: "material",
    codigo: `PRB-${sufijoUnico()}`,
    descripcion: "Ítem de prueba",
    unidad: "und",
    ...datos,
  });
  return r.insertId;
}

// Línea de requisición: con inventario_item_id (código), no_inventariable
// (servicio) o ninguno (material nuevo).
async function crearLineaRequisicion(pool, requisicionId, datos = {}) {
  const [r] = await pool.query("INSERT INTO requisicion_items SET ?", {
    requisicion_id: requisicionId,
    descripcion: "Ítem de prueba",
    cantidad: 10,
    unidad: "und",
    ...datos,
  });
  return r.insertId;
}

// Borra lo de compras e inventario de esas requisiciones (y sus ítems).
async function borrarCompras(pool, requisicionIds, inventarioIds = []) {
  if (requisicionIds.length) {
    // Fase 7c: la cuarentena apunta a la recepción, a la línea de OC y a su entrada del kardex.
    await pool.query(
      `DELETE q FROM recepciones_oc_cuarentena q
        JOIN orden_compra_items oci ON oci.id = q.orden_compra_item_id
        JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id
       WHERE oc.requisicion_id IN (?)`,
      [requisicionIds]
    );
    await pool.query(
      `DELETE m FROM inventario_movimientos m
        JOIN orden_compra_items oci ON oci.id = m.orden_compra_item_id
        JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id
       WHERE oc.requisicion_id IN (?)`,
      [requisicionIds]
    );
    await pool.query(
      `DELETE m FROM inventario_movimientos m
        JOIN requisicion_items ri ON ri.id = m.requisicion_item_id
       WHERE ri.requisicion_id IN (?)`,
      [requisicionIds]
    );
    await pool.query(
      `DELETE r FROM recepciones_oc r JOIN ordenes_compra oc ON oc.id = r.orden_compra_id
       WHERE oc.requisicion_id IN (?)`,
      [requisicionIds]
    );
    await pool.query(
      `DELETE oci FROM orden_compra_items oci JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id
       WHERE oc.requisicion_id IN (?)`,
      [requisicionIds]
    );
    await pool.query(
      "DELETE FROM documento_versiones WHERE tabla = 'ordenes_compra' AND registro_id IN (SELECT id FROM ordenes_compra WHERE requisicion_id IN (?))",
      [requisicionIds]
    );
    await pool.query("DELETE FROM ordenes_compra WHERE requisicion_id IN (?)", [requisicionIds]);
    await pool.query("DELETE FROM requisicion_items WHERE requisicion_id IN (?)", [requisicionIds]);
    await pool.query("DELETE FROM requisiciones WHERE id IN (?)", [requisicionIds]);
  }
  if (inventarioIds.length) {
    await pool.query("DELETE FROM recepciones_oc_cuarentena WHERE inventario_item_id IN (?)", [
      inventarioIds,
    ]);
    await pool.query("DELETE FROM inventario_movimientos WHERE item_id IN (?)", [inventarioIds]);
    await pool.query("DELETE FROM inventario_items WHERE id IN (?)", [inventarioIds]);
  }
}

module.exports = { crearItemInventario, crearLineaRequisicion, borrarCompras };
