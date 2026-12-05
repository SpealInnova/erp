const { sufijoUnico } = require("./unico");

// Lista de materiales (Fase 2c): expedientes y cambios de diseño de prueba, y su
// limpieza. Las líneas de la BOM se crean por la API en cada prueba.

async function crearExpediente(pool, { proyectoId, responsableId, estado = "pendiente" }) {
  const [r] = await pool.query("INSERT INTO expedientes_diseno SET ?", {
    codigo_expediente: `EXP-${sufijoUnico()}`.slice(0, 20),
    proyecto_id: proyectoId,
    producto_nombre: "Equipo de prueba",
    responsable_diseno_id: responsableId,
    estado_liberacion: estado,
  });
  return r.insertId;
}

async function crearCambio(pool, expedienteId, { numero = 1, estado = "aprobado" } = {}) {
  const [r] = await pool.query("INSERT INTO cambios_diseno SET ?", {
    expediente_id: expedienteId,
    numero,
    descripcion: "Cambio de prueba",
    estado,
  });
  return r.insertId;
}

// Borra las líneas de la BOM, los cambios y los expedientes. Las requisiciones que
// apuntan a la BOM se borran antes (helpers/compras.js, borrarCompras).
async function borrarBom(pool, expedienteIds) {
  if (!expedienteIds.length) return;
  await pool.query("DELETE FROM bom_items WHERE expediente_id IN (?)", [expedienteIds]);
  await pool.query("DELETE FROM cambios_diseno WHERE expediente_id IN (?)", [expedienteIds]);
  await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [expedienteIds]);
}

module.exports = { crearExpediente, crearCambio, borrarBom };
