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
    severidad: "4",
    probabilidad: "2",
    control: "Válvula de alivio",
    responsable_id: usuarioId,
  },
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
    area_receptora: "Producción",
    responsable_id: usuarioId,
    fecha: "2026-11-03",
    cumple: "si",
  },
});

// Deja un expediente pendiente sin registros listo para aprobar. Desde la Fase 3a solo
// exige el modelo (único: se crea uno de prueba si no lo tiene).
async function completarExpediente(pool, expedienteId, usuarioId) {
  await pool.query(
    `UPDATE expedientes_diseno SET modelo = COALESCE(NULLIF(modelo, ''), ?) WHERE id = ?`,
    [`M-${sufijoUnico()}`, expedienteId]
  );
  for (const [tabla, datos] of Object.entries(REGISTROS(usuarioId))) {
    await pool.query(`INSERT INTO ${tabla} SET ?`, { expediente_id: expedienteId, ...datos });
  }
}

// Las secciones tienen FK al expediente: se borran antes que él.
async function borrarSecciones(pool, expedienteId) {
  for (const tabla of [...Object.keys(REGISTROS(0)), "cambios_diseno"]) {
    await pool.query(`DELETE FROM ${tabla} WHERE expediente_id = ?`, [expedienteId]);
  }
}

module.exports = { completarExpediente, borrarSecciones };
