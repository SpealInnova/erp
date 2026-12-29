// Usuarios operarios (Fase 8a): los crean, editan y desactivan la líder de Calidad y el
// Director de Operaciones (permiso gestionar_operarios). Solo usuarios con cargo de
// operario: los demás siguen siendo del rol admin (rutas/usuariosRutas.js).
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const recuperacionPassword = require("./recuperacionPassword");
const { exigirPermiso } = require("./autorizacion");
const { quitarPassword } = require("./usuarios");
const { olvidarUsuario } = require("../middlewares/restringirPerfil");
const {
  CARGOS_OPERARIOS,
  ROL_OPERARIO,
  esOperario,
  normalizarDocumento,
} = require("../dominio/operarios");
const {
  ErrorCorreoDuplicado,
  ErrorCedulaDuplicada,
  ErrorUsuarioNoEncontrado,
  ErrorUsuarioDesactivado,
} = require("../dominio/erroresUsuarios");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");

const TABLA = "usuarios";

async function exigirDatosUnicos(pool, { correo, cedula }, exceptoId = 0) {
  if (correo) {
    const existente = await usuariosRepositorio.buscarPorCorreo(pool, correo);
    if (existente && existente.id !== exceptoId) throw new ErrorCorreoDuplicado();
  }
  if (cedula && (await usuariosRepositorio.contarPorDocumento(pool, cedula, exceptoId)) > 0) {
    throw new ErrorCedulaDuplicada();
  }
}

async function obtenerOperario(pool, id) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, id);
  if (!usuario) throw new ErrorUsuarioNoEncontrado();
  if (!esOperario(usuario)) {
    throw new ErrorSinPermiso("Desde Producción solo se administran usuarios operarios.");
  }
  return usuario;
}

// Si el correo no sale (sin conexión con Gmail), el usuario queda creado y se avisa
// para usar «Reenviar enlace».
async function intentarBienvenida(pool, usuario) {
  try {
    await recuperacionPassword.enviarBienvenida(pool, usuario);
    return true;
  } catch (error) {
    console.error("No se pudo enviar el correo de bienvenida:", error.message);
    return false;
  }
}

async function listarOperarios(pool, usuarioId) {
  await exigirPermiso(pool, usuarioId, "gestionar_operarios");
  return usuariosRepositorio.listarPorCargos(pool, CARGOS_OPERARIOS);
}

async function crearOperario(pool, datos, usuarioId) {
  await exigirPermiso(pool, usuarioId, "gestionar_operarios");
  const cedula = normalizarDocumento(datos.cedula);
  await exigirDatosUnicos(pool, { correo: datos.correo, cedula });

  // Nadie conoce esta contraseña: la persona crea la suya con el enlace del correo.
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
  const id = await usuariosRepositorio.crear(pool, {
    nombre: datos.nombre,
    correo: datos.correo,
    cedula,
    password_hash: passwordHash,
    rol: ROL_OPERARIO,
    cargo: datos.cargo,
  });
  const usuario = await usuariosRepositorio.buscarPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: quitarPassword(usuario),
  });
  const enlaceEnviado = await intentarBienvenida(pool, usuario);
  return { operario: quitarPassword(usuario), enlace_enviado: enlaceEnviado };
}

async function actualizarOperario(pool, id, datos, usuarioId) {
  await exigirPermiso(pool, usuarioId, "gestionar_operarios");
  const anterior = await obtenerOperario(pool, id);
  const cambios = { ...datos };
  if (cambios.cedula !== undefined) cambios.cedula = normalizarDocumento(cambios.cedula);
  if (cambios.activo !== undefined) cambios.activo = cambios.activo ? 1 : 0;
  await exigirDatosUnicos(pool, { correo: cambios.correo, cedula: cambios.cedula }, id);

  await usuariosRepositorio.actualizar(pool, id, cambios);
  olvidarUsuario(id);
  const actualizado = await usuariosRepositorio.buscarPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: quitarPassword(anterior),
    datosNuevos: quitarPassword(actualizado),
  });
  return quitarPassword(actualizado);
}

async function reenviarEnlace(pool, id, usuarioId) {
  await exigirPermiso(pool, usuarioId, "gestionar_operarios");
  const usuario = await obtenerOperario(pool, id);
  if (!usuario.activo) throw new ErrorUsuarioDesactivado();
  return { enlace_enviado: await intentarBienvenida(pool, usuario) };
}

module.exports = { listarOperarios, crearOperario, actualizarOperario, reenviarEnlace };
