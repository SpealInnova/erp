// Compras conectadas (Fase 2b): requisición → OC → recepción → entrega.

// Faltan datos o no cuadran (una línea sin código, un código distinto al de su
// requisición, una línea de otra requisición): 400.
class ErrorCompraIncompleta extends Error {}

// Lo pedido no cabe en el saldo (comprar más de lo pedido, recibir o entregar de
// más) o el documento ya no admite el cambio: 409. El mensaje dice cuánto queda.
class ErrorCompraNoCabe extends Error {}

module.exports = { ErrorCompraIncompleta, ErrorCompraNoCabe };
