// Mensajes de difusión (decisiones del usuario del 2026-12-30). Única fuente de las reglas:
// - Los envían Calidad (Jefe SIG), Gerencia (admin y Gerente General) y los Directores
//   (Administrativo y Financiero; de Operaciones y Producción): permiso enviar_difusiones.
// - Van a "todos" o a uno o varios cargos del catálogo. Los destinatarios se fijan al enviar:
//   usuarios activos con esos cargos, sin quien envía (los operarios también, en su página).
// - A cada destinatario le sale una ventana que bloquea el ERP hasta que pulsa "Entendido".
// - La constancia (quién dio "Entendido" y cuándo, y quién no) la ven el Jefe SIG y Gerencia de
//   todos los mensajes, y quien envía de los suyos. Los mismos pueden retirar un mensaje vigente.
const { CARGOS } = require("./catalogoCargos");
const { esSuperusuario, normalizarCargo, tienePermiso } = require("./permisos");

const PERMISO_DIFUSIONES = "enviar_difusiones";
const CARGO_CALIDAD = "Jefe Sistema Integrado De Gestion";
const LARGO_TITULO = 150;
const LARGO_MENSAJE = 4000;
const LARGO_MOTIVO = 500;
const DESTINOS = { todos: "Todos", cargos: "Cargos elegidos" };
const ESTADOS = { vigente: "Vigente", retirada: "Retirado" };

if (!CARGOS.includes(CARGO_CALIDAD)) {
  throw new Error(`Difusiones: el cargo "${CARGO_CALIDAD}" no está en el catálogo`);
}

const CARGOS_POR_CLAVE = Object.fromEntries(CARGOS.map((c) => [normalizarCargo(c), c]));

function puedeEnviar(usuario) {
  return tienePermiso(usuario, PERMISO_DIFUSIONES);
}

// Calidad y Gerencia ven (y retiran) todos los mensajes; quien envía, los suyos.
function veTodas(usuario) {
  return (
    esSuperusuario(usuario) ||
    (Boolean(usuario) && normalizarCargo(usuario.cargo) === normalizarCargo(CARGO_CALIDAD))
  );
}

function puedeVerConstancia(usuario, difusion) {
  if (!usuario || !difusion || !puedeEnviar(usuario)) return false;
  return veTodas(usuario) || Number(difusion.created_by) === Number(usuario.id);
}

// Los cargos elegidos, con el nombre del catálogo y sin repetir (null si alguno no existe).
function cargosDelCatalogo(cargos) {
  const elegidos = [];
  for (const cargo of cargos || []) {
    const delCatalogo = CARGOS_POR_CLAVE[normalizarCargo(cargo)];
    if (!delCatalogo) return null;
    if (!elegidos.includes(delCatalogo)) elegidos.push(delCatalogo);
  }
  return elegidos;
}

function problemasDifusion(datos) {
  const problemas = [];
  const titulo = String(datos.titulo || "").trim();
  const mensaje = String(datos.mensaje || "").trim();
  if (!titulo) problemas.push("Escribe el título del mensaje.");
  else if (titulo.length > LARGO_TITULO) {
    problemas.push(`El título no puede pasar de ${LARGO_TITULO} caracteres.`);
  }
  if (!mensaje) problemas.push("Escribe el mensaje.");
  else if (mensaje.length > LARGO_MENSAJE) {
    problemas.push(`El mensaje no puede pasar de ${LARGO_MENSAJE} caracteres.`);
  }
  if (!DESTINOS[datos.destino]) problemas.push("Elige a quién le llega: todos o algunos cargos.");
  if (datos.destino === "cargos") {
    const cargos = cargosDelCatalogo(datos.cargos);
    if (cargos === null) problemas.push("Uno de los cargos elegidos no está en el catálogo.");
    else if (!cargos.length) problemas.push("Elige al menos un cargo.");
  }
  return problemas;
}

// ¿Le llega a este usuario? (activo, no es quien envía y, si van por cargos, tiene uno de ellos).
function esDestinatario(usuario, { destino, cargos }, remitenteId) {
  if (!usuario || !usuario.activo || usuario.deleted_at) return false;
  if (Number(usuario.id) === Number(remitenteId)) return false;
  if (destino === "todos") return true;
  const claves = (cargos || []).map(normalizarCargo);
  return claves.includes(normalizarCargo(usuario.cargo));
}

// La hora del "Entendido": la del celular si llegó sin señal, acotada entre el envío del mensaje y
// ahora (ni futura ni anterior al mensaje). Sin hora válida, ahora.
function horaEntendido(registradoEn, { enviadoEn, ahora = new Date() } = {}) {
  const fin = new Date(ahora);
  const hora = registradoEn ? new Date(registradoEn) : fin;
  if (Number.isNaN(hora.getTime()) || hora > fin) return fin;
  const inicio = enviadoEn ? new Date(enviadoEn) : null;
  if (inicio && !Number.isNaN(inicio.getTime()) && hora < inicio) return inicio;
  return hora;
}

module.exports = {
  PERMISO_DIFUSIONES,
  CARGO_CALIDAD,
  LARGO_TITULO,
  LARGO_MENSAJE,
  LARGO_MOTIVO,
  DESTINOS,
  ESTADOS,
  puedeEnviar,
  veTodas,
  puedeVerConstancia,
  cargosDelCatalogo,
  problemasDifusion,
  esDestinatario,
  horaEntendido,
};
