// Estados y prioridades comunes a las actividades de proyecto y a las tareas.
// "completada" se muestra como "Finalizado" (el valor guardado no cambia).
const ESTADOS_TRABAJO = {
  PENDIENTE: "pendiente",
  EN_CURSO: "en_curso",
  COMPLETADA: "completada",
};

// "normal" no se muestra; "alta" va en amarillo y "urgente" en rojo.
const PRIORIDADES = {
  NORMAL: "normal",
  ALTA: "alta",
  URGENTE: "urgente",
};

const TEXTO_PRIORIDAD = { normal: "Normal", alta: "Alta", urgente: "Urgente" };

// Periodos de Mis tareas, Inicio y "Actividades pendientes". Hoy, semana y mes
// incluyen también lo vencido, lo que está en curso y lo que no tiene fechas.
const PERIODOS_TRABAJO = ["hoy", "semana", "mes", "vencidas", "todas"];

module.exports = { ESTADOS_TRABAJO, PRIORIDADES, TEXTO_PRIORIDAD, PERIODOS_TRABAJO };
