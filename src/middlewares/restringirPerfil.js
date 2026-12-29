// Antes de las rutas (Fase 8a). Con un token válido lee el usuario de la base:
// - desactivado o borrado: 401, aunque su sesión de 8 horas siga vigente;
// - operario (dominio/operarios.js): solo sus rutas; todo lo demás, 403.
// Sin token o con uno inválido no decide: requireAuth responde el 401 de siempre.
// El usuario se guarda 60 s en memoria; olvidarUsuario() lo borra al cambiarlo.
const jwt = require("jsonwebtoken");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const { esOperario, rutaPermitidaAOperario } = require("../dominio/operarios");

const VIGENCIA_MS = 60 * 1000;
const enMemoria = new Map();

function olvidarUsuario(id) {
  enMemoria.delete(Number(id));
}

async function leerUsuario(pool, id) {
  const ahora = Date.now();
  const guardado = enMemoria.get(id);
  if (guardado && guardado.hasta > ahora) return guardado.usuario;
  const fila = await usuariosRepositorio.buscarPorId(pool, id);
  const usuario = fila ? { activo: Boolean(fila.activo), cargo: fila.cargo } : null;
  enMemoria.set(id, { usuario, hasta: ahora + VIGENCIA_MS });
  return usuario;
}

function crearRestriccionPorPerfil(pool) {
  return async (req, res, next) => {
    const encabezado = req.headers.authorization || "";
    if (!encabezado.startsWith("Bearer ")) return next();
    let datos;
    try {
      datos = jwt.verify(encabezado.slice(7), process.env.JWT_SECRET);
    } catch {
      return next();
    }
    try {
      const usuario = await leerUsuario(pool, Number(datos.id));
      if (!usuario || !usuario.activo) {
        return res.status(401).json({ error: "Usuario inactivo" });
      }
      if (esOperario(usuario) && !rutaPermitidaAOperario(req.method, req.path)) {
        return res
          .status(403)
          .json({ error: "Tu usuario solo tiene acceso a tus tareas de producción." });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { crearRestriccionPorPerfil, olvidarUsuario };
