const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const requisicionItemsRepositorio = require("../repositorios/requisicionItemsRepositorio");
const inventarioItemsRepositorio = require("../repositorios/inventarioItemsRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const bomItemsRepositorio = require("../repositorios/bomItemsRepositorio");
const { enTransaccion } = require("./transaccion");
const { exigirProyectoActivo } = require("./coherenciaProyecto");
const auditoria = require("./auditoria");
const inventario = require("./inventario");
const { aLimites } = require("../repositorios/consultaListado");
const { transicionar, ESTADOS } = require("../dominio/estadoRequisicion");
const { TIPOS_ITEM } = require("../dominio/inventario");
const { TIPOS_LINEA, tipoLinea, saldosLinea } = require("../dominio/lineasCompra");
const bom = require("../dominio/bom");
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
const centrosCosto = require("./centrosCosto");
const { conProyecto, problemasCabecera } = require("../dominio/tiposRequisicion");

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

const idsBom = (items) => (items || []).map((i) => i.bom_item_id).filter(Boolean);

const sinCodigoDesdeAlmacen = (indice) =>
  new ErrorCompraIncompleta(
    `Línea ${indice + 1}: una requisición desde almacén solo lleva ítems del inventario (con código).`
  );

// Una línea que viene de la BOM: código, descripción y unidad de la BOM; la cantidad
// cabe en lo que falta por pedir (sumando las otras líneas de esta requisición).
function lineaDesdeBom(item, indice, { lineasBom, pedidoAqui, procedencia }) {
  const id = Number(item.bom_item_id);
  const lineaBom = lineasBom.get(id);
  const yaAqui = pedidoAqui.get(id) || 0;
  bom.validarLineaDesdeBom(lineaBom && { ...lineaBom, pedido: lineaBom.pedido + yaAqui }, {
    cantidad: item.cantidad,
    indice,
  });
  pedidoAqui.set(id, yaAqui + Number(item.cantidad));
  if (!lineaBom.inventario_item_id && procedencia === "almacen") {
    throw sinCodigoDesdeAlmacen(indice);
  }
  return {
    inventario_item_id: lineaBom.inventario_item_id || null,
    no_inventariable: false,
    bom_item_id: id,
    // La versión vigente del diseño al pedirla (Fase 3b).
    version_diseno: lineaBom.version_diseno,
    descripcion: lineaBom.descripcion,
    unidad: lineaBom.unidad,
    cantidad: item.cantidad,
    motivo_fuera_bom: null,
    tipo_item: lineaBom.tipo_item,
  };
}

/**
 * Prepara las líneas: las del inventario toman descripción y unidad del ítem;
 * una requisición desde almacén solo lleva líneas con código (Fase 2b). Las de
 * la BOM se validan contra ella; en un proyecto con BOM, un material fuera de
 * ella lleva motivo (Fase 2c). Con líneas de la BOM, el llamador ya las bloqueó.
 */
async function prepararLineas(conexion, items, procedencia, contexto = {}) {
  const { proyectoId = null, excluirRequisicionId = 0 } = contexto;
  if (idsBom(items).length > 0 && !proyectoId) {
    throw new ErrorCompraIncompleta(
      "Solo una requisición de proyecto sale de la lista de materiales (BOM)."
    );
  }
  const lineasBom = await bomItemsRepositorio.obtenerVarias(conexion, idsBom(items), {
    proyectoId,
    excluirRequisicionId,
  });
  const proyectoConBom = proyectoId
    ? await bomItemsRepositorio.proyectoTieneBom(conexion, proyectoId, bom.LIBERADOS)
    : false;
  const pedidoAqui = new Map();
  const lineas = [];
  for (const [indice, item] of items.entries()) {
    if (item.bom_item_id) {
      lineas.push(lineaDesdeBom(item, indice, { lineasBom, pedidoAqui, procedencia }));
      continue;
    }
    let linea;
    if (!item.inventario_item_id) {
      if (procedencia === "almacen") {
        throw sinCodigoDesdeAlmacen(indice);
      }
      linea = { ...item, inventario_item_id: null };
    } else {
      const delInventario = await inventarioItemsRepositorio.obtenerPorId(
        conexion,
        item.inventario_item_id
      );
      if (!delInventario) {
        throw new ErrorCompraIncompleta(`Línea ${indice + 1}: el ítem del inventario no existe.`);
      }
      linea = {
        ...item,
        no_inventariable: false,
        descripcion: delInventario.descripcion,
        unidad: delInventario.unidad,
        tipo_item: delInventario.tipo,
      };
    }
    bom.exigirMotivoFueraBom(linea, { proyectoConBom, indice });
    const conMotivo = proyectoConBom && tipoLinea(linea) !== TIPOS_LINEA.SERVICIO;
    lineas.push({
      ...linea,
      bom_item_id: null,
      version_diseno: null,
      motivo_fuera_bom: conMotivo ? linea.motivo_fuera_bom : null,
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
  // El esquema ya cuadró tipo, proyecto y centro (dominio/tiposRequisicion.js).
  if (!conProyecto(datos.tipo)) {
    await centrosCosto.exigirActivo(pool, datos.centro_costo_id);
  }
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
  // En una transacción con las líneas de la BOM bloqueadas (primera lectura): dos
  // requisiciones a la vez no pasan lo que falta por pedir.
  const { id, lineas } = await enTransaccion(pool, async (conexion) => {
    await bomItemsRepositorio.bloquear(conexion, idsBom(datos.items));
    const preparadas = await prepararLineas(conexion, datos.items, datos.procedencia, {
      proyectoId: datos.proyecto_id || null,
    });
    const nuevaId = await requisicionesRepositorio.crear(conexion, {
      numero_requisicion: datos.numero_requisicion,
      proyecto_id: datos.proyecto_id || null,
      tipo: datos.tipo,
      centro_costo_id: conProyecto(datos.tipo) ? null : datos.centro_costo_id,
      solicitante_id: usuarioId,
      procedencia: datos.procedencia,
      estado: ESTADOS.SOLICITADA,
    });
    await requisicionItemsRepositorio.insertarMuchos(conexion, nuevaId, preparadas);
    return { id: nuevaId, lineas: preparadas };
  });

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

  const { items, ...cabecera } = datos;
  const procedencia = cabecera.procedencia || anterior.procedencia;
  // El tipo y el proyecto no cambian; el centro de costo sí (Fase 7c).
  const [problema] = problemasCabecera({
    tipo: anterior.tipo,
    proyecto_id: anterior.proyecto_id,
    centro_costo_id: cabecera.centro_costo_id ?? anterior.centro_costo_id,
    procedencia,
  });
  if (problema) {
    throw new ErrorCompraIncompleta(problema.mensaje);
  }
  if (cabecera.centro_costo_id && cabecera.centro_costo_id !== anterior.centro_costo_id) {
    await centrosCosto.exigirActivo(pool, cabecera.centro_costo_id);
  }
  if (items && items.length === 0) {
    throw new ErrorItemsVacios();
  }
  if (!items && procedencia === "almacen" && anterior.items.some((l) => !l.inventario_item_id)) {
    throw new ErrorCompraIncompleta(
      "Una requisición desde almacén solo lleva ítems del inventario (con código)."
    );
  }
  await enTransaccion(pool, async (conexion) => {
    await requisicionesRepositorio.bloquear(conexion, id);
    await bomItemsRepositorio.bloquear(conexion, idsBom(items));
    // Lo pedido de la BOM sin contar esta requisición: sus líneas se reemplazan.
    const lineas = items
      ? await prepararLineas(conexion, items, procedencia, {
          proyectoId: anterior.proyecto_id,
          excluirRequisicionId: id,
        })
      : null;
    if (Object.keys(cabecera).length > 0) {
      await requisicionesRepositorio.actualizar(conexion, id, cabecera);
    }
    if (lineas) {
      await requisicionItemsRepositorio.eliminarPorRequisicion(conexion, id);
      await requisicionItemsRepositorio.insertarMuchos(conexion, id, lineas);
    }
  });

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
