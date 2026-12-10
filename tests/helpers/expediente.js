const { sufijoUnico } = require("./unico");

// Un registro por paso con todos los datos que exige la liberación. Los pasos
// que el expediente ya tenga no se tocan.
const REGISTROS = (usuarioId) => ({
  requisitos_entrada: {
    requisito: "Caudal 5 L/s",
    fuente: "cliente",
    criterio_aceptacion: "≥ 5 L/s",
    evidencia: "Registro 1",
    cumple: "si",
  },
  salidas_diseno: {
    salida: "Plano general",
    codigo_version: "PL-01 v1",
    responsable_id: usuarioId,
    fecha: "2026-11-01",
    estado: "aprobada",
  },
  revisiones_diseno: {
    numero: 1,
    fecha: "2026-11-02",
    hallazgos: "Ninguno",
    acciones: "Ninguna",
    responsable_id: usuarioId,
    cierre: "si",
  },
  riesgos_diseno: {
    peligro: "Sobrepresión",
    situacion_peligrosa: "Tanque por encima de 10 bar",
    severidad: "4",
    probabilidad: "2",
    control: "Válvula de alivio",
    verificacion_control: "Prueba de disparo",
    aceptable: "si",
    responsable_id: usuarioId,
  },
  // Fase 3b: ligada por id al requisito de arriba (completarExpediente pone requisito_id).
  verificaciones: {
    requisito_verificado: "Caudal 5 L/s",
    metodo: "ensayo",
    criterio: "≥ 5 L/s",
    resultado: "conforme",
    evidencia: "Registro 2",
  },
  validaciones: {
    aspecto_validado: "Uso en clínica",
    metodo: "fat",
    condicion_prueba: "Nominal",
    resultado: "conforme",
  },
  transferencias: {
    elemento_transferido: "Planos",
    area: "produccion",
    metodo: "entrega_controlada",
    responsable_id: usuarioId,
    fecha: "2026-11-03",
    cumple: "si",
  },
});

// Gestión de riesgos completa (Fase 6a): plan FO-ID-009 aprobado, los 5 criterios manuales del
// FO-ID-010 cumplidos y el resultado "aprobada".
const PLAN = (usuarioId) => ({
  uso_previsto: "Suministro de oxígeno medicinal",
  mal_uso_previsible: "Operar sin mantenimiento",
  responsable_id: usuarioId,
  fecha_elaboracion: "2026-11-01",
  equipo_participante: "Diseño, Calidad y Producción",
  etapas_cubiertas: "diseno,produccion,uso",
  metodo_analisis: "matriz",
  criterios_aceptabilidad: "Nivel menor que 10",
  criterio_residual_global: "Todos los riesgos aceptables",
  fuentes_posproduccion: "Reportes de servicio técnico",
  registros_requeridos: "Matriz de riesgos",
  aprobado_por: usuarioId,
  aprobado_en: new Date(),
  created_by: usuarioId,
});
const CRITERIOS_MANUALES = {
  caracteristicas_seguridad: "si",
  riesgos_por_controles: "si",
  residual_global: "si",
  beneficio_riesgo: "no_aplica",
  archivo_completo: "si",
};

async function completarGestionRiesgos(pool, expedienteId, usuarioId) {
  await pool.query("INSERT INTO planes_gestion_riesgos SET ?", {
    expediente_id: expedienteId,
    ...PLAN(usuarioId),
  });
  for (const [criterio, cumple] of Object.entries(CRITERIOS_MANUALES)) {
    await pool.query("INSERT INTO preliberacion_criterios SET ?", {
      expediente_id: expedienteId,
      criterio,
      cumple,
      evidencia: cumple === "si" ? "Acta de riesgos" : null,
    });
  }
  await pool.query(
    `UPDATE expedientes_diseno
        SET resultado_preliberacion = 'aprobada', preliberacion_por = ?, preliberacion_en = NOW()
      WHERE id = ?`,
    [usuarioId, expedienteId]
  );
}

// Deja un expediente pendiente sin registros listo para aprobar. Desde la Fase 3a solo
// exige el modelo (único: se crea uno de prueba si no lo tiene).
async function completarExpediente(pool, expedienteId, usuarioId) {
  await pool.query(
    `UPDATE expedientes_diseno SET modelo = COALESCE(NULLIF(modelo, ''), ?) WHERE id = ?`,
    [`M-${sufijoUnico()}`, expedienteId]
  );
  let requisitoId = null;
  for (const [tabla, datos] of Object.entries(REGISTROS(usuarioId))) {
    const fila = { expediente_id: expedienteId, ...datos };
    if (tabla === "verificaciones") fila.requisito_id = requisitoId;
    const [resultado] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    if (tabla === "requisitos_entrada") requisitoId = resultado.insertId;
  }
  await completarGestionRiesgos(pool, expedienteId, usuarioId);
}

// Las secciones tienen FK al expediente (y la verificación, a su requisito desde la 3b): se
// borran antes que él, de la última a la primera.
async function borrarSecciones(pool, expedienteId) {
  const tablas = [
    "planes_gestion_riesgos",
    "preliberacion_criterios",
    "cambios_diseno",
    ...Object.keys(REGISTROS(0)).reverse(),
  ];
  for (const tabla of tablas) {
    await pool.query(`DELETE FROM ${tabla} WHERE expediente_id = ?`, [expedienteId]);
  }
}

module.exports = { completarExpediente, completarGestionRiesgos, borrarSecciones };
