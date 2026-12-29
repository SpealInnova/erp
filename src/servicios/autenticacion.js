const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const { estaBloqueado, calcularTrasIntentoFallido } = require("../dominio/politicaBloqueo");
const { identificadorDeLogin, esOperario } = require("../dominio/operarios");
const {
  ErrorCredencialesInvalidas,
  ErrorUsuarioInactivo,
  ErrorUsuarioBloqueado,
} = require("../dominio/erroresAuth");

const JWT_EXPIRA_EN = "8h";

// Se entra con el correo o con el documento de identidad (Fase 8a). El error es el
// mismo en los dos casos: no dice si el usuario existe.
async function buscarUsuarioDeLogin(pool, texto) {
  const { tipo, valor } = identificadorDeLogin(texto);
  if (!valor) return null;
  return tipo === "correo"
    ? usuariosRepositorio.buscarPorCorreo(pool, valor)
    : usuariosRepositorio.buscarPorDocumento(pool, valor);
}

async function iniciarSesion(pool, { usuario: identificador, correo, password }) {
  const usuario = await buscarUsuarioDeLogin(pool, identificador ?? correo);
  if (!usuario) {
    throw new ErrorCredencialesInvalidas();
  }
  if (!usuario.activo) {
    throw new ErrorUsuarioInactivo();
  }
  if (estaBloqueado(usuario)) {
    throw new ErrorUsuarioBloqueado(usuario.bloqueado_hasta);
  }

  const passwordValido = await bcrypt.compare(password, usuario.password_hash);
  if (!passwordValido) {
    const { intentos, bloqueadoHasta } = calcularTrasIntentoFallido(usuario.intentos_fallidos);
    await usuariosRepositorio.registrarIntentoFallido(pool, usuario.id, intentos, bloqueadoHasta);
    if (bloqueadoHasta) {
      throw new ErrorUsuarioBloqueado(bloqueadoHasta);
    }
    throw new ErrorCredencialesInvalidas();
  }

  await usuariosRepositorio.restablecerIntentosFallidos(pool, usuario.id);

  const token = jwt.sign(
    { id: usuario.id, correo: usuario.correo, rol: usuario.rol },
    process.env.JWT_SECRET,
    { expiresIn: JWT_EXPIRA_EN }
  );

  return {
    token,
    usuario: {
      id: usuario.id,
      nombre: usuario.nombre,
      correo: usuario.correo,
      rol: usuario.rol,
      // Fase 8a: el operario entra a su página (/operario).
      operario: esOperario(usuario),
    },
  };
}

module.exports = { iniciarSesion };
