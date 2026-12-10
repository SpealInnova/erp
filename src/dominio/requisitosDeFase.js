// Qué documento exige cada fase del proyecto y qué actividades de la plantilla se marcan solas con
// su documento (Fase 1 del plan de desconexiones, aprobada el 2026-12-03). Es la única fuente de la
// regla: la usan el cambio de fase, las actividades, la pantalla (por "faltantes") y el auditor de
// desconexiones (scripts/desconexiones/consultas.js).
//
// hechos: { clave: id del documento | null }, de documentosDelProyecto
// (repositorios/proyectoDocumentosRepositorio.js). El auditor pasa verdadero o falso.
// Dónde se hace cada actividad (incluidas estas) está en dominio/destinosActividades.js.
const { ESTADOS, TEXTO_ESTADO } = require("./estadoProyecto");

// Documentos que respaldan una fase o una actividad. tipo: lo que se guarda en
// proyecto_actividades.documento_tipo; ruta: el módulo de la pantalla (#/<ruta>/<id>).
// Desde la Fase 3a (2026-12-09) el expediente es del modelo: liberado, equipos y FAT se
// cuentan sobre los modelos del proyecto (dominio/modelosProyecto.js, estadoDeModelos).
const DOCUMENTOS = {
  // El proyecto mismo: existe con código y cliente desde que se crea (decisión del usuario del
  // 2026-12-07). Completa las actividades de creación del proyecto.
  proyecto: {
    tipo: "proyecto",
    ruta: "proyectos",
    texto: "el proyecto registrado con su código y cliente",
    etiqueta: "Proyecto registrado",
  },
  cotizacion_aceptada: {
    tipo: "cotizacion",
    ruta: "cotizaciones",
    texto: "cotización aceptada",
    etiqueta: "Cotización aceptada",
  },
  expediente_liberado: {
    tipo: "expediente_diseno",
    ruta: "expedientes-diseno",
    texto: "expediente liberado de cada modelo",
    etiqueta: "Expediente liberado de cada modelo",
  },
  requisicion: {
    tipo: "requisicion",
    ruta: "requisiciones",
    texto: "requisición",
    etiqueta: "Requisición",
  },
  orden_compra: {
    tipo: "orden_compra",
    ruta: "ordenes-compra",
    texto: "orden de compra",
    etiqueta: "Orden de compra",
  },
  oc_aprobada: {
    tipo: "orden_compra",
    ruta: "ordenes-compra",
    texto: "orden de compra aprobada",
    etiqueta: "Orden de compra aprobada",
  },
  equipo: {
    tipo: "equipo",
    ruta: "equipos",
    texto: "todos los equipos registrados con su serial",
    etiqueta: "Equipos registrados con su serial",
  },
  // Se enlaza el primer equipo: la FAT de cada uno se ve en su ficha.
  fat_conforme: {
    tipo: "equipo",
    ruta: "equipos",
    texto: "FAT conforme de cada equipo",
    etiqueta: "FAT conforme de cada equipo",
  },
  acta_entrega: {
    tipo: "acta_entrega",
    ruta: "actas-entrega",
    texto: "acta de entrega",
    etiqueta: "Acta de entrega",
  },
  acta_cierre: {
    tipo: "acta_cierre",
    ruta: "actas-cierre",
    texto: "acta de cierre",
    etiqueta: "Acta de cierre",
  },
};

// "Equipos a fabricar" de la ficha del proyecto: modelos, equipos y FAT (Fase 3a).
const enlaceModelos = (id) => `#/proyectos/${id}?pestana=datos&resaltar=modelos`;

// Lo que exige pasar a cada fase. Solo se exige el de la fase a la que se pasa.
// accion(proyectoId): dónde se hace (rutas de la pantalla, src/public/js/inicio.js).
const REQUISITOS_DE_FASE = [
  {
    fase: ESTADOS.DISENO,
    clave: "cotizacion_aceptada",
    efecto: "Sin cotización aceptada no hay alcance ni valor aprobados para diseñar.",
    afecta: ["Responsable del proyecto", "Asesor comercial"],
    accion: (id) => ({ texto: "Ligar la cotización", enlace: `#/proyectos/${id}` }),
  },
  {
    fase: ESTADOS.COMPRAS,
    clave: "expediente_liberado",
    efecto:
      "Sin los modelos del proyecto y su diseño liberado no se sabe qué comprar (salidas de diseño y BOM).",
    afecta: ["Responsable del proyecto", "Diseño"],
    accion: (id) => ({ texto: "Ir a Equipos a fabricar", enlace: enlaceModelos(id) }),
  },
  {
    fase: ESTADOS.PRODUCCION,
    clave: "oc_aprobada",
    efecto: "Sin orden de compra aprobada no hay materiales comprometidos para producir.",
    afecta: ["Compras", "Producción"],
    accion: () => ({ texto: "Ir a órdenes de compra", enlace: "#/ordenes-compra" }),
  },
  {
    fase: ESTADOS.CALIDAD_FAT,
    clave: "equipo",
    efecto: "Sin cada equipo registrado con su serial no hay qué probar en la FAT.",
    afecta: ["Producción", "Calidad"],
    accion: (id) => ({ texto: "Registrar los equipos", enlace: enlaceModelos(id) }),
  },
  {
    fase: ESTADOS.LOGISTICA,
    clave: "fat_conforme",
    efecto: "Un equipo sin FAT conforme no está aprobado para despacharse.",
    afecta: ["Calidad", "Logística"],
    accion: (id) => ({ texto: "Registrar la FAT", enlace: enlaceModelos(id) }),
  },
  {
    fase: ESTADOS.INSTALACION,
    clave: "acta_entrega",
    efecto: "Sin acta de entrega no consta qué equipos recibió el cliente (FO-CL-005).",
    afecta: ["Logística", "Cliente"],
    accion: (id) => ({
      texto: "Crear acta de entrega",
      enlace: `#/actas-entrega/nuevo?proyecto=${id}`,
    }),
  },
  {
    fase: ESTADOS.SEGUIMIENTO,
    clave: "acta_cierre",
    efecto: "Sin acta de cierre no consta la satisfacción del cliente (FO-CL-008).",
    afecta: ["Responsable del proyecto", "Cliente"],
    accion: (id) => ({
      texto: "Crear acta de cierre",
      enlace: `#/actas-cierre/nuevo?proyecto=${id}`,
    }),
  },
];

// Actividades de la plantilla (dominio/actividadesCatalogoProyecto.js) que se marcan solas cuando
// el proyecto tiene su documento. A mano no se completan sin él.
const ACTIVIDADES_CON_DOCUMENTO = [
  { fase: ESTADOS.PLANEACION, descripcion: "Crear proyecto en el sistema", clave: "proyecto" },
  { fase: ESTADOS.PLANEACION, descripcion: "Asignar código del proyecto", clave: "proyecto" },
  {
    fase: ESTADOS.PLANEACION,
    descripcion: "Registrar cliente / área solicitante",
    clave: "proyecto",
  },
  {
    fase: ESTADOS.PLANEACION,
    descripcion: "Revisar cotización / OC / contrato",
    clave: "cotizacion_aceptada",
  },
  {
    fase: ESTADOS.DISENO,
    descripcion: "Liberar información para compras",
    clave: "expediente_liberado",
  },
  { fase: ESTADOS.DISENO, descripcion: "Crear requisición de materiales", clave: "requisicion" },
  { fase: ESTADOS.COMPRAS, descripcion: "Generar orden de compra", clave: "orden_compra" },
  { fase: ESTADOS.CALIDAD_FAT, descripcion: "Aprobar prueba FAT", clave: "fat_conforme" },
  { fase: ESTADOS.SAT, descripcion: "Firmar acta de instalación", clave: "acta_entrega" },
  {
    fase: ESTADOS.SEGUIMIENTO,
    descripcion: "Aplicar encuesta de satisfacción",
    clave: "acta_cierre",
  },
];

function requisitoDeFase(fase) {
  return REQUISITOS_DE_FASE.find((r) => r.fase === fase) || null;
}

// Lo que falta para pasar a la fase destino, en el formato de "Falta por completar"
// (src/public/js/datosFaltantes.js). Vacío si no exige nada o ya está.
function faltantesParaPasar(destino, hechos, proyectoId) {
  const requisito = requisitoDeFase(destino);
  if (!requisito || hechos[requisito.clave]) return [];
  const documento = DOCUMENTOS[requisito.clave];
  return [
    {
      clave: requisito.clave,
      etiqueta: documento.etiqueta,
      efecto: `${requisito.efecto} Hace falta para pasar a ${TEXTO_ESTADO[destino]}.`,
      afecta: requisito.afecta,
      ...(proyectoId ? { accion: requisito.accion(proyectoId) } : {}),
    },
  ];
}

// La regla de una actividad (de plantilla) ligada a un documento, o null.
function actividadConDocumento(actividad) {
  if (actividad.origen && actividad.origen !== "plantilla") return null;
  return (
    ACTIVIDADES_CON_DOCUMENTO.find(
      (r) =>
        r.descripcion === actividad.descripcion && (!actividad.fase || r.fase === actividad.fase)
    ) || null
  );
}

function enlaceDocumento(tipo, id) {
  const documento = Object.values(DOCUMENTOS).find((d) => d.tipo === tipo);
  return documento && id ? `#/${documento.ruta}/${id}` : null;
}

module.exports = {
  DOCUMENTOS,
  REQUISITOS_DE_FASE,
  ACTIVIDADES_CON_DOCUMENTO,
  requisitoDeFase,
  faltantesParaPasar,
  actividadConDocumento,
  enlaceDocumento,
};
