const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const requisicionItemsRepositorio = require("../repositorios/requisicionItemsRepositorio");
const inventarioItemsRepositorio = require("../repositorios/inventarioItemsRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const { exigirProyectoActivo } = require("./coherenciaProyecto");
const auditoria = require("./auditoria");
const inventario = require("./inventario");
const { aLimites } = require("../repositorios/consultaListado");
const { transicionar, ESTADOS } = require("../dominio/estadoRequisicion");
const { TIPOS_ITEM } = require("../dominio/inventario");
const { tipoLinea, saldosLinea } = require("../dominio/lineasCompra");
const { ErrorEliminacionBloqueada } = require("../dominio/erroresVersiones");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("../dominio/erroresCompras");
const {
  ErrorRequisicionNoEncontrada,
  ErrorProyectoNoExiste,
  ErrorRequisicionNoEditable,
  ErrorItemsVacios,
  ErrorNumeroRequisicionDuplicado,
} = require("../dominio/erroresRequisiciones");
const proyectoActividades = require("./proyectoActividades");

const TABLA = "requisiciones";
const COORDINADOR_GASES = "Coordinador de Inventarios de gases";

// La requisición con sus líneas: tipo (inventario, servicio o material nuevo) y
// saldos por comprar y por entregar (src/dominio/lineasCompra.js).
async function obtenerConItems(pool, id) {
  const requisicion = await requisicionesRepositorio.obtenerPorId(pool, id);
  if (!requisicion) {
    throw new ErrorRequisicionNoEncontrada();
  }
  const lineas = await requisicionItemsRepositorio.listarPorRequisicion(pool, id);
  const items = lineas.map((l) => ({ ...l, tipo_linea: tipoLinea(l), ...saldosLinea(l) }));
  return { ...requisicion, items };
}

/**
 * Prepara las líneas: las del inventario toman descripción y unidad del ítem;
 * una requisición desde almacén solo lleva líneas con código (Fase 2b).
 */
async function prepararLineas(pool, items, procedencia) {
  const lineas = [];
  for (const [indice, item] of items.entries()) {
    if (!item.inventario_item_id) {
      if (procedencia === "almacen") {
        throw new ErrorCompraIncompleta(
          `Línea ${indice + 1}: una requisición desde almacén solo lleva ítems del inventario (con código).`
        );
      }
      lineas.push({ ...item, inventario_item_id: null });
      continue;
    }
    const delInventario = await inventarioItemsRepositorio.obtenerPorId(
      pool,
      item.inventario_item_id
    );
    if (!delInventario) {
      throw new ErrorCompraIncompleta(`Línea ${indice + 1}: el ítem del inventario no existe.`);
    }
    lineas.push({
      ...item,
      no_inventariable: false,
      descripcion: delInventario.descripcion,
      unidad: delInventario.unidad,
      tipo_item: delInventario.tipo,
    });
  }
  return lineas;
}

// Con órdenes de compra o entregas, sus líneas ya no cambian ni se elimina.
async function exigirSinEnlaces(pool, requisicion, accion) {
  const { ordenes, entregas } = await requisicionItemsRepositorio.contarEnlaces(
    pool,
    requisicion.id
  );
  if (ordenes > 0 || entregas > 0) {
    const que = [
      ordenes > 0 ? `${ordenes} ${ordenes === 1 ? "orden de compra" : "órdenes de compra"}` : "",
      entregas > 0 ? `${entregas} ${entregas === 1 ? "entrega" : "entregas"} de almacén` : "",
    ]
      .filter(Boolean)
      .join(" y ");
    const mensaje = `La requisición ${requisicion.numero_requisicion} ya tiene ${que}: no se puede ${accion}.`;
    if (accion === "eliminar") throw new ErrorEliminacionBloqueada(mensaje, { ordenes, entregas });
    throw new ErrorCompraNoCabe(mensaje);
  }
}

// Una requisición desde almacén avisa a almacén (y al de gases si lleva gases).
async function avisarAlmacen(pool, requisicion, lineas) {
  const conGas = lineas.some((l) => l.tipo_item === TIPOS_ITEM.GAS);
  await inventario.avisarACargos(
    pool,
    [...inventario.AVISAR_ALMACEN, ...(conGas ? [COORDINADOR_GASES] : [])],
    {
      tipo: "requisicion_almacen",
      mensaje: `Requisición ${requisicion.numero_requisicion} para entregar desde almacén: ${
        lineas.length
      } ${lineas.length === 1 ? "línea" : "líneas"}.`,
      enlace: `#/requisiciones/${requisicion.id}`,
    }
  );
}

async function crearRequisicion(pool, datos, usuarioId) {
  if (!datos.items || datos.items.length === 0) {
    throw new ErrorItemsVacios();
  }
  // Sin proyecto: reposición de almacén (el esquema exige marcarla).
  if (datos.proyecto_id) {
    const proyecto = await proyectosRepositorio.obtenerPorId(pool, datos.proyecto_id);
    if (!proyecto) {
      throw new ErrorProyectoNoExiste();
    }
    exigirProyectoActivo(proyecto);
  }
  const existente = await requisicionesRepositorio.buscarPorNumero(pool, datos.numero_requisicion);
  if (existente) {
    throw new ErrorNumeroRequisicionDuplicado();
  }
  const lineas = await prepararLineas(pool, datos.items, datos.procedencia);

  const id = await requisicionesRepositorio.crear(pool, {
    numero_requisicion: datos.numero_requisicion,
    proyecto_id: datos.proyecto_id || null,
    solicitante_id: usuarioId,
    procedencia: datos.procedencia,
    estado: ESTADOS.SOLICITADA,
  });
  await requisicionItemsRepositorio.insertarMuchos(pool, id, lineas);

  const requisicion = await obtenerConItems(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: requisicion,
  });

  if (requisicion.procedencia === "almacen") {
    await avisarAlmacen(pool, requisicion, lineas);
  }

  // Marca las actividades ligadas a este documento (requisitosDeFase.js).
  if (requisicion.proyecto_id) {
    await proyectoActividades.sincronizarConDocumentos(pool, requisicion.proyecto_id, usuarioId);
  }

  return requisicion;
}

// Página de la lista con búsqueda y filtro; devuelve { filas, total }.
async function listarRequisiciones(pool, { pagina, tamanoPagina, q, estado }) {
  return requisicionesRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    estado,
  });
}

// Requisiciones de proyecto con algo por entregar (pestaña "Por entregar" de Almacén).
async function listarPorEntregar(pool, { pagina, tamanoPagina, q }) {
  return requisicionesRepositorio.listarPorEntregar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
  });
}

async function actualizarRequisicion(pool, id, datos, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  if (anterior.estado !== ESTADOS.SOLICITADA) {
    throw new ErrorRequisicionNoEditable();
  }
  await exigirSinEnlaces(pool, anterior, "editar");
  if (anterior.proyecto_id === null && datos.procedencia === "almacen") {
    throw new ErrorCompraIncompleta(
      "Una reposición de almacén se compra: no puede salir del almacén."
    );
  }

  const { items, ...cabecera } = datos;
  const procedencia = cabecera.procedencia || anterior.procedencia;
  let lineas = null;
  if (items) {
    if (items.length === 0) {
      throw new ErrorItemsVacios();
    }
    lineas = await prepararLineas(pool, items, procedencia);
  } else if (procedencia === "almacen" && anterior.items.some((l) => !l.inventario_item_id)) {
    throw new ErrorCompraIncompleta(
      "Una requisición desde almacén solo lleva ítems del inventario (con código)."
    );
  }
  if (Object.keys(cabecera).length > 0) {
    await requisicionesRepositorio.actualizar(pool, id, cabecera);
  }
  if (lineas) {
    await requisicionItemsRepositorio.eliminarPorRequisicion(pool, id);
    await requisicionItemsRepositorio.insertarMuchos(pool, id, lineas);
  }

  const actualizada = await obtenerConItems(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });

  return actualizada;
}

async function cambiarEstadoRequisicion(pool, id, estadoDestino, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  transicionar(anterior.estado, estadoDestino, { procedencia: anterior.procedencia });
  // "Convertida a OC" exige al menos una orden de compra (D4.b).
  if (estadoDestino === ESTADOS.CONVERTIDA_OC) {
    const { ordenes } = await requisicionItemsRepositorio.contarEnlaces(pool, id);
    if (ordenes === 0) {
      throw new ErrorCompraNoCabe(
        `La requisición ${anterior.numero_requisicion} aún no tiene órdenes de compra: no puede pasar a "convertida a OC".`
      );
    }
  }

  await requisicionesRepositorio.actualizarEstado(pool, id, estadoDestino);
  const actualizada = await obtenerConItems(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });

  return actualizada;
}

async function eliminarRequisicion(pool, id, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  await exigirSinEnlaces(pool, anterior, "eliminar");
  await requisicionesRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

module.exports = {
  crearRequisicion,
  obtenerConItems,
  listarRequisiciones,
  listarPorEntregar,
  actualizarRequisicion,
  cambiarEstadoRequisicion,
  eliminarRequisicion,
};
