const ordenesCompraRepositorio = require("../repositorios/ordenesCompraRepositorio");
const ordenCompraItemsRepositorio = require("../repositorios/ordenCompraItemsRepositorio");
const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const recepcionesRepositorio = require("../repositorios/recepcionesOcRepositorio");
const cuarentenaRepositorio = require("../repositorios/cuarentenaRepositorio");
const ordenesCompra = require("./ordenesCompra");
const inventario = require("./inventario");
const notificaciones = require("./notificaciones");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { TIPOS_MOVIMIENTO } = require("../dominio/inventario");
const { exigirQueQuepa } = require("../dominio/lineasCompra");
const { ESTADOS_APROBADA } = require("../dominio/valorOrdenCompra");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("../dominio/erroresCompras");
const { ErrorOrdenCompraNoEncontrada } = require("../dominio/erroresOrdenesCompra");
const { PERMISOS } = require("../dominio/permisos");
const { PERMISO_LIBERAR } = require("../dominio/cuarentena");

/* Recepción en almacén de lo comprado en una OC (Fase 2b). Solo OC aprobadas y
   solo líneas con código; parcial o total, sin pasar lo pendiente. Cada línea es
   una entrada del kardex al neto sin IVA (precio con descuento), sin proyecto:
   el costo llega al proyecto con la salida que registra almacén. No se edita.
   Fase 7c: la línea de un ítem que requiere inspección no entra al kardex: queda en
   cuarentena (cuenta como recibida para la OC) hasta que Calidad decida
   (src/servicios/cuarentena.js). */

// Las cantidades pedidas (> 0), cada una con su línea de la OC.
function lineasPedidas(orden, items) {
  const deLaOrden = new Map(orden.items.map((l) => [l.id, l]));
  const vistas = new Set();
  const pedidas = [];
  for (const item of items) {
    if (!(Number(item.cantidad) > 0)) continue;
    const linea = deLaOrden.get(item.orden_compra_item_id);
    if (!linea || vistas.has(linea.id)) {
      throw new ErrorCompraIncompleta(
        `Una de las líneas no es de la orden de compra ${orden.numero_oc}.`
      );
    }
    vistas.add(linea.id);
    if (!linea.inventario_item_id) {
      throw new ErrorCompraIncompleta(
        `"${linea.descripcion}" no es del inventario: no se recibe en almacén.`
      );
    }
    pedidas.push({ linea, cantidad: Number(item.cantidad) });
  }
  if (pedidas.length === 0) {
    throw new ErrorCompraIncompleta("Indica la cantidad recibida de al menos una línea.");
  }
  return pedidas;
}

// Avisa a Calidad (liberar_cuarentena) que hay algo por inspeccionar.
async function avisarCalidad(pool, orden, enCuarentena) {
  if (enCuarentena === 0) return;
  await inventario.avisarACargos(pool, PERMISOS[PERMISO_LIBERAR], {
    tipo: "cuarentena",
    mensaje: `Por inspeccionar: ${enCuarentena} ${
      enCuarentena === 1 ? "línea recibida" : "líneas recibidas"
    } de ${orden.numero_oc} quedaron en cuarentena.`,
    enlace: "#/almacen/cuarentena",
  });
}

async function avisarSolicitante(pool, orden, recepcion) {
  const requisicion = await requisicionesRepositorio.obtenerPorId(pool, orden.requisicion_id);
  if (!requisicion || requisicion.solicitante_id === recepcion.created_by) return;
  const lineas = recepcion.lineas.length;
  await notificaciones.notificar(pool, {
    usuarioId: requisicion.solicitante_id,
    tipo: "recepcion_oc",
    mensaje: `Llegó al almacén lo de la requisición ${requisicion.numero_requisicion} (${
      orden.numero_oc
    }): ${lineas} ${lineas === 1 ? "línea" : "líneas"}.`,
    enlace: `#/requisiciones/${requisicion.id}`,
  });
}

/**
 * datos: { fecha?, documento_proveedor?, observaciones?,
 *          items: [{ orden_compra_item_id, cantidad }] }
 * Devuelve { recepcion, orden }.
 */
async function recibir(pool, ordenId, datos, usuarioId) {
  const orden = await ordenesCompra.obtenerConItems(pool, ordenId);
  const pedidas = lineasPedidas(orden, datos.items);
  for (const tipo of new Set(pedidas.map((p) => p.linea.tipo_item))) {
    await inventario.exigirPermisoDeTipo(pool, usuarioId, tipo);
  }
  const documento = (datos.documento_proveedor || "").trim();
  const observaciones = [
    `Recepción ${orden.numero_oc}`,
    documento,
    (datos.observaciones || "").trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  // Fecha y observación de cada entrada (la fecha no puede ser futura).
  const bases = new Map();
  for (const { linea } of pedidas) {
    bases.set(
      linea.id,
      await inventario.prepararMovimiento(
        pool,
        { id: linea.inventario_item_id },
        { tipo: TIPOS_MOVIMIENTO.ENTRADA, fecha: datos.fecha, observaciones }
      )
    );
  }
  const fecha = bases.get(pedidas[0].linea.id).fecha;

  const { recepcionId, hechos } = await enTransaccion(pool, async (conexion) => {
    const bloqueada = await ordenesCompraRepositorio.bloquear(conexion, ordenId);
    if (!bloqueada) throw new ErrorOrdenCompraNoEncontrada();
    if (!ESTADOS_APROBADA.includes(bloqueada.estado)) {
      throw new ErrorCompraNoCabe(
        `La orden de compra ${bloqueada.numero_oc} no está aprobada: aún no se puede recibir.`
      );
    }
    // Lo recibido se vuelve a leer con la OC bloqueada: dos recepciones a la vez no pasan lo pedido.
    const vigentes = new Map(
      (await ordenCompraItemsRepositorio.listarPorOrden(conexion, ordenId)).map((l) => [l.id, l])
    );
    for (const p of pedidas) {
      const linea = vigentes.get(p.linea.id);
      if (!linea || linea.inventario_item_id !== p.linea.inventario_item_id) {
        throw new ErrorCompraNoCabe(
          "La orden de compra cambió mientras se registraba la recepción: vuelve a cargarla."
        );
      }
      exigirQueQuepa(p.cantidad, linea.cantidad - linea.recibido, {
        que: `"${linea.descripcion}"`,
        accion: "se reciben",
        unidad: linea.unidad,
      });
    }
    const id = await recepcionesRepositorio.crear(conexion, {
      orden_compra_id: ordenId,
      fecha,
      documento_proveedor: documento,
      observaciones: (datos.observaciones || "").trim(),
      created_by: usuarioId,
    });
    // Ítems en orden de id: dos recepciones a la vez no se bloquean en cruz.
    const ordenadas = [...pedidas].sort(
      (a, b) => a.linea.inventario_item_id - b.linea.inventario_item_id
    );
    const movidos = [];
    for (const { linea, cantidad } of ordenadas) {
      const vigente = vigentes.get(linea.id);
      if (vigente.requiere_inspeccion) {
        await cuarentenaRepositorio.crear(conexion, {
          recepcion_id: id,
          orden_compra_item_id: vigente.id,
          inventario_item_id: vigente.inventario_item_id,
          cantidad,
          costo_unitario: vigente.neto_unitario,
          created_by: usuarioId,
        });
        continue;
      }
      movidos.push(
        await inventario.moverEnConexion(
          conexion,
          vigente.inventario_item_id,
          { ...bases.get(linea.id), recepcion_id: id, orden_compra_item_id: vigente.id },
          { cantidad, costo_unitario: vigente.neto_unitario },
          usuarioId
        )
      );
    }
    return { recepcionId: id, hechos: movidos };
  });

  for (const hecho of hechos) {
    await inventario.despuesDeMover(pool, hecho, usuarioId);
  }
  const recepcion = (await recepcionesRepositorio.listarPorOrden(pool, ordenId)).find(
    (r) => r.id === recepcionId
  );
  await auditoria.registrar(pool, {
    tabla: "recepciones_oc",
    registroId: recepcionId,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: recepcion,
  });
  await avisarSolicitante(pool, orden, { ...recepcion, created_by: usuarioId });
  await avisarCalidad(pool, orden, recepcion.lineas.filter((l) => l.cuarentena).length);
  return { recepcion, orden: await ordenesCompra.obtenerDetalle(pool, ordenId) };
}

module.exports = { recibir };
