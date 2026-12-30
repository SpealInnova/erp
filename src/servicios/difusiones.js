const difusionesRepositorio = require("../repositorios/difusionesRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const correo = require("./correo");
const { enTransaccion } = require("./transaccion");
const { exigirPermiso } = require("./autorizacion");
const dominio = require("../dominio/difusiones");
const { esOperario } = require("../dominio/operarios");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const {
  ErrorDifusionNoEncontrada,
  ErrorDatosDifusion,
  ErrorDifusionRetirada,
} = require("../dominio/erroresDifusiones");

/* Mensajes de difusión (decisiones del usuario del 2026-12-30; reglas en dominio/difusiones.js).
   - Enviar: Calidad, Gerencia y los Directores (enviar_difusiones). Los destinatarios se fijan
     al enviar, en la misma transacción. Si quien envía lo pide, también van por correo (sin
     bloquear: un correo que falla no detiene el envío).
   - Cada destinatario los ve en una ventana que bloquea hasta "Entendido" (GET /pendientes y
     POST /:id/entendido, también desde la página del operario).
   - Constancia y retiro: el Jefe SIG y Gerencia, de todos; quien envía, de los suyos. */

const TABLA = "difusiones";
const TABLA_DESTINATARIOS = "difusion_destinatarios";

// Los cargos con usuarios activos (sin contar a quien envía) y cuántos tiene cada uno: con eso
// el formulario dice "Le llegará a N personas" antes de enviar.
async function cargosDisponibles(pool, usuarioId) {
  await exigirPermiso(pool, usuarioId, dominio.PERMISO_DIFUSIONES);
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  const porCargo = new Map();
  let total = 0;
  for (const u of usuarios) {
    if (!dominio.esDestinatario(u, { destino: "todos" }, usuarioId)) continue;
    total += 1;
    const [cargo] = dominio.cargosDelCatalogo([u.cargo]) || [];
    if (!cargo) continue;
    porCargo.set(cargo, (porCargo.get(cargo) || 0) + 1);
  }
  const cargos = [...porCargo.entries()]
    .map(([cargo, usuariosDelCargo]) => ({ cargo, usuarios: usuariosDelCargo }))
    .sort((a, b) => a.cargo.localeCompare(b.cargo, "es"));
  return { cargos, total };
}

async function destinatariosDe(pool, datos, remitenteId) {
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  return usuarios.filter((u) => dominio.esDestinatario(u, datos, remitenteId)).map((u) => u.id);
}

function enlaceDe(usuario) {
  return `${process.env.APP_URL || ""}${esOperario(usuario) ? "/operario" : "/inicio"}`;
}

// Uno por uno y sin bloquear al que envía: un correo que falla solo queda en el log.
async function enviarCorreos(pool, difusion) {
  const destinatarios = await difusionesRepositorio.listarDestinatarios(pool, difusion.id);
  for (const d of destinatarios) {
    try {
      const usuario = await usuariosRepositorio.buscarPorId(pool, d.usuario_id);
      if (!usuario || !usuario.correo) continue;
      await correo.enviarCorreo({
        destinatario: usuario.correo,
        asunto: `SPEAL — Mensaje de difusión: ${difusion.titulo}`,
        textoPlano:
          `Hola ${usuario.nombre},\n\n` +
          `${difusion.enviado_por_nombre}${difusion.enviado_por_cargo ? ` (${difusion.enviado_por_cargo})` : ""} ` +
          `envió este mensaje:\n\n${difusion.titulo}\n\n${difusion.mensaje}\n\n` +
          `Al entrar al ERP confirma que lo leíste con «Entendido»: ${enlaceDe(usuario)}`,
      });
    } catch (error) {
      console.error(
        `No se pudo enviar el correo de la difusión ${difusion.id} al usuario ${d.usuario_id}:`,
        error.message
      );
    }
  }
}

async function crear(pool, datos, usuarioId) {
  await exigirPermiso(pool, usuarioId, dominio.PERMISO_DIFUSIONES);
  const problemas = dominio.problemasDifusion(datos);
  if (problemas.length) throw new ErrorDatosDifusion(problemas);
  const limpios = {
    titulo: datos.titulo.trim(),
    mensaje: datos.mensaje.trim(),
    destino: datos.destino,
    cargos: datos.destino === "cargos" ? dominio.cargosDelCatalogo(datos.cargos) : [],
    enviarCorreo: Boolean(datos.enviar_correo),
  };
  const difusion = await enTransaccion(pool, async (conexion) => {
    const destinatarios = await destinatariosDe(conexion, limpios, usuarioId);
    if (!destinatarios.length) {
      throw new ErrorDatosDifusion([
        "Nadie recibiría el mensaje: no hay usuarios activos con esos cargos.",
      ]);
    }
    const id = await difusionesRepositorio.crear(conexion, { ...limpios, creadoPor: usuarioId });
    await difusionesRepositorio.agregarDestinatarios(conexion, id, destinatarios);
    const creada = await difusionesRepositorio.obtenerPorId(conexion, id);
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: id,
      accion: "crear",
      usuarioId,
      datosAnteriores: null,
      datosNuevos: {
        titulo: creada.titulo,
        mensaje: creada.mensaje,
        destino: creada.destino,
        cargos: creada.cargos,
        enviar_correo: creada.enviar_correo,
        destinatarios: creada.destinatarios,
      },
    });
    return creada;
  });
  if (difusion.enviar_correo) {
    enviarCorreos(pool, difusion).catch((error) =>
      console.error(
        `No se pudieron enviar los correos de la difusión ${difusion.id}:`,
        error.message
      )
    );
  }
  return difusion;
}

// Los enviados: el Jefe SIG y Gerencia ven todos; los Directores, los suyos.
async function listar(pool, usuarioId) {
  const usuario = await exigirPermiso(pool, usuarioId, dominio.PERMISO_DIFUSIONES);
  const difusiones = await difusionesRepositorio.listar(pool, {
    creadoPor: dominio.veTodas(usuario) ? null : usuarioId,
  });
  return { difusiones, ve_todas: dominio.veTodas(usuario) };
}

async function exigirConstancia(conexion, id, usuarioId) {
  const usuario = await exigirPermiso(conexion, usuarioId, dominio.PERMISO_DIFUSIONES);
  const difusion = await difusionesRepositorio.obtenerPorId(conexion, id);
  if (!difusion) throw new ErrorDifusionNoEncontrada();
  if (!dominio.puedeVerConstancia(usuario, difusion)) {
    throw new ErrorSinPermiso(
      "La constancia de este mensaje la ven quien lo envió, Calidad (Jefe SIG) y Gerencia."
    );
  }
  return difusion;
}

async function obtenerConstancia(pool, id, usuarioId) {
  const difusion = await exigirConstancia(pool, id, usuarioId);
  const destinatarios = await difusionesRepositorio.listarDestinatarios(pool, id);
  return {
    difusion,
    destinatarios: destinatarios.map((d) => ({
      usuario_id: d.usuario_id,
      nombre: d.nombre,
      cargo: d.cargo,
      entendido_en: d.entendido_en,
    })),
  };
}

async function retirar(pool, id, { motivo }, usuarioId) {
  const texto = String(motivo || "").trim();
  if (!texto) throw new ErrorDatosDifusion(["Escribe por qué se retira el mensaje."]);
  if (texto.length > dominio.LARGO_MOTIVO) {
    throw new ErrorDatosDifusion([
      `El motivo no puede pasar de ${dominio.LARGO_MOTIVO} caracteres.`,
    ]);
  }
  // Sin bloqueo: el UPDATE solo cambia un mensaje vigente; si otra persona lo retiró antes, 409.
  return enTransaccion(pool, async (conexion) => {
    const anterior = await exigirConstancia(conexion, id, usuarioId);
    if (anterior.estado !== "vigente") throw new ErrorDifusionRetirada();
    const cambiadas = await difusionesRepositorio.retirar(conexion, id, {
      motivo: texto,
      usuarioId,
    });
    if (!cambiadas) throw new ErrorDifusionRetirada();
    const difusion = await difusionesRepositorio.obtenerPorId(conexion, id);
    await auditoria.registrar(conexion, {
      tabla: TABLA,
      registroId: id,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: { estado: anterior.estado },
      datosNuevos: {
        estado: difusion.estado,
        motivo_retiro: difusion.motivo_retiro,
        retirada_en: difusion.retirada_en,
      },
    });
    return difusion;
  });
}

// Lo que el usuario tiene por ver (cualquiera con sesión, también el operario).
async function pendientes(pool, usuarioId) {
  const filas = await difusionesRepositorio.listarPendientesDe(pool, usuarioId);
  return filas.map((f) => ({
    id: f.id,
    titulo: f.titulo,
    mensaje: f.mensaje,
    enviado_en: f.created_at,
    enviado_por: { nombre: f.enviado_por_nombre, cargo: f.enviado_por_cargo },
  }));
}

// "Entendido": solo un destinatario, una sola vez (repetirlo no cambia la hora). En el celular
// llega la hora en que lo pulsó (registrado_en), acotada entre el envío y ahora.
async function marcarEntendido(pool, id, usuarioId, { registrado_en: registradoEn } = {}) {
  return enTransaccion(pool, async (conexion) => {
    const destinatario = await difusionesRepositorio.obtenerDestinatario(conexion, id, usuarioId);
    const difusion = destinatario && (await difusionesRepositorio.obtenerPorId(conexion, id));
    if (!destinatario || !difusion) throw new ErrorDifusionNoEncontrada();
    if (destinatario.entendido_en) {
      return { entendido_en: destinatario.entendido_en, ya_estaba: true };
    }
    const hora = dominio.horaEntendido(registradoEn, { enviadoEn: difusion.created_at });
    const cambiadas = await difusionesRepositorio.marcarEntendido(conexion, destinatario.id, hora);
    const actual = await difusionesRepositorio.obtenerDestinatario(conexion, id, usuarioId);
    if (cambiadas) {
      await auditoria.registrar(conexion, {
        tabla: TABLA_DESTINATARIOS,
        registroId: destinatario.id,
        accion: "actualizar",
        usuarioId,
        datosAnteriores: { entendido_en: null },
        datosNuevos: {
          difusion_id: Number(id),
          usuario_id: usuarioId,
          entendido_en: actual.entendido_en,
        },
      });
    }
    return { entendido_en: actual.entendido_en, ya_estaba: !cambiadas };
  });
}

module.exports = {
  cargosDisponibles,
  crear,
  listar,
  obtenerConstancia,
  retirar,
  pendientes,
  marcarEntendido,
  enviarCorreos,
};
