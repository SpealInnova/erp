// Planificación y módulo lógico completos por la API (Fase 6d), para el escenario de evaluación
// y los datos ficticios. Los textos de la planificación ya vienen del FO-ID-001 al crear el
// expediente: faltan el responsable y la fecha. El módulo lógico va con sus datos, respaldado,
// probado y conforme (src/dominio/moduloLogico.js).

const moduloLogico = (responsableId, fecha) => ({
  aplica: "si",
  marca_modelo: "Siemens LOGO 8",
  version_hardware: "0BA8",
  version_software: "LOGO! Soft Comfort 8.3",
  archivo_programa: "ciclo-psa.lsc",
  version_programa: "v1",
  responsable_id: responsableId,
  fecha_carga: fecha,
  respaldo: "si",
  respaldo_ubicacion: "Archivos del expediente",
  control_acceso: "si",
  control_acceso_metodo: "Contraseña del módulo",
  prueba_secuencia: "si",
  prueba_registro: "Registro de la prueba de secuencia 1",
  resultado: "conforme",
});

async function completarPlanificacionYModulo(api, exp, responsableId, fecha) {
  await api.put(
    exp,
    { responsable_planificacion_id: responsableId, fecha_inicio_documentacion: fecha },
    "Expediente: planificación"
  );
  await api.put(
    `${exp}/modulo-logico`,
    moduloLogico(responsableId, fecha),
    "Expediente: módulo lógico"
  );
}

module.exports = { completarPlanificacionYModulo };
