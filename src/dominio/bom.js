const { redondear, textoCantidad } = require("./inventario");
const { TIPOS_LINEA, tipoLinea } = require("./lineasCompra");
const { ESTADOS } = require("./estadoExpedienteDiseno");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("./erroresCompras");

/* Lista de materiales (BOM) del expediente de diseño (Fase 2c). Única fuente de
   las reglas; la usan el servicio de la BOM, el de requisiciones y el auditor.

   Decisiones del usuario (2026-12-04):
   - cada línea es un ítem del inventario (código) o un material nuevo (sin
     código: lo toma cuando Compras lo compra, y la BOM lo hereda);
   - la cantidad es por equipo (hoy un expediente es un equipo);
   - expediente pendiente: la BOM se edita libremente; liberado: solo con un
     cambio de diseño aprobado del mismo expediente, sin bajar de lo pedido;
   - la requisición de un proyecto con BOM toma sus líneas hasta lo que falta
     por pedir; un material fuera de la BOM lleva motivo. */

const LIBERADOS = [ESTADOS.APROBADO, ESTADOS.APROBADO_CON_RESTRICCIONES];

const estaLiberado = (expediente) => LIBERADOS.includes(expediente.estado_liberacion);

// Inventario o material nuevo (los servicios no van en la BOM).
function tipoLineaBom(linea) {
  return linea.inventario_item_id ? TIPOS_LINEA.INVENTARIO : TIPOS_LINEA.NUEVO;
}

// Lo pedido (líneas de requisiciones no eliminadas) y lo que falta por pedir.
function saldoBom(linea) {
  const cantidad = redondear(linea.cantidad);
  const pedido = redondear(linea.pedido || 0);
  return { pedido, por_pedir: Math.max(redondear(cantidad - pedido), 0) };
}

// Nombre de la línea para los mensajes: el código si lo tiene.
function nombreLineaBom(linea) {
  return linea.codigo ? `${linea.codigo} (${linea.descripcion})` : `"${linea.descripcion}"`;
}

/**
 * Quién puede cambiar la BOM. Devuelve el cambio_id que se guarda con la línea:
 * null con el expediente pendiente; el cambio aprobado con el expediente liberado.
 * "cambio" es el cambio de diseño elegido (o null).
 */
function cambioParaEditar(expediente, cambio) {
  if (expediente.estado_liberacion === ESTADOS.PENDIENTE) return null;
  if (!estaLiberado(expediente)) {
    throw new ErrorCompraNoCabe(
      `El expediente ${expediente.codigo_expediente} está rechazado: su lista de materiales no cambia.`
    );
  }
  if (!cambio) {
    throw new ErrorCompraNoCabe(
      `El expediente ${expediente.codigo_expediente} está liberado: la lista de materiales solo cambia con un cambio de diseño aprobado. Elige el cambio.`
    );
  }
  if (Number(cambio.expediente_id) !== Number(expediente.id)) {
    throw new ErrorCompraNoCabe("El cambio de diseño elegido es de otro expediente.");
  }
  if (cambio.estado !== "aprobado") {
    throw new ErrorCompraNoCabe(
      `El cambio de diseño N.º ${cambio.numero} aún no está aprobado: apruébalo antes de cambiar la lista de materiales.`
    );
  }
  return cambio.id;
}

// La cantidad de una línea no baja de lo ya pedido en requisiciones.
function exigirNoBajarDePedido(linea, cantidad) {
  const { pedido } = saldoBom(linea);
  if (redondear(cantidad) < pedido) {
    throw new ErrorCompraNoCabe(
      `${nombreLineaBom(linea)}: ya se pidieron ${textoCantidad(
        pedido,
        linea.unidad
      )} en requisiciones; la cantidad no puede ser menor.`
    );
  }
}

// Una línea pedida no se quita.
function exigirSinPedido(linea) {
  const { pedido } = saldoBom(linea);
  if (pedido > 0) {
    throw new ErrorCompraNoCabe(
      `${nombreLineaBom(linea)}: ya se pidieron ${textoCantidad(
        pedido,
        linea.unidad
      )} en requisiciones; la línea no se puede quitar.`
    );
  }
}

// Una línea de la BOM con código no cambia de código si ya se pidió (la requisición
// lleva ese código).
function exigirMismoCodigoSiPedido(linea, inventarioItemId) {
  const { pedido } = saldoBom(linea);
  const antes = linea.inventario_item_id ? Number(linea.inventario_item_id) : null;
  const despues = inventarioItemId ? Number(inventarioItemId) : null;
  if (pedido > 0 && antes !== despues) {
    throw new ErrorCompraNoCabe(
      `${nombreLineaBom(linea)}: ya está en requisiciones; su código no se cambia.`
    );
  }
}

/**
 * Valida una línea de requisición que viene de la BOM: la línea es del mismo
 * proyecto, de un expediente liberado, y la cantidad cabe en lo que falta por
 * pedir. "lineaBom" trae expediente (codigo, estado, proyecto) y lo pedido.
 */
function validarLineaDesdeBom(lineaBom, { proyectoId, cantidad, indice }) {
  const etiqueta = `Línea ${indice + 1}`;
  if (!lineaBom) {
    throw new ErrorCompraIncompleta(`${etiqueta}: la línea de la lista de materiales no existe.`);
  }
  if (Number(lineaBom.proyecto_id) !== Number(proyectoId)) {
    throw new ErrorCompraIncompleta(
      `${etiqueta}: la línea de la lista de materiales es de otro proyecto.`
    );
  }
  if (!estaLiberado(lineaBom)) {
    throw new ErrorCompraNoCabe(
      `${etiqueta}: el expediente ${lineaBom.codigo_expediente} aún no está liberado; su lista de materiales no se pide.`
    );
  }
  const { por_pedir: porPedir } = saldoBom(lineaBom);
  if (redondear(cantidad) > porPedir) {
    throw new ErrorCompraNoCabe(
      `${etiqueta}: ${nombreLineaBom(lineaBom)} se piden ${textoCantidad(
        cantidad,
        lineaBom.unidad
      )}, pero en la lista de materiales falta por pedir ${textoCantidad(
        porPedir,
        lineaBom.unidad
      )}.`
    );
  }
}

// En un proyecto con BOM, un material fuera de ella lleva motivo (los servicios no).
function exigirMotivoFueraBom(linea, { proyectoConBom, indice }) {
  if (!proyectoConBom || linea.bom_item_id) return;
  if (tipoLinea(linea) === TIPOS_LINEA.SERVICIO) return;
  if (!String(linea.motivo_fuera_bom || "").trim()) {
    throw new ErrorCompraIncompleta(
      `Línea ${indice + 1}: "${
        linea.descripcion || "el material"
      }" no está en la lista de materiales del proyecto. Escribe el motivo (fuera de la BOM).`
    );
  }
}

module.exports = {
  LIBERADOS,
  estaLiberado,
  tipoLineaBom,
  saldoBom,
  nombreLineaBom,
  cambioParaEditar,
  exigirNoBajarDePedido,
  exigirSinPedido,
  exigirMismoCodigoSiPedido,
  validarLineaDesdeBom,
  exigirMotivoFueraBom,
};
