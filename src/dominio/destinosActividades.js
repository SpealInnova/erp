// Dónde se hace cada actividad de la plantilla (dominio/actividadesCatalogoProyecto.js): a qué
// pantalla lleva "Ir a…" desde "Siguiente paso" y desde la ventana de la actividad en el Gantt.
// Plan aprobado por el usuario el 2026-12-07. Es la única fuente del mapa; la pantalla solo
// pinta el destino que le llega en cada actividad.
//
// Cada actividad tiene un lugar:
//   ["campo", nombre, etiqueta]   un campo de "Datos y versiones" del proyecto
//   ["datos"]                     la pestaña "Datos y versiones" completa
//   ["responsables"]              "Responsables de la etapa" de su fase
//   ["expediente", paso, resaltar?] un paso del expediente (o crearlo si no hay)
//   ["requisicion"]               la requisición del proyecto (o crearla)
//   ["requisicion_bom"]           crear la requisición desde la BOM liberada
//   ["orden_compra"]              la OC del proyecto (o crearla con la requisición puesta)
//   ["orden_compra_nueva"]        crear la OC con la requisición puesta
//   ["almacen", vista]            el almacén (inventario, por-recibir, por-entregar, prestamos,
//                                 movimientos), filtrado por el proyecto cuando se puede
//   ["modelos", vista?]           "Equipos a fabricar" de la ficha (Fase 3a): los modelos, sus
//                                 equipos con serial ("equipos") o su prueba FAT ("fat")
//   ["acta_entrega"] / ["acta_cierre"]  el acta del proyecto (o crearla)
//   ["reporte", tipo]             el reporte de servicio de ese tipo (o uno nuevo con el tipo)
//   ["evidencias"]                la actividad en el Gantt con sus evidencias abiertas
//   ["gantt"]                     no tiene registro en el ERP: se marca en el Gantt
const { ESTADOS } = require("./estadoProyecto");
const { TEXTO_TIPO_SERVICIO } = require("./tiposServicio");

const CAMPO = (nombre, etiqueta) => ["campo", nombre, etiqueta];
const EXP = (paso, resaltar) => ["expediente", paso, resaltar];
const ALM = (vista) => ["almacen", vista];
const RS = (tipo) => ["reporte", tipo];
const MOD = (vista) => ["modelos", vista];
const GANTT = ["gantt"];
const EVID = ["evidencias"];

const MAPA = {
  [ESTADOS.PLANEACION]: {
    "Crear proyecto en el sistema": ["datos"],
    "Asignar código del proyecto": CAMPO("codigo_pry", "Código del proyecto"),
    "Registrar cliente / área solicitante": ["datos"],
    "Definir línea de negocio": CAMPO("linea_negocio", "Línea de negocio"),
    // El producto son los modelos del proyecto (expediente por modelo, Fase 3a).
    "Definir producto o equipo": MOD(),
    "Revisar solicitud del cliente": GANTT,
    // Las cotizaciones del proyecto: la de origen y las adicionales (Fase 4).
    "Revisar cotización / OC / contrato": CAMPO("cotizaciones", "Cotizaciones del proyecto"),
    "Revisar alcance técnico": GANTT,
    "Validar información inicial del proyecto": ["datos"],
    // El cronograma son las fechas de las actividades: su lugar es el Gantt.
    "Elaborar cronograma inicial": GANTT,
    "Definir entregables del proyecto": GANTT,
    "Definir recursos requeridos": ["responsables"],
    "Identificar riesgos iniciales": GANTT,
    "Programar reunión de apertura": GANTT,
  },
  [ESTADOS.DISENO]: {
    "Elaborar diseño preliminar": EXP("salidas"),
    "Elaborar planos": EXP("salidas"),
    "Elaborar esquema eléctrico": EXP("salidas"),
    "Elaborar esquema neumático": EXP("salidas"),
    "Elaborar esquema mecánico": EXP("salidas"),
    "Elaborar memoria de cálculo": EXP("salidas"),
    "Definir listado de componentes": EXP("salidas", "bom"),
    "Definir versión del diseño": EXP("salidas"),
    "Revisar diseño con producción": EXP("revisiones"),
    "Ajustar diseño por observaciones": EXP("revisiones"),
    "Aprobar diseño final": EXP("liberacion"),
    "Liberar información para compras": EXP("liberacion"),
    "Liberar información para producción": EXP("transferencias"),
    "Actualizar documentación técnica": EXP("salidas"),
    "Elaborar listado de materiales": EXP("salidas", "bom"),
    "Crear requisición de materiales": ["requisicion_bom"],
  },
  [ESTADOS.COMPRAS]: {
    "Validar disponibilidad en inventario": ALM("inventario"),
    "Enviar requisición para aprobación": ["requisicion"],
    "Hacer seguimiento a requisición": ["requisicion"],
    // Las cotizaciones de proveedores y su evaluación no están en el ERP.
    "Solicitar cotización a proveedor": GANTT,
    "Evaluación de cotizaciones": GANTT,
    "Generar orden de compra": ["orden_compra_nueva"],
    "Hacer seguimiento a orden de compra": ["orden_compra"],
    // La OC no tiene fecha de entrega.
    "Confirmar fecha de entrega del proveedor": GANTT,
    "Recibir materiales": ALM("por-recibir"),
    "Inspeccionar materiales recibidos": ALM("por-recibir"),
    // Tampoco hay registro de no conformes.
    "Reportar material no conforme": GANTT,
    "Registrar material pendiente": ALM("por-recibir"),
    "Entregar materiales a producción": ALM("por-entregar"),
    "Entregar materiales a técnico asignado": ALM("por-entregar"),
  },
  [ESTADOS.PRODUCCION]: {
    "Alistar herramientas y materiales": ALM("por-entregar"),
    "Preparar área de trabajo": GANTT,
    "Revisar plano o instructivo": EXP("salidas"),
    "Verificar componentes recibidos": ALM("movimientos"),
    "Fabricar estructura": GANTT,
    "Instalar estructura o chasis": GANTT,
    "Instalar soportes": GANTT,
    "Instalar carcasa o caja": GANTT,
    "Ajustar tornillería": GANTT,
    "Instalar tablero eléctrico": GANTT,
    "Realizar cableado interno": GANTT,
    "Conectar fuente de alimentación": GANTT,
    "Instalar protecciones eléctricas": GANTT,
    "Organizar y marcar cableado": GANTT,
    "Instalar tuberías": GANTT,
    "Instalar mangueras": GANTT,
    "Instalar racores y conectores": GANTT,
    "Instalar válvulas": GANTT,
    "Instalar reguladores": GANTT,
    "Instalar filtros": GANTT,
    "Instalar sensores": GANTT,
    "Configurar controlador": GANTT,
    "Verificar señales": GANTT,
    "Cargar parámetros iniciales": GANTT,
    "Instalar placa técnica": MOD("equipos"),
    "Instalar calcomanías": GANTT,
    "Marcar equipo": GANTT,
    "Revisar ensamble final": GANTT,
    "Corregir hallazgos de ensamble": GANTT,
    "Registrar evidencia fotográfica": EVID,
    "Entregar equipo a control de calidad": GANTT,
  },
  [ESTADOS.CALIDAD_FAT]: {
    "Realizar inspección visual": GANTT,
    "Verificar conexiones": GANTT,
    "Verificar identificación del equipo": MOD("equipos"),
    "Verificar limpieza del equipo": GANTT,
    "Verificar accesorios completos": GANTT,
    // Cada equipo tiene su prueba FAT (Fase 3a): fecha, resultado, responsable, observaciones
    // y evidencias. Repetir la prueba es otra FAT; cuenta la última.
    "Realizar prueba eléctrica": MOD("fat"),
    "Verificar voltaje": MOD("fat"),
    "Verificar corriente": MOD("fat"),
    "Verificar protecciones": MOD("fat"),
    "Realizar prueba de encendido": MOD("fat"),
    "Realizar prueba de funcionamiento": MOD("fat"),
    "Realizar prueba de fugas": MOD("fat"),
    "Realizar prueba de presión": MOD("fat"),
    "Realizar prueba de caudal": MOD("fat"),
    "Realizar prueba de pureza": MOD("fat"),
    "Realizar prueba de eficiencia": MOD("fat"),
    "Validar parámetros operativos": MOD("fat"),
    "Registrar hallazgos de prueba": MOD("fat"),
    "Corregir hallazgos": GANTT,
    "Repetir prueba posterior a corrección": MOD("fat"),
    "Diligenciar checklist de calidad": GANTT,
    "Registrar resultados FAT": MOD("fat"),
    "Aprobar prueba FAT": MOD("fat"),
    "Liberar equipo para despacho": GANTT,
  },
  [ESTADOS.LOGISTICA]: {
    "Verificar equipo liberado": EXP("liberacion"),
    "Verificar accesorios completos": ["acta_entrega"],
    "Elaborar lista de empaque": ["acta_entrega"],
    "Tomar evidencia antes del despacho": EVID,
    "Limpiar equipo para despacho": GANTT,
    "Embalar equipo": GANTT,
    "Proteger componentes críticos": GANTT,
    "Rotular paquete o equipo": GANTT,
    "Coordinar transporte": GANTT,
    "Programar despacho": GANTT,
    "Cargar equipo": GANTT,
    "Enviar equipo": GANTT,
    "Hacer seguimiento al transporte": GANTT,
    "Confirmar entrega del equipo": ["acta_entrega"],
    "Registrar novedad logística": ["acta_entrega"],
    "Cargar evidencia de entrega": ["acta_entrega"],
  },
  [ESTADOS.INSTALACION]: {
    "Confirmar programación con cliente": GANTT,
    "Alistar herramientas de instalación": ALM("prestamos"),
    "Alistar materiales de instalación": ALM("por-entregar"),
    "Verificar equipo y accesorios": GANTT,
    "Trasladar personal técnico": GANTT,
    "Registrar llegada al sitio": GANTT,
    "Validar condiciones del sitio": GANTT,
    "Verificar punto eléctrico": GANTT,
    "Verificar espacio disponible": GANTT,
    "Verificar ventilación": GANTT,
    "Verificar condiciones de seguridad": GANTT,
    "Descargar equipo": GANTT,
    "Ubicar equipo": GANTT,
    "Nivelar o fijar equipo": GANTT,
    "Realizar conexión eléctrica": GANTT,
    "Realizar conexión neumática": GANTT,
    "Realizar conexión hidráulica": GANTT,
    "Conectar a red o sistema existente": GANTT,
    "Instalar accesorios": GANTT,
    "Verificar conexiones instaladas": GANTT,
    "Registrar evidencia fotográfica": EVID,
    "Registrar observaciones de instalación": RS("instalacion"),
  },
  [ESTADOS.SAT]: {
    "Realizar encendido inicial": GANTT,
    "Configurar parámetros iniciales": GANTT,
    "Verificar condiciones de operación": GANTT,
    // Las pruebas en sitio quedan en el reporte de validación (parámetros medidos).
    "Realizar prueba de funcionamiento en sitio": RS("validacion"),
    "Realizar prueba de presión en sitio": RS("validacion"),
    "Realizar prueba de caudal en sitio": RS("validacion"),
    "Realizar prueba de pureza en sitio": RS("validacion"),
    "Realizar prueba de eficiencia en sitio": RS("validacion"),
    "Verificar alarmas": GANTT,
    "Verificar seguridad operativa": GANTT,
    "Validar operación con cliente": RS("validacion"),
    "Registrar observaciones del cliente": RS("validacion"),
    "Corregir observaciones en sitio": GANTT,
    "Capacitar al usuario": GANTT,
    "Entregar recomendaciones de uso": GANTT,
    "Firmar acta de instalación": ["acta_entrega"],
    // No hay acta de puesta en marcha en el ERP.
    "Firmar acta de puesta en marcha": GANTT,
    "Cargar evidencias SAT": EVID,
    // La fecha de instalación del equipo de un expediente no se edita en el ERP.
    "Liberar equipo en operación": GANTT,
  },
  [ESTADOS.SEGUIMIENTO]: {
    "Contactar al cliente después de instalación": GANTT,
    "Validar funcionamiento inicial": RS("inspeccion"),
    "Revisar observaciones del cliente": GANTT,
    "Revisar parámetros de operación": RS("inspeccion"),
    "Solicitar evidencia de operación": EVID,
    "Registrar datos de desempeño": RS("inspeccion"),
    "Analizar comportamiento del equipo": GANTT,
    "Programar visita de seguimiento": GANTT,
    "Atender solicitud de soporte": RS("asistencia"),
    "Realizar soporte remoto": RS("asistencia"),
    "Realizar soporte presencial": RS("asistencia"),
    "Escalar caso a ingeniería": GANTT,
    "Escalar caso a producción": GANTT,
    "Programar mantenimiento preventivo": GANTT,
    "Ejecutar mantenimiento preventivo": RS("mantenimiento_preventivo"),
    "Ejecutar mantenimiento correctivo": RS("mantenimiento_correctivo"),
    "Registrar repuestos utilizados": GANTT,
    "Enviar informe de seguimiento": GANTT,
    "Aplicar encuesta de satisfacción": ["acta_cierre"],
    "Registrar compromisos con cliente": GANTT,
    "Cerrar seguimiento con cliente": ["acta_cierre"],
  },
};

const TIPOS = [
  "campo",
  "datos",
  "responsables",
  "expediente",
  "requisicion",
  "requisicion_bom",
  "orden_compra",
  "orden_compra_nueva",
  "almacen",
  "modelos",
  "acta_entrega",
  "acta_cierre",
  "reporte",
  "evidencias",
  "gantt",
];

const PASOS_EXPEDIENTE = {
  requisitos: "Requisitos de entrada",
  salidas: "Salidas de diseño",
  revisiones: "Revisiones de diseño",
  riesgos: "Riesgos de diseño",
  verificaciones: "Verificaciones",
  validaciones: "Validaciones",
  cambios: "Cambios de diseño",
  transferencias: "Transferencias",
  liberacion: "Liberación",
};

const VISTAS_ALMACEN = {
  inventario: { texto: "Ir al Inventario", ruta: "#/almacen" },
  "por-recibir": { texto: "Ir a Por recibir", ruta: "#/almacen/por-recibir", buscar: true },
  "por-entregar": { texto: "Ir a Por entregar", ruta: "#/almacen/por-entregar", buscar: true },
  prestamos: { texto: "Ir a Préstamos de herramientas", ruta: "#/almacen/prestamos" },
  movimientos: { texto: "Ir a los movimientos del proyecto", ruta: "#/almacen/movimientos" },
};

function lugarDe(actividad) {
  if (actividad.origen && actividad.origen !== "plantilla") return null;
  return MAPA[actividad.fase]?.[actividad.descripcion] || null;
}

function consulta(parametros) {
  const texto = new URLSearchParams(
    Object.entries(parametros).filter(([, valor]) => valor !== undefined && valor !== null)
  ).toString();
  return texto ? `?${texto}` : "";
}

const enlaceModelos = (proyectoId) =>
  `#/proyectos/${proyectoId}${consulta({ pestana: "datos", resaltar: "modelos" })}`;

const TEXTO_MODELOS = {
  modelos: "Ir a Equipos a fabricar",
  equipos: "Ir a los equipos del proyecto (serial)",
  fat: "Ir a la prueba FAT de los equipos",
};

// Crear una OC exige su requisición: sin ella, el primer paso es crear la requisición.
function ordenCompraNueva(proyectoId, ids) {
  if (ids.requisicion_abierta || ids.requisicion) {
    return {
      texto: "Crear la orden de compra",
      enlace: `#/ordenes-compra/nuevo${consulta({ requisicion: ids.requisicion_abierta || ids.requisicion })}`,
    };
  }
  return {
    texto: "Crear la requisición",
    enlace: `#/requisiciones/nuevo${consulta({ proyecto: proyectoId })}`,
  };
}

// Enlace y texto de cada lugar. ids: los documentos del proyecto (documentosDelProyecto y
// destinosDelProyecto, repositorios/proyectoDocumentosRepositorio.js).
const CONSTRUIR = {
  campo: ({ proyecto }, [, nombre, etiqueta]) => ({
    texto: `Ir a ${etiqueta}`,
    enlace: `#/proyectos/${proyecto.id}${consulta({ pestana: "datos", resaltar: nombre })}`,
  }),
  datos: ({ proyecto }) => ({
    texto: "Ir a los datos del proyecto",
    enlace: `#/proyectos/${proyecto.id}${consulta({ pestana: "datos", resaltar: "datos-proyecto" })}`,
  }),
  responsables: ({ proyecto, actividad }) => ({
    texto: "Ir a Responsables de la etapa",
    enlace: `#/proyectos/${proyecto.id}${consulta({
      pestana: "actividades",
      resaltar: `responsables-${actividad.fase}`,
    })}`,
  }),
  expediente: ({ proyecto, ids }, [, paso, resaltar]) =>
    ids.expediente
      ? {
          texto: `Ir a ${PASOS_EXPEDIENTE[paso]} del expediente`,
          enlace: `#/expedientes-diseno/${ids.expediente}${consulta({ paso, resaltar })}`,
        }
      : {
          // Sin modelos: se agrega uno ya diseñado o se diseña uno nuevo desde allí.
          texto: "Agregar el modelo en Equipos a fabricar",
          enlace: enlaceModelos(proyecto.id),
        },
  requisicion: ({ proyecto, ids }) => {
    const id = ids.requisicion_abierta || ids.requisicion;
    return id
      ? { texto: "Ir a la requisición", enlace: `#/requisiciones/${id}` }
      : {
          texto: "Crear la requisición",
          enlace: `#/requisiciones/nuevo${consulta({ proyecto: proyecto.id })}`,
        };
  },
  requisicion_bom: ({ proyecto, ids }) =>
    ids.expediente_liberado
      ? {
          texto: "Crear la requisición desde la BOM",
          enlace: `#/requisiciones/nuevo${consulta({ proyecto: proyecto.id, bom: 1 })}`,
        }
      : {
          texto: "Crear la requisición",
          enlace: `#/requisiciones/nuevo${consulta({ proyecto: proyecto.id })}`,
        },
  orden_compra: ({ proyecto, ids }) => {
    const id = ids.orden_compra_abierta || ids.orden_compra;
    return id
      ? { texto: "Ir a la orden de compra", enlace: `#/ordenes-compra/${id}` }
      : ordenCompraNueva(proyecto.id, ids);
  },
  orden_compra_nueva: ({ proyecto, ids }) => ordenCompraNueva(proyecto.id, ids),
  almacen: ({ proyecto }, [, vista]) => {
    const { texto, ruta, buscar } = VISTAS_ALMACEN[vista];
    const parametros =
      vista === "movimientos"
        ? { proyecto: proyecto.id }
        : { q: buscar ? proyecto.codigo_pry : undefined };
    return { texto, enlace: `${ruta}${consulta(parametros)}` };
  },
  // "Equipos a fabricar" (Fase 3a): modelos del proyecto, equipos con su serial y FAT.
  modelos: ({ proyecto }, [, vista]) => ({
    texto: TEXTO_MODELOS[vista || "modelos"],
    enlace: enlaceModelos(proyecto.id),
  }),
  acta_entrega: ({ proyecto, ids }) =>
    ids.acta_entrega
      ? { texto: "Ir al acta de entrega", enlace: `#/actas-entrega/${ids.acta_entrega}` }
      : {
          texto: "Crear el acta de entrega",
          enlace: `#/actas-entrega/nuevo${consulta({ proyecto: proyecto.id })}`,
        },
  acta_cierre: ({ proyecto, ids }) =>
    ids.acta_cierre
      ? { texto: "Ir al acta de cierre", enlace: `#/actas-cierre/${ids.acta_cierre}` }
      : {
          texto: "Crear el acta de cierre",
          enlace: `#/actas-cierre/nuevo${consulta({ proyecto: proyecto.id })}`,
        },
  reporte: ({ ids }, [, tipo]) => {
    const nombre = TEXTO_TIPO_SERVICIO[tipo].toLowerCase();
    const id = ids.reportes?.[tipo];
    return id
      ? { texto: `Ir al reporte de ${nombre}`, enlace: `#/reportes-servicio/${id}` }
      : {
          texto: `Crear el reporte de ${nombre}`,
          // El serial completa solo el cliente y el proyecto del reporte.
          enlace: `#/reportes-servicio/nuevo${consulta({ serie: ids.numero_serie, tipo })}`,
        };
  },
  evidencias: ({ proyecto, actividad }) => ({
    texto: "Agregar evidencias",
    enlace: `#/proyectos/${proyecto.id}/actividades/${actividad.id}${consulta({ evidencias: 1 })}`,
  }),
};

/**
 * Dónde se hace una actividad: { tipo, texto, enlace, resaltar, seMarcaSola }, o null si no
 * tiene registro en el ERP (se marca en el Gantt) o es una subactividad manual.
 * seMarcaSola: true en las ligadas a un documento (dominio/requisitosDeFase.js); se pasa desde
 * el servicio para no repetir esa regla aquí.
 */
function destinoDe(actividad, { proyecto, ids = {}, seMarcaSola = false }) {
  const lugar = lugarDe(actividad);
  if (!lugar || lugar[0] === "gantt") return null;
  const { texto, enlace } = CONSTRUIR[lugar[0]]({ proyecto, ids, actividad }, lugar);
  return { tipo: lugar[0], texto, enlace, seMarcaSola };
}

module.exports = { MAPA, TIPOS, PASOS_EXPEDIENTE, VISTAS_ALMACEN, lugarDe, destinoDe };
