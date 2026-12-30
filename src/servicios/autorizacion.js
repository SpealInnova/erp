const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const { PERMISOS, GERENTE_GENERAL, esSuperusuario, tienePermiso } = require("../dominio/permisos");
const { ErrorSinPermiso, ErrorAutoAprobacion } = require("../dominio/erroresPermisos");

const ACCIONES = {
  configurar_aprobaciones: "Configurar los niveles de aprobación",
  gestionar_centros_costo: "Administrar los centros de costo",
  liberar_cuarentena: "Aceptar o rechazar lo recibido en cuarentena",
  pagar_oc: "Marcar órdenes de compra como pagadas o contabilizadas",
  aprobar_diseno: "Liberar expedientes y aprobar cambios de diseño",
  aprobar_modulo_logico: "Aprobar la configuración del módulo lógico",
  aprobar_actividad_critica: "Aprobar actividades críticas y marcar cuáles lo son",
  evaluar_falla: "Evaluar técnicamente las fallas de los reportes de servicio",
  cancelar_proyecto: "Cancelar o eliminar proyectos",
  versionar_proyecto: "Crear versiones de proyectos",
  versionar_cotizacion: "Crear versiones de cotizaciones",
  versionar_oc: "Crear versiones de órdenes de compra",
  versionar_acta: "Crear versiones de actas",
  versionar_reporte: "Crear versiones de reportes de servicio",
  ver_tablero_gerencial: "Ver el tablero gerencial y los tiempos de los procesos",
  gestionar_copias: "Ver y hacer copias de seguridad",
  ver_auditoria: "Ver la auditoría del ERP",
  registrar_inventario: "Registrar ítems y movimientos de almacén",
  registrar_inventario_gases: "Registrar ítems y movimientos de gases",
  crear_item_inventario: "Crear ítems del inventario",
  gestionar_operarios: "Crear y administrar los usuarios operarios",
  asignar_operarios: "Asignar actividades a operarios en cualquier etapa",
  ver_panel_produccion: "Ver el panel de Producción con los indicadores de cada operario",
  gestionar_ausencias: "Registrar y decidir las ausencias de los operarios",
  enviar_difusiones: "Enviar mensajes de difusión",
};

function mensajeSinPermiso(clave, otras = []) {
  const cargos = [
    ...new Set([...PERMISOS[clave], ...otras.flatMap((c) => PERMISOS[c]), GERENTE_GENERAL]),
  ];
  return `${ACCIONES[clave]} requiere uno de estos cargos: ${cargos.join(", ")}.`;
}

// Lee el usuario de la base y no del token: el token no trae el cargo, y así
// un cambio de cargo o una desactivación aplican de inmediato.
async function exigirPermiso(pool, usuarioId, clave) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  if (!tienePermiso(usuario, clave)) {
    throw new ErrorSinPermiso(mensajeSinPermiso(clave));
  }
  return usuario;
}

// Basta con uno de los permisos: p. ej. un ítem de gas lo registra almacén o
// el Coordinador de Inventarios de gases. El mensaje nombra la primera acción.
async function exigirAlgunPermiso(pool, usuarioId, claves) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  if (!claves.some((clave) => tienePermiso(usuario, clave))) {
    throw new ErrorSinPermiso(mensajeSinPermiso(claves[0], claves.slice(1)));
  }
  return usuario;
}

// Separación de funciones: quien creó un documento no lo aprueba, salvo el
// Gerente General (o el rol admin).
function exigirOtroAprobador(usuario, creadoPor) {
  if (creadoPor && usuario.id === creadoPor && !esSuperusuario(usuario)) {
    throw new ErrorAutoAprobacion();
  }
}

module.exports = { exigirPermiso, exigirAlgunPermiso, exigirOtroAprobador, ACCIONES };
