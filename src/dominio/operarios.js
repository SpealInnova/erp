// Operarios técnicos (Fase 8a, decisiones del usuario del 2026-12-28): ejecutan las
// tareas de producción que se les asignan en cada etapa del proyecto. Solo ven su
// módulo; el servidor les niega todo lo demás (precios, clientes, costos, compras).
const { CARGOS } = require("./catalogoCargos");
const { normalizarCargo } = require("./permisos");

const CARGOS_OPERARIOS = ["Operario de Planta", "Técnico Mantenimiento y Ensamble"];

for (const cargo of CARGOS_OPERARIOS) {
  if (!CARGOS.includes(cargo)) {
    throw new Error(`Operarios: el cargo "${cargo}" no está en el catálogo`);
  }
}

// Rol en el sistema de los operarios que crean Calidad y el Director de Operaciones.
const ROL_OPERARIO = "operario";

const NORMALIZADOS = CARGOS_OPERARIOS.map(normalizarCargo);

function esOperario(usuario) {
  return Boolean(usuario) && NORMALIZADOS.includes(normalizarCargo(usuario.cargo));
}

// Lo único que un operario puede pedir al servidor. Todo lo demás responde 403.
// "prefijo" cubre la ruta y lo que cuelga de ella (/produccion/mis-tareas/12/...); "patron", una
// expresión que debe cubrir la ruta completa.
const RUTAS_OPERARIO = [
  { metodo: "GET", exacta: "/auth/perfil" },
  { prefijo: "/notificaciones" },
  { prefijo: "/produccion/mis-tareas" },
  { metodo: "GET", exacta: "/produccion/mi-semana" },
  // Fase 8a-3: "No disponible" (sus ausencias, el soporte y anularla).
  { prefijo: "/produccion/mis-ausencias" },
  // Mensajes de difusión (2026-12-30): los suyos por ver y su "Entendido".
  { metodo: "GET", exacta: "/difusiones/pendientes" },
  { metodo: "POST", patron: /^\/difusiones\/\d+\/entendido$/ },
];

function rutaPermitidaAOperario(metodo, ruta) {
  const limpia =
    String(ruta || "")
      .split("?")[0]
      .replace(/\/+$/, "") || "/";
  return RUTAS_OPERARIO.some((r) => {
    if (r.metodo && r.metodo !== metodo) return false;
    if (r.exacta) return limpia === r.exacta;
    if (r.patron) return r.patron.test(limpia);
    return limpia === r.prefijo || limpia.startsWith(`${r.prefijo}/`);
  });
}

// El login acepta el correo o el documento de identidad. Con "@" es un correo; si no,
// es el documento sin puntos, espacios ni guiones (1.023.456-7 → 10234567).
function normalizarDocumento(texto) {
  return String(texto || "")
    .replace(/[\s.-]/g, "")
    .toUpperCase();
}

function identificadorDeLogin(texto) {
  const valor = String(texto || "").trim();
  if (valor.includes("@")) return { tipo: "correo", valor };
  return { tipo: "documento", valor: normalizarDocumento(valor) };
}

module.exports = {
  CARGOS_OPERARIOS,
  ROL_OPERARIO,
  esOperario,
  RUTAS_OPERARIO,
  rutaPermitidaAOperario,
  normalizarDocumento,
  identificadorDeLogin,
};
