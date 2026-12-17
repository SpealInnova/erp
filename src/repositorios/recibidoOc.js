// Lo recibido de una línea de OC (Fase 7c, inspección al recibir): una sola regla en SQL.
//  - Entró al kardex: las entradas ligadas a la línea (lo recibido sin inspección y lo que
//    Calidad aceptó de la cuarentena).
//  - En cuarentena: lo recibido de un ítem con inspección que Calidad aún no decide.
// Lo rechazado no cuenta: vuelve a quedar pendiente en la OC (y por devolver al proveedor).
// "alias" es el de orden_compra_items en la consulta.

const ENTRADO_KARDEX_SQL = (alias) => `(SELECT COALESCE(SUM(m.cantidad), 0)
     FROM inventario_movimientos m
     WHERE m.orden_compra_item_id = ${alias}.id AND m.tipo = 'entrada')`;

const EN_CUARENTENA_SQL = (alias) => `(SELECT COALESCE(SUM(q.cantidad), 0)
     FROM recepciones_oc_cuarentena q
     WHERE q.orden_compra_item_id = ${alias}.id AND q.decidido_en IS NULL)`;

const RECIBIDO_LINEA_OC_SQL = (alias) =>
  `(${ENTRADO_KARDEX_SQL(alias)} + ${EN_CUARENTENA_SQL(alias)})`;

module.exports = { ENTRADO_KARDEX_SQL, EN_CUARENTENA_SQL, RECIBIDO_LINEA_OC_SQL };
