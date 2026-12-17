const nivelesRepositorio = require("../repositorios/nivelesAprobacionRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const { exigirPermiso, exigirOtroAprobador } = require("./autorizacion");
const {
  DOCUMENTOS,
  PERMISO_CONFIGURAR,
  nivelPara,
  nivelCotizacion,
  motivosNivel,
  puedeAprobar,
  validarNivel,
  exigirQuitable,
} = require("../dominio/nivelesAprobacion");
const { resumenCotizacion } = require("../dominio/margenCotizacion");
const { esSuperusuario } = require("../dominio/permisos");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const { ErrorNivelNoEncontrado } = require("../dominio/erroresCompras");

/* Niveles de aprobación por monto (Fase 7c): las reglas son de dominio/nivelesAprobacion.js.
   Los consulta cualquiera con sesión; los configuran solo el admin y el Gerente General. */

const TABLA = "niveles_aprobacion";

const pesos = (valor) => `$${Number(valor).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;

function listar(pool, documento = DOCUMENTOS.ORDEN_COMPRA) {
  return nivelesRepositorio.listar(pool, documento);
}

async function obtener(pool, id) {
  const nivel = await nivelesRepositorio.obtenerPorId(pool, id);
  if (!nivel) throw new ErrorNivelNoEncontrado();
  return nivel;
}

async function crear(pool, { documento = DOCUMENTOS.ORDEN_COMPRA, ...datos }, usuarioId) {
  await exigirPermiso(pool, usuarioId, PERMISO_CONFIGURAR);
  const valido = validarNivel(await listar(pool, documento), datos, documento);
  const id = await nivelesRepositorio.crear(pool, { ...valido, documento, created_by: usuarioId });
  const nivel = await obtener(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: nivel,
  });
  return nivel;
}

async function actualizar(pool, id, datos, usuarioId) {
  await exigirPermiso(pool, usuarioId, PERMISO_CONFIGURAR);
  const anterior = await obtener(pool, id);
  // Un límite enviado como null se quita; uno que no se envía se conserva.
  const limite = (campo) => (campo in datos ? datos[campo] : anterior[campo]);
  const valido = validarNivel(
    await listar(pool, anterior.documento),
    {
      id,
      monto_desde: datos.monto_desde ?? anterior.monto_desde,
      cargo: datos.cargo ?? anterior.cargo,
      descuento_desde: limite("descuento_desde"),
      margen_hasta: limite("margen_hasta"),
    },
    anterior.documento
  );
  await nivelesRepositorio.actualizar(pool, id, { ...valido, updated_by: usuarioId });
  const nivel = await obtener(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: nivel,
  });
  return nivel;
}

async function eliminar(pool, id, usuarioId) {
  await exigirPermiso(pool, usuarioId, PERMISO_CONFIGURAR);
  const anterior = await obtener(pool, id);
  exigirQuitable(anterior);
  await nivelesRepositorio.softDelete(pool, id, usuarioId);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

// Quién aprueba una OC (orden con sus totales) y si este usuario puede hacerlo:
// { nivel, total, puede_aprobar }. Lo usan la OC, la lista de pendientes y los tableros.
function aprobacionOrden(niveles, orden, usuario) {
  const total = Number(orden.totales ? orden.totales.total : orden.total) || 0;
  const nivel = nivelPara(niveles, total);
  const propia = Boolean(usuario) && orden.created_by === usuario.id && !esSuperusuario(usuario);
  return {
    nivel: nivel && { id: nivel.id, monto_desde: nivel.monto_desde, cargo: nivel.cargo },
    total,
    puede_aprobar: puedeAprobar(usuario, nivel) && !propia,
  };
}

// Aprobar una OC: el cargo de su nivel (o un superusuario), otra persona que quien la creó.
// Devuelve el usuario.
async function exigirAprobadorDeOrden(pool, orden, usuarioId) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const total = Number(orden.totales.total) || 0;
  const nivel = nivelPara(await listar(pool, DOCUMENTOS.ORDEN_COMPRA), total);
  if (!puedeAprobar(usuario, nivel)) {
    const quien = nivel
      ? `${nivel.cargo} (nivel desde ${pesos(nivel.monto_desde)})`
      : "el Gerente General";
    throw new ErrorSinPermiso(
      `La orden de compra ${orden.numero_oc} (${pesos(total)} con IVA) la aprueba ${quien} o el Gerente General.`
    );
  }
  exigirOtroAprobador(usuario, orden.created_by);
  return usuario;
}

const resumenDe = (cotizacion) => cotizacion.resumen || resumenCotizacion(cotizacion.items);

// Fase 7d: quién aprueba una cotización (con sus ítems o su resumen) y si este usuario puede
// hacerlo: { nivel, motivos, resumen, puede_aprobar }. Lo usan la cotización, su lista y los
// tableros.
function aprobacionCotizacion(niveles, cotizacion, usuario) {
  const resumen = resumenDe(cotizacion);
  const nivel = nivelCotizacion(niveles, resumen);
  return {
    nivel: nivel && {
      id: nivel.id,
      monto_desde: nivel.monto_desde,
      descuento_desde: nivel.descuento_desde,
      margen_hasta: nivel.margen_hasta,
      cargo: nivel.cargo,
    },
    motivos: motivosNivel(nivel, resumen),
    resumen,
    puede_aprobar: puedeAprobar(usuario, nivel),
  };
}

// Decidir una cotización en aprobación (enviarla o devolverla): el cargo de su nivel o un
// superusuario. Devuelve el usuario.
async function exigirAprobadorDeCotizacion(pool, cotizacion, usuarioId) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const niveles = await listar(pool, DOCUMENTOS.COTIZACION);
  const {
    nivel,
    motivos,
    puede_aprobar: puede,
  } = aprobacionCotizacion(niveles, cotizacion, usuario);
  if (!puede) {
    const porque = motivos.length ? ` (${motivos.join("; ")})` : "";
    const quien = nivel ? `${nivel.cargo}${porque}` : "el Gerente General";
    throw new ErrorSinPermiso(
      `La cotización ${cotizacion.numero_cotizacion} la decide ${quien} o el Gerente General.`
    );
  }
  return usuario;
}

module.exports = {
  listar,
  obtener,
  crear,
  actualizar,
  eliminar,
  aprobacionOrden,
  exigirAprobadorDeOrden,
  aprobacionCotizacion,
  exigirAprobadorDeCotizacion,
};
