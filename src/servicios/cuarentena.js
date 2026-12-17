const cuarentenaRepositorio = require("../repositorios/cuarentenaRepositorio");
const inventario = require("./inventario");
const notificaciones = require("./notificaciones");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { exigirPermiso, exigirOtroAprobador } = require("./autorizacion");
const { aLimites } = require("../repositorios/consultaListado");
const { TIPOS_MOVIMIENTO, textoCantidad } = require("../dominio/inventario");
const {
  PERMISO_LIBERAR,
  TEXTO_ESTADO,
  estadoLinea,
  validarDecision,
} = require("../dominio/cuarentena");
const { ErrorCuarentenaNoEncontrada, ErrorCompraNoCabe } = require("../dominio/erroresCompras");
const { ErrorAutoAprobacion } = require("../dominio/erroresPermisos");

/* Inspección al recibir (Fase 7c): Calidad decide lo que llegó en cuarentena. Las reglas
   están en src/dominio/cuarentena.js. La decisión va en una transacción con la línea
   bloqueada: lo aceptado entra al kardex (entrada al neto sin IVA de la OC, con la misma
   recepción y línea de OC) y lo rechazado vuelve a quedar pendiente en la OC. */

const TABLA = "recepciones_oc_cuarentena";

const conEstado = (linea) => {
  const estado = estadoLinea(linea);
  return { ...linea, estado, estado_texto: TEXTO_ESTADO[estado] };
};

async function listar(pool, { estado, itemId, pagina, tamanoPagina, q }) {
  const { filas, total } = await cuarentenaRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    estado,
    itemId,
    q,
  });
  return { filas: filas.map(conEstado), total };
}

async function obtener(pool, id) {
  const linea = await cuarentenaRepositorio.obtenerPorId(pool, id);
  if (!linea) throw new ErrorCuarentenaNoEncontrada();
  return conEstado(linea);
}

// Si Calidad rechaza algo, avisa a quien hizo la OC: queda pendiente y por devolver.
async function avisarRechazo(pool, linea, usuarioId) {
  if (!(linea.cantidad_rechazada > 0) || linea.orden_creada_por === usuarioId) return;
  try {
    await notificaciones.notificar(pool, {
      usuarioId: linea.orden_creada_por,
      tipo: "cuarentena_rechazo",
      mensaje: `Calidad rechazó ${textoCantidad(linea.cantidad_rechazada, linea.unidad)} de ${
        linea.codigo
      } ${linea.descripcion} (${linea.numero_oc}): queda pendiente en la orden y por devolver a ${
        linea.proveedor
      }.`,
      enlace: `#/ordenes-compra/${linea.orden_compra_id}`,
    });
  } catch (error) {
    console.error(`No se pudo avisar el rechazo de la cuarentena ${linea.id}:`, error.message);
  }
}

/**
 * datos: { cantidad_aceptada, cantidad_rechazada, motivo_rechazo?, observaciones? }
 * Devuelve la línea decidida.
 */
async function decidir(pool, id, datos, usuarioId) {
  const usuario = await exigirPermiso(pool, usuarioId, PERMISO_LIBERAR);
  const anterior = await obtener(pool, id);
  try {
    exigirOtroAprobador(usuario, anterior.created_by);
  } catch (error) {
    if (error instanceof ErrorAutoAprobacion) {
      throw new ErrorAutoAprobacion(
        "Tú recibiste esta línea: la inspección la decide otra persona de Calidad."
      );
    }
    throw error;
  }
  validarDecision(anterior, datos);
  const observacion = [
    `Liberado de cuarentena · ${anterior.numero_oc}`,
    anterior.documento_proveedor,
    (datos.observaciones || "").trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  // Fecha de hoy y observación de la entrada (las reglas de un movimiento).
  const base = await inventario.prepararMovimiento(
    pool,
    { id: anterior.inventario_item_id },
    { tipo: TIPOS_MOVIMIENTO.ENTRADA, observaciones: observacion }
  );

  const hecho = await enTransaccion(pool, async (conexion) => {
    const bloqueada = await cuarentenaRepositorio.bloquear(conexion, id);
    if (!bloqueada) throw new ErrorCuarentenaNoEncontrada();
    // Con la línea bloqueada: si otra persona ya decidió, 409.
    const decision = validarDecision({ ...anterior, ...bloqueada }, datos);
    let movido = null;
    if (decision.aceptada > 0) {
      movido = await inventario.moverEnConexion(
        conexion,
        bloqueada.inventario_item_id,
        {
          ...base,
          recepcion_id: bloqueada.recepcion_id,
          orden_compra_item_id: bloqueada.orden_compra_item_id,
        },
        { cantidad: decision.aceptada, costo_unitario: bloqueada.costo_unitario },
        usuarioId
      );
    }
    const cambiadas = await cuarentenaRepositorio.decidir(conexion, id, {
      cantidad_aceptada: decision.aceptada,
      cantidad_rechazada: decision.rechazada,
      motivo_rechazo: decision.motivo,
      observaciones: decision.observaciones,
      decidido_por: usuarioId,
      decidido_en: new Date(),
      movimiento_id: movido ? movido.movimientoId : null,
    });
    if (cambiadas !== 1) {
      throw new ErrorCompraNoCabe("Otra persona ya decidió esta línea: vuelve a cargarla.");
    }
    return movido;
  });

  if (hecho) {
    await inventario.despuesDeMover(pool, hecho, usuarioId);
  }
  const decidida = await obtener(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: decidida,
  });
  await avisarRechazo(pool, decidida, usuarioId);
  return decidida;
}

module.exports = { listar, obtener, decidir };
