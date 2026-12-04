const itemsRepositorio = require("../repositorios/inventarioItemsRepositorio");
const movimientosRepositorio = require("../repositorios/inventarioMovimientosRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const notificaciones = require("./notificaciones");
const { enTransaccion } = require("./transaccion");
const { exigirAlgunPermiso } = require("./autorizacion");
const { exigirProyectoActivo } = require("./coherenciaProyecto");
const { aLimites } = require("../repositorios/consultaListado");
const { hoyEnColombia } = require("../dominio/fechaColombia");
const { normalizarCargo } = require("../dominio/permisos");
const {
  TIPOS_ITEM,
  TIPOS_MOVIMIENTO,
  aplicarMovimiento,
  estadoStock,
  cruzaMinimo,
  cantidadSugerida,
  textoCantidad,
} = require("../dominio/inventario");
const {
  ErrorItemInventarioNoEncontrado,
  ErrorCodigoInventarioDuplicado,
  ErrorMovimientoIncompleto,
  ErrorItemConStock,
} = require("../dominio/erroresInventario");

/* Almacén (FO-AM-001). Las reglas de cantidades y costo están en
   src/dominio/inventario.js; aquí, permisos, transacción, auditoría y avisos. */

const TABLA_ITEMS = "inventario_items";
const TABLA_MOVIMIENTOS = "inventario_movimientos";

// Quiénes reciben el aviso de stock mínimo (más el de gases, si el ítem es gas).
const AVISAR_STOCK_MINIMO = [
  "Coordinador de Almacén / Almacenista",
  "Auxiliar de compras y almacen",
  "Coordinador de Compras",
];
const COORDINADOR_GASES = "Coordinador de Inventarios de gases";

// Almacén registra todo; el Coordinador de Inventarios de gases, solo gases.
function exigirPermisoDeTipo(pool, usuarioId, tipo) {
  const claves =
    tipo === TIPOS_ITEM.GAS
      ? ["registrar_inventario", "registrar_inventario_gases"]
      : ["registrar_inventario"];
  return exigirAlgunPermiso(pool, usuarioId, claves);
}

function textoFecha(fecha) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  const dos = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

// El ítem con su estado de stock (la NOVEDAD del formato).
function conEstado(item) {
  return { ...item, estado_stock: estadoStock(item), cantidad_sugerida: cantidadSugerida(item) };
}

async function obtenerItem(pool, id) {
  const item = await itemsRepositorio.obtenerPorId(pool, id);
  if (!item) throw new ErrorItemInventarioNoEncontrado();
  return conEstado(item);
}

async function exigirCodigoLibre(pool, codigo, excluirId) {
  const existente = await itemsRepositorio.buscarPorCodigo(pool, codigo, excluirId);
  if (existente) throw new ErrorCodigoInventarioDuplicado(codigo);
}

// ---------------------------------------------------------------- movimientos

// Comprueba lo que el tipo exige y que el proyecto y la persona existan.
// Devuelve los datos listos para guardar.
async function prepararMovimiento(pool, item, datos) {
  const tipo = datos.tipo;
  const hoy = textoFecha(hoyEnColombia());
  const fecha = datos.fecha || hoy;
  if (fecha > hoy) throw new ErrorMovimientoIncompleto("La fecha no puede ser posterior a hoy.");
  const observaciones = (datos.observaciones || "").trim() || null;

  if (tipo === TIPOS_MOVIMIENTO.AJUSTE && !observaciones) {
    throw new ErrorMovimientoIncompleto("Escribe el motivo del ajuste en las observaciones.");
  }
  if (tipo === TIPOS_MOVIMIENTO.SALIDA && !datos.proyecto_id && !observaciones) {
    throw new ErrorMovimientoIncompleto(
      "Una salida sin proyecto es consumo interno: escribe en las observaciones para qué fue."
    );
  }
  if (tipo === TIPOS_MOVIMIENTO.DEVOLUCION && !datos.prestamo_id) {
    throw new ErrorMovimientoIncompleto("Indica el préstamo que se devuelve.");
  }

  // El proyecto solo va en salidas, préstamos y entradas (lo que el proyecto devuelve).
  const conProyecto = [
    TIPOS_MOVIMIENTO.SALIDA,
    TIPOS_MOVIMIENTO.ENTRADA,
    TIPOS_MOVIMIENTO.PRESTAMO,
  ].includes(tipo);
  let proyectoId = null;
  if (conProyecto && datos.proyecto_id) {
    const proyecto = await proyectosRepositorio.obtenerPorId(pool, datos.proyecto_id);
    if (!proyecto) throw new ErrorMovimientoIncompleto("El proyecto no existe.");
    exigirProyectoActivo(proyecto);
    proyectoId = proyecto.id;
  }

  // A quién se entrega (salidas y préstamos): un usuario del ERP o un nombre.
  let entregadoAId = null;
  let entregadoA = null;
  if (tipo === TIPOS_MOVIMIENTO.SALIDA || tipo === TIPOS_MOVIMIENTO.PRESTAMO) {
    if (datos.entregado_a_id) {
      const persona = await usuariosRepositorio.buscarPorId(pool, datos.entregado_a_id);
      if (!persona || !persona.activo) {
        throw new ErrorMovimientoIncompleto(
          "La persona a quien se entrega no es un usuario activo."
        );
      }
      entregadoAId = persona.id;
    } else {
      entregadoA = (datos.entregado_a || "").trim() || null;
    }
    if (tipo === TIPOS_MOVIMIENTO.PRESTAMO && !entregadoAId && !entregadoA) {
      throw new ErrorMovimientoIncompleto("Indica a quién se presta la herramienta.");
    }
  }

  return {
    item_id: item.id,
    tipo,
    fecha,
    proyecto_id: proyectoId,
    entregado_a_id: entregadoAId,
    entregado_a: entregadoA,
    prestamo_id: tipo === TIPOS_MOVIMIENTO.DEVOLUCION ? datos.prestamo_id : null,
    devolucion_prevista:
      tipo === TIPOS_MOVIMIENTO.PRESTAMO ? datos.devolucion_prevista || null : null,
    observaciones,
  };
}

// Avisa en la campana cuando el movimiento deja el ítem en su mínimo o por debajo.
async function avisarStockMinimo(pool, item, cantidad) {
  const cargos = [
    ...AVISAR_STOCK_MINIMO,
    ...(item.tipo === TIPOS_ITEM.GAS ? [COORDINADOR_GASES] : []),
  ].map(normalizarCargo);
  const usuarios = await usuariosRepositorio.listarActivos(pool);
  const destinatarios = usuarios.filter((u) => cargos.includes(normalizarCargo(u.cargo)));
  const mensaje = `Stock mínimo: ${item.codigo} ${item.descripcion} quedó en ${textoCantidad(
    cantidad,
    item.unidad
  )} (mínimo ${textoCantidad(item.stock_minimo, item.unidad)}). Solicita la reposición.`;
  for (const usuario of destinatarios) {
    await notificaciones.notificar(pool, {
      usuarioId: usuario.id,
      tipo: "stock_minimo",
      mensaje,
      enlace: `#/requisiciones/nuevo?reposicion=1&item=${item.id}`,
    });
  }
}

/**
 * Registra un movimiento. En una transacción con el ítem bloqueado (FOR UPDATE):
 * dos salidas a la vez no dejan el stock en negativo.
 * datos: { tipo, cantidad, costo_unitario?, fecha?, proyecto_id?, entregado_a_id?,
 *          entregado_a?, prestamo_id?, devolucion_prevista?, observaciones? }
 */
async function registrarMovimiento(pool, itemId, datos, usuarioId) {
  const previo = await obtenerItem(pool, itemId);
  await exigirPermisoDeTipo(pool, usuarioId, previo.tipo);
  const base = await prepararMovimiento(pool, previo, datos);

  const { movimientoId, antes, despues } = await enTransaccion(pool, async (conexion) => {
    const item = await itemsRepositorio.obtenerParaMovimiento(conexion, itemId);
    if (!item) throw new ErrorItemInventarioNoEncontrado();
    let prestamo = null;
    if (base.tipo === TIPOS_MOVIMIENTO.DEVOLUCION) {
      prestamo = await movimientosRepositorio.obtenerPrestamoParaDevolucion(
        conexion,
        base.prestamo_id
      );
      if (!prestamo || prestamo.item_id !== item.id) {
        throw new ErrorMovimientoIncompleto("El préstamo no existe o es de otro ítem.");
      }
      // La devolución queda en el proyecto y con la persona del préstamo.
      base.proyecto_id = prestamo.proyecto_id;
      base.entregado_a_id = prestamo.entregado_a_id;
      base.entregado_a = prestamo.entregado_a;
    }
    const resultado = aplicarMovimiento(item, {
      tipo: base.tipo,
      cantidad: datos.cantidad,
      costo_unitario: datos.costo_unitario,
      prestamo: prestamo && {
        cantidad: Number(prestamo.cantidad),
        devuelto: Number(prestamo.devuelto),
      },
    });
    const id = await movimientosRepositorio.crear(conexion, {
      ...base,
      cantidad: resultado.cantidad_movimiento,
      costo_unitario: resultado.costo_unitario,
      saldo: resultado.cantidad,
      costo_promedio: resultado.costo_promedio,
      created_by: usuarioId,
    });
    await itemsRepositorio.fijarSaldo(conexion, item.id, resultado, usuarioId);
    if (prestamo) {
      await movimientosRepositorio.sumarDevuelto(
        conexion,
        prestamo.id,
        resultado.cantidad_movimiento
      );
    }
    return { movimientoId: id, antes: item, despues: resultado };
  });

  const movimiento = await movimientosRepositorio.obtenerPorId(pool, movimientoId);
  await auditoria.registrar(pool, {
    tabla: TABLA_MOVIMIENTOS,
    registroId: movimientoId,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: movimiento,
  });
  if (cruzaMinimo(antes.cantidad, despues.cantidad, antes.stock_minimo)) {
    await avisarStockMinimo(pool, antes, despues.cantidad);
  }
  return { movimiento, item: await obtenerItem(pool, itemId) };
}

// --------------------------------------------------------------------- ítems

// Crea el ítem; si trae cantidad inicial, queda como la primera entrada del kardex.
async function crearItem(pool, datos, usuarioId) {
  await exigirPermisoDeTipo(pool, usuarioId, datos.tipo);
  await exigirCodigoLibre(pool, datos.codigo);
  const { cantidad_inicial: cantidadInicial, costo_inicial: costoInicial, ...campos } = datos;

  const id = await itemsRepositorio.crear(pool, { ...campos, created_by: usuarioId });
  const creado = await itemsRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA_ITEMS,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: creado,
  });
  if (cantidadInicial > 0) {
    await registrarMovimiento(
      pool,
      id,
      {
        tipo: TIPOS_MOVIMIENTO.ENTRADA,
        cantidad: cantidadInicial,
        costo_unitario: costoInicial || 0,
        observaciones: "Entrada inicial",
      },
      usuarioId
    );
  }
  return obtenerItem(pool, id);
}

// Edita los datos del ítem; la cantidad y el costo solo cambian con movimientos.
async function actualizarItem(pool, id, datos, usuarioId) {
  const anterior = await obtenerItem(pool, id);
  await exigirPermisoDeTipo(pool, usuarioId, anterior.tipo);
  if (datos.tipo && datos.tipo !== anterior.tipo) {
    await exigirPermisoDeTipo(pool, usuarioId, datos.tipo);
  }
  if (datos.codigo && datos.codigo !== anterior.codigo) {
    await exigirCodigoLibre(pool, datos.codigo, id);
  }
  await itemsRepositorio.actualizar(pool, id, datos, usuarioId);
  const actualizado = await itemsRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA_ITEMS,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });
  return conEstado(actualizado);
}

async function eliminarItem(pool, id, usuarioId) {
  const anterior = await obtenerItem(pool, id);
  await exigirPermisoDeTipo(pool, usuarioId, anterior.tipo);
  if (Number(anterior.cantidad) !== 0 || Number(anterior.prestada) !== 0) {
    throw new ErrorItemConStock();
  }
  await itemsRepositorio.softDelete(pool, id, usuarioId);
  await auditoria.registrar(pool, {
    tabla: TABLA_ITEMS,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

// ------------------------------------------------------------------- consultas

async function listarItems(pool, { pagina, tamanoPagina, q, tipo, por_solicitar: porSolicitar }) {
  const [{ filas, total }, porSolicitarTotal] = await Promise.all([
    itemsRepositorio.listar(pool, { ...aLimites({ pagina, tamanoPagina }), q, tipo, porSolicitar }),
    itemsRepositorio.contarPorSolicitar(pool),
  ]);
  return { filas: filas.map(conEstado), total, porSolicitar: porSolicitarTotal };
}

async function listarMovimientos(pool, query) {
  const { pagina, tamanoPagina, q, item_id, proyecto_id, tipo, desde, hasta } = query;
  return movimientosRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    itemId: item_id,
    proyectoId: proyecto_id,
    tipo,
    desde,
    hasta,
  });
}

async function listarPrestamos(pool, { pagina, tamanoPagina, q, vencidos }) {
  return movimientosRepositorio.listarPrestamosAbiertos(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    soloVencidos: vencidos,
  });
}

async function consumidoDeProyecto(pool, proyectoId) {
  return movimientosRepositorio.consumidoDeProyecto(pool, proyectoId);
}

module.exports = {
  crearItem,
  obtenerItem,
  actualizarItem,
  eliminarItem,
  listarItems,
  registrarMovimiento,
  listarMovimientos,
  listarPrestamos,
  consumidoDeProyecto,
};
