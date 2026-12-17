const ordenesCompraRepositorio = require("../repositorios/ordenesCompraRepositorio");
const ordenCompraItemsRepositorio = require("../repositorios/ordenCompraItemsRepositorio");
const requisicionesRepositorio = require("../repositorios/requisicionesRepositorio");
const requisicionItemsRepositorio = require("../repositorios/requisicionItemsRepositorio");
const bomItemsRepositorio = require("../repositorios/bomItemsRepositorio");
const inventarioItemsRepositorio = require("../repositorios/inventarioItemsRepositorio");
const recepcionesRepositorio = require("../repositorios/recepcionesOcRepositorio");
const proveedoresRepositorio = require("../repositorios/proveedoresRepositorio");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { insertarConCodigoUnico } = require("./codigoUnico");
const { enTransaccion } = require("./transaccion");
const versiones = require("./versiones");
const { exigirPermiso } = require("./autorizacion");
const nivelesAprobacion = require("./nivelesAprobacion");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const { ErrorEliminacionBloqueada } = require("../dominio/erroresVersiones");
const { formatearCodigoOC } = require("../dominio/codigoOrdenCompra");
const { transicionar, ESTADOS } = require("../dominio/estadoOrdenCompra");
const { ESTADOS: ESTADOS_REQUISICION } = require("../dominio/estadoRequisicion");
const { redondear, textoCantidad } = require("../dominio/inventario");
const {
  TIPOS_LINEA,
  tipoLinea,
  exigirQueQuepa,
  estadoRecepcion,
} = require("../dominio/lineasCompra");
const { totalesOrden } = require("../dominio/valorOrdenCompra");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("../dominio/erroresCompras");
const {
  ErrorOrdenCompraNoEncontrada,
  ErrorRequisicionNoExiste,
  ErrorProveedorNoExiste,
  ErrorOrdenCompraNoEditable,
  ErrorItemsVacios,
} = require("../dominio/erroresOrdenesCompra");
const proyectoActividades = require("./proyectoActividades");

const TABLA = "ordenes_compra";
const MAX_INTENTOS_CODIGO = 3;

async function generarNumeroOC(pool) {
  const anio = new Date().getFullYear();
  const cantidadBase = await ordenesCompraRepositorio.contarPorAnio(pool, anio);

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const candidato = formatearCodigoOC(anio, cantidadBase + 1 + intento);
    const existente = await ordenesCompraRepositorio.buscarPorNumero(pool, candidato);
    if (!existente) {
      return candidato;
    }
  }
  throw new Error("No se pudo generar un número de orden de compra único");
}

// La OC con sus líneas (código, valor y lo recibido), sus totales y el estado
// de la recepción. Es también la copia que guardan la auditoría y las versiones.
async function obtenerConItems(pool, id) {
  const orden = await ordenesCompraRepositorio.obtenerPorId(pool, id);
  if (!orden) {
    throw new ErrorOrdenCompraNoEncontrada();
  }
  const items = await ordenCompraItemsRepositorio.listarPorOrden(pool, id);
  return { ...orden, items, totales: totalesOrden(items), recepcion: estadoRecepcion(items) };
}

// Para la pantalla: además, las recepciones registradas y, con el usuario (Fase 7c), quién
// la aprueba según su nivel y si este usuario puede.
async function obtenerDetalle(pool, id, usuarioId = null) {
  const orden = await obtenerConItems(pool, id);
  const detalle = { ...orden, recepciones: await recepcionesRepositorio.listarPorOrden(pool, id) };
  if (!usuarioId) return detalle;
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const niveles = await nivelesAprobacion.listar(pool);
  return { ...detalle, aprobacion: nivelesAprobacion.aprobacionOrden(niveles, orden, usuario) };
}

async function exigirProveedor(pool, proveedorId) {
  const proveedor = await proveedoresRepositorio.obtenerPorId(pool, proveedorId);
  if (!proveedor) {
    throw new ErrorProveedorNoExiste();
  }
}

/**
 * Prepara las líneas de la OC contra su requisición (bloqueada en la
 * transacción): enlace, código y saldo por comprar (Fase 2b; la OC no pasa lo
 * pedido, decisión del usuario 2026-12-04).
 * - Con requisicion_item_id: toma el código de la línea; si era "material nuevo",
 *   exige uno y lo devuelve en codigosNuevos para ponérselo a la requisición.
 * - Sin enlace: solo un cargo adicional (no inventariable: flete, transporte) o
 *   una línea anterior a la 2b que se conserva tal cual.
 * ordenId: la OC que se edita (su cantidad no cuenta en lo ya comprado).
 * anteriores: sus líneas vigentes.
 */
async function prepararLineas(conexion, requisicion, items, { ordenId = 0, anteriores = [] } = {}) {
  const lineasRequisicion = await requisicionItemsRepositorio.listarPorRequisicion(
    conexion,
    requisicion.id,
    { excluirOrdenId: ordenId }
  );
  const deRequisicion = new Map(lineasRequisicion.map((l) => [l.id, l]));
  const previas = new Map(anteriores.map((l) => [l.id, l]));
  const usadas = new Set();
  const pedido = new Map();
  const codigosNuevos = new Map();
  const lineas = [];

  for (const [indice, item] of items.entries()) {
    const n = `Línea ${indice + 1}`;
    const previa = item.id ? previas.get(item.id) : null;
    if (item.id && (!previa || usadas.has(item.id))) {
      throw new ErrorCompraIncompleta(`${n}: no es una línea de esta orden de compra.`);
    }
    if (item.id) usadas.add(item.id);
    const valor = {
      id: item.id,
      cantidad: item.cantidad,
      precio_unitario: item.precio_unitario,
      descuento_pct: item.descuento_pct || 0,
      iva_pct: item.iva_pct || 0,
    };

    if (!item.requisicion_item_id) {
      const legado = previa && !previa.requisicion_item_id && !Number(previa.no_inventariable);
      if (legado) {
        lineas.push({
          ...valor,
          descripcion: item.descripcion || previa.descripcion,
          requisicion_item_id: null,
          inventario_item_id: previa.inventario_item_id,
          no_inventariable: false,
        });
        continue;
      }
      if (!item.no_inventariable) {
        throw new ErrorCompraIncompleta(
          `${n}: elige la línea de la requisición o márcala como cargo adicional (flete, transporte).`
        );
      }
      if (item.inventario_item_id) {
        throw new ErrorCompraIncompleta(`${n}: un cargo adicional no lleva código del inventario.`);
      }
      if (!item.descripcion) {
        throw new ErrorCompraIncompleta(`${n}: describe el cargo adicional.`);
      }
      lineas.push({
        ...valor,
        descripcion: item.descripcion,
        requisicion_item_id: null,
        inventario_item_id: null,
        no_inventariable: true,
      });
      continue;
    }

    const linea = deRequisicion.get(item.requisicion_item_id);
    if (!linea) {
      throw new ErrorCompraIncompleta(
        `${n}: no es una línea de la requisición ${requisicion.numero_requisicion}.`
      );
    }
    const tipo = tipoLinea(linea);
    let inventarioItemId = null;
    let descripcion = linea.descripcion;
    if (tipo === TIPOS_LINEA.SERVICIO) {
      if (item.inventario_item_id) {
        throw new ErrorCompraIncompleta(
          `${n}: "${linea.descripcion}" es un servicio: no lleva código del inventario.`
        );
      }
    } else {
      if (
        linea.inventario_item_id &&
        item.inventario_item_id &&
        item.inventario_item_id !== linea.inventario_item_id
      ) {
        throw new ErrorCompraIncompleta(
          `${n}: el código no es el de la requisición (${linea.codigo}).`
        );
      }
      inventarioItemId = linea.inventario_item_id || item.inventario_item_id;
      if (!inventarioItemId) {
        throw new ErrorCompraIncompleta(
          `${n}: "${linea.descripcion}" es un material nuevo: elige o crea su código en el inventario.`
        );
      }
      const delInventario = await inventarioItemsRepositorio.obtenerPorId(
        conexion,
        inventarioItemId
      );
      if (!delInventario) {
        throw new ErrorCompraIncompleta(`${n}: el ítem del inventario no existe.`);
      }
      descripcion = delInventario.descripcion;
      if (!linea.inventario_item_id) {
        const otro = codigosNuevos.get(linea.id);
        if (otro && otro !== inventarioItemId) {
          throw new ErrorCompraIncompleta(
            `"${linea.descripcion}" va con dos códigos distintos en esta orden de compra.`
          );
        }
        codigosNuevos.set(linea.id, inventarioItemId);
      }
    }
    pedido.set(linea.id, redondear((pedido.get(linea.id) || 0) + Number(item.cantidad)));
    lineas.push({
      ...valor,
      descripcion,
      requisicion_item_id: linea.id,
      inventario_item_id: inventarioItemId,
      no_inventariable: tipo === TIPOS_LINEA.SERVICIO,
    });
  }

  for (const [lineaId, cantidad] of pedido) {
    const linea = deRequisicion.get(lineaId);
    exigirQueQuepa(cantidad, linea.cantidad - linea.comprado, {
      que: `"${linea.descripcion}"`,
      accion: "se compran",
      unidad: linea.unidad,
    });
  }
  return {
    lineas,
    codigosNuevos: [...codigosNuevos].map(([id, inventarioItemId]) => ({ id, inventarioItemId })),
  };
}

// Una línea ya recibida en almacén no se quita, no cambia de código y no baja
// de lo recibido. Lo que pasó por cuarentena cuenta como recepción aunque Calidad lo haya
// rechazado todo (Fase 7c).
function exigirRecibidoIntacto(vigentes, lineas) {
  const nuevas = new Map(lineas.filter((l) => l.id).map((l) => [l.id, l]));
  for (const previa of vigentes) {
    if (!(previa.recibido > 0) && !(previa.lineas_cuarentena > 0)) continue;
    const nueva = nuevas.get(previa.id);
    if (!nueva) {
      throw new ErrorCompraNoCabe(
        `"${previa.descripcion}" ya tiene recepciones en almacén: no se puede quitar de la orden.`
      );
    }
    if (Number(nueva.inventario_item_id) !== Number(previa.inventario_item_id)) {
      throw new ErrorCompraNoCabe(
        `"${previa.descripcion}" ya tiene recepciones en almacén: no se puede cambiar su código.`
      );
    }
    if (redondear(nueva.cantidad) < redondear(previa.recibido)) {
      throw new ErrorCompraNoCabe(
        `"${previa.descripcion}": ya se recibieron ${textoCantidad(
          previa.recibido,
          previa.unidad
        )}; la cantidad no puede ser menor.`
      );
    }
  }
}

// La línea de requisición toma el código; si viene de la BOM y esta no tenía
// código, la BOM también lo toma (Fase 2c). Lo heredado queda en "bomHeredadas"
// de cada código para auditarlo.
async function fijarCodigosNuevos(conexion, codigosNuevos) {
  for (const codigo of codigosNuevos) {
    await requisicionItemsRepositorio.fijarCodigo(conexion, codigo.id, codigo.inventarioItemId);
    codigo.bomHeredadas = await bomItemsRepositorio.heredarCodigos(conexion, [codigo]);
  }
}

// La OC le puso código a líneas de "material nuevo" de la requisición: queda en
// la auditoría de la requisición.
async function auditarCodigosNuevos(pool, requisicionId, ordenId, codigosNuevos, usuarioId) {
  if (codigosNuevos.length === 0) return;
  for (const linea of codigosNuevos.flatMap((c) => c.bomHeredadas || [])) {
    await auditoria.registrar(pool, {
      tabla: "bom_items",
      registroId: linea.id,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: { inventario_item_id: null },
      datosNuevos: { inventario_item_id: linea.inventario_item_id, orden_compra_id: ordenId },
    });
  }
  await auditoria.registrar(pool, {
    tabla: "requisiciones",
    registroId: requisicionId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: { items: codigosNuevos.map((c) => ({ id: c.id, inventario_item_id: null })) },
    datosNuevos: {
      orden_compra_id: ordenId,
      items: codigosNuevos.map((c) => ({ id: c.id, inventario_item_id: c.inventarioItemId })),
    },
  });
}

async function crearOrdenCompra(pool, datos, usuarioId) {
  if (!datos.items || datos.items.length === 0) {
    throw new ErrorItemsVacios();
  }
  await exigirProveedor(pool, datos.proveedor_id);

  const { id, requisicion, codigosNuevos } = await enTransaccion(pool, async (conexion) => {
    const bloqueada = await requisicionesRepositorio.bloquear(conexion, datos.requisicion_id);
    if (!bloqueada) {
      throw new ErrorRequisicionNoExiste();
    }
    if (bloqueada.estado === ESTADOS_REQUISICION.CERRADA) {
      throw new ErrorCompraNoCabe(
        `La requisición ${bloqueada.numero_requisicion} está cerrada: no admite más órdenes de compra.`
      );
    }
    const preparado = await prepararLineas(conexion, bloqueada, datos.items);
    // El número se calcula con el pool, fuera de la transacción: dentro, cada
    // reintento vería la misma foto de la base y repetiría el número ya usado.
    const nuevaId = await insertarConCodigoUnico(
      "uq_ordenes_compra_numero",
      () => generarNumeroOC(pool),
      (numero) =>
        ordenesCompraRepositorio.crear(conexion, {
          numero_oc: numero,
          requisicion_id: bloqueada.id,
          proveedor_id: datos.proveedor_id,
          estado: ESTADOS.PTE_APROBAR,
          created_by: usuarioId,
        })
    );
    await ordenCompraItemsRepositorio.insertarMuchos(conexion, nuevaId, preparado.lineas);
    await fijarCodigosNuevos(conexion, preparado.codigosNuevos);
    return { id: nuevaId, requisicion: bloqueada, codigosNuevos: preparado.codigosNuevos };
  });

  const orden = await obtenerConItems(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: orden,
  });
  await auditarCodigosNuevos(pool, requisicion.id, id, codigosNuevos, usuarioId);

  // Marca las actividades ligadas a este documento (requisitosDeFase.js).
  if (requisicion.proyecto_id) {
    await proyectoActividades.sincronizarConDocumentos(pool, requisicion.proyecto_id, usuarioId);
  }

  return orden;
}

// Página de la lista con búsqueda y filtro; devuelve { filas, total }.
async function listarOrdenesCompra(pool, { pagina, tamanoPagina, q, estado }) {
  return ordenesCompraRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    estado,
  });
}

// OC aprobadas con líneas por recibir (pestaña "Por recibir" de Almacén).
async function listarPorRecibir(pool, { pagina, tamanoPagina, q }) {
  return ordenesCompraRepositorio.listarPorRecibir(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
  });
}

/**
 * Aplica la edición dentro de una transacción abierta. Las líneas se actualizan
 * por id (una línea sin id es nueva; la que no viene se quita): conservan su
 * enlace a la requisición y lo recibido. Devuelve { anterior, actualizada,
 * codigosNuevos }.
 * opciones.comoVersion: una nueva versión corrige la OC en cualquier estado
 * (la edición normal solo se permite pendiente de aprobar).
 */
async function actualizarEnConexion(conexion, id, datos, opciones = {}) {
  const anterior = await obtenerConItems(conexion, id);
  if (!opciones.comoVersion && anterior.estado !== ESTADOS.PTE_APROBAR) {
    throw new ErrorOrdenCompraNoEditable();
  }
  if (datos.proveedor_id) {
    await exigirProveedor(conexion, datos.proveedor_id);
  }

  const { items, ...cabecera } = datos;
  let codigosNuevos = [];
  if (items) {
    if (items.length === 0) {
      throw new ErrorItemsVacios();
    }
    // Orden de bloqueo: requisición y luego OC (la recepción solo bloquea la OC).
    const requisicion = await requisicionesRepositorio.bloquear(conexion, anterior.requisicion_id);
    if (!requisicion) {
      throw new ErrorRequisicionNoExiste();
    }
    await ordenesCompraRepositorio.bloquear(conexion, id);
    const vigentes = await ordenCompraItemsRepositorio.listarPorOrden(conexion, id);
    const preparado = await prepararLineas(conexion, requisicion, items, {
      ordenId: id,
      anteriores: vigentes,
    });
    exigirRecibidoIntacto(vigentes, preparado.lineas);
    const conservadas = new Set(preparado.lineas.filter((l) => l.id).map((l) => l.id));
    await ordenCompraItemsRepositorio.eliminarLineas(
      conexion,
      vigentes.filter((l) => !conservadas.has(l.id)).map((l) => l.id)
    );
    for (const linea of preparado.lineas.filter((l) => l.id)) {
      await ordenCompraItemsRepositorio.actualizarLinea(conexion, linea.id, linea);
    }
    await ordenCompraItemsRepositorio.insertarMuchos(
      conexion,
      id,
      preparado.lineas.filter((l) => !l.id)
    );
    await fijarCodigosNuevos(conexion, preparado.codigosNuevos);
    codigosNuevos = preparado.codigosNuevos;
  }
  if (Object.keys(cabecera).length > 0) {
    await ordenesCompraRepositorio.actualizar(conexion, id, cabecera);
  }

  return { anterior, actualizada: await obtenerConItems(conexion, id), codigosNuevos };
}

async function actualizarOrdenCompra(pool, id, datos, usuarioId) {
  const { anterior, actualizada, codigosNuevos } = await enTransaccion(pool, (conexion) =>
    actualizarEnConexion(conexion, id, datos)
  );
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });
  await auditarCodigosNuevos(pool, anterior.requisicion_id, id, codigosNuevos, usuarioId);
  return actualizada;
}

// Permiso que exige pagar o contabilizar (matriz en dominio/permisos.js). Aprobar la exige el
// nivel de aprobación de su total (Fase 7c, servicios/nivelesAprobacion.js).
const PERMISO_POR_DESTINO = {
  [ESTADOS.PAGA]: "pagar_oc",
  [ESTADOS.CONTABILIZADA]: "pagar_oc",
};

async function cambiarEstadoOrdenCompra(pool, id, estadoDestino, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  transicionar(anterior.estado, estadoDestino);

  if (estadoDestino === ESTADOS.APROBADA_PTE_PAGO) {
    await nivelesAprobacion.exigirAprobadorDeOrden(pool, anterior, usuarioId);
  }
  const permiso = PERMISO_POR_DESTINO[estadoDestino];
  if (permiso) await exigirPermiso(pool, usuarioId, permiso);

  const opciones =
    estadoDestino === ESTADOS.APROBADA_PTE_PAGO
      ? { aprobadoPor: usuarioId, aprobadoEn: new Date() }
      : {};
  await ordenesCompraRepositorio.actualizarEstado(pool, id, estadoDestino, opciones);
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

async function eliminarOrdenCompra(pool, id, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  if (anterior.estado !== ESTADOS.PTE_APROBAR) {
    throw new ErrorEliminacionBloqueada(
      `La orden de compra ${anterior.numero_oc} ya fue aprobada: no se puede eliminar. Para corregirla, crea una nueva versión.`,
      { estado: anterior.estado }
    );
  }
  // Una nueva versión puede devolverla a "pendiente de aprobar" con algo ya recibido.
  const recepciones = await recepcionesRepositorio.contarPorOrden(pool, id);
  if (recepciones > 0) {
    throw new ErrorEliminacionBloqueada(
      `La orden de compra ${anterior.numero_oc} ya tiene recepciones en almacén: no se puede eliminar.`,
      { recepciones }
    );
  }
  await ordenesCompraRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

// Nueva versión de una OC. Si estaba aprobada (pendiente de pago) y cambian
// sus ítems o el proveedor, vuelve a "pendiente de aprobar": la aprobación se
// dio sobre otros valores. Si ya se pagó, conserva su estado.
async function crearVersionOrdenCompra(pool, id, { motivo, ...datos }, usuarioId) {
  await exigirPermiso(pool, usuarioId, "versionar_oc");
  let codigos = { requisicionId: null, codigosNuevos: [] };
  await versiones.crearNuevaVersion(pool, {
    tabla: TABLA,
    registroId: id,
    motivo,
    usuarioId,
    obtener: (conexion) => obtenerConItems(conexion, id),
    actualizar: async (conexion, anterior) => {
      const hecho = await actualizarEnConexion(conexion, id, datos, { comoVersion: true });
      await auditoria.registrar(conexion, {
        tabla: TABLA,
        registroId: id,
        accion: "actualizar",
        usuarioId,
        datosAnteriores: hecho.anterior,
        datosNuevos: hecho.actualizada,
      });
      codigos = { requisicionId: anterior.requisicion_id, codigosNuevos: hecho.codigosNuevos };
      const cambiaValor =
        Boolean(datos.items) ||
        (datos.proveedor_id && datos.proveedor_id !== anterior.proveedor_id);
      if (anterior.estado === ESTADOS.APROBADA_PTE_PAGO && cambiaValor) {
        await ordenesCompraRepositorio.actualizar(conexion, id, {
          estado: ESTADOS.PTE_APROBAR,
          aprobado_por: null,
          aprobado_en: null,
        });
      }
    },
  });
  await auditarCodigosNuevos(pool, codigos.requisicionId, id, codigos.codigosNuevos, usuarioId);
  return obtenerConItems(pool, id);
}

module.exports = {
  crearOrdenCompra,
  crearVersionOrdenCompra,
  obtenerConItems,
  obtenerDetalle,
  listarOrdenesCompra,
  listarPorRecibir,
  actualizarOrdenCompra,
  cambiarEstadoOrdenCompra,
  eliminarOrdenCompra,
};
