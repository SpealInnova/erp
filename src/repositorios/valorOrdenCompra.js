/* Valor de las líneas de OC en SQL: el par de src/dominio/valorOrdenCompra.js,
   con los mismos redondeos (neto y subtotal al centavo, IVA al centavo).
   "a" es el alias de orden_compra_items en la consulta: texto fijo del código,
   nunca un dato del usuario (y aun así se valida). */

function alias(a) {
  if (!/^[a-z_]+$/.test(a)) throw new Error(`Alias no válido: ${a}`);
  return a;
}

const netoSql = (a) =>
  `ROUND(${alias(a)}.precio_unitario * (1 - ${alias(a)}.descuento_pct / 100), 2)`;
// Antes de IVA: lo que cuesta (el costo del proyecto).
const subtotalSql = (a) => `ROUND(${alias(a)}.cantidad * ${netoSql(a)}, 2)`;
// Con IVA: lo que se le debe al proveedor.
const totalSql = (a) =>
  `(${subtotalSql(a)} + ROUND(${subtotalSql(a)} * ${alias(a)}.iva_pct / 100, 2))`;

module.exports = { netoSql, subtotalSql, totalSql };
