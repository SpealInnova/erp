const centrosCostoRepositorio = require("../repositorios/centrosCostoRepositorio");
const auditoria = require("./auditoria");
const { exigirPermiso } = require("./autorizacion");
const {
  ErrorCompraIncompleta,
  ErrorCompraNoCabe,
  ErrorCentroCostoNoEncontrado,
} = require("../dominio/erroresCompras");
const { indiceDuplicado } = require("./codigoUnico");

/* Centros de costo (Fase 7c, fila 5.2): los de las requisiciones que no son de un proyecto
   y de sus salidas del almacén. Los administra el Director Administrativo y Financiero
   (gestionar_centros_costo); no se eliminan, se desactivan. Los consulta cualquiera con
   sesión. */

const TABLA = "centros_costo";
const PERMISO = "gestionar_centros_costo";

function listar(pool, { activos = false } = {}) {
  return centrosCostoRepositorio.listar(pool, { soloActivos: activos });
}

async function obtener(pool, id) {
  const centro = await centrosCostoRepositorio.obtenerPorId(pool, id);
  if (!centro) throw new ErrorCentroCostoNoEncontrado();
  return centro;
}

// El centro de costo de una requisición: existe y está activo (400).
async function exigirActivo(pool, id) {
  const centro = await centrosCostoRepositorio.obtenerPorId(pool, id);
  if (!centro || !centro.activo) {
    throw new ErrorCompraIncompleta("El centro de costo no existe o está inactivo.");
  }
  return centro;
}

async function exigirCodigoLibre(pool, codigo, id = null) {
  const existente = await centrosCostoRepositorio.buscarPorCodigo(pool, codigo);
  if (existente && existente.id !== id) {
    throw new ErrorCompraNoCabe(
      `Ya existe el centro de costo ${existente.codigo} (${existente.nombre}).`
    );
  }
}

async function conCodigoUnico(accion, codigo) {
  try {
    return await accion();
  } catch (error) {
    if (indiceDuplicado(error) === "uq_centros_costo_codigo") {
      throw new ErrorCompraNoCabe(`Ya existe el centro de costo ${codigo}.`);
    }
    throw error;
  }
}

async function crear(pool, datos, usuarioId) {
  await exigirPermiso(pool, usuarioId, PERMISO);
  await exigirCodigoLibre(pool, datos.codigo);
  const id = await conCodigoUnico(
    () => centrosCostoRepositorio.crear(pool, { ...datos, created_by: usuarioId }),
    datos.codigo
  );
  const centro = await obtener(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: centro,
  });
  return centro;
}

async function actualizar(pool, id, datos, usuarioId) {
  await exigirPermiso(pool, usuarioId, PERMISO);
  const anterior = await obtener(pool, id);
  if (datos.codigo !== undefined) await exigirCodigoLibre(pool, datos.codigo, id);
  await conCodigoUnico(
    () => centrosCostoRepositorio.actualizar(pool, id, { ...datos, updated_by: usuarioId }),
    datos.codigo
  );
  const centro = await obtener(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: centro,
  });
  return centro;
}

module.exports = {
  listar,
  obtener,
  exigirActivo,
  crear,
  actualizar,
};
