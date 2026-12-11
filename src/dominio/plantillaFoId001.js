// Filas típicas del FO-ID-001 (Expediente de diseño plantas PSA, versión 03) para precargar
// un expediente (Fase 6d, decisiones del 2026-12-10): la planificación al crearlo y, con el
// botón "Cargar los del FO-ID-001", los requisitos, las salidas, las validaciones, los riesgos
// y las transferencias de una sección vacía.
//
// Reglas de la copia:
// - Las fuentes, los métodos y las áreas del formato se pasan a las listas del ERP. De un
//   "Producción / Servicio técnico" queda la primera área.
// - Un dato con espacios por llenar ("Protocolo No. ___", "___/___/_____") queda vacío: lo
//   llena quien hace la prueba. Lo mismo "Cumple", "Aceptable" y "Resultado".
// - El responsable de las filas que lo piden es el responsable de diseño del expediente.
// - Severidad y probabilidad del formato ("5.0") quedan como en la lista (1 a 5).

// Hoja Planificación: los 4 textos que trae el formato.
const PLANIFICACION = {
  motivo_documentacion: "Expediente técnico, requisito de cliente y auditoría",
  etapas_aplicables:
    "Revisión de diseño / verificación / validación / transferencia / cambio / liberación",
  recursos_requeridos:
    "Personal técnico, instrumentos de medición, planos, BOM, protocolos, registros, certificados",
  criterios_aceptacion_generales:
    "Cumplimiento de pureza, presión, caudal, seguridad, regulación, cliente y mantenimiento",
};

const CAMPOS_PLANIFICACION = Object.keys(PLANIFICACION);

// Hoja Entradas (14 filas) y, de la hoja Identificación, los datos técnicos que no están en
// Entradas (sin valor en el formato: se llenan en el expediente).
// [requisito, valor, fuente, criterio de aceptación, evidencia]
const REQUISITOS = [
  [
    "Capacidad nominal",
    "250 cfh",
    "interno",
    "≥ 250 cfh bajo condiciones definidas",
    "Ficha técnica / protocolo de prueba",
  ],
  [
    "Pureza de oxígeno",
    "93 ± 3 %",
    "interno",
    "90 % a 96 %, según criterio definido",
    "Registro de análisis de O₂",
  ],
  [
    "Presión de trabajo",
    "60 psi",
    "interno",
    "60 psi ± tolerancia definida",
    "Prueba de presión / manómetro calibrado",
  ],
  ["Caudal nominal", "250 cfh", "interno", "≥ 250 cfh", "Prueba de caudal"],
  [
    "Condiciones ambientales",
    "≤ 45 °C / ≤ 80% HR",
    "interno",
    "Operación segura dentro de rango definido",
    "Manual / ficha técnica",
  ],
  [
    "Fuente de aire comprimido",
    "Definida por la posición geográfica",
    "interno",
    "Aire comprimido apto para alimentación del PSA",
    "Especificación técnica / P&ID",
  ],
  [
    "Requisitos del cliente",
    "Definidos según la demanda",
    "cliente",
    "Cumplimiento documentado",
    "Revisión de requisitos",
  ],
  [
    "Requisitos regulatorios",
    "Requisitos definidos por la norma técnica vigente",
    "legal",
    "Cumplimiento documentado",
    "Matriz legal y regulatoria",
  ],
  [
    "Vida útil esperada",
    "10 a 15 años",
    "interno",
    "Definida y soportada",
    "Ficha técnica / manual",
  ],
  [
    "Requisitos de mantenimiento",
    "Mantenimiento a largo plazo aplicable",
    "interno",
    "Rutinas definidas",
    "Manual / plan de mantenimiento",
  ],
  [
    "Alarmas / sensores / control",
    "Requisitos definidos por la norma técnica vigente",
    "interno",
    "Función verificada",
    "Diagrama eléctrico / prueba funcional",
  ],
  [
    "Módulo lógico",
    "Siemens LOGO",
    "interno",
    "Configuración aprobada y respaldada",
    "Programa / parámetros / prueba funcional",
  ],
  [
    "Seguridad operacional",
    "Requisitos definidos por SST",
    "interno",
    "Riesgos controlados",
    "Matriz de riesgos / validación",
  ],
  [
    "Limpieza / contaminación",
    "Requisitos definidos por la norma técnica vigente",
    "norma",
    "Riesgo de contaminación controlado",
    "Procedimiento / inspección / pruebas",
  ],
  // Identificación
  ["Aplicación prevista"],
  ["Interfaz de operación"],
  ["Instrumentación"],
  ["Registro automático de datos"],
].map(([requisito, valor, fuente, criterio_aceptacion, evidencia]) => ({
  requisito,
  valor,
  fuente,
  criterio_aceptacion,
  evidencia,
}));

// Hoja Salidas: [salida, relación con la entrada de diseño]. Código, fecha y estado se
// llenan en el expediente; quedan "En elaboración".
const SALIDAS = [
  ["Plano general", "Dimensiones, configuración general"],
  ["P&ID / diagrama de proceso", "Flujo de aire/O₂, válvulas y electroválvulas, lechos PSA"],
  ["Diagrama eléctrico", "Control, alimentación, protecciones"],
  ["Lista de materiales / BOM", "Componentes críticos y trazabilidad"],
  ["Manual de usuario", "Operación segura"],
  ["Manual de mantenimiento", "Rutinas preventivas/correctivas"],
  ["Ficha técnica", "Capacidad, pureza, presión, caudal"],
  ["Protocolo de pruebas", "Verificación y validación"],
  ["Certificados de componentes críticos", "Trazabilidad/calidad proveedor"],
  ["Registro de pureza, presión y caudal", "Desempeño del equipo"],
  ["Configuración Siemens LOGO", "Secuencia de operación/control"],
  ["Matriz de riesgos", "Riesgos y controles del diseño"],
].map(([salida, relacion_entrada]) => ({ salida, relacion_entrada, estado: "en_elaboracion" }));

// Hoja Validación: [aspecto, método, condición de prueba, criterio, evidencia]. El método va a
// la lista del ERP; "Revisión de accesibilidad y rutinas" no tiene equivalente y queda vacío.
const VALIDACIONES = [
  [
    "Producción de oxígeno medicinal",
    "fat",
    "Operación bajo condiciones nominales",
    "Pureza 93 ± 3 %, presión 60 psi, caudal 250 cfh",
    "Protocolo No. ___",
  ],
  [
    "Estabilidad de operación",
    "fat",
    "Duración: ___ horas",
    "Sin fallas críticas / desempeño estable",
    "Registro No. ___",
  ],
  [
    "Seguridad operacional",
    "simulacion",
    "Arranque, operación y parada",
    "Sin condiciones inseguras no controladas",
    "Checklist seguridad",
  ],
  [
    "Alarmas y sensores",
    "fat",
    "Condiciones normales / anormales simuladas",
    "Alarmas actúan según criterio",
    "Registro No. ___",
  ],
  [
    "Mantenimiento",
    null,
    "Actividades preventivas definidas",
    "Rutinas ejecutables y seguras",
    "Acta mantenimiento",
  ],
  [
    "Documentación para usuario",
    "revision_cliente",
    "Manuales y ficha técnica",
    "Información suficiente para uso previsto",
    "Acta validación documental",
  ],
].map(([aspecto_validado, metodo, condicion_prueba, criterio_aceptacion, evidencia]) => ({
  aspecto_validado,
  metodo,
  condicion_prueba,
  criterio_aceptacion,
  evidencia,
}));

// Hoja Riesgos: [peligro, situación peligrosa, daño, S, P, control, verificación del control].
const RIESGOS = [
  [
    "Pureza de O₂ fuera de especificación",
    "Generación de O₂ < límite aceptado",
    "Suministro de gas no conforme para uso medicinal",
    "5.0",
    "2.0",
    "Monitoreo, prueba de pureza, alarmas/procedimiento, mantenimiento de tamiz molecular",
    "Registro de pureza / calibración",
  ],
  [
    "Presión insuficiente o excesiva",
    "Operación fuera de 60 psi ± tolerancia",
    "Falla de suministro / riesgo mecánico",
    "5.0",
    "2.0",
    "Manómetros, válvulas, regulación, prueba de presión",
    "Registro de presión",
  ],
  [
    "Caudal insuficiente",
    "Demanda superior a capacidad real",
    "Insuficiencia de suministro",
    "5.0",
    "1.0",
    "Prueba de caudal, especificación de capacidad, criterios de instalación",
    "Registro de caudal",
  ],
  [
    "Falla del módulo Siemens LOGO",
    "Secuencia PSA incorrecta",
    "Pérdida de desempeño o condición insegura",
    "5.0",
    "1.0",
    "Respaldo de configuración, prueba funcional, control de cambios",
    "Registro prueba lógica",
  ],
  [
    "Contaminación por aire comprimido inadecuado",
    "Entrada de aceite, partículas, humedad",
    "Gas no conforme / daño al sistema",
    "5.0",
    "2.0",
    "Especificación de aire, filtración, secado, mantenimiento",
    "Registro de mantenimiento / inspección",
  ],
  [
    "Falta de mantenimiento preventivo",
    "Degradación de componentes críticos",
    "Reducción de pureza, presión o caudal",
    "4.0",
    "2.0",
    "Manual y plan de mantenimiento",
    "Registro de mantenimiento",
  ],
  [
    "Componentes críticos no trazables",
    "Uso de repuestos no aprobados",
    "Fallas de desempeño o seguridad",
    "5.0",
    "1.0",
    "BOM controlada, compras aprobadas, certificados",
    "Certificados / recepción técnica",
  ],
  [
    "Instrumentos sin calibración",
    "Lecturas no confiables",
    "Liberación errónea de equipo no conforme",
    "5.0",
    "1.0",
    "Programa de calibración",
    "Certificados vigentes",
  ],
  [
    "Error de operación",
    "Uso incorrecto del equipo",
    "Falla de suministro / daño del equipo",
    "5.0",
    "3.0",
    "Manual de usuario, capacitación, etiquetas",
    "Registro capacitación",
  ],
  [
    "Condiciones ambientales fuera de rango",
    "Temperatura/humedad no apta",
    "Pérdida de desempeño o daño de componentes",
    "3.0",
    "2.0",
    "Especificación ambiental, instalación controlada",
    "Checklist instalación",
  ],
].map(([peligro, situacion, dano, s, p, control, verificacion]) => ({
  peligro,
  situacion_peligrosa: situacion,
  dano_potencial: dano,
  severidad: String(parseInt(s, 10)),
  probabilidad: String(parseInt(p, 10)),
  control,
  verificacion_control: verificacion,
}));

// Hoja Transferencia: [elemento, área (la primera del formato), método].
const TRANSFERENCIAS = [
  ["Plano general aprobado", "produccion", "entrega_controlada"], // Producción
  ["P&ID aprobado", "produccion", "capacitacion"], // Producción; Capacitación / revisión técnica
  ["Diagrama eléctrico", "produccion", "entrega_documental"], // Producción / Servicio técnico
  ["BOM", "compras", "lista_controlada"], // Compras / Producción
  ["Manual usuario", "comercial", "entrega_cliente"], // Comercial / Servicio técnico
  ["Manual mantenimiento", "mantenimiento", "capacitacion"], // Mantenimiento / Servicio técnico
  ["Protocolo de pruebas", "calidad", "liberacion_documental"], // Calidad / Producción
  ["Configuración Siemens LOGO", "produccion", "respaldo_control_acceso"], // Producción / S. T.
].map(([elemento_transferido, area, metodo]) => ({ elemento_transferido, area, metodo }));

// Secciones que se pueden precargar: la tabla, cuántas filas y si llevan responsable.
const SECCIONES = {
  requisitos: { tabla: "requisitos_entrada", filas: REQUISITOS, conResponsable: false },
  salidas: { tabla: "salidas_diseno", filas: SALIDAS, conResponsable: true },
  validaciones: { tabla: "validaciones", filas: VALIDACIONES, conResponsable: true },
  riesgos: { tabla: "riesgos_diseno", filas: RIESGOS, conResponsable: true },
  transferencias: { tabla: "transferencias", filas: TRANSFERENCIAS, conResponsable: true },
};

const CLAVES_SECCIONES = Object.keys(SECCIONES);

const POR_LLENAR = /_{3,}/;

// Una fila lista para guardar: sin espacios por llenar y con el responsable de diseño.
function limpiar(fila, responsableId, conResponsable) {
  const limpia = {};
  for (const [campo, valor] of Object.entries(fila)) {
    limpia[campo] = valor === undefined || valor === null || POR_LLENAR.test(valor) ? null : valor;
  }
  if (conResponsable) limpia.responsable_id = responsableId;
  return limpia;
}

// Filas de una sección del FO-ID-001 para el expediente.
function filasDe(seccion, responsableId) {
  const { filas, conResponsable } = SECCIONES[seccion];
  return filas.map((fila) => limpiar(fila, responsableId, conResponsable));
}

module.exports = {
  PLANIFICACION,
  CAMPOS_PLANIFICACION,
  SECCIONES,
  CLAVES_SECCIONES,
  filasDe,
};
