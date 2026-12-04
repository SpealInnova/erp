const { redondear, textoCantidad } = require("./inventario");
const { ErrorCompraNoCabe } = require("./erroresCompras");

/* Líneas de requisición y de OC (Fase 2b). Una línea es:
   - del inventario: lleva el código (inventario_item_id);
   - servicio o compra no inventariable (no_inventariable): su costo va directo
     al proyecto con la OC aprobada;
   - material nuevo, sin código (solo en la requisición; también las líneas
     anteriores a la 2b): la OC le pone el código.
   Decisión del usuario (2026-12-04): la OC no pasa lo pedido. */

const TIPOS_LINEA = { INVENTARIO: "inventario", SERVICIO: "servicio", NUEVO: "nuevo" };
const TEXTO_TIPO_LINEA = {
  inventario: "Del inventario",
  servicio: "Servicio / no inventariable",
  nuevo: "Material nuevo, sin código",
};

function tipoLinea(linea) {
  if (linea.inventario_item_id) return TIPOS_LINEA.INVENTARIO;
  if (Number(linea.no_inventariable)) return TIPOS_LINEA.SERVICIO;
  return TIPOS_LINEA.NUEVO;
}

// Saldos de una línea de requisición: lo que falta comprar y entregar.
function saldosLinea(linea) {
  const cantidad = redondear(linea.cantidad);
  const comprado = redondear(linea.comprado || 0);
  const recibido = redondear(linea.recibido || 0);
  const entregado = redondear(linea.entregado || 0);
  return {
    comprado,
    recibido,
    entregado,
    por_comprar: Math.max(redondear(cantidad - comprado), 0),
    por_entregar: Math.max(redondear(cantidad - entregado), 0),
  };
}

// Lanza 409 si "pedido" pasa el "saldo". "que" nombra la línea y "accion" dice
// qué se intenta ("se compran", "se reciben"...).
function exigirQueQuepa(pedido, saldo, { que, accion, unidad }) {
  if (redondear(pedido) > redondear(saldo)) {
    throw new ErrorCompraNoCabe(
      `${que}: ${accion} ${textoCantidad(pedido, unidad)}, pero el saldo es ${textoCantidad(
        Math.max(saldo, 0),
        unidad
      )}.`
    );
  }
}

// Recepción de una OC, por sus líneas con código: pendiente, parcial o completa.
function estadoRecepcion(lineas) {
  const conCodigo = lineas.filter((l) => l.inventario_item_id);
  if (conCodigo.length === 0) return { clave: "no_aplica", texto: "Sin líneas de inventario" };
  const recibido = conCodigo.reduce((t, l) => t + Number(l.recibido || 0), 0);
  const completa = conCodigo.every((l) => redondear(l.recibido || 0) >= redondear(l.cantidad));
  if (completa) return { clave: "completa", texto: "Recibida completa" };
  if (recibido > 0) return { clave: "parcial", texto: "Recibida en parte" };
  return { clave: "pendiente", texto: "Por recibir" };
}

module.exports = {
  TIPOS_LINEA,
  TEXTO_TIPO_LINEA,
  tipoLinea,
  saldosLinea,
  exigirQueQuepa,
  estadoRecepcion,
};
