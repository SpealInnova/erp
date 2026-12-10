const { redondear } = require("./inventario");
const { ESTADOS } = require("./estadoOrdenCompra");

/* Valor de una orden de compra (Fase 2b): una sola regla para el servidor, las
   recepciones y las pruebas. Su par en SQL está en
   src/repositorios/valorOrdenCompra.js (mismos redondeos, línea por línea).

   - Neto = precio unitario × (1 − descuento %), al centavo: es el costo con el
     que la línea entra al almacén (sin IVA, que es descontable).
   - Subtotal = cantidad × neto; IVA = subtotal × IVA %; total = subtotal + IVA.
   - Lo que se le debe al proveedor va con IVA; el costo del proyecto, antes de IVA.
   - Las OC anteriores a la 2b tienen descuento e IVA en 0: su valor no cambia. */

const IVA_POR_DEFECTO = 19;
const IVAS = [19, 5, 0];

// La OC cuenta en el costo del proyecto desde que se aprueba (D5.a).
const ESTADOS_APROBADA = [ESTADOS.APROBADA_PTE_PAGO, ESTADOS.PAGA, ESTADOS.CONTABILIZADA];
const ESTADOS_PAGADA = [ESTADOS.PAGA, ESTADOS.CONTABILIZADA];

const numero = (valor) => Number(valor) || 0;

function netoUnitario(linea) {
  return redondear(numero(linea.precio_unitario) * (1 - numero(linea.descuento_pct) / 100));
}

// { bruto, descuento, subtotal, iva, total } de una línea, al centavo.
function valorLinea(linea) {
  const cantidad = numero(linea.cantidad);
  const bruto = redondear(cantidad * numero(linea.precio_unitario));
  const subtotal = redondear(cantidad * netoUnitario(linea));
  const iva = redondear((subtotal * numero(linea.iva_pct)) / 100);
  return {
    bruto,
    descuento: redondear(bruto - subtotal),
    subtotal,
    iva,
    total: redondear(subtotal + iva),
  };
}

// Suma de las líneas: { bruto, descuento, subtotal, iva, total }.
function totalesOrden(lineas) {
  const totales = { bruto: 0, descuento: 0, subtotal: 0, iva: 0, total: 0 };
  for (const linea of lineas) {
    const valor = valorLinea(linea);
    for (const campo of Object.keys(totales)) {
      totales[campo] = redondear(totales[campo] + valor[campo]);
    }
  }
  return totales;
}

module.exports = {
  IVA_POR_DEFECTO,
  IVAS,
  ESTADOS_APROBADA,
  ESTADOS_PAGADA,
  netoUnitario,
  valorLinea,
  totalesOrden,
};
