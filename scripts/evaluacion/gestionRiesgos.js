// Gestión de riesgos completa por la API (Fase 6a), para el escenario de evaluación y los datos
// ficticios: el plan FO-ID-009 aprobado, los criterios manuales del FO-ID-010 y el resultado
// "aprobada". Con eso (y los riesgos con verificación y "aceptable") el expediente se puede
// liberar como Aprobado.
//
// Quien la llama aprueba su propio plan: tiene que ser el Gerente General o el rol admin
// (exigirOtroAprobador en src/servicios/autorizacion.js).

const { MANUALES } = require("../../src/dominio/gestionRiesgos");

async function completarGestionRiesgos(api, exp, responsableId, fecha) {
  const base = `${exp}/gestion-riesgos`;
  await api.put(
    `${base}/plan`,
    {
      uso_previsto: "Suministro continuo de gas según la ficha técnica del modelo",
      mal_uso_previsible: "Operar sin mantenimiento o por encima de la presión nominal",
      responsable_id: responsableId,
      fecha_elaboracion: fecha,
      equipo_participante: "Diseño, Producción y Calidad",
      etapas_cubiertas: ["diseno", "produccion", "instalacion", "uso", "mantenimiento"],
      metodo_analisis: "matriz",
      criterios_aceptabilidad: "Severidad × probabilidad en zona baja o media con control",
      criterio_residual_global: "Ningún riesgo residual en zona alta",
      fuentes_posproduccion: "Reportes de servicio técnico y quejas del cliente",
      registros_requeridos: "FO-ID-009, FO-ID-010 y matriz de riesgos",
    },
    "Gestión de riesgos: plan"
  );
  await api.post(`${base}/plan/aprobacion`, undefined, "Gestión de riesgos: aprobar plan");
  for (const criterio of MANUALES) {
    await api.put(
      `${base}/criterios/${criterio}`,
      { cumple: "si", evidencia: "Archivo de gestión de riesgos del expediente" },
      "Gestión de riesgos: criterio"
    );
  }
  await api.put(`${base}/resultado`, { resultado: "aprobada" }, "Gestión de riesgos: resultado");
}

module.exports = { completarGestionRiesgos };
