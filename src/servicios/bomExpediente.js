const bomItemsRepositorio = require("../repositorios/bomItemsRepositorio");
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const cambiosDisenoRepositorio = require("../repositorios/cambiosDisenoRepositorio");
const inventarioItemsRepositorio = require("../repositorios/inventarioItemsRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const bom = require("../dominio/bom");
const { ErrorExpedienteNoEncontrado } = require("../dominio/erroresExpedientesDiseno");
const { ErrorProyectoNoEncontrado } = require("../dominio/erroresProyectos");
const { ErrorCompraIncompleta } = require("../dominio/erroresCompras");
const { ErrorLineaBomNoEncontrada } = require("../dominio/erroresBom");

// Lista de materiales (BOM) del expediente de diseño (Fase 2c). Las reglas viven
// en src/dominio/bom.js.

const TABLA = "bom_items";

const conSaldo = (linea) => ({
  ...linea,
  tipo_linea: bom.tipoLineaBom(linea),
  ...bom.saldoBom(linea),
});

function resumir(lineas) {
  return { lineas: lineas.length, por_pedir: lineas.filter((l) => l.por_pedir > 0).length };
}

async function obtenerExpediente(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) {
    throw new ErrorExpedienteNoEncontrado();
  }
  return expediente;
}

async function obtenerCambio(pool, cambioId) {
  if (!cambioId) return null;
  const cambio = await cambiosDisenoRepositorio.obtenerPorId(pool, cambioId);
  if (!cambio) {
    throw new ErrorCompraIncompleta("El cambio de diseño elegido no existe.");
  }
  return cambio;
}

// Con código, la descripción y la unidad son las del inventario.
async function completarLinea(pool, datos) {
  if (!datos.inventario_item_id) return datos;
  const item = await inventarioItemsRepositorio.obtenerPorId(pool, datos.inventario_item_id);
  if (!item) {
    throw new ErrorCompraIncompleta("El ítem del inventario no existe.");
  }
  return { ...datos, descripcion: item.descripcion, unidad: item.unidad };
}

async function obtenerLineaDelExpediente(pool, expedienteId, lineaId) {
  const linea = await bomItemsRepositorio.obtenerPorId(pool, lineaId);
  if (!linea || Number(linea.expediente_id) !== Number(expedienteId)) {
    throw new ErrorLineaBomNoEncontrada();
  }
  return linea;
}

async function listarBom(pool, expedienteId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const lineas = (await bomItemsRepositorio.listarPorExpediente(pool, expedienteId)).map(conSaldo);
  return {
    expediente: {
      id: expediente.id,
      codigo_expediente: expediente.codigo_expediente,
      estado_liberacion: expediente.estado_liberacion,
      proyecto_id: expediente.proyecto_id,
      liberado: bom.estaLiberado(expediente),
    },
    lineas,
    resumen: resumir(lineas),
  };
}

async function crearLinea(pool, expedienteId, datos, usuarioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const cambioId = bom.cambioParaEditar(expediente, await obtenerCambio(pool, datos.cambio_id));
  const linea = await completarLinea(pool, datos);
  const id = await bomItemsRepositorio.crear(pool, {
    ...linea,
    expediente_id: expediente.id,
    cambio_id: cambioId,
    usuario_id: usuarioId,
  });
  const creada = conSaldo(await bomItemsRepositorio.obtenerPorId(pool, id));
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: creada,
  });
  return creada;
}

// La línea se bloquea antes de leer lo pedido: una requisición que se crea al mismo
// tiempo no deja la cantidad por debajo de lo pedido.
async function actualizarLinea(pool, expedienteId, lineaId, datos, usuarioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const cambioId = bom.cambioParaEditar(expediente, await obtenerCambio(pool, datos.cambio_id));
  const linea = await completarLinea(pool, datos);
  const anterior = await enTransaccion(pool, async (conexion) => {
    await bomItemsRepositorio.bloquear(conexion, [lineaId]);
    const previa = await obtenerLineaDelExpediente(conexion, expedienteId, lineaId);
    bom.exigirNoBajarDePedido(previa, linea.cantidad);
    bom.exigirMismoCodigoSiPedido(previa, linea.inventario_item_id);
    await bomItemsRepositorio.actualizar(conexion, lineaId, {
      ...linea,
      cambio_id: cambioId,
      usuario_id: usuarioId,
    });
    return previa;
  });
  const actualizada = conSaldo(await bomItemsRepositorio.obtenerPorId(pool, lineaId));
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: lineaId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: conSaldo(anterior),
    datosNuevos: actualizada,
  });
  return actualizada;
}

async function eliminarLinea(pool, expedienteId, lineaId, datos, usuarioId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const cambioId = bom.cambioParaEditar(expediente, await obtenerCambio(pool, datos.cambio_id));
  const anterior = await enTransaccion(pool, async (conexion) => {
    await bomItemsRepositorio.bloquear(conexion, [lineaId]);
    const previa = await obtenerLineaDelExpediente(conexion, expedienteId, lineaId);
    bom.exigirSinPedido(previa);
    await bomItemsRepositorio.softDelete(conexion, lineaId, usuarioId);
    return previa;
  });
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: lineaId,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: { ...conSaldo(anterior), cambio_id_eliminacion: cambioId },
    datosNuevos: null,
  });
}

// Lo que el proyecto puede pedir: las líneas de sus expedientes liberados.
async function listarBomDeProyecto(pool, proyectoId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  if (!proyecto) {
    throw new ErrorProyectoNoEncontrado();
  }
  const lineas = (
    await bomItemsRepositorio.listarLiberadasDeProyecto(pool, proyectoId, bom.LIBERADOS)
  ).map(conSaldo);
  return { lineas, resumen: resumir(lineas) };
}

module.exports = {
  listarBom,
  crearLinea,
  actualizarLinea,
  eliminarLinea,
  listarBomDeProyecto,
};
