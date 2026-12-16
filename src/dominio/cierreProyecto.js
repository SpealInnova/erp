// Cierre verificado del proyecto (Fase 7a, decisiones del 2026-12-15; retroalimentación de
// Calidad, fila 6.8). Además de todas las actividades completadas, pasar a "Cerrado" exige lo
// técnico, lo documental, lo administrativo y lo contractual. Es la única fuente: la usan el cambio
// de fase, la pantalla (por "faltantes") y el auditor de desconexiones (D18).
//
// hechos (repositorios/proyectoDocumentosRepositorio.js, hechosParaCierre):
//   con_modelos, fat_conforme, acta_entrega, acta_cierre, criticas_sin_aprobar,
//   oc_sin_pagar, requisiciones_abiertas.

const enlaceModelos = (id) => `#/proyectos/${id}?pestana=datos&resaltar=modelos`;

const VERIFICACIONES_CIERRE = [
  {
    clave: "cierre_fat",
    tipo: "Técnico",
    etiqueta: "FAT conforme de cada equipo",
    falta: (h) => Boolean(h.con_modelos) && !h.fat_conforme,
    efecto: "Un equipo sin FAT conforme no está aprobado.",
    afecta: ["Calidad", "Responsable del proyecto"],
    accion: (id) => ({ texto: "Ir a Equipos a fabricar", enlace: enlaceModelos(id) }),
  },
  {
    clave: "cierre_acta_entrega",
    tipo: "Técnico",
    etiqueta: "Acta de entrega",
    falta: (h) => !h.acta_entrega,
    efecto: "Sin acta de entrega no consta qué equipos recibió el cliente (FO-CL-005).",
    afecta: ["Logística", "Cliente"],
    accion: (id) => ({
      texto: "Crear acta de entrega",
      enlace: `#/actas-entrega/nuevo?proyecto=${id}`,
    }),
  },
  {
    clave: "cierre_criticas",
    tipo: "Documental",
    etiqueta: "Actividades críticas aprobadas",
    falta: (h) => Number(h.criticas_sin_aprobar) > 0,
    detalle: (h) => `${h.criticas_sin_aprobar} sin aprobar`,
    efecto: "Una actividad crítica sin aprobar no tiene verificada su evidencia.",
    afecta: ["Jefe de Proyectos", "Director de Operaciones y Producción"],
    accion: (id) => ({
      texto: "Ir a las actividades",
      enlace: `#/proyectos/${id}?pestana=actividades`,
    }),
  },
  {
    clave: "cierre_oc",
    tipo: "Administrativo",
    etiqueta: "Órdenes de compra pagadas o contabilizadas",
    falta: (h) => Number(h.oc_sin_pagar) > 0,
    detalle: (h) => `${h.oc_sin_pagar} sin pagar`,
    efecto: "Una orden de compra sin pagar deja abierto el costo del proyecto.",
    afecta: ["Director Administrativo y Financiero", "Contabilidad"],
    accion: () => ({ texto: "Ir a órdenes de compra", enlace: "#/ordenes-compra" }),
  },
  {
    clave: "cierre_requisiciones",
    tipo: "Administrativo",
    etiqueta: "Requisiciones cerradas",
    falta: (h) => Number(h.requisiciones_abiertas) > 0,
    detalle: (h) => `${h.requisiciones_abiertas} abiertas`,
    efecto: "Una requisición abierta puede tener material por comprar o por entregar.",
    afecta: ["Compras", "Almacén"],
    accion: () => ({ texto: "Ir a requisiciones", enlace: "#/requisiciones" }),
  },
  {
    clave: "cierre_acta_cierre",
    tipo: "Contractual",
    etiqueta: "Acta de cierre con la satisfacción del cliente",
    falta: (h) => !h.acta_cierre,
    efecto: "Sin acta de cierre no consta la satisfacción del cliente (FO-CL-008).",
    afecta: ["Responsable del proyecto", "Cliente"],
    accion: (id) => ({
      texto: "Crear acta de cierre",
      enlace: `#/actas-cierre/nuevo?proyecto=${id}`,
    }),
  },
];

// Lo que falta para cerrar, en el formato de "Falta por completar"
// (src/public/js/datosFaltantes.js). Vacío si está todo.
function faltantesParaCerrar(hechos, proyectoId) {
  return VERIFICACIONES_CIERRE.filter((v) => v.falta(hechos)).map((v) => ({
    clave: v.clave,
    etiqueta: `${v.tipo}: ${v.etiqueta}${v.detalle ? ` (${v.detalle(hechos)})` : ""}`,
    efecto: `${v.efecto} Hace falta para cerrar el proyecto.`,
    afecta: v.afecta,
    ...(proyectoId ? { accion: v.accion(proyectoId) } : {}),
  }));
}

module.exports = { VERIFICACIONES_CIERRE, faltantesParaCerrar };
