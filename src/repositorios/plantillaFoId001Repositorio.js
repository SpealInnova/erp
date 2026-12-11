// Precarga del FO-ID-001 (Fase 6d): cuántos registros vivos tiene una sección.
const { SECCIONES } = require("../dominio/plantillaFoId001");

const TABLAS = new Set(Object.values(SECCIONES).map((s) => s.tabla));

async function contarRegistros(conexion, tabla, expedienteId) {
  if (!TABLAS.has(tabla)) throw new Error(`Tabla sin plantilla: ${tabla}`);
  const [filas] = await conexion.query(
    `SELECT COUNT(*) AS total FROM ${tabla} WHERE expediente_id = ? AND deleted_at IS NULL`,
    [expedienteId]
  );
  return Number(filas[0].total);
}

module.exports = { contarRegistros };
