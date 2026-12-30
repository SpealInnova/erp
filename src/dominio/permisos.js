const { CARGOS } = require("./catalogoCargos");

// Matriz de permisos por cargo (decisión del usuario, 2026-11-13). Vive en el
// código, sin tabla: cambiar quién aprueba requiere un despliegue. Los cargos
// son los textos exactos del catálogo. El rol "admin" y el Gerente General
// tienen todos los permisos.
const ROL_ADMIN = "admin";
const GERENTE_GENERAL = "Gerente General";

const DIR_ADMINISTRATIVO = "Director Administrativo y Financiero";
const DIR_OPERACIONES = "Director de Operaciones y Producción";
const JEFE_PROYECTOS = "Jefe de Proyectos";
const JEFE_SIG = "Jefe Sistema Integrado De Gestion";
const ALMACENISTA = "Coordinador de Almacén / Almacenista";
const AUXILIAR_COMPRAS_ALMACEN = "Auxiliar de compras y almacen";
// Supervisores de los operarios (Fase 8a-2, decisión del usuario del 2026-12-29): ven el panel de
// Producción, asignan, deciden y reciben los avisos de los operarios.
const SUPERVISORES_PRODUCCION = [
  DIR_OPERACIONES,
  "Jefe Produccion de Equipos",
  "Jefe de Produccion e Instalaciones",
  "Jefe de Soporte Tecnico y mantenimiento",
];

const PERMISOS = {
  // Aprobar una OC ya no es un permiso fijo: la aprueba el cargo del nivel de aprobación de su
  // total (tabla niveles_aprobacion, dominio/nivelesAprobacion.js; Fase 7c, 2026-12-16).
  // Configurar los niveles: solo el rol admin y el Gerente General.
  configurar_aprobaciones: [],
  // Crear, renombrar y desactivar centros de costo (Fase 7c, decisión del usuario, 2026-12-16).
  gestionar_centros_costo: [DIR_ADMINISTRATIVO],
  // Aceptar o rechazar lo recibido en cuarentena (Fase 7c, decisión del usuario, 2026-12-16).
  liberar_cuarentena: [JEFE_SIG],
  // Marcar una OC como pagada o contabilizada.
  pagar_oc: [DIR_ADMINISTRATIVO, "Contador General", "Auxiliar contable"],
  // Decidir una cotización en aprobación ya no es un permiso fijo: la decide el cargo de su nivel
  // (niveles_aprobacion con documento "cotizacion": monto, descuento y margen; Fase 7d,
  // 2026-12-17). Arranca con un nivel desde $0 del Gerente Comercial, igual que antes.
  // Liberar un expediente de diseño y aprobar o rechazar cambios de diseño.
  aprobar_diseno: [DIR_OPERACIONES, "Jefe de I+D+i"],
  // Aprobar la configuración del módulo lógico (FO-ID-001, hoja Configuración módulo; Fase 6e,
  // decisión del usuario, 2026-12-12).
  aprobar_modulo_logico: [DIR_OPERACIONES],
  // Aprobar o devolver la finalización de una actividad crítica, y marcar o desmarcar las
  // críticas de un proyecto (Fase 7a, decisión del usuario, 2026-12-15).
  aprobar_actividad_critica: [DIR_OPERACIONES, JEFE_PROYECTOS],
  // Evaluar técnicamente la falla de un reporte de servicio (causa y análisis); solo la causa
  // "diseño" la lleva al expediente (Fase 7b, decisión del usuario, 2026-12-16).
  evaluar_falla: ["Jefe de Soporte Tecnico y mantenimiento", "Jefe de I+D+i"],
  // Cancelar un proyecto o eliminarlo (si no tiene documentos).
  cancelar_proyecto: [DIR_OPERACIONES, JEFE_PROYECTOS],
  // Nuevas versiones de documentos ya emitidos.
  versionar_proyecto: [DIR_OPERACIONES, JEFE_PROYECTOS],
  versionar_cotizacion: ["Gerente Comercial", "Coordinador Comercial"],
  versionar_oc: [DIR_ADMINISTRATIVO, "Coordinador de Compras"],
  // Crear ítems del inventario sin cantidad (el material nuevo de una
  // requisición; decisión del usuario, 2026-12-04, Fase 2b). Almacén también
  // los crea con su permiso de registrar.
  crear_item_inventario: ["Coordinador de Compras"],
  versionar_acta: [DIR_OPERACIONES, JEFE_PROYECTOS, "Jefe de Produccion e Instalaciones", JEFE_SIG],
  versionar_reporte: [DIR_OPERACIONES, "Jefe de Soporte Tecnico y mantenimiento", JEFE_SIG],
  // Tablero gerencial y tiempos de los procesos: solo cargos directivos
  // (decisión del usuario, 2026-11-19). Los demás ven el tablero general.
  ver_tablero_gerencial: [DIR_OPERACIONES, DIR_ADMINISTRATIVO, "Gerente Comercial"],
  // Copias de seguridad (ver el registro y hacer una a mano): solo el rol
  // admin y el Gerente General, que tienen todos los permisos.
  gestionar_copias: [],
  // Auditoría (quién cambió qué y cuándo en todo el ERP): solo el rol admin
  // y el Gerente General (decisión del usuario, 2026-11-24).
  ver_auditoria: [],
  // Almacén (FO-AM-001): crear y editar ítems y registrar entradas, salidas, ajustes,
  // préstamos y devoluciones (decisión del usuario, 2026-12-04). Los demás consultan.
  registrar_inventario: [ALMACENISTA, AUXILIAR_COMPRAS_ALMACEN],
  // El Coordinador de Inventarios de gases, solo con los ítems de gas.
  registrar_inventario_gases: ["Coordinador de Inventarios de gases"],
  // Crear, editar y desactivar los usuarios operarios (cargos de dominio/operarios.js):
  // la líder de Calidad y el Director de Operaciones (Fase 8a, decisión del usuario,
  // 2026-12-28). Los demás usuarios siguen siendo del rol admin.
  gestionar_operarios: [DIR_OPERACIONES, JEFE_SIG],
  // Asignar actividades a operarios en cualquier etapa, reasignarlas y aplazarlas: los 4
  // supervisores (Fase 8a-2; en la 8a, solo el Director de Operaciones). El responsable de cada
  // etapa también asigna, pero solo en la suya (asignacionOperarios.js).
  asignar_operarios: SUPERVISORES_PRODUCCION,
  // Panel de cumplimiento técnico completo, con los indicadores de cada operario: Operaciones
  // (los supervisores) y Calidad; admin y Gerente General (Fase 8a-2, 2026-12-29). El
  // responsable de una etapa ve solo sus etapas, sin indicadores por persona.
  ver_panel_produccion: [...SUPERVISORES_PRODUCCION, JEFE_SIG],
  // Ausencias de los operarios (Fase 8a-3, 2026-12-29): las registran, deciden y anulan los
  // supervisores, SST (Jefe SIG) y Talento Humano. El soporte solo lo ven Talento Humano, SST y el
  // propio operario (dominio/ausencias.js).
  gestionar_ausencias: [...SUPERVISORES_PRODUCCION, JEFE_SIG, "Coordinador de Talento Humano"],
  // Mensajes de difusión (2026-12-30): los envían Calidad (Jefe SIG), Gerencia (admin y Gerente
  // General) y los Directores. La constancia de todos la ven el Jefe SIG y Gerencia; cada
  // Director, la de los suyos (dominio/difusiones.js).
  enviar_difusiones: [JEFE_SIG, DIR_ADMINISTRATIVO, DIR_OPERACIONES],
};

// Un error de digitación en un cargo dejaría el permiso sin nadie: se detecta
// al cargar el módulo (y en las pruebas), no en producción.
for (const [clave, cargos] of Object.entries(PERMISOS)) {
  for (const cargo of cargos) {
    if (!CARGOS.includes(cargo)) {
      throw new Error(`Permiso "${clave}": el cargo "${cargo}" no está en el catálogo`);
    }
  }
}

const CLAVES = Object.keys(PERMISOS);

// Usuarios creados antes del catálogo cerrado pueden tener el cargo con otra
// tilde, mayúsculas o espacios ("Jefe de Producción e Instalaciones"): se
// comparan normalizados para que no pierdan sus permisos por eso.
function normalizarCargo(cargo) {
  return String(cargo || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const CARGOS_NORMALIZADOS = Object.fromEntries(
  Object.entries(PERMISOS).map(([clave, cargos]) => [clave, cargos.map(normalizarCargo)])
);

function esSuperusuario(usuario) {
  return (
    Boolean(usuario) &&
    (usuario.rol === ROL_ADMIN ||
      normalizarCargo(usuario.cargo) === normalizarCargo(GERENTE_GENERAL))
  );
}

function tienePermiso(usuario, clave) {
  if (!PERMISOS[clave]) {
    throw new Error(`Permiso desconocido: ${clave}`);
  }
  if (!usuario || !usuario.activo) {
    return false;
  }
  return (
    esSuperusuario(usuario) || CARGOS_NORMALIZADOS[clave].includes(normalizarCargo(usuario.cargo))
  );
}

function permisosDe(usuario) {
  return CLAVES.filter((clave) => tienePermiso(usuario, clave));
}

module.exports = {
  PERMISOS,
  SUPERVISORES_PRODUCCION,
  CLAVES,
  ROL_ADMIN,
  GERENTE_GENERAL,
  esSuperusuario,
  tienePermiso,
  permisosDe,
  normalizarCargo,
};
