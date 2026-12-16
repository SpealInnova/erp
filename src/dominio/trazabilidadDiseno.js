// Trazabilidad del diseño (Fase 3b, decisiones del usuario del 2026-12-09). Única fuente de:
//  - la versión numerada del diseño: empieza en 1 y sube con cada cambio aprobado; las líneas
//    de requisición que salen de la BOM y los equipos fabricados guardan la versión con la
//    que se hicieron;
//  - las listas cerradas del FO-ID-001 (áreas y métodos de transferencia, etapas revisadas)
//    y las tecnologías sugeridas (FO-PR-XXX, listado maestro de seriales);
//  - las restricciones obligatorias al aprobar con restricciones;
//  - el "recibido" de una transferencia (lo confirma cualquiera con sesión, una vez);
//  - la identificación del diseño (Fase 7b, fila 4.2): "código · modelo · Rev. N".
const { ESTADOS } = require("./estadoExpedienteDiseno");
const { ErrorRestriccionesFaltantes, ErrorTransferenciaYaRecibida } = require("./erroresTrazabilidad");

const VERSION_INICIAL = 1;

// FO-ID-001, Transferencia. La clave se guarda en transferencias.area; la migración 094 toma
// el texto anterior que coincide con "texto".
const AREAS_TRANSFERENCIA = [
  { clave: "produccion", texto: "Producción" },
  { clave: "compras", texto: "Compras" },
  { clave: "calidad", texto: "Calidad" },
  { clave: "servicio_tecnico", texto: "Servicio técnico" },
  { clave: "comercial", texto: "Comercial" },
  { clave: "mantenimiento", texto: "Mantenimiento" },
  { clave: "almacen", texto: "Almacén" },
];

// FO-ID-001, Transferencia (columna "Método de transferencia").
const METODOS_TRANSFERENCIA = [
  { clave: "entrega_controlada", texto: "Entrega controlada" },
  { clave: "entrega_documental", texto: "Entrega documental" },
  { clave: "lista_controlada", texto: "Lista controlada" },
  { clave: "capacitacion", texto: "Capacitación" },
  { clave: "revision_tecnica", texto: "Revisión técnica" },
  { clave: "liberacion_documental", texto: "Liberación documental" },
  { clave: "entrega_cliente", texto: "Entrega a cliente" },
  { clave: "respaldo_control_acceso", texto: "Respaldo y control de acceso" },
];

// FO-ID-001, Planificación ("Etapas aplicables") y Revisión ("Etapa revisada").
const ETAPAS_REVISION = [
  { clave: "entradas", texto: "Entradas de diseño" },
  { clave: "salidas", texto: "Salidas de diseño" },
  { clave: "verificacion", texto: "Verificación" },
  { clave: "validacion", texto: "Validación" },
  { clave: "transferencia", texto: "Transferencia" },
  { clave: "cambio", texto: "Cambio de diseño" },
  { clave: "liberacion", texto: "Liberación" },
];

// FO-PR-XXX, listado maestro de seriales (hoja Catálogos): sugerencias, no una lista cerrada.
const TECNOLOGIAS = [
  { clave: "SP", texto: "Generación de oxígeno por adsorción por oscilación de presión (PSA)" },
  { clave: "SP INT", texto: "Generación de oxígeno integrando adsorción por oscilación de vacío" },
  { clave: "SP-OZ", texto: "Generadores de ozono para desinfección de espacios" },
  { clave: "OD", texto: "Generadores de oxígeno disuelto" },
  { clave: "ANZ", texto: "Analizadores de oxígeno o aire con tecnología paramagnética" },
  { clave: "AECO2", texto: "Dispensadores de agua enriquecida con oxígeno disuelto" },
  { clave: "SPL", texto: "Compresores booster de llenado para oxígeno y nitrógeno gaseoso" },
  { clave: "GHV", texto: "Generadores de hidrógeno como combustible vehicular" },
];

const claves = (lista) => lista.map((x) => x.clave);
const textoDe = (lista, clave) => lista.find((x) => x.clave === clave)?.texto || null;

const vacio = (texto) => texto === null || texto === undefined || String(texto).trim() === "";

// Aprobar con restricciones exige escribirlas (400); en los demás estados no se guardan.
function restriccionesPara(estado, texto) {
  if (estado !== ESTADOS.APROBADO_CON_RESTRICCIONES) return null;
  if (vacio(texto)) throw new ErrorRestriccionesFaltantes();
  return String(texto).trim();
}

// Un cambio sube la versión al pasar a "aprobado", una sola vez: si ya dejó versión (se
// aprobó antes), no la vuelve a subir. Devuelve la versión nueva o null.
function versionAlDecidir({ estadoAnterior, estadoNuevo, versionDelCambio, versionVigente }) {
  if (estadoNuevo !== "aprobado" || estadoAnterior === "aprobado") return null;
  if (versionDelCambio) return null;
  return Number(versionVigente || VERSION_INICIAL) + 1;
}

// Hecho con una versión anterior a la vigente (null: sin versión, p. ej. un equipo histórico).
function esVersionAnterior(version, vigente) {
  if (version === null || version === undefined) return false;
  return Number(version) < Number(vigente);
}

// Lo que quedó con la versión anterior a un cambio aprobado que dejó la versión N: líneas de
// requisición y equipos hechos con una versión menor que N. Las líneas se agrupan por
// requisición. lineas: [{ requisicion_id, numero_requisicion, proyecto_id, codigo_pry,
// version_diseno }]; equipos: [{ id, numero_serie, proyecto_id, codigo_pry, version_diseno }].
function conVersionAnterior(versionNueva, { lineas = [], equipos = [] }) {
  if (!versionNueva) return { requisiciones: [], equipos: [] };
  const anteriores = (x) => esVersionAnterior(x.version_diseno, versionNueva);
  const requisiciones = new Map();
  lineas.filter(anteriores).forEach((l) => {
    const r = requisiciones.get(l.requisicion_id) || {
      id: l.requisicion_id,
      numero_requisicion: l.numero_requisicion,
      proyecto_id: l.proyecto_id,
      codigo_pry: l.codigo_pry,
      version_diseno: Number(l.version_diseno),
      lineas: 0,
    };
    r.version_diseno = Math.min(r.version_diseno, Number(l.version_diseno));
    r.lineas += 1;
    requisiciones.set(l.requisicion_id, r);
  });
  return {
    requisiciones: [...requisiciones.values()],
    equipos: equipos.filter(anteriores).map((q) => ({
      id: q.id,
      numero_serie: q.numero_serie,
      proyecto_id: q.proyecto_id,
      codigo_pry: q.codigo_pry,
      version_diseno: Number(q.version_diseno),
    })),
  };
}

// Fase 7b: cómo se muestra un diseño en la lista, los equipos, la BOM y las requisiciones.
// Omite lo que falte (un expediente anterior sin código muestra "modelo · Rev. N").
function identificacionDiseno({ codigo_diseno: codigo, modelo, version_diseno: version } = {}) {
  return [codigo, modelo, version ? `Rev. ${version}` : null]
    .filter((x) => !vacio(x))
    .map((x) => String(x).trim())
    .join(" · ");
}

// El código del diseño no se repite: se compara sin mayúsculas, tildes ni espacios de más.
function claveCodigoDiseno(codigo) {
  return String(codigo || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// El "recibido" se confirma una vez (409 si ya está).
function exigirSinRecibir(transferencia) {
  if (transferencia.recibido_en) throw new ErrorTransferenciaYaRecibida(transferencia);
}

// Lo que se puede tocar de un registro "por revisar" (anterior a la 3b) en un expediente ya
// liberado: solo ligarlo a la lista (el requisito de la verificación o el área de la
// transferencia), y solo si aún no lo tiene.
function soloLigaPorRevisar(datos, registro, campo) {
  const campos = Object.keys(datos);
  return campos.length === 1 && campos[0] === campo && !registro[campo];
}

module.exports = {
  VERSION_INICIAL,
  AREAS_TRANSFERENCIA,
  METODOS_TRANSFERENCIA,
  ETAPAS_REVISION,
  TECNOLOGIAS,
  CLAVES_AREAS: claves(AREAS_TRANSFERENCIA),
  CLAVES_METODOS: claves(METODOS_TRANSFERENCIA),
  CLAVES_ETAPAS: claves(ETAPAS_REVISION),
  textoDe,
  restriccionesPara,
  versionAlDecidir,
  esVersionAnterior,
  conVersionAnterior,
  exigirSinRecibir,
  soloLigaPorRevisar,
  identificacionDiseno,
  claveCodigoDiseno,
};
