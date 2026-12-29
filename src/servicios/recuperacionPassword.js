const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const correo = require("./correo");
const { ErrorTokenInvalido } = require("../dominio/erroresAuth");

const EXPIRACION_TOKEN_MIN = 30;
// Enlace para que un operario nuevo cree su contraseña (Fase 8a): le da tiempo de
// leer el correo aunque esté en planta o de viaje.
const EXPIRACION_BIENVENIDA_HORAS = 72;

async function solicitarRecuperacion(pool, correoDestino) {
  const usuario = await usuariosRepositorio.buscarPorCorreo(pool, correoDestino);
  if (!usuario) {
    return;
  }

  const token = crypto.randomBytes(32).toString("hex");
  const expira = new Date(Date.now() + EXPIRACION_TOKEN_MIN * 60000);
  await usuariosRepositorio.guardarTokenRecuperacion(pool, usuario.id, token, expira);

  const enlace = `${process.env.APP_URL}/restablecer-password?token=${token}`;
  await correo.enviarCorreo({
    destinatario: usuario.correo,
    asunto: "Recuperación de contraseña — SPEAL Project Control",
    textoPlano: `Hola ${usuario.nombre},\n\nSolicitaste restablecer tu contraseña. Este enlace vence en ${EXPIRACION_TOKEN_MIN} minutos:\n${enlace}\n\nSi no fuiste tú, ignora este correo.`,
  });
}

// Correo de bienvenida: el usuario lo crea Producción o Calidad sin escribir una
// contraseña; la persona la crea con este enlace. No lleva el documento de identidad.
async function enviarBienvenida(pool, usuario) {
  const token = crypto.randomBytes(32).toString("hex");
  const expira = new Date(Date.now() + EXPIRACION_BIENVENIDA_HORAS * 3600000);
  await usuariosRepositorio.guardarTokenRecuperacion(pool, usuario.id, token, expira);

  const enlace = `${process.env.APP_URL}/restablecer-password?token=${token}`;
  await correo.enviarCorreo({
    destinatario: usuario.correo,
    asunto: "Bienvenido al ERP de SPEAL: crea tu contraseña",
    textoPlano:
      `Hola ${usuario.nombre},\n\n` +
      "Se creó tu usuario en el ERP de SPEAL para recibir tus tareas de producción, " +
      "registrar tu tiempo, subir fotos y reportar novedades.\n\n" +
      `Crea tu contraseña con este enlace (vence en ${EXPIRACION_BIENVENIDA_HORAS} horas):\n${enlace}\n\n` +
      "Después entra con tu correo o tu documento de identidad y esa contraseña.\n" +
      "Si el enlace vence, pide a Producción o a Calidad que te lo reenvíen.",
  });
}

async function restablecerPassword(pool, { token, nuevaPassword }) {
  const usuario = await usuariosRepositorio.buscarPorTokenRecuperacion(pool, token);
  if (!usuario || !usuario.token_recuperacion_expira) {
    throw new ErrorTokenInvalido();
  }
  if (new Date(usuario.token_recuperacion_expira) < new Date()) {
    throw new ErrorTokenInvalido();
  }

  const passwordHash = await bcrypt.hash(nuevaPassword, 10);
  await usuariosRepositorio.actualizarPassword(pool, usuario.id, passwordHash);
}

module.exports = {
  solicitarRecuperacion,
  enviarBienvenida,
  restablecerPassword,
  EXPIRACION_BIENVENIDA_HORAS,
};
