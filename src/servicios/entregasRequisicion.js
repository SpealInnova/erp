const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const requisicionItemsRepositorio = require("../repositorios/requisicionItemsRepositorio");
const requisiciones = require("./requisiciones");
const inventario = require("./inventario");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { TIPOS_MOVIMIENTO, redondear } = require("../dominio/inventario");
const { exigirQueQuepa } = require("../dominio/lineasCompra");
const { ESTADOS } = require("../dominio/estadoRequisicion");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("../dominio/erroresCompras");
const { ErrorRequisicionNoEncontrada } = require("../dominio/erroresRequisiciones");
const { seEntrega } = require("../dominio/tiposRequisicion");

/* Entrega desde almacén al proyecto de una requisición (Fase 2b): una salida
   por línea, al promedio ponderado, ligada a la línea. No pasa lo pendiente ni
   el stock (la regla del kardex). Una requisición desde almacén se cierra sola
   cuando se entrega todo. La reposición no se entrega: su destino es el stock. Desde la
   Fase 7c también se entregan las de mantenimiento y las administrativas: la salida va sin
   proyecto y con su centro de costo. */

function lineasPedidas(requisicion, items) {
  const deLaRequisicion = new Map(requisicion.items.map((l) => [l.id, l]));
  const vistas = new Set();
  const pedidas = [];
  for (const item of items) {
    if (!(Number(item.cantidad) > 0)) continue;
    const linea = deLaRequisicion.get(item.requisicion_item_id);
    if (!linea || vistas.has(linea.id)) {
      throw new ErrorCompraIncompleta(
        `Una de las líneas no es de la requisición ${requisicion.numero_requisicion}.`
      );
    }
    vistas.add(linea.id);
    if (!linea.inventario_item_id) {
      throw new ErrorCompraIncompleta(
        `"${linea.descripcion}" no tiene código del inventario: no sale del almacén.`
      );
    }
    pedidas.push({ linea, cantidad: Number(item.cantidad) });
  }
  if (pedidas.length === 0) {
    throw new ErrorCompraIncompleta("Indica la cantidad entregada de al menos una línea.");
  }
  return pedidas;
}

/**
 * datos: { fecha?, entregado_a_id?, entregado_a?, observaciones?,
 *          items: [{ requisicion_item_id, cantidad }] }
 * Devuelve { requisicion, movimientos, cerrada }.
 */
async function entregar(pool, requisicionId, datos, usuarioId) {
  const requisicion = await requisiciones.obtenerConItems(pool, requisicionId);
  if (!seEntrega(requisicion.tipo)) {
    throw new ErrorCompraNoCabe(
      "Una reposición de almacén no se entrega: lo comprado queda en el stock."
    );
  }
  if (requisicion.estado === ESTADOS.CERRADA) {
    throw new ErrorCompraNoCabe(`La requisición ${requisicion.numero_requisicion} está cerrada.`);
  }
  const pedidas = lineasPedidas(requisicion, datos.items);
  for (const tipo of new Set(pedidas.map((p) => p.linea.tipo_item))) {
    await inventario.exigirPermisoDeTipo(pool, usuarioId, tipo);
  }
  const observaciones = [
    `Requisición ${requisicion.numero_requisicion}`,
    (datos.observaciones || "").trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  // Fecha, proyecto activo y a quién se entrega (las reglas de una salida).
  const bases = new Map();
  for (const { linea } of pedidas) {
    const base = await inventario.prepararMovimiento(
      pool,
      { id: linea.inventario_item_id },
      {
        tipo: TIPOS_MOVIMIENTO.SALIDA,
        fecha: datos.fecha,
        proyecto_id: requisicion.proyecto_id,
        entregado_a_id: datos.entregado_a_id,
        entregado_a: datos.entregado_a,
        observaciones,
      }
    );
    bases.set(linea.id, { ...base, centro_costo_id: requisicion.centro_costo_id || null });
  }

  const { hechos, cerrada } = await enTransaccion(pool, async (conexion) => {
    const bloqueada = await requisicionesRepositorio.bloquear(conexion, requisicionId);
    if (!bloqueada) throw new ErrorRequisicionNoEncontrada();
    if (bloqueada.estado === ESTADOS.CERRADA) {
      throw new ErrorCompraNoCabe(`La requisición ${bloqueada.numero_requisicion} está cerrada.`);
    }
    // Lo entregado se vuelve a leer con la requisición bloqueada.
    const vigentes = new Map(
      (await requisicionItemsRepositorio.listarPorRequisicion(conexion, requisicionId)).map((l) => [
        l.id,
        l,
      ])
    );
    for (const p of pedidas) {
      const linea = vigentes.get(p.linea.id);
      exigirQueQuepa(p.cantidad, linea.cantidad - linea.entregado, {
        que: `"${linea.descripcion}"`,
        accion: "se entregan",
        unidad: linea.unidad,
      });
    }
    // Ítems en orden de id: dos entregas a la vez no se bloquean en cruz.
    const ordenadas = [...pedidas].sort(
      (a, b) => a.linea.inventario_item_id - b.linea.inventario_item_id
    );
    const movidos = [];
    for (const { linea, cantidad } of ordenadas) {
      movidos.push(
        await inventario.moverEnConexion(
          conexion,
          linea.inventario_item_id,
          { ...bases.get(linea.id), requisicion_item_id: linea.id },
          { cantidad },
          usuarioId
        )
      );
    }
    // Desde almacén: con todo entregado, se cierra sola.
    let seCierra = false;
    if (bloqueada.procedencia === "almacen") {
      const entregado = new Map(ordenadas.map((p) => [p.linea.id, 0]));
      for (const p of ordenadas) entregado.set(p.linea.id, entregado.get(p.linea.id) + p.cantidad);
      seCierra = [...vigentes.values()].every(
        (l) => redondear(l.entregado + (entregado.get(l.id) || 0)) >= redondear(l.cantidad)
      );
      if (seCierra) {
        await requisicionesRepositorio.actualizarEstado(conexion, requisicionId, ESTADOS.CERRADA);
      }
    }
    return { hechos: movidos, cerrada: seCierra };
  });

  const movimientos = [];
  for (const hecho of hechos) {
    movimientos.push(await inventario.despuesDeMover(pool, hecho, usuarioId));
  }
  const actualizada = await requisiciones.obtenerConItems(pool, requisicionId);
  if (cerrada) {
    await auditoria.registrar(pool, {
      tabla: "requisiciones",
      registroId: requisicionId,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: requisicion,
      datosNuevos: actualizada,
    });
  }
  return { requisicion: actualizada, movimientos, cerrada };
}

module.exports = { entregar };
