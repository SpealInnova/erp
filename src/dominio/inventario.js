const { ErrorMovimientoInventario, ErrorMovimientoIncompleto } = require("./erroresInventario");

/* Almacén (FO-AM-001): reglas puras, sin base de datos. Las usan el servicio
   (src/servicios/inventario.js), la pantalla (por la API) y las pruebas.

   - Costo: promedio ponderado, sin IVA (decisión del usuario, 2026-12-04).
   - El kardex no se edita: los errores se corrigen con un ajuste.
   - "cantidad" es lo que está en almacén; "prestada", lo que salió en préstamo
     (solo herramientas) y debe volver. */

const TIPOS_ITEM = {
  MATERIAL: "material",
  EQUIPO: "equipo",
  HERRAMIENTA: "herramienta",
  GAS: "gas",
};
const TEXTO_TIPO_ITEM = {
  material: "Material",
  equipo: "Equipo",
  herramienta: "Herramienta",
  gas: "Gas",
};

const TIPOS_MOVIMIENTO = {
  ENTRADA: "entrada",
  SALIDA: "salida",
  AJUSTE: "ajuste",
  PRESTAMO: "prestamo",
  DEVOLUCION: "devolucion",
};
const TEXTO_TIPO_MOVIMIENTO = {
  entrada: "Entrada",
  salida: "Salida",
  ajuste: "Ajuste",
  prestamo: "Préstamo",
  devolucion: "Devolución",
};

// Listas de la hoja CONFIGURACION del formato (cambiarlas requiere un despliegue).
const AREAS = ["ALMACEN 2 PISO", "ALMACEN 1 PISO", "PSA MEZZANINE", "PSA OFICINA", "CASITA"];
const BLOQUES = [
  ...["A", "B", "C", "D"].flatMap((letra) => [1, 2, 3, 4].map((n) => `BLOQUE ${letra}${n}`)),
  ...[1, 2, 3, 4, 5].map((n) => `BLOQUE E${n}`),
];
const NIVELES = [1, 2, 3, 4, 5].map((n) => `NIVEL ${n}`);

// Cantidades y pesos con dos decimales, como las columnas DECIMAL.
const redondear = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;

function textoCantidad(valor, unidad) {
  const numero = redondear(valor);
  return `${Number.isInteger(numero) ? numero : numero.toFixed(2)}${unidad ? ` ${unidad}` : ""}`;
}

/**
 * Aplica un movimiento a un ítem. Devuelve el ítem como queda y lo que se guarda en
 * el kardex: { cantidad, prestada, costo_promedio, costo_unitario, cantidad_movimiento }.
 * item: { tipo, unidad, cantidad, prestada, costo_promedio }
 * movimiento: { tipo, cantidad, costo_unitario?, prestamo? } (prestamo: { cantidad, devuelto })
 */
function aplicarMovimiento(item, movimiento) {
  const cantidad = redondear(item.cantidad);
  const prestada = redondear(item.prestada);
  const promedio = redondear(item.costo_promedio);
  const valor = redondear(movimiento.cantidad);
  const hay = () => textoCantidad(cantidad, item.unidad);
  if (!(Number.isFinite(valor) && valor !== 0)) {
    throw new ErrorMovimientoIncompleto("La cantidad del movimiento no puede ser cero.");
  }
  if (movimiento.tipo !== TIPOS_MOVIMIENTO.AJUSTE && valor < 0) {
    throw new ErrorMovimientoIncompleto("La cantidad debe ser positiva (solo un ajuste resta).");
  }

  switch (movimiento.tipo) {
    case TIPOS_MOVIMIENTO.ENTRADA: {
      // sin costo, entra al promedio actual
      const costo =
        movimiento.costo_unitario === undefined || movimiento.costo_unitario === null
          ? promedio
          : redondear(movimiento.costo_unitario);
      if (costo < 0) throw new ErrorMovimientoIncompleto("El costo no puede ser negativo.");
      const nueva = redondear(cantidad + valor);
      const base = Math.max(cantidad, 0);
      return {
        cantidad: nueva,
        prestada,
        costo_promedio: redondear((base * promedio + valor * costo) / (base + valor)),
        costo_unitario: costo,
        cantidad_movimiento: valor,
      };
    }
    case TIPOS_MOVIMIENTO.SALIDA:
      if (valor > cantidad) {
        throw new ErrorMovimientoInventario(
          `No hay suficiente en almacén: hay ${hay()} y se piden ${textoCantidad(valor, item.unidad)}.`
        );
      }
      return {
        cantidad: redondear(cantidad - valor),
        prestada,
        costo_promedio: promedio,
        costo_unitario: promedio,
        cantidad_movimiento: valor,
      };
    case TIPOS_MOVIMIENTO.AJUSTE:
      if (cantidad + valor < 0) {
        throw new ErrorMovimientoInventario(
          `El ajuste dejaría el almacén en negativo: hay ${hay()}.`
        );
      }
      return {
        cantidad: redondear(cantidad + valor),
        prestada,
        costo_promedio: promedio,
        costo_unitario: promedio,
        cantidad_movimiento: valor,
      };
    case TIPOS_MOVIMIENTO.PRESTAMO:
      if (item.tipo !== TIPOS_ITEM.HERRAMIENTA) {
        throw new ErrorMovimientoIncompleto("Solo las herramientas se prestan.");
      }
      if (valor > cantidad) {
        throw new ErrorMovimientoInventario(
          `No hay suficiente en almacén para prestar: hay ${hay()}.`
        );
      }
      return {
        cantidad: redondear(cantidad - valor),
        prestada: redondear(prestada + valor),
        costo_promedio: promedio,
        costo_unitario: 0,
        cantidad_movimiento: valor,
      };
    case TIPOS_MOVIMIENTO.DEVOLUCION: {
      const prestamo = movimiento.prestamo;
      if (!prestamo) throw new ErrorMovimientoIncompleto("La devolución debe indicar su préstamo.");
      const pendiente = redondear(prestamo.cantidad - prestamo.devuelto);
      if (valor > pendiente) {
        throw new ErrorMovimientoInventario(
          `Del préstamo falta devolver ${textoCantidad(pendiente, item.unidad)}.`
        );
      }
      return {
        cantidad: redondear(cantidad + valor),
        prestada: redondear(prestada - valor),
        costo_promedio: promedio,
        costo_unitario: 0,
        cantidad_movimiento: valor,
      };
    }
    default:
      throw new ErrorMovimientoIncompleto(`Tipo de movimiento desconocido: ${movimiento.tipo}`);
  }
}

// La NOVEDAD del formato: "solicitar material" cuando lo que hay llega al mínimo.
function estadoStock(item) {
  const minimo =
    item.stock_minimo === null || item.stock_minimo === undefined
      ? null
      : Number(item.stock_minimo);
  if (minimo === null || minimo <= 0) {
    return { clave: "sin_minimo", texto: "Sin dato de stock mínimo" };
  }
  if (Number(item.cantidad) <= minimo) {
    return { clave: "solicitar", texto: `Solicitar ${TEXTO_TIPO_ITEM[item.tipo].toLowerCase()}` };
  }
  return { clave: "ok", texto: "Con stock" };
}

// Se avisa una sola vez: cuando el movimiento lo lleva de encima del mínimo a él o por debajo.
function cruzaMinimo(antes, despues, stockMinimo) {
  const minimo = Number(stockMinimo);
  if (!(minimo > 0)) return false;
  return Number(antes) > minimo && Number(despues) <= minimo;
}

// Cantidad sugerida para la requisición de reposición: hasta el doble del mínimo.
function cantidadSugerida(item) {
  const minimo = Number(item.stock_minimo) || 0;
  return Math.max(Math.ceil(minimo * 2 - Number(item.cantidad)), 1);
}

module.exports = {
  TIPOS_ITEM,
  TEXTO_TIPO_ITEM,
  TIPOS_MOVIMIENTO,
  TEXTO_TIPO_MOVIMIENTO,
  AREAS,
  BLOQUES,
  NIVELES,
  redondear,
  textoCantidad,
  aplicarMovimiento,
  estadoStock,
  cruzaMinimo,
  cantidadSugerida,
};
